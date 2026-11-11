# Zeno — Phân quyền mới: Đại lý = Sun Wise, Người dùng cuối = Zeno (23/10/2026)

Bản gốc các file đã sửa: `zeno/_backup_truoc_khi_sua_2026-10-23/`.

## Mô hình

| Vai trò | Là ai | Đăng nhập bằng | Thấy gì | Cài đặt inverter |
|---|---|---|---|---|
| **Đại lý** | Mọi tài khoản Sun Wise | Tài khoản + mật khẩu Sun Wise | Toàn bộ trạm/máy trong tài khoản Sun Wise của mình | Có |
| **Người dùng cuối** | Tài khoản Zeno, do đại lý tạo | Tên đăng nhập hoặc số điện thoại + mật khẩu đại lý cấp | Chỉ các trạm được gán | Chỉ trạm có quyền **Được cài đặt** |
| Tổng (sungo.vn) | Quản trị Zeno | Như cũ | Tất cả | Có |

- Đại lý thêm trạm/máy mới bằng app Sun Wise như bình thường. Zeno tự cập nhật theo tài khoản Sun Wise.
- Người dùng cuối không cần tài khoản Sun Wise. Server đọc dữ liệu cho họ bằng tài khoản Sun Wise của đại lý.
- Để làm được điều đó, khi đại lý đăng nhập Zeno, mật khẩu Sun Wise được lưu **mã hóa** (AES-GCM) trên server.

## Cách dùng (đại lý)

1. Đăng nhập Zeno bằng tài khoản Sun Wise.
2. Vào menu **Người Dùng Cuối** → **Tạo người dùng**, hoặc bấm nút **Người dùng** trên từng trạm ở trang Trạm.
3. Nhập tên đăng nhập, họ tên, số điện thoại (tùy chọn) và mật khẩu (có nút tạo ngẫu nhiên).
4. Tích các trạm cho người dùng, rồi chọn quyền từng trạm: **Chỉ xem** hoặc **Được cài đặt**.
5. Bấm **Sao chép để gửi Zalo/SMS**. Mật khẩu chỉ hiện một lần.
6. Quản lý sau này ngay trên thẻ người dùng: bấm nhãn quyền để đổi, sửa trạm, đặt lại mật khẩu, khóa/mở khóa, xóa.
7. Khóa tài khoản hoặc đổi mật khẩu thì khách bị đăng xuất ngay.

## Thay đổi kỹ thuật

- **Vai trò** (`deviceOwnership.getUserRole`): bỏ cách đoán vai trò theo tên tài khoản (tên chứa "solar", "tho"… thì thành đại lý). Thứ tự xét: Tổng → người dùng cuối → còn lại là đại lý.
- **Kho người dùng cuối:** `device_ownership.json → endUsers`, đồng bộ GCS như dữ liệu cũ. Mật khẩu băm PBKDF2.
- **Ghi nhớ chủ trạm:** `stationDealers` lưu trạm nào thuộc đại lý nào. Bỏ việc đoán chủ trạm theo tên trạm và bỏ mặc định `sungo123`.
- **Bỏ mượn token Master:** trước đây tài khoản nào không vào được Sun Wise sẽ bị cấp token của tài khoản Master, nên thấy toàn bộ trạm của Master. Nay server báo "đăng nhập lại". Cũng bỏ luôn kiểu đăng nhập "offline" bằng PostgreSQL vốn cấp token Master.
- **API mới** `/api/end-users`:
  - `GET /` — danh sách người dùng cuối
  - `GET /stations` — trạm trong tài khoản Sun Wise của đại lý
  - `POST /` — tạo mới
  - `PUT /:account` — sửa
  - `DELETE /:account` — xóa
  - Đại lý chỉ gán được trạm trong tài khoản Sun Wise của mình. Không sửa được người dùng của đại lý khác.
- **Chặn quyền** ở `routes/stations.js` (chặn chung cho mọi API trạm):
  - Người dùng cuối chỉ gọi được API xem cho trạm/thiết bị đã gán.
  - API ghi cấu hình cần quyền CONFIG.
  - Thu nạp máy, xóa, gán, chia sẻ, Wi-Fi đều bị chặn (403).
  - `/api/customers`, `/api/groups`, `/api/end-users` bị chặn với người dùng cuối. `/api/alarms` trả danh sách rỗng.
