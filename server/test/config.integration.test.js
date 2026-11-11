// Kiểm tra luồng đọc/ghi cấu hình với Cloud giả lập (không gọi mạng thật)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const axios = require('axios');

// Cô lập file dữ liệu
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-'));
process.env.ZENO_TEST_DATA_DIR = tmp;

const CONFIG_LIST = {
  setOutputSourcePriority: { key: 'setOutputSourcePriority', value: 2, valueDisplay: 'SBU',
    options: [{ value: 0, label: 'USO' }, { value: 1, label: 'SUB' }, { value: 2, label: 'SBU' }] },
  StopDischargeSOC: { key: 'StopDischargeSOC', value: 20, min: 5, max: 90, unit: '%' },
  maxTotalChargeCurrentSetting: { key: 'maxTotalChargeCurrentSetting', value: 60 },
  CTRatio: { key: 'CTRatio', value: 2500 }
};
const writes = [];
axios.post = async (url, body) => {
  if (url.includes('/remote/device/configs/cache/get')) return { data: { code: 0, data: CONFIG_LIST } };
  if (url.includes('/remote/device/config/write')) {
    writes.push(body);
    if (!CONFIG_LIST[body.key]) return { data: { code: 70134, message: 'Config attribute not exists' } };
    return { data: { code: 0, message: 'ok' } };
  }
  return { data: { code: -1 } };
};
axios.get = async (url) => {
  if (url.includes('/remote/device/state/latest')) return { data: { code: 0, data: { time: '2026-10-03 10:00:00', fields: { UnderSOCr: { value: 10 } } } } };
  if (url.includes('/configs/cache/get')) return { data: { code: 0, data: CONFIG_LIST } };
  return { data: { code: -1 } };
};

const live = require('../src/services/liveCloud');
live.saveDeviceConfigs = () => {}; // không ghi file thật
live.saveSessions = () => {};
const sessionToken = require('../src/utils/sessionToken');
const RAW_TOKEN = sessionToken.issue('tech_tester', 2); // phiên có chữ ký của một Đại lý
// Đại lý đã đăng nhập Sun Wise => server có token Cloud của đại lý (không còn mượn token Master)
live.setUserCloudToken('tech_tester', 'CLOUDTOKEN_tech_tester_0123456789abcdef');
live.userTokensExpires['tech_tester'] = Date.now() + 3600e3;

test('Bảo mật: token giả / không chữ ký / JWT tự chế đều bị từ chối', async () => {
  assert.equal(live.getAccountFromToken('zeno_token_sungo.vn_1_1'), null);
  assert.equal(live.getAccountFromToken(RAW_TOKEN.slice(0, -2) + 'xx'), null);
  const fakeJwt = 'eyJhbGciOiJub25lIn0.' + Buffer.from(JSON.stringify({ account: 'sungo.vn' })).toString('base64') + '.x';
  assert.equal(live.getAccountFromToken(fakeJwt), null);
  assert.equal(live.getAccountFromToken(''), null);
  assert.equal(live.getAccountFromToken(RAW_TOKEN), 'tech_tester');
  await assert.rejects(() => live.getCurrentDeviceConfig('zeno_token_sungo.vn_1_1', 'DEV1'), /không hợp lệ/);
  const h = live.getHeaders('garbage-token');
  assert.equal(h['IOT-Token'], undefined, 'token lạ không được mượn token Master');
});

test('Đọc cấu hình: lấy từ danh sách cài đặt của máy, đúng nguồn', async () => {
  const res = await live.getCurrentDeviceConfig(RAW_TOKEN, 'DEV1');
  const d = res.data;
  assert.equal(d.configListAvailable, true);
  assert.equal(d.advanced.outputSourcePrioritySetting, '2');
  assert.equal(d.sources.outputSourcePrioritySetting, 'DEVICE');
  assert.equal(d.meta.outputSourcePrioritySetting.writeKey, 'setOutputSourcePriority');
  assert.equal(d.meta.outputSourcePrioritySetting.options.length, 3);
  assert.equal(d.advanced.UnderSOC, '10');
  assert.equal(d.sources.UnderSOC, 'DEVICE_STATE');
  assert.equal(d.sources.bulkChargingVoltageSetting, 'DEFAULT');
  assert.equal(d.meta.bulkChargingVoltageSetting.supported, false);
  assert.ok(Array.isArray(d.liveFields) && d.liveFields.some(f => f.key === 'UnderSOCr'), 'trả đủ khóa viễn trắc');
  assert.equal(d.quick.workMode, 'RAW:2', 'mã 2 trên máy này là SBU, không được hiểu là chế độ Zeno');
});

test('Ghi: đổi tên khóa, chặn khóa không có, chặn giá trị sai, bỏ qua giá trị đã đúng', async () => {
  writes.length = 0;
  const res = await live.writeBatchDeviceConfig(RAW_TOKEN, 'DEV1', {
    outputSourcePrioritySetting: '1',   // -> setOutputSourcePriority = 1 (hợp lệ)
    StopDischargeSOC: '95',             // > max 90 -> chặn
    bulkChargingVoltageSetting: '56',   // máy không có -> chặn, KHÔNG gửi
    CTRatio: '2500'                     // đã đúng -> bỏ qua
  });
  assert.deepEqual(writes.map(w => [w.key, w.value, w.deviceId]), [['setOutputSourcePriority', '1', 'DEV1']]);
  const byKey = Object.fromEntries(res.results.map(r => [r.key, r]));
  assert.equal(byKey.setOutputSourcePriority.success, true);
  assert.equal(byKey.StopDischargeSOC.code, 'INVALID');
  assert.equal(byKey.bulkChargingVoltageSetting.code, 'UNSUPPORTED');
  assert.equal(byKey.CTRatio.skipped, true);
  assert.equal(res.success, false);
  assert.equal(res.syncedCount, 1);
});

test('Ghi: mã chế độ không có trên máy bị chặn (tránh ghi nhầm chế độ)', async () => {
  writes.length = 0;
  const res = await live.writeBatchDeviceConfig(RAW_TOKEN, 'DEV1', { outputSourcePrioritySetting: '4' });
  assert.equal(writes.length, 0);
  assert.equal(res.results[0].code, 'INVALID');
});

test('Kiểm tra lại sau khi ghi', async () => {
  const v = await live.verifyDeviceConfig(RAW_TOKEN, 'DEV1', { StopDischargeSOC: '20', maxTotalChargeCurrentSetting: '50' });
  assert.equal(v.confirmed, 1);
  assert.equal(v.items.find(i => i.key === 'maxTotalChargeCurrentSetting').status, 'PENDING');
});

test.after(() => setTimeout(() => process.exit(0), 50));
