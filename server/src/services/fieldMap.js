/**
 * Ánh xạ thanh ghi (attribute key) của Cloud Siseli / Sun Wise sang đại lượng chuẩn của Zeno.
 *
 * VÌ SAO CẦN FILE NÀY
 * Mỗi dòng firmware inverter / DTU trên Cloud Siseli đặt tên thanh ghi khác nhau. Ví dụ:
 *   - Công suất PV:   pvInputPower | pv1Power | pvPower (kW) | generationPower (kW)
 *   - SOC pin:        batterySOC | bmsSOC | batteryPercentage | batteryCapacity
 *   - Lưới:           GridPower (+ mua) | aPhaseMainsPower (ÂM = mua, DƯƠNG = bán) | feedInPower (bán)
 *   - Tải:            CTPower | loadPower | load_power (kW)
 * Trước đây Zeno chỉ đọc một bộ tên cố định => máy khác firmware hiện "--" hoặc sai dấu.
 *
 * Nguồn đối chiếu: tên khóa trong app Sun Wise gốc (libapp.so) và tích hợp Home Assistant
 * "solar-of-things-ha" (cùng Cloud solar.siseli.com, đã kiểm chứng dấu/đơn vị bằng dữ liệu thật:
 * aPhaseMainsPower âm = mua lưới, load_power đơn vị kW, positiveTerminalBatteryCurrent âm = sạc).
 *
 * NGUYÊN TẮC: chỉ đọc khóa có thật trong dữ liệu; đơn vị lấy từ chính Cloud (field.unit);
 * khi Cloud không ghi đơn vị mới dùng đơn vị mặc định đã kiểm chứng ở bảng DEFAULT_UNITS.
 * Không có dữ liệu => null (giao diện hiện "--"), không bịa số.
 */

// Đơn vị mặc định khi Cloud KHÔNG kèm field.unit (đã kiểm chứng bằng dữ liệu thật)
const DEFAULT_UNITS = {
  acOutputActivePower: 'kW', // time-series luôn trả kW
  outputActivePower: 'kW',
  pvPower: 'kW',
  generationPower: 'kW',
  load_power: 'kW'
};

// Thứ tự ưu tiên khóa cho từng đại lượng
const KEYS = {
  pv1: ['pvInputPower', 'pv1InputPower', 'pv1Power'],
  pv2: ['pv2InputPower', 'pv2Power'],
  pv3: ['pv3InputPower', 'pv3Power'],
  pv4: ['pv4InputPower', 'pv4Power'],
  pvTotal: ['pvPower', 'generationPower', 'totalPvPower'],
  battery: ['batteryPower'],                              // + xả, - sạc
  batteryVoltage: ['batteryVoltage', 'bmsBatteryVoltage', 'positiveTerminalBatteryVoltage'],
  batterySignedCurrent: ['positiveTerminalBatteryCurrent'], // + xả, - sạc (đã kiểm chứng)
  batteryDischargeCurrent: ['batteryDischargeCurrent'],
  batteryChargingCurrent: ['batteryChargingCurrent'],
  soc: ['batterySOC', 'bmsSOC', 'batteryPercentage', 'SOC'],
  socFallback: ['batteryCapacity'],                       // chỉ khi đơn vị là % (có firmware dùng làm SOC)
  gridImportPositive: ['GridPower', 'gridPower', 'mainsPower'], // + mua, - bán
  gridMainsPhases: ['aPhaseMainsPower', 'bPhaseMainsPower', 'cPhaseMainsPower'], // ÂM = mua
  feedIn: ['feedInPower'],                                // công suất bán lên lưới (dương)
  ct: ['CTPower', 'ctPower'],                             // tải hòa lưới đo bằng CT
  backup: ['acOutputActivePower', 'outputActivePower'],   // cổng tải AC / EPS
  loadTotal: ['loadPower', 'load_power'],
  gridVoltage: ['acInputVoltage', 'gridVoltage', 'aPhaseMainsVoltage', 'l1MainsVoltage'],
  gridFreq: ['acInputFrequency', 'gridFrequency', 'mainsFrequency', 'aPhaseMainsFrequency'],
  gridCurrent: ['acInputCurrent', 'gridCurrent', 'l1MainsCurrent', 'aPhaseMainsCurrent'],
  temp: ['inverterTemperature', 'innerTemperature', 'radiatorTemperature', 'invTemperature', 'ntcMAXTemperature', 'ntcMAXTemperature1', 'heatSinkTemperature', 'temperature'],
  batteryTemp: ['batteryTemperature', 'bmsTemp', 'bmsTemperature', 'bmsMaxCellTemperature'],
  pv1Voltage: ['pvInputVoltage', 'pv1InputVoltage', 'pv1Voltage'],
  pv2Voltage: ['pv2InputVoltage', 'pv2Voltage'],
  pv1Current: ['pvInputCurrent', 'pv1InputCurrent', 'pv1Current'],
  pv2Current: ['pv2InputCurrent', 'pv2Current'],
  backupVoltage: ['acOutputVoltage', 'outputVoltage', 'aPhaseOutputVoltage', 'epsVoltage'],
  backupCurrent: ['acOutputCurrent', 'outputCurrent', 'l1OutputCurrent'],
  loadCurrent: ['loadCurrent'],
  todayPvKwh: ['pvGeneratedEnergyOfDay', 'todayPvEnergy', 'dailyPvEnergy'],
  totalPvKwh: ['totalPVGeneratedEnergy', 'totalPvEnergy']
};

