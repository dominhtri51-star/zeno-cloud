/**
 * Quản lý NGƯỜI DÙNG CUỐI — tài khoản sinh ra trên server Zeno, do ĐẠI LÝ (tài khoản Sun Wise) tạo.
 *
 * Mô hình phân quyền:
 *   - Đại lý  = mọi tài khoản Sun Wise. Thấy toàn bộ trạm/máy trong tài khoản Sun Wise của mình.
 *   - Người dùng cuối = tài khoản Zeno, gắn với 1 hoặc nhiều trạm của đại lý, mỗi trạm một quyền:
 *       VIEW   : chỉ xem số liệu
 *       CONFIG : xem + cài đặt thông số inverter
 *     Người dùng cuối KHÔNG có tài khoản Cloud: server đọc dữ liệu bằng tài khoản Sun Wise của đại lý.
 *   - Tổng (Master) xem/quản lý được người dùng cuối của mọi đại lý.
 *
 * API (đều cần phiên đăng nhập của đại lý hoặc Tổng):
 *   GET    /api/end-users                 danh sách người dùng cuối của đại lý
 *   GET    /api/end-users/stations        các trạm trong tài khoản Sun Wise của đại lý (để chọn khi gán)
 *   POST   /api/end-users                 tạo mới { account, password, displayName, phone, stations:[{stationId, permission}] }
 *   PUT    /api/end-users/:account        sửa { displayName, phone, password, disabled, stations }
 *   DELETE /api/end-users/:account        xóa
 */
const express = require('express');
const router = express.Router();
const liveCloud = require('../services/liveCloud');
const deviceOwnership = require('../services/deviceOwnership');

// Chỉ đại lý (tài khoản Sun Wise) hoặc Tổng
function requireDealer(req, res, next) {
  const token = String(req.headers['authorization'] || '').replace('Bearer ', '').trim();
  if (!token || token.startsWith('demo_token')) {
    return res.status(401).json({ success: false, message: 'Cần đăng nhập bằng tài khoản Sun Wise của đại lý.' });
  }
  const session = liveCloud.getIssuedSession(token);
  if (!session) return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
  const account = String(session.account).toLowerCase();
  const role = deviceOwnership.getUserRole(account);
  if (role.isEndUser) return res.status(403).json({ success: false, message: 'Người dùng cuối không có quyền quản lý tài khoản.' });
  req.dealer = { account, token, isMaster: role.userType === 1 };
  next();
}

router.use(requireDealer);

// Trạm của đại lý: trạm trong tài khoản Sun Wise của mình + trạm do chính mình thêm trong Zeno (thêm DTU qua Bluetooth...)
async function dealerStations(req) {
  let list = [];
  let cloudError = null;
  try {
    list = await liveCloud.getUserStationsAndDevices(req.dealer.token);
  } catch (e) {
    cloudError = e;
  }
  const cloud = (Array.isArray(list) ? list : [])
    .filter(st => req.dealer.isMaster || st.fromOwnCloud)
    .map(st => ({
      stationId: String(st.stationId),
      stationName: st.stationName || '',
      installedCapacity: st.installedCapacity || '',
      address: st.address || '',
      devices: (st.devices || []).map(d => ({
        deviceId: String(d.deviceId || ''),
        serialNumber: d.serialNumber || '',
        dtuCode: d.dtuCode || '',
        deviceName: d.deviceName || ''
      })),
      source: 'cloud'
    }));
  deviceOwnership.data = deviceOwnership.loadData();
  const seen = new Set(cloud.map(s => s.stationId));
  const seenDev = new Set(cloud.flatMap(s => s.devices.flatMap(d => [d.deviceId, d.serialNumber, d.dtuCode]).filter(Boolean)));
  const zeno = deviceOwnership.claimedStationsFor(req.dealer.account)
    .filter(st => !seen.has(st.stationId) && !st.devices.some(d => seenDev.has(d.deviceId) || seenDev.has(d.dtuCode)));
  const all = [...cloud, ...zeno];
  if (cloudError && all.length === 0) throw cloudError;
  return all;
}

