/**
 * Danh sách cài đặt (writable config) của inverter trên Cloud Siseli / Sun Wise.
 *
 * App Sun Wise gốc KHÔNG đoán thanh ghi: nó đọc danh sách cài đặt thật của từng máy qua
 *   POST /remote/device/configs/cache/get?deviceId=...
 * Mỗi mục có dạng { key, value, valueDisplay, ... } (thêm tên, đơn vị, danh sách lựa chọn, min/max
 * tùy firmware). Ghi một khóa mà máy không có => Cloud trả code 70134 "Config attribute not exists".
 * Và bảng mã lựa chọn (vd. chế độ làm việc) KHÁC NHAU giữa các dòng máy, nên không được viết cứng.
 *
 * File này gồm các hàm thuần (không gọi mạng) để chuẩn hóa danh sách đó, tìm đúng tên khóa
 * của máy (kể cả tên thay thế) và kiểm tra giá trị trước khi ghi.
 */

// Cùng một cài đặt nhưng firmware khác đặt tên khác (đã gặp thực tế: FCHAO dùng setOutputSourcePriority)
const CONFIG_KEY_ALIASES = {
  outputSourcePrioritySetting: ['outputSourcePrioritySetting', 'setOutputSourcePriority', 'outputSourcePriority'],
  chargerSourcePrioritySetting: ['chargerSourcePrioritySetting', 'setChargerSourcePriority', 'chargerSourcePriority'],
  flotingChargingVoltageSetting: ['flotingChargingVoltageSetting', 'floatingChargingVoltageSetting'],
  batteryTypeSettings: ['batteryTypeSettings', 'batteryTypeSetting']
};

// Khóa viễn trắc "đọc lại" giá trị cài đặt (dùng khi danh sách cài đặt không có giá trị).
// Quy tắc "<khóa>r" lấy từ app Sun Wise (StopDischargeSOCr, MaxChargeSOCr, UnderSOCr, EPSOffSOCr, RedischargeSOCr).
const STATE_READBACK_KEYS = {
  outputSourcePrioritySetting: ['outputSourcePriority'],
  // KHÔNG đọc lại chargerSourcePriority: viễn trắc mã hóa khác cài đặt (máy thật: cài đặt 2 = 'Chỉ NLMT' nhưng viễn trắc báo 1)
  CT_MeterSetting: ['CT_Meter'],
  maxTotalChargeCurrentSetting: ['maxTotalChargeCurrent'],
  maxUtilityChargeCurrentSetting: ['maxUtilityChargeCurrent'],
  bulkChargingVoltageSetting: ['bulkChargingVoltage'],
  flotingChargingVoltageSetting: ['floatChargingVoltage'],
  LowBatteryCutOffVoltageSetting: ['lowBatteryCutOffVoltage'],
  batteryTypeSettings: ['batteryType']
};

const OPTION_ARRAY_PROPS = ['options', 'enums', 'enumList', 'enumValues', 'dict', 'dicts', 'dictList', 'valueOptions',
  'selectList', 'selects', 'selectOptions', 'items', 'valueList', 'optionList', 'candidates'];
const OPTION_MAP_PROPS = ['enumMap', 'dictMap', 'valueMap', 'options', 'enums', 'specs', 'mapping'];

function isEmpty(v) { return v === undefined || v === null || v === ''; }

function unwrapValue(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of ['value', 'val', 'currentValue']) if (k in v) return unwrapValue(v[k]);
    return undefined;
  }
  return v;
}

function normalizeOption(o) {
  if (o === null || o === undefined) return null;
  if (typeof o !== 'object') return { value: String(o), label: String(o) };
  const value = [o.value, o.key, o.code, o.id, o.dictValue, o.enumValue].find(x => !isEmpty(x));
  if (isEmpty(value)) return null;
  const label = [o.label, o.name, o.desc, o.description, o.valueDisplay, o.text, o.dictLabel, o.display].find(x => !isEmpty(x));
  return { value: String(value), label: String(label ?? value) };
}

