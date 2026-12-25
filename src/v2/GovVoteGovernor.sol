// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Governor} from "@openzeppelin/contracts/governance/Governor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {GovernorCountingSimple} from "@openzeppelin/contracts/governance/extensions/GovernorCountingSimple.sol";
import {GovernorProposalGuardian} from "@openzeppelin/contracts/governance/extensions/GovernorProposalGuardian.sol";
import {
    GovernorSequentialProposalId
} from "@openzeppelin/contracts/governance/extensions/GovernorSequentialProposalId.sol";
import {GovernorSettings} from "@openzeppelin/contracts/governance/extensions/GovernorSettings.sol";
import {GovernorStorage} from "@openzeppelin/contracts/governance/extensions/GovernorStorage.sol";
import {GovernorTimelockControl} from "@openzeppelin/contracts/governance/extensions/GovernorTimelockControl.sol";
import {GovernorVotes} from "@openzeppelin/contracts/governance/extensions/GovernorVotes.sol";
import {
    GovernorVotesQuorumFraction
} from "@openzeppelin/contracts/governance/extensions/GovernorVotesQuorumFraction.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";

/// @title GovVoteGovernor
/// @notice Contract bỏ phiếu của GovVote v2. Proposal thắng thì được xếp lịch vào Timelock (khóa chờ) rồi thực thi.
///         Quỹ nằm ở TimelockController, KHÔNG nằm ở contract này.
/// @dev Contract chỉ GHÉP module OpenZeppelin 5.6.1, không tự viết lại thuật toán đếm phiếu, chữ ký hay timelock:
///      - GovernorCountingSimple: For / Against / Abstain; thắng khi For > Against.
///      - GovernorVotes, GovernorVotesQuorumFraction: quyền biểu quyết tại snapshot; quorum đo For + Abstain.
///      - GovernorSettings: votingDelay, votingPeriod, proposalThreshold.
///      - GovernorTimelockControl: queue và execute đi qua TimelockController.
///      - GovernorProposalGuardian: guardian hủy được proposal trước khi thực thi, không có quyền nào khác.
///      - GovernorStorage, GovernorSequentialProposalId: lưu hành động on-chain, id là 1, 2, 3...
///      Phần `override` ở cuối file chỉ để chọn thứ tự `super` khi nhiều module cùng định nghĩa một hàm.
contract GovVoteGovernor is
    Governor,
    GovernorSettings,
    GovernorCountingSimple,
    GovernorStorage,
    GovernorVotes,
    GovernorVotesQuorumFraction,
    GovernorTimelockControl,
    GovernorSequentialProposalId,
    GovernorProposalGuardian
{
    /// @notice Cấu hình lúc deploy bị từ chối. Các giá trị này OpenZeppelin cho phép nhưng làm hỏng thiết kế v2.
    error InvalidConfiguration();

    /// @param token_ Token có quyền biểu quyết (GovToken của v1).
    /// @param timelock_ TimelockController giữ quỹ. Sau deploy phải cấp PROPOSER_ROLE,
    ///        CANCELLER_ROLE và EXECUTOR_ROLE cho riêng contract này.
    /// @param votingDelay_ Số block từ lúc tạo proposal tới snapshot.
    /// @param votingPeriod_ Số block nhận phiếu sau snapshot.
    /// @param proposalThreshold_ Quyền biểu quyết tối thiểu để tạo proposal, tính bằng đơn vị nhỏ nhất của token.
    /// @param quorumPercent_ Quorum theo phần trăm tổng cung tại snapshot, 1..100.
    /// @param guardian_ Ví chỉ có quyền hủy.
    constructor(
        IVotes token_,
        TimelockController timelock_,
        uint48 votingDelay_,
        uint32 votingPeriod_,
        uint256 proposalThreshold_,
        uint256 quorumPercent_,
        address guardian_
    )
        Governor("GovVote")
        GovernorSettings(votingDelay_, votingPeriod_, proposalThreshold_)
        GovernorVotes(token_)
        GovernorVotesQuorumFraction(quorumPercent_)
        GovernorTimelockControl(timelock_)
    {
        // Ngưỡng 0: ai cũng spam được proposal. Quorum 0: một phiếu For là đủ thắng.
        // Guardian là address(0): module OpenZeppelin khi đó cho người tạo hủy proposal ở MỌI trạng thái, khác thiết kế.
        // minDelay 0: proposal thắng chạy được ngay, khóa chờ mất tác dụng.
        if (proposalThreshold_ == 0 || quorumPercent_ == 0 || guardian_ == address(0) || timelock_.getMinDelay() == 0) {
            revert InvalidConfiguration();
        }
        _setProposalGuardian(guardian_);
    }

    // ------------------------- override bắt buộc do đa kế thừa -------------------------

    function state(uint256 proposalId) public view override(Governor, GovernorTimelockControl) returns (ProposalState) {
        return super.state(proposalId);
    }

    function proposalNeedsQueuing(uint256 proposalId)
        public
        view
        override(Governor, GovernorTimelockControl)
        returns (bool)
    {
        return super.proposalNeedsQueuing(proposalId);
    }

    function proposalThreshold() public view override(Governor, GovernorSettings) returns (uint256) {
        return super.proposalThreshold();
    }

    function getProposalId(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) public view override(Governor, GovernorSequentialProposalId) returns (uint256) {
        return super.getProposalId(targets, values, calldatas, descriptionHash);
    }

    function _propose(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        string memory description,
        address proposer
    ) internal override(Governor, GovernorStorage, GovernorSequentialProposalId) returns (uint256) {
        return super._propose(targets, values, calldatas, description, proposer);
    }

    function _queueOperations(
        uint256 proposalId,
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) internal override(Governor, GovernorTimelockControl) returns (uint48) {
        return super._queueOperations(proposalId, targets, values, calldatas, descriptionHash);
    }

    function _executeOperations(
        uint256 proposalId,
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) internal override(Governor, GovernorTimelockControl) {
        super._executeOperations(proposalId, targets, values, calldatas, descriptionHash);
    }

    function _cancel(
        address[] memory targets,
        uint256[] memory values,
        bytes[] memory calldatas,
        bytes32 descriptionHash
    ) internal override(Governor, GovernorTimelockControl) returns (uint256) {
        return super._cancel(targets, values, calldatas, descriptionHash);
    }

    function _validateCancel(uint256 proposalId, address caller)
        internal
        view
        override(Governor, GovernorProposalGuardian)
        returns (bool)
    {
        return super._validateCancel(proposalId, caller);
    }

    function _executor() internal view override(Governor, GovernorTimelockControl) returns (address) {
        return super._executor();
    }
}
