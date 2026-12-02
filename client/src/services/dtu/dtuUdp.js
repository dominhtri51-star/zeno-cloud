/**
 * Kênh SoftAP (UDP) tới DTU — giống UdpHelper của app Sun Wise:
 *   điện thoại vào Wi-Fi do datalogger phát, nghe UDP cổng 58898,
 *   gửi lệnh (chuỗi base64 đã mã hóa) tới 10.10.100.254:58899.
 * Dùng plugin gốc "ZenoUdp" (android/app/src/main/java/com/zenosolar/app/ZenoUdpPlugin.java).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { SOFTAP_IP, UDP_LOCAL_PORT, UDP_REMOTE_PORT } from './dtuProtocol.js';

const ZenoUdp = registerPlugin('ZenoUdp');

export function isUdpAvailable() {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('ZenoUdp');
}

/** Thông tin mạng Wi-Fi điện thoại đang vào (để kiểm tra đã vào Wi-Fi của datalogger chưa) */
export async function getWifiInfo() {
  if (!isUdpAvailable()) return { onWifi: false, ip: '' };
  try { return await ZenoUdp.wifiInfo(); } catch { return { onWifi: false, ip: '' }; }
}

/**
 * @returns {Promise<{send:(text:string)=>Promise<boolean>, onText:(cb)=>()=>void, close:()=>Promise<void>}>}
 */
export async function openSoftApTransport({ host = SOFTAP_IP, log = () => {} } = {}) {
  if (!isUdpAvailable()) {
    throw new Error('Kênh SoftAP chỉ hỗ trợ trên ứng dụng Android Zeno Solar (hoặc hãy dùng Bluetooth).');
  }
  await ZenoUdp.start({ localPort: UDP_LOCAL_PORT });
  const listeners = new Set();
  let target = host;
  const handle = await ZenoUdp.addListener('message', (ev) => {
    const text = String(ev?.data ?? '');
    log(`UDP nhận từ ${ev?.host}:${ev?.port}`);
    // gói chào cho biết IP thật của datalogger
    try {
      const j = JSON.parse(text);
      if (j && j.CID === 30030 && ev?.host) target = ev.host;
    } catch { /* gói mã hóa */ }
    listeners.forEach(cb => cb(text));
  });
  return {
    async send(text) {
      try {
        await ZenoUdp.send({ host: target, port: UDP_REMOTE_PORT, data: text });
        return true;
      } catch (e) {
        log('Lỗi gửi UDP: ' + e.message);
        return false;
      }
    },
    onText(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    async close() {
      listeners.clear();
      try { await handle.remove(); } catch { /* bỏ qua */ }
      try { await ZenoUdp.stop(); } catch { /* bỏ qua */ }
    }
  };
}
