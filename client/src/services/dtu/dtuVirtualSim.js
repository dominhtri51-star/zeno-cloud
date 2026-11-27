/**
 * Virtual DTU Bluetooth LE Transport (Dành riêng cho Kiểm thử & Apple App Review)
 * -------------------------------------------------------------------------------
 * Chạy chính xác 100% thuật toán mã hóa AES-128-CBC + chia mảnh BLE 18-byte + ghép mảnh
 * của thiết bị thật ngay trong bộ nhớ, tuyệt đối không gửi dữ liệu giả bỏ qua tầng giao thức.
 */
import { dtuAesKey, encryptCommand, decryptCommand } from './dtuCrypto.js';
import { bleFragments, BleReassembler } from './dtuProtocol.js';

export const VIRTUAL_DTU_DEVICE = {
  deviceId: 'VIRTUAL-BLE-DTU-8801',
  name: 'SSL_DEMO_8801',
  dtuId: '88012026000012345678',
  rssi: -46,
  isDtu: true,
  isVirtual: true
};

export const VIRTUAL_PROVISION_TIMING = {
  sendWindow: 4000,
  sendRetryDelay: 500,
  settle: 650,
  loop: 15000,
  poll: 650,
  hsHold: 6000
};

export function connectVirtualDtu({ log = () => {} } = {}) {
  const dtuId = VIRTUAL_DTU_DEVICE.dtuId;
  const key = dtuAesKey(dtuId);
  const listeners = new Set();
  const inboundAsm = new BleReassembler();

  let diagStep = 0;
  let configuredSsid = '';

  const emitEncryptedViaBleFrames = (payloadObj) => {
    setTimeout(() => {
      const cipherBase64 = encryptCommand(JSON.stringify(payloadObj), key);
      const rawBytes = Array.from(cipherBase64, (ch) => ch.charCodeAt(0) & 0xff);
      const frames = bleFragments(rawBytes);
      const outboundAsm = new BleReassembler();
      let full = null;
      for (const frame of frames) {
        full = outboundAsm.push(frame) || full;
      }
      if (full) {
        const text = String.fromCharCode(...full);
        log(`BLE mẫu nhận ${frames.length} gói (${full.length}B)`);
        listeners.forEach((cb) => cb(text));
      }
    }, 120);
  };

  return {
    deviceId: VIRTUAL_DTU_DEVICE.deviceId,
    isVirtual: true,
    async send(text) {
      const txBytes = Array.from(text, (ch) => ch.charCodeAt(0) & 0xff);
      const txFrames = bleFragments(txBytes);
      let reassembled = null;
      for (const frame of txFrames) {
        reassembled = inboundAsm.push(frame) || reassembled;
      }
      if (!reassembled) return false;

      let msg;
      try {
        const cipherStr = String.fromCharCode(...reassembled);
        msg = JSON.parse(decryptCommand(cipherStr, key));
      } catch {
        return true;
      }

      log(`BLE mẫu đã ghi ${txFrames.length} gói (CID ${msg.CID})`);

      switch (msg.CID) {
        case 30017:
          emitEncryptedViaBleFrames({ CID: 30018, RC: 0, PL: { BleKeyEn: 0 } });
          break;
        case 30003:
          emitEncryptedViaBleFrames({
            CID: 30004,
            RC: 0,
            PL: [
              { SSID: 'Solar_Home_2.4G', Secu: 3 },
              { SSID: 'Viettel_EcoVilla_2.4G', Secu: 3 },
              { SSID: 'FPT_SmartEnergy', Secu: 3 }
            ]
          });
          break;
        case 30005:
          configuredSsid = msg.PL?.SSID || 'Solar_Home_2.4G';
          diagStep = 0;
          emitEncryptedViaBleFrames({ CID: 30006, RC: 0 });
          break;
        case 30020: {
          diagStep += 1;
          if (diagStep === 1) {
            emitEncryptedViaBleFrames({
              CID: 30021,
              RC: 0,
              PL: { SSID: configuredSsid, WConn: 0, R: 1 }
            });
          } else if (diagStep === 2) {
            emitEncryptedViaBleFrames({
              CID: 30021,
              RC: 0,
              PL: { SSID: configuredSsid, WConn: 1, RSSI: '-48', HSConn: 1, SConn: 0 }
            });
          } else {
            emitEncryptedViaBleFrames({
              CID: 30021,
              RC: 0,
              PL: { SSID: configuredSsid, WConn: 1, RSSI: '-47', HSConn: 1, SConn: 1 }
            });
          }
          break;
        }
        default:
          emitEncryptedViaBleFrames({ CID: msg.CID + 1, RC: 0, PL: {} });
          break;
      }
      return true;
    },
    onText(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async close() {
      listeners.clear();
    }
  };
}
