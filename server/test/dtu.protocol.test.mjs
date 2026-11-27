// Kiểm tra giao thức cấu hình Wi-Fi datalogger (giống app Sun Wise) với một DTU giả lập
import test from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import * as C from '../../client/src/services/dtu/dtuCrypto.js';
import {
  DtuSession, bleFragments, BleReassembler, dtuIdFromBleName, CMD
} from '../../client/src/services/dtu/dtuProtocol.js';
import { provisionWifi, STEP } from '../../client/src/services/dtu/wifiProvision.js';
import {
  connectVirtualDtu,
  VIRTUAL_DTU_DEVICE,
  VIRTUAL_PROVISION_TIMING
} from '../../client/src/services/dtu/dtuVirtualSim.js';

const DTU = '12345678901234567890';

test('Mã hóa khớp OpenSSL: AES-128-CBC, key = iv = MD5(DTUID+"SEC_"), đệm byte 0', () => {
  const key = crypto.createHash('md5').update(DTU + 'SEC_').digest();
  assert.equal(C.toHex(C.dtuAesKey(DTU)), key.toString('hex'));
  for (const s of ['{"CID":30003}', '0123456789abcdef', '{"CID":30005,"PL":{"SSID":"Nhà Tôi 2.4G","Key":"matkhau123"}}']) {
    const pt = Buffer.from(C.zeroPad(C.utf8Encode(s)));
    assert.equal(pt.length % 16, 0);
    assert.ok(pt.length > Buffer.byteLength(s), 'luôn thêm ít nhất 1 byte 0');
    const c = crypto.createCipheriv('aes-128-cbc', key, key); c.setAutoPadding(false);
    const ref = Buffer.concat([c.update(pt), c.final()]).toString('base64');
    assert.equal(C.encryptCommand(s, C.dtuAesKey(DTU)), ref);
    assert.equal(C.decryptCommand(ref, C.dtuAesKey(DTU)), s);
  }
});

test('Tên Bluetooth SSL_+base64(BCD) -> DTUID', () => {
  const name = 'SSL_0' + Buffer.from(DTU, 'hex').toString('base64');
  assert.equal(dtuIdFromBleName(name), DTU);
  assert.equal(dtuIdFromBleName('Galaxy Buds'), '');
});

test('Chia gói BLE 18 byte, đầu [thứ tự, tổng, độ dài], ghép lại đúng', () => {
  const data = Array.from({ length: 50 }, (_, i) => i + 1);
  const frags = bleFragments(data);
  assert.deepEqual(frags.map(f => f.slice(0, 3)), [[1, 3, 18], [2, 3, 18], [3, 3, 14]]);
  assert.ok(frags.every(f => f.length <= 21));
  const r = new BleReassembler();
  assert.equal(r.push(frags[0]), null);
  assert.equal(r.push(frags[1]), null);
  assert.deepEqual(r.push(frags[2]), data);
  assert.deepEqual(bleFragments([7, 8]), [[1, 1, 2, 7, 8]]);
  assert.equal(bleFragments(Array(18).fill(1)).length, 1, 'đúng 18 byte vẫn 1 gói');
});

