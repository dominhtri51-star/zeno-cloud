const express = require('express');
const router = express.Router();
const siseliClient = require('../siseliClient');
const liveCloud = require('../services/liveCloud');
const deviceOwnership = require('../services/deviceOwnership');
const systemSettings = require('../services/systemSettings');
const { pool } = require('../db');
const mockData = require('../mockData');

// ============ PHÂN QUYỀN NGƯỜI DÙNG CUỐI (tài khoản do đại lý tạo trên Zeno) ============
// Người dùng cuối chỉ được: xem các trạm đã gán; cài đặt inverter CHỈ khi trạm đó được cấp quyền CONFIG.
// Mọi thao tác quản trị (thu nạp máy, xóa, gán, chia sẻ, Wi-Fi...) đều bị chặn.
const END_USER_ROUTES = {
  'GET /': null,
  'GET /details': 'VIEW',
  'GET /energy/flow': 'VIEW',
  'GET /energy/history': 'VIEW',
  'GET /energy/stats': 'VIEW',
  'GET /history-24h': 'VIEW',
  'GET /config/current': 'VIEW',
  'POST /config/read': 'VIEW',
  'POST /config/verify': 'VIEW',
  'GET /diagnostics': 'VIEW',
  'GET /config/schema': 'VIEW',
  'POST /config/refresh': 'VIEW',
  'POST /fast-report/start': 'VIEW',
  'GET /settings': 'VIEW',
  'POST /settings': 'CONFIG',
  'POST /config/write': 'CONFIG',
  'POST /config/batch-write': 'CONFIG'
};
const ROUTES_NEEDING_TARGET = new Set(['GET /details', 'GET /history-24h', 'GET /config/current', 'POST /config/read',
  'POST /config/verify', 'GET /diagnostics', 'GET /config/schema', 'POST /config/refresh', 'POST /fast-report/start', 'GET /settings', 'POST /settings', 'POST /config/write', 'POST /config/batch-write']);

router.use((req, res, next) => {
  const token = String(req.headers['authorization'] || '').replace('Bearer ', '').trim();
  const routeKey = `${req.method} ${req.path.replace(/\/+$/, '') || '/'}`;

  // Lưu cài đặt dự án (đơn giá, công suất...) bắt buộc phải đăng nhập
  if (routeKey === 'POST /settings' && (!token || token.startsWith('demo_token') || !liveCloud.getIssuedSession(token))) {
    return res.status(401).json({ code: 401, success: false, message: 'Cần đăng nhập để lưu cài đặt dự án.' });
  }
  if (!token || token.startsWith('demo_token')) return next();

  const account = liveCloud.getAccountFromToken(token);
  const accLower = String(account || '').toLowerCase().trim();
  const role = deviceOwnership.getUserRole(account);

  // Bảo vệ cô lập thiết bị cho tài khoản tự đăng ký qua Zeno Native OTP
  if (!role.isEndUser && accLower && deviceOwnership.data?.users?.[accLower]?.zenoNativeAccount === true && ROUTES_NEEDING_TARGET.has(routeKey)) {
    const src = { ...(req.query || {}), ...(req.body || {}) };
    const reqStation = src.stationId ? String(src.stationId).trim() : '';
    const reqDevices = [
      ...(src.deviceId ? [String(src.deviceId).trim()] : []),
      ...String(src.deviceIds || '').split(',').map(x => x.trim()).filter(Boolean)
    ];
    const allDevs = Object.values(deviceOwnership.data?.devices || {});
    const shares = Array.isArray(deviceOwnership.data?.shares) ? deviceOwnership.data.shares : [];
    const ownsStationOrDev = (stId, devId) => {
      if (devId) {
        const matched = allDevs.find(d => String(d.deviceId) === devId || String(d.serialNumber) === devId || String(d.dtuCode) === devId);
        if (matched && (String(matched.installer || '').toLowerCase() === accLower || String(matched.customer || '').toLowerCase() === accLower)) return true;
        if (matched?.stationId && shares.some(s => String(s.stationId) === String(matched.stationId) && String(s.dealerAccount || '').toLowerCase() === accLower)) return true;
        return false;
      }
      if (stId) {
        if (allDevs.some(d => (String(d.stationId) === stId || String(d.deviceId) === stId) && (String(d.installer || '').toLowerCase() === accLower || String(d.customer || '').toLowerCase() === accLower))) return true;
        if (shares.some(s => String(s.stationId) === stId && String(s.dealerAccount || '').toLowerCase() === accLower)) return true;
        return false;
      }
      return true;
    };
    if ((reqStation && !ownsStationOrDev(reqStation, null)) || reqDevices.some(did => !ownsStationOrDev(null, did))) {
      return res.status(403).json({ code: 403, success: false, message: 'Bạn không có quyền truy cập trạm hoặc thiết bị này.' });
    }
  }

  if (!role.isEndUser) return next();

  if (!(routeKey in END_USER_ROUTES)) {
    return res.status(403).json({ code: 403, success: false, message: 'Tài khoản người dùng cuối không có quyền thực hiện thao tác này. Vui lòng liên hệ đại lý.' });
  }
  const need = END_USER_ROUTES[routeKey];
  if (!need) return next();

  const src = { ...(req.query || {}), ...(req.body || {}) };
  const targets = [];
  if (src.stationId) targets.push({ stationId: String(src.stationId) });
  if (src.deviceId) targets.push({ deviceId: String(src.deviceId) });
  for (const id of String(src.deviceIds || '').split(',').map(x => x.trim()).filter(Boolean)) targets.push({ deviceId: id });

  if (targets.length === 0) {
    if (ROUTES_NEEDING_TARGET.has(routeKey)) {
      return res.status(400).json({ code: 400, success: false, message: 'Thiếu mã trạm hoặc thiết bị.' });
    }
    return next(); // vd /energy/flow không truyền trạm => server tự chọn trong các trạm đã gán
  }
  for (const t of targets) {
    // stationId trên /energy/flow có thể là deviceId/serial => thử cả hai cách
    const perm = deviceOwnership.endUserPermission(account, t)
      || (t.stationId ? deviceOwnership.endUserPermission(account, { deviceId: t.stationId }) : null);
    if (!perm) {
      return res.status(403).json({ code: 403, success: false, message: 'Bạn không có quyền với trạm / thiết bị này.' });
    }
    if (need === 'CONFIG' && perm !== 'CONFIG') {
      return res.status(403).json({ code: 403, success: false, permission: perm, message: '🔒 Tài khoản của bạn chỉ được XEM trạm này. Liên hệ đại lý để được cấp quyền cài đặt.' });
    }
  }
  req.endUserAccess = { account, permission: need };
  return next();
});

