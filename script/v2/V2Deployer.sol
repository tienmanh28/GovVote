// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";
import {V2Config} from "./V2Config.sol";

/// @title V2Deployer
/// @notice Trình tự deploy và cấp quyền của v2. Script deploy và bộ test dùng CHUNG đoạn này, nên test đang kiểm
///         đúng thứ sẽ chạy trên Sepolia.
abstract contract V2Deployer {
    /// @param admin Ví đang gửi giao dịch. Giữ quyền admin tạm thời và bỏ quyền ở bước cuối.
    function _deployV2Contracts(IVotes token, address guardian, address admin, uint48 votingDelay, uint32 votingPeriod)
        internal
        returns (TimelockController timelock, GovVoteGovernor governor)
    {
        // 1. Timelock chưa cấp vai trò cho ai, chỉ có admin tạm.
        address[] memory none = new address[](0);
        timelock = new TimelockController(V2Config.TIMELOCK_DELAY, none, none, admin);

        // 2. Governor cần địa chỉ Timelock nên phải tạo sau.
        governor = new GovVoteGovernor(
            token, timelock, votingDelay, votingPeriod, V2Config.PROPOSAL_THRESHOLD, V2Config.QUORUM_PERCENT, guardian
        );

        // 3. Đủ ba vai trò cho Governor. Thiếu PROPOSER hoặc EXECUTOR thì quỹ kẹt vĩnh viễn; thiếu CANCELLER thì
        //    mọi thứ vẫn chạy nhưng guardian không hủy được proposal đã vào khóa chờ.
        //    EXECUTOR không mở cho address(0): gọi thẳng Timelock sẽ không phát ProposalExecuted.
        timelock.grantRole(timelock.PROPOSER_ROLE(), address(governor));
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(governor));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(governor));

        // 4. Bỏ admin SAU CÙNG. Bỏ sớm hơn thì không ai cấp được vai trò nữa; quên bỏ thì ví này vét được quỹ.
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), admin);
    }
}
