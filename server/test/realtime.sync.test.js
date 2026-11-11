const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const axios = require('axios');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-realtime-test-'));
process.env.ZENO_TEST_DATA_DIR = tmpDir;
process.env.ZENO_DISABLE_GCS = '1';

const origPost = axios.post;
const origGet = axios.get;

const COUNTS = {
  masterLogins: 0,
  dealerLogins: 0,
  stationLists: 0,
  fastSupported: 0,
  fastStart: 0
};

const FAST_PAYLOADS = [];
const CONFIG_TOKENS_SEEN = [];

const MASTER_TOK = 'CLOUD_MASTER_TOK_1234567890abcdef';
const DEALER1_TOK = 'CLOUD_DEALER1_TOK_1234567890abcdef';
const DEALER2_TOK = 'CLOUD_DEALER2_TOK_1234567890abcdef';

const tokOf = (cfg) => {
  const h = cfg?.headers || {};
  return h['IOT-Token'] || h.get?.('IOT-Token') || '';
};

axios.post = async (url, body, cfg) => {
  const tok = tokOf(cfg);

  if (url.includes('/login/account')) {
    await new Promise(r => setTimeout(r, 20));
    if (body?.account === 'sungo.vn' || body?.account === 'sungo123' || body?.account === process.env.SISELI_MASTER_ACCOUNT) {
      COUNTS.masterLogins += 1;
      return {
        data: {
          code: 0,
          data: {
            accessToken: MASTER_TOK,
            refreshToken: 'REF_MASTER',
            accessTokenWillExpiredInMillis: 7200000,
            userId: 9001
          }
        }
      };
    }
    if (body?.account === 'dealer_sub') {
      COUNTS.dealerLogins += 1;
      return {
        data: {
          code: 0,
          data: {
            accessToken: DEALER1_TOK,
            refreshToken: 'REF_DEALER1',
            accessTokenWillExpiredInMillis: 7200000
          } // cố tình không trả userId để test cơ chế tự học regex 20101
        }
      };
    }
    return { data: { code: 7, message: 'invalid credentials' } };
  }

  if (url.endsWith('/station/list')) {
    COUNTS.stationLists += 1;
    await new Promise(r => setTimeout(r, 15));
    if (tok === MASTER_TOK) {
      return {
        data: {
          code: 0,
          data: {
            list: [{ id: 'ST_MASTER', name: 'sungoPlant', installedCapacity: 6000 }]
          }
        }
      };
    }
    if (tok === DEALER1_TOK) {
      return {
        data: {
          code: 0,
          data: {
            list: [{ id: 'ST_DEALER', name: 'Vũ Chợ Mới AG', installedCapacity: 12000 }]
          }
        }
      };
    }
    return { data: { code: 0, data: { list: [] } } };
  }

  if (url.endsWith('/device/list')) {
    if (body?.stationId === 'ST_MASTER') {
      return {
        data: {
          code: 0,
          data: {
            list: [
              { id: 'DEV_M1', name: 'Inverter Pha 1', serialNumber: 'SN_M1', collectorSn: 'DTU_ONLINE', ratedPower: 6000 },
              { id: 'DEV_M2', name: 'Inverter Pha 2', serialNumber: 'SN_M2', collectorSn: 'DTU_OFFLINE', ratedPower: 6000 }
            ]
          }
        }
      };
    }
    if (body?.stationId === 'ST_DEALER') {
      return {
        data: {
          code: 0,
          data: {
            list: [
              { id: 'DEV_D1', name: 'Inverter Đại Lý', serialNumber: 'SN_D1', collectorSn: 'DTU_ONLINE', ratedPower: 12000 }
            ]
          }
        }
      };
    }
    return { data: { code: 0, data: { list: [] } } };
  }

  if (url.endsWith('/collector/list')) {
    if (body?.sn === 'DTU_ONLINE') {
      return {
        data: {
          code: 0,
          data: { list: [{ sn: 'DTU_ONLINE', status: 1, online: true, rssi: -52 }] }
        }
      };
    }
    return {
      data: {
        code: 0,
        data: { list: [{ sn: 'DTU_OFFLINE', status: 0, online: false }] }
      }
    };
  }

  if (url.includes('/report/fast/start')) {
    COUNTS.fastStart += 1;
    FAST_PAYLOADS.push({ url, body, tok });
    const devId = new URL(url).searchParams.get('deviceId');
    if (devId === 'DEV_D1' && !/^user_778899_[a-zA-Z0-9]{6}$/.test(String(body?.clientID || ''))) {
      return {
        data: {
          code: 20101,
          message: 'Invalid clientID, it must match pattern ^user_778899_[a-zA-Z0-9]{6}$'
        }
      };
    }
    if (body?.scene !== 1) {
      return { data: { code: 20101, message: 'scene must be integer 1' } };
    }
    return { data: { code: 0, data: { accepted: true } } };
  }

  if (url.includes('/configs/cache/get')) {
    CONFIG_TOKENS_SEEN.push(tok);
    if (tok === DEALER1_TOK) {
      return {
        data: {
          code: 0,
          data: { StopDischargeSOC: { key: 'StopDischargeSOC', value: '22', unit: '%' } }
        }
      };
    }
    return { data: { code: 20210, message: 'no rights' } };
  }

  return { data: { code: 0, data: {} } };
};

