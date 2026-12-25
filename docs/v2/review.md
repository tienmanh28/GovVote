# Review độc lập contract v2, ngày 25/12/2026

Người review là một phiên AI riêng, chỉ đọc, không tham gia viết code. **Đây không phải audit.** Phạm vi: `GovVoteGovernor`, cách ghép với Timelock và bộ test tại commit `507b859`.

**Kết quả: không có lỗi Critical, High hay Medium trong contract.** Có 7 điểm Low, 2 điểm Info và 3 lỗ hổng của bộ test. Bytecode không đổi sau review.

## Điểm nêu ra và cách xử lý

| ID | Nội dung | Xử lý |
|---|---|---|
| L1 | Một proposal thắng đặt tham số xấu có thể làm quỹ kẹt vĩnh viễn | Ghi vào threat model, có test. Web phải cảnh báo |
| L2 | Constructor chỉ chặn số 0, không chặn giá trị quá lớn | Script deploy dùng hằng số cố định; CheckV2 so từng tham số |
| L3 | Proposal thắng dùng `relay()` xếp được lệnh chi ngoài luồng Governor | Ghi vào threat model, có test. Web cảnh báo, indexer nghe event của Timelock |
| L4 | Phiếu kèm `params` phát `VoteCastWithParams` thay vì `VoteCast` | Có test. Verify, CLI và indexer phải đọc cả hai |
| L5 | Chữ ký gắn với số thứ tự proposal, không gắn với nội dung | Web chỉ cho ký khi proposal đã Active |
| L6 | Dồn phiếu vào block cuối thì phe kia không kịp trả lời | Ghi vào threat model |
| L7 | Proposal đã xếp lịch không hết hạn | Ghi vào threat model, có test |
| I1 | Đổi Timelock khi còn proposal Queued thì lệnh cũ bị bỏ lại | Ghi vào threat model, có test |
| I2 | Thiếu đuôi `#proposer=` thì nội dung có thể bị kẻ khác chiếm rồi hủy | Web luôn tự thêm đuôi; có test |
| T1–T3 | Test chưa phủ `relay`, `updateTimelock`, mốc thời gian, chữ ký mở rộng | Đã bổ sung |

## Đột biến

Đột biến là cố ý sửa sai code rồi xem test có đỏ không. Bản review thử 14 đột biến mới, 10 cái lọt lưới. Sau khi bổ sung test, 12 trong 14 đột biến đó được chạy lại, gồm đủ 10 cái từng lọt, và đều bị bắt. Hai đột biến của script deploy (quên bỏ admin, quên cấp CANCELLER) và một của cấu hình (quorum 10%) cũng bị bắt.