/** DTU giả lập: nhận chuỗi base64 mã hóa, trả lời CID+1 */
function fakeDtu({ diagSeq = [], ssids = [{ SSID: 'NhaToi', Secu: 3 }], bleKeyEn = 0, bleKey = 'abcd1234', ignoreFirst = 0 }) {
  const key = C.dtuAesKey(DTU);
  const listeners = new Set();
  const received = [];
  let ignored = 0;
  let diagIdx = 0;
  let configuredSsid = null;
  const reply = (obj) => setTimeout(() => {
    const text = C.encryptCommand(JSON.stringify(obj), key);
    // đi qua đường BLE: chia gói rồi ghép lại như điện thoại
    const asm = new BleReassembler();
    let full = null;
    for (const f of bleFragments(Array.from(text, ch => ch.charCodeAt(0)))) full = asm.push(f) || full;
    listeners.forEach(cb => cb(String.fromCharCode(...full)));
  }, 5);
  return {
    received,
    transport: {
      async send(text) {
        let msg;
        try { msg = JSON.parse(C.decryptCommand(text, key)); } catch { return true; } // sai khóa: DTU bỏ qua
        received.push(msg);
        if (ignored < ignoreFirst) { ignored++; return true; }
        switch (msg.CID) {
          case 30017: reply({ CID: 30018, RC: 0, PL: { BleKeyEn: bleKeyEn } }); break;
          case 30050: reply({ CID: 30051, RC: msg.PL.BleKey === bleKey ? 0 : 1 }); break;
          case 30003: reply({ CID: 30004, RC: 0, PL: ssids }); break;
          case 30005: configuredSsid = msg.PL.SSID; reply({ CID: 30006, RC: 0 }); break;
          case 30020: {
            const d = diagSeq[Math.min(diagIdx++, diagSeq.length - 1)] || {};
            reply({ CID: 30021, RC: 0, PL: { SSID: configuredSsid, ...d } });
            break;
          }
          default: reply({ CID: msg.CID + 1, RC: 0, PL: {} });
        }
        return true;
      },
      onText(cb) { listeners.add(cb); return () => listeners.delete(cb); },
      close() {}
    }
  };
}

const FAST = { sendWindow: 200, sendRetryDelay: 10, settle: 10, loop: 3000, poll: 10, hsHold: 50 };
const fastCmd = (s) => { for (const k of Object.keys(CMD)) CMD[k].timeout = 150; return s; };

test('Lệnh đúng định dạng app gốc, mật khẩu Bluetooth, danh sách SSID', async () => {
  fastCmd();
  const dtu = fakeDtu({ bleKeyEn: 1 });
  const s = new DtuSession(dtu.transport, DTU);
  assert.equal(await s.checkBleKeyEnabled(), true);
  assert.equal(await s.verifyBleKey('sai12345'), false);
  assert.equal(await s.verifyBleKey('abcd1234'), true);
  assert.deepEqual(await s.getSsidList(), [{ ssid: 'NhaToi', secu: 3 }]);
  assert.equal(await s.setWifiConfig('NhaToi', 'pw123456'), true);
  assert.deepEqual(dtu.received.map(m => m.CID), [30017, 30050, 30050, 30003, 30005]);
  assert.deepEqual(dtu.received[4], { CID: 30005, PL: { SSID: 'NhaToi', Key: 'pw123456' } });
  assert.deepEqual(dtu.received[3], { CID: 30003 }, 'lệnh không có PL thì không gửi PL');
});

test('Thử lại khi DTU không trả lời lần đầu', async () => {
  fastCmd();
  const dtu = fakeDtu({ ignoreFirst: 2 });
  const s = new DtuSession(dtu.transport, DTU);
  assert.equal(await s.setWifiConfig('A', '12345678'), true);
  assert.equal(dtu.received.length, 3);
});

test('Luồng cấu hình: vào router -> lên máy chủ = thành công', async () => {
  fastCmd();
  const dtu = fakeDtu({ diagSeq: [{ WConn: 0, R: 1 }, { WConn: 1, RSSI: '-52' }, { WConn: 1, RSSI: '-50', HSConn: 1 }, { WConn: 1, RSSI: '-50', HSConn: 1, SConn: 1 }] });
  const s = new DtuSession(dtu.transport, DTU);
  const steps = [];
  const r = await provisionWifi(s, { ssid: 'NhaToi', key: '12345678', timing: FAST, onProgress: p => steps.push(p.step) });
  assert.equal(r.ok, true);
  assert.equal(r.code, 800);
  assert.equal(r.rssi, -50);
  assert.deepEqual([...new Set(steps)], [STEP.SENDING, STEP.SENT, STEP.ROUTER_WAIT, STEP.ROUTER_OK, STEP.SERVER_OK]);
});

test('Luồng cấu hình: không thấy SSID (R=2) thì dừng và báo lỗi', async () => {
  fastCmd();
  const dtu = fakeDtu({ diagSeq: [{ WConn: 0, R: 1 }, { WConn: 0, R: 2 }] });
  const s = new DtuSession(dtu.transport, DTU);
  const r = await provisionWifi(s, { ssid: 'X', key: '12345678', timing: FAST });
  assert.equal(r.ok, false);
  assert.equal(r.code, 2);
  assert.match(r.message, /Không tìm thấy/);
});