axios.get = async (url, cfg) => {
  const u = new URL(url);
  const devId = u.searchParams.get('deviceId');
  const stId = u.searchParams.get('stationId');

  if (url.includes('/report/fast/supported')) {
    COUNTS.fastSupported += 1;
    return {
      data: {
        code: 0,
        data: devId !== 'DEV_UNSUPPORTED'
      }
    };
  }

  if (url.includes('/station/details')) {
    return {
      data: {
        code: 0,
        data: {
          dailyProducedQuantity: stId === 'ST_MASTER' ? 8.829 : 14.45,
          totalProducedQuantity: 1250.6,
          latitude: 10.77,
          longitude: 106.69
        }
      }
    };
  }

  if (url.includes('/state/latest')) {
    const nowIso = new Date().toISOString();
    if (devId === 'DEV_M1') {
      return {
        data: {
          code: 0,
          data: {
            time: nowIso,
            fields: {
              pvInputPower: { value: 2450, unit: 'W' },
              pvGeneratedEnergyOfDay: { value: 0, unit: 'kWh' }, // firmware báo 0 kWh -> phải lấy 8.829 từ stationDetails
              batteryCapacity: { value: 96, unit: '%' },
              batteryVoltage: { value: 53.2, unit: 'V' },
              CTPower: { value: 1525, unit: 'W' },
              acOutputPower: { value: 69, unit: 'W' },
              innerTemperature: { value: 41.6, unit: '℃' }
            }
          }
        }
      };
    }
    if (devId === 'DEV_M2') {
      // Máy ngoại tuyến, không có cảm biến nhiệt NTC (0°C) -> temperature phải là null (không bịa nhiệt độ)
      return {
        data: {
          code: 0,
          data: {
            time: '2026-01-01 00:00:00',
            fields: {
              pvInputPower: { value: 0, unit: 'W' },
              innerTemperature: { value: 0, unit: '℃' }
            }
          }
        }
      };
    }
    if (devId === 'DEV_D1') {
      return {
        data: {
          code: 0,
          data: {
            time: nowIso,
            fields: {
              pvInputPower: { value: 5120, unit: 'W' },
              batteryCapacity: { value: 88, unit: '%' },
              innerTemperature: { value: 44.2, unit: '℃' }
            }
          }
        }
      };
    }
  }

  if (url.includes('/energy/flow/v1')) {
    return { data: { code: 0, data: {} } };
  }

  return { data: { code: 0, data: {} } };
};

const live = require('../src/services/liveCloud');
const own = require('../src/services/deviceOwnership');
const sessionToken = require('../src/utils/sessionToken');

