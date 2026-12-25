// Gắn viem và ABI tự sinh vào codec chung của Verify v2; không signer, không wallet transport.
import {
  decodeEventLog,
  decodeFunctionResult,
  encodeFunctionData,
  keccak256,
  stringToBytes,
  toEventSelector,
} from "viem";
import { governorAbi } from "../../../frontend/src/abi/governor.ts";
import { govTokenAbi } from "../../../frontend/src/abi/govToken.ts";
import { timelockAbi } from "../../../frontend/src/abi/timelock.ts";
import { makeGovernorCodec, type ViemAbi } from "../../../shared/verification/governorCodec.ts";

export const governorCodec = makeGovernorCodec(
  {
    encodeFunctionData: encodeFunctionData as unknown as ViemAbi["encodeFunctionData"],
    decodeFunctionResult: decodeFunctionResult as unknown as ViemAbi["decodeFunctionResult"],
    decodeEventLog: decodeEventLog as unknown as ViemAbi["decodeEventLog"],
    toEventSelector: toEventSelector as unknown as ViemAbi["toEventSelector"],
    hashText: (text) => keccak256(stringToBytes(text)),
  },
  { governor: governorAbi, token: govTokenAbi, timelock: timelockAbi },
);
