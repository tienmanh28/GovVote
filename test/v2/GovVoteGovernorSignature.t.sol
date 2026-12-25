// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";
import {SmartWallet} from "./mocks/V2Mocks.sol";
import {V2TestBase} from "./V2TestBase.sol";

/// @title GovVoteGovernorSignatureTest
/// @notice Bỏ phiếu bằng chữ ký EIP-712: người ký không trả gas, ví khác nộp. Digest do test tự dựng theo chuẩn.
contract GovVoteGovernorSignatureTest is V2TestBase {
    uint256 internal id;
    address internal relayer = makeAddr("nguoi nop ho");

    function setUp() public {
        _deployV2(VOTING_DELAY, VOTING_PERIOD);
        id = _proposeGrant(1 ether, "bo phieu bang chu ky");
        _rollToActive(id);
    }

    function _expectInvalidSignature(address voter) internal {
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorInvalidSignature.selector, voter));
    }

    function test_AnyoneSubmitsSignedBallot() public {
        bytes memory signature = _signBallot(0, id, FOR, 0);
        vm.prank(relayer);
        uint256 weight = governor.castVoteBySig(id, FOR, voters[0], signature);

        assertEq(weight, 200_000 ether, "trong so phai la cua nguoi ky");
        assertTrue(governor.hasVoted(id, voters[0]));
        assertFalse(governor.hasVoted(id, relayer));
        assertEq(governor.nonces(voters[0]), 1);
    }

    function test_RevertWhenReplayed() public {
        bytes memory signature = _signBallot(0, id, FOR, 0);
        governor.castVoteBySig(id, FOR, voters[0], signature);
        _expectInvalidSignature(voters[0]);
        governor.castVoteBySig(id, FOR, voters[0], signature);
    }

    function test_RevertWhenBallotIsAltered() public {
        uint256 other = _proposeGrant(1 ether, "proposal khac");
        _rollToActive(other);
        bytes memory signature = _signBallot(0, id, FOR, 0);

        _expectInvalidSignature(voters[0]); // đổi lựa chọn
        governor.castVoteBySig(id, AGAINST, voters[0], signature);
        _expectInvalidSignature(voters[0]); // đổi proposal
        governor.castVoteBySig(other, FOR, voters[0], signature);
        _expectInvalidSignature(voters[1]); // mạo danh người khác
        governor.castVoteBySig(id, FOR, voters[1], signature);
        assertEq(governor.nonces(voters[0]), 0, "lan nop hong khong duoc dot nonce");
    }

    function test_RevertWhenUsedOnAnotherChainOrContract() public {
        bytes memory signature = _signBallot(0, id, FOR, 0);
        uint256 chainId = block.chainid;
        vm.chainId(1);
        _expectInvalidSignature(voters[0]);
        governor.castVoteBySig(id, FOR, voters[0], signature);
        vm.chainId(chainId);

        GovVoteGovernor clone = new GovVoteGovernor(
            IVotes(address(token)), timelock, VOTING_DELAY, VOTING_PERIOD, THRESHOLD, QUORUM_PERCENT, guardian
        );
        (address[] memory t, uint256[] memory v, bytes[] memory c) = _action(recipient, 1, "");
        vm.prank(voters[0]);
        uint256 cloneId = clone.propose(t, v, c, "cung id");
        assertEq(cloneId, id, "can cung id de chung minh domain chan duoc");
        vm.roll(clone.proposalSnapshot(cloneId) + 1);
        _expectInvalidSignature(voters[0]);
        clone.castVoteBySig(cloneId, FOR, voters[0], signature);
    }

    /// @dev Hai chữ ký cùng nonce: chỉ cái nộp trước có hiệu lực. Web phải nhắc người dùng điều này.
    function test_OnlyFirstOfTwoSignaturesWithSameNonceCounts() public {
        uint256 other = _proposeGrant(1 ether, "proposal thu hai");
        _rollToActive(other);
        bytes memory first = _signBallot(0, id, FOR, 0);
        bytes memory second = _signBallot(0, other, FOR, 0);
        governor.castVoteBySig(id, FOR, voters[0], first);
        _expectInvalidSignature(voters[0]);
        governor.castVoteBySig(other, FOR, voters[0], second);

        governor.castVoteBySig(other, FOR, voters[0], _signBallot(0, other, FOR, 1));
    }

    /// @dev Người giữ chữ ký không nộp thì người ký vẫn tự gửi phiếu được, và chữ ký cũ cho proposal đó vô dụng.
    function test_SignerCanStillVoteDirectly() public {
        bytes memory withheld = _signBallot(0, id, FOR, 0);
        _vote(0, id, AGAINST);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorAlreadyCastVote.selector, voters[0]));
        governor.castVoteBySig(id, FOR, voters[0], withheld);
        (uint256 against, uint256 forVotes,) = governor.proposalVotes(id);
        assertEq(against, 200_000 ether);
        assertEq(forVotes, 0);
    }

    function test_RevertWhenSubmittedAfterDeadline() public {
        bytes memory signature = _signBallot(0, id, FOR, 0);
        _rollPastDeadline(id);
        vm.expectRevert();
        governor.castVoteBySig(id, FOR, voters[0], signature);
    }

    function test_RevertWhenSignatureMalformed() public {
        _expectInvalidSignature(voters[0]);
        governor.castVoteBySig(id, FOR, voters[0], "");
        _expectInvalidSignature(voters[0]);
        governor.castVoteBySig(id, FOR, voters[0], hex"1234");
        _expectInvalidSignature(address(0));
        governor.castVoteBySig(id, FOR, address(0), new bytes(65));
    }

    /// @dev Ví dạng contract (ERC-1271), ví dụ Safe, cũng bỏ phiếu bằng chữ ký được.
    function test_SmartWalletSignature() public {
        SmartWallet wallet = new SmartWallet(voters[3]);
        vm.prank(voters[3]);
        token.delegate(address(wallet));
        vm.roll(block.number + 1);
        uint256 next = _proposeGrant(1 ether, "vi dang contract");
        _rollToActive(next);

        bytes32 digest = _ballotDigest(address(governor), next, FOR, address(wallet), 0);
        bytes memory wrongOwner = _sign(voterKeys[0], digest);
        _expectInvalidSignature(address(wallet));
        governor.castVoteBySig(next, FOR, address(wallet), wrongOwner);
        assertEq(governor.castVoteBySig(next, FOR, address(wallet), _sign(voterKeys[3], digest)), 150_000 ether);
    }

    // ------------------- chữ ký mở rộng: castVoteWithReasonAndParamsBySig -------------------

    /// @dev Digest của phiếu kèm lý do và params, tự dựng theo chuẩn như _ballotDigest.
    function _extendedDigest(uint8 support, string memory reason, bytes memory params, uint256 nonce)
        internal
        view
        returns (bytes32)
    {
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "ExtendedBallot(uint256 proposalId,uint8 support,address voter,uint256 nonce,string reason,bytes params)"
                ),
                id,
                support,
                voters[0],
                nonce,
                keccak256(bytes(reason)),
                keccak256(params)
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", _domainSeparator(address(governor)), structHash));
    }

    function test_ExtendedSignature() public {
        bytes memory signature = _sign(voterKeys[0], _extendedDigest(FOR, "ung ho", "", 0));

        _expectInvalidSignature(voters[0]); // đổi lý do
        governor.castVoteWithReasonAndParamsBySig(id, FOR, voters[0], "phan doi", "", signature);
        _expectInvalidSignature(voters[0]); // đổi params
        governor.castVoteWithReasonAndParamsBySig(id, FOR, voters[0], "ung ho", hex"01", signature);
        _expectInvalidSignature(voters[0]); // đổi lựa chọn
        governor.castVoteWithReasonAndParamsBySig(id, AGAINST, voters[0], "ung ho", "", signature);
        _expectInvalidSignature(voters[0]); // chữ ký của người khác
        governor.castVoteWithReasonAndParamsBySig(
            id, FOR, voters[0], "ung ho", "", _sign(voterKeys[1], _extendedDigest(FOR, "ung ho", "", 0))
        );
        _expectInvalidSignature(voters[0]); // chữ ký thường không dùng thay chữ ký mở rộng
        governor.castVoteWithReasonAndParamsBySig(id, FOR, voters[0], "", "", _signBallot(0, id, FOR, 0));

        vm.prank(relayer);
        assertEq(governor.castVoteWithReasonAndParamsBySig(id, FOR, voters[0], "ung ho", "", signature), 200_000 ether);
        _expectInvalidSignature(voters[0]); // dùng lại
        governor.castVoteWithReasonAndParamsBySig(id, FOR, voters[0], "ung ho", "", signature);
    }

    // ------------------------------- dạng chữ ký và loại ví -------------------------------

    /// @dev Mỗi chữ ký ECDSA có một bản "đối xứng" (s cao) cũng khớp về mặt toán học; contract chỉ nhận bản s thấp.
    function test_RevertWhenSignatureIsMalleable() public {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(voterKeys[0], _ballotDigest(address(governor), id, FOR, voters[0], 0));
        uint256 curveOrder = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        bytes memory highS = abi.encodePacked(r, bytes32(curveOrder - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        _expectInvalidSignature(voters[0]);
        governor.castVoteBySig(id, FOR, voters[0], highS);
    }

    /// @dev Ví thường đã gắn code (EIP-7702) được kiểm theo ERC-1271. Code đó không hỗ trợ ERC-1271 thì chữ ký bị từ
    ///      chối dù ký đúng khóa; người dùng vẫn tự gửi phiếu được. Web phải báo rõ trường hợp này.
    function test_WalletWithCodeButNoErc1271MustVoteDirectly() public {
        vm.etch(voters[0], address(token).code); // code bất kỳ không có isValidSignature
        bytes memory signature = _signBallot(0, id, FOR, 0);
        _expectInvalidSignature(voters[0]);
        governor.castVoteBySig(id, FOR, voters[0], signature);
        _vote(0, id, FOR);
        assertTrue(governor.hasVoted(id, voters[0]));
    }
}
