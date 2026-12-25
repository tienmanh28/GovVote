// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {V2Deployer} from "../../script/v2/V2Deployer.sol";
import {GovToken} from "../../src/GovToken.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";

/// @title V2TestBase
/// @notice Dựng đúng trạng thái dự kiến trên Sepolia: Alice 200k, Bob 250k, Charlie 200k, David 150k, quỹ 200k GOV.
///         Hằng số ở đây viết tay theo đặc tả, KHÔNG lấy từ V2Config, để test bắt được khi V2Config bị sửa nhầm.
abstract contract V2TestBase is Test, V2Deployer {
    uint48 internal constant VOTING_DELAY = 15;
    uint32 internal constant VOTING_PERIOD = 7_200;
    uint256 internal constant THRESHOLD = 1_000 ether;
    uint256 internal constant QUORUM_PERCENT = 30;
    uint256 internal constant TIMELOCK_DELAY = 1 hours;
    uint256 internal constant TREASURY_GOV = 200_000 ether;

    // Giá trị support của GovernorCountingSimple.
    uint8 internal constant AGAINST = 0;
    uint8 internal constant FOR = 1;
    uint8 internal constant ABSTAIN = 2;

    GovToken internal token;
    TimelockController internal timelock;
    GovVoteGovernor internal governor;

    address internal deployer = makeAddr("deployer");
    address internal guardian = makeAddr("guardian");
    address internal recipient = makeAddr("recipient");
    /// @dev alice, bob, charlie, david; có private key test để ký EIP-712.
    address[4] internal voters;
    uint256[4] internal voterKeys;

    function _deployV2(uint48 votingDelay, uint32 votingPeriod) internal {
        vm.roll(100);
        vm.warp(1_800_000_000);
        token = new GovToken(address(this));

        // Dùng đúng đoạn code mà script deploy dùng, nên mọi test ở đây cũng kiểm luôn trình tự cấp quyền thật.
        vm.startPrank(deployer);
        (timelock, governor) = _deployV2Contracts(IVotes(address(token)), guardian, deployer, votingDelay, votingPeriod);
        vm.stopPrank();

        string[4] memory names = ["alice", "bob", "charlie", "david"];
        uint256[4] memory amounts = [uint256(200_000 ether), 250_000 ether, 200_000 ether, 150_000 ether];
        for (uint256 i = 0; i < 4; i++) {
            (voters[i], voterKeys[i]) = makeAddrAndKey(names[i]);
            assertTrue(token.transfer(voters[i], amounts[i]));
            vm.prank(voters[i]);
            token.delegate(voters[i]);
        }
        assertTrue(token.transfer(address(timelock), TREASURY_GOV));
        vm.deal(address(timelock), 1 ether);
        vm.roll(110);
    }

    // ------------------------------- tạo proposal -------------------------------

    function _propose(address proposer, address target, uint256 value, bytes memory data, string memory description)
        internal
        returns (uint256)
    {
        (address[] memory targets, uint256[] memory values, bytes[] memory calldatas) = _action(target, value, data);
        vm.prank(proposer);
        return governor.propose(targets, values, calldatas, description);
    }

    function _action(address target, uint256 value, bytes memory data)
        internal
        pure
        returns (address[] memory targets, uint256[] memory values, bytes[] memory calldatas)
    {
        targets = new address[](1);
        values = new uint256[](1);
        calldatas = new bytes[](1);
        (targets[0], values[0], calldatas[0]) = (target, value, data);
    }

    /// @dev Proposal mẫu: quỹ chuyển GOV cho `recipient`.
    function _proposeGrant(uint256 amount, string memory description) internal returns (uint256) {
        return _propose(voters[0], address(token), 0, abi.encodeCall(IERC20.transfer, (recipient, amount)), description);
    }

    // ------------------------------- đi qua các mốc -------------------------------

    function _rollToActive(uint256 id) internal {
        vm.roll(governor.proposalSnapshot(id) + 1);
    }

    function _rollPastDeadline(uint256 id) internal {
        vm.roll(governor.proposalDeadline(id) + 1);
    }

    /// @dev Lỗi "sai trạng thái" của Governor. `allowed` là bitmap các trạng thái được phép.
    function _expectUnexpectedState(uint256 id, IGovernor.ProposalState current, bytes32 allowed) internal {
        vm.expectRevert(
            abi.encodeWithSelector(IGovernor.GovernorUnexpectedProposalState.selector, id, current, allowed)
        );
    }

    function _bit(IGovernor.ProposalState s) internal pure returns (bytes32) {
        return bytes32(1 << uint8(s));
    }

    function _vote(uint256 voterIndex, uint256 id, uint8 support) internal {
        vm.prank(voters[voterIndex]);
        governor.castVote(id, support);
    }

    /// @dev Alice và Bob bỏ For rồi đưa proposal vào khóa chờ.
    function _passAndQueue(uint256 id) internal {
        _rollToActive(id);
        _vote(0, id, FOR);
        _vote(1, id, FOR);
        _rollPastDeadline(id);
        governor.queue(id);
    }

    /// @dev Mã của lệnh tương ứng trong Timelock, tính lại độc lập từ hành động đã lưu.
    function _timelockId(uint256 id) internal view returns (bytes32) {
        (address[] memory t, uint256[] memory v, bytes[] memory c, bytes32 descriptionHash) =
            governor.proposalDetails(id);
        return timelock.hashOperationBatch(t, v, c, 0, bytes20(address(governor)) ^ descriptionHash);
    }

    // ------------------------------- chữ ký EIP-712 -------------------------------

    /// @dev Tự dựng digest theo chuẩn, không gọi hàm nội bộ của contract, để test bắt được sai lệch schema.
    function _ballotDigest(address verifyingContract, uint256 id, uint8 support, address voter, uint256 nonce)
        internal
        view
        returns (bytes32)
    {
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Ballot(uint256 proposalId,uint8 support,address voter,uint256 nonce)"),
                id,
                support,
                voter,
                nonce
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", _domainSeparator(verifyingContract), structHash));
    }

    function _domainSeparator(address verifyingContract) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("GovVote"),
                keccak256("1"),
                block.chainid,
                verifyingContract
            )
        );
    }

    function _sign(uint256 key, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _signBallot(uint256 voterIndex, uint256 id, uint8 support, uint256 nonce)
        internal
        view
        returns (bytes memory)
    {
        return _sign(voterKeys[voterIndex], _ballotDigest(address(governor), id, support, voters[voterIndex], nonce));
    }

    function _assertState(uint256 id, GovVoteGovernor.ProposalState expected) internal view {
        assertEq(uint256(governor.state(id)), uint256(expected), "sai trang thai proposal");
    }
}
