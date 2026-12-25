// Đọc eth_getLogs theo khúc: RPC từ chối vì khoảng quá rộng thì chia đôi và đọc lại đúng chỗ đang dừng.
// Hàm thuần, không phụ thuộc viem hay mạng, để web, CLI và indexer dùng chung.

/** Số lần thu nhỏ tối đa cho một phiên đọc: đủ để đi từ 10.000 block xuống 1 block. */
export const MAX_SHRINKS = 16;

/** Trạng thái giữ qua nhiều lượt đọc, để không phải dò lại giới hạn của cùng một RPC. */
export type RangeSizer = { size: bigint; shrinks: number };
export const rangeSizer = (size: bigint): RangeSizer => ({ size, shrinks: 0 });

export type RangeChunk<T> = { from: bigint; to: bigint; value: T };

/**
 * Trả lần lượt các khúc phủ kín [from, to] (tính cả hai đầu), không chồng lấn và không hổng:
 * con trỏ chỉ nhích sau khi khúc hiện tại đọc xong. Khúc nào không đọc được thì ném lỗi của lần đọc đó,
 * nên nơi gọi không bao giờ nhận một kết quả thiếu mà tưởng là đủ.
 *
 * `rejected` cho biết lỗi có đáng thu nhỏ khúc hay không. `backward` đọc từ `to` lùi về `from`.
 */
export async function* readRanges<T>(
  from: bigint,
  to: bigint,
  sizer: RangeSizer,
  read: (from: bigint, to: bigint) => Promise<T>,
  rejected: (error: unknown) => boolean,
  backward = false,
): AsyncGenerator<RangeChunk<T>> {
  if (sizer.size < 1n) throw new Error("Kích thước khúc phải >= 1.");
  let low = from,
    high = to;
  while (low <= high) {
    const span = sizer.size - 1n;
    const a = backward ? (high - span > low ? high - span : low) : low;
    const b = backward ? high : low + span < high ? low + span : high;
    let value: T;
    try {
      value = await read(a, b);
    } catch (error) {
      if (a === b || sizer.shrinks >= MAX_SHRINKS || !rejected(error)) throw error;
      sizer.shrinks++;
      sizer.size = (b - a + 1n) / 2n;
      continue;
    }
    yield { from: a, to: b, value };
    if (backward) high = a - 1n;
    else low = b + 1n;
  }
}

/**
 * Phân loại lỗi của viem cho `readRanges`: mất mạng, quá giờ hay bị chặn vì gọi nhiều (429) thì thu nhỏ
 * khoảng cũng vô ích; lỗi còn lại coi là RPC từ chối khoảng đang hỏi.
 */
export function rangeRejected(error: unknown): boolean {
  const e = (error ?? {}) as { name?: string; status?: number };
  if (e.name === "TimeoutError") return false;
  if (e.name === "HttpRequestError") return e.status === 400 || e.status === 413;
  return true;
}