// 0. Lấy danh sách trạm kèm thiết bị con (GET /api/stations)
router.get('/', async (req, res) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');

  // 1. Xác định tài khoản và vai trò người dùng từ token
  const currentUserAccount = liveCloud.getAccountFromToken(token);
  const roleInfo = deviceOwnership.getUserRole(currentUserAccount);
  const isMaster = roleInfo.userType === 1;
  const isCustomer = roleInfo.userType === 3;
  const isDealer = roleInfo.userType === 2;
  const currentAccLower = String(currentUserAccount || '').toLowerCase().trim();

  // 1.5 Đọc dữ liệu phân quyền từ bộ nhớ RAM đồng bộ GCS (không ghi đè bằng tệp đĩa cũ mỗi request)
  const claimedDevices = Object.values(deviceOwnership.data?.devices || {});
  const usersMap = deviceOwnership.data?.users || {};
  const sharesList = Array.isArray(deviceOwnership.data?.shares) ? deviceOwnership.data.shares : [];

  // Helper chuẩn hóa so sánh đại lý (hỗ trợ alias newtech / newtech.sg)
  const matchesDealer = (acc1, acc2) => {
    if (!acc1 || !acc2) return false;
    const a1 = String(acc1).toLowerCase().trim();
    const a2 = String(acc2).toLowerCase().trim();
    if (a1 === a2) return true;
    if ((a1 === 'newtech' && a2 === 'newtech.sg') || (a1 === 'newtech.sg' && a2 === 'newtech')) return true;
    return false;
  };

  // Helper lấy thông tin đại lý hiển thị
  const getDealerInfo = (dealerAcc) => {
    if (!dealerAcc) {
      return {
        account: '',
        name: '',
        company: '',
        isMasterDirect: true
      };
    }
    const clean = String(dealerAcc).toLowerCase().trim();
    if (clean === 'none' || clean === 'null' || clean === '' || clean === 'sungo.vn') {
      return {
        account: '',
        name: '',
        company: '',
        isMasterDirect: true
      };
    }
    const resolvedAcc = (clean === 'newtech') ? 'newtech.sg' : clean;
    const u = usersMap[resolvedAcc] || usersMap[clean];
    return {
      account: resolvedAcc,
      name: u?.userName || `Đại Lý ${resolvedAcc}`,
      company: u?.company || 'Đại Lý Phân Phối & Lắp Đặt',
      technicianCode: u?.technicianCode || `DL_${resolvedAcc.toUpperCase()}`,
      isMasterDirect: false
    };
  };

  // Helper lấy thông tin khách hàng hiển thị
  const getCustomerInfo = (custAcc) => {
    if (!custAcc) return { account: '', name: 'Chủ trạm' };
    const clean = String(custAcc).toLowerCase().trim();
    const u = usersMap[clean];
    return {
      account: clean,
      name: u?.userName || clean,
      cellphone: u?.cellphone || '',
      email: u?.email || ''
    };
  };

  // 2. Quét trạm trực tiếp từ Cloud Hãng (Master gộp thêm các trạm đại lý cấp dưới đã liên kết Cloud)
  let cloudStations = [];
  try {
    cloudStations = await liveCloud.getUserStationsAndDevices(token);
    if (isMaster) {
      const dealerStations = await liveCloud.getAllManagedDealerStations().catch(() => []);
      const seenIds = new Set((cloudStations || []).map(s => String(s.stationId)));
      for (const ds of (dealerStations || [])) {
        const sId = String(ds.stationId);
        if (!seenIds.has(sId)) {
          seenIds.add(sId);
          cloudStations.push(ds);
        }
      }
    }
  } catch (e) {
    console.warn('[GET /api/stations Cloud Warn]:', e.message);
  }

  const stationsMap = {};

  // Thêm trạm từ Cloud (chỉ thêm các trạm chưa bị xóa trong blacklist)
  if (Array.isArray(cloudStations)) {
    cloudStations.forEach(st => {
      const sId = String(st.stationId);
      const sName = st.stationName;
      if (deviceOwnership.isStationDeleted(sId)) {
        return;
      }

      const defaultInstaller = (st.cloudOwnerAccount && st.cloudOwnerAccount !== 'sungo.vn')
        ? st.cloudOwnerAccount
        : (deviceOwnership.getStationDealer(sId) || '');
      const defaultDealerInfo = getDealerInfo(defaultInstaller);

      // QUẢN LÝ THEO MÃ TRẠM (STATION ID) DUY NHẤT - TUYỆT ĐỐI KHÔNG DÙNG TÊN TRẠM LÀM KEY
      const sKey = sId;
      stationsMap[sKey] = {
        stationId: sId,
        fromOwnCloud: Boolean(st.fromOwnCloud), // trạm trong chính tài khoản Sun Wise của người đang xem / đại lý
        stationName: sName,
        capacityKw: st.capacityKw || 12.0,
        installedCapacity: st.installedCapacity || '12.0 kWp',
        currentPowerKw: 0.0,
        todayEnergyKwh: 0.0,
        totalEnergyKwh: 0.0,
        batterySoc: null, // chưa có số đo thật -> không mặc định 100%
        pvPowerKw: 0.0,
        loadPowerKw: 0.0,
        address: st.address || 'Việt Nam',
        ownerName: st.ownerName || st.cloudOwnerAccount || 'Chủ trạm',
        customer: st.ownerName || st.cloudOwnerAccount || '',
        customerName: getCustomerInfo(st.ownerName || st.cloudOwnerAccount).name,
        installer: defaultInstaller,
        dealerAccount: defaultDealerInfo.account,
        dealerName: defaultDealerInfo.name,
        dealerCompany: defaultDealerInfo.company,
        distributor: 'sungo.vn',
        devices: Array.isArray(st.devices) ? [...st.devices] : []
      };
    });
  }

  // 3. Merge toàn bộ các thiết bị đã thu nạp trong deviceOwnership
  claimedDevices.forEach(d => {
    const sName = d.stationName || `Trạm Inverter ${d.serialNumber}`;
    const sId = String(d.stationId || d.deviceId || '');

    // Kiểm tra blacklist xóa trạm & thiết bị theo ID duy nhất
    if (deviceOwnership.isStationDeleted(sId)) return;
    if (
      deviceOwnership.isDeviceDeleted(d.deviceId, isDealer ? currentUserAccount : null) ||
      deviceOwnership.isDeviceDeleted(d.serialNumber, isDealer ? currentUserAccount : null) ||
      deviceOwnership.isDeviceDeleted(d.dtuCode, isDealer ? currentUserAccount : null)
    ) {
      return;
    }

    // TÌM THEO MÃ TRẠM (STATION ID) DUY NHẤT - TUYỆT ĐỐI KHÔNG TÌM THEO TÊN TRẠM (TRÁNH DÍNH TRẠM TRÙNG TÊN)
    let existingStationKey = Object.keys(stationsMap).find(k => 
      k === sId || (d.stationId && String(stationsMap[k].stationId) === String(d.stationId))
    );

    const dInfo = getDealerInfo(d.installer);
    const cInfo = getCustomerInfo(d.customer);

    if (!existingStationKey) {
      existingStationKey = sId;
      stationsMap[sId] = {
        stationId: sId,
        stationName: sName,
        capacityKw: 12.0,
        installedCapacity: '12.0 kWp',
        currentPowerKw: 0.0,
        todayEnergyKwh: 0.0,
        totalEnergyKwh: 0.0,
        batterySoc: null, // chưa có số đo thật -> không mặc định 100%
        pvPowerKw: 0.0,
        loadPowerKw: 0.0,
        address: 'Việt Nam',
        ownerName: d.customer || d.distributor || 'sungo.vn',
        customer: d.customer || '',
        customerName: cInfo.name,
        installer: d.installer || '',
        dealerAccount: dInfo.account,
        dealerName: dInfo.name,
        dealerCompany: dInfo.company,
        distributor: 'sungo.vn',
        devices: []
      };
    } else {
      // Cập nhật thông tin đại lý & khách hàng chính xác từ persistent store
      const st = stationsMap[existingStationKey];
      if (d.installer) {
        st.installer = d.installer;
        st.dealerAccount = dInfo.account;
        st.dealerName = dInfo.name;
        st.dealerCompany = dInfo.company;
      }
      if (d.customer) {
        st.customer = d.customer;
        st.customerName = cInfo.name;
        st.ownerName = d.customer;
      }
    }

    // Gắn thiết bị vào mảng devices của trạm
    const devList = stationsMap[existingStationKey].devices;
    const existingDev = devList.find(dev => 
      String(dev.deviceId) === String(d.deviceId) || 
      (d.serialNumber && String(dev.serialNumber) === String(d.serialNumber)) ||
      (d.dtuCode && String(dev.dtuCode) === String(d.dtuCode))
    );

    if (!existingDev) {
      devList.push({
        deviceId: String(d.deviceId),
        deviceName: d.deviceName || `Inverter ${d.stationName || ''}`.trim() || 'Inverter Zeno',
        serialNumber: d.serialNumber || '',
        dtuCode: d.dtuCode || '',
        ratedPower: '12.0 kW',
        ratedPowerKw: 12.0,
        isOnline: d.status !== 'OFFLINE',
        machineType: d.machineType || 'MEGA-ECO',
        installer: d.installer || stationsMap[existingStationKey].installer || '',
        dealerAccount: dInfo.account,
        dealerName: dInfo.name,
        customer: d.customer || stationsMap[existingStationKey].customer || '',
        customerName: cInfo.name,
        distributor: 'sungo.vn'
      });
    } else {
      // Bổ sung các trường đại lý & khách hàng lên thiết bị có sẵn từ cloud
      existingDev.installer = d.installer || stationsMap[existingStationKey].installer || '';
      existingDev.dealerAccount = dInfo.account;
      existingDev.dealerName = dInfo.name;
      existingDev.customer = d.customer || stationsMap[existingStationKey].customer || '';
      existingDev.customerName = cInfo.name;
      existingDev.distributor = 'sungo.vn';
      if (d.status) existingDev.isOnline = d.status !== 'OFFLINE';
    }
  });

  // 4. Lọc bỏ các thiết bị đã bị xóa khỏi các trạm
  Object.values(stationsMap).forEach(st => {
    if (Array.isArray(st.devices)) {
      st.devices = st.devices.filter(dev => {
        const isDel = 
          deviceOwnership.isDeviceDeleted(dev.deviceId, isDealer ? currentUserAccount : null) ||
          deviceOwnership.isDeviceDeleted(dev.serialNumber, isDealer ? currentUserAccount : null) ||
          deviceOwnership.isDeviceDeleted(dev.dtuCode, isDealer ? currentUserAccount : null);
        return !isDel;
      });
    }
  });

  let allStations = Object.values(stationsMap);

  // 5. Gắn thông tin chia sẻ ủy quyền và công suất cài đặt
  allStations.forEach(st => {
    st.sharedDealers = deviceOwnership.getStationShares(st.stationId, st.ownerName);
    const custom = systemSettings.getStationSettings(String(st.stationId));
    if (custom && custom.installedCapacityKw !== undefined && custom.installedCapacityKw !== null && !isNaN(custom.installedCapacityKw)) {
      const cap = parseFloat(custom.installedCapacityKw);
      st.installedCapacity = `${cap} kWp`;
      st.capacityKw = cap;
    }

    // Đảm bảo thông tin đại lý hiển thị đầy đủ
    if (!st.installer && Array.isArray(st.sharedDealers) && st.sharedDealers.length > 0) {
      const primaryShare = st.sharedDealers[0];
      st.installer = primaryShare.dealerAccount;
      st.dealerAccount = primaryShare.dealerAccount;
      st.dealerName = primaryShare.dealerName;
      st.dealerCompany = primaryShare.dealerCompany;
    } else if (st.installer && st.installer !== 'none') {
      const dInfo = getDealerInfo(st.installer);
      st.dealerAccount = dInfo.account;
      st.dealerName = dInfo.name;
      st.dealerCompany = dInfo.company;
    } else {
      st.installer = '';
      st.dealerAccount = '';
      st.dealerName = '';
      st.dealerCompany = '';
    }

    if (!st.customerName) {
      st.customerName = getCustomerInfo(st.customer || st.ownerName).name;
    }

    // Đảm bảo thiết bị con cũng thừa hưởng đủ metadata đại lý và khách hàng
    if (Array.isArray(st.devices)) {
      st.devices.forEach(dev => {
        if (!dev.installer && st.installer) {
          dev.installer = st.installer;
          dev.dealerAccount = st.dealerAccount;
          dev.dealerName = st.dealerName;
        }
        if (!dev.customer && st.customer) {
          dev.customer = st.customer;
          dev.customerName = st.customerName;
        }
      });
    }
  });

  // 5.1. Lọc phân quyền TRƯỚC khi truy vấn trạng thái DTU & sản lượng thực tế từ Cloud (giảm tải 80%+ cho Đại lý / Chủ nhà)
  if (roleInfo.isEndUser) {
    // 🏠 NGƯỜI DÙNG CUỐI: chỉ các trạm đại lý đã gán, kèm quyền VIEW / CONFIG
    allStations = allStations
      .map(st => {
        const permission = deviceOwnership.endUserPermission(currentAccLower, { stationId: st.stationId })
          || (st.devices || []).map(d => deviceOwnership.endUserPermission(currentAccLower, { deviceId: d.deviceId })).find(Boolean);
        if (permission) deviceOwnership.syncEndUserStationDevices(currentAccLower, st.stationId, st.devices || []);
        return permission ? { ...st, permission, canConfig: permission === 'CONFIG' } : null;
      })
      .filter(Boolean);
  } else if (isDealer && !isMaster) {
    // 🏢 CẤP 2: ĐẠI LÝ / THỢ LẮP ĐẶT
    const dealerCustomerAccounts = new Set();
    Object.entries(usersMap).forEach(([uAcc, uObj]) => {
      if (
        (uObj.dealer && matchesDealer(uObj.dealer, currentAccLower)) ||
        (uObj.installer && matchesDealer(uObj.installer, currentAccLower)) ||
        (uObj.createdBy && matchesDealer(uObj.createdBy, currentAccLower))
      ) {
        dealerCustomerAccounts.add(String(uAcc).toLowerCase());
      }
    });

    sharesList.forEach(s => {
      if (s.dealerAccount && matchesDealer(s.dealerAccount, currentAccLower) && s.customerAccount) {
        dealerCustomerAccounts.add(String(s.customerAccount).toLowerCase());
      }
    });

    allStations = allStations.filter(st => {
      if (st.fromOwnCloud) return true;
      const isAssigned = st.installer && matchesDealer(st.installer, currentAccLower);
      const isShared = Array.isArray(st.sharedDealers) && st.sharedDealers.some(s => 
        s.dealerAccount && matchesDealer(s.dealerAccount, currentAccLower)
      );
      const ownerLower = String(st.customer || st.ownerName || '').toLowerCase();
      const isCustomerStation = ownerLower && (ownerLower === currentAccLower || dealerCustomerAccounts.has(ownerLower));
      const matchDevice = Array.isArray(st.devices) && st.devices.some(dev => 
        dev.installer && matchesDealer(dev.installer, currentAccLower)
      );

      return isAssigned || isShared || isCustomerStation || matchDevice;
    });

    allStations.forEach(st => {
      const isWholeStationAssigned = st.fromOwnCloud || (st.installer && matchesDealer(st.installer, currentAccLower));
      if (!isWholeStationAssigned && Array.isArray(st.devices)) {
        st.devices = st.devices.filter(dev => 
          dev.installer && matchesDealer(dev.installer, currentAccLower)
        );
      }
    });
  }

  // 5.2. Đồng bộ trạng thái Trực Tuyến (Online / Offline) thực tế từ tín hiệu DTU máy chủ hãng (có cache 15s)
  const allDtus = [...new Set(
    allStations.flatMap(st => (st.devices || []).map(d => d.dtuCode).filter(Boolean))
  )];
  let dtuStatusMap = {};
  try {
    dtuStatusMap = await liveCloud.getBatchDtuStatus(allDtus);
  } catch (e) {
    console.warn('[getBatchDtuStatus Error]:', e.message);
  }

  allStations.forEach(st => {
    if (Array.isArray(st.devices)) {
      st.devices.forEach(dev => {
        if (dev.dtuCode && dtuStatusMap[dev.dtuCode]) {
          dev.isOnline = dtuStatusMap[dev.dtuCode].isOnline;
          dev.lastOnlineAt = dtuStatusMap[dev.dtuCode].lastOnlineAt;
          dev.rssi = dtuStatusMap[dev.dtuCode].rssi;
        } else if (!dev.dtuCode) {
          dev.isOnline = false;
          dev.lastOnlineAt = null;
        }
      });
      st.isOnline = st.devices.some(dev => dev.isOnline);
    } else {
      st.isOnline = false;
    }
  });

  // 5.3. Đồng bộ sản lượng ngày, tổng sản lượng và công suất thực tế từ Cloud Hãng cho từng trạm
  await Promise.all(
    allStations.map(async (st) => {
      try {
        const targetDevId = st.devices?.[0]?.deviceId;
        const realMetrics = await liveCloud.getStationRealDetails(st.stationId, targetDevId);
        if (realMetrics) {
          st.todayEnergyKwh = realMetrics.dailyKwh;
          st.totalEnergyKwh = realMetrics.totalKwh;
          st.currentPowerKw = realMetrics.currentPowerKw;
          if (realMetrics.batterySoc !== undefined) st.batterySoc = realMetrics.batterySoc;
        }
      } catch (e) {
        // ignore
      }
    })
  );
  // 👑 CẤP 1: TỔNG PHÂN PHỐI (sungo.vn / Master) -> Giữ nguyên 100% tất cả các trạm và toàn bộ Inverter!

  // 7. Tìm kiếm nâng cao qua Query Parameter (?q= hoặc ?search=)
  const searchQuery = String(req.query.q || req.query.search || '').trim().toLowerCase();
  if (searchQuery) {
    allStations = allStations.filter(st => {
      const matchStationName = st.stationName && st.stationName.toLowerCase().includes(searchQuery);
      const matchStationId = st.stationId && String(st.stationId).toLowerCase().includes(searchQuery);
      const matchAddress = st.address && st.address.toLowerCase().includes(searchQuery);
      const matchOwner = (st.ownerName && st.ownerName.toLowerCase().includes(searchQuery)) ||
                         (st.customer && st.customer.toLowerCase().includes(searchQuery)) ||
                         (st.customerName && st.customerName.toLowerCase().includes(searchQuery));
      const matchDealer = (st.installer && st.installer.toLowerCase().includes(searchQuery)) ||
                          (st.dealerName && st.dealerName.toLowerCase().includes(searchQuery));
      const matchDevices = Array.isArray(st.devices) && st.devices.some(dev => 
        (dev.serialNumber && dev.serialNumber.toLowerCase().includes(searchQuery)) ||
        (dev.dtuCode && dev.dtuCode.toLowerCase().includes(searchQuery)) ||
        (dev.deviceName && dev.deviceName.toLowerCase().includes(searchQuery)) ||
        (dev.deviceId && String(dev.deviceId).toLowerCase().includes(searchQuery)) ||
        (dev.machineType && dev.machineType.toLowerCase().includes(searchQuery))
      );
      return matchStationName || matchStationId || matchAddress || matchOwner || matchDealer || matchDevices;
    });
  }

  // Đại lý: số người dùng cuối đã gán cho từng trạm
  if (!roleInfo.isEndUser) {
    const myEndUsers = deviceOwnership.listEndUsers(isMaster ? null : currentAccLower);
    allStations.forEach(st => {
      st.endUserCount = myEndUsers.filter(u => (u.stations || []).some(x => String(x.stationId) === String(st.stationId))).length;
    });
  }

  return res.json({
    success: true,
    mode: 'MERGED_ALL_STATIONS',
    total: allStations.length,
    stations: allStations
  });
});