// Kiểm tra các trạm được gán đều thuộc đại lý; bổ sung tên trạm + danh sách thiết bị
async function resolveAssignments(req, requested) {
  const wanted = Array.isArray(requested) ? requested : [];
  if (wanted.length === 0) return { stations: [] };
  const mine = await dealerStations(req);
  const byId = new Map(mine.map(s => [s.stationId, s]));
  const out = [];
  for (const w of wanted) {
    const id = String(w?.stationId || '').trim();
    if (!id) continue;
    const st = byId.get(id);
    if (!st) {
      return { error: `Trạm ${id} không nằm trong tài khoản Sun Wise của bạn (hoặc Cloud hãng đang không trả về danh sách trạm).` };
    }
    out.push({
      stationId: st.stationId,
      stationName: st.stationName,
      permission: w.permission === 'CONFIG' ? 'CONFIG' : 'VIEW',
      deviceIds: st.devices.map(d => d.deviceId).filter(x => x && !x.startsWith('DEV-')),
      serialNumbers: st.devices.map(d => d.serialNumber).filter(Boolean)
    });
  }
  return { stations: out };
}

function ownedOr404(req, res) {
  const u = deviceOwnership.getEndUser(req.params.account);
  if (!u || u.account !== String(req.params.account).toLowerCase()) {
    res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    return null;
  }
  if (!req.dealer.isMaster && u.dealerAccount !== req.dealer.account) {
    res.status(403).json({ success: false, message: 'Người dùng này thuộc đại lý khác.' });
    return null;
  }
  return u;
}

router.get('/', (req, res) => {
  const list = deviceOwnership.listEndUsers(req.dealer.isMaster ? null : req.dealer.account);
  res.json({ success: true, total: list.length, users: list.map(u => deviceOwnership.publicEndUser(u)) });
});

router.get('/stations', async (req, res) => {
  try {
    const stations = await dealerStations(req);
    // Đếm số người dùng cuối đã gán cho từng trạm
    const users = deviceOwnership.listEndUsers(req.dealer.isMaster ? null : req.dealer.account);
    for (const st of stations) {
      st.endUserCount = users.filter(u => (u.stations || []).some(s => String(s.stationId) === st.stationId)).length;
    }
    res.json({ success: true, total: stations.length, stations });
  } catch (e) {
    res.status(e.status || 502).json({ success: false, message: e.message || 'Không lấy được danh sách trạm từ Sun Wise.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { account, password, displayName, phone, stations } = req.body || {};
    const err = deviceOwnership.validateNewEndUserAccount(account);
    if (err) return res.status(400).json({ success: false, message: err });
    const r = await resolveAssignments(req, stations);
    if (r.error) return res.status(400).json({ success: false, message: r.error });
    if (r.stations.length === 0) return res.status(400).json({ success: false, message: 'Hãy chọn ít nhất 1 trạm cho người dùng.' });
    const u = deviceOwnership.createEndUser({
      account, password, displayName, phone,
      dealerAccount: req.dealer.account,
      stations: r.stations
    });
    console.log(`[EndUsers] ${req.dealer.account} tạo người dùng cuối [${u.account}] cho ${r.stations.length} trạm`);
    res.status(201).json({ success: true, message: `Đã tạo tài khoản ${u.account}.`, user: deviceOwnership.publicEndUser(u) });
  } catch (e) {
    res.status(400).json({ success: false, message: e.message });
  }
});

router.put('/:account', async (req, res) => {
  try {
    const u = ownedOr404(req, res);
    if (!u) return;
    const patch = {};
    for (const k of ['displayName', 'phone', 'password', 'disabled']) {
      if (req.body && req.body[k] !== undefined) patch[k] = req.body[k];
    }
    if (req.body && req.body.stations !== undefined) {
      const r = await resolveAssignments(req, req.body.stations);
      if (r.error) return res.status(400).json({ success: false, message: r.error });
      if (r.stations.length === 0) return res.status(400).json({ success: false, message: 'Người dùng phải được gán ít nhất 1 trạm (hoặc hãy xóa tài khoản).' });
      patch.stations = r.stations;
    }
    const updated = deviceOwnership.updateEndUser(u.account, patch);
    res.json({ success: true, message: 'Đã cập nhật.', user: deviceOwnership.publicEndUser(updated) });
  } catch (e) {
    res.status(400).json({ success: false, message: e.message });
  }
});

router.delete('/:account', (req, res) => {
  const u = ownedOr404(req, res);
  if (!u) return;
  deviceOwnership.deleteEndUser(u.account);
  console.log(`[EndUsers] ${req.dealer.account} xóa người dùng cuối [${u.account}]`);
  res.json({ success: true, message: `Đã xóa tài khoản ${u.account}.` });
});

module.exports = router;
