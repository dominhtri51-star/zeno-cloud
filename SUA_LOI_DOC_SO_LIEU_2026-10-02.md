# Zeno — Sửa lỗi đọc số liệu & ghi cấu hình inverter (02/10/2026)

Zeno không đọc Modbus trực tiếp: server gọi API cloud Sun Wise/Siseli (`/remote/device/state/latest`, `/deviceState/attribute/keys/history`, `/remote/device/config/write`…) rồi xử lý lại. Các sai lệch nằm ở lớp xử lý này.

Bản gốc của mọi file đã sửa: `zeno/_backup_truoc_khi_sua_2026-10-02/`.

## Đã sửa

| # | Lỗi | Hậu quả | File |
|---|-----|---------|------|
| 1 | Đoán đơn vị W/kW bằng ngưỡng `> 30` | 25 W thành 25 kW; hệ 35 kW thành 0.035 kW; tích phân sản lượng sai | liveCloud.js |
| 2 | Server chạy giờ UTC | "Hôm nay" sai từ 0h–7h; nhãn biểu đồ 24h lệch 7 tiếng; lệnh đồng bộ giờ ghi giờ UTC xuống inverter | server.js, liveCloud.js, Dockerfile, render.yaml |
| 3 | Tự bịa số liệu khi thiếu dữ liệu (tải/sạc/xả/mua/bán theo công thức, áp PV 365.2 V, 229 V, SOC 90%, nhiệt độ pin…) | Màn hình trông "có số" nhưng sai; thống kê NĂM gần như toàn số bịa | liveCloud.js, stations.js, Dashboard.jsx, InteractiveTopology.jsx |
| 4 | SOC lấy nhầm `MaxChargeSOC` (thanh ghi cài đặt) | Pin luôn hiện 100% | liveCloud.js |
| 5 | Công suất lưới lấy nhầm CTPower (tải) | Hiện mua lưới trong khi thực tế không mua | liveCloud.js |
| 6 | PV1/PV2 chia theo tỷ lệ cố định 48/52 % | Số từng chuỗi PV là giả | InteractiveTopology.jsx |
| 7 | Không tìm thấy trạm thì lấy trạm đầu danh sách; Cloud lỗi thì trả dữ liệu demo | Hiện số của trạm khác | liveCloud.js, stations.js |
| 8 | Polling 5 s không bỏ qua phản hồi về trễ | Đổi trạm xong vẫn hiện số trạm cũ | Dashboard.jsx |
| 9 | Lịch sử chỉ lấy 1 trang 500 bản ghi | Ngày nhiều mẫu bị cắt mất buổi chiều | liveCloud.js |
| 10 | Ghi cấu hình: lỗi vẫn báo "thành công"; quá 4.5 s báo "đã gửi"; không kiểm tra `code` của Cloud | Tưởng đã cài, thực tế inverter không nhận | liveCloud.js, stations.js, RemoteConfigModal.jsx |
| 11 | Đọc cấu hình ưu tiên cache cục bộ | Luôn hiện giá trị vừa nhập dù inverter không nhận | liveCloud.js |
| 12 | Thiếu deviceId thì ghi vào thiết bị cứng `465132145264787456` | Có thể đổi cài đặt máy của người khác | stations.js, liveCloud.js, RemoteConfigModal.jsx |
| 13 | Tab Nâng Cao khi chưa đọc được cấu hình thì ghi cả ~41 thanh ghi bằng giá trị mặc định | Có thể ghi đè điện áp sạc/xả pin | RemoteConfigModal.jsx |
| 14 | Ai cũng ghi được cấu hình (`checkConfigPermission` luôn `true`); `/auth/refresh` gửi `{account:"sungo.vn"}` là nhận được phiên Master và token Cloud | Người lạ có thể điều khiển inverter | stations.js, auth.js, public.js |
| 15 | `readDeviceConfig` không tồn tại; `mockData` chưa import | `/config/read` và `/details` (demo) bị lỗi | liveCloud.js, stations.js |

## Thay đổi hành vi cần biết

- Ô không có dữ liệu giờ hiện `--` thay vì một con số. Đây là hành vi đúng.
- Trạng thái ONLINE yêu cầu số liệu mới hơn 15 phút.
- Ghi cấu hình cần một phiên đăng nhập do server cấp. Sổ phiên nằm trong `data/sessions.json`, và Cloud Run xóa file này khi deploy lại hoặc khởi động lại. Sau những lần đó, người dùng phải đăng nhập lại trước khi ghi cấu hình.
- Chủ nhà (userType 3) chỉ ghi được cấu hình thiết bị của mình, và chỉ khi thiết bị không bị khóa.
- Thống kê NĂM chỉ có sản lượng PV (Cloud không cung cấp số liệu khác theo năm).

## Đã kiểm tra

- Chạy logic server với dữ liệu Cloud mô phỏng, đặt TZ=UTC như Cloud Run: đơn vị, ngày giờ VN, tích phân, trạm không tồn tại, chọn trạm theo deviceId, ghi lô có lệnh lỗi.
- Khởi động server trên máy: health OK; refresh giả mạo → 401; ghi cấu hình không có phiên hoặc với token giả → 401.
- Các file JSX đã sửa được parse đầy đủ và không có biến chưa khai báo.

**Chưa kiểm tra:** chưa build client thật (`npm run build`), chưa chạy với Cloud thật.

## Chưa sửa, cần làm tiếp (ưu tiên cao)

1. Token phiên `zeno_token_<account>_<type>_<time>` không có chữ ký. Ai tự tạo chuỗi này cũng **xem** được dữ liệu mọi trạm. Cần ký HMAC và kiểm tra ở mọi route.
2. Endpoint chính `https://bha-solar.pages.dev/api` là proxy bên thứ ba. Mọi mật khẩu và token đi qua đó. Nên gọi thẳng `solar.siseli.com/apis` nếu proxy không phải của mình.
3. Có tài khoản/mật khẩu viết cứng (sungo123, `sungo@100%`). Server còn thử đăng nhập tài khoản khách bằng mật khẩu đoán (`123456`…). Khi thất bại, server dùng token Master cho khách.
4. Tài khoản có chữ "master"/"distributor" trong tên được quyền Tổng phân phối. `/auth/recover-by-serial` đổi được mật khẩu chỉ bằng số serial.
5. `server/data/sessions.json` (chứa token) đang được git theo dõi.
6. Tên khóa thanh ghi khi đọc (ví dụ `StopDischargeSOCr`) khác khi ghi (`StopDischargeSOC`). Cách ghép này chưa đối chiếu với máy thật. API `/config/current` giờ trả thêm `sources` (DEVICE / LAST_WRITE / DEFAULT) để đối chiếu.
7. Trạm có nhiều inverter: màn hình live chỉ hiện máy đầu tiên.
8. Chế độ "Cụm gộp" nhân số liệu 1 máy × N.
9. `StationDetailView.jsx` và `PowerChart24h.jsx` không còn được dùng (code chết). `StationDetailView` ghi cấu hình bằng stationId thay cho deviceId.
