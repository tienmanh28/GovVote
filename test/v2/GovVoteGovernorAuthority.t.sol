// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Panic} from "@openzeppelin/contracts/utils/Panic.sol";
import {V2TestBase} from "./V2TestBase.sol";

/// @title GovVoteGovernorAuthorityTest
/// @notice Test bổ sung sau review ngày 25/12/2026 (docs/v2/review.md): ai gọi được hàm nào, và những việc một
///         proposal THẮNG làm được. Tên `test_KnownLimit_*` ghi lại giới hạn có thật, không phải điều mong muốn.
contract GovVoteGovernorAuthorityTest is V2TestBase {
    function setUp() public {
        _deployV2(VOTING_DELAY, VOTING_PERIOD);
    }

    /// @dev Mọi hàm onlyGovernance của Governor. Thêm module mới thì phải thêm vào đây.
    function _governanceCalls() internal view returns (bytes[7] memory) {
        return [
            abi.encodeCall(governor.relay, (address(token), 0, abi.encodeCall(IERC20.transfer, (recipient, 1)))),
            abi.encodeCall(governor.setVotingDelay, (1)),
            abi.encodeCall(governor.setVotingPeriod, (1)),
            abi.encodeCall(governor.setProposalThreshold, (1)),
            abi.encodeCall(governor.updateQuorumNumerator, (1)),
            abi.encodeCall(governor.updateTimelock, (TimelockController(payable(recipient)))),
            abi.encodeCall(governor.setProposalGuardian, (recipient))
        ];
    }

    function _callGovernorAs(address caller, bytes memory data) internal returns (bool ok, bytes memory result) {
        vm.prank(caller);
        (ok, result) = address(governor).call(data);
    }

    function test_EveryGovernanceFunctionRejectsOutsiders() public {
        bytes[7] memory calls = _governanceCalls();
        address[5] memory callers = [deployer, guardian, voters[1], recipient, address(governor)];
        for (uint256 i = 0; i < calls.length; i++) {
            for (uint256 j = 0; j < callers.length; j++) {
                (bool ok, bytes memory result) = _callGovernorAs(callers[j], calls[i]);
                assertFalse(ok, vm.toString(i));
                assertEq(
                    result, abi.encodeWithSelector(IGovernor.GovernorOnlyExecutor.selector, callers[j]), vm.toString(i)
                );
            }
        }
    }

    /// @dev Ngay cả Timelock cũng không gọi được nếu lệnh đó không nằm trong một proposal đang thực thi.
    function test_EveryGovernanceFunctionRejectsTimelockOutsideAProposal() public {
        bytes[7] memory calls = _governanceCalls();
        for (uint256 i = 0; i < calls.length; i++) {
            (bool ok, bytes memory result) = _callGovernorAs(address(timelock), calls[i]);
            assertFalse(ok, vm.toString(i));
            assertEq(result, abi.encodeWithSignature("Panic(uint256)", Panic.EMPTY_ARRAY_POP), vm.toString(i));
        }
    }

    /// @dev Phiếu bỏ kèm `params` vẫn được đếm nhưng phát event KHÁC: Verify và indexer phải nghe cả hai.
    function test_VoteWithParamsEmitsADifferentEvent() public {
        uint256 id = _proposeGrant(1 ether, "phieu co params");
        _rollToActive(id);
        vm.expectEmit(address(governor));
        emit IGovernor.VoteCastWithParams(voters[0], id, FOR, 200_000 ether, "ly do", hex"01");
        vm.prank(voters[0]);
        governor.castVoteWithReasonAndParams(id, FOR, "ly do", hex"01");
        (, uint256 forVotes,) = governor.proposalVotes(id);
        assertEq(forVotes, 200_000 ether);
    }

    // =============================== việc một proposal thắng làm được ===============================

    function _executeWinning(address target, bytes memory data, string memory description) internal {
        uint256 id = _propose(voters[0], target, 0, data, description);
        _passAndQueue(id);
        vm.warp(governor.proposalEta(id));
        governor.execute(id);
    }

    /// @dev Một proposal thắng dùng relay để xếp thêm lệnh chi NGOÀI luồng Governor: guardian không hủy được lệnh đó
    ///      và khi chạy không có ProposalExecuted. Web phải cảnh báo mạnh; indexer phải nghe thêm event của Timelock.
    function test_KnownLimit_RelayCanScheduleOutsideGovernor() public {
        bytes memory pay = abi.encodeCall(IERC20.transfer, (recipient, 7 ether));
        bytes memory schedule =
            abi.encodeCall(timelock.schedule, (address(token), 0, pay, bytes32(0), bytes32(0), TIMELOCK_DELAY));
        _executeWinning(
            address(governor), abi.encodeCall(governor.relay, (address(timelock), 0, schedule)), "relay xep lenh"
        );
        bytes32 operation = timelock.hashOperation(address(token), 0, pay, bytes32(0), bytes32(0));
        assertTrue(timelock.isOperationPending(operation));

        vm.prank(guardian);
        vm.expectRevert(); // guardian không có CANCELLER_ROLE trên Timelock
        timelock.cancel(operation);

        vm.warp(block.timestamp + TIMELOCK_DELAY);
        vm.prank(recipient);
        vm.expectRevert(); // người ngoài vẫn không tự chạy được: EXECUTOR chỉ là Governor
        timelock.execute(address(token), 0, pay, bytes32(0), bytes32(0));

        // Cần thêm MỘT proposal thắng nữa để chạy lệnh đó.
        bytes memory run = abi.encodeCall(timelock.execute, (address(token), 0, pay, bytes32(0), bytes32(0)));
        _executeWinning(
            address(governor), abi.encodeCall(governor.relay, (address(timelock), 0, run)), "relay chay lenh"
        );
        assertEq(token.balanceOf(recipient), 7 ether);
    }

    /// @dev Đặt ngưỡng cao hơn tổng cung thì không ai tạo được proposal nữa, kể cả proposal để sửa lại: quỹ kẹt mãi.
    function test_KnownLimit_BadThresholdFreezesTreasuryForever() public {
        uint256 impossible = token.totalSupply() + 1;
        _executeWinning(
            address(governor), abi.encodeCall(governor.setProposalThreshold, (impossible)), "nguong qua cao"
        );
        for (uint256 i = 1; i < 4; i++) {
            uint256 balance = token.balanceOf(voters[i]);
            vm.prank(voters[i]);
            assertTrue(token.transfer(voters[0], balance));
        }
        vm.roll(block.number + 1);
        (address[] memory t, uint256[] memory v, bytes[] memory c) =
            _action(address(governor), 0, abi.encodeCall(governor.setProposalThreshold, (THRESHOLD)));
        vm.expectRevert(
            abi.encodeWithSelector(
                IGovernor.GovernorInsufficientProposerVotes.selector, voters[0], 800_000 ether, impossible
            )
        );
        vm.prank(voters[0]);
        governor.propose(t, v, c, "sua lai nguong");
    }

    /// @dev Quỹ delegate cho một ví thì ví đó có thêm phiếu của quỹ và tự đạt quorum.
    function test_KnownLimit_TreasuryDelegationBreaksSingleWalletRule() public {
        _executeWinning(address(token), abi.encodeCall(token.delegate, (voters[1])), "quy delegate cho Bob");
        vm.roll(block.number + 1);
        assertEq(token.getVotes(voters[1]), 450_000 ether);
        uint256 id = _proposeGrant(1 ether, "mot minh Bob");
        _rollToActive(id);
        _vote(1, id, FOR);
        _rollPastDeadline(id);
        _assertState(id, IGovernor.ProposalState.Succeeded);
    }

    /// @dev Đổi Timelock khi còn proposal Queued: Governor báo Canceled nhưng lệnh ở Timelock cũ vẫn còn đó.
    ///      Phải xử lý hết proposal Queued và chuyển quỹ trước khi đổi.
    function test_KnownLimit_TimelockChangeOrphansQueuedProposals() public {
        uint256 id = _proposeGrant(1 ether, "dang cho");
        uint256 change = _propose(
            voters[0],
            address(governor),
            0,
            abi.encodeCall(
                governor.updateTimelock,
                (new TimelockController(TIMELOCK_DELAY, new address[](0), new address[](0), address(this)))
            ),
            "doi Timelock"
        );
        _rollToActive(change);
        for (uint256 i = 0; i < 2; i++) {
            _vote(i, id, FOR);
            _vote(i, change, FOR);
        }
        _rollPastDeadline(change);
        governor.queue(id);
        governor.queue(change);
        _assertState(id, IGovernor.ProposalState.Queued);
        vm.warp(governor.proposalEta(change));
        governor.execute(change);

        _assertState(id, IGovernor.ProposalState.Canceled);
        assertTrue(timelock.isOperationReady(_timelockId(id)));
        assertEq(token.balanceOf(address(timelock)), TREASURY_GOV, "quy van nam o Timelock cu");
    }

    /// @dev Proposal đã xếp lịch không hết hạn. Proposal bị bỏ quên thì guardian nên hủy.
    function test_KnownLimit_QueuedProposalNeverExpires() public {
        uint256 id = _proposeGrant(1 ether, "bo quen");
        _passAndQueue(id);
        vm.warp(block.timestamp + 3_650 days);
        governor.execute(id);
        assertEq(token.balanceOf(recipient), 1 ether);
    }

    /// @dev Không có đuôi #proposer= thì kẻ khác chép nội dung, tạo trước rồi hủy: nội dung đó không tạo lại được.
    ///      Vì vậy web luôn tự thêm đuôi (đường an toàn: test_ProposerSuffixBlocksFrontRunning).
    function test_KnownLimit_ProposalWithoutSuffixCanBeGriefed() public {
        (address[] memory t, uint256[] memory v, bytes[] memory c) = _action(recipient, 1, "");
        vm.startPrank(voters[1]);
        uint256 copied = governor.propose(t, v, c, "khong co duoi");
        governor.cancel(copied);
        vm.stopPrank();
        _expectUnexpectedState(copied, IGovernor.ProposalState.Canceled, bytes32(0));
        vm.prank(voters[0]);
        governor.propose(t, v, c, "khong co duoi");
    }
}
