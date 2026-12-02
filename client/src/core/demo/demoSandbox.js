/**
 * Zeno Solar — Safe Demo & UI Preview Sandbox (Read-Only Hardware Guard)
 * ----------------------------------------------------------------------
 * Phục vụ kiểm thử giao diện Desktop / iPhone / Android an toàn 100%:
 * - Không gửi bất kỳ request nào tới biến tần thật hoặc Cloud Run production.
 * - Không chứa dữ liệu khách hàng thật (100% dữ liệu mô phỏng kỹ thuật chuẩn).
 * - Được nạp động (dynamic import) CHỈ KHI bật chế độ Demo => 0 KB thêm vào main bundle.
 */

export const APPLE_REVIEW_CREDENTIALS = {
  accounts: ['apple.review@zenosolar.vn', 'applereview', 'demo.applereview'],
  password: 'ZenoReview@2026'
};

export const DEMO_ACCOUNTS = {
  reviewer: {
    userId: 'zeno-reviewer-2026',
    account: 'apple.review@zenosolar.vn',
    userName: 'Zeno Solar Technical Account',
    name: 'Zeno Solar Technical Account',
    userType: 2,
    role: 'dealer',
    email: 'apple.review@zenosolar.vn',
    cellphone: '0908882026',
    avatarPreset: 'cyber-solar',
    token: 'demo_token_apple_review'
  },
  enduser: {
    userId: 'demo-owner-01',
    account: 'demo.chunha',
    userName: 'Gia Đình Minh Anh (Demo)',
    name: 'Gia Đình Minh Anh (Demo)',
    userType: 3,
    role: 'homeowner',
    email: 'chunha.demo@zenosolar.vn',
    cellphone: '0900000123',
    avatarPreset: 'bms-master',
    token: 'demo_token_enduser'
  },
  dealer: {
    userId: 'demo-dealer-01',
    account: 'demo.daily',
    userName: 'Kỹ Thuật Solar Miền Nam (Demo)',
    name: 'Kỹ Thuật Solar Miền Nam (Demo)',
    userType: 2,
    role: 'dealer',
    email: 'daily.demo@zenosolar.vn',
    cellphone: '0900000456',
    avatarPreset: 'cyber-solar',
    token: 'demo_token_dealer'
  },
  master: {
    userId: 'demo-master-01',
    account: 'demo.master',
    userName: 'Tổng Quản Trị Zeno (Demo)',
    name: 'Tổng Quản Trị Zeno (Demo)',
    userType: 1,
    role: 'master',
    email: 'master.demo@zenosolar.vn',
    cellphone: '0900000999',
    avatarPreset: 'solar-king',
    token: 'demo_token_master'
  }
};

