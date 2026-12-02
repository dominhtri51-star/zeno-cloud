/**
 * Bộ cài đặt biến tần — bố cục theo đúng màn hình cài đặt trên máy (LCD, firmware B02 FW6003E_6010_6008_2006),
 * mỗi ô gắn với khóa (thanh ghi) mà Cloud Sun Wise dùng để đọc/ghi.
 *
 * Quy ước:
 *   key        khóa ghi trên Cloud (/remote/device/config/write)
 *   readback   khóa viễn trắc máy báo lại (để đối chiếu)
 *   options    lựa chọn mặc định khi Cloud không gửi danh sách; verified=true là mã đã xác minh trên máy thật
 *   key: null  ô có trên màn hình máy nhưng Cloud chưa có thanh ghi => chỉ chỉnh được trên máy
 * Lựa chọn / khoảng giá trị do Cloud gửi về (GET /config/schema) luôn được ưu tiên hơn giá trị mặc định ở đây.
 */

const onOff = [{ value: '0', label: 'Tắt', verified: true }, { value: '1', label: 'Bật', verified: true }];

/**
 * Cấu hình chuẩn khuyên dùng: pin Lithium giao tiếp BMS qua cổng CAN, giao thức Pylon (Pylontech CAN).
 * - batteryTypeSettings = 3 ("Lithium" trên màn hình máy; PACE_485 / PYLON_485 là các kiểu đi qua RS485)
 * - LiProtocol = 01 là Pylon CAN — đã xác nhận trên màn hình máy thật (30/10/2026).
 */
export const LITHIUM_CAN_PYLON = {
  typeKey: 'batteryTypeSettings', typeValue: '3',
  protocolKey: 'LiProtocol', protocolValue: '1', protocolLabel: '01',
  verified: true
};

