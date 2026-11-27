// Phân quyền mới: Đại lý = tài khoản Sun Wise; Người dùng cuối = tài khoản Zeno do đại lý tạo (VIEW / CONFIG theo trạm)
// Chạy toàn bộ luồng HTTP thật (express) với Cloud Sun Wise giả lập.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const axios = require('axios');

// ----- Cloud Sun Wise giả lập: daily1 có trạm S1 (máy D1) & S2 (máy D2); daily2 có trạm S9 (máy D9) -----
const TOK = { daily1: 'CLOUDTOK_daily1_0123456789abcdefghij', daily2: 'CLOUDTOK_daily2_0123456789abcdefghij' };
const CLOUD = {
  [TOK.daily1]: { stations: [{ id: 'S1', name: 'Nhà anh A' }, { id: 'S2', name: 'Nhà chị B' }], devices: { S1: [{ id: 'D1', serialNumber: 'SN1' }], S2: [{ id: 'D2', serialNumber: 'SN2' }] } },
  [TOK.daily2]: { stations: [{ id: 'S9', name: 'Trạm đại lý khác' }], devices: { S9: [{ id: 'D9', serialNumber: 'SN9' }] } }
};
const cloudWrites = [];
const tokOf = (cfg) => {
  const h = cfg?.headers || {};
  return h['IOT-Token'] || h.get?.('IOT-Token');
};
axios.post = async (url, body, cfg) => {
  const acct = CLOUD[tokOf(cfg)];
  if (url.includes('/login/')) return { data: { code: 7, message: 'sai mật khẩu' } };
  if (!acct) return { data: { code: 10, message: 'token invalid' } };
  if (url.endsWith('/station/list')) return { data: { code: 0, data: { list: acct.stations } } };
  if (url.endsWith('/device/list')) {
    const list = body?.stationId ? (acct.devices[body.stationId] || []) : Object.values(acct.devices).flat();
    return { data: { code: 0, data: { list } } };
  }
  if (url.endsWith('/collector/list')) return { data: { code: 0, data: { list: [] } } };
  if (url.includes('/configs/cache/get')) return { data: { code: 0, data: { StopDischargeSOC: { key: 'StopDischargeSOC', value: '20', unit: '%' } } } };
  if (url.includes('/config/write')) {
    const dev = new URL(url).searchParams.get('deviceId');
    const owns = Object.values(acct.devices).flat().some(d => d.id === dev);
    cloudWrites.push({ dev, key: body.key, value: body.value });
    return { data: owns ? { code: 0 } : { code: 20210, message: 'no rights' } };
  }
  return { data: { code: 0, data: {} } };
};
axios.get = async (url, cfg) => {
  const acct = CLOUD[tokOf(cfg)];
  if (!acct) return { data: { code: 10, message: 'token invalid' } };
  if (url.includes('/state/latest')) return { data: { code: 0, data: { time: '2026-10-23 10:00:00', fields: { batteryCapacity: { value: 50, unit: '%' } } } } };
  return { data: { code: 0, data: {} } };
};

// Cô lập dữ liệu: chép file dữ liệu vào thư mục tạm
const dataDir = path.join(__dirname, '../data');
const backup = fs.mkdtempSync(path.join(os.tmpdir(), 'zeno-roles-'));
for (const f of fs.readdirSync(dataDir)) fs.copyFileSync(path.join(dataDir, f), path.join(backup, f));

const express = require('express');
const live = require('../src/services/liveCloud');
const own = require('../src/services/deviceOwnership');
const sessionToken = require('../src/utils/sessionToken');
live.saveSessions = () => {};
own.syncToCloud = () => {};
own.data.endUsers = {};
for (const d of ['daily1', 'daily2']) {
  live.rememberDealerCloudLogin(d, { password: 'matkhau-sunwise', refreshToken: null }); // như khi đại lý đăng nhập Sun Wise
  live.setUserCloudToken(d, TOK[d]);
  live.userTokensExpires[d] = Date.now() + 3600e3;
}

