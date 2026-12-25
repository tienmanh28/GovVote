// Chặn các trang v2 khi địa chỉ cấu hình không ghép thành một hệ: Governor phải trỏ đúng token và Timelock.
import type { ReactNode } from "react";
import { useBytecode, useReadContracts } from "wagmi";
import { governorAbi } from "../../abi/governor.ts";
import { useAppConfig, useV2Config } from "../../appContext.ts";
import { ReadError } from "../ReadError.tsx";
import { Notice, Spinner } from "../ui.tsx";

export function V2Guard({ children }: { children: ReactNode }) {
  const { chainId, govToken } = useAppConfig();
  const { governor, timelock } = useV2Config();
  const governorCode = useBytecode({ chainId, address: governor });
  const timelockCode = useBytecode({ chainId, address: timelock });
  const base = { chainId, address: governor, abi: governorAbi } as const;
  const links = useReadContracts({
    allowFailure: false,
    contracts: [
      { ...base, functionName: "token" },
      { ...base, functionName: "timelock" },
    ],
    query: { enabled: !!governorCode.data },
  });
  const fail = (text: string) => (
    <div data-testid="config-error">
      <Notice tone="error" title="Lỗi cấu hình">
        {text}
      </Notice>
    </div>
  );
  // useBytecode trả null (không phải lỗi) khi địa chỉ không có code.
  if (governorCode.isSuccess && !governorCode.data)
    return fail(`Không có bytecode tại VITE_GOVERNOR = ${governor}.`);
  if (timelockCode.isSuccess && !timelockCode.data)
    return fail(`Không có bytecode tại VITE_TIMELOCK = ${timelock}.`);
  const reads = [governorCode, timelockCode, links];
  if (reads.some((q) => q.error)) return <ReadError queries={reads} />;
  if (!links.data || !timelockCode.data) return <Spinner label="Đang kiểm tra contract…" />;
  const [token, linked] = links.data;
  if (token.toLowerCase() !== govToken.toLowerCase())
    return fail(`Governor dùng token ${token}, khác VITE_GOV_TOKEN = ${govToken}.`);
  if (linked.toLowerCase() !== timelock.toLowerCase())
    return fail(`Governor dùng Timelock ${linked}, khác VITE_TIMELOCK = ${timelock}.`);
  return children;
}
