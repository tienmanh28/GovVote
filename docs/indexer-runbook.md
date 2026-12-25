# Indexer: Owner tự deploy Worker và D1

**Trạng thái: chưa deploy lên Cloudflare.** Code mới kiểm bằng test và D1 local trên máy. Indexer chỉ dùng cho v2; governor v2 phải deploy xong (xem [v2/sepolia-runbook.md](v2/sepolia-runbook.md)) thì mới có địa chỉ để điền.

## Indexer làm gì

```
Sepolia ── eth_getLogs ──> Worker (cron 5 phút) ── ghi ──> D1
                                                           │
web ── GET /v1/... <──────── Worker (API chỉ đọc) <─────── đọc
web ── eth_call / eth_getLogs ──> Sepolia   (Verify và mọi thao tác ký đọc thẳng chain)
```

- Chỉ lưu block đã đủ **64 confirmations** (số block chồng lên), nên lịch sử trên web trễ khoảng 13 đến 18 phút.
- Mỗi event được khóa theo `(block, logIndex)` nên chạy lại không ghi trùng.
- Indexer chưa đặt, lỗi, chậm hơn 4 giây hoặc dữ liệu cũ thì web ẩn thẻ "Lịch sử phiếu"; phần còn lại của web vẫn đọc RPC như trước.

## Các bước deploy

Mọi lệnh chạy trong thư mục `indexer/`. Chỉ dùng gói **Free**; không bước nào cần thẻ thanh toán. Nếu dashboard đòi nâng gói thì dừng lại.

1. Tạo tài khoản Cloudflare miễn phí (dùng lại tài khoản đang chạy Pages cũng được).
2. Cài thư viện:

   ```bash
   cd indexer
   npm ci --ignore-scripts
   ```

3. Đăng nhập (mở trình duyệt để cấp quyền): `npx wrangler login`
4. Tạo database:

   ```bash
   npx wrangler d1 create govvote-indexer
   ```

   Lệnh in ra `database_id`. Dán vào `indexer/wrangler.jsonc`, thay chuỗi toàn số 0. Nếu lệnh hỏi có tự thêm binding vào config không thì trả lời **No** (binding `DB` đã có sẵn).
5. Tạo bảng:

   ```bash
   npx wrangler d1 migrations apply govvote-indexer --remote
   ```

6. Điền `vars` trong `wrangler.jsonc` (toàn giá trị công khai, không có secret):

   | Biến | Điền gì |
   | --- | --- |
   | `CHAIN_ID` | `11155111` (Sepolia) |
   | `RPC_URL` | giữ publicnode, hoặc RPC công khai khác **không cần key** |
   | `GOVERNOR`, `TIMELOCK` | địa chỉ v2 đã deploy |
   | `START_BLOCK` | block deploy Governor (xem receipt trên Etherscan) |
   | `LOG_RANGE` | `2000`; RPC giới hạn thấp hơn thì indexer tự thu nhỏ |
   | `WEB_ORIGIN` | domain web được gọi API, cách nhau bằng dấu phẩy, không có `/` cuối. Muốn thử trên Preview thì thêm domain Preview vào đây |

7. Deploy:

   ```bash
   npx wrangler deploy
   ```

   Lần đầu wrangler yêu cầu đăng ký subdomain `workers.dev`. Ghi lại URL in ra, ví dụ `https://govvote-indexer.<subdomain>.workers.dev`.
8. Đợi tới 15 phút (Cloudflare cần thời gian bật cron), rồi kiểm:

   ```bash
   curl -s https://govvote-indexer.<subdomain>.workers.dev/v1/health
   ```

   Đúng là khi `"error": null`, `chainId` và `governor` khớp cấu hình, `lastIndexedBlock` tăng sau mỗi 5 phút. Mỗi lượt quét tối đa 10 khúc × 2.000 = 20.000 block, nên lịch sử dài cần nhiều lượt.
9. Nối web: Cloudflare Pages → Settings → Variables and Secrets, đặt `VITE_INDEXER_URL=<URL ở bước 7>` cho **Preview** trước, rồi build lại. CSP tự thêm domain này vào `connect-src` lúc build. Đạt trên Preview thì mới đặt cho Production.

## Khi có lỗi

`/v1/health` trả `error`; log chi tiết xem bằng `npx wrangler tail`.