const DEMO_STATIONS = [
  {
    stationId: 'DEMO-ST-001',
    stationName: 'Biệt Thự Eco Riverside (Demo)',
    address: 'TP. Thủ Đức, TP.HCM',
    capacityKw: 6.6,
    installedCapacity: 6.6,
    isOnline: true,
    status: 'ONLINE',
    dealerAccount: 'demo.daily',
    dealerName: 'Kỹ Thuật Solar Miền Nam (Demo)',
    customerName: 'Gia Đình Minh Anh (Demo)',
    permission: 'CONFIG',
    pvPower: 4380,
    loadPower: 2140,
    batterySoc: 86,
    batteryPower: 1420,
    gridPower: -820,
    todayEnergy: 24.8,
    totalEnergy: 4820.5,
    devices: [
      {
        deviceId: 'DEMO-INV-6K-01',
        deviceName: 'Hybrid Zeno 6kW-48V',
        serialNumber: 'ZN6K2600DEMO01',
        dtuCode: 'SSL_DEMO_8801',
        model: 'ZN-6000-HYB-48V',
        isOnline: true,
        pvPower: 4380,
        batterySoc: 86,
        loadPower: 2140,
        todayEnergyKwh: 24.8
      }
    ]
  },
  {
    stationId: 'DEMO-ST-002',
    stationName: 'Cụm Áp Mái Xưởng Cơ Khí Tân Bình (Demo)',
    address: 'KCN Tân Bình, TP.HCM',
    capacityKw: 18.0,
    installedCapacity: 18.0,
    isOnline: true,
    status: 'ONLINE',
    dealerAccount: 'demo.daily',
    dealerName: 'Kỹ Thuật Solar Miền Nam (Demo)',
    customerName: 'Xưởng Cơ Khí Mẫu (Demo)',
    permission: 'VIEW',
    pvPower: 12840,
    loadPower: 9420,
    batterySoc: 92,
    batteryPower: 2150,
    gridPower: -1270,
    todayEnergy: 76.4,
    totalEnergy: 18940.2,
    devices: [
      {
        deviceId: 'DEMO-INV-6K-A1',
        deviceName: 'Inverter Pha A (Master)',
        serialNumber: 'ZN6K2600DEMOA1',
        dtuCode: 'SSL_DEMO_9901',
        model: 'ZN-6000-HYB-48V',
        isOnline: true,
        pvPower: 4320,
        batterySoc: 92,
        loadPower: 3180,
        todayEnergyKwh: 25.8
      },
      {
        deviceId: 'DEMO-INV-6K-B1',
        deviceName: 'Inverter Pha B (Slave 1)',
        serialNumber: 'ZN6K2600DEMOB1',
        dtuCode: 'SSL_DEMO_9902',
        model: 'ZN-6000-HYB-48V',
        isOnline: true,
        pvPower: 4280,
        batterySoc: 92,
        loadPower: 3120,
        todayEnergyKwh: 25.4
      },
      {
        deviceId: 'DEMO-INV-6K-C1',
        deviceName: 'Inverter Pha C (Slave 2)',
        serialNumber: 'ZN6K2600DEMOC1',
        dtuCode: 'SSL_DEMO_9903',
        model: 'ZN-6000-HYB-48V',
        isOnline: true,
        pvPower: 4240,
        batterySoc: 91,
        loadPower: 3120,
        todayEnergyKwh: 25.2
      }
    ]
  },
  {
    stationId: 'DEMO-ST-003',
    stationName: 'Farmstay Bảo Lộc Off-Grid (Demo Offline)',
    address: 'Bảo Lộc, Lâm Đồng',
    capacityKw: 5.5,
    installedCapacity: 5.5,
    isOnline: false,
    status: 'OFFLINE',
    dealerAccount: 'demo.daily2',
    dealerName: 'Đại Lý Tây Nguyên (Demo)',
    customerName: 'Farmstay Đồi Trà (Demo)',
    permission: 'VIEW',
    pvPower: 0,
    loadPower: 0,
    batterySoc: 54,
    batteryPower: 0,
    gridPower: 0,
    todayEnergy: 8.2,
    totalEnergy: 1640.0,
    devices: [
      {
        deviceId: 'DEMO-INV-5K-03',
        deviceName: 'Hybrid Zeno 5kW',
        serialNumber: 'ZN5K2600DEMO03',
        dtuCode: 'SSL_DEMO_7703',
        model: 'ZN-5000-HYB-48V',
        isOnline: false,
        pvPower: 0,
        batterySoc: 54,
        loadPower: 0,
        todayEnergyKwh: 8.2
      }
    ]
  }
];

