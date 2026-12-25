// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {StdCheats} from "forge-std/StdCheats.sol";
import {Vm} from "forge-std/Vm.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {GovToken} from "../../src/GovToken.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";
import {V2Config} from "./V2Config.sol";

/// @title V2Checks
/// @notice Các kiểm tra phải đạt TRƯỚC KHI nạp quỹ. Sai một điều là revert `CheckFailed` kèm tên điều sai.
abstract contract V2Checks is StdCheats {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    error CheckFailed(string what);

    struct Deployment {
        GovToken token;
        TimelockController timelock;
        GovVoteGovernor governor;
        address guardian;
        address deployer;
    }

    /// @dev Phần cần của một event: topics là đủ vì các event vai trò không có trường nào trong data.
    struct RoleLog {
        address emitter;
        bytes32[] topics;
    }

    function _require(bool ok, string memory what) internal pure {
        if (!ok) revert CheckFailed(what);
    }

    // ------------------------------- cấu hình -------------------------------

    function _checkConfiguration(Deployment memory d) internal view {
        _require(address(d.timelock).code.length != 0, "Timelock khong co code");
        _require(address(d.governor).code.length != 0, "Governor khong co code");
        _require(address(d.governor.token()) == address(d.token), "Governor tro sai GovToken");
        _require(d.governor.timelock() == address(d.timelock), "Governor tro sai Timelock");
        _require(d.governor.votingDelay() == V2Config.VOTING_DELAY_BLOCKS, "sai votingDelay");
        _require(d.governor.votingPeriod() == V2Config.VOTING_PERIOD_BLOCKS, "sai votingPeriod");
        _require(d.governor.proposalThreshold() == V2Config.PROPOSAL_THRESHOLD, "sai proposalThreshold");
        _require(d.governor.quorumNumerator() == V2Config.QUORUM_PERCENT, "sai quorum");
        _require(d.governor.quorumDenominator() == 100, "sai mau so quorum");
        _require(d.timelock.getMinDelay() == V2Config.TIMELOCK_DELAY, "sai thoi gian khoa cho");
        _checkGuardian(d.token, d.governor.proposalGuardian(), d.guardian, d.deployer);
    }

    /// @dev Guardian phải là ví riêng: không phải ví deploy, không có GOV và không có phiếu.
    function _checkGuardian(GovToken token, address actual, address expected, address deployer) internal view {
        _require(actual == expected, "sai guardian");
        _require(expected != address(0), "guardian la address(0)");
        _require(expected != deployer, "guardian trung vi deploy");
        _require(token.balanceOf(expected) == 0 && token.getVotes(expected) == 0, "guardian co GOV hoac co phieu");
    }

    // ------------------------------- vai trò -------------------------------

    /// @param logs MỌI event của Timelock từ lúc deploy. Chỉ hỏi hasRole với vài ví quen thì bỏ sót ví lạ, nên phải
    ///        dựng lại danh sách từng được cấp quyền từ event rồi hỏi lại từng ví.
    function _checkRoles(Deployment memory d, RoleLog[] memory logs) internal view {
        bytes32 admin = d.timelock.DEFAULT_ADMIN_ROLE();
        bytes32[3] memory operational =
            [d.timelock.PROPOSER_ROLE(), d.timelock.CANCELLER_ROLE(), d.timelock.EXECUTOR_ROLE()];

        _require(!d.timelock.hasRole(admin, d.deployer), "vi deploy con quyen admin");
        _require(d.timelock.hasRole(admin, address(d.timelock)), "Timelock khong tu quan tri");
        _require(d.timelock.hasRole(operational[0], address(d.governor)), "Governor thieu PROPOSER_ROLE");
        _require(d.timelock.hasRole(operational[1], address(d.governor)), "Governor thieu CANCELLER_ROLE");
        _require(d.timelock.hasRole(operational[2], address(d.governor)), "Governor thieu EXECUTOR_ROLE");
        for (uint256 i = 0; i < 3; i++) {
            _require(d.timelock.getRoleAdmin(operational[i]) == admin, "vai tro co admin la");
        }

        uint256 expectedGrants;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter != address(d.timelock) || logs[i].topics.length < 3) continue;
            if (logs[i].topics[0] != IAccessControl.RoleGranted.selector) continue;

            bytes32 role = logs[i].topics[1];
            address account = address(uint160(uint256(logs[i].topics[2])));
            bool expected = role == admin
                ? account == address(d.timelock)
                : account == address(d.governor)
                    && (role == operational[0] || role == operational[1] || role == operational[2]);
            if (expected) expectedGrants++;
            else _require(!d.timelock.hasRole(role, account), "co vi la giu vai tro tren Timelock");
        }
        // Đủ 4 lần cấp quyền đúng thì mới tin là RPC đã trả đủ event; thiếu nghĩa là khoảng block sai hoặc RPC cắt bớt.
        _require(expectedGrants >= 4, "thieu event RoleGranted, kiem lai DEPLOY_BLOCK va RPC");
    }

    /// @dev Chưa nạp quỹ thì chưa được có proposal hay lệnh nào nằm sẵn trong Timelock.
    function _checkUnused(Deployment memory d, RoleLog[] memory logs) internal view {
        _require(d.governor.proposalCount() == 0, "da co proposal truoc khi nap quy");
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter != address(d.timelock) || logs[i].topics.length == 0) continue;
            _require(logs[i].topics[0] != TimelockController.CallScheduled.selector, "Timelock da co lenh xep san");
        }
    }

    // ------------------------------- bytecode -------------------------------

    /// @dev So từng byte với bản build tại commit hiện tại. Governor có immutable phụ thuộc địa chỉ của chính nó, nên
    ///      chạy lại constructor TẠI địa chỉ đó trong môi trường mô phỏng rồi so, sau đó hoàn tác.
    function _checkBytecode(Deployment memory d) internal {
        bytes32 expectedTimelock = keccak256(VM.getDeployedCode("TimelockController.sol:TimelockController"));
        _require(address(d.timelock).codehash == expectedTimelock, "bytecode Timelock khac ban build");

        bytes32 actual = address(d.governor).codehash;
        uint256 snapshot = VM.snapshotState();
        deployCodeTo(
            "GovVoteGovernor.sol:GovVoteGovernor",
            abi.encode(
                d.token,
                d.timelock,
                V2Config.VOTING_DELAY_BLOCKS,
                V2Config.VOTING_PERIOD_BLOCKS,
                V2Config.PROPOSAL_THRESHOLD,
                V2Config.QUORUM_PERCENT,
                d.guardian
            ),
            address(d.governor)
        );
        bytes32 expected = address(d.governor).codehash;
        VM.revertToState(snapshot);
        _require(actual == expected, "bytecode Governor khac ban build");
    }
}