test.after(() => {
  axios.post = origPost;
  axios.get = origGet;
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (e) {}
});

test('Chống stampede đăng nhập: 8 yêu cầu đồng thời chỉ gọi /login/account đúng 1 lần', async () => {
  live.activeToken = null;
  live.activeRefreshToken = null;
  live.tokenExpiresAt = 0;
  COUNTS.masterLogins = 0;

  const tokens = await Promise.all(Array.from({ length: 8 }, () => live.getValidToken()));
  assert.equal(COUNTS.masterLogins, 1, 'chỉ đăng nhập Master 1 lần');
  assert.ok(tokens.every(t => t === MASTER_TOK));

  live.rememberDealerCloudLogin('dealer_sub', { password: 'secret', refreshToken: null });
  delete live.userCloudTokens['dealer_sub'];
  delete live.userTokensExpires['dealer_sub'];
  COUNTS.dealerLogins = 0;

  const dTokens = await Promise.all(Array.from({ length: 6 }, () => live.getValidUserToken('dealer_sub', false)));
  assert.equal(COUNTS.dealerLogins, 1, 'chỉ đăng nhập Đại lý 1 lần');
  assert.ok(dTokens.every(t => t === DEALER1_TOK));
});

test('Cache danh sách trạm 45s + gộp in-flight + cô lập bản sao + xóa cache tức thì', async () => {
  live.invalidateStationsCache();
  COUNTS.stationLists = 0;
  const masterSess = sessionToken.issue('sungo.vn', 1);

  const [r1, r2, r3] = await Promise.all([
    live.getUserStationsAndDevices(masterSess),
    live.getUserStationsAndDevices(masterSess),
    live.getUserStationsAndDevices(masterSess)
  ]);
  assert.equal(COUNTS.stationLists, 1, '3 yêu cầu đồng thời dùng chung 1 lần hỏi Cloud');
  assert.equal(r1.length, 1);

  // Đột biến mảng trả về không được làm hỏng dữ liệu trong cache
  r1[0].devices.pop();
  const r4 = await live.getUserStationsAndDevices(masterSess);
  assert.equal(COUNTS.stationLists, 1, 'lấy từ cache 45s');
  assert.equal(r4[0].devices.length, 2, 'bản sao trong cache vẫn nguyên vẹn 2 inverter');

  live.invalidateStationsCache('sungo.vn');
  await live.getUserStationsAndDevices(masterSess);
  assert.equal(COUNTS.stationLists, 2, 'sau khi invalidate thì nạp mới từ Cloud');
});

test('Độ chính xác viễn trắc: đa inverter theo deviceId, ưu tiên sản lượng thập phân 8.83 kWh, ngoại tuyến trả nhiệt độ null', async () => {
  const masterSess = sessionToken.issue('sungo.vn', 1);

  const m1 = await live.getLiveEnergyFlowForUser(masterSess, 'ST_MASTER', 'DEV_M1');
  assert.equal(m1.deviceId, 'DEV_M1');
  assert.equal(m1.isOnline, true);
  assert.equal(m1.pvPower, 2450);
  assert.equal(m1.todayEnergyKwh, 8.83, 'ưu tiên dailyProducedQuantity thập phân khi thanh ghi ngày báo 0');
  assert.equal(m1.temperature, 41.6);

  const m2 = await live.getLiveEnergyFlowForUser(masterSess, 'ST_MASTER', 'DEV_M2');
  assert.equal(m2.deviceId, 'DEV_M2');
  assert.equal(m2.isOnline, false);
  assert.equal(m2.temperature, null, 'máy ngoại tuyến không NTC không được bịa nhiệt độ');
});

