// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {GovVoteGovernor} from "../../../src/v2/GovVoteGovernor.sol";

/// @notice Người nhận ETH cố gọi lại execute() giữa lúc quỹ đang chi. CHỈ dùng trong test.
contract ReentrantRecipient {
    GovVoteGovernor public immutable governor;
    uint256 public proposalId;
    bool public attempted;
    bool public reentrySucceeded;

    constructor(GovVoteGovernor governor_) {
        governor = governor_;
    }

    function arm(uint256 proposalId_) external {
        proposalId = proposalId_;
    }

    receive() external payable {
        attempted = true;
        // Nuốt lỗi để lần chi đầu vẫn hoàn tất; test đọc cờ để biết lần gọi lại có lọt không.
        try governor.execute(proposalId) {
            reentrySucceeded = true;
        } catch {}
    }
}

/// @notice Ví dạng contract (ERC-1271): chữ ký hợp lệ khi do `owner` ký. CHỈ dùng trong test.
contract SmartWallet is IERC1271 {
    address public immutable owner;

    constructor(address owner_) {
        owner = owner_;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view returns (bytes4) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
        return err == ECDSA.RecoverError.NoError && signer == owner ? IERC1271.isValidSignature.selector : bytes4(0);
    }
}
