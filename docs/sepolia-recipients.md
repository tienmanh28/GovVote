# Địa chỉ nhận GOV trên Sepolia

Bảng địa chỉ Owner chốt để phân phối theo [sepolia-runbook.md](sepolia-runbook.md) mục 5. Owner cung cấp bốn địa chỉ ngày 23/12/2026; đây là tài khoản demo, chỉ dùng cho testnet. **Owner đã so khớp cả bốn địa chỉ với MetaMask và đã chuyển GOV ngày 23/12/2026**; giao dịch ở [sepolia-deployment.md](sepolia-deployment.md).

Chỉ ghi địa chỉ công khai (`0x` và 40 ký tự hex). Không bao giờ ghi private key hay seed phrase (cụm từ khôi phục ví) vào file này.

| Tên     | Địa chỉ công khai                            | Lượng GOV đã nhận | Owner xác nhận bằng mắt |
| ------- | -------------------------------------------- | ----------------: | :---------------------: |
| Alice   | `0x3b6BC82B60492FfCbd7c3AfE6B72F01E9fe6ea4D` |           400.000 |            ☑            |
| Bob     | `0x1eFD377Ea5111a3fb2a8645F4215fb6A01F97590` |           250.000 |            ☑            |
| Charlie | `0xdE14AdDD704Db301D7679678d626Ff616cddCb60` |           200.000 |            ☑            |
| David   | `0x7c0E58b119c912b36239A531fCa3EA30E34F2669` |           150.000 |            ☑            |
| Tổng    |                                              |         1.000.000 |                         |

Deployer: `0xC93A6A367C209E86491EaFA3B41b3C8436C72B8E` (đã đối chiếu: keystore `govvote-deployer` ký các giao dịch deploy từ đúng địa chỉ này). Deployer không được trùng với ví nhận nào.

Đã kiểm offline ngày 23/12/2026: cả bốn đúng checksum, khác nhau và khác deployer. Đã kiểm on-chain cùng ngày: `check-state.sh distribution` ĐẠT.

## Cách kiểm trước khi đánh dấu ☑

1. Sao chép địa chỉ từ MetaMask, không gõ tay. Giữ nguyên chữ hoa và chữ thường vì đó là checksum (mã kiểm lỗi gõ sai) theo EIP-55.
2. Chạy `cast to-check-sum-address <địa chỉ>`. Lệnh này tính offline, kết quả phải giống hệt địa chỉ đã dán.
3. Bốn địa chỉ phải khác nhau và khác deployer. `check-state.sh preflight` kiểm lại điều này và kiểm từng ví không phải contract.
4. Mở MetaMask, so lại từng địa chỉ bằng mắt với bảng rồi mới đánh dấu. Chuyển GOV sai địa chỉ thì không lấy lại được.