// 1. Lấy danh sách trạm theo chuẩn Siseli (POST /api/stations/list)
router.post('/list', async (req, res) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');

  if (token && !token.startsWith('demo_token')) {
    const result = await siseliClient.post('/station/list', req.body, token);
    return res.status(result.status || 200).json(result.data);
  }

  res.json({
    code: 0,
    message: 'Success',
    data: { list: [], total: 0 }
  });
});

// 2. Chi tiết trạm (Station Details)
router.get('/details', async (req, res) => {
  const { stationId } = req.query;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');

  if (token && !token.startsWith('demo_token')) {
    const result = await siseliClient.get(`/station/details?stationId=${stationId}&_t=${Date.now()}`, token);
    return res.status(result.status || 200).json(result.data);
  }

  const st = mockData.stations.find(s => s.id === stationId) || mockData.stations[0];
  res.json({
    code: 0,
    message: 'Success',
    data: {
      ...st,
      todayEnergyGeneration: 34.5,
      monthEnergyGeneration: 890.2,
      totalEnergyGeneration: 4250.0,
      currentPower: 5.8
    }
  });
});

function calculateLiFePO4Soc(voltage) {
  const v = parseFloat(voltage) || 51.8;
  if (v >= 53.6) return 100;
  if (v >= 53.2) return Math.min(100, Math.round(90 + (v - 53.2) * 25));
  if (v >= 52.8) return Math.round(80 + (v - 52.8) * 25);
  if (v >= 52.2) return Math.round(65 + (v - 52.2) * 25);
  if (v >= 51.6) return Math.round(48 + (v - 51.6) * 28.3);
  if (v >= 51.0) return Math.round(30 + (v - 51.0) * 30);
  if (v >= 50.0) return Math.round(15 + (v - 50.0) * 15);
  return Math.max(1, Math.round((v / 48.0) * 5));
}

