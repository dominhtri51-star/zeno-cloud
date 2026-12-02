# Bộ Hồ Sơ Nộp Duyệt Google Play Console (CH Play) — Zeno Solar v1.3.0 (versionCode 13)

Tài liệu này chuẩn bị sẵn toàn bộ nội dung chuẩn hóa để bạn **Copy – Paste** trực tiếp vào **Google Play Console** (https://play.google.com/console) khi tải lên file **`Zeno-Solar-v1.3.0-playstore.aab`**.

---

## 1. Thông Tin Tạo Ứng Dụng (Create App & Main Store Listing)

- **App name (Tên ứng dụng — tối đa 30 ký tự):** `Zeno Solar`
- **Default language (Ngôn ngữ mặc định):** `Vietnamese – vi-VN` (Tiếng Việt)
- **App or game:** `App` (Ứng dụng)
- **Free or paid:** `Free` (Miễn phí)
- **Category (Danh mục):** `Tools` (Công cụ) hoặc `House & Home` (Nhà cửa)
- **Contact details (Thông tin liên hệ cửa hàng):**
  - **Email:** `support@sungo.vn`
  - **Website:** `https://zeno-solar-718053420093.asia-southeast1.run.app`

### Short Description (Mô tả ngắn — tối đa 80 ký tự, hiện ở đầu trang CH Play)
```text
Giám sát điện mặt trời Hybrid, pin Lithium BMS, tính giá EVN & cài Wi-Fi DTU BLE
```
*(Độ dài chuẩn: 80/80 ký tự)*

### Full Description (Mô tả đầy đủ — tối đa 4.000 ký tự)
```text
Zeno Solar là ứng dụng chuyên dụng giúp chủ nhà và đội ngũ kỹ thuật giám sát, vận hành và tối ưu hóa hiệu quả kinh tế cho hệ thống điện năng lượng mặt trời Hybrid & Pin lưu trữ Lithium BMS mọi lúc, mọi nơi.

TÍNH NĂNG NỔI BẬT TRÊN BẢN v1.3.0:
• Sơ đồ dòng năng lượng trực quan thời gian thực: Theo dõi tức thì công suất tấm pin mặt trời (PV1/PV2), trạng thái sạc/xả pin lưu trữ (% SOC, điện áp, nhiệt độ BMS), tải tiêu thụ gia đình, ngõ ra dự phòng EPS/UPS và điện lưới EVN.
• Bảng tính tiền điện bậc thang EVN & Hoàn vốn (ROI): Tích hợp biểu giá điện sinh hoạt 6 bậc và giá kinh doanh 3 khung giờ (kèm thuế GTGT) tại Việt Nam, giúp tính chính xác số tiền điện cắt giảm thực tế và xuất phiếu báo cáo hiệu quả chia sẻ nhanh qua Zalo.
• Cài đặt Wi-Fi Datalogger linh hoạt (Bluetooth BLE & SoftAP): Hỗ trợ quét tìm bộ thu phát dữ liệu (DTU) ở khoảng cách gần bằng Bluetooth Low Energy hoặc mạng Wi-Fi nội bộ SoftAP để cấu hình mạng 2.4GHz nhanh chóng ngay tại tủ điện.
• Quét tem QR / Mã vạch thiết bị bằng Camera: Tự động nhận diện mã DTU 20 chữ số và Serial biến tần (SN) kèm chế độ bật đèn soi tủ điện tiện lợi cho kỹ thuật viên lắp đặt.
• Cảnh báo sự cố & Cẩm nang chẩn đoán tiếng Việt: Tra cứu nhật ký cảnh báo điện áp lưới, nhiệt độ thiết bị, giao tiếp BMS kèm gợi ý nguyên nhân và các bước kiểm tra an toàn thực địa.
• Quản lý đa trạm & Cấu hình từ xa (dành cho đại lý/kỹ thuật viên được phân quyền): Hỗ trợ theo dõi cụm biến tần ghép song song, hệ thống 3 pha và đọc/ghi thông số vận hành an toàn.

Lưu ý: Ứng dụng hoạt động kết hợp với biến tần năng lượng mặt trời Hybrid và bộ thu phát dữ liệu Datalogger (DTU) tương thích thuộc hệ sinh thái Zeno Solar.
```

---

## 2. Tài Nguyên Đồ Họa Đính Kèm (Đã Xuất Chuẩn Thông Số Google Play)

Toàn bộ file ảnh 24-bit PNG (không kênh Alpha) đã được xuất sẵn trong thư mục `zeno/playstore_assets/`:

1. **App Icon (`512 × 512 px`):** `playstore_assets/icon_512x512.png`
2. **Feature Graphic / Ảnh bìa ngang bắt buộc (`1024 × 500 px`):** `playstore_assets/feature_graphic_1024x500.png`
3. **Phone Screenshots (`1080 × 1920 px`, chuẩn tỷ lệ `9:16`):** Tải trọn bộ 5 file trong `playstore_assets/screenshots/phone_9_16/`:
   - `01_tong_quan_nang_luong.png`
   - `02_bieu_do_cong_suat_24h.png`
   - `03_quan_ly_tram_thiet_bi.png`
   - `04_cai_dat_bien_tan_tu_xa.png`
   - `05_ket_noi_bluetooth_dtu.png`

---

## 3. Mục App Content (Nội Dung Ứng Dụng — Rất Quan Trọng Để Qua Duyệt Nhanh)

### 3.1. Privacy Policy (Chính sách quyền riêng tư)
- **URL:** `https://zeno-solar-718053420093.asia-southeast1.run.app/privacy`

### 3.2. App Access (Quyền truy cập cho nhân viên kiểm duyệt Google)
Chọn **"All or some functionality in my app is restricted"** → Bấm **Add instructions**:
- **Instruction name:** `Tài khoản kiểm định trạm điện mặt trời & Datalogger mẫu`
- **Username / Email:** `apple.review@zenosolar.vn`
- **Password:** `ZenoReview@2026`
- **Any other information required to access your app (Dán đoạn sau):**
```text
Dear Google Play Review Team,

1. Please sign in with the provided demo credentials (apple.review@zenosolar.vn / ZenoReview@2026) to inspect live solar hybrid telemetry, EVN electricity tariff & ROI calculator, 24h power charts, Vietnamese alarm diagnostics, and inverter configuration screens.
2. Hardware Bluetooth BLE & Camera QR Features:
- Zeno Solar connects to physical Hybrid Solar Datalogger ("SSL_*") hardware onsite via Bluetooth Low Energy (neverForLocation) and scans 20-digit serial stickers via Camera.
- Since physical solar hardware is not present during review, go to Bottom Tab "Trạm" -> "+" (Cài Đặt Wi-Fi & Liên Kết Thiết Bị):
  a) Tab 1 has a built-in virtual hardware responder button ("Kết nối Datalogger mẫu SSL_DEMO_8801") to test the full 3-step BLE Wi-Fi provisioning flow.
  b) Tab 2 -> "Quét tem QR / Mã vạch" opens the live Camera QR scanner and includes a "Dùng mã tem mẫu" button for instant verification.
3. In-app Account Deletion: Bottom Tab "Cài Đặt" -> "Hồ Sơ Tài Khoản" -> "Xóa Tài Khoản Vĩnh Viễn".
```

### 3.3. Data Safety (An toàn dữ liệu & Link xóa tài khoản Web)
1. **Does your app collect or share any of the required user data types?** → **Yes**
2. **Is all of the user data collected by your app encrypted in transit?** → **Yes** (HTTPS TLS)
3. **Account creation & Account deletion (Bắt buộc):**
   - Tích chọn phương thức tạo tài khoản bằng Username/Email & mật khẩu.
   - **Delete account URL (Link xóa tài khoản trên Web không cần mở app):**
     `https://zeno-solar-718053420093.asia-southeast1.run.app/privacy#delete-account`
4. **Các loại dữ liệu tích chọn (Collected = Yes, Shared = No, Ephemeral = No, Required for App Functionality):**
   - **Personal info:** `Name`, `Email address`, `User IDs`, `Phone number` (Mục đích: *App functionality*, *Account management*).
   - **Device or other IDs:** `Device or other IDs` (Mã Serial biến tần / DTU gắn với trạm — Mục đích: *App functionality*).

### 3.4. Ads, Content Rating, Target Audience & Government Apps
- **Ads:** `No, my app does not contain ads`
- **Content Rating (IARC):** Chọn danh mục *Utility / Productivity / Communication or Other* → Chọn **No** cho toàn bộ câu hỏi bạo lực, chất kích thích, cờ bạc, chia sẻ vị trí người dùng → Nhãn **3+ / Everyone**.
- **Target Audience:** Chọn nhóm tuổi từ **18 and over** *(tuyệt đối không tích dưới 13 tuổi để tránh bị áp chính sách Families Policy khắt khe của Google)*.
- **News app / COVID-19 / Financial features / Health:** Chọn **No / None** cho tất cả.

---

## 4. Chứng Chỉ Ký Số (Play App Signing) & Phát Hành

- File `.aab` được ký bằng khóa [zeno-release-key.jks](file:///Users/5sensesimac/Downloads/SUNzeno/zeno/zeno-release-key.jks) (`keyAlias: zeno`), có vân tay khớp 100% với `upload_certificate.pem`:
  - **SHA-1:** `3B:66:1B:74:A0:35:9B:F3:E0:47:A7:C3:80:4D:60:ED:A1:62:FF:8E`
  - **SHA-256:** `93:B0:F7:A1:B3:BB:65:69:E6:90:0C:F1:66:40:12:06:28:D0:DC:9D:B3:4C:B1:94:10:01:C4:0D:D6:61:52:8D`
- **Lưu ý chọn Track phát hành:**
  - Nếu tài khoản Play Console là **Doanh nghiệp (Organization):** Vào thẳng **Production → Create new release** → Tải file `Zeno-Solar-v1.3.0-playstore.aab` lên và bấm **Start rollout to Production** (duyệt trong 2–5 ngày).
  - Nếu tài khoản Play Console là **Cá nhân (Personal mới):** Tải file `.aab` vào **Testing → Closed testing**, thêm danh sách tối thiểu **12 email Gmail** bấm link opt-in và giữ cài đặt đủ **14 ngày liên tục** để mở khóa nút **Apply for production**.
