// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {V2TestBase} from "./V2TestBase.sol";

/// @title GovVoteGovernorFuzzTest
/// @notice So kết quả của contract với công thức viết lại độc lập, trên phiếu và phân phối GOV ngẫu nhiên.
contract GovVoteGovernorFuzzTest is V2TestBase {
    function setUp() public {
        _deployV2(VOTING_DELAY, VOTING_PERIOD);
    }

    /// @dev choice: 0 Against, 1 For, 2 Abstain, 3 không bỏ phiếu.
    function testFuzz_OutcomeMatchesFormula(uint8[4] memory choices, uint256[4] memory moves) public {
        for (uint256 i = 0; i < 4; i++) {
            address from = voters[i];
            uint256 amount = bound(moves[i], 0, token.balanceOf(from) - THRESHOLD);
            vm.prank(from);
            assertTrue(token.transfer(voters[(i + 1) % 4], amount));
        }
        vm.roll(block.number + 1);
        uint256 id = _proposeGrant(1 ether, "fuzz");
        _rollToActive(id);

        uint256[3] memory tally;
        for (uint256 i = 0; i < 4; i++) {
            uint8 choice = uint8(bound(choices[i], 0, 3));
            if (choice == 3) continue;
            _vote(i, id, choice);
            tally[choice] += token.balanceOf(voters[i]);
        }
        _rollPastDeadline(id);

        bool passes = tally[FOR] + tally[ABSTAIN] >= 300_000 ether && tally[FOR] > tally[AGAINST];
        _assertState(id, passes ? IGovernor.ProposalState.Succeeded : IGovernor.ProposalState.Defeated);
    }

    /// @dev Mỗi lần chỉ làm sai MỘT trường, các trường khác giữ đúng, nên trường nào không được kiểm sẽ lộ ra.
    ///      field: 0 proposal, 1 lựa chọn, 2 nonce, 3 người ký, 4 contract, 5 chain.
    function testFuzz_SignatureBindsEveryField(uint256 field, uint256 wrong) public {
        uint256 id = _proposeGrant(1 ether, "fuzz chu ky");
        _rollToActive(id);
        field = bound(field, 0, 5);
        uint256 realChainId = block.chainid;
        if (field == 5) {
            vm.chainId(bound(wrong, 1, type(uint64).max - 1) == realChainId ? 1 : bound(wrong, 1, type(uint64).max - 1));
        }
        bytes32 digest = _ballotDigest(
            field == 4 ? address(uint160(bound(wrong, 1, 1e40))) : address(governor),
            field == 0 ? (wrong == id ? id + 1 : wrong) : id,
            field == 1 ? (uint8(wrong) == FOR ? ABSTAIN : uint8(wrong)) : FOR,
            field == 3 ? address(uint160(bound(wrong, 1, 1e40))) : voters[0],
            field == 2 ? bound(wrong, 1, type(uint256).max) : 0
        );
        vm.chainId(realChainId);
        bytes memory signature = _sign(voterKeys[0], digest);
        vm.expectRevert(abi.encodeWithSelector(IGovernor.GovernorInvalidSignature.selector, voters[0]));
        governor.castVoteBySig(id, FOR, voters[0], signature);

        // Đối chứng: cùng khóa, mọi trường đúng thì phải qua.
        governor.castVoteBySig(id, FOR, voters[0], _signBallot(0, id, FOR, 0));
    }

    /// @dev Không thực thi được ở bất kỳ thời điểm nào trước eta; đúng eta trở đi thì được.
    function testFuzz_TimelockDelayIsEnforced(uint256 elapsed) public {
        uint256 id = _proposeGrant(1 ether, "fuzz khoa cho");
        _passAndQueue(id);
        elapsed = bound(elapsed, 0, 2 * TIMELOCK_DELAY);
        vm.warp(block.timestamp + elapsed);
        if (elapsed < TIMELOCK_DELAY) vm.expectRevert();
        governor.execute(id);
        assertEq(token.balanceOf(recipient), elapsed < TIMELOCK_DELAY ? 0 : 1 ether);
    }
}
