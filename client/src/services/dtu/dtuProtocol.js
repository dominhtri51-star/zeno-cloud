/**
 * Giao thức cấu hình DTU (datalogger) — dịch ngược từ app Sun Wise
 * (package:sise_solar/ssli/wifi_config.dart, ble_helper.dart, udp_helper.dart).
 *
 * Lệnh là JSON {"CID": <mã>, "PL": {...}}, mã hóa AES (dtuCrypto.js) rồi base64.
 * Máy trả lời bằng CID = CID gửi + 1. Kết quả "RC" = 0 là thành công.
 *
 * Kênh truyền:
 *   - Bluetooth LE: service 0000fee7, ghi vào 0000fed5, nhận notify từ 0000fed6.
 *     Mỗi gói = [số thứ tự (từ 1), tổng số gói, độ dài dữ liệu] + tối đa 18 byte dữ liệu.
 *   (Sun Wise còn có đường SoftAP/UDP 10.10.100.254 — Zeno không dùng vì datalogger này không phát Wi-Fi.)
 */
import { encryptCommand, decryptCommand, dtuAesKey, base64Decode, toHex } from './dtuCrypto.js';

export const BLE_SERVICE = '0000fee7-0000-1000-8000-00805f9b34fb';
export const BLE_WRITE_CHAR = '0000fed5-0000-1000-8000-00805f9b34fb';
export const BLE_NOTIFY_CHAR = '0000fed6-0000-1000-8000-00805f9b34fb';
export const BLE_NAME_PREFIX = 'SSL_';
/** BleHelper.doFrags: field_67 (MTU) không bao giờ được gán => 21 - 3 = 18 byte dữ liệu mỗi gói */
export const BLE_FRAG_PAYLOAD = 18;
export const SOFTAP_IP = '10.10.100.254';
export const UDP_LOCAL_PORT = 58898;
export const UDP_REMOTE_PORT = 58899;


/** Mã lệnh (gửi -> nhận), thời gian chờ mặc định 3000 ms, số lần thử lại như app gốc */
export const CMD = {
  GET_VERSION:       { cid: 30001, reply: 30002, retries: 3 },
  GET_SSID_LIST:     { cid: 30003, reply: 30004, retries: 3, timeout: 8000 },
  SET_CONFIG:        { cid: 30005, reply: 30006, retries: 3 },
  GET_WIFI_CONFIG:   { cid: 30009, reply: 30010, retries: 3 },
  GET_NET_CONFIG:    { cid: 30011, reply: 30012, retries: 3 },
  GET_DIAG_CONFIG:   { cid: 30013, reply: 30014, retries: 3 },
  GET_UART_CONFIG:   { cid: 30015, reply: 30016, retries: 3 },
  CHECK_BLE_KEY_EN:  { cid: 30017, reply: 30018, retries: 3 },
  WIFI_DIAGNOSE:     { cid: 30020, reply: 30021, retries: 3, timeout: 5000 },
  NET_DIAGNOSE:      { cid: 30022, reply: 30023, retries: 3, timeout: 3000 },
  DEVICE_DIAGNOSE:   { cid: 30024, reply: 30025, retries: 3 },
  VERIFY_BLE_KEY:    { cid: 30050, reply: 30051, retries: 0 },
};
export const BEACON_CID = 30030;

/** Mã lý do "R" trong chẩn đoán Wi-Fi (WiFiConfig.wordFromCode) */
export const WIFI_REASON = {
  1: 'Đang kết nối router…',
  2: 'Không tìm thấy mạng Wi-Fi (SSID) này. Kiểm tra lại tên mạng, router phải phát 2.4 GHz và ở gần datalogger.',
  3: 'Sai mật khẩu Wi-Fi.',
  4: 'Không kết nối được router.',
  100: 'Đang kết nối router…',
};

// ---------------- Tên Bluetooth ----------------

/**
 * WiFiConfig._bleScaned: tên "SSL_" + <loại máy 1 ký tự> + base64(byte DTUID) -> DTUID = hex(byte).
 * DTUID 20 chữ số được lưu dạng BCD 10 byte nên hex ra đúng 20 chữ số.
 */
export function dtuIdFromBleName(name) {
  const n = String(name || '');
  if (!n.startsWith(BLE_NAME_PREFIX)) return '';
  try {
    // Tên = "SSL_" + 1 ký tự loại máy (vd "0") + base64(DTUID dạng BCD) — WiFiConfig._bleScaned: substring(5)
    const bytes = base64Decode(n.substring(BLE_NAME_PREFIX.length + 1));
    return bytes.length ? toHex(bytes) : '';
  } catch {
    return '';
  }
}

// ---------------- Khung Bluetooth ----------------

/** BleHelper.doFrags */
export function bleFragments(bytes, payload = BLE_FRAG_PAYLOAD) {
  const data = Array.from(bytes);
  const frags = [];
  let seq = 1;
  while (data.length > payload) {
    frags.push([seq, 0, payload, ...data.splice(0, payload)]);
    seq++;
  }
  if (data.length > 0) frags.push([seq, 0, data.length, ...data]);
  for (const f of frags) f[1] = frags.length;
  return frags;
}

/** Ghép các gói notify (closure nhận dữ liệu trong BleHelper._doConnect) */
export class BleReassembler {
  constructor() { this.buf = []; this.expect = 1; }
  /** @returns {number[]|null} dữ liệu hoàn chỉnh khi nhận đủ gói cuối */
  push(packet) {
    const p = Array.from(packet || []);
    if (p.length < 3) return null;
    const [seq, total, len] = p;
    if (seq < 1 || seq > total) return null;
    if (seq === 1) { this.buf = []; this.expect = 1; }
    if (seq !== this.expect) { this.buf = []; this.expect = 1; return null; }
    this.buf.push(...p.slice(3, 3 + len));
    this.expect++;
    if (seq === total) {
      const out = this.buf;
      this.buf = []; this.expect = 1;
      return out;
    }
    return null;
  }
}

