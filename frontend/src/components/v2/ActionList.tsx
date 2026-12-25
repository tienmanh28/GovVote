// Những việc sẽ chạy thật nếu proposal thông qua, viết bằng lời, kèm dữ liệu gốc để tự kiểm.
import { useAppConfig, useV2Config } from "../../appContext.ts";
import { describeAction, type Action } from "../../lib/v2/actions.ts";
import { ExplorerValue, Notice } from "../ui.tsx";

export function ActionList({ actions }: { actions: Action[] }) {
  const { govToken } = useAppConfig();
  const contracts = { ...useV2Config(), govToken };
  return (
    <ol className="space-y-3" data-testid="action-list">
      {actions.map((action, i) => {
        const view = describeAction(action, contracts);
        return (
          // Thứ tự hành động cố định từ lúc tạo proposal nên dùng chỉ số làm key là an toàn.
          <li key={i} className="space-y-2">
            <p className="text-lg font-semibold text-ink wrap-anywhere">
              {actions.length > 1 && `${i + 1}. `}
              {view.text}
            </p>
            {view.address && (
              <p className="text-sm">
                {view.text.startsWith("Gửi") ? "Người nhận: " : "Địa chỉ: "}
                <ExplorerValue kind="address" value={view.address} />
              </p>
            )}
            {view.warning && (
              <div data-testid="action-warning">
                <Notice tone="error" title="Cần đọc kỹ trước khi bỏ phiếu">
                  {view.warning}
                </Notice>
              </div>
            )}
            <details className="text-xs text-muted">
              <summary className="flex min-h-11 cursor-pointer items-center underline">
                Dữ liệu gốc của lệnh
              </summary>
              <dl className="space-y-1 font-mono break-all">
                <dt>target</dt>
                <dd className="text-body">{action.target}</dd>
                <dt>value (wei)</dt>
                <dd className="text-body">{action.value.toString()}</dd>
                <dt>calldata</dt>
                <dd className="text-body">{action.data}</dd>
              </dl>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