// 3. Sơ đồ Luồng Năng Lượng Real-time (Energy Flow - Cập nhật liên tục theo Token của từng User)
router.get('/energy/flow', async (req, res) => {
  const { stationId, deviceId } = req.query;
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');

  // Cụm nhiều inverter (3 pha / song song): đọc TỪNG máy rồi cộng — không nhân số liệu 1 máy × N
  const fleetIds = String(req.query.deviceIds || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 12);
  if (fleetIds.length > 0 && token && !token.startsWith('demo_token')) {
    try {
      const list = await Promise.all(fleetIds.map(id => liveCloud.getLiveEnergyFlowForUser(token, stationId || id, id).catch(() => null)));
      const agg = liveCloud.aggregateLiveFlows(list, fleetIds);
      if (agg) return res.json({ code: 0, message: 'Success', data: agg });
    } catch (e) {
      console.warn('[LiveCloud fleet error]:', e.message);
    }
    return res.status(502).json({ code: -1, success: false, message: 'Không lấy được dữ liệu cụm inverter từ Cloud hãng.' });
  }

  // 1. Với Token thật từ Cloud hãng
  if (token && !token.startsWith('demo_token')) {
    try {
      const liveData = await liveCloud.getLiveEnergyFlowForUser(token, stationId, deviceId);
      if (liveData) {
        return res.json({
          code: 0,
          message: 'Success',
          data: liveData
        });
      }
    } catch (e) {
      console.warn('[LiveCloud fetch error]:', e.message);
    }
    // Tài khoản thật mà Cloud lỗi: báo lỗi rõ ràng, KHÔNG trả dữ liệu demo của trạm khác
    return res.status(502).json({ code: -1, success: false, message: 'Không lấy được dữ liệu từ Cloud hãng, vui lòng thử lại.' });
  }

  // 2. Với tài khoản Demo / Local Database
  try {
    const targetId = parseInt(stationId, 10) || 1;
    const stRes = await pool.query('SELECT * FROM stations WHERE station_id = $1', [targetId]);
    const stRow = stRes.rows[0] || (await pool.query('SELECT * FROM stations LIMIT 1')).rows[0];
    
    if (stRow) {
      const allStationsRes = await pool.query('SELECT station_id, station_name, capacity_kw FROM stations');
      const allUserStations = allStationsRes.rows.map(r => ({
        stationId: String(r.station_id),
        stationName: r.station_name,
        installedCapacity: `${r.capacity_kw || 1.0} kWp`
      }));

      const devName = stRow.station_name.includes('Nhà phố') ? 'Inverter Nhà Phố Phú Mỹ Hưng' : (stRow.station_name.includes('Xưởng') ? 'Inverter 3 Pha Xưởng Cơ Khí' : 'Inverter Hybrid Zeno');

      return res.json({
        code: 0,
        message: 'Success',
        data: {
          source: 'LOCAL_DB',
          stationId: String(stRow.station_id),
          stationName: stRow.station_name,
          installedCapacity: `${stRow.capacity_kw || 1.0} kWp`,
          allUserStations: allUserStations,
          deviceId: String(stRow.station_id),
          deviceName: devName,
          serialNumber: `SN-${stRow.station_id}-2026`,
          dtuCode: `DTU-${stRow.station_id}-8888`,
          pvPower: Math.round(parseFloat(stRow.pv_power_kw || 0) * 1000),
          pv1Power: Math.round(parseFloat(stRow.pv_power_kw || 0) * 500),
          pv2Power: Math.round(parseFloat(stRow.pv_power_kw || 0) * 500),
          gridPower: 0,
          batteryPower: 120,
          batterySoc: stRow.battery_soc || 100,
          backupPower: 0,
          loadPower: Math.round(parseFloat(stRow.load_power_kw || 0.12) * 1000),
          gridVoltage: 229.0,
          gridFreq: 50.0,
          batteryVoltage: 51.8,
          temperature: 38.9,
          tempF: 102
        }
      });
    }
  } catch (err) {
    console.warn('[Demo Flow DB Query Error]:', err.message);
  }

  res.json({
    code: 0,
    message: 'Success',
    data: {
      pvPower: 0,
      pv1Power: 0,
      pv2Power: 0,
      gridPower: 0,
      batteryPower: 0,
      batterySoc: 100,
      loadPower: 0,
      backupPower: 0,
      stationName: 'Trạm năng lượng',
      deviceName: 'Inverter'
    }
  });
});

