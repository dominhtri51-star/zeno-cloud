// Chạy: node --test server/test
const test = require('node:test');
const assert = require('node:assert');
const fm = require('../src/services/fieldMap');
const cm = require('../src/services/configMap');

const F = (obj) => fm.mergeFields(obj);

test('Sun Wise firmware (pvInputPower / GridPower / CTPower)', () => {
  const r = fm.computeReadings(F({
    pvInputPower: { value: 0, unit: 'W' }, pv2InputPower: { value: 522, unit: 'W' },
    batteryPower: { value: 3, unit: 'W' }, batteryVoltage: { value: 53.9, unit: 'V' },
    batteryCapacity: { value: 74, unit: '%' }, GridPower: { value: 0, unit: 'W' },
    CTPower: { value: 265, unit: 'W' }, acOutputActivePower: { value: 0, unit: 'W' },
    acInputVoltage: { value: 228.6, unit: 'V' }, acInputFrequency: { value: 50, unit: 'Hz' }
  }));
  assert.equal(r.pvTotal, 522);
  assert.equal(r.pv2, 522);
  assert.equal(r.soc, 74);
  assert.equal(r.load, 265);
  assert.equal(r.totalLoad, 265);
  assert.equal(r.grid, 0);
  assert.equal(r.gridVoltage, 228.6);
});

test('Firmware UPS (issue #7 HA): aPhaseMainsPower ÂM = mua lưới, load_power kW', () => {
  // AC có, PV 234 W, pin sạc 720 W, tải 614 W, mua 1100 W
  const r = fm.computeReadings(F({
    pv1Power: 234, pv2Power: 0, load_power: { value: 0.614, unit: 'kW' },
    aPhaseMainsPower: { value: -1100, unit: 'W' }, bPhaseMainsPower: 0, cPhaseMainsPower: 0,
    positiveTerminalBatteryCurrent: -27, batteryPower: -720, bmsSOC: 54
  }));
  assert.equal(r.pvTotal, 234);
  assert.equal(r.grid, 1100, 'mua lưới phải là số dương theo quy ước Zeno');
  assert.equal(r.battery, -720, 'sạc pin là số âm');
  assert.equal(r.soc, 54);
  assert.ok(Math.abs(r.totalLoad - 614) < 1e-6, 'load_power kW -> 614 W');
  const bal = fm.energyBalanceCheck(r);
  assert.equal(bal.bestConvention, 'hiện tại');
});

test('Firmware UPS: bán lưới (aPhaseMainsPower dương)', () => {
  const r = fm.computeReadings(F({ pv1Power: 897, load_power: { value: 0.351, unit: 'kW' }, aPhaseMainsPower: 495, batteryPower: 0, bmsSOC: 96 }));
  assert.equal(r.grid, -495);
});

test('Không có đơn vị: load_power / pvPower mặc định kW (đã kiểm chứng)', () => {
  const r = fm.computeReadings(F({ pvPower: 1.2, load_power: 0.5 }));
  assert.equal(r.pvTotal, 1200);
  assert.equal(r.totalLoad, 500);
});

test('batteryCapacity không phải % (Ah) thì không coi là SOC', () => {
  const r = fm.computeReadings(F({ batteryCapacity: { value: 200, unit: 'Ah' } }));
  assert.equal(r.soc, null);
});

test('Không bịa số khi thiếu dữ liệu', () => {
  const r = fm.computeReadings(F({}));
  for (const k of ['pvTotal', 'battery', 'grid', 'load', 'totalLoad', 'soc']) assert.equal(r[k], null, k);
});

test('Pin không có batteryPower: tính từ dòng xả/sạc × áp', () => {
  const r = fm.computeReadings(F({ batteryVoltage: 52, batteryDischargeCurrent: 10, batteryChargingCurrent: 0 }));
  assert.equal(r.battery, 520);
  assert.equal(r.batteryCurrent, 10);
});

test('Lịch sử: bản ghi -> kW theo bảng đơn vị', () => {
  const k = fm.recordToKw({ time: 't', pvInputPower: 1500, batteryPower: -500, GridPower: 200, CTPower: 1200, batteryCapacity: 80 }, {});
  assert.deepEqual([k.pv, k.chg, k.dis, k.buy, k.sell, k.load, k.soc], [1.5, 0.5, 0, 0.2, 0, 1.2, 80]);
  const k2 = fm.recordToKw({ acOutputActivePower: 0.8 }, {}); // time-series trả kW
  assert.equal(k2.backup, 0.8);
});