const app = express();
app.use(express.json());
// Giống server.js: token gửi lên phải hợp lệ
app.use(['/api/stations', '/api/end-users', '/api/customers'], (req, res, next) => {
  const t = String(req.headers.authorization || '').replace('Bearer ', '').trim();
  if (!t || live.getAccountFromToken(t)) return next();
  return res.status(401).json({ success: false });
});
app.use(['/api/end-users', '/api/customers'], (req, res, next) => {
  const t = String(req.headers.authorization || '').replace('Bearer ', '').trim();
  if (t && own.getUserRole(live.getAccountFromToken(t)).isEndUser) return res.status(403).json({ success: false });
  next();
});
app.use('/api/auth', require('../src/routes/auth'));
app.use('/api/stations', require('../src/routes/stations'));
app.use('/api/end-users', require('../src/routes/endUsers'));

let server, base;
test.before(async () => {
  server = http.createServer(app);
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  server.close();
  for (const f of fs.readdirSync(backup)) fs.copyFileSync(path.join(backup, f), path.join(dataDir, f));
  setTimeout(() => process.exit(0), 50);
});

async function call(method, url, token, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await res.json(); } catch (e) {}
  return { status: res.status, body: json };
}

const DEALER1 = sessionToken.issue('daily1', 2);
const DEALER2 = sessionToken.issue('daily2', 2);
let END_TOKEN = null;

test('Mọi tài khoản Sun Wise là đại lý; không còn đoán vai trò theo tên', () => {
  assert.equal(own.getUserRole('daily1').userType, 2);
  assert.equal(own.getUserRole('nguyenvana').userType, 2, 'tên không chứa "solar"/"tho" vẫn là đại lý');
  assert.equal(own.getUserRole('sungo.vn').userType, 1);
});

test('Đại lý chỉ thấy trạm trong tài khoản Sun Wise của mình', async () => {
  const r = await call('GET', '/api/end-users/stations', DEALER1);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.stations.map(s => s.stationId).sort(), ['S1', 'S2']);
  assert.deepEqual(r.body.stations.find(s => s.stationId === 'S1').devices.map(d => d.deviceId), ['D1']);
});

test('Đại lý tạo người dùng cuối, chỉ gán được trạm của mình', async () => {
  const bad = await call('POST', '/api/end-users', DEALER1, { account: 'khach1', password: '123456', stations: [{ stationId: 'S9', permission: 'VIEW' }] });
  assert.equal(bad.status, 400, 'không được gán trạm của đại lý khác');
  const weak = await call('POST', '/api/end-users', DEALER1, { account: 'khach1', password: '123', stations: [{ stationId: 'S1' }] });
  assert.equal(weak.status, 400);
  const ok = await call('POST', '/api/end-users', DEALER1, { account: 'Khach1', password: '123456', displayName: 'Anh A', phone: '0909 111 222', stations: [{ stationId: 'S1', permission: 'VIEW' }] });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.user.account, 'khach1');
  assert.equal(ok.body.user.stations[0].permission, 'VIEW');
  assert.equal(ok.body.user.passwordHash, undefined, 'không trả mật khẩu về client');
  const dup = await call('POST', '/api/end-users', DEALER1, { account: 'khach1', password: '123456', stations: [{ stationId: 'S1' }] });
  assert.equal(dup.status, 400);
  const clash = await call('POST', '/api/end-users', DEALER1, { account: 'daily2', password: '123456', stations: [{ stationId: 'S1' }] });
  assert.equal(clash.status, 400, 'không được trùng tên tài khoản Sun Wise');
});