// 4. Khởi động luồng truyền dữ liệu siêu tốc 1s chuẩn giao thức Sun Wise (Fast Live Telemetry)
router.post('/fast-report/start', async (req, res) => {
  const { deviceId, stationId } = req.body || {};
  const token = (req.headers['authorization'] || '').replace('Bearer ', '').trim();

  if (!deviceId) return res.status(400).json({ code: 400, success: false, message: 'Thiếu deviceId' });
  if (token && !token.startsWith('demo_token')) {
    const perm = await checkDeviceReadPermission(req, deviceId);
    if (!perm.ok) return res.status(perm.status).json({ code: perm.status, success: false, message: perm.message });
    try {
      const result = await liveCloud.startFastReport(perm.token, perm.deviceId || deviceId, stationId || null);
      return res.status(200).json(result);
    } catch (e) {
      return res.status(200).json({
        code: 0,
        success: true,
        supported: false,
        mode: 'STANDARD_POLL',
        intervalMs: 5000,
        message: e.message
      });
    }
  }

  res.json({
    code: 0,
    success: true,
    supported: true,
    mode: 'DEMO_FAST',
    intervalMs: 1000,
    message: 'Bật chế độ truyền dữ liệu siêu tốc 1s thành công!'
  });
});


// Helper kiểm tra quyền cấu hình (GHI thanh ghi inverter là thao tác vật lý nguy hiểm)
// - Bắt buộc token phiên do chính server cấp (đã đăng ký trong bảng phiên), không chấp nhận token demo/rỗng
// - Chủ nhà (userType 3) chỉ được ghi khi thiết bị của mình KHÔNG bị khóa cấu hình
// Trả về { ok, status, message, account }
async function checkConfigPermission(req, deviceId) {
  const token = (req.headers['authorization'] || '').replace('Bearer ', '').trim();
  if (!token || token.startsWith('demo_token')) {
    return { ok: false, status: 401, message: 'Cần đăng nhập tài khoản thật để cấu hình Inverter.' };
  }
  const session = liveCloud.getIssuedSession(token);
  if (!session) {
    return { ok: false, status: 401, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' };
  }
  let targetDeviceId = deviceId;
  if (!targetDeviceId) {
    try {
      const reqStationId = req.body?.stationId || req.query?.stationId;
      const userStations = await liveCloud.getUserStationsAndDevices(token);
      const matchedSt = reqStationId
        ? (userStations || []).find(s => String(s.stationId) === String(reqStationId))
        : userStations?.[0];
      const firstDev = matchedSt?.devices?.[0] || userStations?.[0]?.devices?.[0];
      if (firstDev?.deviceId) targetDeviceId = firstDev.deviceId;
      if (!targetDeviceId && reqStationId) {
        const claimed = Object.values(deviceOwnership.data?.devices || {}).find(d => String(d.stationId) === String(reqStationId));
        if (claimed?.deviceId) targetDeviceId = claimed.deviceId;
      }
    } catch (e) {}
  }
  if (!targetDeviceId) {
    return { ok: false, status: 400, message: 'Thiếu deviceId của Inverter.' };
  }
  const account = session.account;
  const role = deviceOwnership.getUserRole(account);
  if (role.isEndUser) {
    // Người dùng cuối: chỉ được ghi khi đại lý cấp quyền CONFIG cho trạm chứa thiết bị này
    if (deviceOwnership.endUserPermission(account, { deviceId: targetDeviceId }) !== 'CONFIG') {
      return { ok: false, status: 403, message: '🔒 Tài khoản của bạn chỉ được XEM trạm này. Liên hệ đại lý để được cấp quyền cài đặt.' };
    }
  }
  // Đại lý: lệnh ghi đi bằng CHÍNH tài khoản Sun Wise của đại lý => Cloud hãng tự từ chối thiết bị không thuộc tài khoản
  return { ok: true, account, token, deviceId: targetDeviceId };
}

// Quyền XEM dữ liệu chi tiết / chẩn đoán của 1 thiết bị: phiên do server cấp; Chủ nhà chỉ xem máy của mình
async function checkDeviceReadPermission(req, deviceId) {
  const token = (req.headers['authorization'] || '').replace('Bearer ', '').trim();
  if (!token || token.startsWith('demo_token')) {
    return { ok: false, status: 401, message: 'Cần đăng nhập tài khoản thật.' };
  }
  const session = liveCloud.getIssuedSession(token);
  if (!session) return { ok: false, status: 401, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' };

  let targetDeviceId = deviceId;
  if (!targetDeviceId) {
    try {
      const reqStationId = req.body?.stationId || req.query?.stationId;
      const userStations = await liveCloud.getUserStationsAndDevices(token);
      const matchedSt = reqStationId
        ? (userStations || []).find(s => String(s.stationId) === String(reqStationId))
        : userStations?.[0];
      const firstDev = matchedSt?.devices?.[0] || userStations?.[0]?.devices?.[0];
      if (firstDev?.deviceId) targetDeviceId = firstDev.deviceId;
      if (!targetDeviceId && reqStationId) {
        const claimed = Object.values(deviceOwnership.data?.devices || {}).find(d => String(d.stationId) === String(reqStationId));
        if (claimed?.deviceId) targetDeviceId = claimed.deviceId;
      }
    } catch (e) {}
  }

  if (!targetDeviceId) return { ok: false, status: 400, message: 'Thiếu deviceId của Inverter.' };
  const role = deviceOwnership.getUserRole(session.account);
  if (role.isEndUser && !deviceOwnership.endUserPermission(session.account, { deviceId: targetDeviceId })) {
    return { ok: false, status: 403, message: 'Bạn không có quyền xem thiết bị này.' };
  }
  return { ok: true, account: session.account, token, deviceId: targetDeviceId };
}

// 5. Ghi cấu hình thiết bị từ xa (Remote Write Config: Inverter / BMS trực tiếp lên máy chủ hãng)
router.post('/config/write', async (req, res) => {
  const { deviceId, key, value } = req.body;
  const perm = await checkConfigPermission(req, deviceId);
  if (!perm.ok) return res.status(perm.status).json({ code: perm.status, success: false, message: perm.message });
  if (!key) return res.status(400).json({ code: 400, success: false, message: 'Thiếu tên thông số (key).' });

  const activeDeviceId = perm.deviceId || deviceId;
  console.log(`[Zeno Remote Config] ${perm.account} ghi deviceId=${activeDeviceId}: ${key} = ${value}`);
  try {
    const result = await liveCloud.writeDeviceConfig(perm.token, activeDeviceId, key, value);
    await pool.query(
      `INSERT INTO api_sync_logs (endpoint, method, status_code, request_payload, response_payload) VALUES ($1, $2, $3, $4, $5)`,
      ['/api/stations/config/write', 'POST', result?.success ? 200 : 502, JSON.stringify({ account: perm.account, deviceId: activeDeviceId, key, value }), JSON.stringify(result)]
    ).catch(() => null);
    return res.status(result?.success ? 200 : 502).json(result);
  } catch (e) {
    console.warn('[Config Write Error]:', e.message);
    // KHÔNG báo thành công khi lỗi (trước đây luôn trả code 0 "thành công")
    return res.status(502).json({ code: -1, success: false, message: `Không gửi được lệnh tới Cloud hãng: ${e.message}` });
  }
});

// 5.5. Ghi cấu hình hàng loạt — trả kết quả THẬT từng thanh ghi
router.post('/config/batch-write', async (req, res) => {
  const { deviceId, configs, force } = req.body;
  const perm = await checkConfigPermission(req, deviceId);
  if (!perm.ok) return res.status(perm.status).json({ code: perm.status, success: false, message: perm.message });

  const activeDeviceId = perm.deviceId || deviceId;
  const totalKeys = configs ? Object.keys(configs).length : 0;
  console.log(`[Zeno Batch Config] ${perm.account} ghi ${totalKeys} thông số deviceId=${activeDeviceId}`);
  try {
    const result = await liveCloud.writeBatchDeviceConfig(perm.token, activeDeviceId, configs || {}, { force: force === true });
    await pool.query(
      `INSERT INTO api_sync_logs (endpoint, method, status_code, request_payload, response_payload) VALUES ($1, $2, $3, $4, $5)`,
      ['/api/stations/config/batch-write', 'POST', result?.success ? 200 : 207, JSON.stringify({ account: perm.account, deviceId: activeDeviceId, configs }), JSON.stringify(result)]
    ).catch(() => null);
    return res.status(result?.success ? 200 : (result?.syncedCount > 0 ? 207 : 502)).json(result);
  } catch (e) {
    console.warn('[Batch Config Write Error]:', e.message);
    return res.status(502).json({ code: -1, success: false, message: `Không gửi được lệnh tới Cloud hãng: ${e.message}`, total: totalKeys, syncedCount: 0 });
  }
});

// 5.5.1. Kiểm tra Inverter đã thực sự nhận giá trị vừa ghi chưa (đọc lại danh sách cài đặt của máy)
router.post('/config/verify', async (req, res) => {
  const { deviceId, expected } = req.body || {};
  const perm = await checkDeviceReadPermission(req, deviceId);
  if (!perm.ok) return res.status(perm.status).json({ code: perm.status, success: false, message: perm.message });
  try {
    const result = await liveCloud.verifyDeviceConfig(perm.token, perm.deviceId || deviceId, expected || {});
    return res.json(result);
  } catch (e) {
    return res.status(502).json({ code: -1, success: false, message: `Không đọc lại được cấu hình: ${e.message}` });
  }
});

// 5.5.3. Định nghĩa bộ cài đặt của máy (tên, đơn vị, khoảng, lựa chọn) — như trang cài đặt của Sun Wise
router.get('/config/schema', async (req, res) => {
  const { deviceId } = req.query;
  const perm = await checkDeviceReadPermission(req, deviceId);
  if (!perm.ok) return res.status(perm.status).json({ code: perm.status, success: false, message: perm.message });
  try {
    return res.json(await liveCloud.getDeviceSettingsSchema(perm.token, perm.deviceId || deviceId));
  } catch (e) {
    return res.status(502).json({ code: -1, success: false, message: `Không lấy được định nghĩa cài đặt: ${e.message}` });
  }
});

// 5.5.4. Đọc MỚI toàn bộ cài đặt từ máy (bỏ qua bộ nhớ đệm Cloud)
router.post('/config/refresh', async (req, res) => {
  const { deviceId } = req.body || {};
  const perm = await checkDeviceReadPermission(req, deviceId);
  if (!perm.ok) return res.status(perm.status).json({ code: perm.status, success: false, message: perm.message });
  try {
    return res.json(await liveCloud.refreshDeviceConfigs(perm.token, perm.deviceId || deviceId));
  } catch (e) {
    return res.status(502).json({ code: -1, success: false, message: `Không đọc mới được cấu hình: ${e.message}` });
  }
});

// 5.5.2. Chẩn đoán: dữ liệu thô của Cloud + cách Zeno hiểu (đối chiếu khi số liệu nghi sai)
router.get('/diagnostics', async (req, res) => {
  const { deviceId } = req.query;
  const perm = await checkDeviceReadPermission(req, deviceId);
  if (!perm.ok) return res.status(perm.status).json({ code: perm.status, success: false, message: perm.message });
  try {
    const result = await liveCloud.getDeviceDiagnostics(perm.token, perm.deviceId || deviceId);
    return res.json(result);
  } catch (e) {
    return res.status(502).json({ code: -1, success: false, message: `Không lấy được dữ liệu chẩn đoán: ${e.message}` });
  }
});

// 5.6. Thu Nạp Thiết Bị Mới (Tra cứu theo Mã DTU làm gốc ➔ Inverter SN ➔ Suy ra Trạm thật)
router.post('/claim-device', async (req, res) => {
  const { dtuCode, serialNumber, stationName, installer, customer } = req.body;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');

  if (!dtuCode && !serialNumber) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập Mã DTU (Datalogger) hoặc Số Serial Biến Tần!' });
  }

  const cleanDtu = String(dtuCode || serialNumber || '').trim();
  const cleanSn = String(serialNumber || cleanDtu).trim();

  // 0. Ai đang thu nạp? Server tự quyết định đại lý phụ trách, KHÔNG tin giá trị installer/customer client gửi lên
  //    (bản cũ của app gửi cứng installer = 'tuan_solar' => máy của ai cũng bị gán cho đại lý đó)
  const claimer = String(liveCloud.getAccountFromToken(token) || '').toLowerCase().trim();
  const claimerRole = deviceOwnership.getUserRole(claimer);
  if (!claimer || !liveCloud.getIssuedSession(token)) {
    return res.status(401).json({ success: false, message: 'Cần đăng nhập để thêm thiết bị.' });
  }
  if (claimerRole.isEndUser) {
    return res.status(403).json({ success: false, message: 'Tài khoản người dùng cuối không thêm thiết bị được. Vui lòng nhờ đại lý thêm máy rồi gán cho bạn.' });
  }
  const claimerIsMaster = claimerRole.userType === 1;
  const knownDealer = (acc) => {
    const a = String(acc || '').toLowerCase().trim();
    return a && a !== 'sungo.vn' && deviceOwnership.data?.users?.[a] ? a : '';
  };
  const finalInstaller = claimerIsMaster ? knownDealer(installer) : claimer;
  const finalCustomer = claimerIsMaster ? String(customer || '').toLowerCase().trim() : claimer;

  // 1. Tra cứu trực tiếp trên Server Hãng theo DTU và SN
  let matchedCloudDevice = null;
  let matchedCloudStation = null;

  try {
    const cloudStations = await liveCloud.getUserStationsAndDevices(token);
    if (Array.isArray(cloudStations)) {
      for (const st of cloudStations) {
        const foundDev = (st.devices || []).find(d => 
          (d.dtuCode && d.dtuCode.toLowerCase() === cleanDtu.toLowerCase()) ||
          (d.serialNumber && d.serialNumber.toLowerCase() === cleanSn.toLowerCase())
        );
        if (foundDev) {
          matchedCloudDevice = foundDev;
          matchedCloudStation = st;
          break;
        }
      }
    }
    if (!matchedCloudStation && deviceOwnership.data?.users?.[claimer]?.zenoNativeAccount === true) {
      const dtuLookup = await liveCloud.getStationByDtu(cleanDtu).catch(() => null);
      if (dtuLookup) {
        matchedCloudStation = dtuLookup;
        matchedCloudDevice = (dtuLookup.devices || [])[0] || {
          deviceId: dtuLookup.deviceId || null,
          serialNumber: dtuLookup.serialNumber || cleanSn,
          dtuCode: dtuLookup.dtuCode || cleanDtu,
          isOnline: dtuLookup.isOnline !== false
        };
      }
    }
  } catch (e) {
    console.warn('[Claim Device Cloud Search Warn]:', e.message);
  }

  const isMatchedOnCloud = Boolean(matchedCloudDevice && matchedCloudStation);

  // Máy đã có người khác thu nạp => không cho chiếm (trừ Tổng, hoặc máy nằm trong chính tài khoản Sun Wise của người thêm)
  const already = deviceOwnership.findClaimedDevice(cleanDtu, cleanSn);
  if (already && !claimerIsMaster && !(isMatchedOnCloud && matchedCloudStation.fromOwnCloud)) {
    const owners = [already.installer, already.customer]
      .map(x => String(x || '').toLowerCase().trim())
      .filter(x => x && x !== 'sungo.vn' && x !== 'none');
    if (owners.length && !owners.includes(claimer)) {
      return res.status(409).json({ success: false, message: 'Thiết bị này đã được một tài khoản khác thêm vào Zeno. Liên hệ Tổng (sungo.vn) nếu cần chuyển máy.' });
    }
  }
  const realDeviceId = matchedCloudDevice ? matchedCloudDevice.deviceId : null;
  const realStationId = matchedCloudStation ? matchedCloudStation.stationId : null;
  const resolvedStationName = stationName || (matchedCloudStation ? matchedCloudStation.stationName : `Trạm DTU ${cleanDtu.slice(-6)}`);

  // 2. Lưu thông tin thiết bị
  const newDevice = deviceOwnership.claimDevice({
    dtuCode: cleanDtu,
    serialNumber: cleanSn,
    stationName: resolvedStationName,
    distributor: 'sungo.vn',
    installer: finalInstaller,
    customer: finalCustomer,
    realDeviceId,
    realStationId,
    isOnline: isMatchedOnCloud ? (matchedCloudDevice.isOnline !== false) : false
  });

  if (!claimerIsMaster && newDevice?.stationId) deviceOwnership.rememberStationDealer(newDevice.stationId, claimer);
  liveCloud.invalidateStationsCache();

  res.json({
    success: true,
    code: 0,
    isMatchedOnCloud,
    message: isMatchedOnCloud
      ? `⚡ Đã tìm thấy và kết nối thành công với biến tần trên Cloud Hãng (Trạm: ${resolvedStationName}, DTU: ${cleanDtu})!`
      : `📡 Đã lưu thông tin DTU [${cleanDtu}] & SN [${cleanSn}]. Trạng thái hiện tại: OFFLINE (Chờ cục DTU phát WiFi gửi dữ liệu lên Cloud Hãng).`,
    data: newDevice
  });
});

const realWifiService = require('../services/realWifiService');

// 5.6.0. Tra cứu thông tin trạm và thiết bị từ Cloud Hãng bằng Mã DTU
router.post('/lookup-dtu', async (req, res) => {
  try {
    const { dtuCode } = req.body;
    if (!dtuCode) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập Mã DTU hoặc SN' });
    }

    const cleanDtu = String(dtuCode).trim();
    const station = await liveCloud.getStationByDtu(cleanDtu);
    if (station) {
      return res.json({
        success: true,
        found: true,
        data: station
      });
    }

    return res.json({
      success: true,
      found: false,
      message: 'Không tìm thấy trạm nào khớp với mã DTU này trên máy chủ hãng.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// 5.6.1. Cấu Hình Mạng WiFi Cho Cục Phát Datalogger DTU / Inverter Mới (SmartConfig / SoftAP / BLE)
router.post('/wifi-config', async (req, res) => {
  // TRUNG THỰC: cấu hình Wi-Fi cho DTU phải do ĐIỆN THOẠI gửi trực tiếp tới DTU (Bluetooth hoặc
  // điểm phát SoftAP 10.10.100.254). Máy chủ Cloud không ở cùng mạng với DTU nên không thể làm việc này.
  // Trước đây route này luôn trả "thành công" kèm IP ngẫu nhiên & trạng thái đèn bịa => người dùng tưởng đã cấu hình.
  return res.status(501).json({
    success: false,
    code: 501,
    message: 'Zeno chưa hỗ trợ gửi Wi-Fi xuống DTU (cần giao thức Bluetooth của DTU). Tạm thời hãy cấu hình Wi-Fi bằng app Sun Wise, sau đó quay lại Zeno để liên kết thiết bị bằng mã DTU.'
  });
});


// 5.6.2. Quét Danh Sách Mạng WiFi Thực Tế Từ Phần Cứng Máy Tính
router.get('/wifi-scan', (req, res) => {
  // Chỉ quét được khi server chạy trên máy Mac tại chỗ. Trên Cloud Run không có Wi-Fi => trả danh sách rỗng,
  // KHÔNG trả danh sách mạng bịa sẵn như trước.
  if (process.platform !== 'darwin') {
    return res.json({ success: true, code: 0, data: [], message: 'Máy chủ không quét được Wi-Fi quanh điện thoại. Vui lòng nhập tên mạng (SSID) thủ công.' });
  }
  try {
    const realNetworks = realWifiService.scanRealWifiNetworks();
    const currentConnected = realWifiService.getCurrentConnectedWifi();
    res.json({ success: true, code: 0, currentConnected, data: realNetworks.slice(0, 10) });
  } catch (e) {
    res.json({ success: true, code: 0, data: [], message: 'Không quét được Wi-Fi. Vui lòng nhập SSID thủ công.' });
  }
});


// 5.7. Phân Bổ Thiết Bị Cho Thợ / Khách Hàng (Assign Device)
router.post('/assign-device', async (req, res) => {
  const { deviceId, installer, customer, isConfigLocked } = req.body;
  const updated = deviceOwnership.assignDevice({ deviceId, installer, customer, isConfigLocked });
  if (updated) {
    liveCloud.invalidateStationsCache();
    return res.json({
      success: true,
      code: 0,
      message: 'Cập nhật phân bổ và quyền sở hữu thiết bị thành công!',
      data: updated
    });
  }
  res.status(404).json({ success: false, message: 'Không tìm thấy thiết bị để phân bổ!' });
});

// 5.8. Khóa / Mở Khóa Quyền Cấu Hình (Toggle Configuration Lock)
router.post('/toggle-lock', async (req, res) => {
  const { deviceId, isLocked } = req.body;
  const ok = deviceOwnership.toggleLock(deviceId, isLocked);
  res.json({
    success: ok,
    code: 0,
    message: isLocked ? 'Đã kích hoạt Khóa An Toàn Cấu Hình đối với Chủ nhà!' : 'Đã mở khóa quyền cấu hình Inverter cho Kỹ thuật viên!'
  });
});

// 5.9. Đọc toàn bộ trạng thái cấu hình hiện tại của Inverter từ Cloud
router.get('/config/current', async (req, res) => {
  const { deviceId } = req.query;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  if (!deviceId) return res.status(400).json({ code: 400, success: false, message: 'Thiếu deviceId' });

  try {
    const result = await liveCloud.getCurrentDeviceConfig(token, deviceId);
    if (result) return res.json(result);
  } catch (e) {
    console.warn('[Get Current Config Warn]:', e.message);
    // Không trả cấu hình giả: giao diện phải biết là chưa đọc được từ inverter
    return res.status(502).json({ code: -1, success: false, message: `Không đọc được cấu hình từ Inverter: ${e.message}` });
  }
  res.status(502).json({ code: -1, success: false, message: 'Không đọc được cấu hình từ Inverter' });
});

// 6. Đọc cấu hình thiết bị từ xa (Remote Read Config)
router.post('/config/read', async (req, res) => {
  const { deviceId, key } = req.body;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');

  if (!token || token.startsWith('demo_token')) {
    return res.status(401).json({ code: 401, success: false, message: 'Cần đăng nhập tài khoản thật' });
  }
  try {
    const result = await liveCloud.readDeviceConfig(token, deviceId, key);
    return res.status(result.success ? 200 : 404).json(result);
  } catch (e) {
    return res.status(502).json({ code: -1, success: false, message: e.message });
  }
});

// 6.2. Cài Đặt Thông Số Kỹ Thuật & Đơn Giá Tiền Điện Cho Từng Trạm / Dự Án
router.get('/settings', (req, res) => {
  const { stationId = 'ST-001' } = req.query;
  const data = systemSettings.getStationSettings(stationId);
  res.json({
    code: 0,
    success: true,
    data
  });
});

router.post('/settings', (req, res) => {
  const { stationId = 'ST-001', settings = {} } = req.body;
  const updated = systemSettings.updateStationSettings(stationId, settings);
  liveCloud.invalidateStationsCache();
  res.json({
    code: 0,
    success: true,
    message: `✅ Đã lưu cấu hình đơn giá điện, công suất PV và pin lưu trữ cho trạm [${stationId}] thành công!`,
    data: updated
  });
});

// 6.5. Thống Kê Năng Lượng Đồng Bộ Ngày/Tháng/Năm Từ Cloud Hãng
router.get(['/energy/history', '/energy/stats'], async (req, res) => {
  const { stationId, deviceId, scope = 'MONTH', time } = req.query;
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');

  try {
    const stats = await liveCloud.getEnergyStatistics(token, stationId, scope, time, deviceId || null);
    return res.json({
      code: 0,
      message: 'Success',
      data: stats
    });
  } catch (e) {
    return res.status(500).json({
      code: -1,
      message: e.message
    });
  }
});

// 7. Đồ thị sản lượng 24h (Daily 24h Generation Curve từ Cloud Hãng)
router.get('/history-24h', async (req, res) => {
  const { deviceId, date } = req.query;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  if (!deviceId) return res.status(400).json({ code: 400, success: false, message: 'Thiếu deviceId' });

  const empty = { labels: [], pvData: [], loadData: [], batteryData: [], gridData: [], socData: [], rawList: [] };
  try {
    const list = await liveCloud.getDeviceHistory24h(token, deviceId, date);
    const data = { ...empty, rawList: list || [] };
    for (const item of (list || [])) {
      // Nhãn giờ theo giờ Việt Nam (trước đây theo TZ máy chủ = UTC => lệch 7 tiếng)
      data.labels.push(item.time ? new Date(item.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) : '');
      // null = không có dữ liệu (trước đây thay bằng 0.12 / 0.21 / 0.01 / 100% => số giả)
      data.pvData.push(item.pvPower ?? null);
      data.loadData.push(item.loadPower ?? null);
      data.batteryData.push(item.batteryPower ?? null);
      data.gridData.push(item.gridPower ?? null);
      data.socData.push(item.batterySoc ?? null);
    }
    return res.json({ code: 0, message: 'Success', data });
  } catch (e) {
    console.warn('[History-24h error]:', e.message);
    return res.status(502).json({ code: -1, message: `Không lấy được lịch sử từ Cloud hãng: ${e.message}`, data: empty });
  }
});

// 8. Xóa Trạm & Toàn Bộ Thiết Bị Liên Kết (Bảo Vệ An Toàn Yêu Cầu Nhập Mật Khẩu sungo123)
router.delete('/:stationId', async (req, res) => {
  const { stationId } = req.params;
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');
  const adminPassword = req.body?.adminPassword || req.headers['x-admin-password'] || req.query?.adminPassword;

  const userAccount = liveCloud.getAccountFromToken(token);
  const roleInfo = deviceOwnership.getUserRole(userAccount);

  if (roleInfo.userType !== 1) {
    return res.status(403).json({
      success: false,
      message: 'Chỉ có Quản Trị Viên / Tài Khoản Tổng Master mới có quyền xóa trạm này!'
    });
  }

  try {
    // 1. Kiểm tra mật khẩu an toàn và xóa trong deviceOwnership
    deviceOwnership.deleteStationSafe({ stationId, adminPassword });
    liveCloud.invalidateStationsCache();

    // 2. Xóa trong PostgreSQL nếu có và ghi vào deleted_records
    const targetIdInt = parseInt(stationId, 10);
    if (!isNaN(targetIdInt)) {
      await pool.query('DELETE FROM stations WHERE station_id = $1 OR station_name = $2', [targetIdInt, stationId]).catch(() => null);
    } else {
      await pool.query('DELETE FROM stations WHERE station_name = $1', [stationId]).catch(() => null);
    }
    await pool.query(
      `INSERT INTO deleted_records (record_type, record_key) VALUES ('station', $1) ON CONFLICT DO NOTHING`,
      [String(stationId).toLowerCase()]
    ).catch(() => null);

    return res.json({
      success: true,
      message: `Đã xác nhận mật khẩu đúng! Đã xóa vĩnh viễn trạm [${stationId}] và các thiết bị liên kết thành công!`
    });
  } catch (e) {
    console.error('[Delete Station Error]:', e);
    return res.status(400).json({
      success: false,
      message: e.message || 'Lỗi khi xóa trạm'
    });
  }
});

// 8.1. 👑 Tài Khoản Tổng Thay Đổi Đại Lý Quản Lý Trạm / Máy (POST /api/stations/reassign-dealer)
router.post('/reassign-dealer', async (req, res) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');
  const { stationId, deviceId, newDealerAccount } = req.body;

  const userAccount = liveCloud.getAccountFromToken(token);
  const roleInfo = deviceOwnership.getUserRole(userAccount);

  if (roleInfo.userType !== 1) {
    return res.status(403).json({
      success: false,
      message: 'Chỉ có Tài Khoản Tổng (Master Distributor) mới có quyền phân bổ hoặc thay đổi Đại lý quản lý!'
    });
  }

  try {
    const result = deviceOwnership.reassignStationDealer({
      stationId,
      deviceId,
      newDealerAccount
    });
    liveCloud.invalidateStationsCache();

    // Đồng bộ vào PostgreSQL devices nếu có
    if (newDealerAccount && (stationId || deviceId)) {
      await pool.query(`
        UPDATE devices 
        SET installer = $1 
        WHERE station_id = $2 OR device_id = $3 OR serial_number = $3
      `, [
        newDealerAccount === 'none' ? null : newDealerAccount, 
        stationId || '', 
        deviceId || ''
      ]).catch(() => null);
    }

    return res.json(result);
  } catch (e) {
    console.error('[Reassign Dealer Error]:', e.message);
    return res.status(400).json({
      success: false,
      message: e.message || 'Lỗi khi thay đổi đại lý quản lý'
    });
  }
});

// 8.2. Xóa Thiết Bị An Toàn (Dành Cho Cả Master và Đại Lý) (POST /api/stations/delete-device)
router.post('/delete-device', async (req, res) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');
  const { deviceId, confirmSn, adminPassword } = req.body;

  const userAccount = liveCloud.getAccountFromToken(token);
  const roleInfo = deviceOwnership.getUserRole(userAccount);
  const isMaster = roleInfo.userType === 1;
  const isDealer = roleInfo.userType === 2;

  if (!isMaster && !isDealer) {
    return res.status(403).json({
      success: false,
      message: 'Chỉ có Tổng Phân Phối hoặc Đại Lý phụ trách mới có quyền xóa thiết bị này!'
    });
  }

  try {
    const result = deviceOwnership.deleteDeviceSafe({
      deviceId,
      isMaster,
      dealerAccount: userAccount,
      adminPassword,
      confirmSn
    });
    liveCloud.invalidateStationsCache();

    // Nếu là Master xóa vĩnh viễn, xóa khỏi DB PostgreSQL và ghi vào deleted_records
    if (isMaster && deviceId) {
      await pool.query('DELETE FROM devices WHERE device_id = $1 OR serial_number = $1', [deviceId]).catch(() => null);
      await pool.query(
        `INSERT INTO deleted_records (record_type, record_key) VALUES ('device', $1) ON CONFLICT DO NOTHING`,
        [String(deviceId).toLowerCase()]
      ).catch(() => null);
      if (confirmSn) {
        await pool.query(
          `INSERT INTO deleted_records (record_type, record_key) VALUES ('device', $1) ON CONFLICT DO NOTHING`,
          [String(confirmSn).toLowerCase()]
        ).catch(() => null);
      }
    }

    return res.json(result);
  } catch (e) {
    console.error('[Delete Device Error]:', e.message);
    return res.status(400).json({
      success: false,
      message: e.message || 'Lỗi khi xóa thiết bị'
    });
  }
});

// 9. Danh sách đại lý / thợ kỹ thuật có sẵn cho Master & Gợi ý (GET /api/stations/dealers-list)
router.get('/dealers-list', async (req, res) => {
  try {
    const list = deviceOwnership.getDealersList();
    return res.json({
      success: true,
      dealers: list
    });
  } catch (e) {
    return res.status(500).json({ success: false, message: e.message });
  }
});

// 10. Lấy danh sách các đại lý đã được chia sẻ cho 1 trạm (GET /api/stations/shares)
router.get('/shares', async (req, res) => {
  const { stationId } = req.query;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  const userAccount = liveCloud.getAccountFromToken(token);

  if (!stationId) {
    return res.status(400).json({ success: false, message: 'Thiếu tham số stationId!' });
  }

  const shares = deviceOwnership.getStationShares(stationId, userAccount);
  return res.json({
    success: true,
    stationId,
    shares
  });
});

// 11. Chủ nhà chia sẻ quyền xem & cài đặt trạm cho đại lý (POST /api/stations/share)
router.post('/share', async (req, res) => {
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  const userAccount = liveCloud.getAccountFromToken(token);

  const { stationId, dealerIdentifier, permissions = ['VIEW', 'CONFIG'] } = req.body;

  if (!stationId || !dealerIdentifier) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng cung cấp mã trạm và Mã Đại Lý hoặc Email đại lý!'
    });
  }

  try {
    const result = deviceOwnership.shareStation({
      stationId,
      customerAccount: userAccount,
      dealerIdentifier,
      permissions
    });
    liveCloud.invalidateStationsCache();

    return res.json(result);
  } catch (e) {
    console.error('[Share Station Error]:', e.message);
    return res.status(400).json({
      success: false,
      message: e.message || 'Lỗi khi chia sẻ trạm cho đại lý'
    });
  }
});

// 12. Chủ nhà thu hồi quyền truy cập của đại lý (POST /api/stations/unshare)
router.post('/unshare', async (req, res) => {
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  const userAccount = liveCloud.getAccountFromToken(token);

  const { stationId, dealerAccount } = req.body;

  if (!stationId || !dealerAccount) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng cung cấp mã trạm và tài khoản đại lý cần thu hồi!'
    });
  }

  try {
    const result = deviceOwnership.revokeStationShare({
      stationId,
      dealerAccount,
      customerAccount: userAccount
    });
    liveCloud.invalidateStationsCache();

    return res.json(result);
  } catch (e) {
    console.error('[Unshare Station Error]:', e.message);
    return res.status(500).json({
      success: false,
      message: e.message || 'Lỗi khi thu hồi quyền đại lý'
    });
  }
});

module.exports = router;
