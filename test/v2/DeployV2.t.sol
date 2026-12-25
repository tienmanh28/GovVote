// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {StdConstants} from "forge-std/StdConstants.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {DeployV2} from "../../script/v2/DeployV2.s.sol";
import {V2Checks} from "../../script/v2/V2Checks.sol";
import {V2Config} from "../../script/v2/V2Config.sol";
import {GovToken} from "../../src/GovToken.sol";
import {GovVoteGovernor} from "../../src/v2/GovVoteGovernor.sol";

/// @dev Mở các hàm kiểm nội bộ ra ngoài để vm.expectRevert bắt được.
contract V2ChecksHarness is V2Checks {
    function checkConfiguration(Deployment memory d) external view {
        _checkConfiguration(d);
    }

    function checkRoles(Deployment memory d, RoleLog[] memory logs) external view {
        _checkRoles(d, logs);
    }

    function checkUnused(Deployment memory d, RoleLog[] memory logs) external view {
        _checkUnused(d, logs);
    }

    function checkBytecode(Deployment memory d) external {
        _checkBytecode(d);
    }
}

/// @title DeployV2Test
/// @notice Script deploy làm đúng, và bộ kiểm TỪ CHỐI từng kiểu deploy sai có thể làm mất hoặc kẹt quỹ.
///         Không đặt biến môi trường: chúng dùng chung cả tiến trình và test chạy song song.
contract DeployV2Test is Test {
    V2ChecksHarness internal checks;
    DeployV2 internal script;
    GovToken internal token;
    address internal admin = StdConstants.DEFAULT_SENDER;
    address internal guardian = makeAddr("guardian");
    address internal hidden = makeAddr("vi la");

    function setUp() public {
        vm.chainId(V2Config.ANVIL_CHAIN_ID);
        vm.roll(100);
        checks = new V2ChecksHarness();
        script = new DeployV2();
        token = new GovToken(address(this));
    }

    function _fail(string memory what) internal {
        vm.expectRevert(abi.encodeWithSelector(V2Checks.CheckFailed.selector, what));
    }

    function _logs() internal view returns (V2Checks.RoleLog[] memory logs) {
        VmSafe.Log[] memory recorded = vm.getRecordedLogs();
        logs = new V2Checks.RoleLog[](recorded.length);
        for (uint256 i = 0; i < recorded.length; i++) {
            logs[i] = V2Checks.RoleLog(recorded[i].emitter, recorded[i].topics);
        }
    }

    // =============================== script deploy ===============================

    function test_ScriptDeploysAndPassesEveryCheck() public {
        (TimelockController timelock, GovVoteGovernor governor) =
            script.deploy(V2Config.ANVIL_CHAIN_ID, address(token), guardian);
        V2Checks.Deployment memory d = V2Checks.Deployment(token, timelock, governor, guardian, admin);
        checks.checkConfiguration(d);
        checks.checkBytecode(d);
        assertEq(governor.quorumNumerator(), 30); // checkBytecode phải hoàn tác, không để lại dấu vết
        assertEq(token.balanceOf(address(timelock)), 0, "script khong duoc tu nap quy");
        assertFalse(timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), admin));
    }

    /// @dev Số viết tay theo docs/v2/design.md mục 4: V2Config bị sửa nhầm thì test này đỏ.
    function test_ConfigMatchesDesign() public pure {
        assertEq(V2Config.VOTING_DELAY_BLOCKS, 15);
        assertEq(V2Config.VOTING_PERIOD_BLOCKS, 7_200);
        assertEq(V2Config.PROPOSAL_THRESHOLD, 1_000e18);
        assertEq(V2Config.QUORUM_PERCENT, 30);
        assertEq(V2Config.TIMELOCK_DELAY, 3_600);
        assertEq(V2Config.SEPOLIA_GOV_TOKEN, 0x6eC40B4f56E41CB3Ea7fD41B5aB1D932F0Dd7156);
    }

    function test_ScriptRejectsWrongNetworkTokenOrGuardian() public {
        vm.expectRevert(abi.encodeWithSelector(DeployV2.UnsupportedExpectedChainId.selector, 1));
        script.deploy(1, address(token), guardian);
        vm.expectRevert(
            abi.encodeWithSelector(
                DeployV2.DeploymentChainMismatch.selector, V2Config.SEPOLIA_CHAIN_ID, V2Config.ANVIL_CHAIN_ID
            )
        );
        script.deploy(V2Config.SEPOLIA_CHAIN_ID, address(token), guardian);

        vm.chainId(V2Config.SEPOLIA_CHAIN_ID);
        _fail("GOV_TOKEN khong phai token cua v1 tren Sepolia");
        script.deploy(V2Config.SEPOLIA_CHAIN_ID, address(token), guardian);

        vm.chainId(V2Config.ANVIL_CHAIN_ID);
        uint64 nonce = vm.getNonce(admin);
        _expectGuardianRejected(admin, "guardian trung vi deploy");
        _expectGuardianRejected(address(0), "guardian la address(0)");
        assertTrue(token.transfer(guardian, 1));
        _expectGuardianRejected(guardian, "guardian co GOV hoac co phieu");
        assertEq(vm.getNonce(admin), nonce, "cau hinh sai thi chua duoc gui giao dich nao");
    }

    function _expectGuardianRejected(address wrongGuardian, string memory what) internal {
        _fail(what);
        script.deploy(V2Config.ANVIL_CHAIN_ID, address(token), wrongGuardian);
        // Cheatcode broadcast không tự tắt khi lời gọi revert.
        (VmSafe.CallerMode mode,,) = vm.readCallers();
        if (mode == VmSafe.CallerMode.RecurrentBroadcast) vm.stopBroadcast();
    }

    // =============================== deploy sai: bộ kiểm phải từ chối ===============================

    struct Mistake {
        bool skipProposer;
        bool skipCanceller;
        bool skipExecutor;
        bool keepAdmin;
        bool hiddenProposer;
        bool openExecutor;
        bool scheduleFirst;
    }

    function _deployWith(Mistake memory m)
        internal
        returns (V2Checks.Deployment memory d, V2Checks.RoleLog[] memory logs)
    {
        address[] memory none = new address[](0);
        vm.recordLogs();
        vm.startPrank(admin);
        TimelockController timelock = new TimelockController(1 hours, none, none, admin);
        GovVoteGovernor governor =
            new GovVoteGovernor(IVotes(address(token)), timelock, 15, 7_200, 1_000 ether, 30, guardian);
        if (!m.skipProposer) timelock.grantRole(timelock.PROPOSER_ROLE(), address(governor));
        if (!m.skipCanceller) timelock.grantRole(timelock.CANCELLER_ROLE(), address(governor));
        if (!m.skipExecutor) timelock.grantRole(timelock.EXECUTOR_ROLE(), address(governor));
        if (m.hiddenProposer) timelock.grantRole(timelock.PROPOSER_ROLE(), hidden);
        if (m.openExecutor) timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0));
        if (m.scheduleFirst) {
            // Xếp sẵn một lệnh rồi tự thu quyền để che dấu vết.
            timelock.grantRole(timelock.PROPOSER_ROLE(), admin);
            timelock.schedule(hidden, 1 ether, "", 0, 0, 1 hours);
            timelock.revokeRole(timelock.PROPOSER_ROLE(), admin);
        }
        if (!m.keepAdmin) timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), admin);
        vm.stopPrank();
        d = V2Checks.Deployment(token, timelock, governor, guardian, admin);
        logs = _logs();
    }

    function _expectRolesRejected(Mistake memory m, string memory what) internal {
        (V2Checks.Deployment memory d, V2Checks.RoleLog[] memory logs) = _deployWith(m);
        _fail(what);
        checks.checkRoles(d, logs);
    }

    function test_CorrectDeploymentPasses() public {
        Mistake memory none;
        (V2Checks.Deployment memory d, V2Checks.RoleLog[] memory logs) = _deployWith(none);
        checks.checkConfiguration(d);
        checks.checkRoles(d, logs);
        checks.checkUnused(d, logs);
        checks.checkBytecode(d);
    }

    function test_RejectsMissingRoles() public {
        Mistake memory m;
        m.skipProposer = true;
        _expectRolesRejected(m, "Governor thieu PROPOSER_ROLE");
        m.skipProposer = false;
        m.skipCanceller = true;
        _expectRolesRejected(m, "Governor thieu CANCELLER_ROLE");
        m.skipCanceller = false;
        m.skipExecutor = true;
        _expectRolesRejected(m, "Governor thieu EXECUTOR_ROLE");
    }

    function test_RejectsLeftoverAdmin() public {
        Mistake memory m;
        m.keepAdmin = true;
        _expectRolesRejected(m, "vi deploy con quyen admin");
    }

    /// @dev Ví lạ không có trong danh sách nào cho trước: chỉ tìm ra được nhờ đọc event.
    function test_RejectsHiddenRoleHolder() public {
        Mistake memory m;
        m.hiddenProposer = true;
        _expectRolesRejected(m, "co vi la giu vai tro tren Timelock");
        m.hiddenProposer = false;
        m.openExecutor = true;
        _expectRolesRejected(m, "co vi la giu vai tro tren Timelock");
    }

    function test_RejectsIncompleteLogs() public {
        Mistake memory none;
        (V2Checks.Deployment memory d,) = _deployWith(none);
        _fail("thieu event RoleGranted, kiem lai DEPLOY_BLOCK va RPC");
        checks.checkRoles(d, new V2Checks.RoleLog[](0));
    }

    function test_RejectsPreScheduledOperation() public {
        Mistake memory m;
        m.scheduleFirst = true;
        (V2Checks.Deployment memory d, V2Checks.RoleLog[] memory logs) = _deployWith(m);
        checks.checkRoles(d, logs); // vai trò đã được dọn sạch nên riêng bước này không thấy gì
        _fail("Timelock da co lenh xep san");
        checks.checkUnused(d, logs);
    }

    function test_RejectsWrongParameters() public {
        Mistake memory none;
        (V2Checks.Deployment memory d,) = _deployWith(none);
        IVotes votes = IVotes(address(token));

        d.governor = new GovVoteGovernor(votes, d.timelock, 16, 7_200, 1_000 ether, 30, guardian);
        _fail("sai votingDelay");
        checks.checkConfiguration(d);
        d.governor = new GovVoteGovernor(votes, d.timelock, 15, 7_201, 1_000 ether, 30, guardian);
        _fail("sai votingPeriod");
        checks.checkConfiguration(d);
        // Constructor chỉ chặn số 0: ngưỡng cao hơn tổng cung vẫn deploy được, nên bộ kiểm phải bắt.
        d.governor = new GovVoteGovernor(votes, d.timelock, 15, 7_200, 1_000_001 ether, 30, guardian);
        _fail("sai proposalThreshold");
        checks.checkConfiguration(d);
        d.governor = new GovVoteGovernor(votes, d.timelock, 15, 7_200, 1_000 ether, 10, guardian);
        _fail("sai quorum");
        checks.checkConfiguration(d);
        d.governor = new GovVoteGovernor(votes, d.timelock, 15, 7_200, 1_000 ether, 30, hidden);
        _fail("sai guardian");
        checks.checkConfiguration(d);

        address[] memory empty = new address[](0);
        d.timelock = new TimelockController(2 hours, empty, empty, admin);
        d.governor = new GovVoteGovernor(votes, d.timelock, 15, 7_200, 1_000 ether, 30, guardian);
        _fail("sai thoi gian khoa cho");
        checks.checkConfiguration(d);
    }

    function test_RejectsForeignBytecode() public {
        Mistake memory none;
        (V2Checks.Deployment memory d,) = _deployWith(none);
        bytes memory original = address(d.governor).code;
        bytes memory altered = original;
        altered[altered.length / 2] ^= 0x01;
        vm.etch(address(d.governor), altered);
        _fail("bytecode Governor khac ban build");
        checks.checkBytecode(d);
    }
}
