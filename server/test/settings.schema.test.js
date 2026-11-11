// Bộ cài đặt mới: định nghĩa cài đặt (attribute group), đọc mới từ máy, ghi "force"
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const axios = require('axios');

process.env.ZENO_TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-set-'));

const calls = [];
let detailsCalls = 0;
const CACHE = { maxUtilityChargeCurrentSetting: { key: 'maxUtilityChargeCurrentSetting', value: '80', valueDisplay: '80', unit: 'A' } };
axios.get = async (url) => {
  calls.push(['GET', url]);
  if (url.includes('/device/query/attribute/group')) {
    return { data: { code: 0, data: { attributesGroups: [{ name: 'Battery', attributes: [
      { key: 'batteryTypeSettings', name: 'Loại pin', valueType: 4, enumValueDisplays: [{ value: 0, valueDisplay: 'AGM' }, { value: 2, valueDisplay: 'USE' }] },
      { key: 'bulkChargingVoltageSetting', name: 'Bulk', unit: 'V', hint: '48.0~58.4' },
      { key: 'chargerSourcePrioritySetting', valueType: 4, enumValueDisplays: [{ value: 1, valueDisplay: '1' }, { value: 2, valueDisplay: '2' }, { value: 0, valueDisplay: '0' }] }
    ] }] } } };
  }
  if (url.includes('/configs/read/details')) {
    detailsCalls++;
    return { data: { code: 0, data: { isFinished: detailsCalls >= 2, configAttributeStates: { maxUtilityChargeCurrentSetting: { value: '2', valueDisplay: '2', unit: 'A' } } } } };
  }
  return { data: { code: -1 } };
};
axios.post = async (url, body) => {
  calls.push(['POST', url, body]);
  if (url.includes('/remote/device/configs/read?')) return { data: { code: 0, data: { id: 'B123' } } };
  if (url.includes('/configs/cache/get')) return { data: { code: 0, data: CACHE } };
  if (url.includes('/config/write')) return { data: { code: 0, message: 'ok' } };
  return { data: { code: -1 } };
};

const live = require('../src/services/liveCloud');
live.saveDeviceConfigs = () => {};
live.saveSessions = () => {};
const sessionToken = require('../src/utils/sessionToken');
const TOKEN = sessionToken.issue('tech_tester', 2);
live.setUserCloudToken('tech_tester', 'CLOUDTOKEN_tech_tester_0123456789abcdef');
live.userTokensExpires['tech_tester'] = Date.now() + 3600e3;

test('Định nghĩa cài đặt: lựa chọn và khoảng giá trị lấy từ Cloud', async () => {
  const r = await live.getDeviceSettingsSchema(TOKEN, 'DEV1');
  assert.equal(r.success, true);
  assert.deepEqual(r.attributes.batteryTypeSettings.options, [{ value: '0', label: 'AGM' }, { value: '2', label: 'USE' }]);
  assert.equal(r.attributes.bulkChargingVoltageSetting.min, 48);
  assert.equal(r.attributes.bulkChargingVoltageSetting.max, 58.4);
  assert.ok(calls.some(c => c[1].includes('category=3')));
  // Cloud thật: chỉ có mã, tên trùng mã => không lấy mã làm tên (client dùng tên theo màn hình máy)
  assert.deepEqual(r.attributes.chargerSourcePrioritySetting.options, [{ value: '1', label: '' }, { value: '2', label: '' }, { value: '0', label: '' }]);
});

test('Đọc mới: configs/read rồi lặp read/details tới khi isFinished', async () => {
  const r = await live.refreshDeviceConfigs(TOKEN, 'DEV1', { timeoutMs: 20000 });
  assert.equal(r.finished, true);
  assert.equal(r.map.maxUtilityChargeCurrentSetting.value, '2');
  assert.equal(detailsCalls, 2);
});

test('Ghi force: vẫn gửi dù bộ nhớ đệm Cloud đang có cùng giá trị', async () => {
  const before = calls.filter(c => c[1].includes('/config/write')).length;
  const a = await live.writeBatchDeviceConfig(TOKEN, 'DEV1', { maxUtilityChargeCurrentSetting: 'RAW:80' });
  assert.equal(a.skippedCount, 1);
  const b = await live.writeBatchDeviceConfig(TOKEN, 'DEV1', { maxUtilityChargeCurrentSetting: 'RAW:80' }, { force: true });
  assert.equal(b.syncedCount, 1);
  assert.equal(calls.filter(c => c[1].includes('/config/write')).length, before + 1);
});

test.after(() => setTimeout(() => process.exit(0), 50));