export const SCREENS = [
  {
    id: 'battery', title: 'Kiểu lưu trữ', sections: [
      { type: 'lithiumCan', title: 'Pin Lithium · CAN · chuẩn Pylon' },
      {
        title: 'Kiểu lưu trữ', type: 'radio', key: 'batteryTypeSettings', readback: 'batteryType', cols: 2,
        options: [
          { value: '0', label: 'AGM' },
          { value: '1', label: 'FLOOD' },
          { value: '2', label: 'User', verified: true },
          { value: '3', label: 'Lithium', badge: 'CAN · Pylon', featured: true },
          { value: '4', label: 'PACE_485' },
          { value: '5', label: 'PYLON_485' }
        ],
        warn: 'Đổi loại pin làm thay đổi cách sạc. Chỉ đổi khi chắc chắn loại pin đang lắp.'
      },
      {
        title: 'Điều khiển sạc', type: 'toggles', items: [
          { key: 'batteryEqualizationSetting', label: 'Sạc CB', readback: 'batteryEqualizationSwitch' },
          { key: 'BMSError', label: 'Lỗi BMS' },
          { key: 'LiActive', label: 'Kích hoạt pin' },
          { key: 'DualOutputSwitch', label: 'Mở EPS', readback: 'dualOutputVoltageSwitch' }
        ],
        fields: [
          { key: 'LiProtocol', label: 'Giao thức pin', kind: 'int', min: 0, max: 99, codeLabels: { '1': 'Pylon CAN' } },
          { key: 'BMSAddress', label: 'Địa chỉ BMS', kind: 'int', min: 0, max: 255 }
        ]
      }
    ]
  },
  {
    id: 'charge', title: 'Sạc pin', sections: [
      {
        type: 'fields', cols: 2, fields: [
          { key: 'bulkChargingVoltageSetting', label: 'Điện áp sạc', unit: 'V', step: 0.1, min: 40, max: 62, readback: 'bulkChargingVoltage' },
          { key: 'batteryEqualizationVoltageSetting', label: 'Áp sạc CB', unit: 'V', step: 0.1, min: 40, max: 62, readback: 'batteryEqualizationVoltage' },
          { key: 'flotingChargingVoltageSetting', label: 'Điện áp thả nổi', unit: 'V', step: 0.1, min: 40, max: 62, readback: 'floatChargingVoltage' },
          { key: 'batteryEqualizationTimeSetting', label: 'T.gian CB', unit: 'min', step: 1, min: 5, max: 900, readback: 'batteryEqualizationTime' },
          { key: 'maxTotalChargeCurrentSetting', label: 'Dòng sạc t.đa', unit: 'A', step: 1, min: 0, max: 200, readback: 'maxTotalChargeCurrent' },
          { key: 'batteryEqualizationIntervalSetting', label: 'Chu kỳ sạc CB', unit: 'day', step: 1, min: 0, max: 90, readback: 'batteryEqualizationInterval' },
          { key: 'maxUtilityChargeCurrentSetting', label: 'Sạc lưới t.đa', unit: 'A', step: 1, min: 0, max: 200, readback: 'maxUtilityChargeCurrent1' },
          { key: 'MaxChargeSOC', label: 'Sạc % SOC t.đa', unit: '%', step: 1, min: 0, max: 100, readback: 'MaxChargeSOCr' },
          { key: null, label: 'Bật EPS', unit: 'V' },
          { key: null, label: 'SOC Bật EPS', unit: '%' }
        ]
      }
    ]
  },
  {
    id: 'discharge', title: 'Xả pin', sections: [
      {
        type: 'fields', cols: 2, fields: [
          { key: 'LowBatteryCutOffVoltageSetting', label: 'Điện áp thấp', unit: 'V', step: 0.1, min: 48, max: 51, readback: 'lowBatteryCutOffVoltage' },
          { key: 'UnderSOC', label: 'SoC % thấp', unit: '%', step: 1, min: 10, max: 30, readback: 'UnderSOCr' },
          { key: 'comebackUtilityModeVolSBUPriority', label: 'Ngưng xả', unit: 'V', step: 0.1, min: 46, max: 51, readback: 'comebackUtilityModeVolSBUPriorityStatus' },
          { key: 'StopDischargeSOC', label: 'SoC% ngưng xả', unit: '%', step: 1, min: 10, max: 30, readback: 'StopDischargeSOCr' },
          { key: 'comebackBatteryModeVolSBUPriority', label: 'Xả trở lại', unit: 'V', step: 0.1, min: 48, max: 55, readback: 'comebackBatteryModeVolSBUPriorityStatus' },
          { key: 'RedischargeSOC', label: 'SoC% xả lại', unit: '%', step: 1, min: 10, max: 95, readback: 'RedischargeSOCr' },
          { key: 'EnterDualOutputFunctionalVoltage', label: 'Ngắt EPS', unit: 'V', step: 0.1, min: 46, max: 51, readback: 'dualOutputShutdownVoltage' },
          { key: 'EPSOffSOC', label: 'SoC% ngắt EPS', unit: '%', step: 1, min: 5, max: 30, readback: 'EPSOffSOCr' },
          { key: 'MaximumBatteryDischargeCurrent', label: 'Dòng xả t.đa', unit: 'A', step: 1, min: 0, max: 120 },
          { key: 'BatteryDischargeCurrentInGrid', label: 'Xả t.đa có lưới', unit: 'A', step: 1, min: 0, max: 100 }
        ]
      }
    ]
  },
  {
    id: 'mode', title: 'Chế độ H.Động', sections: [
      {
        title: 'Chế độ hoạt động', type: 'radio', key: 'outputSourcePrioritySetting', readback: 'outputSourcePriority', cols: 2,
        options: [
          { value: '1', label: 'SUB' },
          { value: '2', label: 'SBU' },
          { value: '3', label: 'MKS' },
          { value: '4', label: 'SelfUse', verified: true }
        ]
      },
      {
        title: 'Thứ tự sạc ưu tiên', type: 'radio', key: 'chargerSourcePrioritySetting', readback: 'chargerSourcePriority', cols: 2,
        options: [
          { value: '1', label: 'PV đến Lưới' },
          { value: '0', label: 'PV và Lưới' }, // máy thật chỉ có mã 0/1/2 (Cloud trả về), 2 = Chỉ sạc PV
          { value: '2', label: 'Chỉ sạc PV', verified: true }
        ]
      },
      {
        title: 'Thứ tự cấp PV', type: 'select', key: 'PVEnergyPattern',
        options: [{ value: '0', label: 'Tải trước', verified: true }, { value: '1', label: 'Sạc trước' }]
      },
      {
        title: 'Song song', type: 'select', key: 'ParallelModel', extraNote: 'Địa chỉ song song: chỉ chỉnh trên máy (Cloud chưa có thanh ghi).',
        options: [
          { value: '0', label: 'Chạy đơn', verified: true },
          { value: '1', label: 'Song song' },
          { value: '2', label: '3P-PhaA' },
          { value: '3', label: '3P-PhaB' },
          { value: '4', label: '3P-PhaC' }
        ]
      }
    ]
  },
  {
    id: 'tou', title: 'Cài theo giờ', sections: [
      { type: 'tou' },
      {
        type: 'fields', cols: 2, fields: [
          { key: 'mainOutputStartingTime', label: 'MPS bắt đầu', kind: 'time' },
          { key: 'mainOutputEndingTime', label: 'MPS kết thúc', kind: 'time' },
          { key: 'epsPower', label: 'EPS Công suất', unit: '%', step: 1, min: 0, max: 100 }
        ]
      }
    ]
  },
  {
    id: 'grid', title: 'Cài đặt lưới', sections: [
      {
        type: 'fields', cols: 2, fields: [
          { key: 'GridCode', label: 'Chuẩn lưới', kind: 'select', options: [{ value: '0', label: 'Stand', verified: true }] },
          { key: 'gridTieOperationSetting', label: 'Bán lên lưới', kind: 'toggle', readback: 'gridTieOperation' },
          { key: 'outputFrequencySetting', label: 'Tần số', kind: 'select', options: [{ value: '0', label: '50HZ', verified: true }, { value: '1', label: '60HZ' }] },
          { key: 'OnlyPVSell', label: 'Chỉ bán từ PV', kind: 'toggle' },
          { key: 'outputVoltageSettings', label: 'Điện áp', kind: 'select', readback: 'outputVoltage1',
            options: [{ value: '220', label: '220V' }, { value: '230', label: '230V', verified: true }, { value: '240', label: '240V' }] },
          { key: 'FeedPower', label: 'P. bán tối đa', unit: 'kW', step: 0.1, min: 0, max: 12 },
          { key: 'acInputRangeSetting', label: 'Dải điện vào', kind: 'select', readback: 'mainsInputRange',
            options: [{ value: '0', label: 'APL' }, { value: '1', label: 'UPS', verified: true }] },
          { key: 'CT_MeterSetting', label: 'CT ngoài', kind: 'toggle', readback: 'CT_Meter' },
          { key: 'CTRatio', label: 'Hệ số CT', unit: ':1', step: 1, min: 1, max: 10000 },
          { key: 'ZeroToGrid', label: 'Bám tải Zero', unit: 'W', step: 1, min: 0, max: 1000 }
        ]
      }
    ]
  },
  {
    id: 'basic', title: 'Cài cơ bản', sections: [
      { type: 'clock' },
      {
        title: 'Tùy chọn', type: 'toggles', items: [
          { key: 'lcdBacklightSetting', label: 'LCD ngủ', readback: 'lcdBacklightStatus' },
          { key: 'buzzerAlarmSetting', label: 'Buzz', readback: 'buzzerAlarmStatus' },
          { key: null, label: 'Xoá dữ liệu PV' },
          { key: null, label: 'Xoá dữ liệu tải' },
          { key: null, label: 'Xoá dữ liệu lưới' },
          { key: null, label: 'Khôi phục gốc' }
        ]
      }
    ]
  },
  { id: 'history', title: 'Lịch sử lỗi', sections: [{ type: 'history' }] },
  {
    id: 'more', title: 'Khác', sections: [
      {
        title: 'Bảo vệ & tự khởi động lại', type: 'toggles', items: [
          { key: 'overLoadRestartSetting', label: 'Tự chạy lại khi quá tải', readback: 'overloadAutoRestartStatus' },
          { key: 'overTemperatureAutoRestartSetting', label: 'Tự chạy lại khi quá nhiệt', readback: 'overTemperatureAutoRestartStatus' },
          { key: 'transferToBypassFromOverload', label: 'Quá tải chuyển bypass', readback: 'transferToBypassOverloadStatus' },
          { key: 'GFCICheck', label: 'Kiểm tra GFCI' },
          { key: 'machineNotAllowOutput', label: 'Cấm máy xuất điện' }
        ]
      },
      {
        title: 'Màn hình & còi', type: 'toggles', items: [
          { key: 'beepsWhilePrimarySourceInterupt', label: 'Còi khi mất nguồn chính', readback: 'beepsPrimarySourceInteruptStatus' },
          { key: 'autoReturnToDefaultDisplayScreen', label: 'Tự về màn hình chính', readback: 'returnDefaultDisplayScreenStatus' },
          { key: 'ledPatternLightSetting', label: 'Đèn LED', readback: 'ledPatternLight' },
          { key: 'recordFaultCodeSetting', label: 'Ghi mã lỗi', readback: 'recordFaultCodeStatus' }
        ]
      },
      {
        title: 'Cân bằng pin (nâng cao)', type: 'fields', cols: 2, fields: [
          { key: 'batteryEqualizationTimeoutSetting', label: 'Thời gian chờ CB', unit: 'min', step: 1, min: 5, max: 900, readback: 'batteryEqualizationTimeout' },
          { key: 'batteryEqualizationActivateImmediate', label: 'Cân bằng ngay', kind: 'toggle', readback: 'batteryEqualizeActivateImmediateStatus' }
        ]
      },
      {
        title: 'Hòa lưới & CT (nâng cao)', type: 'fields', cols: 2, fields: [
          { key: 'gridTieCurrentSetting1', label: 'Dòng hòa lưới (mã)', kind: 'int', min: 0, max: 50, readback: 'gridTieCurrent',
            note: 'Cloud ghi theo mã, không phải số ampe (mã 5 đang hiển thị 10 A).' },
          { key: 'CTRadioAdjust', label: 'Hiệu chỉnh CT', step: 1, min: 0, max: 10000 }
        ]
      }
    ]
  }
];

export const TOU_ROWS = [1, 2, 3, 4, 5, 6].map(i => ({
  i,
  begin: `TIME${i}BeginTime`,
  end: `TIME${i}EndTime`,
  grid: `GridChargingPeriod${i}Enable`,
  dis: `BatteryDischargingPeriod${i}Enable`
}));

export const ON_OFF = onOff;

/** Mọi khóa xuất hiện trong bố cục (để biết khóa Cloud nào chưa có chỗ) */
export function allSpecKeys() {
  const ks = new Set(['TOUEnable', 'timeSetting']);
  TOU_ROWS.forEach(r => [r.begin, r.end, r.grid, r.dis].forEach(k => ks.add(k)));
  for (const sc of SCREENS) for (const se of sc.sections) {
    if (se.key) ks.add(se.key);
    (se.items || []).forEach(x => x.key && ks.add(x.key));
    (se.fields || []).forEach(x => x.key && ks.add(x.key));
  }
  return ks;
}
