# Zeno — Cấu hình Wi-Fi datalogger giống app Sun Wise (23/10/2026)

Bản gốc các file đã sửa: `zeno/_backup_truoc_khi_sua_2026-10-23_wifi/`.

## Lấy giao thức từ đâu

Dịch ngược mã Dart của app Sun Wise bản iOS (`App.framework`, Dart 3.6.2) bằng công cụ blutter. Các file gốc đã đọc:

- `sise_solar/ssli/wifi_config.dart`
- `ble_helper.dart`
- `udp_helper.dart`
- `aes_helper.dart`

Mọi thông số dưới đây lấy thẳng từ mã máy của app Sun Wise, không đoán.

## Giao thức

| Thành phần | Giá trị trong app Sun Wise |
|---|---|
| Tên Bluetooth datalogger | `SSL_` + base64(DTUID dạng BCD) → app tự đọc ra mã DTU 20 số |
| Bluetooth | service `FEE7`, ghi vào `FED5` (có phản hồi), nhận notify từ `FED6` |
| Khung Bluetooth | `[thứ tự từ 1, tổng số gói, độ dài]` + tối đa 18 byte dữ liệu |
| SoftAP | điện thoại nghe UDP cổng 58898, gửi tới `10.10.100.254:58899` |
| Gói chào SoftAP | `{"CID":30030,"DTUID":"…"}` (không mã hóa) |
| Khóa mã hóa | `MD5("SEC_" + DTUID)`, dùng làm cả key lẫn IV |
| Mã hóa | AES-128-CBC, đệm bằng byte 0 (không dùng PKCS7), sau đó base64 |
| Lệnh | JSON `{"CID":…, "PL":{…}}`. Máy trả lời bằng CID+1, `RC = 0` là thành công |

### Các lệnh dùng cho Wi-Fi

| Lệnh | CID gửi → trả | Nội dung |
|---|---|---|
| Hỏi có mật khẩu Bluetooth không | 30017 → 30018 | `PL.BleKeyEn = 1` nghĩa là có |
| Xác thực mật khẩu Bluetooth | 30050 → 30051 | `{"BleKey": "…"}` |
| Danh sách Wi-Fi datalogger quét được | 30003 → 30004 | trả `[{SSID, Secu}]`, chờ tối đa 8 giây |
| Gửi Wi-Fi | 30005 → 30006 | `{"SSID": "…", "Key": "…"}` |
| Chẩn đoán Wi-Fi | 30020 → 30021 | `SSID, WConn, RSSI, R, HSConn, SConn` |

### Luồng cấu hình (giống `streamWiFiConfig`)

1. Gửi SSID và mật khẩu. Lỗi thì 5 giây sau gửi lại, tối đa trong 18 giây.
2. Chờ 5 giây.
3. Cứ 2 giây hỏi chẩn đoán một lần, tối đa 90 giây:
   - SSID trên máy khác SSID vừa gửi: gửi lại cấu hình.
   - `WConn = 1`: datalogger đã vào router (kèm RSSI).
   - Có mã `R`: báo lý do (1 = đang kết nối, 2 = không thấy SSID, 3 = sai mật khẩu, 4 = lỗi router). Với R = 2 hoặc 4 thì dừng.
   - `SConn = 1`: đã lên máy chủ, cấu hình **thành công**.
   - `HSConn = 1` kéo dài quá 5 giây mà chưa có `SConn`: datalogger vào được mạng nhưng chưa lên máy chủ.

## Đã làm trong Zeno

- `client/src/services/dtu/`:
  - `dtuCrypto.js`: MD5 và AES viết thuần JS, cho kết quả giống hệt OpenSSL.
  - `dtuProtocol.js`: lệnh, khung Bluetooth, giải mã tên `SSL_`.
  - `dtuBle.js`: kênh Bluetooth.
  - `dtuUdp.js`: kênh SoftAP.
  - `wifiProvision.js`: luồng cấu hình.
- `client/src/components/DtuWifiSetup.jsx`: tab "1. Cài Đặt Wi-Fi Datalogger" mới.
  - **Cách 1 – Bluetooth:** quét máy `SSL_…`, bấm chọn, nhập mật khẩu Bluetooth nếu máy có đặt. Datalogger tự quét và trả danh sách Wi-Fi để chọn, rồi nhập mật khẩu và theo dõi tiến trình. Xong thì bấm **Liên kết datalogger vào tài khoản**, mã DTU được điền sẵn sang tab 2.
  - **Cách 2 – SoftAP:** điện thoại vào Wi-Fi do datalogger phát rồi bấm. App tự nhận mã DTU từ gói chào, các bước sau giống Cách 1.
  - Phần cũ bị bỏ: quét Wi-Fi giả ở server, hướng dẫn trang web 10.10.100.254 admin/admin (app Sun Wise không dùng cách này), dòng báo "chưa hỗ trợ".
- Android:
  - Plugin mới `ZenoUdpPlugin.java`, đăng ký trong `MainActivity`. Socket gắn vào mạng Wi-Fi, nên Android không đẩy gói sang 4G khi Wi-Fi của datalogger không có Internet.
  - Nâng `versionCode 10`, `versionName 1.2.0` để cài đè được.

## Cần làm trên máy Mac

```bash
cd ~/Downloads/SUNzeno/zeno/client
npm run build && npx cap sync android
cd android && ./gradlew assembleRelease
```

Phần này nằm trong app điện thoại, nên **phải cài APK mới** mới thấy thay đổi. Deploy Cloud Run không làm thay đổi gì. Trên trình duyệt, hai nút cấu hình bị khóa vì trình duyệt không có Bluetooth/UDP gốc.

## Đã kiểm tra

- 8 bài test mới (`server/test/dtu.protocol.test.mjs`):
  - mã hóa khớp OpenSSL;
  - đọc tên `SSL_`;
  - chia và ghép gói;
  - định dạng lệnh;
  - thử lại khi không có trả lời;
  - luồng thành công;
  - dừng khi R = 2;
  - sai mã DTU.
- Tổng 36 bài, đều qua, cả trên máy Mac.
- Chạy giao diện thật trong trình duyệt headless với datalogger Bluetooth giả lập. Đi trọn luồng: quét → chọn → sai/đúng mật khẩu Bluetooth → chọn SSID → gửi → "Cấu hình thành công". Gói Bluetooth dài nhất 21 byte, không có lỗi JavaScript.

**Chưa kiểm tra với datalogger thật.** Môi trường làm việc không có Bluetooth/Wi-Fi.

## Còn tồn

- Cách 2 (SoftAP) mới có plugin cho Android. Trên iOS hiện chỉ dùng Cách 1 (Bluetooth).
- Mã DTU nếu không đọc được từ tên Bluetooth thì phải nhập tay. Khóa mã hóa tính từ mã DTU, nên sai mã thì datalogger sẽ không trả lời.