test('Danh sách cài đặt: nhiều dạng dữ liệu', () => {
  const asDict = cm.normalizeConfigList({
    outputSourcePrioritySetting: { key: 'outputSourcePrioritySetting', value: 2, valueDisplay: 'SBU',
      options: [{ value: 0, label: 'USO' }, { value: 1, label: 'SUB' }, { value: 2, label: 'SBU' }] },
    StopDischargeSOC: { key: 'StopDischargeSOC', value: '20', min: 5, max: 100, unit: '%' }
  });
  assert.equal(asDict.outputSourcePrioritySetting.value, '2');
  assert.equal(asDict.outputSourcePrioritySetting.options.length, 3);
  assert.equal(asDict.StopDischargeSOC.max, 100);

  const asList = cm.normalizeConfigList({ list: [{ key: 'setOutputSourcePriority', value: { value: 1 }, dataType: { specs: { '0': 'USO', '1': 'SUB' } } }] });
  assert.equal(asList.setOutputSourcePriority.value, '1');
  assert.deepEqual(asList.setOutputSourcePriority.options.map(o => o.value), ['0', '1']);
  assert.equal(cm.resolveConfigKey(asList, 'outputSourcePrioritySetting'), 'setOutputSourcePriority');
  assert.equal(cm.resolveConfigKey(asList, 'StopDischargeSOC'), null);
  assert.equal(cm.resolveConfigKey({}, 'StopDischargeSOC'), 'StopDischargeSOC', 'danh sách rỗng => giữ tên');
});

test('Chặn giá trị ngoài lựa chọn / ngoài min-max', () => {
  const m = cm.normalizeConfigList({
    a: { value: 2, options: [{ value: 0, label: 'USO' }, { value: 1, label: 'SUB' }, { value: 2, label: 'SBU' }] },
    b: { value: 20, min: 5, max: 90 }
  });
  assert.match(cm.validateConfigValue(m.a, '4'), /không có trong danh sách/);
  assert.equal(cm.validateConfigValue(m.a, '1'), null);
  assert.match(cm.validateConfigValue(m.b, '95'), /lớn hơn/);
  assert.equal(cm.validateConfigValue(m.b, '30'), null);
});

test('Máy thật sungoPlant (MEGA-ECO, 03/10/2026 05:19): đọc đúng như app Sun Wise', () => {
  const r = fm.computeReadings(F({
    pvInputPower: { value: 0, unit: 'kW' }, pv2InputPower: { value: 0.024, unit: 'kW' },
    pv3InputPower: { value: 0, unit: 'kW' }, pv4InputPower: { value: 0, unit: 'kW' },
    generationPower: { value: 0.024, unit: 'kW' },
    batteryPower: { value: 0.202, unit: 'kW' }, batteryDischargeCurrent: { value: 4, unit: 'A' },
    batteryChargingCurrent: { value: 0, unit: 'A' }, batteryVoltage: { value: 49.3, unit: 'V' },
    batteryCapacity: { value: 16, unit: '%' },
    GridPower: { value: -0.022, unit: 'kW' }, pvGridOnPower: { value: 24, unit: 'W' },
    CTPower: { value: 60, unit: 'W' }, acOutputActivePower: { value: 0.032, unit: 'kW' },
    ntcMAXTemperature1: { value: 0, unit: '°C' }, acInputVoltage: { value: 229.4, unit: 'V' }
  }));
  assert.equal(Math.round(r.pvTotal), 24);
  assert.equal(Math.round(r.battery), 202, 'xả pin = dương');
  assert.equal(r.soc, 16);
  assert.equal(Math.round(r.grid), -22, 'đang bán 22 W (PV nối lưới 24 W, OnlyPVSell=1)');
  assert.equal(r.ct, 60, 'CT đơn vị W, không nhân 1000');
  assert.equal(Math.round(r.backup), 32);
  assert.equal(r.temp, null, 'NTC = 0 °C là không có cảm biến');
});

test('Readback viễn trắc không dùng cho ưu tiên sạc (mã hóa khác cài đặt)', () => {
  assert.ok(!cm.readbackKeys('chargerSourcePrioritySetting').includes('chargerSourcePriority'));
});

test('Nhiệt độ: bỏ qua kênh NTC = 0 °C để đọc tiếp cảm biến tản nhiệt / nội bộ có dữ liệu thật', () => {
  const r = fm.computeReadings(F({
    ntcMAXTemperature: { value: 0, unit: '°C' },
    heatSinkTemperature: { value: 42.3, unit: '°C' }
  }));
  assert.equal(r.temp, 42.3);
});