test('Master xem và đọc cấu hình trạm đại lý cấp dưới bằng đúng Cloud token của đại lý; Đại lý khác vẫn bị chặn', async () => {
  const masterSess = sessionToken.issue('sungo.vn', 1);
  const otherDealerSess = sessionToken.issue('dealer_other', 2);
  live.setUserCloudToken('dealer_other', DEALER2_TOK);
  live.userTokensExpires['dealer_other'] = Date.now() + 3600e3;

  // Master xem được trực tiếp trạm ST_DEALER (chưa cần thu nạp tay vào device_ownership.json)
  const flow = await live.getLiveEnergyFlowForUser(masterSess, 'ST_DEALER');
  assert.equal(flow.notFound, undefined);
  assert.equal(flow.stationId, 'ST_DEALER');
  assert.equal(flow.deviceId, 'DEV_D1');
  assert.equal(flow.pvPower, 5120);

  // Master đọc cấu hình DEV_D1 -> tự động dùng DEALER1_TOK nên không bị 20210
  CONFIG_TOKENS_SEEN.length = 0;
  const masterCfg = await live.getCurrentDeviceConfig(masterSess, 'DEV_D1');
  assert.equal(masterCfg.data.configListAvailable, true);
  assert.equal(masterCfg.data.advanced.StopDischargeSOC, '22');
  assert.equal(CONFIG_TOKENS_SEEN[0], DEALER1_TOK);

  // Đại lý khác (dealer_other) KHÔNG được mượn DEALER1_TOK -> nhận đúng mã lỗi 20210 từ Cloud
  CONFIG_TOKENS_SEEN.length = 0;
  const otherCfg = await live.getCurrentDeviceConfig(otherDealerSess, 'DEV_D1');
  assert.equal(otherCfg.data.configListAvailable, false);
  assert.equal(CONFIG_TOKENS_SEEN[0], DEALER2_TOK);
});

test('Giao thức Fast-Report 1s chuẩn Sun Wise: cache supported=false 10 phút & tự học user_<uid>_xxxxxx từ mã 20101', async () => {
  const masterSess = sessionToken.issue('sungo.vn', 1);
  COUNTS.fastSupported = 0;
  COUNTS.fastStart = 0;
  FAST_PAYLOADS.length = 0;

  // 1. Thiết bị không hỗ trợ fast-report -> trả về STANDARD_POLL và cache 10 phút (lần 2 không gọi lại API)
  const u1 = await live.startFastReport(masterSess, 'DEV_UNSUPPORTED');
  const u2 = await live.startFastReport(masterSess, 'DEV_UNSUPPORTED');
  assert.equal(u1.supported, false);
  assert.equal(u1.mode, 'STANDARD_POLL');
  assert.equal(u2.supported, false);
  assert.equal(COUNTS.fastSupported, 1, 'kết quả supported=false được cache 10 phút');
  assert.equal(COUNTS.fastStart, 0, 'không gửi lệnh fast/start cho DTU không hỗ trợ');

  // 2. Thiết bị của đại lý chưa biết userId -> lần 1 gặp 20101, tự trích xuất 778899 và thử lại thành công ngay!
  const f1 = await live.startFastReport(masterSess, 'DEV_D1', 'ST_DEALER');
  assert.equal(f1.code, 0);
  assert.equal(f1.supported, true);
  assert.equal(f1.mode, 'FAST_1S');
  assert.match(f1.clientID, /^user_778899_[a-zA-Z0-9]{6}$/);
  assert.equal(COUNTS.fastStart, 2, 'tự thử lại đúng 1 lần sau khi học userId');
  assert.equal(FAST_PAYLOADS[1].body.scene, 1, 'scene phải là số nguyên 1');

  // Lần gia hạn kế tiếp dùng ngay userId đã học (chỉ tốn 1 request, không cần hỏi lại supported)
  const f2 = await live.startFastReport(masterSess, 'DEV_D1', 'ST_DEALER');
  assert.equal(f2.supported, true);
  assert.equal(COUNTS.fastSupported, 2, 'supported=true cũng được cache 10 phút');
  assert.equal(COUNTS.fastStart, 3, 'gia hạn dùng luôn userId đã nhớ');
});
