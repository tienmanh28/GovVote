# Điều tra: bước "Dựng chain demo" trong CI bị treo

Ngày đo: 23/12/2026. Trạng thái: đã giảm thiểu bằng `--slow`; nguyên nhân bên trong Anvil chưa xác minh.

## Triệu chứng

- Job e2e thỉnh thoảng dừng ở bước dựng chain với mã thoát 124 (`timeout 180s` trong `ci.yml`).
- Ví dụ run 43740310900: SeedDemo gửi 4 giao dịch, log Anvil chỉ có 2 giao dịch được mine, còn `forge` hỏi receipt (biên nhận giao dịch) cho tới khi hết giờ.

## Cách tái hiện

Mỗi vòng dùng một Anvil mới ở cổng 8549, chạy Deploy rồi SeedDemo với cùng tham số như `scripts/ci/prepare-chain.sh`, bọc mỗi lệnh `forge script` bằng `timeout 12s`. So sánh hai chế độ, xen kẽ từng vòng: có và không có `--slow`. Không retry. Khi một lệnh hết giờ, đọc `cast nonce <deployer>` và `cast rpc txpool_content`, gọi `cast rpc anvil_mine 1` rồi đọc lại.

Môi trường: Foundry 1.7.1, WSL2. Bốn nhóm chạy song song, mỗi nhóm 50 vòng cho mỗi chế độ, có mạng cô lập và 2 CPU riêng.

## Số đo

| Chế độ         | Số vòng | Treo ở Deploy | Treo ở SeedDemo | Tổng treo | Thời gian trung bình mỗi vòng |
| -------------- | ------: | ------------: | --------------: | --------: | ----------------------------: |
| Không `--slow` |     200 |             1 |              13 | 14 (7%)   |  1.154 ms (tính cả vòng treo) |
| Có `--slow`    |     200 |             0 |               0 | 0         |                        326 ms |

Người review đo độc lập trên máy 2 CPU: 12/200 khi không có `--slow`, 0/200 khi có.

## Bằng chứng từ txpool

Txpool là nơi Anvil giữ giao dịch chưa vào block: `pending` là sẵn sàng để mine, `queued` là còn chờ.

- Cả 14 lần treo: `pending` rỗng, và nonce nhỏ nhất trong `queued` BẰNG nonce kế tiếp của ví. Đây không phải nonce gap (thiếu một nonce ở giữa), nên giao dịch đáng lẽ phải nằm ở `pending`.
- Ví dụ hay gặp nhất: nonce của ví là 4, `queued` chứa nonce 4 và 5.
- Sau `anvil_mine 1`, số block tăng nhưng giao dịch vẫn nằm trong `queued` ở cả 14 lần.

**Suy luận, chưa xác minh trong mã nguồn Anvil:** có race (hai việc chạy đồng thời, kết quả tùy việc nào xong trước) giữa lúc Anvil mine một giao dịch và lúc nhận giao dịch nonce kế tiếp. Điều này khớp với txpool và với việc `--slow` làm hết treo, nhưng chưa phải bằng chứng trực tiếp.

## Cách sửa

- Thêm `--slow` vào cả hai lệnh `forge script` (Deploy và SeedDemo). `forge` chờ receipt của giao dịch trước rồi mới gửi giao dịch sau, nên không còn hai giao dịch cùng ví đang chờ một lúc.
- Khi lỗi hoặc hết giờ, script ghi số block, nonce và txpool vào `chain-state-at-failure.txt` trong thư mục chẩn đoán. Phần này chỉ đọc. Mã thoát giữ nguyên so với bản cũ: 7 khi `forge` trả 7, 124 khi hết giờ, kể cả khi Anvil ngừng trả lời.
- Không đổi `ci.yml`, không nới `timeout 180s`, không thêm retry.

Chạy trọn `prepare-chain.sh` 3 lần trên chain mới: cả 3 lần proposal #1 Succeeded, For 600.000 / Against 250.000 GOV.

## Giới hạn

- 0/200 không chứng minh tỷ lệ treo bằng 0; với 200 vòng, cận trên 95% vào khoảng 1,5%.
- Đo trên máy cá nhân, không phải runner của GitHub.
- Artifact của các lần CI đỏ cũ không có txpool, nên chỉ kết luận được là triệu chứng khớp, chưa chứng minh cùng nguyên nhân.
- `--slow` là cách tránh, không sửa Anvil. Chưa thử phiên bản Anvil khác.
- Nếu treo lại sau thay đổi này: không chạy lại job, đọc `chain-state-at-failure.txt` trong artifact trước.