// Mọi khóa công suất (dùng để xin lịch sử & lập bảng đơn vị)
const POWER_KEYS = Array.from(new Set([
  ...KEYS.pv1, ...KEYS.pv2, ...KEYS.pv3, ...KEYS.pv4, ...KEYS.pvTotal,
  ...KEYS.battery, ...KEYS.gridImportPositive, ...KEYS.gridMainsPhases, ...KEYS.feedIn,
  ...KEYS.ct, ...KEYS.backup, ...KEYS.loadTotal
]));
// Khóa cần lấy trong lịch sử để tính năng lượng ngày/tháng
const HISTORY_CANDIDATE_KEYS = Array.from(new Set([
  ...POWER_KEYS, ...KEYS.soc, ...KEYS.socFallback, ...KEYS.batteryVoltage,
  ...KEYS.batterySignedCurrent, ...KEYS.batteryDischargeCurrent, ...KEYS.batteryChargingCurrent
]));

function toNum(val) {
  if (val === undefined || val === null || val === '' || typeof val === 'boolean') return null;
  if (typeof val === 'object') {
    if (Array.isArray(val)) {
      for (let i = val.length - 1; i >= 0; i--) { const n = toNum(val[i]); if (n !== null) return n; }
      return null;
    }
    for (const k of ['value', 'val', 'latest']) if (k in val) return toNum(val[k]);
    return null;
  }
  const n = parseFloat(val);
  return Number.isFinite(n) ? n : null;
}

// Hệ số đổi sang W
function wattFactor(unit) {
  const u = String(unit || '').trim().toLowerCase();
  if (u === 'kw') return 1000;
  if (u === 'mw') return 1e6;
  return 1; // 'w' hoặc rỗng
}

/**
 * Gộp nhiều nguồn fields thành 1 bảng {key: {value, unit}}.
 * Nguồn trước được ưu tiên (không bị ghi đè). Chấp nhận cả dạng {key: {value, unit}} lẫn {key: 5}.
 */
function mergeFields(...sources) {
  const out = {};
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const [k, v] of Object.entries(src)) {
      if (out[k] !== undefined) continue;
      const value = toNum(v);
      if (value === null) continue;
      const unit = (v && typeof v === 'object' && !Array.isArray(v)) ? (v.unit || v.units || '') : '';
      out[k] = { value, unit: String(unit || '') };
    }
  }
  return out;
}

/** Lấy giá trị thô đầu tiên có mặt. Trả {key, value, unit} hoặc null */
function pick(fields, keys) {
  for (const k of keys) {
    const f = fields[k];
    if (f && f.value !== null && f.value !== undefined) return { key: k, value: f.value, unit: f.unit || '' };
  }
  return null;
}

/** Công suất (W) của khóa đầu tiên có mặt, theo đơn vị Cloud (hoặc mặc định đã kiểm chứng) */
function pickW(fields, keys) {
  const p = pick(fields, keys);
  if (!p) return null;
  const unit = p.unit || DEFAULT_UNITS[p.key] || 'W';
  return { key: p.key, value: p.value * wattFactor(unit), unit };
}

/**
 * Tính toàn bộ đại lượng chuẩn từ bảng fields đã gộp.
 * Quy ước dấu đầu ra: battery + xả / - sạc;  grid + mua / - bán.
 * `used` cho biết mỗi đại lượng lấy từ khóa nào (phục vụ chẩn đoán).
 */
