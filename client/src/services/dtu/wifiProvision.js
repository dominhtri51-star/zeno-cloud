/**
 * Luồng cấu hình Wi-Fi cho DTU — theo WiFiConfig.streamWiFiConfig của app Sun Wise:
 *
 *  1. Gửi SSID + mật khẩu (CID 30005). Không thành công thì 5 giây sau gửi lại, tối đa 18 giây.
 *  2. Chờ 5 giây cho DTU khởi động lại Wi-Fi.
 *  3. Cứ 2 giây hỏi chẩn đoán Wi-Fi (CID 30020), tối đa 90 giây:
 *       - SSID trên máy khác SSID vừa gửi  -> gửi lại cấu hình
 *       - WConn = 1                       -> đã vào router (kèm RSSI)
 *       - WConn != 1 và có R              -> báo lý do; R = 2 (không thấy SSID) hoặc 4 (lỗi router) thì dừng
 *       - HSConn = 1 quá 5 giây            -> đã vào mạng nhưng chưa lên máy chủ (dừng, báo 802)
 *       - SConn = 1                       -> đã kết nối máy chủ: THÀNH CÔNG
 */
import { WIFI_REASON } from './dtuProtocol.js';

export const STEP = {
  SENDING: 'sending',          // đang gửi cấu hình
  SENT: 'sent',                // DTU đã nhận cấu hình (step 1 / 200)
  ROUTER_WAIT: 'router_wait',  // đang chờ vào router (step 2 / R)
  ROUTER_OK: 'router_ok',      // đã vào router (step 3 / 600)
  SERVER_OK: 'server_ok',      // đã lên máy chủ (step 4 / 800) => thành công
  FAILED: 'failed',
  CANCELLED: 'cancelled',
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const isOne = v => Number(v) === 1;

/**
 * @param {import('./dtuProtocol.js').DtuSession} session
 * @param {{ssid:string, key:string, onProgress?:(p:object)=>void, signal?:{cancelled:boolean},
 *          timing?: {sendWindow?:number, sendRetryDelay?:number, settle?:number, loop?:number, poll?:number, hsHold?:number}}} opt
 * @returns {Promise<{ok:boolean, code:number, message:string, rssi?:number, diag?:object}>}
 */
export async function provisionWifi(session, { ssid, key, onProgress = () => {}, signal = { cancelled: false }, timing = {} }) {
  const T = { sendWindow: 18000, sendRetryDelay: 5000, settle: 5000, loop: 90000, poll: 2000, hsHold: 30000, ...timing };
  const emit = (step, extra = {}) => onProgress({ step, ...extra });
  const cancelled = () => !!signal.cancelled;
  const done = (ok, code, message, extra = {}) => {
    emit(ok ? STEP.SERVER_OK : (code === 999 ? STEP.CANCELLED : STEP.FAILED), { code, message, ...extra });
    return { ok, code, message, ...extra };
  };

  // _doSendWiFiConfig
  const sendConfig = async () => {
    const t0 = Date.now();
    while (!cancelled()) {
      if (await session.setWifiConfig(ssid, key)) return true;
      if (Date.now() - t0 > T.sendWindow) return false;
      await sleep(T.sendRetryDelay);
    }
    return false;
  };

  emit(STEP.SENDING, { message: 'Đang gửi tên mạng và mật khẩu Wi-Fi tới datalogger…' });
  const sent = await sendConfig();
  if (cancelled()) return done(false, 999, 'Đã hủy.');
  if (!sent) return done(false, -2, 'Datalogger không phản hồi lệnh cấu hình. Hãy để điện thoại sát datalogger và thử lại.');

  emit(STEP.SENT, { code: 200, message: 'Datalogger đã nhận cấu hình, đang kết nối router…' });
  await sleep(T.settle);

  const t0 = Date.now();
  let rssi = null;
  let hsSince = null;
  let lastDiag = null;
  while (Date.now() - t0 < T.loop) {
    if (cancelled()) return done(false, 999, 'Đã hủy.');
    const d = await session.wifiDiagnose();
    if (d) {
      lastDiag = d;
      if (d.SSID !== undefined && String(d.SSID) !== String(ssid)) {
        // Máy chưa nhận đúng SSID -> gửi lại
        await sendConfig();
        await sleep(T.poll);
        continue;
      }
      if (isOne(d.WConn)) {
        const r = d.RSSI !== undefined ? parseInt(String(d.RSSI), 10) : NaN;
        if (!Number.isNaN(r)) rssi = r;
        emit(STEP.ROUTER_OK, { code: 600, rssi, message: 'Datalogger đã vào được router' + (rssi !== null ? ` (RSSI ${rssi} dBm)` : '') + ', đang kết nối máy chủ…' });
      } else if (d.R !== undefined && d.R !== null) {
        const reason = Number(d.R);
        emit(STEP.ROUTER_WAIT, { code: reason, message: WIFI_REASON[reason] || `Đang kết nối router (mã ${reason})…` });
        if (reason === 2 || reason === 4) {
          return done(false, reason, WIFI_REASON[reason], { diag: d });
        }
      }
      if (isOne(d.HSConn)) {
        if (hsSince === null) hsSince = Date.now();
        else if (Date.now() - hsSince > T.hsHold && !isOne(d.SConn)) {
          return done(false, 802, 'Datalogger đã vào mạng nhà bạn. Máy chủ Sun Wise chưa xác nhận — thường vài phút sau máy sẽ online. Bạn có thể liên kết thiết bị ngay.', { rssi, diag: d });
        }
      }
      if (isOne(d.SConn)) {
        return done(true, 800, 'Cấu hình thành công. Datalogger đã kết nối máy chủ.', { rssi, diag: d });
      }
    }
    await sleep(T.poll);
  }
  if (lastDiag && isOne(lastDiag.WConn)) {
    return done(false, 802, 'Datalogger đã vào router nhưng sau 90 giây vẫn chưa kết nối máy chủ. Kiểm tra router có Internet.', { rssi, diag: lastDiag });
  }
  return done(false, 804, 'Hết thời gian chờ. Datalogger chưa vào được router — kiểm tra tên mạng, mật khẩu và mạng 2.4 GHz.', { diag: lastDiag });
}
