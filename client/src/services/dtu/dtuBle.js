/**
 * Kênh Bluetooth LE tới DTU — giống BleHelper của app Sun Wise:
 *   service 0000fee7, ghi (có phản hồi) vào 0000fed5, bật notify 0000fed6,
 *   chia gói 18 byte có đầu [thứ tự, tổng, độ dài], gửi tuần tự từng gói.
 */
import { BleClient } from '@capacitor-community/bluetooth-le';
import { Capacitor } from '@capacitor/core';
import {
  BLE_SERVICE, BLE_WRITE_CHAR, BLE_NOTIFY_CHAR, BLE_NAME_PREFIX,
  bleFragments, BleReassembler, dtuIdFromBleName
} from './dtuProtocol.js';

let initialized = false;
async function ensureInit() {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Cấu hình Wi-Fi qua Bluetooth chỉ chạy trên app Zeno cài trên điện thoại (Android/iOS).');
  }
  if (!initialized) {
    await BleClient.initialize({ androidNeverForLocation: false });
    initialized = true;
  }
  if (!(await BleClient.isEnabled())) {
    try { await BleClient.requestEnable(); } catch { /* người dùng từ chối */ }
    if (!(await BleClient.isEnabled())) throw new Error('Bluetooth đang tắt. Hãy bật Bluetooth rồi thử lại.');
  }
}

/**
 * Quét datalogger. Datalogger Sun Wise phát tên "SSL_" + base64(DTUID).
 * @param {(dev:{deviceId:string,name:string,rssi:number,dtuId:string,isDtu:boolean})=>void} onFound
 * @returns {Promise<() => Promise<void>>} hàm dừng quét
 */
export async function scanDtus(onFound, { durationMs = 15000, onDone } = {}) {
  await ensureInit();
  const seen = new Map();
  await BleClient.requestLEScan({ allowDuplicates: true }, (result) => {
    const deviceId = result.device?.deviceId;
    if (!deviceId) return;
    const name = result.localName || result.device?.name || '';
    const dtuId = dtuIdFromBleName(name);
    const dev = { deviceId, name, rssi: result.rssi ?? -100, dtuId, isDtu: name.startsWith(BLE_NAME_PREFIX) };
    const prev = seen.get(deviceId);
    if (prev && prev.name === dev.name && Math.abs((prev.rssi ?? 0) - dev.rssi) < 6) return;
    seen.set(deviceId, dev);
    onFound(dev);
  });
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    try { await BleClient.stopLEScan(); } catch { /* bỏ qua */ }
    onDone?.();
  };
  const timer = setTimeout(stop, durationMs);
  return stop;
}

/**
 * Kết nối và tạo transport cho DtuSession.
 * @returns {Promise<{send:(text:string)=>Promise<boolean>, onText:(cb)=>()=>void, close:()=>Promise<void>, deviceId:string}>}
 */
export async function connectDtu(deviceId, { onDisconnect, log = () => {} } = {}) {
  await ensureInit();
  try { await BleClient.stopLEScan(); } catch { /* bỏ qua */ }
  await BleClient.connect(deviceId, () => onDisconnect?.(), { timeout: 20000 });

  const services = await BleClient.getServices(deviceId);
  const svc = services.find(s => s.uuid.toLowerCase() === BLE_SERVICE);
  const charOf = uuid => svc?.characteristics?.find(c => c.uuid.toLowerCase() === uuid);
  const has = uuid => !!charOf(uuid);
  if (!svc || !has(BLE_WRITE_CHAR) || !has(BLE_NOTIFY_CHAR)) {
    await BleClient.disconnect(deviceId).catch(() => {});
    throw new Error('Thiết bị này không có dịch vụ cấu hình của datalogger Sun Wise (FEE7/FED5/FED6).');
  }

  const wc = charOf(BLE_WRITE_CHAR), nc = charOf(BLE_NOTIFY_CHAR);
  const props = c => Object.entries(c?.properties || {}).filter(([, v]) => v).map(([k]) => k).join(',');
  log(`FED5: ${props(wc)} | FED6: ${props(nc)}`);
  // Sun Wise ghi "có phản hồi"; nếu đặc tính chỉ cho ghi không phản hồi thì dùng kiểu đó
  const noResp = !wc?.properties?.write && !!wc?.properties?.writeWithoutResponse;
  const hex = a => a.map(b => b.toString(16).padStart(2, '0')).join(' ');

  const listeners = new Set();
  const asm = new BleReassembler();
  await BleClient.startNotifications(deviceId, BLE_SERVICE, BLE_NOTIFY_CHAR, (view) => {
    const packet = Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    log(`BLE nhận ${packet.length}B: ${hex(packet.slice(0, 24))}${packet.length > 24 ? ' …' : ''}`);
    const full = asm.push(packet);
    if (full) {
      const text = String.fromCharCode(...full);
      listeners.forEach(cb => cb(text));
    }
  });

  let busy = Promise.resolve();
  const send = (text) => {
    // gửi tuần tự, không chồng lệnh (giống hàng đợi _schedulateTransformQueue)
    const job = busy.then(async () => {
      const bytes = Array.from(text, ch => ch.charCodeAt(0) & 0xff);
      const frags = bleFragments(bytes);
      for (const frag of frags) {
        const dv = new DataView(Uint8Array.from(frag).buffer);
        const ok = await Promise.race([
          (noResp ? BleClient.writeWithoutResponse(deviceId, BLE_SERVICE, BLE_WRITE_CHAR, dv) : BleClient.write(deviceId, BLE_SERVICE, BLE_WRITE_CHAR, dv))
            .then(() => true, (e) => { log('Lỗi ghi BLE: ' + e.message); return false; }),
          new Promise(r => setTimeout(() => { log('Ghi BLE quá 3 giây không phản hồi'); r(false); }, 3000))
        ]);
        if (!ok) return false;
      }
      log(`BLE đã ghi ${frags.length} gói (${bytes.length}B)${noResp ? ' [không phản hồi]' : ''}`);
      return true;
    });
    busy = job.catch(() => false);
    return job;
  };

  return {
    deviceId,
    send,
    onText(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async close() {
      listeners.clear();
      try { await BleClient.stopNotifications(deviceId, BLE_SERVICE, BLE_NOTIFY_CHAR); } catch { /* bỏ qua */ }
      try { await BleClient.disconnect(deviceId); } catch { /* bỏ qua */ }
    }
  };
}

export const isBleAvailable = () => Capacitor.isNativePlatform();