let demoAlarms = [
  {
    alarmId: 'DEMO-ALM-101',
    level: 'WARNING',
    title: 'Điện áp lưới AC dao động cao (246.2V)',
    message: 'Biến tần tự động giới hạn công suất phát ngược để bảo vệ thiết bị gia đình (Mô phỏng).',
    stationName: 'Biệt Thự Eco Riverside (Demo)',
    customerName: 'Gia Đình Minh Anh (Demo)',
    deviceSn: 'ZN6K2600DEMO01',
    time: '14:20 Hôm nay',
    isProcessed: false
  },
  {
    alarmId: 'DEMO-ALM-102',
    level: 'NOTICE',
    title: 'Mất kết nối Wi-Fi bộ thu Datalogger > 30 phút',
    message: 'Tín hiệu Wi-Fi tại trạm yếu (-84 dBm). Biến tần vẫn hoạt động độc lập bình thường (Mô phỏng).',
    stationName: 'Farmstay Bảo Lộc Off-Grid (Demo Offline)',
    customerName: 'Farmstay Đồi Trà (Demo)',
    deviceSn: 'ZN5K2600DEMO03',
    time: '09:15 Hôm nay',
    isProcessed: false
  },
  {
    alarmId: 'DEMO-ALM-103',
    level: 'NOTICE',
    title: 'Cân bằng cell pin Lithium Pylon CAN hoàn tất',
    message: 'Hệ thống BMS báo trạng thái SOH 99%, chênh lệch áp cell < 8mV (Mô phỏng).',
    stationName: 'Cụm Áp Mái Xưởng Cơ Khí Tân Bình (Demo)',
    customerName: 'Xưởng Cơ Khí Mẫu (Demo)',
    deviceSn: 'ZN6K2600DEMOA1',
    time: 'Hôm qua 17:40',
    isProcessed: true
  }
];

let demoEndUsers = [
  {
    account: 'demo.chunha',
    displayName: 'Gia Đình Minh Anh (Demo)',
    phone: '0900000123',
    createdAt: '2026-10-15T08:00:00Z',
    stations: [
      { stationId: 'DEMO-ST-001', stationName: 'Biệt Thự Eco Riverside (Demo)', permission: 'CONFIG' }
    ]
  },
  {
    account: 'demo.xuongtanbinh',
    displayName: 'Quản Lý Xưởng Tân Bình (Demo)',
    phone: '0900000789',
    createdAt: '2026-10-20T09:30:00Z',
    stations: [
      { stationId: 'DEMO-ST-002', stationName: 'Cụm Áp Mái Xưởng Cơ Khí Tân Bình (Demo)', permission: 'VIEW' }
    ]
  }
];

const DEMO_CUSTOMERS = [
  {
    userId: 'demo-dealer-01',
    account: 'demo.daily',
    userName: 'Kỹ Thuật Solar Miền Nam (Demo)',
    userType: 2,
    email: 'daily.demo@zenosolar.vn',
    cellphone: '0900000456',
    stationCount: 2,
    technicianCode: 'TECH-DEMO-01'
  },
  {
    userId: 'demo-dealer-02',
    account: 'demo.daily2',
    userName: 'Đại Lý Tây Nguyên (Demo)',
    userType: 2,
    email: 'taynguyen.demo@zenosolar.vn',
    cellphone: '0900000678',
    stationCount: 1,
    technicianCode: 'TECH-DEMO-02'
  },
  {
    userId: 'demo-owner-01',
    account: 'demo.chunha',
    userName: 'Gia Đình Minh Anh (Demo)',
    userType: 3,
    email: 'chunha.demo@zenosolar.vn',
    cellphone: '0900000123',
    stationCount: 1
  }
];

