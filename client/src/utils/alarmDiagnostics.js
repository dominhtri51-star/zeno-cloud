/**
 * Cẩm nang Chẩn đoán Kỹ thuật Điện Mặt Trời & Pin Lưu Trữ BMS chuẩn thực địa Việt Nam
 * Tự động nhận diện từ tiêu đề / nội dung cảnh báo để gợi ý nguyên nhân & các bước xử lý an toàn.
 */
export function diagnoseSolarAlarm(alarm = {}) {
  const haystack = `${alarm.title || ''} ${alarm.message || ''} ${alarm.code || ''}`.toLowerCase();

  // 1. Quá áp / Thấp áp / Mất lưới EVN
  if (
    haystack.includes('grid') ||
    haystack.includes('lưới') ||
    haystack.includes('vac') ||
    haystack.includes('tần số') ||
    haystack.includes('freq') ||
    haystack.includes('quá áp') ||
    haystack.includes('thấp áp')
  ) {
    return {
      category: 'Lưới Điện AC (EVN)',
      cause:
        'Điện áp lưới khu vực dao động ngoài ngưỡng chuẩn (thường vọt > 253V vào buổi trưa nắng gắt hoặc sụt < 185V giờ cao điểm chiều tối, hoặc mất lưới EVN tạm thời).',
      steps: [
        'Đo kiểm tra áp AC thực tế tại CB lưới đầu vào biến tần (chuẩn ổn định 200V – 245V, 49.5 – 50.5Hz).',
        'Nếu mất điện lưới EVN: Biến tần đang tự động chuyển sang cấp nguồn dự phòng cổng Backup/EPS — không cần thao tác.',
        'Nếu khu vực cuối nguồn thường xuyên dâng áp buổi trưa: Kỹ thuật viên kiểm tra tiết diện dây dẫn AC và giới hạn công suất phát ngược (Zero-Export CT).'
      ]
    };
  }

  // 2. Pin Lithium BMS / Lệch áp Cell / Giao tiếp CAN-RS485
  if (
    haystack.includes('bms') ||
    haystack.includes('cell') ||
    haystack.includes('battery') ||
    haystack.includes('pin') ||
    haystack.includes('soc') ||
    haystack.includes('lithium')
  ) {
    return {
      category: 'Pin Lưu Trữ Lithium & BMS',
      cause:
        'Mất tín hiệu cáp giao tiếp CAN/RS485 giữa Pack pin với Inverter, dung lượng SOC chạm ngưỡng cắt bảo vệ, hoặc độ lệch áp các cell pin cao sau thời gian dài chưa sạc đầy 100%.',
      steps: [
        'Kiểm tra đầu bấm cáp mạng RJ45 cổng BMS/CAN trên biến tần và công tắc DIP địa chỉ trên Pack pin.',
        'Nếu báo lệch áp cell hoặc SOC nhảy sai: Cho phép sạc đầy 100% duy trì điện áp cân bằng (Float/Balance) trong 2–3 giờ để mạch BMS cân bằng lại các cell.',
        'Đảm bảo phòng máy/vị trí lắp pin thông thoáng, nhiệt độ môi trường dưới 40°C.'
      ]
    };
  }

  // 3. Nhiệt độ cao / Quạt tản nhiệt
  if (haystack.includes('temp') || haystack.includes('nhiệt') || haystack.includes('overheat') || haystack.includes('fan')) {
    return {
      category: 'Tản Nhiệt Biến Tần',
      cause:
        'Biến tần vận hành tải cao liên tục giữa trưa trong không gian kín, bụi bẩn bám dày cánh tản nhiệt nhôm hoặc quạt làm mát bị kẹt.',
      steps: [
        'Kiểm tra quạt tản nhiệt dưới đáy/hông biến tần có quay đều không và vệ sinh lưới lọc bụi.',
        'Đảm bảo khoảng hở thông gió tối thiểu 30 cm xung quanh vỏ máy, tránh nắng chiếu trực tiếp vào thân Inverter.',
        'Máy sẽ tự giảm công suất bảo vệ (derating) và tự phục hồi khi nhiệt độ hạ xuống mức an toàn.'
      ]
    };
  }

  // 4. Dàn tấm pin PV / Cách điện DC (PV Isolation / PV Overvoltage)
  if (haystack.includes('pv') || haystack.includes('iso') || haystack.includes('cách điện') || haystack.includes('dc') || haystack.includes('mppt')) {
    return {
      category: 'Chuỗi Tấm Pin Mặt Trời (DC PV)',
      cause:
        'Độ ẩm cao buổi sáng sớm/sau mưa làm giảm điện trở cách điện giắc MC4, chạm rò dây DC vào khung giàn mái tôn, hoặc điện áp hở mạch chuỗi PV vượt ngưỡng MPPT.',
      steps: [
        'Ngắt CB DC trước khi kiểm tra các đầu giắc MC4 trên mái xem có bị vào nước, lỏng hoặc phóng hồ quang không.',
        'Đo điện trở cách điện từng chuỗi String PV xuống tiếp địa (PE) và kiểm tra chống sét lan truyền DC (SPD).',
        'Kiểm tra điện áp Voc từng MPPT không vượt trần cho phép của biến tần.'
      ]
    };
  }

  // 5. Quá tải cổng Backup / EPS
  if (haystack.includes('overload') || haystack.includes('quá tải') || haystack.includes('eps') || haystack.includes('backup')) {
    return {
      category: 'Quá Tải Ngõ Ra Dự Phòng (EPS)',
      cause:
        'Tổng công suất các thiết bị điện gia đình đang bật trên nhánh dự phòng vượt quá công suất định mức của biến tần khi mất lưới.',
      steps: [
        'Tắt bớt các thiết bị công suất khởi động lớn trên nhánh Backup (bình nóng lạnh, bếp từ, máy bơm lớn, điều hòa công suất cao).',
        'Chờ 1–2 phút để biến tần tự khởi động lại ngõ ra EPS hoặc nhấn khởi động lại mềm nếu máy khóa bảo vệ.',
        'Khuyến nghị tách riêng nhánh tải ưu tiên (đèn, Wi-Fi, tủ lạnh, quạt, cửa cuốn) khỏi nhánh tải nặng.'
      ]
    };
  }

  // 6. Mặc định (Mất kết nối DTU / Cảnh báo chung)
  return {
    category: 'Kết Nối Truyền Thông & Vận Hành',
    cause:
      'Bộ thu Wi-Fi Datalogger (DTU) mất tín hiệu mạng 2.4GHz tạm thời hoặc biến tần ghi nhận trạng thái bảo vệ thoáng qua.',
    steps: [
      'Kiểm tra đèn LED trạng thái trên cục Datalogger cắm dưới đáy biến tần và sóng bộ phát Wi-Fi gia đình.',
      'Nếu vừa đổi mật khẩu Wi-Fi nhà: Vào mục Trạm → Cài Đặt Wi-Fi Datalogger để cấu hình lại qua Bluetooth BLE.',
      'Theo dõi thêm 10–15 phút; nếu cảnh báo lặp lại liên tục, chụp màn hình gửi Đại lý kỹ thuật phụ trách.'
    ]
  };
}
