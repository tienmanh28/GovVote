// Chain giả cho Verify v2: trả lời đúng JSON-RPC, mã hóa bằng ABI thật. Test sửa `chain` để dựng bằng chứng sai.
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionResult,
  keccak256,
  stringToBytes,
  type Abi,
  type AbiEvent,
  type Hex,
} from "viem";
import { governorAbi } from "../src/abi/governor.ts";
import { govTokenAbi } from "../src/abi/govToken.ts";
import { timelockAbi } from "../src/abi/timelock.ts";
import { addr, hash } from "../../shared/verification/fixtures.ts";
import type { GovernorInput } from "../../shared/verification/governor.ts";

export const GOVERNOR = addr(0xa1) as Hex;
export const TOKEN = addr(0xa2) as Hex;
export const TIMELOCK = addr(0xa3) as Hex;
export const OPERATION = hash(0xeeee) as Hex;
const DESCRIPTION = "Tài trợ workshop";
const abis = [
  [GOVERNOR, governorAbi],
  [TOKEN, govTokenAbi],
  [TIMELOCK, timelockAbi],
] as const;

export type FakeEvent = {
  from: Hex;
  name: string;
  block: bigint;
  index: number;
  tx: Hex;
  args: Record<string, unknown>;
};
export function makeChain() {
  const action = { target: TOKEN, value: 0n, data: "0xa9059cbb" as Hex };
  const vote = (voter: number, support: number, weight: bigint, index: number): FakeEvent => ({
    from: GOVERNOR,
    name: "VoteCast",
    block: 120n + BigInt(index),
    index,
    tx: hash(1000 + voter) as Hex,
    args: { voter: addr(voter), proposalId: 2n, support, weight, reason: "" },
  });
  const executed = hash(0x77) as Hex;
  const chain = {
    latest: 20_012n,
    chainId: 31337,
    reorg: false,
    noCode: "" as string,
    // Kết quả của từng hàm; hàm có tham số vẫn trả một giá trị vì fixture chỉ có một proposal.
    view: {
      token: TOKEN,
      timelock: TIMELOCK,
      proposalCount: 5n,
      proposalProposer: addr(3),
      proposalSnapshot: 100n,
      proposalDeadline: 7300n,
      proposalDetails: [
        [action.target],
        [action.value],
        [action.data],
        keccak256(stringToBytes(DESCRIPTION)),
      ],
      proposalVotes: [50n, 200n, 120n],
      state: 7,
      quorum: 300n,
      quorumNumerator: 30n,
      quorumDenominator: 100n,
      getPastTotalSupply: 1000n,
      hashOperationBatch: OPERATION,
    } as Record<string, unknown>,
    events: {
      created: {
        from: GOVERNOR,
        name: "ProposalCreated",
        block: 85n,
        index: 0,
        tx: hash(0x55) as Hex,
        args: {
          proposalId: 2n,
          proposer: addr(3),
          targets: [action.target],
          values: [action.value],
          signatures: [""],
          calldatas: [action.data],
          voteStart: 100n,
          voteEnd: 7300n,
          description: DESCRIPTION,
        },
      },
      against: vote(11, 0, 50n, 1),
      for: vote(12, 1, 200n, 2),
      // Phiếu đi qua castVoteWithReasonAndParams phát event khác; bỏ sót là đếm thiếu.
      abstain: {
        ...vote(13, 2, 120n, 3),
        name: "VoteCastWithParams",
        args: { ...vote(13, 2, 120n, 3).args, params: "0x01" },
      },
      // Phiếu của proposal khác nằm trong cùng khoảng block: phải bị lọc bỏ.
      noise: { ...vote(14, 1, 999n, 4), args: { ...vote(14, 1, 999n, 4).args, proposalId: 9n } },
      queued: {
        from: GOVERNOR,
        name: "ProposalQueued",
        block: 7400n,
        index: 0,
        tx: hash(0x66) as Hex,
        args: { proposalId: 2n, etaSeconds: 123n },
      },
      call: {
        from: TIMELOCK,
        name: "CallExecuted",
        block: 7500n,
        index: 5,
        tx: executed,
        args: { id: OPERATION, index: 0n, ...action },
      },
      executed: {
        from: GOVERNOR,
        name: "ProposalExecuted",
        block: 7500n,
        index: 6,
        tx: executed,
        args: { proposalId: 2n },
      },
    } as Record<string, FakeEvent>,
  };
  return chain;
}
export type FakeChain = ReturnType<typeof makeChain>;

function rawLog(e: FakeEvent) {
  const abi = (e.from === TIMELOCK ? timelockAbi : governorAbi) as Abi;
  const item = abi.find((x) => x.type === "event" && x.name === e.name) as AbiEvent;
  const data = item.inputs.filter((i) => !i.indexed);
  return {
    address: e.from,
    blockNumber: `0x${e.block.toString(16)}`,
    blockHash: hash(e.block),
    transactionHash: e.tx,
    transactionIndex: "0x0",
    logIndex: `0x${e.index.toString(16)}`,
    removed: false,
    topics: encodeEventTopics({ abi: [item], args: e.args } as never) as Hex[],
    data: encodeAbiParameters(
      data,
      data.map((i) => e.args[i.name!]),
    ),
  };
}

export function serve(chain: FakeChain) {
  const requests: { method: string; params: unknown[] }[] = [];
  let anchorReads = 0;
  const request = async (method: string, params: unknown[]): Promise<unknown> => {
    requests.push({ method, params });
    if (method === "eth_chainId") return `0x${chain.chainId.toString(16)}`;
    if (method === "eth_getBlockByNumber") {
      const n = params[0] === "latest" ? chain.latest : BigInt(params[0] as string);
      const reorged = chain.reorg && n === chain.latest - 12n && ++anchorReads > 1;
      return { number: `0x${n.toString(16)}`, hash: reorged ? hash(0xdead) : hash(n) };
    }
    if (method === "eth_getCode") return params[0] === chain.noCode ? "0x" : "0x6001";
    if (method === "eth_call") {
      const { to, data } = params[0] as { to: string; data: Hex };
      const abi = abis.find(([a]) => a === to)![1] as Abi;
      const { functionName } = decodeFunctionData({ abi, data });
      return encodeFunctionResult({ abi, functionName, result: chain.view[functionName] } as never);
    }
    const f = params[0] as {
      address: string;
      topics: (string | string[])[];
      fromBlock: Hex;
      toBlock: Hex;
    };
    return Object.values(chain.events)
      .map(rawLog)
      .filter(
        (l) =>
          l.address === f.address &&
          BigInt(l.blockNumber) >= BigInt(f.fromBlock) &&
          BigInt(l.blockNumber) <= BigInt(f.toBlock) &&
          f.topics.every((t, i) => (Array.isArray(t) ? t : [t]).includes(l.topics[i]!)),
      );
  };
  return { request, requests };
}

export const input: GovernorInput = {
  chainId: 31337n,
  governor: GOVERNOR,
  timelock: TIMELOCK,
  govToken: TOKEN,
  proposalId: 2n,
  confirmations: 12n,
  rpcSource: "fake",
};