| `error` | Nghĩa | Cách xử lý |
| --- | --- | --- |
| `CONFIG_INVALID` | Thiếu hoặc sai `vars` | Sửa `wrangler.jsonc`, deploy lại |
| `CONFIG_CHANGED` | Đổi contract, chain hoặc `START_BLOCK` trên database đã có dữ liệu | Xóa dữ liệu (lệnh bên dưới), hoặc tạo database mới |
| `WRONG_CHAIN` | RPC không đúng `CHAIN_ID` | Sửa `RPC_URL` |
| `MISSING_BLOCK`, `BAD_LOG` | RPC trả dữ liệu thiếu hoặc sai | Đợi lượt sau; lặp lại thì đổi `RPC_URL` |
| `RPC_OR_DB_FAILURE` | RPC hoặc D1 lỗi, kể cả hết hạn mức ngày | Đợi; xem `wrangler tail` |

Lượt lỗi không đẩy con trỏ lên, nên lượt sau đọc lại đúng khoảng đó.

Xóa dữ liệu để index lại từ đầu (dữ liệu dựng lại được từ chain):

```bash
npx wrangler d1 execute govvote-indexer --remote --command "DELETE FROM sync; DELETE FROM proposals; DELETE FROM votes; DELETE FROM lifecycle; DELETE FROM executions;"
```

**Tắt indexer:** xóa `VITE_INDEXER_URL` ở Pages rồi build lại. Muốn dừng luôn cron thì `npx wrangler delete`.

## Giới hạn gói Free và mức dùng ước tính

Theo tài liệu Cloudflare đọc ngày 26/12/2026: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).

| Giới hạn | Free | Indexer dùng (ước tính từ code, chưa đo trên Cloudflare) |
| --- | --- | --- |
| Request Worker | 100.000/ngày | cron 288/ngày; còn lại cho API. Mỗi tab proposal đang mở gọi lại mỗi phút, nên đủ cho khoảng 69 tab mở liên tục |
| CPU | 10 ms mỗi request hoặc cron (không tính thời gian chờ mạng) | **chưa đo** |
| Subrequest | 50 mỗi lượt | khoảng 23, tối đa khoảng 39 khi phải thu nhỏ khúc |
| Cron trigger | 5 mỗi tài khoản | 1 |
| Kích thước Worker | 3 MB (gzip) | 29 KiB |
| D1 ghi | 100.000 dòng/ngày | tối đa 288 dòng con trỏ, cộng khoảng 3 dòng mỗi phiếu |
| D1 đọc | 5 triệu dòng/ngày | khoảng 101 dòng mỗi trang phiếu; trang lệnh chi tối đa khoảng 300 |
| D1 dung lượng | 500 MB mỗi database | chỉ vài dòng mỗi phiếu |

Vượt hạn mức thì request lỗi tới 00:00 UTC; web ẩn thẻ lịch sử, không tính tiền.

## Chạy thử local

```bash
cd indexer
npx wrangler d1 migrations apply govvote-indexer --local
npx wrangler dev --var CHAIN_ID:31337 --var RPC_URL:http://127.0.0.1:8545 \
  --var GOVERNOR:<địa chỉ> --var TIMELOCK:<địa chỉ> --var START_BLOCK:1 \
  --var WEB_ORIGIN:http://127.0.0.1:5173
# Cửa sổ khác: chạy cron một lượt rồi xem kết quả
curl http://127.0.0.1:8787/cdn-cgi/local/scheduled
curl http://127.0.0.1:8787/v1/health
```

Test: `npm run typecheck`, `npm test`, `npm run test:anvil` (tự bật Anvil riêng, cần `forge build` trước), `npm run build` (đóng gói thử, không deploy).

## API

Chỉ `GET`. `limit` từ 1 đến 100 (mặc định 20); trang sau dùng `cursor` lấy từ `nextCursor`, mới nhất trước.

| Đường dẫn | Trả về |
| --- | --- |
| `/v1/proposals` | proposal và trạng thái vòng đời |
| `/v1/proposals/:id/votes` | phiếu của một proposal |
| `/v1/voters/:address/votes` | phiếu của một địa chỉ |
| `/v1/treasury/executions` | lệnh Timelock đã chạy; `proposalId: null` là gọi Timelock trực tiếp, ngoài Governor |
| `/v1/health` | đã index tới block nào, lỗi gần nhất |
