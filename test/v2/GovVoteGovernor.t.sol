// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";
import {ReentrantRecipient} from "./mocks/V2Mocks.sol";
import {V2TestBase} from "./V2TestBase.sol";

/// @title GovVoteGovernorTest
/// @notice Vòng đời, quorum, quyền hủy, quyền trên quỹ và các đường tấn công phần thực thi.
contract GovVoteGovernorTest is V2TestBase {
    function setUp() public {
        _deployV2(VOTING_DELAY, VOTING_PERIOD);
    }

    // =============================== cấu hình ===============================

    function test_ConfigurationMatchesDesign() public view {
        assertEq(governor.name(), "GovVote");
        assertEq(governor.votingDelay(), 15);
        assertEq(governor.votingPeriod(), 7_200);
        assertEq(governor.proposalThreshold(), 1_000 ether);
        assertEq(governor.quorumNumerator(), 30);
        assertEq(governor.quorumDenominator(), 100);
        assertEq(governor.quorum(block.number - 1), 300_000 ether);
        assertEq(governor.proposalGuardian(), guardian);
        assertEq(governor.timelock(), address(timelock));
        assertEq(address(governor.token()), address(token));
        assertEq(governor.CLOCK_MODE(), "mode=blocknumber&from=default");
        assertEq(governor.COUNTING_MODE(), "support=bravo&quorum=for,abstain");
        assertEq(timelock.getMinDelay(), 1 hours);
        assertLe(address(governor).code.length, 24_576, "vuot gioi han EIP-170");
    }

    function test_RevertWhenInvalidConfiguration() public {
        IVotes votes = IVotes(address(token));
        bytes4 invalid = GovVoteGovernor.InvalidConfiguration.selector;

        vm.expectRevert(invalid); // threshold = 0
        new GovVoteGovernor(votes, timelock, 15, 7_200, 0, 30, guardian);
        vm.expectRevert(invalid); // quorum = 0%
        new GovVoteGovernor(votes, timelock, 15, 7_200, THRESHOLD, 0, guardian);
        vm.expectRevert(invalid); // guardian = 0
        new GovVoteGovernor(votes, timelock, 15, 7_200, THRESHOLD, 30, address(0));

        address[] memory none = new address[](0);
        TimelockController noDelay = new TimelockController(0, none, none, address(this));
        vm.expectRevert(invalid); // khóa chờ = 0
        new GovVoteGovernor(votes, noDelay, 15, 7_200, THRESHOLD, 30, guardian);

        // Ba trường hợp OpenZeppelin tự chặn.
        vm.expectRevert(); // token không phải contract
        new GovVoteGovernor(IVotes(recipient), timelock, 15, 7_200, THRESHOLD, 30, guardian);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorInvalidVotingPeriod.selector, 0));
        new GovVoteGovernor(votes, timelock, 15, 0, THRESHOLD, 30, guardian);
        vm.expectRevert(); // quorum > 100%
        new GovVoteGovernor(votes, timelock, 15, 7_200, THRESHOLD, 101, guardian);
    }

    // =============================== vòng đời ===============================

    /// @dev Mốc block viết bằng SỐ của đặc tả, không hỏi contract: contract tính sai thời gian thì test phải đỏ.
    function test_TimelineUsesDesignNumbers() public {
        uint256 created = block.number;
        uint256 id = _proposeGrant(1 ether, "moc thoi gian");
        assertEq(governor.proposalSnapshot(id), created + 15);
        assertEq(governor.proposalDeadline(id), created + 15 + 7_200);

        vm.roll(created + 15); // block snapshot: chưa nhận phiếu
        _expectUnexpectedState(id, IGovernor.ProposalState.Pending, _bit(IGovernor.ProposalState.Active));
        _vote(0, id, FOR);
        vm.roll(created + 16); // block đầu tiên nhận phiếu
        _vote(0, id, FOR);
        vm.roll(created + 7_215); // block cuối cùng nhận phiếu
        _vote(1, id, FOR);
        vm.roll(created + 7_216);
        _expectUnexpectedState(id, IGovernor.ProposalState.Succeeded, _bit(IGovernor.ProposalState.Active));
        _vote(2, id, FOR);
    }

    function test_FullLifecycleMovesTreasury() public {
        uint256 id = _proposeGrant(5_000 ether, "Tai tro workshop");
        assertEq(id, 1, "id phai bat dau tu 1");
        _assertState(id, IGovernor.ProposalState.Pending);

        _rollToActive(id);
        _assertState(id, IGovernor.ProposalState.Active);
        _vote(0, id, FOR);
        _vote(1, id, FOR);
        _vote(2, id, AGAINST);

        vm.roll(governor.proposalDeadline(id)); // block deadline vẫn nhận phiếu
        _vote(3, id, ABSTAIN);
        _rollPastDeadline(id);
        _assertState(id, IGovernor.ProposalState.Succeeded);

        governor.queue(id);
        _assertState(id, IGovernor.ProposalState.Queued);
        assertEq(governor.proposalEta(id), block.timestamp + 1 hours);

        vm.warp(governor.proposalEta(id));
        vm.expectEmit(address(governor));
        emit IGovernor.ProposalExecuted(id);
        vm.prank(makeAddr("nguoi la")); // ai cũng bấm được, không cần có GOV
        governor.execute(id);

        _assertState(id, IGovernor.ProposalState.Executed);
        assertEq(token.balanceOf(recipient), 5_000 ether);
        assertEq(token.balanceOf(address(timelock)), TREASURY_GOV - 5_000 ether);
        (uint256 against, uint256 forVotes, uint256 abstain) = governor.proposalVotes(id);
        assertEq(forVotes, 450_000 ether);
        assertEq(against, 200_000 ether);
        assertEq(abstain, 150_000 ether);
    }

    function test_ExecuteMovesEth() public {
        uint256 id = _propose(voters[0], recipient, 0.25 ether, "", "Tra tien server");
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        governor.execute(id);
        assertEq(recipient.balance, 0.25 ether);
        assertEq(address(timelock).balance, 0.75 ether);
    }

    function test_ProposalIdsAreSequentialAndActionsStored() public {
        assertEq(_proposeGrant(1 ether, "a"), 1);
        assertEq(_proposeGrant(2 ether, "b"), 2);
        assertEq(governor.proposalCount(), 2);
        (address[] memory targets, uint256[] memory values, bytes[] memory calldatas, bytes32 descriptionHash) =
            governor.proposalDetails(2);
        assertEq(targets[0], address(token));
        assertEq(values[0], 0);
        assertEq(calldatas[0], abi.encodeCall(IERC20.transfer, (recipient, 2 ether)));
        assertEq(descriptionHash, keccak256("b"));
    }

    function test_RevertWhenProposalDuplicated() public {
        uint256 id = _proposeGrant(1 ether, "a");
        (address[] memory t, uint256[] memory v, bytes[] memory c) =
            _action(address(token), 0, abi.encodeCall(IERC20.transfer, (recipient, 1 ether)));
        vm.expectRevert(
            abi.encodeWithSelector(
                IGovernor.GovernorUnexpectedProposalState.selector, id, IGovernor.ProposalState.Pending, bytes32(0)
            )
        );
        vm.prank(voters[1]);
        governor.propose(t, v, c, "a");
        assertEq(governor.proposalCount(), 1);
    }

    function test_RevertWhenProposalHasNoAction() public {
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorInvalidProposalLength.selector, 0, 0, 0));
        vm.prank(voters[0]);
        governor.propose(new address[](0), new uint256[](0), new bytes[](0), "chi hoi y kien");
    }

    /// @dev Biên ngưỡng: đúng 1.000 GOV thì tạo được, thiếu 1 đơn vị nhỏ nhất thì không.
    function test_ThresholdBoundary() public {
        vm.prank(voters[0]);
        assertTrue(token.transfer(recipient, THRESHOLD - 1));
        vm.prank(recipient);
        token.delegate(recipient);
        vm.roll(block.number + 1);
        (address[] memory t, uint256[] memory v, bytes[] memory c) = _action(recipient, 1, "");
        vm.expectRevert(
            abi.encodeWithSelector(
                IGovernor.GovernorInsufficientProposerVotes.selector, recipient, THRESHOLD - 1, THRESHOLD
            )
        );
        vm.prank(recipient);
        governor.propose(t, v, c, "thieu 1 don vi");

        vm.prank(voters[0]);
        assertTrue(token.transfer(recipient, 1));
        vm.roll(block.number + 1);
        vm.prank(recipient);
        assertEq(governor.propose(t, v, c, "du nguong"), 1);
    }

    function test_RevertWhenBelowThreshold() public {
        (address[] memory t, uint256[] memory v, bytes[] memory c) = _action(recipient, 1, "");
        vm.expectRevert(
            abi.encodeWithSelector(IGovernor.GovernorInsufficientProposerVotes.selector, recipient, 0, THRESHOLD)
        );
        vm.prank(recipient);
        governor.propose(t, v, c, "khong du quyen");
    }

    /// @dev Đuôi "#proposer=0x..." chặn người khác chép nội dung rồi gửi trước để chiếm quyền hủy.
    function test_ProposerSuffixBlocksFrontRunning() public {
        string memory description = string.concat("Tai tro#proposer=", vm.toString(voters[0]));
        (address[] memory t, uint256[] memory v, bytes[] memory c) = _action(recipient, 1, "");
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorRestrictedProposer.selector, voters[1]));
        vm.prank(voters[1]);
        governor.propose(t, v, c, description);

        vm.prank(voters[0]);
        assertEq(governor.propose(t, v, c, description), 1);
    }

    // =============================== quorum và Abstain ===============================

    /// @dev Yêu cầu chính của cơ chế kinh tế v2: không ví demo nào một mình đạt quorum, hai ví bất kỳ thì đạt.
    function test_NoSingleWalletPassesButAnyPairDoes() public {
        for (uint256 i = 0; i < 4; i++) {
            uint256 id = _proposeGrant(1 ether, string.concat("mot vi ", vm.toString(i)));
            _rollToActive(id);
            _vote(i, id, FOR);
            _rollPastDeadline(id);
            _assertState(id, IGovernor.ProposalState.Defeated);

            for (uint256 j = i + 1; j < 4; j++) {
                id = _proposeGrant(1 ether, string.concat("hai vi ", vm.toString(i), vm.toString(j)));
                _rollToActive(id);
                _vote(i, id, FOR);
                _vote(j, id, FOR);
                _rollPastDeadline(id);
                _assertState(id, IGovernor.ProposalState.Succeeded);
            }
        }
    }

    /// @dev Phiếu trắng giúp đạt quorum nhưng không nghiêng về bên nào.
    function test_AbstainCountsTowardQuorum() public {
        uint256 id = _proposeGrant(1 ether, "abstain");
        _rollToActive(id);
        _vote(0, id, FOR); // 200k, chưa đủ 300k
        _vote(1, id, ABSTAIN); // thêm 250k: đủ
        _rollPastDeadline(id);
        _assertState(id, IGovernor.ProposalState.Succeeded);
    }

    /// @dev Khác v1: phiếu Against KHÔNG giúp đạt quorum. Ở v1, 350k tham gia là đủ.
    function test_AgainstDoesNotCountTowardQuorum() public {
        uint256 id = _proposeGrant(1 ether, "against");
        _rollToActive(id);
        _vote(0, id, FOR); // 200k
        _vote(3, id, AGAINST); // 150k
        _rollPastDeadline(id);
        _assertState(id, IGovernor.ProposalState.Defeated);
    }

    function test_TieAndAbstainOnlyAreDefeated() public {
        uint256 tie = _proposeGrant(1 ether, "hoa phieu");
        uint256 blank = _proposeGrant(1 ether, "toan phieu trang");
        _rollToActive(blank);
        _vote(0, tie, FOR); // 200k For
        _vote(2, tie, AGAINST); // 200k Against
        _vote(1, tie, ABSTAIN); // đủ quorum nhưng For không lớn hơn Against
        _vote(0, blank, ABSTAIN);
        _vote(1, blank, ABSTAIN);
        _rollPastDeadline(blank);
        _assertState(tie, IGovernor.ProposalState.Defeated);
        _assertState(blank, IGovernor.ProposalState.Defeated);
    }

    /// @dev Biên chính xác: đúng 300.000 GOV thì đạt, thiếu 1 đơn vị nhỏ nhất thì không.
    function test_QuorumBoundary() public {
        vm.startPrank(voters[1]);
        assertTrue(token.transfer(voters[0], 100_000 ether)); // Alice có đúng 300k
        vm.stopPrank();
        vm.roll(block.number + 1);
        uint256 exact = _proposeGrant(1 ether, "du 300k");
        _rollToActive(exact);
        _vote(0, exact, FOR);

        vm.prank(voters[0]);
        assertTrue(token.transfer(recipient, 1));
        vm.roll(block.number + 1);
        uint256 oneShort = _proposeGrant(1 ether, "thieu 1 don vi");
        _rollToActive(oneShort);
        _vote(0, oneShort, FOR);
        _rollPastDeadline(oneShort);

        _assertState(exact, IGovernor.ProposalState.Succeeded);
        _assertState(oneShort, IGovernor.ProposalState.Defeated);
    }

    /// @dev Quorum trong contract là 30% TỔNG CUNG, kể cả GOV của quỹ dù quỹ không delegate nên không có phiếu.
    function test_TreasuryHasNoVotesButStaysInQuorumSupply() public view {
        assertEq(token.getVotes(address(timelock)), 0);
        assertEq(governor.quorum(block.number - 1), (token.totalSupply() * 30) / 100);
    }

    function test_TokensBoughtAfterSnapshotDoNotCount() public {
        uint256 id = _proposeGrant(1 ether, "mua sau snapshot");
        _rollToActive(id);
        vm.prank(voters[1]);
        assertTrue(token.transfer(voters[0], 250_000 ether));
        vm.roll(block.number + 1);
        _vote(0, id, FOR);
        (, uint256 forVotes,) = governor.proposalVotes(id);
        assertEq(forVotes, 200_000 ether, "phai dung quyen tai snapshot");
    }

    function test_RevertWhenVotingTwiceOrInvalidSupport() public {
        uint256 id = _proposeGrant(1 ether, "bo hai lan");
        _rollToActive(id);
        vm.expectRevert(IGovernor.GovernorInvalidVoteType.selector);
        _vote(0, id, 3);
        _vote(0, id, FOR);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorAlreadyCastVote.selector, voters[0]));
        _vote(0, id, AGAINST);
    }

    // =============================== quyền hủy ===============================

    function test_ProposerCancelsOnlyWhilePending() public {
        uint256 id = _proposeGrant(1 ether, "tu huy");
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorUnableToCancel.selector, id, voters[1]));
        vm.prank(voters[1]);
        governor.cancel(id);

        vm.prank(voters[0]);
        governor.cancel(id);
        _assertState(id, IGovernor.ProposalState.Canceled);

        id = _proposeGrant(1 ether, "het quyen tu huy");
        _rollToActive(id);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorUnableToCancel.selector, id, voters[0]));
        vm.prank(voters[0]);
        governor.cancel(id);
    }

    function test_GuardianCancelsAtEveryStageBeforeExecution() public {
        uint256 pending = _proposeGrant(1 ether, "pending");
        _guardianCancels(pending);

        uint256 active = _proposeGrant(1 ether, "active");
        _rollToActive(active);
        _guardianCancels(active);

        uint256 succeeded = _proposeGrant(1 ether, "succeeded");
        _rollToActive(succeeded);
        _vote(0, succeeded, FOR);
        _vote(1, succeeded, FOR);
        _rollPastDeadline(succeeded);
        _guardianCancels(succeeded);

        uint256 queued = _proposeGrant(1 ether, "queued");
        _passAndQueue(queued);
        uint256 eta = governor.proposalEta(queued);
        bytes32 operation = _timelockId(queued);
        assertTrue(timelock.isOperationPending(operation));
        _guardianCancels(queued);
        assertFalse(timelock.isOperation(operation), "lenh trong Timelock phai bi xoa");
        vm.warp(eta + 1);
        _expectUnexpectedState(
            queued,
            IGovernor.ProposalState.Canceled,
            _bit(IGovernor.ProposalState.Succeeded) | _bit(IGovernor.ProposalState.Queued)
        );
        governor.execute(queued);
        assertEq(token.balanceOf(recipient), 0, "quy khong duoc chi sau khi huy");
    }

    function _guardianCancels(uint256 id) internal {
        vm.prank(guardian);
        governor.cancel(id);
        _assertState(id, IGovernor.ProposalState.Canceled);
    }

    function test_GuardianCannotCancelAfterExecution() public {
        uint256 id = _proposeGrant(1 ether, "da chi");
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        governor.execute(id);
        // Cho phép mọi trạng thái trừ Canceled, Expired, Executed.
        bytes32 cancelable = bytes32(uint256(type(uint8).max)) ^ _bit(IGovernor.ProposalState.Canceled)
            ^ _bit(IGovernor.ProposalState.Expired) ^ _bit(IGovernor.ProposalState.Executed);
        _expectUnexpectedState(id, IGovernor.ProposalState.Executed, cancelable);
        vm.prank(guardian);
        governor.cancel(id);
    }

    /// @dev Guardian không có quyền nào khác: không xếp lịch, không đổi tham số, không tự đổi guardian.
    function test_GuardianHasNoOtherPower() public {
        vm.startPrank(guardian);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, guardian, timelock.PROPOSER_ROLE()
            )
        );
        timelock.schedule(recipient, 1 ether, "", 0, 0, 1 hours);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorOnlyExecutor.selector, guardian));
        governor.setProposalGuardian(recipient);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorOnlyExecutor.selector, guardian));
        governor.updateQuorumNumerator(1);
        vm.stopPrank();
    }

    function test_GovernanceReplacesGuardian() public {
        uint256 id = _propose(
            voters[0], address(governor), 0, abi.encodeCall(governor.setProposalGuardian, (recipient)), "Doi guardian"
        );
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        governor.execute(id);
        assertEq(governor.proposalGuardian(), recipient);
    }

    /// @dev Giới hạn đã biết, ghi trong threat model: guardian chặn được cả proposal thay chính nó.
    function test_KnownLimit_GuardianCanBlockItsOwnReplacement() public {
        uint256 id = _propose(
            voters[0], address(governor), 0, abi.encodeCall(governor.setProposalGuardian, (recipient)), "Doi guardian"
        );
        _passAndQueue(id);
        _guardianCancels(id);
        assertEq(governor.proposalGuardian(), guardian);
    }

    // =============================== quyền trên quỹ ===============================

    function test_DeployerAndOutsidersHaveNoRole() public view {
        bytes32[4] memory roles = [
            timelock.DEFAULT_ADMIN_ROLE(), timelock.PROPOSER_ROLE(), timelock.CANCELLER_ROLE(), timelock.EXECUTOR_ROLE()
        ];
        address[8] memory accounts =
            [deployer, guardian, voters[0], voters[1], voters[2], voters[3], recipient, address(0)];
        for (uint256 r = 0; r < roles.length; r++) {
            for (uint256 a = 0; a < accounts.length; a++) {
                assertFalse(timelock.hasRole(roles[r], accounts[a]), "vi ngoai governor con quyen");
            }
        }
        assertTrue(timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), address(timelock)));
        assertTrue(timelock.hasRole(timelock.PROPOSER_ROLE(), address(governor)));
        assertTrue(timelock.hasRole(timelock.CANCELLER_ROLE(), address(governor)));
        assertTrue(timelock.hasRole(timelock.EXECUTOR_ROLE(), address(governor)));
    }

    /// @dev Ai cũng gọi được governor.execute, nhưng không ai gọi thẳng timelock để né event ProposalExecuted.
    function test_RevertWhenExecutingDirectlyOnTimelock() public {
        uint256 id = _proposeGrant(1 ether, "goi thang timelock");
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        (address[] memory t, uint256[] memory v, bytes[] memory c, bytes32 descriptionHash) =
            governor.proposalDetails(id);
        bytes32 salt = bytes20(address(governor)) ^ descriptionHash;
        assertTrue(timelock.isOperationReady(_timelockId(id)), "salt sai");

        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, recipient, timelock.EXECUTOR_ROLE()
            )
        );
        vm.prank(recipient);
        timelock.executeBatch(t, v, c, 0, salt);
    }

    function test_SettingsChangeOnlyThroughGovernance() public {
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorOnlyExecutor.selector, deployer));
        vm.prank(deployer);
        governor.setVotingPeriod(1);
        vm.expectRevert(abi.encodeWithSelector(TimelockController.TimelockUnauthorizedCaller.selector, deployer));
        vm.prank(deployer);
        timelock.updateDelay(0);

        uint256 id = _propose(
            voters[0], address(governor), 0, abi.encodeCall(governor.setVotingDelay, (30)), "Tang thoi gian cho"
        );
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        governor.execute(id);
        assertEq(governor.votingDelay(), 30);
    }

    /// @dev Đổi quorum không được làm thay đổi kết quả của proposal đã chốt snapshot trước đó.
    function test_QuorumChangeDoesNotRewritePastProposals() public {
        uint256 old = _proposeGrant(1 ether, "mot vi, quorum cu");
        uint256 change = _propose(
            voters[0], address(governor), 0, abi.encodeCall(governor.updateQuorumNumerator, (10)), "Ha quorum"
        );
        _rollToActive(change);
        _vote(0, old, FOR); // 200k: dưới 30%, trên 10%
        _vote(0, change, FOR);
        _vote(1, change, FOR);
        _rollPastDeadline(change);
        governor.queue(change);
        vm.warp(governor.proposalEta(change));
        governor.execute(change);

        assertEq(governor.quorumNumerator(), 10);
        _assertState(old, IGovernor.ProposalState.Defeated);
    }

    function test_RevertWhenSendingEthToGovernor() public {
        vm.deal(recipient, 1 ether);
        vm.prank(recipient);
        (bool ok,) = address(governor).call{value: 1 ether}("");
        assertFalse(ok, "ETH gui nham vao governor phai bi tu choi");
    }

    // =============================== đường tấn công phần thực thi ===============================

    function test_RevertWhenExecutingTooEarly() public {
        uint256 id = _proposeGrant(1 ether, "chay som");
        _expectUnexpectedState(id, IGovernor.ProposalState.Pending, _bit(IGovernor.ProposalState.Succeeded));
        governor.queue(id);
        _rollToActive(id);
        _vote(0, id, FOR);
        _vote(1, id, FOR);
        _expectUnexpectedState(id, IGovernor.ProposalState.Active, _bit(IGovernor.ProposalState.Succeeded));
        governor.queue(id);
        _rollPastDeadline(id);
        bytes32 operation = _timelockId(id);
        vm.expectRevert(_operationNotReady(operation)); // Succeeded nhưng chưa xếp lịch
        governor.execute(id);
        governor.queue(id);
        vm.warp(governor.proposalEta(id) - 1);
        vm.expectRevert(_operationNotReady(operation)); // còn 1 giây
        governor.execute(id);
        assertEq(token.balanceOf(recipient), 0);
    }

    function test_RevertWhenQueueingDefeated() public {
        uint256 id = _proposeGrant(1 ether, "thua");
        _rollToActive(id);
        _vote(1, id, AGAINST);
        _rollPastDeadline(id);
        _expectUnexpectedState(id, IGovernor.ProposalState.Defeated, _bit(IGovernor.ProposalState.Succeeded));
        governor.queue(id);
    }

    function test_RevertWhenExecutingTwice() public {
        uint256 id = _proposeGrant(1 ether, "hai lan");
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        governor.execute(id);
        _expectUnexpectedState(
            id,
            IGovernor.ProposalState.Executed,
            _bit(IGovernor.ProposalState.Succeeded) | _bit(IGovernor.ProposalState.Queued)
        );
        governor.execute(id);
        assertEq(token.balanceOf(recipient), 1 ether);
    }

    function test_ReentrancyCannotDrainTreasury() public {
        ReentrantRecipient attacker = new ReentrantRecipient(governor);
        uint256 id = _propose(voters[0], address(attacker), 0.1 ether, "", "tra cho attacker");
        attacker.arm(id);
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        governor.execute(id);
        assertTrue(attacker.attempted(), "attacker phai that su thu goi lai");
        assertFalse(attacker.reentrySucceeded());
        assertEq(address(attacker).balance, 0.1 ether);
        assertEq(address(timelock).balance, 0.9 ether);
    }

    /// @dev Quỹ thiếu tiền: cả giao dịch hoàn lại, proposal vẫn Queued, nạp thêm thì chạy lại được.
    function test_FailedExecutionRevertsAndCanRetry() public {
        uint256 id = _proposeGrant(TREASURY_GOV + 1, "chi qua quy");
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        vm.expectRevert();
        governor.execute(id);
        _assertState(id, IGovernor.ProposalState.Queued);
        assertEq(token.balanceOf(address(timelock)), TREASURY_GOV);

        vm.prank(voters[3]);
        assertTrue(token.transfer(address(timelock), 1));
        governor.execute(id);
        assertEq(token.balanceOf(recipient), TREASURY_GOV + 1);
    }

    /// @dev Proposal nhiều hành động: một hành động lỗi thì không hành động nào có hiệu lực.
    function test_MultiActionProposalIsAtomic() public {
        address[] memory t = new address[](2);
        uint256[] memory v = new uint256[](2);
        bytes[] memory c = new bytes[](2);
        (t[0], c[0]) = (address(token), abi.encodeCall(IERC20.transfer, (recipient, 1 ether)));
        (t[1], v[1]) = (recipient, 2 ether); // quỹ chỉ có 1 ETH
        vm.prank(voters[0]);
        uint256 id = governor.propose(t, v, c, "hai hanh dong");
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        vm.expectRevert();
        governor.execute(id);
        assertEq(token.balanceOf(recipient), 0);
        assertEq(recipient.balance, 0);
    }

    function _operationNotReady(bytes32 operation) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(
            TimelockController.TimelockUnexpectedOperationState.selector,
            operation,
            bytes32(1 << uint8(TimelockController.OperationState.Ready))
        );
    }
}
