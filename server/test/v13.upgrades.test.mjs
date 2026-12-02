import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { dtuIdFromBleName } from '../../client/src/services/dtu/dtuProtocol.js';
import { diagnoseSolarAlarm } from '../../client/src/utils/alarmDiagnostics.js';
import { TOU_ROWS, allSpecKeys } from '../../client/src/components/inverterSettingsSpec.js';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Tách riêng hàm extractSerialFromScan không phụ thuộc JSX để kiểm thử các mẫu tem QR thực tế
function extractSerialFromScanPure(rawText) {
  if (!rawText) return '';
  const text = String(rawText).trim();
  if (!text) return '';
  if (text.startsWith('SSL_')) {
    const decoded = dtuIdFromBleName(text);
    if (decoded) return decoded;
  }
  const twentyDigits = text.match(/(?:^|\D)(\d{20})(?:\D|$)/);
  if (twentyDigits && twentyDigits[1]) return twentyDigits[1];
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const obj = JSON.parse(text);
      const c = obj.DTUID || obj.dtuId || obj.dtuid || obj.sn || obj.SN || obj.serial || obj.id;
      if (c) return String(c).trim();
    } catch {}
  }
  if (/^https?:\/\//i.test(text) || text.includes('=')) {
    try {
      const qIndex = text.indexOf('?');
      const params = new URLSearchParams(qIndex >= 0 ? text.slice(qIndex + 1) : text);
      for (const k of ['dtuid', 'dtuId', 'DTUID', 'dtu', 'sn', 'SN', 'serial', 'deviceSn', 'id']) {
        const val = params.get(k);
        if (val && /^[A-Za-z0-9_-]{8,32}$/.test(val.trim())) return val.trim();
      }
    } catch {}
  }
  const labeled = text.match(/(?:DTU(?:ID)?|SN|SERIAL|ID)\s*[:=#-]?\s*([A-Za-z0-9]{8,32})/i);
  if (labeled && labeled[1]) return labeled[1].trim();
  const clean = text.replace(/\s+/g, '');
  if (/^[A-Za-z0-9_-]{8,32}$/.test(clean)) return clean;
  return '';
}

function calcEvnResidentialBillPure(monthlyKwh) {
  const tiers = [
    { limit: 50, price: 1984 },
    { limit: 50, price: 2050 },
    { limit: 100, price: 2380 },
    { limit: 100, price: 2998 },
    { limit: 100, price: 3350 },
    { limit: Infinity, price: 3460 }
  ];
  let rem = Math.max(0, Number(monthlyKwh) || 0);
  let totalPreVat = 0;
  for (const t of tiers) {
    if (rem <= 0) break;
    const used = Math.min(rem, t.limit);
    totalPreVat += used * t.price;
    rem -= used;
  }
  return Math.round(totalPreVat * 1.08);
}

test('QR Serial Parser: đọc đúng mã DTU 20 chữ số, URL, JSON và nhãn SN', () => {
  assert.equal(extractSerialFromScanPure('96796956562056303625'), '96796956562056303625');
  assert.equal(
    extractSerialFromScanPure('https://app.siseli.com/bind?dtuid=96796956562056303625&ver=2'),
    '96796956562056303625'
  );
  assert.equal(
    extractSerialFromScanPure('{"DTUID":"12345678901234567890","model":"WIFI"}'),
    '12345678901234567890'
  );
  assert.equal(extractSerialFromScanPure('SN: ZN5000HYB2026'), 'ZN5000HYB2026');
});

test('EVN 6-Tier Tariff: tính chính xác hóa đơn bậc thang có VAT 8%', () => {
  // 50 kWh bậc 1: 50 * 1984 * 1.08 = 107,136 đ
  assert.equal(calcEvnResidentialBillPure(50), 107136);
  // Cắt 200 kWh từ mức 500 kWh xuống 300 kWh tiết kiệm đúng phần Bậc 5 (100*3350) + Bậc 6 (100*3460) * 1.08 = 735,480 đ
  const saved = calcEvnResidentialBillPure(500) - calcEvnResidentialBillPure(300);
  assert.equal(saved, Math.round((100 * 3350 + 100 * 3460) * 1.08));
});

test('Vietnamese Solar Alarm Diagnostics: phân loại đúng Lưới EVN, BMS và Quá nhiệt', () => {
  const gridDiag = diagnoseSolarAlarm({ title: 'Grid Overvoltage', message: 'Điện áp lưới vượt 255V' });
  assert.match(gridDiag.category, /Lưới Điện AC/);
  assert.equal(gridDiag.steps.length, 3);

  const bmsDiag = diagnoseSolarAlarm({ title: 'BMS Cell Imbalance', message: 'Lệch áp cell pin Lithium' });
  assert.match(bmsDiag.category, /BMS/);
});

test('Public Account Deletion API: lưu bền vững mã theo dõi ZENO-DEL vào kho lưu trữ', async () => {
  const publicRouter = require('../src/routes/public.js');
  const postLayer = publicRouter.stack.find(
    (l) => l.route?.path === '/request-delete-account' && l.route?.methods?.post
  );
  assert.ok(postLayer, 'Phải có route POST /request-delete-account');

  let statusCode = 200;
  let jsonBody = null;
  const req = {
    body: { identifier: 'playstore.test@zenosolar.vn', reason: 'Automated test' },
    headers: {},
    ip: '127.0.0.1'
  };
  const res = {
    status(c) {
      statusCode = c;
      return this;
    },
    json(obj) {
      jsonBody = obj;
      return this;
    }
  };

  await postLayer.route.stack[0].handle(req, res);
  assert.equal(statusCode, 200);
  assert.equal(jsonBody.success, true);
  assert.match(jsonBody.requestCode, /^ZENO-DEL-\d{8}-[0-9A-F]{6}$/);

  // Dọn bản ghi kiểm thử vừa thêm vào file deletion_requests.json
  const reqFile = path.join(__dirname, '../data/deletion_requests.json');
  if (fs.existsSync(reqFile)) {
    const arr = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
    const cleaned = arr.filter((x) => x.requestCode !== jsonBody.requestCode);
    if (cleaned.length === 0) fs.unlinkSync(reqFile);
    else fs.writeFileSync(reqFile, JSON.stringify(cleaned, null, 2), 'utf8');
  }
});

test('TOU 6-Slot Specification: đủ 6 khung giờ TIME1..TIME6 và khóa đồng bộ allSpecKeys', () => {
  assert.equal(TOU_ROWS.length, 6);
  const keys = allSpecKeys();
  assert.ok(keys.has('TOUEnable'));
  assert.ok(keys.has('TIME6BeginTime'));
  assert.ok(keys.has('GridChargingPeriod6Enable'));
  assert.ok(keys.has('BatteryDischargingPeriod6Enable'));
});

test('Push Notification Service: đăng ký thiết bị, lưu tùy chọn và gửi thông báo kiểm thử an toàn', async () => {
  const pushSvc = require('../src/services/pushNotificationService.js');
  const reg = await pushSvc.registerDevice('unit_test_push_user', {
    platform: 'android',
    token: 'fcm_mock_token_123456',
    prefs: { gridOutage: true, lowBattery: false }
  });
  assert.equal(reg.account, 'unit_test_push_user');
  assert.equal(reg.prefs.gridOutage, true);
  assert.equal(reg.prefs.lowBattery, false);
  assert.ok(reg.deviceCount >= 1);

  const upd = await pushSvc.updatePreferences('unit_test_push_user', { lowBattery: true });
  assert.equal(upd.prefs.lowBattery, true);

  const disp = await pushSvc.dispatchToAccount('unit_test_push_user', {
    title: 'Test Alert',
    body: 'Grid outage simulated'
  });
  assert.equal(disp.notification.title, 'Test Alert');

  // Dọn dữ liệu kiểm thử cục bộ
  const pushFile = path.join(__dirname, '../data/push_subscriptions.json');
  if (fs.existsSync(pushFile)) {
    const store = JSON.parse(fs.readFileSync(pushFile, 'utf8'));
    if (store?.accounts?.unit_test_push_user) {
      delete store.accounts.unit_test_push_user;
      if (Object.keys(store.accounts).length === 0) fs.unlinkSync(pushFile);
      else fs.writeFileSync(pushFile, JSON.stringify(store, null, 2), 'utf8');
    }
  }
});

