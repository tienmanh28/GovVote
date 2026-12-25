// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {console2} from "forge-std/console2.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {GovToken} from "../../src/GovToken.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";
import {V2Checks} from "./V2Checks.sol";
import {V2Config} from "./V2Config.sol";

/// @title CheckV2
/// @notice Đọc chain thật và kiểm mọi điều kiện trước khi nạp quỹ. CHỈ ĐỌC: không broadcast, không cần keystore.
///         Đạt thì in "DAT"; sai thì revert CheckFailed và forge thoát mã khác 0.
///
/// Biến môi trường:
///   EXPECTED_CHAIN_ID, GOV_TOKEN, GUARDIAN  như DeployV2.
///   TIMELOCK, GOVERNOR   địa chỉ lấy từ receipt.
///   DEPLOYER_ADDRESS     ví đã deploy.
///   DEPLOY_BLOCK         block của giao dịch tạo Timelock (hoặc sớm hơn một chút).
///   CHECK_UNUSED         mặc định true: đòi hỏi chưa có proposal hay lệnh nào. Đặt false khi hệ thống đã chạy.
contract CheckV2 is Script, V2Checks {
    /// @dev RPC công khai đang dùng giới hạn mỗi lần eth_getLogs 10.000 block.
    uint256 internal constant LOG_RANGE = 10_000;

    function run() external {
        uint256 expectedChainId = vm.envUint("EXPECTED_CHAIN_ID");
        _require(block.chainid == expectedChainId, "sai mang");

        Deployment memory d = Deployment({
            token: GovToken(vm.envAddress("GOV_TOKEN")),
            timelock: TimelockController(payable(vm.envAddress("TIMELOCK"))),
            governor: GovVoteGovernor(payable(vm.envAddress("GOVERNOR"))),
            guardian: vm.envAddress("GUARDIAN"),
            deployer: vm.envAddress("DEPLOYER_ADDRESS")
        });
        if (expectedChainId == V2Config.SEPOLIA_CHAIN_ID) {
            _require(address(d.token) == V2Config.SEPOLIA_GOV_TOKEN, "GOV_TOKEN khong phai token cua v1 tren Sepolia");
        }

        _checkConfiguration(d);
        console2.log("OK  cau hinh va guardian");

        RoleLog[] memory logs = _timelockLogs(address(d.timelock), vm.envUint("DEPLOY_BLOCK"));
        _checkRoles(d, logs);
        console2.log("OK  vai tro tren Timelock, da doc", logs.length, "event");

        if (vm.envOr("CHECK_UNUSED", true)) {
            _checkUnused(d, logs);
            console2.log("OK  chua co proposal hay lenh nao");
        }

        _checkBytecode(d);
        console2.log("OK  bytecode khop ban build");

        console2.log("Quy: GOV (wei)", d.token.balanceOf(address(d.timelock)));
        console2.log("Quy: ETH (wei)", address(d.timelock).balance);
        console2.log("DAT");
    }

    function _timelockLogs(address timelock, uint256 fromBlock) internal view returns (RoleLog[] memory logs) {
        uint256 latest = block.number;
        _require(fromBlock <= latest, "DEPLOY_BLOCK lon hon block moi nhat");
        bytes32[] memory anyTopic = new bytes32[](0);
        for (uint256 from = fromBlock; from <= latest; from += LOG_RANGE) {
            uint256 to = from + LOG_RANGE - 1 < latest ? from + LOG_RANGE - 1 : latest;
            logs = _append(logs, vm.eth_getLogs(from, to, timelock, anyTopic));
        }
    }

    function _append(RoleLog[] memory current, VmSafe.EthGetLogs[] memory more)
        internal
        pure
        returns (RoleLog[] memory merged)
    {
        merged = new RoleLog[](current.length + more.length);
        for (uint256 i = 0; i < current.length; i++) {
            merged[i] = current[i];
        }
        for (uint256 i = 0; i < more.length; i++) {
            merged[current.length + i] = RoleLog(more[i].emitter, more[i].topics);
        }
    }
}