function computeReadings(fields) {
  const used = {};
  const note = (name, p, extra) => { if (p) used[name] = extra ? `${p.key} ${extra}` : p.key; };

  // ---- PV ----
  const pvParts = [];
  for (const [name, keys] of [['pv1', KEYS.pv1], ['pv2', KEYS.pv2], ['pv3', KEYS.pv3], ['pv4', KEYS.pv4]]) {
    const p = pickW(fields, keys);
    note(name, p);
    pvParts.push(p ? p.value : null);
  }
  const [pv1, pv2, pv3, pv4] = pvParts;
  let pvTotal = null;
  const present = pvParts.filter(v => v !== null);
  if (present.length) {
    pvTotal = Math.max(0, present.reduce((a, b) => a + b, 0));
  } else {
    const t = pickW(fields, KEYS.pvTotal);
    note('pvTotal', t);
    if (t) pvTotal = Math.max(0, t.value);
  }

  // ---- Pin ----
  const vb = pick(fields, KEYS.batteryVoltage);
  note('batteryVoltage', vb);
  const batteryVoltage = vb ? vb.value : null;

  let batteryCurrent = null; // + xả, - sạc
  const sc = pick(fields, KEYS.batterySignedCurrent);
  const dc = pick(fields, KEYS.batteryDischargeCurrent);
  const cc = pick(fields, KEYS.batteryChargingCurrent);
  if (dc || cc) {
    batteryCurrent = (dc ? dc.value : 0) - (cc ? cc.value : 0);
    note('batteryCurrent', dc || cc, '(xả - sạc)');
  } else if (sc) {
    batteryCurrent = sc.value;
    note('batteryCurrent', sc);
  }

  let battery = null;
  const bp = pickW(fields, KEYS.battery);
  if (bp) { battery = bp.value; note('battery', bp); }
  else if (batteryCurrent !== null && batteryVoltage !== null) {
    battery = batteryCurrent * batteryVoltage;
    used.battery = 'dòng × áp pin';
  }
  if (batteryCurrent === null && battery !== null && batteryVoltage) batteryCurrent = battery / batteryVoltage;

  let soc = null;
  const s = pick(fields, KEYS.soc);
  if (s) { soc = s.value; note('soc', s); }
  else {
    const sf = pick(fields, KEYS.socFallback);
    // batteryCapacity: chỉ coi là SOC khi đơn vị % (hoặc không ghi) và nằm trong 0..100
    if (sf && (!sf.unit || sf.unit === '%') && sf.value >= 0 && sf.value <= 100) { soc = sf.value; note('soc', sf); }
  }

  // ---- Lưới (+ mua, - bán) ----
  let grid = null;
  const g = pickW(fields, KEYS.gridImportPositive);
  if (g) { grid = g.value; note('grid', g); }
  else {
    const phases = KEYS.gridMainsPhases.map(k => pickW(fields, [k])).filter(Boolean);
    if (phases.length) {
      // aPhaseMainsPower: ÂM = đang mua lưới => đảo dấu về quy ước Zeno
      grid = -phases.reduce((a, p) => a + p.value, 0);
      used.grid = `${phases.map(p => p.key).join('+')} (đảo dấu)`;
    } else {
      const f = pickW(fields, KEYS.feedIn);
      if (f) { grid = -Math.max(0, f.value); note('grid', f, '(chỉ chiều bán)'); }
    }
  }

  // ---- Tải ----
  const ctP = pickW(fields, KEYS.ct); note('ct', ctP);
  const bkP = pickW(fields, KEYS.backup); note('backup', bkP);
  const ldP = pickW(fields, KEYS.loadTotal); note('loadTotal', ldP);
  const ct = ctP ? ctP.value : null;
  const backup = bkP ? bkP.value : null;
  // Hiệu chuẩn tải dự phòng EPS: trừ 34W hao phí rỗng của biến áp nội bộ
  const calibratedBackup = backup !== null ? Math.max(0, backup - 34) : null;
  const effectiveBackup = (calibratedBackup !== null && calibratedBackup <= 5) ? 0 : calibratedBackup;
  // Tải hòa lưới: CT nếu có; nếu không có CT thì loadPower/load_power
  const load = ct !== null ? Math.max(0, ct) : (ldP ? Math.max(0, ldP.value) : null);
  // Tổng tiêu thụ: CT + cổng AC/EPS (đã bù hao phí rỗng); máy không có CT thì cổng AC chính là toàn bộ tải
  let totalLoad = null;
  if (ct !== null) totalLoad = Math.max(0, ct) + (effectiveBackup || 0);
  else if (effectiveBackup !== null) totalLoad = Math.max(0, effectiveBackup);
  else if (ldP) totalLoad = Math.max(0, ldP.value);

  const val = (name, keys) => { const p = pick(fields, keys); note(name, p); return p ? p.value : null; };

  return {
    pv1, pv2, pv3, pv4, pvTotal,
    battery, batteryVoltage, batteryCurrent, soc,
    grid, ct, backup, load, totalLoad,
    gridVoltage: val('gridVoltage', KEYS.gridVoltage),
    gridFreq: val('gridFreq', KEYS.gridFreq),
    gridCurrent: val('gridCurrent', KEYS.gridCurrent),
    // Thanh ghi NTC = 0 °C nghĩa là kênh cảm biến đó bỏ trống (máy MEGA-ECO báo ntcMAXTemperature = 0) => tìm cảm biến đầu tiên khác 0
    temp: (() => {
      for (const k of KEYS.temp) {
        const f = fields[k];
        if (f && f.value !== null && f.value !== undefined && f.value !== 0) {
          note('temp', { key: k, value: f.value, unit: f.unit || '' });
          return f.value;
        }
      }
      return null;
    })(),
    batteryTemp: val('batteryTemp', KEYS.batteryTemp),
    pv1Voltage: val('pv1Voltage', KEYS.pv1Voltage),
    pv2Voltage: val('pv2Voltage', KEYS.pv2Voltage),
    pv1Current: val('pv1Current', KEYS.pv1Current),
    pv2Current: val('pv2Current', KEYS.pv2Current),
    backupVoltage: val('backupVoltage', KEYS.backupVoltage),
    backupCurrent: val('backupCurrent', KEYS.backupCurrent),
    loadCurrent: val('loadCurrent', KEYS.loadCurrent),
    todayPvKwh: val('todayPvKwh', KEYS.todayPvKwh),
    totalPvKwh: val('totalPvKwh', KEYS.totalPvKwh),
    used
  };
}

