// Phiếu ký bằng EIP-712 (chữ ký trên dữ liệu có cấu trúc, ví hiện rõ từng trường).
// Người có quyền biểu quyết ký miễn phí; ví bất kỳ nộp hộ và trả gas bằng castVoteBySig.
// Mã phiếu chỉ chứa dữ liệu sẽ công khai trên chain, không chứa khóa hay bí mật nào.
import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";

export const SUPPORT = { Against: 0, For: 1, Abstain: 2 } as const;
export type Support = (typeof SUPPORT)[keyof typeof SUPPORT];
export const SUPPORT_LABELS = [
  "Against (Phản đối)",
  "For (Đồng ý)",
  "Abstain (Trắng, chỉ tính vào quorum)",
] as const;

export type SignedBallot = {
  chainId: number;
  governor: Address;
  proposalId: bigint;
  support: Support;
  voter: Address;
  signature: Hex;
};

/** Domain khớp eip712Domain() của Governor: tên "GovVote", phiên bản "1". */
export function ballotTypedData(b: Omit<SignedBallot, "signature"> & { nonce: bigint }) {
  return {
    domain: {
      name: "GovVote",
      version: "1",
      chainId: b.chainId,
      verifyingContract: b.governor,
    },
    types: {
      Ballot: [
        { name: "proposalId", type: "uint256" },
        { name: "support", type: "uint8" },
        { name: "voter", type: "address" },
        { name: "nonce", type: "uint256" },
      ],
    },
    primaryType: "Ballot",
    message: { proposalId: b.proposalId, support: b.support, voter: b.voter, nonce: b.nonce },
  } as const;
}

/** base64url (chữ, số, "-", "_") để mã nằm gọn trong link và không bị ứng dụng chat cắt. */
export function encodeBallot(b: SignedBallot): string {
  const json = JSON.stringify([
    1,
    b.chainId,
    b.governor,
    b.proposalId.toString(),
    b.support,
    b.voter,
    b.signature,
  ]);
  return btoa(json).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Nhận mã phiếu hoặc cả đường link. Dữ liệu lạ trả null, không ném lỗi. */
export function decodeBallot(text: string): SignedBallot | null {
  const code = text.trim().split("#/ballot/").pop()!;
  if (!/^[\w-]{1,4000}$/.test(code)) return null;
  try {
    const raw: unknown = JSON.parse(atob(code.replaceAll("-", "+").replaceAll("_", "/")));
    if (!Array.isArray(raw) || raw.length !== 7 || raw[0] !== 1) return null;
    const [, chainId, governor, id, support, voter, signature] = raw as unknown[];
    if (
      !Number.isSafeInteger(chainId) ||
      typeof governor !== "string" ||
      !isAddress(governor) ||
      typeof id !== "string" ||
      !/^[1-9]\d{0,77}$/.test(id) ||
      BigInt(id) >= 2n ** 256n ||
      (support !== 0 && support !== 1 && support !== 2) ||
      typeof voter !== "string" ||
      !isAddress(voter) ||
      !isHex(signature) ||
      signature.length < 4 ||
      signature.length % 2 !== 0
    )
      return null;
    return {
      chainId: chainId as number,
      governor: getAddress(governor),
      proposalId: BigInt(id),
      support,
      voter: getAddress(voter),
      signature,
    };
  } catch {
    return null;
  }
}