- **Phiên đăng nhập** người dùng cuối mất hiệu lực khi tài khoản bị xóa, bị khóa, hoặc đổi mật khẩu sau khi cấp phiên. Phiên kiểu cũ mang vai trò "khách" (userType 3) của tài khoản không phải người dùng cuối cũng bị từ chối. Ứng dụng tự đưa về màn hình đăng nhập.
- `POST /api/stations/settings` (đơn giá, công suất dự án) trước đây không kiểm tra đăng nhập. Nay bắt buộc đăng nhập, và người dùng cuối cần quyền CONFIG.
- Trạm không có ID trên Cloud được gán mã ổn định `ST-<deviceId>` thay cho `ST-<thời gian>`, vốn đổi sau mỗi lần gọi.

## Giao diện

- Trang mới **Người Dùng Cuối** (`client/src/pages/EndUsers.jsx`). Menu đại lý thay "Khách hàng" bằng "Người dùng"; Tổng có cả hai.
- Trang Trạm:
  - Đại lý: tiêu đề "Trạm trong tài khoản Sun Wise", thêm nút **Người dùng (n)** trên từng trạm.
  - Người dùng cuối: nhãn **Chỉ xem / Được cài đặt**, ẩn nút Cấu hình và Cài đặt dự án khi chỉ xem.
  - Ẩn nút "Chia sẻ đại lý" và "Cấu hình Wi-Fi" của mô hình cũ.
- Bảng điều khiển: người dùng cuối chỉ xem thì thấy nhãn 👁 Chỉ xem, không có nút cài đặt.
- Màn hình đăng nhập có dòng hướng dẫn: đại lý dùng tài khoản Sun Wise, chủ nhà dùng tài khoản đại lý cấp.

## Ảnh hưởng khi deploy

- **Mọi người phải đăng nhập lại một lần.**
- Tài khoản trước đây là "khách" (vd. `sungo123`, `dungkiep`) giờ là **đại lý** và thấy đúng trạm trong tài khoản Sun Wise của mình. Họ phải đăng nhập bằng mật khẩu Sun Wise để server lưu phiên.
- Tài khoản chưa từng đăng nhập Sun Wise qua Zeno (server chưa có mật khẩu) sẽ không còn thấy dữ liệu nhờ token Master. Đây là hành vi đúng.
- Người dùng cuối xem được dữ liệu khi server còn giữ phiên Sun Wise của đại lý. Nếu đại lý đổi mật khẩu Sun Wise, đại lý cần đăng nhập Zeno lại một lần.
- Trang "Quản lý Đại lý & Khách" và cơ chế chia sẻ/gán `installer`/`customer` cũ vẫn giữ để tương thích, nhưng không còn là cách phân quyền chính.

## Đã kiểm tra

- `server/test/roles.test.js` có 11 bài, chạy toàn bộ luồng HTTP với Cloud Sun Wise giả lập:
  - đại lý chỉ thấy trạm của mình;
  - tạo người dùng, chặn gán trạm của đại lý khác, chặn tên trùng;
  - người dùng cuối đăng nhập bằng tên hoặc số điện thoại;
  - chỉ xem không ghi được cấu hình, đổi sang được cài đặt thì ghi được;
  - chặn các thao tác quản trị;
  - đại lý khác không sửa/xóa được;
  - khóa tài khoản / đổi mật khẩu thì phiên cũ mất hiệu lực;
  - không còn mượn token Master.
- Tổng cộng 28 bài, đều qua, cả trên máy của bạn.
- Khởi động server thật; bundle client; dựng thử trang Người dùng cuối, menu đại lý / người dùng cuối / Tổng.

**Chưa kiểm tra:** chưa chạy với Cloud Sun Wise thật (môi trường làm việc bị chặn mạng), chưa build APK.

## Còn tồn

- Nhiều instance Cloud Run cùng ghi `device_ownership.json` lên GCS thì bản ghi sau đè bản ghi trước. Nên đặt Cloud Run `max-instances=1` hoặc chuyển kho người dùng sang PostgreSQL.
- Cảnh báo (`/api/alarms`) chưa lọc theo trạm, nên người dùng cuối tạm nhận danh sách rỗng.