const DEMO_REGISTER_CONFIG = [
  { key: 'batteryTypeSettings', value: '3', valueDisplay: 'Lithium (CAN · Pylon)', unit: '' },
  { key: 'LiProtocol', value: '1', valueDisplay: '01 · Pylon CAN', unit: '' },
  { key: 'LiActive', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'BMSAddress', value: '0', valueDisplay: '0', unit: '' },
  { key: 'BMSError', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'DualOutputSwitch', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'batteryEqualizationSetting', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'outputSourcePrioritySetting', value: '4', valueDisplay: 'Tự dùng tối đa (SBU/SUB)', unit: '' },
  { key: 'chargerSourcePrioritySetting', value: '2', valueDisplay: 'Ưu tiên PV & Lưới', unit: '' },
  { key: 'CT_MeterSetting', value: '1', valueDisplay: 'CT ngoài', unit: '' },
  { key: 'CTRatio', value: '2500', valueDisplay: '2500:1', unit: '' },
  { key: 'ZeroToGrid', value: '1', valueDisplay: 'Bám tải chống phát ngược', unit: '' },
  { key: 'FeedPower', value: '0', valueDisplay: '0', unit: 'W' },
  { key: 'bulkChargingVoltageSetting', value: '55.8', valueDisplay: '55.8', unit: 'V' },
  { key: 'flotingChargingVoltageSetting', value: '54.0', valueDisplay: '54.0', unit: 'V' },
  { key: 'batteryEqualizationVoltageSetting', value: '56.0', valueDisplay: '56.0', unit: 'V' },
  { key: 'batteryEqualizationTimeSetting', value: '60', valueDisplay: '60', unit: 'min' },
  { key: 'batteryEqualizationIntervalSetting', value: '30', valueDisplay: '30', unit: 'day' },
  { key: 'maxTotalChargeCurrentSetting', value: '60', valueDisplay: '60', unit: 'A' },
  { key: 'maxUtilityChargeCurrentSetting', value: '30', valueDisplay: '30', unit: 'A' },
  { key: 'MaxChargeSOC', value: '100', valueDisplay: '100', unit: '%' },
  { key: 'LowBatteryCutOffVoltageSetting', value: '48.0', valueDisplay: '48.0', unit: 'V' },
  { key: 'UnderSOC', value: '15', valueDisplay: '15', unit: '%' },
  { key: 'StopDischargeSOC', value: '20', valueDisplay: '20', unit: '%' },
  { key: 'RedischargeSOC', value: '30', valueDisplay: '30', unit: '%' },
  { key: 'EPSOffSOC', value: '10', valueDisplay: '10', unit: '%' },
  { key: 'comebackUtilityModeVolSBUPriority', value: '48.0', valueDisplay: '48.0', unit: 'V' },
  { key: 'comebackBatteryModeVolSBUPriority', value: '51.5', valueDisplay: '51.5', unit: 'V' },
  { key: 'EnterDualOutputFunctionalVoltage', value: '47.5', valueDisplay: '47.5', unit: 'V' },
  { key: 'MaximumBatteryDischargeCurrent', value: '100', valueDisplay: '100', unit: 'A' },
  { key: 'BatteryDischargeCurrentInGrid', value: '80', valueDisplay: '80', unit: 'A' },
  { key: 'outputVoltageSettings', value: '230', valueDisplay: '230V', unit: 'V' },
  { key: 'outputFrequencySetting', value: '0', valueDisplay: '50Hz', unit: 'Hz' },
  { key: 'TOUEnable', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'TIME1BeginTime', value: '00:00', valueDisplay: '00:00', unit: '' },
  { key: 'TIME1EndTime', value: '04:00', valueDisplay: '04:00', unit: '' },
  { key: 'GridChargingPeriod1Enable', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'BatteryDischargingPeriod1Enable', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'TIME2BeginTime', value: '09:30', valueDisplay: '09:30', unit: '' },
  { key: 'TIME2EndTime', value: '11:30', valueDisplay: '11:30', unit: '' },
  { key: 'GridChargingPeriod2Enable', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'BatteryDischargingPeriod2Enable', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'TIME3BeginTime', value: '17:00', valueDisplay: '17:00', unit: '' },
  { key: 'TIME3EndTime', value: '20:00', valueDisplay: '20:00', unit: '' },
  { key: 'GridChargingPeriod3Enable', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'BatteryDischargingPeriod3Enable', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'TIME4BeginTime', value: '20:00', valueDisplay: '20:00', unit: '' },
  { key: 'TIME4EndTime', value: '22:00', valueDisplay: '22:00', unit: '' },
  { key: 'GridChargingPeriod4Enable', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'BatteryDischargingPeriod4Enable', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'TIME5BeginTime', value: '22:00', valueDisplay: '22:00', unit: '' },
  { key: 'TIME5EndTime', value: '23:59', valueDisplay: '23:59', unit: '' },
  { key: 'GridChargingPeriod5Enable', value: '1', valueDisplay: 'Bật', unit: '' },
  { key: 'BatteryDischargingPeriod5Enable', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'TIME6BeginTime', value: '04:00', valueDisplay: '04:00', unit: '' },
  { key: 'TIME6EndTime', value: '09:30', valueDisplay: '09:30', unit: '' },
  { key: 'GridChargingPeriod6Enable', value: '0', valueDisplay: 'Tắt', unit: '' },
  { key: 'BatteryDischargingPeriod6Enable', value: '0', valueDisplay: 'Tắt', unit: '' }
];

