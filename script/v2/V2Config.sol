// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title V2Config
/// @notice Tham số v2 đã duyệt (docs/v2/design.md mục 4). Script deploy, script kiểm và test cùng đọc từ đây.
///         Không nhận qua biến môi trường: gõ nhầm một số 0 là thành một hệ thống khác, có khi kẹt quỹ vĩnh viễn.
library V2Config {
    uint256 internal constant ANVIL_CHAIN_ID = 31_337;
    uint256 internal constant SEPOLIA_CHAIN_ID = 11_155_111;
    /// @dev GovToken của v1 trên Sepolia (docs/sepolia-deployment.md). v2 dùng lại, không deploy token mới.
    address internal constant SEPOLIA_GOV_TOKEN = 0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156;

    uint48 internal constant VOTING_DELAY_BLOCKS = 15;
    uint32 internal constant VOTING_PERIOD_BLOCKS = 7_200;
    uint256 internal constant PROPOSAL_THRESHOLD = 1_000 ether;
    uint256 internal constant QUORUM_PERCENT = 30;
    uint256 internal constant TIMELOCK_DELAY = 1 hours;
}
