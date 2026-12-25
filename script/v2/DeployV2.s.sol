// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {console2} from "forge-std/console2.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {GovToken} from "../../src/GovToken.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";
import {V2Checks} from "./V2Checks.sol";
import {V2Config} from "./V2Config.sol";
import {V2Deployer} from "./V2Deployer.sol";

/// @title DeployV2
/// @notice Tạo Timelock và Governor, cấp ba vai trò cho Governor rồi bỏ quyền admin: 6 giao dịch.
///         KHÔNG chuyển GOV hay ETH. Chỉ nạp quỹ sau khi CheckV2 đạt trên chain thật (docs/v2/sepolia-runbook.md).
///
/// Biến môi trường, đều bắt buộc:
///   EXPECTED_CHAIN_ID  31337 hoặc 11155111, không suy ra từ RPC.
///   GOV_TOKEN          GovToken đã có. Trên Sepolia phải đúng token của v1.
///   GUARDIAN           Ví chỉ có quyền hủy; khác ví deploy, không giữ GOV.
contract DeployV2 is Script, V2Deployer, V2Checks {
    error UnsupportedExpectedChainId(uint256 expected);
    error DeploymentChainMismatch(uint256 expected, uint256 actual);

    function run() external returns (TimelockController, GovVoteGovernor) {
        return deploy(vm.envUint("EXPECTED_CHAIN_ID"), vm.envAddress("GOV_TOKEN"), vm.envAddress("GUARDIAN"));
    }

    /// @dev Tách khỏi run() để test gọi được với tham số, không phải đặt biến môi trường dùng chung cả tiến trình.
    function deploy(uint256 expectedChainId, address tokenAddress, address guardian)
        public
        returns (TimelockController timelock, GovVoteGovernor governor)
    {
        if (expectedChainId != V2Config.ANVIL_CHAIN_ID && expectedChainId != V2Config.SEPOLIA_CHAIN_ID) {
            revert UnsupportedExpectedChainId(expectedChainId);
        }
        if (block.chainid != expectedChainId) revert DeploymentChainMismatch(expectedChainId, block.chainid);
        if (expectedChainId == V2Config.SEPOLIA_CHAIN_ID) {
            _require(tokenAddress == V2Config.SEPOLIA_GOV_TOKEN, "GOV_TOKEN khong phai token cua v1 tren Sepolia");
        }
        GovToken token = GovToken(tokenAddress);
        _require(tokenAddress.code.length != 0, "GOV_TOKEN khong co code");
        _require(token.totalSupply() == 1_000_000 ether, "GOV_TOKEN sai tong cung");

        vm.recordLogs();
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        // Kiểm guardian trước giao dịch đầu tiên, để cấu hình sai thì chưa tốn gas.
        _checkGuardian(token, guardian, guardian, deployer);

        console2.log("=== GovVote v2: truoc khi gui ===");
        console2.log("chainId        :", block.chainid);
        console2.log("vi deploy      :", deployer);
        console2.log("GovToken       :", tokenAddress);
        console2.log("guardian       :", guardian);
        console2.log("votingDelay    :", V2Config.VOTING_DELAY_BLOCKS, "block");
        console2.log("votingPeriod   :", V2Config.VOTING_PERIOD_BLOCKS, "block");
        console2.log("threshold      :", V2Config.PROPOSAL_THRESHOLD / 1 ether, "GOV");
        console2.log("quorum         :", V2Config.QUORUM_PERCENT, "% tong cung");
        console2.log("khoa cho       :", V2Config.TIMELOCK_DELAY, "giay");

        (timelock, governor) = _deployV2Contracts(
            IVotes(tokenAddress), guardian, deployer, V2Config.VOTING_DELAY_BLOCKS, V2Config.VOTING_PERIOD_BLOCKS
        );
        vm.stopBroadcast();

        Deployment memory d = Deployment(token, timelock, governor, guardian, deployer);
        RoleLog[] memory logs = _recordedRoleLogs();
        _checkConfiguration(d);
        _checkRoles(d, logs);
        _checkUnused(d, logs);

        console2.log("=== Mo phong dat. Dia chi ===");
        console2.log("TIMELOCK       :", address(timelock));
        console2.log("GOVERNOR       :", address(governor));
        console2.log("CHUA NAP QUY. Chay CheckV2 tren chain that truoc.");
    }

    function _recordedRoleLogs() internal view returns (RoleLog[] memory logs) {
        VmSafe.Log[] memory recorded = vm.getRecordedLogs();
        logs = new RoleLog[](recorded.length);
        for (uint256 i = 0; i < recorded.length; i++) {
            logs[i] = RoleLog(recorded[i].emitter, recorded[i].topics);
        }
    }
}