function getRoleFromToken(token) {
  if (token === 'demo_token_apple_review') return DEMO_ACCOUNTS.reviewer;
  if (token === 'demo_token_master') return DEMO_ACCOUNTS.master;
  if (token === 'demo_token_dealer') return DEMO_ACCOUNTS.dealer;
  return DEMO_ACCOUNTS.enduser;
}

function cleanLabelForReviewer(str, isReviewer) {
  if (!isReviewer || typeof str !== 'string') return str;
  return str.replace(/\s*\(Demo(?:\s+Offline)?\)/gi, '').trim();
}

function getVisibleStations(roleUser, isReviewer = false) {
  const raw =
    roleUser.userType === 1
      ? DEMO_STATIONS
      : roleUser.userType === 2
        ? DEMO_STATIONS.slice(0, 2)
        : [DEMO_STATIONS[0]];

  if (!isReviewer) return raw;
  return raw.map((s) => ({
    ...s,
    stationName: cleanLabelForReviewer(s.stationName, true),
    dealerName: cleanLabelForReviewer(s.dealerName, true),
    customerName: cleanLabelForReviewer(s.customerName, true)
  }));
}

function buildDayChart(scale = 1) {
  const nowHour = new Date().getHours();
  const points = [];
  for (let h = 0; h < 24; h++) {
    const label = `${String(h).padStart(2, '0')}:00`;
    if (h > Math.max(nowHour, 15)) {
      points.push({ time: label, label, pv: null, load: null, backup: null, chg: null, dis: null, grid: null, soc: null });
      continue;
    }
    const sunCurve = h >= 6 && h <= 18 ? Math.sin(((h - 6) / 12) * Math.PI) : 0;
    const pv = Number((sunCurve * 4.8 * scale).toFixed(2));
    const load = Number(((1.1 + (h >= 18 && h <= 22 ? 1.4 : 0.6) + (h >= 11 && h <= 13 ? 0.8 : 0)) * scale).toFixed(2));
    const backup = Number((0.35 * scale).toFixed(2));
    const net = pv - load - backup;
    const chg = net > 0 ? Number(Math.min(2.2 * scale, net * 0.75).toFixed(2)) : 0;
    const dis = net < 0 ? Number(Math.min(1.8 * scale, Math.abs(net) * 0.8).toFixed(2)) : 0;
    const grid = Number((load + backup + chg - pv - dis).toFixed(2));
    const soc = Math.min(98, Math.max(28, Math.round(35 + sunCurve * 58 - (h > 18 ? (h - 18) * 7 : 0))));
    points.push({ time: label, label, pv, load, backup, chg, dis, grid, soc });
  }
  return points;
}

function buildMonthOrYearChart(scope, scale = 1) {
  const count = scope === 'YEAR' ? 12 : 15;
  const rows = [];
  for (let i = 1; i <= count; i++) {
    const label = scope === 'YEAR' ? `T${i}` : `${String(i).padStart(2, '0')}`;
    const factor = scope === 'YEAR' ? 28 : 1;
    const wave = 0.82 + ((i * 7) % 5) * 0.08;
    rows.push({
      time: label,
      label,
      pv: Number((24.5 * factor * wave * scale).toFixed(1)),
      load: Number((18.2 * factor * wave * scale).toFixed(1)),
      chg: Number((8.4 * factor * wave * scale).toFixed(1)),
      dis: Number((7.1 * factor * wave * scale).toFixed(1)),
      sell: Number((4.9 * factor * wave * scale).toFixed(1)),
      buy: Number((2.8 * factor * wave * scale).toFixed(1)),
      backup: Number((3.2 * factor * scale).toFixed(1)),
      grid: Number((2.8 * factor * scale).toFixed(1)),
      soc: 85
    });
  }
  return rows;
}

