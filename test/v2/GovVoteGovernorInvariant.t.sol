// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {GovToken} from "../../src/GovToken.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";
import {V2TestBase} from "./V2TestBase.sol";

/// @title GovVoteGovernorHandler
/// @notice Foundry gọi ngẫu nhiên các hàm ở đây. Handler tự bỏ qua hành động vô nghĩa, KHÔNG bọc try/catch:
///         với fail-on-revert = true, một lời gọi hợp lệ mà contract revert sẽ làm invariant đỏ.
/// @dev Bài học từ bộ v1: chỉ 25% lượt chạm kết quả Succeeded, vì từng bước đều ngẫu nhiên nên hiếm khi một
///      proposal đi hết vòng đời. Ở đây thêm `advance`: chọn ngẫu nhiên MỘT proposal rồi làm đúng bước kế tiếp của
///      nó. Phiếu vẫn ngẫu nhiên (nghiêng về For), nên Defeated vẫn xảy ra thường xuyên.
contract GovVoteGovernorHandler is Test {
    uint256 internal constant MAX_PROPOSALS = 6;
    bytes32 internal constant BALLOT_TYPEHASH =
        keccak256("Ballot(uint256 proposalId,uint8 support,address voter,uint256 nonce)");

    GovToken internal immutable token;
    GovVoteGovernor internal immutable governor;
    TimelockController internal immutable timelock;
    address internal immutable guardian;
    address internal immutable sink;
    bytes32 internal immutable domainSeparator;
    address[4] internal voters;
    uint256[4] internal voterKeys;

    // ------------------------------- ghost state -------------------------------
    uint256 public proposalCount;
    /// @notice Tổng GOV và ETH mà các proposal ĐÃ thực thi xin chi.
    uint256 public ghostPaid;
    uint256 public ghostPaidEth;
    mapping(uint256 id => bool) public ghostIsEth;
    mapping(uint256 id => uint256) public ghostAmount;
    mapping(uint256 id => uint256) public ghostExecutions;
    /// @notice Tổng trọng số theo lựa chọn: 0 Against, 1 For, 2 Abstain.
    mapping(uint256 id => uint256[3]) internal ghostTally;
    mapping(uint256 id => mapping(address voter => uint256)) public ghostVoteCount;
    mapping(address voter => uint256) public ghostSignedVotes;

    // ---------------- độ phủ: đã từng thấy trạng thái nào (không tham gia bất biến) ----------------
    mapping(uint256 state => bool) public reached;

    constructor(
        GovToken token_,
        GovVoteGovernor governor_,
        address guardian_,
        address sink_,
        address[4] memory voters_,
        uint256[4] memory voterKeys_
    ) {
        token = token_;
        governor = governor_;
        timelock = TimelockController(payable(governor_.timelock()));
        guardian = guardian_;
        sink = sink_;
        voters = voters_;
        voterKeys = voterKeys_;
        domainSeparator = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("GovVote"),
                keccak256("1"),
                block.chainid,
                address(governor_)
            )
        );
    }

    function tally(uint256 id, uint8 support) external view returns (uint256) {
        return ghostTally[id][support];
    }

    modifier observe() {
        _;
        for (uint256 id = 1; id <= proposalCount; id++) {
            reached[uint256(governor.state(id))] = true;
        }
    }

    /// @dev Tìm một proposal đang ở `wanted`, bắt đầu từ vị trí ngẫu nhiên. Trả 0 nếu không có.
    function _find(uint256 seed, IGovernor.ProposalState wanted) internal view returns (uint256) {
        uint256 start = proposalCount == 0 ? 0 : seed % proposalCount;
        for (uint256 i = 0; i < proposalCount; i++) {
            uint256 id = (start + i) % proposalCount + 1;
            if (governor.state(id) == wanted) return id;
        }
        return 0;
    }

    // ------------------------------- hành động -------------------------------

    /// @dev 1/4 proposal chi ETH, còn lại chi GOV.
    function propose(uint256 voterSeed, uint256 amount) public observe {
        address proposer = voters[voterSeed % 4];
        bool payEth = (voterSeed >> 8) % 4 == 0;
        if (proposalCount == MAX_PROPOSALS) return;
        if (token.getPastVotes(proposer, block.number - 1) < governor.proposalThreshold()) return;

        amount = bound(amount, 1, payEth ? 0.1 ether : 20_000 ether);
        address[] memory targets = new address[](1);
        uint256[] memory values = new uint256[](1);
        bytes[] memory calldatas = new bytes[](1);
        if (payEth) (targets[0], values[0]) = (sink, amount);
        else (targets[0], calldatas[0]) = (address(token), abi.encodeCall(IERC20.transfer, (sink, amount)));
        vm.prank(proposer);
        uint256 id = governor.propose(targets, values, calldatas, vm.toString(proposalCount));
        assertEq(id, ++proposalCount, "id khong tuan tu");
        ghostAmount[id] = amount;
        ghostIsEth[id] = payEth;
    }

    function vote(uint256 idSeed, uint256 voterSeed, uint8 support, bool bySignature) public observe {
        uint256 id = _find(idSeed, IGovernor.ProposalState.Active);
        if (id != 0) _castVote(id, voterSeed % 4, support % 3, bySignature);
    }

    /// @notice Mọi ví chưa bỏ phiếu đều bỏ. Mỗi ví: 5/8 For, 1/8 Abstain, 2/8 Against.
    function voteAll(uint256 idSeed, uint256 choices) public observe {
        uint256 id = _find(idSeed, IGovernor.ProposalState.Active);
        if (id != 0) _voteAll(id, choices);
    }

    function _voteAll(uint256 id, uint256 choices) internal {
        for (uint256 i = 0; i < 4; i++) {
            uint256 dice = (choices >> (8 * i)) % 8;
            _castVote(id, i, dice < 5 ? 1 : dice == 5 ? 2 : 0, (choices >> (128 + i)) & 1 == 1);
        }
    }

    function _castVote(uint256 id, uint256 voterIndex, uint8 support, bool bySignature) internal {
        address voter = voters[voterIndex];
        if (governor.hasVoted(id, voter)) return;

        uint256 weight;
        if (bySignature) {
            bytes32 structHash = keccak256(abi.encode(BALLOT_TYPEHASH, id, support, voter, governor.nonces(voter)));
            (uint8 v, bytes32 r, bytes32 s) =
                vm.sign(voterKeys[voterIndex], keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash)));
            weight = governor.castVoteBySig(id, support, voter, abi.encodePacked(r, s, v));
            ghostSignedVotes[voter]++;
        } else {
            vm.prank(voter);
            weight = governor.castVote(id, support);
        }
        assertEq(weight, token.getPastVotes(voter, governor.proposalSnapshot(id)), "sai trong so");
        ghostTally[id][support] += weight;
        ghostVoteCount[id][voter]++;
    }

    /// @notice Chuyển tối đa 10% số dư giữa các ví, kể cả giữa lúc đang bỏ phiếu.
    function transferTokens(uint256 fromSeed, uint256 toSeed, uint256 amount) public observe {
        address from = voters[fromSeed % 4];
        amount = bound(amount, 0, token.balanceOf(from) / 10);
        vm.prank(from);
        assertTrue(token.transfer(voters[toSeed % 4], amount));
    }

    function roll(uint256 blocks) public observe {
        vm.roll(block.number + bound(blocks, 1, 12));
    }

    function queue(uint256 idSeed) public observe {
        uint256 id = _find(idSeed, IGovernor.ProposalState.Succeeded);
        if (id != 0) governor.queue(id);
    }

    /// @notice Còn trong khóa chờ thì execute phải revert; hết khóa chờ thì phải chạy được.
    function execute(uint256 idSeed, bool waitForTimelock) public observe {
        uint256 id = _find(idSeed, IGovernor.ProposalState.Queued);
        if (id != 0) _execute(id, waitForTimelock);
    }

    function _execute(uint256 id, bool waitForTimelock) internal {
        uint256 eta = governor.proposalEta(id);
        if (waitForTimelock && block.timestamp < eta) vm.warp(eta);
        if (block.timestamp < eta) {
            vm.expectRevert();
            governor.execute(id);
            return;
        }
        governor.execute(id);
        ghostExecutions[id]++;
        if (ghostIsEth[id]) ghostPaidEth += ghostAmount[id];
        else ghostPaid += ghostAmount[id];
    }

    /// @notice Thực thi lại một proposal đã Executed hoặc Canceled: phải luôn revert.
    function executeAgain(uint256 idSeed, bool canceled) public observe {
        uint256 id = _find(idSeed, canceled ? IGovernor.ProposalState.Canceled : IGovernor.ProposalState.Executed);
        if (id == 0) return;
        vm.expectRevert();
        governor.execute(id);
    }

    /// @notice Người ngoài hoặc guardian thử lấy tiền, tự cấp quyền hoặc đổi luật: phải luôn revert.
    function attack(uint256 kind, bool asGuardian) public observe {
        address attacker = asGuardian ? guardian : address(0xBAD);
        bytes memory steal = abi.encodeCall(IERC20.transfer, (attacker, 1));
        bytes32 proposerRole = timelock.PROPOSER_ROLE();
        kind %= 5;
        vm.expectRevert();
        vm.prank(attacker);
        if (kind == 0) governor.relay(address(token), 0, steal);
        else if (kind == 1) timelock.schedule(address(token), 0, steal, 0, 0, 1 hours);
        else if (kind == 2) timelock.execute(address(token), 0, steal, 0, 0);
        else if (kind == 3) timelock.grantRole(proposerRole, attacker);
        else governor.setProposalGuardian(attacker);
    }

    /// @notice Guardian hủy, chỉ 1/6 số lần gọi để không triệt tiêu các kết quả khác.
    function cancel(uint256 idSeed, uint256 dice) public observe {
        if (dice % 6 != 0) return;
        uint256 id = _find(idSeed, dice % 12 == 0 ? IGovernor.ProposalState.Queued : IGovernor.ProposalState.Pending);
        if (id == 0) return;
        vm.prank(guardian);
        governor.cancel(id);
    }

    /// @notice Làm đúng bước kế tiếp trong vòng đời của một proposal ngẫu nhiên.
    function advance(uint256 idSeed, uint256 seed) public observe {
        if (proposalCount == 0) return propose(idSeed, seed);
        uint256 id = idSeed % proposalCount + 1;
        IGovernor.ProposalState current = governor.state(id);
        if (current == IGovernor.ProposalState.Pending) {
            vm.roll(governor.proposalSnapshot(id) + 1);
        } else if (current == IGovernor.ProposalState.Active) {
            _voteAll(id, seed);
            vm.roll(governor.proposalDeadline(id) + 1);
        } else if (current == IGovernor.ProposalState.Succeeded) {
            governor.queue(id);
        } else if (current == IGovernor.ProposalState.Queued) {
            _execute(id, true);
        } else {
            propose(idSeed, seed);
        }
    }
}