/**
 * Bản ghi lịch sử {time, key: value...} -> kW theo quy ước Zeno.
 * unitMap: {key: unit} lấy từ trạng thái mới nhất (lịch sử không kèm đơn vị).
 */
function recordToKw(rec, unitMap = {}) {
  const fields = {};
  for (const [k, v] of Object.entries(rec || {})) {
    if (k === 'time') continue;
    const n = toNum(v);
    if (n !== null) fields[k] = { value: n, unit: unitMap[k] || '' };
  }
  const r = computeReadings(fields);
  const kw = v => (v === null || v === undefined ? null : v / 1000);
  const bat = kw(r.battery);
  const grid = kw(r.grid);
  const r4 = v => (v === null ? null : Number(v.toFixed(4)));
  let load = kw(r.totalLoad);
  const pv = kw(r.pvTotal);
  if (load === null && pv !== null && grid !== null) {
    // Không có số đo tải: cân bằng năng lượng PV + xả + mua - sạc - bán
    load = Math.max(0, pv + (bat || 0) + grid);
  }
  return {
    pv: r4(pv),
    chg: bat === null ? null : r4(bat < 0 ? -bat : 0),
    dis: bat === null ? null : r4(bat > 0 ? bat : 0),
    buy: grid === null ? null : r4(grid > 0 ? grid : 0),
    sell: grid === null ? null : r4(grid < 0 ? -grid : 0),
    load: r4(load),
    backup: r4(kw(r.backup)),
    grid: r4(grid),
    soc: r.soc === null ? null : Math.round(r.soc)
  };
}

/** Lập bảng đơn vị {key: unit} từ fields của trạng thái mới nhất */
function buildUnitMap(fields) {
  const map = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (v && typeof v === 'object' && v.unit) map[k] = v.unit;
  }
  return map;
}

/**
 * Kiểm tra cân bằng năng lượng để phát hiện sai dấu lưới/pin:
 *   PV + xả pin + mua lưới ≈ tải (+ hao hụt biến đổi ~3-10%)
 * Trả sai số với quy ước hiện tại và với dấu lưới đảo ngược.
 */
function energyBalanceCheck(r) {
  if (r.pvTotal === null || r.totalLoad === null) return { ok: null, reason: 'Thiếu PV hoặc tải' };
  const bat = r.battery || 0;
  const grid = r.grid || 0;
  const asIs = r.pvTotal + bat + grid - r.totalLoad;
  const flippedGrid = r.pvTotal + bat - grid - r.totalLoad;
  const flippedBat = r.pvTotal - bat + grid - r.totalLoad;
  const scale = Math.max(200, r.pvTotal, r.totalLoad, Math.abs(grid), Math.abs(bat));
  const rel = v => Number((Math.abs(v) / scale).toFixed(3));
  const best = [['hiện tại', asIs], ['đảo dấu lưới', flippedGrid], ['đảo dấu pin', flippedBat]]
    .sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))[0][0];
  return {
    residualW: { 'hiện tại': Math.round(asIs), 'đảo dấu lưới': Math.round(flippedGrid), 'đảo dấu pin': Math.round(flippedBat) },
    relativeError: rel(asIs),
    bestConvention: best,
    ok: best === 'hiện tại' || rel(asIs) < 0.15
  };
}

module.exports = {
  KEYS, DEFAULT_UNITS, POWER_KEYS, HISTORY_CANDIDATE_KEYS,
  toNum, wattFactor, mergeFields, pick, pickW, computeReadings, recordToKw, buildUnitMap, energyBalanceCheck
};