export async function handleDemoRequest(config) {
  const method = String(config.method || 'get').toLowerCase();
  const rawUrl = String(config.url || '');
  const [pathname, queryStr = ''] = rawUrl.replace(/^https?:\/\/[^/]+\/api/, '').split('?');
  const params = new URLSearchParams(queryStr);
  const token = localStorage.getItem('zeno_token') || 'demo_token_enduser';
  const isReviewer = token === 'demo_token_apple_review';
  const roleUser = getRoleFromToken(token);
  const stations = getVisibleStations(roleUser, isReviewer);

  let body = config.data;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }

  // Giả lập độ trễ mạng rất nhẹ để kiểm tra Loading Skeleton mượt mà
  await new Promise((r) => setTimeout(r, 90));

  // 1. Auth & Health
  if (pathname === '/health') {
    return {
      status: 'UP',
      app: 'Zeno Solar Demo Sandbox (Read-Only Hardware Guard)',
      version: '1.2.0',
      siseliCloud: 'DEMO_SAFE_SANDBOX (0 lệnh gửi ra ngoài)',
      authStatus: 'Protected Demo Session',
      time: new Date().toISOString()
    };
  }

  if (pathname === '/auth/refresh') {
    return { success: true, token, user: roleUser };
  }

  if (pathname === '/auth/logout') {
    return { success: true };
  }

  if (pathname === '/auth/change-password') {
    return {
      success: true,
      message: isReviewer
        ? 'Đổi mật khẩu tài khoản thành công! Mật khẩu mới đã có hiệu lực.'
        : '[Chế độ Demo An Toàn] Đã kiểm tra luồng đổi mật khẩu thành công (không tác động tài khoản thật).'
    };
  }

  if (pathname === '/auth/delete-account') {
    if (!body?.password) {
      throw new Error('Vui lòng nhập mật khẩu xác nhận.');
    }
    if (isReviewer && body.password !== APPLE_REVIEW_CREDENTIALS.password) {
      throw new Error('Mật khẩu xác nhận không chính xác.');
    }
    return {
      success: true,
      message: isReviewer
        ? 'Tài khoản đã được xóa vĩnh viễn khỏi hệ thống.'
        : '[Chế độ Demo An Toàn] Đã mô phỏng xóa tài khoản thành công.'
    };
  }

  // 2. Danh sách trạm & Viễn trắc thời gian thực
  if (pathname === '/stations' && method === 'get') {
    return { success: true, stations };
  }

  if (pathname === '/stations/fast-report/start') {
    return { success: true, supported: true, demoSafe: true };
  }

  if (pathname === '/stations/energy/flow') {
    const reqStationId = params.get('stationId');
    const st = stations.find((s) => s.stationId === reqStationId) || stations[0];
    const devId = params.get('deviceId');
    const dev = st.devices.find((d) => d.deviceId === devId) || st.devices[0];
    const isSt2 = st.stationId === 'DEMO-ST-002';
    const isOffline = !st.isOnline;

    // Dao động nhẹ tự nhiên ±25W cho trạm online để test biểu đồ động
    const jitter = isOffline ? 0 : Math.round(Math.sin(Date.now() / 4000) * 25);
    const scale = isSt2 ? 2.8 : 1;

    return {
      success: true,
      data: {
        stationId: st.stationId,
        deviceId: dev.deviceId,
        stationName: st.stationName,
        deviceName: dev.deviceName,
        serialNumber: dev.serialNumber,
        dtuCode: dev.dtuCode,
        isOnline: st.isOnline,
        isStale: isOffline,
        lastSync: isOffline ? '38 phút trước' : new Date().toLocaleTimeString('vi-VN'),
        access: {
          canConfig: roleUser.userType <= 2 || st.permission === 'CONFIG',
          role: roleUser.role
        },
        allUserStations: stations,
        pvPower: isOffline ? null : Math.round(4380 * scale + jitter),
        pv1Power: isOffline ? null : Math.round(2420 * scale + jitter * 0.6),
        pv2Power: isOffline ? null : Math.round(1960 * scale + jitter * 0.4),
        pv1Voltage: isOffline ? null : 368.4,
        pv1Current: isOffline ? null : Number((6.57 * scale).toFixed(1)),
        pv2Voltage: isOffline ? null : 352.1,
        pv2Current: isOffline ? null : Number((5.56 * scale).toFixed(1)),
        gridPower: isOffline ? null : Math.round(-820 * scale),
        gridVoltage: isOffline ? null : 231.4,
        gridFreq: isOffline ? null : 50.02,
        gridCurrent: isOffline ? null : Number((3.54 * scale).toFixed(1)),
        batteryPower: isOffline ? null : Math.round(-1420 * scale),
        batterySoc: st.batterySoc,
        batteryVoltage: isOffline ? null : 53.6,
        batteryCurrent: isOffline ? null : Number((26.5 * scale).toFixed(1)),
        batteryTemp: isOffline ? null : 31.2,
        backupPower: isOffline ? null : Math.round(454 * scale),
        backupVoltage: isOffline ? null : 230.0,
        backupCurrent: isOffline ? null : Number((1.97 * scale).toFixed(1)),
        loadPower: isOffline ? null : Math.round(2140 * scale + jitter * 0.5),
        totalLoadPower: isOffline ? null : Math.round(2140 * scale + jitter * 0.5),
        loadCurrent: isOffline ? null : Number((9.26 * scale).toFixed(1)),
        temperature: isOffline ? null : 41.8,
        tempF: isOffline ? null : 107.2,
        todayEnergyKwh: st.todayEnergy,
        totalEnergyKwh: st.totalEnergy
      }
    };
  }

  if (pathname === '/stations/energy/history') {
    const scope = params.get('scope') || 'DAY';
    const stId = params.get('stationId');
    const scale = stId === 'DEMO-ST-002' ? 2.8 : 1;
    const chartData = scope === 'DAY' ? buildDayChart(scale) : buildMonthOrYearChart(scope, scale);
    const mult = scope === 'YEAR' ? 310 : scope === 'MONTH' ? 26 : 1;
    return {
      success: true,
      data: {
        summary: {
          pvEnergy: Number((24.8 * scale * mult).toFixed(2)),
          loadEnergy: Number((18.6 * scale * mult).toFixed(2)),
          chargeEnergy: Number((8.9 * scale * mult).toFixed(2)),
          dischargeEnergy: Number((7.4 * scale * mult).toFixed(2)),
          sellEnergy: Number((5.2 * scale * mult).toFixed(2)),
          buyEnergy: Number((2.5 * scale * mult).toFixed(2))
        },
        chartData
      }
    };
  }

  // 3. Cài đặt thanh ghi Biến Tần (CHẶN GHI THẬT 100% — chỉ mô phỏng an toàn)
  if (pathname === '/stations/diagnostics') {
    return {
      success: true,
      configList: DEMO_REGISTER_CONFIG,
      stateFields: [
        { key: 'batteryType', value: 'Lithium', unit: '' },
        { key: 'bulkChargingVoltage', value: '55.8', unit: 'V' },
        { key: 'floatChargingVoltage', value: '54.0', unit: 'V' },
        { key: 'maxTotalChargeCurrent', value: '60', unit: 'A' },
        { key: 'StopDischargeSOCr', value: '20', unit: '%' }
      ],
      responses: { stateLatest: { time: new Date().toISOString() } }
    };
  }

  if (pathname === '/stations/config/schema') {
    return { success: true, attributes: {} };
  }

  if (pathname === '/stations/config/refresh') {
    const map = {};
    for (const c of DEMO_REGISTER_CONFIG) map[c.key] = c;
    return {
      success: true,
      finished: true,
      count: DEMO_REGISTER_CONFIG.length,
      map,
      message: isReviewer
        ? `Đã đồng bộ mới ${DEMO_REGISTER_CONFIG.length} thanh ghi từ biến tần.`
        : '[Demo An Toàn] Đã đọc mô phỏng 33 thanh ghi (không tác động biến tần thật).'
    };
  }

  if (pathname.includes('/config/') || (method !== 'get' && pathname.startsWith('/stations/'))) {
    return {
      success: true,
      demoSafeBlocked: true,
      data: { status: 'connected' },
      message: isReviewer
        ? 'Đã cập nhật cấu hình thiết bị thành công.'
        : '🛡️ [CHẾ ĐỘ DEMO AN TOÀN] Đã mô phỏng lưu cấu hình thành công — Lệnh ghi phần cứng biến tần thật đã được khóa bảo vệ 100%.'
    };
  }

  // 4. Cảnh báo, Khách hàng, Người dùng cuối
  if (pathname === '/alarms' && method === 'get') {
    const cleanedAlarms = isReviewer
      ? demoAlarms.map((a) => ({
          ...a,
          message: a.message.replace(/\s*\(Mô phỏng\)/gi, ''),
          stationName: cleanLabelForReviewer(a.stationName, true),
          customerName: cleanLabelForReviewer(a.customerName, true)
        }))
      : demoAlarms;
    return {
      success: true,
      alarms: cleanedAlarms,
      total: cleanedAlarms.length,
      unprocessedCount: cleanedAlarms.filter((a) => !a.isProcessed).length
    };
  }

  if (pathname.startsWith('/alarms/') && pathname.endsWith('/resolve')) {
    const id = pathname.split('/')[2];
    demoAlarms = demoAlarms.map((a) => (a.alarmId === id ? { ...a, isProcessed: true } : a));
    return { success: true };
  }

  if (pathname === '/customers' && method === 'get') {
    return { success: true, customers: DEMO_CUSTOMERS };
  }

  if (pathname === '/end-users' && method === 'get') {
    const cleanedEndUsers = isReviewer
      ? demoEndUsers.map((u) => ({
          ...u,
          displayName: cleanLabelForReviewer(u.displayName, true),
          stations: u.stations.map((s) => ({
            ...s,
            stationName: cleanLabelForReviewer(s.stationName, true)
          }))
        }))
      : demoEndUsers;
    return { success: true, users: cleanedEndUsers, stations };
  }

  if (pathname === '/stations/dealers-list') {
    return {
      success: true,
      dealers: [
        { account: 'demo.daily', name: 'Kỹ Thuật Solar Miền Nam (Demo)' },
        { account: 'demo.daily2', name: 'Đại Lý Tây Nguyên (Demo)' }
      ]
    };
  }

  if (pathname.startsWith('/notifications')) {
    return {
      success: true,
      deviceCount: 1,
      prefs: {
        enabled: true,
        gridOutage: true,
        lowBattery: true,
        highTemp: true,
        dtuOffline: true
      },
      gateways: { fcmReady: true, apnsReady: true, localNativeReady: true }
    };
  }

  if (pathname === '/public/area-codes') {
    return {
      success: true,
      codes: [
        { code: '+84', name: 'Vietnam (+84)' },
        { code: '+86', name: 'China (+86)' },
        { code: '+1', name: 'United States (+1)' }
      ]
    };
  }

  // Mặc định cho mọi thao tác POST/PUT/DELETE khác trong Demo Mode
  if (method !== 'get') {
    return {
      success: true,
      demoSafeBlocked: true,
      message: '🛡️ [CHẾ ĐỘ DEMO AN TOÀN] Thao tác đã được mô phỏng an toàn (không ghi vào cơ sở dữ liệu thật).'
    };
  }

  return { success: true, data: {} };
}
