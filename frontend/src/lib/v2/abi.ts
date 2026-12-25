// ABI dùng khi mô phỏng và gửi giao dịch tới Governor. Execute gọi xuyên qua Timelock tới token, nên thêm lỗi của
// hai contract đó thì mới giải mã được lý do thất bại thật.
import { governorAbi } from "../../abi/governor.ts";
import { govTokenAbi } from "../../abi/govToken.ts";
import { timelockAbi } from "../../abi/timelock.ts";

type ErrorItem<T> = T extends { type: "error" } ? T : never;
const errorsOf = <T extends { type: string }>(abi: readonly T[]) =>
  abi.filter((e): e is ErrorItem<T> => e.type === "error");

export const governorWriteAbi = [
  ...governorAbi,
  ...errorsOf(timelockAbi).filter((e) => e.name.startsWith("Timelock")),
  ...errorsOf(govTokenAbi).filter((e) => e.name.startsWith("ERC20")),
] as const;