// ---------------- Phiên làm việc với 1 DTU ----------------

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * transport: { send(text: string): Promise<boolean>, onText(cb), close() }
 *   - send nhận chuỗi base64 đã mã hóa (gửi dạng mã ASCII)
 *   - onText(cb) gọi cb(chuỗi nhận được)
 */
export class DtuSession {
  constructor(transport, dtuId, { log = () => {} } = {}) {
    this.transport = transport;
    this.log = log;
    this.setDtuId(dtuId);
    this._waitCid = null;
    this._reply = null;
    this.onBeacon = null;
    this._unsub = transport.onText(text => this._didReceive(text));
  }

  setDtuId(dtuId) {
    this.dtuId = String(dtuId || '').trim();
    this.aesKey = this.dtuId ? dtuAesKey(this.dtuId) : null;
  }

  _didReceive(text) {
    // WiFiConfig._isIndicate: thử đọc JSON chữ thường (gói chào của DTU trên SoftAP)
    try {
      const plain = JSON.parse(text);
      if (plain && plain.CID === BEACON_CID) {
        if (plain.DTUID && !this.dtuId) this.setDtuId(String(plain.DTUID));
        if (this.onBeacon) this.onBeacon(plain);
        return;
      }
    } catch { /* không phải JSON chữ thường -> giải mã */ }
    if (!this.aesKey) return;
    let msg;
    try {
      msg = JSON.parse(decryptCommand(text, this.aesKey));
    } catch (e) {
      this.log('Không giải mã được gói nhận: ' + e.message);
      return;
    }
    this.log('nhận: ' + JSON.stringify(msg));
    if (msg && msg.CID === this._waitCid) this._reply = msg;
  }

  /** WiFiConfig._doSendAndWait: thử (retries + 1) lần, mỗi lần chờ timeout + 100 ms */
  async request(cmd, payload, { timeout, retries } = {}) {
    if (!this.aesKey) throw new Error('Chưa có mã DTU (DTUID) để tạo khóa mã hóa.');
    const body = payload === undefined ? { CID: cmd.cid } : { CID: cmd.cid, PL: payload };
    const json = JSON.stringify(body);
    this.log('gửi: ' + json.replace(/("Key"|"BleKey"|"ApKey"):"[^"]*"/g, '$1:"***"'));
    const text = encryptCommand(json, this.aesKey);
    const wait = (timeout ?? cmd.timeout ?? 3000) + 100;
    const tries = Math.max(0, retries ?? cmd.retries ?? 3);
    for (let n = tries; n >= 0; n--) {
      this._reply = null;
      this._waitCid = cmd.reply;
      await this.transport.send(text);
      for (let t = 0; t < wait; t += 100) {
        await sleep(100);
        if (this._reply) {
          const r = this._reply;
          this._reply = null;
          this._waitCid = null;
          return r;
        }
      }
    }
    this._waitCid = null;
    return null;
  }

  close() {
    if (this._unsub) this._unsub();
    this.transport.close?.();
  }

  // ---------- Các lệnh như app gốc ----------

  async getVersion() { return (await this.request(CMD.GET_VERSION))?.PL ?? null; }

  /** doGetSSIDList: PL = [{SSID, Secu}] */
  async getSsidList() {
    const r = await this.request(CMD.GET_SSID_LIST);
    if (!r) return null;
    const list = Array.isArray(r.PL) ? r.PL : [];
    const seen = new Set();
    return list
      .map(x => ({ ssid: String(x?.SSID ?? ''), secu: x?.Secu ?? null }))
      .filter(x => x.ssid && !seen.has(x.ssid) && seen.add(x.ssid));
  }

  /** doSetWiFiConfig: {"CID":30005,"PL":{"SSID":..,"Key":..}} -> RC == 0 */
  async setWifiConfig(ssid, key) {
    const r = await this.request(CMD.SET_CONFIG, { SSID: ssid, Key: key });
    return !!r && Number(r.RC) === 0;
  }

  /** doGetWiFiDiagnose: PL = {SSID, WConn, RSSI, R, HSConn, SConn, ...} */
  async wifiDiagnose() { return (await this.request(CMD.WIFI_DIAGNOSE))?.PL ?? null; }
  async netDiagnose() { return (await this.request(CMD.NET_DIAGNOSE))?.PL ?? null; }
  async getWifiConfig() { return (await this.request(CMD.GET_WIFI_CONFIG))?.PL ?? null; }
  async getNetConfig() { return (await this.request(CMD.GET_NET_CONFIG))?.PL ?? null; }

  /** doCheckBleKeyEnable: null = không trả lời, true = máy có đặt mật khẩu Bluetooth */
  async checkBleKeyEnabled() {
    const r = await this.request(CMD.CHECK_BLE_KEY_EN);
    if (!r) return null;
    if (Number(r.RC) !== 0) return false;
    return Number(r.PL?.BleKeyEn) === 1;
  }

  /** doVerifyBleKey: {"CID":30050,"PL":{"BleKey":..}} -> RC == 0 */
  async verifyBleKey(key) {
    const r = await this.request(CMD.VERIFY_BLE_KEY, { BleKey: key });
    return !!r && Number(r.RC) === 0;
  }
}