test('Người dùng cuối đăng nhập bằng tài khoản Zeno (hoặc số điện thoại)', async () => {
  const wrong = await call('POST', '/api/auth/login', null, { account: 'khach1', password: 'sai-mat-khau' });
  assert.notEqual(wrong.status, 200);
  const r = await call('POST', '/api/auth/login', null, { account: 'khach1', password: '123456' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.user.userType, 3);
  assert.equal(r.body.user.isEndUser, true);
  assert.equal(r.body.user.dealerAccount, 'daily1');
  assert.equal(r.body.dealerCloudConnected, true);
  END_TOKEN = r.body.token;
  const byPhone = await call('POST', '/api/auth/login', null, { account: '0909111222', password: '123456' });
  assert.equal(byPhone.status, 200);
  assert.equal(byPhone.body.user.account, 'khach1');
});

test('Người dùng cuối đọc dữ liệu bằng tài khoản Sun Wise của đại lý, chỉ trạm được gán', async () => {
  assert.equal(await live.getValidUserToken('khach1'), TOK.daily1);
  const list = await live.getUserStationsAndDevices(END_TOKEN);
  const visible = live.filterStationsForUser(list, END_TOKEN);
  assert.deepEqual(visible.map(s => s.stationId), ['S1']);
  assert.equal(visible[0].permission, 'VIEW');

  const okRead = await call('GET', '/api/stations/config/current?deviceId=D1', END_TOKEN);
  assert.equal(okRead.status, 200, JSON.stringify(okRead.body));
  const otherStation = await call('GET', '/api/stations/config/current?deviceId=D2', END_TOKEN);
  assert.equal(otherStation.status, 403, 'D2 thuộc trạm S2 chưa gán');
  const history = await call('GET', '/api/stations/history-24h?deviceId=D2', END_TOKEN);
  assert.equal(history.status, 403);
});

test('Quyền CHỈ XEM: không ghi được cấu hình; được cấp CONFIG thì ghi được', async () => {
  cloudWrites.length = 0;
  const denied = await call('POST', '/api/stations/config/batch-write', END_TOKEN, { deviceId: 'D1', configs: { StopDischargeSOC: '25' } });
  assert.equal(denied.status, 403);
  assert.equal(cloudWrites.length, 0, 'không có lệnh nào tới Cloud');

  const up = await call('PUT', '/api/end-users/khach1', DEALER1, { stations: [{ stationId: 'S1', permission: 'CONFIG' }] });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const ok = await call('POST', '/api/stations/config/batch-write', END_TOKEN, { deviceId: 'D1', configs: { StopDischargeSOC: '25' } });
  assert.notEqual(ok.status, 403, JSON.stringify(ok.body));
  assert.deepEqual(cloudWrites.map(w => [w.dev, w.key, w.value]), [['D1', 'StopDischargeSOC', '25']]);
  const otherDev = await call('POST', '/api/stations/config/batch-write', END_TOKEN, { deviceId: 'D2', configs: { StopDischargeSOC: '25' } });
  assert.equal(otherDev.status, 403);
});

test('Người dùng cuối bị chặn khỏi các thao tác quản trị', async () => {
  assert.equal((await call('GET', '/api/end-users', END_TOKEN)).status, 403);
  assert.equal((await call('POST', '/api/stations/claim-device', END_TOKEN, { dtuCode: '123' })).status, 403);
  assert.equal((await call('POST', '/api/stations/delete-device', END_TOKEN, { deviceId: 'D1' })).status, 403);
  assert.equal((await call('POST', '/api/stations/wifi-config', END_TOKEN, { ssid: 'x' })).status, 403);
});

test('Đại lý khác không sửa/xóa được người dùng của đại lý này', async () => {
  assert.equal((await call('PUT', '/api/end-users/khach1', DEALER2, { disabled: true })).status, 403);
  assert.equal((await call('DELETE', '/api/end-users/khach1', DEALER2)).status, 403);
  const list2 = await call('GET', '/api/end-users', DEALER2);
  assert.equal(list2.body.total, 0);
});

test('Khóa tài khoản / đổi mật khẩu => phiên cũ hết hiệu lực ngay', async () => {
  await new Promise(r => setTimeout(r, 5));
  const lock = await call('PUT', '/api/end-users/khach1', DEALER1, { disabled: true });
  assert.equal(lock.status, 200);
  assert.equal((await call('GET', '/api/stations/config/current?deviceId=D1', END_TOKEN)).status, 401);
  const loginLocked = await call('POST', '/api/auth/login', null, { account: 'khach1', password: '123456' });
  assert.equal(loginLocked.status, 403);

  await call('PUT', '/api/end-users/khach1', DEALER1, { disabled: false });
  const fresh = (await call('POST', '/api/auth/login', null, { account: 'khach1', password: '123456' })).body.token;
  assert.equal((await call('GET', '/api/stations/config/current?deviceId=D1', fresh)).status, 200);
  await new Promise(r => setTimeout(r, 5));
  await call('PUT', '/api/end-users/khach1', DEALER1, { password: 'matkhaumoi' });
  assert.equal((await call('GET', '/api/stations/config/current?deviceId=D1', fresh)).status, 401, 'đổi mật khẩu => đăng xuất');
  assert.equal((await call('POST', '/api/auth/login', null, { account: 'khach1', password: 'matkhaumoi' })).status, 200);
});

test('Không còn mượn token Master: đại lý mất phiên Sun Wise => báo đăng nhập lại', async () => {
  const ghost = sessionToken.issue('daily_moi', 2);
  await assert.rejects(() => live.getCurrentDeviceConfig(ghost, 'D1'), /đăng nhập lại/);
});

test('Xóa người dùng cuối', async () => {
  assert.equal((await call('DELETE', '/api/end-users/khach1', DEALER1)).status, 200);
  assert.equal(own.getEndUser('khach1'), null);
  assert.equal((await call('POST', '/api/auth/login', null, { account: 'khach1', password: 'matkhaumoi' })).status === 200, false);
});

// ----- Thêm máy (DTU) trong Zeno: không còn tự gán "tuan_solar"; đại lý gán được trạm đó cho người dùng cuối -----
const NEW_DTU = '11112222333344445555';
test('Đại lý thêm DTU: đại lý phụ trách = chính mình, bỏ qua installer app gửi lên', async () => {
  const r = await call('POST', '/api/stations/claim-device', DEALER1, { dtuCode: NEW_DTU, serialNumber: '1111222233-1', installer: 'tuan_solar', customer: 'ai_do' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const dev = own.findClaimedDevice(NEW_DTU);
  assert.equal(dev.installer, 'daily1');
  assert.equal(dev.customer, 'daily1');
});

test('Trạm vừa thêm có trong danh sách để tạo người dùng cuối (chỉ của đại lý đó)', async () => {
  const dev = own.findClaimedDevice(NEW_DTU);
  const s1 = await call('GET', '/api/end-users/stations', DEALER1);
  assert.ok(s1.body.stations.some(s => s.stationId === String(dev.stationId)), 'daily1 thấy trạm DTU mới');
  const s2 = await call('GET', '/api/end-users/stations', DEALER2);
  assert.ok(!s2.body.stations.some(s => s.stationId === String(dev.stationId)), 'daily2 không thấy');
  const ok = await call('POST', '/api/end-users', DEALER1, { account: 'khach_dtu', password: '123456', stations: [{ stationId: String(dev.stationId), permission: 'VIEW' }] });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const bad = await call('POST', '/api/end-users', DEALER2, { account: 'khach_dtu2', password: '123456', stations: [{ stationId: String(dev.stationId) }] });
  assert.equal(bad.status, 400, 'đại lý khác không gán được');
});

test('Đại lý khác không chiếm được máy đã có chủ, và không thấy trạm đó', async () => {
  const r = await call('POST', '/api/stations/claim-device', DEALER2, { dtuCode: NEW_DTU });
  assert.equal(r.status, 409);
  assert.equal(own.findClaimedDevice(NEW_DTU).installer, 'daily1');
  const list = await call('GET', '/api/stations', DEALER2);
  const dev = own.findClaimedDevice(NEW_DTU);
  assert.ok(!(list.body.data || list.body.stations || []).some(s => String(s.stationId) === String(dev.stationId)));
  const mine = await call('GET', '/api/stations', DEALER1);
  const st = (mine.body.data || mine.body.stations || []).find(s => String(s.stationId) === String(dev.stationId));
  assert.ok(st, 'daily1 vẫn thấy trạm của mình');
  assert.notEqual(st.installer, 'tuan_solar');
});

test('Dữ liệu cũ: máy bị gán nhầm "tuan_solar" được gỡ khi đọc dữ liệu', () => {
  const data = { users: {}, devices: { X: { deviceId: 'X', installer: 'tuan_solar', customer: 'sungo123' } }, shares: [{ dealerAccount: 'tuan_solar', stationId: '1' }] };
  own.constructor.dropBogusInstallers(data);
  assert.equal(data.devices.X.installer, '');
  assert.equal(data.shares.length, 0);
});

test('Đổi mật khẩu của chính mình (/api/auth/change-password): kiểm tra mật khẩu cũ & hủy phiên cũ', async () => {
  const login1 = await call('POST', '/api/auth/login', null, { account: 'khach_dtu', password: '123456' });
  assert.equal(login1.status, 200);
  const oldTok = login1.body.token;

  const wrongOld = await call('POST', '/api/auth/change-password', oldTok, { currentPassword: 'sai-mat-khau', newPassword: '654321' });
  assert.equal(wrongOld.status, 400);

  await new Promise(r => setTimeout(r, 15));
  const okChange = await call('POST', '/api/auth/change-password', oldTok, { currentPassword: '123456', newPassword: '654321' });
  assert.equal(okChange.status, 200);
  assert.ok(okChange.body.token, 'cấp lại token mới sau khi đổi mật khẩu');

  assert.equal((await call('GET', '/api/stations', oldTok)).status, 401, 'phiên cũ bị vô hiệu hóa ngay');
  assert.equal((await call('GET', '/api/stations', okChange.body.token)).status, 200, 'phiên mới hoạt động bình thường');
});

test('Tự xóa tài khoản chuẩn Apple 5.1.1(v): khóa bảo vệ Master (403), sai mật khẩu bị chặn (401), xóa đúng => hủy phiên tức thì & giữ nguyên trạm đại lý', async () => {
  const masterTok = sessionToken.issue('sungo.vn', 1);
  const masterDel = await call('POST', '/api/auth/delete-account', masterTok, { password: process.env.ZENO_MASTER_PASSWORD || 'sungo@100%' });
  assert.equal(masterDel.status, 403, 'tài khoản Tổng không bao giờ bị tự xóa');

  const loginEu = await call('POST', '/api/auth/login', null, { account: 'khach_dtu', password: '654321' });
  assert.equal(loginEu.status, 200);
  const euTok = loginEu.body.token;

  const badPass = await call('POST', '/api/auth/delete-account', euTok, { password: '111111' });
  assert.equal(badPass.status, 401, 'sai mật khẩu xác nhận => không xóa');
  assert.ok(own.getEndUser('khach_dtu'), 'tài khoản vẫn còn nguyên');

  const okDel = await call('POST', '/api/auth/delete-account', euTok, { password: '654321' });
  assert.equal(okDel.status, 200);
  assert.equal(own.getEndUser('khach_dtu'), null, 'đã xóa khỏi danh sách người dùng cuối');

  assert.equal((await call('GET', '/api/stations', euTok)).status, 401, 'token cũ bị chặn 401 tức thì');
  assert.notEqual((await call('POST', '/api/auth/login', null, { account: 'khach_dtu', password: '654321' })).status, 200, 'không đăng nhập lại được');

  // Trạm vật lý DTU của đại lý daily1 vẫn phải còn nguyên vẹn
  const devAfter = own.findClaimedDevice(NEW_DTU);
  assert.ok(devAfter, 'thiết bị vật lý trên tài khoản đại lý không bị xóa mất');
  assert.equal(devAfter.installer, 'daily1');
});
