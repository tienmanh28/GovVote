// Đọc Governor, Timelock và quỹ. Mọi lệnh đọc của một màn hình dùng chung MỘT block, giống các trang v1.
import { vi } from "../../i18n/vi.ts";
import { useQueries } from "@tanstack/react-query";
import { useBlock, usePublicClient, useBalance, useReadContracts } from "wagmi";
import {
  keccak256,
  parseAbiItem,
  stringToBytes,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { governorAbi } from "../../abi/governor.ts";
import { govTokenAbi } from "../../abi/govToken.ts";
import { timelockAbi } from "../../abi/timelock.ts";
import { useAppConfig, useV2Config } from "../../appContext.ts";
import type { Action } from "./actions.ts";
import { parseDescription } from "./description.ts";
import { rangeRejected, rangeSizer, readRanges } from "../../../../shared/verification/logRange.ts";

export type ProposalV2 = {
  id: bigint;
  state: number;
  snapshot: bigint;
  deadline: bigint;
  proposer: Address;
  votes: { against: bigint; for: bigint; abstain: bigint };
  actions: Action[];
  descriptionHash: Hex;
  /** Thời điểm (giây Unix) được phép thực thi; 0 khi chưa xếp lịch. */
  eta: bigint;
  /** Chỉ có sau snapshot: contract từ chối trả quorum của một mốc chưa chốt. */
  quorum?: bigint;
};

const PER_PROPOSAL = [
  "state",
  "proposalSnapshot",
  "proposalDeadline",
  "proposalProposer",
  "proposalVotes",
  "proposalDetails",
  "proposalEta",
] as const;

export function useProposals(ids: bigint[], blockNumber: bigint | undefined) {
  const { chainId } = useAppConfig();
  const { governor } = useV2Config();
  const main = useReadContracts({
    allowFailure: false,
    contracts: ids.flatMap((id) =>
      PER_PROPOSAL.map((functionName) => ({
        chainId,
        address: governor,
        abi: governorAbi,
        functionName,
        args: [id] as const,
      })),
    ),
    blockNumber,
    query: { enabled: blockNumber !== undefined && ids.length > 0 },
  });
  const rows = main.data
    ? ids.map((id, i): ProposalV2 => {
        const r = main.data.slice(i * PER_PROPOSAL.length) as unknown as [
          number,
          bigint,
          bigint,
          Address,
          readonly [bigint, bigint, bigint],
          readonly [readonly Address[], readonly bigint[], readonly Hex[], Hex],
          bigint,
        ];
        const [targets, values, calldatas, descriptionHash] = r[5];
        return {
          id,
          state: r[0],
          snapshot: r[1],
          deadline: r[2],
          proposer: r[3],
          votes: { against: r[4][0], for: r[4][1], abstain: r[4][2] },
          actions: targets.map((target, k) => ({
            target,
            value: values[k]!,
            data: calldatas[k]!,
          })),
          descriptionHash,
          eta: r[6],
        };
      })
    : undefined;
  const closed = rows?.filter((p) => blockNumber !== undefined && blockNumber > p.snapshot) ?? [];
  const quorums = useReadContracts({
    allowFailure: false,
    contracts: closed.map((p) => ({
      chainId,
      address: governor,
      abi: governorAbi,
      functionName: "quorum" as const,
      args: [p.snapshot] as const,
    })),
    blockNumber,
    query: { enabled: closed.length > 0 },
  });
  const reads = [...(ids.length ? [main] : []), ...(closed.length ? [quorums] : [])];
  const ready = ids.length === 0 || (rows && (closed.length === 0 || quorums.data));
  return {
    reads,
    rows: ready
      ? (rows ?? []).map((p) => {
          const i = closed.indexOf(p);
          return i < 0 ? p : { ...p, quorum: quorums.data![i] as bigint };
        })
      : undefined,
  };
}

const CREATED = parseAbiItem(
  "event ProposalCreated(uint256 proposalId, address proposer, address[] targets, uint256[] values, string[] signatures, bytes[] calldatas, uint256 voteStart, uint256 voteEnd, string description)",
);
const RANGE = 10_000n;
/** Quét lùi tối đa chừng này block: đủ cho mọi votingDelay hợp lý. */
const LOOKBACK = 50_000n;
/** Trần số lần gọi, để RPC giới hạn khoảng rất hẹp không biến một mô tả thành hàng trăm request. */
const MAX_CALLS = 120;

/**
 * Mô tả không nằm trong storage, chỉ có trong event ProposalCreated. Event này nằm ngay trước snapshot nên quét lùi
 * từ đó. Nội dung phải khớp descriptionHash lấy từ contract, nên RPC không thể trả một mô tả khác.
 */
export async function findDescription(
  client: Pick<PublicClient, "getLogs">,
  governor: Address,
  p: Pick<ProposalV2, "id" | "snapshot" | "descriptionHash">,
  latest: bigint,
): Promise<string> {
  const toBlock = p.snapshot < latest ? p.snapshot : latest;
  const chunks = readRanges(
    toBlock >= LOOKBACK ? toBlock - LOOKBACK + 1n : 0n,
    toBlock,
    rangeSizer(RANGE),
    (fromBlock, to) =>
      client.getLogs({ address: governor, event: CREATED, fromBlock, toBlock: to }),
    rangeRejected,
    true,
  );
  let calls = 0;
  for await (const { value } of chunks) {
    const text = value.find((l) => l.args.proposalId === p.id)?.args.description;
    if (text !== undefined) {
      if (keccak256(stringToBytes(text)) !== p.descriptionHash)
        throw new Error(vi.detailV2.descriptionMismatch);
      return text;
    }
    if (++calls >= MAX_CALLS) break;
  }
  throw new Error(vi.detailV2.descriptionMissing);
}

/** Mô tả không bao giờ đổi nên mỗi proposal chỉ đọc một lần trong phiên. */
export function useDescriptions(rows: ProposalV2[] | undefined, latest: bigint | undefined) {
  const { chainId, rpcUrl } = useAppConfig();
  const { governor } = useV2Config();
  const client = usePublicClient({ chainId });
  const queries = useQueries({
    queries: (rows ?? []).map((p) => ({
      queryKey: ["v2-description", rpcUrl, governor, p.id.toString(), p.descriptionHash],
      queryFn: () => findDescription(client!, governor, p, latest!),
      enabled: !!client && latest !== undefined,
      staleTime: Infinity,
      gcTime: Infinity,
    })),
  });
  return new Map(
    (rows ?? []).map((p, i) => {
      const { data, error, refetch } = queries[i]!;
      return [p.id, { text: data ? parseDescription(data) : undefined, error, refetch }];
    }),
  );
}

export type GovernorSettings = {
  threshold: bigint;
  votingDelay: bigint;
  votingPeriod: bigint;
  quorumPercent: bigint;
  guardian: Address;
  minDelay: bigint;
  supply: bigint;
  treasuryGov: bigint;
};

/** Tham số đang áp dụng và số dư quỹ, đọc thẳng từ contract, không ghi cứng trong web. */
export function useGovernorSettings(blockNumber: bigint | undefined) {
  const { chainId, govToken } = useAppConfig();
  const { governor, timelock } = useV2Config();
  const g = { chainId, address: governor, abi: governorAbi } as const;
  const token = { chainId, address: govToken, abi: govTokenAbi } as const;
  const read = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...g, functionName: "proposalThreshold" },
      { ...g, functionName: "votingDelay" },
      { ...g, functionName: "votingPeriod" },
      { ...g, functionName: "quorumNumerator" },
      { ...g, functionName: "proposalGuardian" },
      { chainId, address: timelock, abi: timelockAbi, functionName: "getMinDelay" },
      { ...token, functionName: "totalSupply" },
      { ...token, functionName: "balanceOf", args: [timelock] },
    ],
    blockNumber,
    query: { enabled: blockNumber !== undefined },
  });
  const eth = useBalance({
    chainId,
    address: timelock,
    blockNumber,
    query: { enabled: blockNumber !== undefined },
  });
  const d = read.data as
    readonly [bigint, bigint, bigint, bigint, Address, bigint, bigint, bigint] | undefined;
  return {
    reads: [read, eth],
    settings: d && {
      threshold: d[0],
      votingDelay: d[1],
      votingPeriod: d[2],
      quorumPercent: d[3],
      guardian: d[4],
      minDelay: d[5],
      supply: d[6],
      treasuryGov: d[7],
    },
    treasuryEth: eth.data?.value,
  };
}

/** Giờ của chain. Khóa chờ so với block.timestamp, không so với đồng hồ của máy. */
export function useChainTime(blockNumber: bigint | undefined) {
  const { chainId } = useAppConfig();
  const block = useBlock({ chainId, blockNumber, query: { enabled: blockNumber !== undefined } });
  return { read: block, timestamp: block.data?.timestamp };
}
