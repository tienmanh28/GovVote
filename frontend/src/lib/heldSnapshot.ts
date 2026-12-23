// Giữ ảnh chụp dữ liệu ĐẦY ĐỦ gần nhất trong lúc đọc block mới.
// Số block nằm trong khóa của mọi lệnh đọc, nên mỗi block mới là một bộ query mới bắt đầu từ rỗng. Nếu trang chỉ
// vẽ theo query đang chạy thì cứ mỗi block (khoảng 12 giây trên Sepolia) nội dung bị thay bằng spinner rồi vẽ lại.
// Cách làm: chỉ thay ảnh chụp khi MỌI lệnh đọc của block mới đã xong. Không dùng keepPreviousData cho từng query,
// vì các query về lệch nhau sẽ trộn số liệu của hai block trên cùng một màn hình.
// Đổi scope (ví, RPC, proposal, trang) thì bỏ ảnh cũ. Lỗi đọc do trang tự hiện, không bị ảnh cũ che.
import { useRef } from "react";

export type Held<T> = { scope: string; value?: T };

export function holdSnapshot<T>(previous: Held<T>, live: T | undefined, scope: string): Held<T> {
  if (live !== undefined) return { scope, value: live };
  return previous.scope === scope ? previous : { scope };
}

/** `live` là dữ liệu trọn vẹn của một block, hoặc undefined khi còn lệnh đọc chưa xong. */
export function useHeldSnapshot<T>(live: T | undefined, scope: string): T | undefined {
  const held = useRef<Held<T>>({ scope });
  held.current = holdSnapshot(held.current, live, scope);
  return held.current.value;
}