function extractOptions(entry) {
  const sources = [entry, entry?.dataType, entry?.dataType?.specs, entry?.spec, entry?.specs, entry?.config];
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    for (const p of OPTION_ARRAY_PROPS) {
      if (Array.isArray(src[p]) && src[p].length) {
        const opts = src[p].map(normalizeOption).filter(Boolean);
        if (opts.length) return opts;
      }
    }
    for (const p of OPTION_MAP_PROPS) {
      const m = src[p];
      if (m && typeof m === 'object' && !Array.isArray(m)) {
        const ents = Object.entries(m).filter(([k, v]) => typeof v !== 'object' && !['min', 'max', 'step', 'unit', 'type', 'length'].includes(k));
        if (ents.length) return ents.map(([k, v]) => ({ value: String(k), label: String(v) }));
      }
    }
  }
  return [];
}

function firstNum(...vals) {
  for (const v of vals) {
    if (isEmpty(v)) continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeEntry(key, entry) {
  const obj = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : { value: entry };
  const k = String(obj.key || obj.attributeKey || obj.configKey || obj.identifier || key || '').trim();
  if (!k) return null;
  const rawValue = unwrapValue(obj.value !== undefined ? obj.value : (obj.currentValue !== undefined ? obj.currentValue : obj.val));
  const specs = obj.dataType?.specs || obj.specs || obj.range || {};
  return {
    key: k,
    name: obj.name || obj.keyName || obj.attributeName || obj.label || obj.displayName || null,
    value: isEmpty(rawValue) ? null : String(rawValue),
    valueDisplay: isEmpty(obj.valueDisplay) ? (isEmpty(obj.displayValue) ? null : String(obj.displayValue)) : String(obj.valueDisplay),
    unit: obj.unit || specs.unit || null,
    options: extractOptions(obj),
    min: firstNum(obj.min, obj.minValue, obj.valueMin, specs.min),
    max: firstNum(obj.max, obj.maxValue, obj.valueMax, specs.max),
    step: firstNum(obj.step, specs.step),
    time: obj.time || obj.updateTime || obj.gmtModified || obj.reportTime || null
  };
}

/** Chuẩn hóa mọi dạng dữ liệu trả về của configs/cache/get thành { key: entry } */
function normalizeConfigList(data) {
  const map = {};
  const add = (key, entry) => {
    const e = normalizeEntry(key, entry);
    if (e && !map[e.key]) map[e.key] = e;
  };
  const walk = (d) => {
    if (!d) return;
    if (Array.isArray(d)) { d.forEach(x => add(null, x)); return; }
    if (typeof d !== 'object') return;
    for (const p of ['list', 'configs', 'records', 'items', 'configList', 'attributes']) {
      if (Array.isArray(d[p])) { walk(d[p]); return; }
    }
    for (const [k, v] of Object.entries(d)) add(k, v);
  };
  walk(data);
  return map;
}

/** Tên khóa thực tế trên máy cho một cài đặt; null nếu máy không có. Danh sách rỗng => giữ nguyên tên. */
function resolveConfigKey(map, key) {
  if (!map || Object.keys(map).length === 0) return key;
  const candidates = CONFIG_KEY_ALIASES[key] || [key];
  for (const c of candidates) if (map[c]) return c;
  if (map[key]) return key;
  // Không phân biệt hoa thường
  const lower = String(key).toLowerCase();
  const hit = Object.keys(map).find(k => k.toLowerCase() === lower);
  return hit || null;
}

/** Kiểm tra giá trị trước khi ghi. Trả null nếu hợp lệ, hoặc câu báo lỗi. */
function validateConfigValue(entry, value) {
  if (!entry) return null;
  const v = String(value);
  if (entry.options && entry.options.length) {
    if (!entry.options.some(o => String(o.value) === v)) {
      return `giá trị "${v}" không có trong danh sách lựa chọn của máy (${entry.options.map(o => `${o.value}=${o.label}`).join(', ')})`;
    }
    return null;
  }
  const n = Number(v);
  if (Number.isFinite(n)) {
    if (entry.min !== null && n < entry.min) return `giá trị ${v} nhỏ hơn mức tối thiểu ${entry.min} của máy`;
    if (entry.max !== null && n > entry.max) return `giá trị ${v} lớn hơn mức tối đa ${entry.max} của máy`;
  }
  return null;
}

/** Các khóa viễn trắc có thể chứa giá trị đọc lại của một cài đặt */
function readbackKeys(key) {
  return Array.from(new Set([key, `${key}r`, ...(STATE_READBACK_KEYS[key] || [])]));
}

module.exports = {
  CONFIG_KEY_ALIASES, STATE_READBACK_KEYS,
  normalizeConfigList, normalizeEntry, resolveConfigKey, validateConfigValue, readbackKeys, extractOptions
};