/// @title GovVoteGovernorInvariantTest
/// @notice Bất biến của v2. Cửa sổ ngắn (5 / 20 block) để proposal đi hết vòng đời trong một lượt; cấu hình thật
///         (15 / 7200) đã có unit test riêng.
contract GovVoteGovernorInvariantTest is StdInvariant, V2TestBase {
    GovVoteGovernorHandler internal handler;

    function setUp() public {
        _deployV2(5, 20);
        handler = new GovVoteGovernorHandler(token, governor, guardian, recipient, voters, voterKeys);

        bytes4[] memory selectors = new bytes4[](11);
        selectors[0] = handler.propose.selector;
        selectors[1] = handler.vote.selector;
        selectors[2] = handler.voteAll.selector;
        selectors[3] = handler.transferTokens.selector;
        selectors[4] = handler.roll.selector;
        selectors[5] = handler.queue.selector;
        selectors[6] = handler.execute.selector;
        selectors[7] = handler.executeAgain.selector;
        selectors[8] = handler.cancel.selector;
        selectors[9] = handler.advance.selector;
        selectors[10] = handler.attack.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        targetContract(address(handler));
    }

    /// J1: quỹ chỉ giảm đúng bằng tổng số tiền của các proposal đã thực thi; tiền tới đúng người nhận.
    /// forge-config: default.invariant.fail-on-revert = true
    /// forge-config: default.invariant.depth = 100
    function invariant_J1_TreasuryOnlyPaysExecutedProposals() public view {
        assertEq(token.balanceOf(address(timelock)), TREASURY_GOV - handler.ghostPaid(), "J1: quy lech");
        assertEq(token.balanceOf(recipient), handler.ghostPaid(), "J1: nguoi nhan lech");
        assertEq(address(timelock).balance, 1 ether - handler.ghostPaidEth(), "J1: quy ETH lech");
        assertEq(recipient.balance, handler.ghostPaidEth(), "J1: nguoi nhan ETH lech");
    }

    /// J2: mỗi proposal thực thi tối đa một lần, và Executed khi và chỉ khi handler đã thực thi thành công.
    /// J3: Succeeded, Queued, Executed đều phải đạt quorum (For + Abstain) và For > Against, tính lại độc lập.
    /// forge-config: default.invariant.fail-on-revert = true
    /// forge-config: default.invariant.depth = 100
    function invariant_J2_J3_StateMatchesVotesAndExecutions() public view {
        for (uint256 id = 1; id <= handler.proposalCount(); id++) {
            IGovernor.ProposalState current = governor.state(id);
            uint256 executions = handler.ghostExecutions(id);
            assertLe(executions, 1, "J2: thuc thi hon mot lan");
            assertEq(executions == 1, current == IGovernor.ProposalState.Executed, "J2: Executed khong khop");

            bool passes = handler.tally(id, FOR) + handler.tally(id, ABSTAIN) >= 300_000 ether
                && handler.tally(id, FOR) > handler.tally(id, AGAINST);
            if (
                current == IGovernor.ProposalState.Succeeded || current == IGovernor.ProposalState.Queued
                    || current == IGovernor.ProposalState.Executed
            ) assertTrue(passes, "J3: thang ma khong du dieu kien");
            if (current == IGovernor.ProposalState.Defeated) assertFalse(passes, "J3: thua ma du dieu kien");
        }
    }

    /// J4: tally trong contract bằng tổng trọng số đã nhận, không vượt tổng cung; mỗi ví một phiếu mỗi proposal;
    ///     nonce chỉ tăng khi có phiếu nộp bằng chữ ký.
    /// forge-config: default.invariant.fail-on-revert = true
    /// forge-config: default.invariant.depth = 100
    function invariant_J4_TallyMatchesAcceptedVotes() public view {
        for (uint256 id = 1; id <= handler.proposalCount(); id++) {
            (uint256 against, uint256 forVotes, uint256 abstain) = governor.proposalVotes(id);
            assertEq(against, handler.tally(id, AGAINST), "J4: Against lech");
            assertEq(forVotes, handler.tally(id, FOR), "J4: For lech");
            assertEq(abstain, handler.tally(id, ABSTAIN), "J4: Abstain lech");
            assertLe(against + forVotes + abstain, token.totalSupply(), "J4: vuot tong cung");
            for (uint256 i = 0; i < 4; i++) {
                uint256 votes = handler.ghostVoteCount(id, voters[i]);
                assertLe(votes, 1, "J4: mot vi hon mot phieu");
                assertEq(governor.hasVoted(id, voters[i]), votes == 1, "J4: hasVoted lech");
            }
        }
        for (uint256 i = 0; i < 4; i++) {
            assertEq(governor.nonces(voters[i]), handler.ghostSignedVotes(voters[i]), "J4: nonce lech");
        }
    }

    /// @dev Chỉ chạy khi scripts/ci/invariant-coverage.sh đặt biến môi trường: ghi mỗi lượt một dòng cờ 0/1 để script
    ///      tính tỷ lệ lượt chạm Succeeded, Defeated, Executed, Canceled. Không ảnh hưởng `forge test` bình thường.
    function afterInvariant() public {
        string memory path = vm.envOr("INVARIANT_COVERAGE_FILE", string(""));
        if (bytes(path).length == 0) return;
        vm.writeLine(
            path,
            string.concat(
                _flag(IGovernor.ProposalState.Succeeded),
                " ",
                _flag(IGovernor.ProposalState.Defeated),
                " ",
                _flag(IGovernor.ProposalState.Executed),
                " ",
                _flag(IGovernor.ProposalState.Canceled)
            )
        );
    }

    function _flag(IGovernor.ProposalState wanted) internal view returns (string memory) {
        return handler.reached(uint256(wanted)) ? "1" : "0";
    }
}
