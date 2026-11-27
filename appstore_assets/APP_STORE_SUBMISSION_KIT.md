# Bộ Hồ Sơ Nộp Duyệt Apple App Store Connect — Zeno Solar v1.2.0 (Build 11)

Tài liệu này chuẩn bị sẵn toàn bộ nội dung chuẩn hóa để bạn **Copy – Paste** trực tiếp vào trang **App Store Connect** (https://appstoreconnect.apple.com) giúp quá trình nộp bản **Zeno Solar v1.2.0 (Build 11)** diễn ra nhanh và hạn chế tối đa việc bị Apple hỏi lại.

---

## 1. Thông Tin Cơ Bản Của Ứng Dụng (App Information)

- **Name (Tên ứng dụng — tối đa 30 ký tự):** `Zeno Solar`
- **Subtitle (Phụ đề — tối đa 30 ký tự):** `Giám sát Điện Mặt Trời & BMS`
- **Bundle ID:** `com.zenosolar.app`
- **SKU:** `zenosolar-ios-v1`
- **Primary Language:** `Vietnamese` (Tiếng Việt)
- **Category (Danh mục chính):** `Utilities` (Tiện ích)
- **Secondary Category (Danh mục phụ):** `Productivity` (Năng suất)
- **Content Rights:** `Does not contain, show, or access third-party content`
- **Age Rating:** `4+` (Chọn *None / No* cho tất cả các mục bạo lực, cờ bạc, nội dung người lớn)

---

## 2. Nội Dung Hiển Thị Trên Cửa Hàng (Version 1.2.0 Metadata)

### Promotional Text (Văn bản quảng cáo — tối đa 170 ký tự)
```text
Giám sát thời gian thực hệ thống điện năng lượng mặt trời Hybrid, theo dõi dung lượng pin lưu trữ Lithium BMS và cấu hình Wi-Fi Datalogger nhanh chóng qua Bluetooth BLE.
```

### Description (Mô tả chi tiết)
```text
Zeno Solar là ứng dụng chuyên dụng giúp chủ nhà và đội ngũ kỹ thuật giám sát, vận hành và tối ưu hóa hệ thống điện năng lượng mặt trời Hybrid & Pin lưu trữ Lithium BMS mọi lúc, mọi nơi.

TÍNH NĂNG NỔI BẬT:
• Sơ đồ dòng năng lượng trực quan thời gian thực: Theo dõi tức thì công suất tấm pin mặt trời (PV1/PV2), trạng thái sạc/xả pin lưu trữ (% SOC, điện áp, nhiệt độ BMS), tải tiêu thụ gia đình, cổng dự phòng EPS/UPS và điện lưới.
• Phân tích sản lượng & hiệu quả tiết kiệm: Hệ thống biểu đồ công suất 24 giờ và thống kê năng lượng chi tiết theo Ngày, Tháng, Năm giúp đánh giá chính xác lượng điện mặt trời tạo ra và chi phí tiết kiệm.
• Kết nối & cài đặt Wi-Fi Datalogger qua Bluetooth (BLE): Hỗ trợ quét tìm bộ thu phát dữ liệu (DTU) ở khoảng cách gần bằng Bluetooth Low Energy để cấu hình mạng Wi-Fi 2.4GHz nhanh chóng ngay tại tủ điện.
• Quản lý đa trạm & cụm biến tần: Hỗ trợ theo dõi linh hoạt từ hộ gia đình đơn lẻ đến cụm biến tần ghép song song hoặc hệ thống điện 3 pha.
• Cảnh báo sự cố kịp thời: Nhận thông báo và tra cứu nhật ký cảnh báo điện áp lưới, nhiệt độ thiết bị và trạng thái giao tiếp pin BMS.
• Cấu hình thông số kỹ thuật từ xa (dành cho kỹ thuật viên được cấp quyền): Đọc và đồng bộ thông số vận hành biến tần an toàn, chính xác.

Lưu ý: Ứng dụng được thiết kế để hoạt động kết hợp với biến tần năng lượng mặt trời Hybrid và bộ thu phát dữ liệu Datalogger (DTU) tương thích của hệ sinh thái Zeno Solar.
```

### Keywords (Từ khóa tìm kiếm — tối đa 100 ký tự, phân tách bằng dấu phẩy, không dấu cách thừa)
```text
điện mặt trời,năng lượng mặt trời,solar,inverter,biến tần,pin lưu trữ,lithium,bms,zeno,hybrid
```

### URLs Bắt Buộc
- **Privacy Policy URL (Chính sách quyền riêng tư):** `https://zeno-solar-718053420093.asia-southeast1.run.app/privacy`
- **Support URL (Trang hỗ trợ kỹ thuật):** `https://zeno-solar-718053420093.asia-southeast1.run.app/privacy`

---

## 3. Tài Nguyên Hình Ảnh Đính Kèm (Đã Xuất Sẵn Chuẩn Kích Thước Apple)

- **App Icon (`1024×1024` px, RGB, không kênh Alpha):**
  - Đã nhúng sẵn trong Xcode project: `client/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png`
  - Bản sao lưu & phương án nền tối tùy chọn nằm tại: `appstore_assets/icons/`
- **Bộ 5 ảnh chụp màn hình iPhone 6.7" / 6.9" (`1290×2796` px, RGB, không kênh Alpha):**
  - Thư mục: `appstore_assets/screenshots/iphone_6_7_inch/`
  - Tải 5 file PNG này vào mục **iPhone 6.9" hoặc 6.5" Display** trên App Store Connect (hệ thống tự động dùng chung cho mọi kích cỡ iPhone nhỏ hơn; không cần nộp ảnh iPad vì `TARGETED_DEVICE_FAMILY = 1`).

---

## 4. Khai Báo Quyền Riêng Tư (App Privacy Questionnaire)

Trong mục **App Privacy** trên App Store Connect:
1. Bấm **Get Started** → chọn **Yes, we collect data from this app**.
2. Tích chọn **2 nhóm dữ liệu** sau:
   - **Contact Info** → *Email Address*, *Phone Number*, *Name* (Mục đích: *App Functionality* — Quản lý tài khoản & khôi phục mật khẩu OTP; *Linked to the user's identity*: **Yes**; *Used for tracking*: **No**).
   - **Identifiers** → *User ID*, *Device ID* (Số Serial biến tần / mã DTU gắn với trạm) (Mục đích: *App Functionality*; *Linked to the user's identity*: **Yes**; *Used for tracking*: **No**).
3. Xác nhận ứng dụng **không theo dõi người dùng quảng cáo** (*Tracking = No*, khớp 100% với `NSPrivacyTracking = false` trong `PrivacyInfo.xcprivacy`).

---

## 5. Thông Tin Dành Cho Nhân Viên Kiểm Duyệt Apple (App Review Information)

> **RẤT QUAN TRỌNG:** Điền chính xác tài khoản kiểm định dưới đây vào mục **Sign-In Information** để nhân viên Apple tại Mỹ đăng nhập kiểm tra mọi tính năng mà không tác động tới trạm thật của khách hàng.

- **Sign-in required:** ✅ Bật tích chọn
- **User Name:** `apple.review@zenosolar.vn`
- **Password:** `ZenoReview@2026`

### Nội dung dán vào ô "Notes" (Ghi chú cho Apple Reviewer — Song ngữ Anh/Việt)
```text
Dear App Review Team,

Thank you for reviewing Zeno Solar!

1. DEMO ACCOUNT & SOLAR TELEMETRY:
Please sign in using the provided review credentials (apple.review@zenosolar.vn / ZenoReview@2026). This review account is pre-linked to active solar hybrid inverter stations so you can immediately inspect:
- Live Energy Flow Topology (Solar PV, Lithium Battery BMS SOC, Home Load, EPS Backup, Grid) and interactive component popups.
- 24-Hour Power Charts and Day / Month / Year energy yield statistics.
- Station & Multi-Inverter management, Remote LCD Inverter Register Settings, and System Alarms.

2. HARDWARE & BLUETOOTH BLE FEATURE (DTU WI-FI PROVISIONING):
Zeno Solar works with physical Hybrid Solar Inverters and Datalogger (DTU) hardware modules ("SSL_*" BLE peripherals).
- Bluetooth Low Energy (BLE) is used solely to discover nearby solar Datalogger hardware and provision 2.4GHz Wi-Fi credentials onsite.
- Since physical solar inverter hardware is not present during review: when you open "Trạm" (Stations) -> "Kết nối Wi-Fi datalogger" (Connect Datalogger Wi-Fi), after iOS Bluetooth permission check, we have provided a built-in protocol-accurate sample hardware responder button ("Kết nối Datalogger mẫu SSL_DEMO_8801") for this review account so you can verify the complete 3-step BLE Wi-Fi provisioning workflow end-to-end.

3. ACCOUNT DELETION (Guideline 5.1.1(v)):
Users can permanently delete their account directly inside the app via:
Bottom Tab "Cài Đặt" (Settings) -> Tab "Hồ Sơ Tài Khoản" (Account Profile) -> "Xóa Tài Khoản..." (Delete Account).
```

---

## 6. Checklist Kiểm Thử Thực Địa Bluetooth DTU Trên iPhone (Qua TestFlight)

Trước khi bấm *Submit for Review*, mở bản TestFlight trên iPhone thật đứng cạnh cục Datalogger Wi-Fi `SSL_*` và kiểm tra nhanh 5 bước:
1. Mở **Trạm → Kết nối Wi-Fi datalogger** → iOS hiển thị hộp thoại xin quyền Bluetooth tiếng Việt rõ ràng → bấm **Cho phép (Allow)**.
2. Danh sách quét hiện đúng thiết bị `SSL_...` kèm mã DTU 20 chữ số.
3. Chọn thiết bị → danh sách mạng Wi-Fi 2.4GHz quanh nhà hiển thị trong vòng ≤ 8 giây.
4. Nhập mật khẩu Wi-Fi → thanh tiến trình chạy lần lượt qua 3 mốc: *Đã nhận cấu hình → Đã vào router (hiện RSSI dBm) → Đã kết nối máy chủ thành công*.
5. Nhấn nút **Liên kết datalogger vào tài khoản** → chuyển sang Tab 2 điền sẵn mã DTU.
