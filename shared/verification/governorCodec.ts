// Mã hóa và giải mã ABI cho Verify v2. Frontend và CLI mỗi bên có node_modules riêng nên viem được truyền vào,
// nhờ vậy chỉ có MỘT bản logic cho cả hai.
import type { GovernorCodec, GovernorEvent } from "./governor.ts";

type Abi = readonly unknown[];
type AbiCall = { abi: Abi; functionName: string };
export type ViemAbi = {
  encodeFunctionData(p: AbiCall & { args: readonly unknown[] }): string;
  decodeFunctionResult(p: AbiCall & { data: string }): unknown;
  decodeEventLog(p: { abi: Abi; data: string; topics: string[]; strict: true }): {
    eventName: string;
    args: unknown;
  };
  toEventSelector(event: unknown): string;
  hashText(text: string): string;
};

const GOVERNOR_EVENTS: GovernorEvent[] = [
  "ProposalCreated",
  "VoteCast",
  "VoteCastWithParams",
  "ProposalQueued",
  "ProposalExecuted",
  "ProposalCanceled",
];

export function makeGovernorCodec(
  viem: ViemAbi,
  abi: { governor: Abi; token: Abi; timelock: Abi },
): GovernorCodec {
  const event = (from: Abi, name: string) => {
    const found = (from as { type: string; name?: string }[]).find(
      (e) => e.type === "event" && e.name === name,
    );
    if (!found) throw new Error(`ABI thiếu event ${name}`);
    return found;
  };
  const events = [
    ...GOVERNOR_EVENTS.map((name) => event(abi.governor, name)),
    event(abi.timelock, "CallExecuted"),
  ];
  const topics = new Map(events.map((e) => [e.name!, viem.toEventSelector(e)]));
  return {
    encode: (target, functionName, args) =>
      viem.encodeFunctionData({ abi: abi[target], functionName, args }),
    decode: (target, functionName, data) =>
      viem.decodeFunctionResult({ abi: abi[target], functionName, data }),
    topic: (name) => topics.get(name)!,
    event(log) {
      if (typeof log.data !== "string" || !Array.isArray(log.topics))
        throw new Error("Malformed log");
      const decoded = viem.decodeEventLog({
        abi: events,
        data: log.data,
        topics: log.topics as string[],
        strict: true,
      });
      return { name: decoded.eventName, args: decoded.args as Record<string, unknown> };
    },
    hashText: viem.hashText,
  };
}