test('Sai DTUID -> không giải mã được -> báo DTU không phản hồi', async () => {
  fastCmd();
  const dtu = fakeDtu({});
  const s = new DtuSession(dtu.transport, '99999999999999999999');
  assert.equal(await s.checkBleKeyEnabled(), null);
  assert.equal(dtu.received.length, 0);
});

test('Tên Wi-Fi tiếng Việt UTF-8 đa byte & mật khẩu 63 ký tự đặc biệt qua gói BLE 18B', async () => {
  fastCmd();
  const dtu = fakeDtu({});
  const s = new DtuSession(dtu.transport, DTU);
  const vnSsid = 'Điện Mặt Trời Nhà Phố 2.4GHz';
  const maxPass = 'Zeno!@#$%^&*()_+-=1234567890AbCdEfGhIjKlMnOpQrStUvWxYz123456789';
  assert.equal(maxPass.length, 63);
  assert.equal(await s.setWifiConfig(vnSsid, maxPass), true);
  assert.deepEqual(dtu.received[0], {
    CID: 30005,
    PL: { SSID: vnSsid, Key: maxPass }
  });
});

test('BleReassembler chịu được gói hỏng, gói rỗng và tự reset khi bắt đầu luồng mới (seq=1)', () => {
  const r = new BleReassembler();
  // Gói quá ngắn (< 3 byte header) hoặc sai độ dài -> bỏ qua an toàn
  assert.equal(r.push([]), null);
  assert.equal(r.push([1, 2]), null);
  // Đang nhận dở gói 1/2 của luồng cũ (bị rớt gói 2/2 trên sóng BLE)
  assert.equal(r.push([1, 2, 3, 10, 20, 30]), null);
  // Luồng mới bắt đầu lại từ seq=1 -> tự reset và ghép đúng luồng mới
  const payload = Array.from({ length: 40 }, (_, i) => (i * 7) & 0xff);
  const frags = bleFragments(payload);
  assert.equal(frags.length, 3);
  assert.equal(r.push(frags[0]), null);
  assert.equal(r.push(frags[1]), null);
  assert.deepEqual(r.push(frags[2]), payload);
});

test('Luồng cấu hình: lỗi cấp IP router (R=4) dừng ngay lập tức', async () => {
  fastCmd();
  const dtu = fakeDtu({ diagSeq: [{ WConn: 0, R: 4 }] });
  const s = new DtuSession(dtu.transport, DTU);
  const r = await provisionWifi(s, { ssid: 'NhaToi', key: '12345678', timing: FAST });
  assert.equal(r.ok, false);
  assert.equal(r.code, 4);
});

test('Luồng cấu hình: người dùng bấm Hủy (signal.cancelled=true) trả về mã 999', async () => {
  fastCmd();
  const dtu = fakeDtu({ diagSeq: [{ WConn: 0, R: 1 }] });
  const s = new DtuSession(dtu.transport, DTU);
  const sig = { cancelled: false };
  setTimeout(() => { sig.cancelled = true; }, 35);
  const r = await provisionWifi(s, { ssid: 'NhaToi', key: '12345678', signal: sig, timing: FAST });
  assert.equal(r.ok, false);
  assert.equal(r.code, 999);
});

test('Virtual DTU Simulator (SSL_DEMO_8801) chạy trọn vẹn AES-128 + BLE 18B từ đầu đến cuối', async () => {
  fastCmd();
  const transport = connectVirtualDtu();
  const s = new DtuSession(transport, VIRTUAL_DTU_DEVICE.dtuId);
  assert.equal(await s.checkBleKeyEnabled(), false);
  const ssids = await s.getSsidList();
  assert.ok(Array.isArray(ssids) && ssids.length >= 3);
  assert.equal(ssids[0].ssid, 'Solar_Home_2.4G');

  const res = await provisionWifi(s, {
    ssid: ssids[0].ssid,
    key: 'zeno12345678',
    timing: { ...VIRTUAL_PROVISION_TIMING, settle: 30, poll: 30 }
  });
  assert.equal(res.ok, true);
  assert.equal(res.code, 800);
  await transport.close();
});
