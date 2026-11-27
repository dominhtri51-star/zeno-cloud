const fs = require('fs');
const path = require('path');
const security = require('../utils/security');
const gcsStore = require('../utils/gcsStore');

const GCS_CONFIG_PATH = 'config/device_ownership.json';

class DeviceOwnershipService {
  constructor() {
    const baseDataDir = process.env.ZENO_TEST_DATA_DIR || path.join(__dirname, '../../data');
    this.storageFile = path.join(baseDataDir, 'device_ownership.json');
    this.data = this.loadData();
    this.uploadTimer = null;
    this.readyPromise = this.initCloudSync();
    gcsStore.startGenerationPoller([
      {
        remotePath: GCS_CONFIG_PATH,
        onRemoteUpdate: (parsed) => {
          if (parsed && typeof parsed === 'object' && parsed.devices) {
            this.data = DeviceOwnershipService.normalizeData(parsed);
            this._writeLocalFileSync();
            console.log('☁️ [CloudSync] Đã cập nhật phân quyền mới nhất từ instance khác qua GCS!');
          }
        }
      }
    ], 60000);
  }

  static normalizeData(parsed) {
    if (!parsed || typeof parsed !== 'object') return parsed;
    if (!parsed.deletedStations) parsed.deletedStations = [];
    if (!parsed.deletedDevices) parsed.deletedDevices = [];
    if (!parsed.deletedUsers) parsed.deletedUsers = [];
    if (!parsed.dealerDeletedDevices) parsed.dealerDeletedDevices = {};
    if (!parsed.shares) parsed.shares = [];
    if (!parsed.endUsers || typeof parsed.endUsers !== 'object') parsed.endUsers = {};
    if (!parsed.stationDealers || typeof parsed.stationDealers !== 'object') parsed.stationDealers = {};
    if (!parsed.users || typeof parsed.users !== 'object') parsed.users = {};
    if (!parsed.devices || typeof parsed.devices !== 'object') parsed.devices = {};
    DeviceOwnershipService.dropBogusInstallers(parsed);
    return parsed;
  }

  _writeLocalFileSync() {
    const dir = path.dirname(this.storageFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.storageFile, JSON.stringify(this.data, null, 2), 'utf8');
  }

  async initCloudSync() {
    if (!gcsStore.isEnabled()) return;
    try {
      const res = await gcsStore.downloadJson(GCS_CONFIG_PATH);
      if (res.loaded && res.data && typeof res.data === 'object' && res.data.devices) {
        this.data = DeviceOwnershipService.normalizeData(res.data);
        this._writeLocalFileSync();
        console.log('☁️ [CloudSync] Đã đồng bộ cấu hình phân quyền bền vững từ Google Cloud Storage!');
      }
    } catch (e) {
      console.warn('⚠️ [CloudSync] Không thể nạp từ GCS (dùng local fallback):', e.message);
    }
  }

  syncToCloud() {
    gcsStore.scheduleSaveJson(GCS_CONFIG_PATH, () => this.data, 800, 'cấu hình phân quyền');
  }

  loadData() {
    try {
      if (fs.existsSync(this.storageFile)) {
        const raw = fs.readFileSync(this.storageFile, 'utf8');
        const parsed = JSON.parse(raw);
        return DeviceOwnershipService.normalizeData(parsed);
      }
    } catch (e) {
      console.warn('[DeviceOwnership] Không thể đọc device_ownership.json:', e.message);
    }
    return {
      deletedStations: [],
      deletedDevices: [],
      deletedUsers: [],
      dealerDeletedDevices: {},
      shares: [],
      users: {
        'sungo.vn': { userType: 1, roleName: '👑 Tổng Phân Phối (Distributor)', userName: 'SUNGO SOLAR VIỆT NAM (Master)', company: 'SUNGO Clean Energy Corp', cloudPassword: 'sungo@100%', zenoPassword: 'sungo123' },
        'sungo123': { userType: 3, roleName: '🏠 Người Tiêu Dùng Cuối (End-User)', userName: 'Khách Hàng sungo123', company: 'Hộ Gia Đình', cloudPassword: 'sungo123', zenoPassword: 'sungo123' },
        'zeno_admin': { userType: 1, roleName: '👑 Tổng Phân Phối (Distributor)', userName: 'Zeno System Admin', company: 'Zeno Clean Energy Corp', cloudPassword: 'admin123', zenoPassword: 'sungo123' },
        'newtech.sg': { userType: 2, roleName: '🏢 Đại Lý (Dealer)', userName: 'Đại Lý Newtech Solar (Nguyễn Hồng Sơn)', company: 'Newtech Solar Sài Gòn', cloudPassword: '123456', zenoPassword: 'sungo123' },
        'tuan_solar': { userType: 2, roleName: '🏢 Đại Lý (Dealer)', userName: 'Phạm Minh Tuấn (Kỹ thuật)', company: 'Tuấn Solar Miền Nam', cloudPassword: '123456', zenoPassword: 'sungo123' },
        'thodien_mientay': { userType: 2, roleName: '🏢 Đại Lý (Dealer)', userName: 'Đại Lý Trần Văn Hưng (Miền Tây)', company: 'Thợ Điện Miền Tây', cloudPassword: '123456', zenoPassword: 'sungo123' },
        'dungkiep': { userType: 3, roleName: '🏠 Người Tiêu Dùng Cuối (End-User)', userName: 'Chủ Hộ zenoPlant (Dũng Kiệp)', company: 'Gia đình', cloudPassword: '123456', zenoPassword: 'sungo123' },
        'vothehien1006': { userType: 3, roleName: '🏠 Người Tiêu Dùng Cuối (End-User)', userName: 'Khách Hàng Võ Thế Hiển', company: 'Gia đình', cloudPassword: '123456', zenoPassword: 'sungo123' }
      },
      devices: {
        '465132145264787456': {
          deviceId: '465132145264787456',
          serialNumber: '3528214760-1',
          dtuCode: '35282147608648059097',
          stationName: 'canh',
          distributor: 'sungo.vn',
          installer: '',
          customer: 'sungo123',
          isConfigLocked: true,
          status: 'ONLINE'
        },
        '498807992030822400': {
          deviceId: '498807992030822400',
          serialNumber: '5037108978-1',
          dtuCode: '50371089784075173825',
          stationName: 'zenoPlant',
          distributor: 'sungo.vn',
          installer: '',
          customer: 'dungkiep',
          isConfigLocked: true,
          status: 'ONLINE'
        },
        '495450468187602944': {
          deviceId: '495450468187602944',
          serialNumber: '4163930009-1',
          dtuCode: '41639300099725757805',
          stationName: 'Hien_newtech.sgPlant',
          distributor: 'sungo.vn',
          installer: '',
          customer: 'vothehien1006',
          isConfigLocked: true,
          status: 'ONLINE'
        },
        '178817432746814411': {
          deviceId: '178817432746814411',
          serialNumber: '6074969919-1',
          dtuCode: '60749699196447581049',
          stationName: 'phúc trung',
          distributor: 'sungo.vn',
          installer: '',
          customer: '',
          isConfigLocked: true,
          status: 'ONLINE'
        }
      }
    };
  }

  saveData() {
    try {
      gcsStore.markDirty(GCS_CONFIG_PATH);
      this._writeLocalFileSync();
      this.syncToCloud();
    } catch (e) {
      console.warn('[DeviceOwnership] Lỗi ghi device_ownership.json:', e.message);
    }
  }

  // Kiểm tra blacklist xóa trạm THEO MÃ TRẠM (STATION ID) DUY NHẤT
  isStationDeleted(stationId) {
    if (!stationId) return false;
    const target = String(stationId).trim();
    if (!this.data.deletedStations) return false;
    return this.data.deletedStations.some(s => String(s).trim() === target);
  }

  isDeviceDeleted(deviceIdOrSn, dealerAccount = null) {
    if (!deviceIdOrSn) return false;
    const target = String(deviceIdOrSn).toLowerCase().trim();
    
    // 1. Kiểm tra Global Deleted (Master xóa)
    if (this.data.deletedDevices && this.data.deletedDevices.some(d => String(d).toLowerCase().trim() === target)) {
      return true;
    }

    // 2. Kiểm tra Dealer Deleted (Đại lý xóa quyền phụ trách)
    if (dealerAccount && this.data.dealerDeletedDevices && this.data.dealerDeletedDevices[dealerAccount.toLowerCase()]) {
      const dealerList = this.data.dealerDeletedDevices[dealerAccount.toLowerCase()];
      if (Array.isArray(dealerList) && dealerList.some(d => String(d).toLowerCase().trim() === target)) {
        return true;
      }
    }

    return false;
  }

  isUserDeleted(accountOrId) {
    if (!accountOrId) return false;
    const target = String(accountOrId).toLowerCase().trim();
    if (!this.data.deletedUsers) return false;
    return this.data.deletedUsers.some(u => String(u).toLowerCase().trim() === target);
  }

  getUserRole(account) {
    const acc = String(account || '').toLowerCase().trim();

    // 1. CẤP 1: 👑 TỔNG PHÂN PHỐI / MASTER ADMIN (sungo.vn, sungo, admin, zeno_admin, master, root)
    if (
      acc === 'sungo.vn' || 
      acc === 'sungo' || 
      acc === 'admin@sungo.vn' || 
      acc === 'zeno_admin' || 
      acc === 'admin' ||
      acc === 'master' ||
      acc === 'root'
      // ĐÃ BỎ: acc.includes('master') / includes('distributor') — ai đăng ký tên "abcmaster" là thành Tổng
    ) {
      return {
        userType: 1,
        roleName: '👑 Tổng Phân Phối (Distributor)',
        userName: 'SUNGO SOLAR VIỆT NAM (Master)',
        company: 'SUNGO Clean Energy Corp',
        canConfig: true,
        canAssign: true,
        canViewAll: true
      };
    }

    // 2. CẤP 3: 🏠 NGƯỜI DÙNG CUỐI — tài khoản do ĐẠI LÝ tạo trên server Zeno, gắn với từng trạm
    const eu = this.getEndUser(acc);
    if (eu) {
      const stations = Array.isArray(eu.stations) ? eu.stations : [];
      return {
        userType: 3,
        isEndUser: true,
        roleName: '🏠 Người Dùng Cuối',
        userName: eu.displayName || acc,
        company: 'Người dùng cuối',
        dealerAccount: eu.dealerAccount,
        stations: stations.map(s => ({ stationId: String(s.stationId), stationName: s.stationName || '', permission: s.permission === 'CONFIG' ? 'CONFIG' : 'VIEW' })),
        canConfig: stations.some(s => s.permission === 'CONFIG'),
        canAssign: false,
        canViewAll: false
      };
    }

    // 3. Tài khoản quản trị Zeno được đánh dấu userType 1 trong bảng users
    if (this.data.users && this.data.users[acc] && this.data.users[acc].userType === 1) {
      const u = this.data.users[acc];
      return {
        userType: 1,
        roleName: '👑 Tổng Phân Phối (Distributor)',
        userName: u.userName || acc,
        company: u.company || 'Zeno',
        canConfig: true,
        canAssign: true,
        canViewAll: true
      };
    }

    // 4. CẤP 2: 🏢 ĐẠI LÝ — MỌI tài khoản Sun Wise (Cloud hãng) đều là đại lý.
    //    Đại lý thấy toàn bộ trạm/máy trong tài khoản Sun Wise của mình và tạo người dùng cuối cho từng trạm.
    //    (Trước đây vai trò được đoán theo tên tài khoản — chứa "solar", "tho"... => đại lý, còn lại là khách.)
    const u = this.data.users?.[acc];
    return {
      userType: 2,
      roleName: '🏢 Đại Lý (Tài khoản Sun Wise)',
      userName: u?.userName || acc,
      company: u?.company || 'Đại lý',
      canConfig: true,
      canAssign: true,
      canViewAll: false
    };
  }

  // ======================= NGƯỜI DÙNG CUỐI (tài khoản sinh ra trên server Zeno) =======================
  // data.endUsers[account] = {
  //   account, displayName, phone, passwordHash, dealerAccount, disabled,
  //   stations: [{ stationId, stationName, permission: 'VIEW'|'CONFIG', deviceIds: [], serialNumbers: [] }],
  //   createdAt, updatedAt, lastLoginAt
  // }
  _endUsers() {
    if (!this.data.endUsers || typeof this.data.endUsers !== 'object') this.data.endUsers = {};
    return this.data.endUsers;
  }

  static normalizeAccount(account) {
    return String(account || '').trim().toLowerCase();
  }

  getEndUser(account) {
    const acc = DeviceOwnershipService.normalizeAccount(account);
    if (!acc) return null;
    const map = this._endUsers();
    if (map[acc]) return map[acc];
    // Đăng nhập bằng số điện thoại
    return Object.values(map).find(u => u.phone && String(u.phone).replace(/\s+/g, '') === acc.replace(/\s+/g, '')) || null;
  }

  // Thông tin an toàn để trả về client (không có mật khẩu)
  publicEndUser(u) {
    if (!u) return null;
    return {
      account: u.account,
      displayName: u.displayName || '',
      phone: u.phone || '',
      dealerAccount: u.dealerAccount,
      disabled: Boolean(u.disabled),
      stations: (u.stations || []).map(s => ({ stationId: String(s.stationId), stationName: s.stationName || '', permission: s.permission === 'CONFIG' ? 'CONFIG' : 'VIEW', deviceCount: (s.deviceIds || []).length })),
      createdAt: u.createdAt || null,
      updatedAt: u.updatedAt || null,
      lastLoginAt: u.lastLoginAt || null
    };
  }

  listEndUsers(dealerAccount = null) {
    const d = dealerAccount ? DeviceOwnershipService.normalizeAccount(dealerAccount) : null;
    return Object.values(this._endUsers())
      .filter(u => !d || u.dealerAccount === d)
      .sort((a, b) => String(a.account).localeCompare(String(b.account)));
  }

  // Kiểm tra tên tài khoản hợp lệ & chưa bị dùng
  validateNewEndUserAccount(account) {
    const acc = DeviceOwnershipService.normalizeAccount(account);
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(acc)) {
      return 'Tên đăng nhập 3–32 ký tự, chỉ gồm chữ thường không dấu, số và . _ -';
    }
    if (['sungo.vn', 'sungo', 'admin', 'zeno_admin', 'master', 'root', 'admin@sungo.vn'].includes(acc)) return 'Tên đăng nhập này được hệ thống giữ lại.';
    if (this._endUsers()[acc]) return 'Tên đăng nhập đã tồn tại.';
    if (this.data.users && this.data.users[acc]) return 'Tên này đang là một tài khoản Sun Wise/đại lý. Hãy chọn tên khác.';
    return null;
  }

  static normalizeStations(stations) {
    const seen = new Set();
    const out = [];
    for (const s of Array.isArray(stations) ? stations : []) {
      const id = String(s?.stationId || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        stationId: id,
        stationName: String(s.stationName || '').slice(0, 120),
        permission: s.permission === 'CONFIG' ? 'CONFIG' : 'VIEW',
        deviceIds: (s.deviceIds || []).map(String).filter(Boolean),
        serialNumbers: (s.serialNumbers || []).map(String).filter(Boolean)
      });
    }
    return out;
  }

  createEndUser({ account, password, displayName = '', phone = '', dealerAccount, stations = [] }) {
    const acc = DeviceOwnershipService.normalizeAccount(account);
    const err = this.validateNewEndUserAccount(acc);
    if (err) throw new Error(err);
    if (!password || String(password).length < 6) throw new Error('Mật khẩu tối thiểu 6 ký tự.');
    const dealer = DeviceOwnershipService.normalizeAccount(dealerAccount);
    if (!dealer) throw new Error('Thiếu tài khoản đại lý.');
    const cleanPhone = String(phone || '').replace(/[^0-9+]/g, '');
    if (cleanPhone && this.getEndUser(cleanPhone)) throw new Error('Số điện thoại đã được dùng cho người dùng khác.');
    const now = new Date().toISOString();
    const u = {
      account: acc,
      displayName: String(displayName || '').slice(0, 80),
      phone: cleanPhone,
      passwordHash: security.hashPassword(String(password)),
      dealerAccount: dealer,
      disabled: false,
      stations: DeviceOwnershipService.normalizeStations(stations),
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null
    };
    this._endUsers()[acc] = u;
    this.saveData();
    return u;
  }

  updateEndUser(account, patch = {}) {
    const acc = DeviceOwnershipService.normalizeAccount(account);
    const u = this._endUsers()[acc];
    if (!u) throw new Error('Không tìm thấy người dùng.');
    if (patch.displayName !== undefined) u.displayName = String(patch.displayName || '').slice(0, 80);
    if (patch.phone !== undefined) {
      const cleanPhone = String(patch.phone || '').replace(/[^0-9+]/g, '');
      const other = cleanPhone ? this.getEndUser(cleanPhone) : null;
      if (other && other.account !== acc) throw new Error('Số điện thoại đã được dùng cho người dùng khác.');
      u.phone = cleanPhone;
    }
    if (patch.password !== undefined && patch.password !== null && patch.password !== '') {
      if (String(patch.password).length < 6) throw new Error('Mật khẩu tối thiểu 6 ký tự.');
      u.passwordHash = security.hashPassword(String(patch.password));
      u.passwordChangedAt = new Date().toISOString(); // phiên đăng nhập cũ hết hiệu lực
    }
    if (patch.disabled !== undefined) u.disabled = Boolean(patch.disabled);
    if (patch.stations !== undefined) u.stations = DeviceOwnershipService.normalizeStations(patch.stations);
    u.updatedAt = new Date().toISOString();
    this.saveData();
    return u;
  }

  deleteEndUser(account) {
    const acc = DeviceOwnershipService.normalizeAccount(account);
    const map = this._endUsers();
    if (!map[acc]) return false;
    delete map[acc];
    this.saveData();
    return true;
  }

  /**
   * Tự xóa tài khoản của chính người dùng đang đăng nhập (Chuẩn Apple App Store Guideline 5.1.1(v)).
   * Bảo vệ tuyệt đối tài khoản Tổng (sungo.vn / userType === 1) và giữ nguyên thiết bị vật lý của đại lý.
   */
  deleteOwnAccount(account) {
    const acc = DeviceOwnershipService.normalizeAccount(account);
    if (!acc) throw new Error('Thiếu thông tin tài khoản.');
    const role = this.getUserRole(acc);
    if (acc === 'sungo.vn' || role.userType === 1) {
      throw new Error('Không thể tự xóa tài khoản Quản trị viên Tổng phân phối.');
    }

    let removed = false;
    const euMap = this._endUsers();
    if (euMap[acc]) {
      delete euMap[acc];
      removed = true;
    }

    if (!this.data.deletedUsers) this.data.deletedUsers = [];
    if (this.data.users) {
      for (const key of Object.keys(this.data.users)) {
        if (key.toLowerCase() === acc) {
          delete this.data.users[key];
          removed = true;
        }
      }
    }

    // Nếu không phải người dùng cuối do đại lý tạo, ghi nhận vào danh sách tài khoản đã xóa
    if (!role.isEndUser && !this.data.deletedUsers.includes(acc)) {
      this.data.deletedUsers.push(acc);
      removed = true;
    }

    // Chỉ gỡ liên kết tài khoản khỏi thiết bị/chia sẻ trên Zeno, KHÔNG xóa trạm hay máy vật lý của đại lý
    for (const dev of Object.values(this.data.devices || {})) {
      if (dev.customer && String(dev.customer).toLowerCase() === acc) dev.customer = '';
      if (dev.installer && String(dev.installer).toLowerCase() === acc) dev.installer = '';
    }
    if (Array.isArray(this.data.shares)) {
      this.data.shares = this.data.shares.filter(sh => {
        const c = String(sh.customerAccount || '').toLowerCase();
        const d = String(sh.dealerAccount || '').toLowerCase();
        return c !== acc && d !== acc;
      });
    }

    this.saveData();
    return { success: true, deletedAccount: acc, removed };
  }

  verifyEndUserLogin(identity, password) {
    const u = this.getEndUser(identity);
    if (!u || !password) return null;
    if (!security.verifyPassword(String(password), u.passwordHash)) return null;
    return u;
  }

  touchEndUserLogin(account) {
    const u = this._endUsers()[DeviceOwnershipService.normalizeAccount(account)];
    if (u) { u.lastLoginAt = new Date().toISOString(); this.saveData(); }
  }

  /**
   * Quyền của người dùng cuối trên 1 trạm/thiết bị. Trả 'CONFIG' | 'VIEW' | null (không có quyền).
   * Tra theo stationId, hoặc theo deviceId / số serial của thiết bị thuộc trạm đã gán.
   */
  endUserPermission(account, { stationId = null, deviceId = null } = {}) {
    const u = this._endUsers()[DeviceOwnershipService.normalizeAccount(account)];
    if (!u || u.disabled) return null;
    const sId = stationId ? String(stationId) : null;
    const dId = deviceId ? String(deviceId) : null;
    for (const s of u.stations || []) {
      if (sId && String(s.stationId) === sId) return s.permission === 'CONFIG' ? 'CONFIG' : 'VIEW';
      if (dId && ((s.deviceIds || []).includes(dId) || (s.serialNumbers || []).includes(dId))) return s.permission === 'CONFIG' ? 'CONFIG' : 'VIEW';
    }
    // deviceId có thể là thiết bị đã thu nạp trong kho thiết bị Zeno => suy ra trạm
    if (dId) {
      const dev = Object.values(this.data.devices || {}).find(d => String(d.deviceId) === dId || d.serialNumber === dId);
      if (dev && dev.stationId) return this.endUserPermission(account, { stationId: dev.stationId });
    }
    return null;
  }

  // Cập nhật danh sách thiết bị của trạm đã gán (đại lý thêm máy mới vào trạm => người dùng cuối thấy luôn)
  syncEndUserStationDevices(account, stationId, devices = []) {
    const u = this._endUsers()[DeviceOwnershipService.normalizeAccount(account)];
    if (!u) return;
    const st = (u.stations || []).find(x => String(x.stationId) === String(stationId));
    if (!st) return;
    const ids = devices.map(d => String(d.deviceId || '')).filter(x => x && !x.startsWith('DEV-'));
    const sns = devices.map(d => String(d.serialNumber || '')).filter(Boolean);
    const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
    if (ids.length && (!same(ids, st.deviceIds || []) || !same(sns, st.serialNumbers || []))) {
      st.deviceIds = ids;
      st.serialNumbers = sns;
      this.saveData();
    }
  }

  // Ghi nhớ trạm nào thuộc tài khoản Sun Wise (đại lý) nào — để chọn đúng token Cloud khi người dùng cuối xem
  rememberStationDealer(stationId, dealerAccount) {
    if (!stationId || !dealerAccount) return;
    if (!this.data.stationDealers) this.data.stationDealers = {};
    const sId = String(stationId);
    const d = DeviceOwnershipService.normalizeAccount(dealerAccount);
    if (this.data.stationDealers[sId] !== d) {
      this.data.stationDealers[sId] = d;
      this._stationDealersDirty = true;
    }
  }

  flushStationDealers() {
    if (this._stationDealersDirty) {
      this._stationDealersDirty = false;
      this.saveData();
    }
  }

  getStationDealer(stationId) {
    return this.data.stationDealers?.[String(stationId)] || null;
  }

  canUserConfig(userType, account, deviceId) {
    if (userType === 1) return true; // Tổng phân phối full quyền
    if (userType === 2) return true; // Đại lý có quyền cài đặt thông số biến tần cho trạm phụ trách / được chia sẻ
    // userType === 3 (Người tiêu dùng cuối) -> Tuyệt đối không được can thiệp cấu hình thô Inverter
    return false;
  }

  // Bản cũ của màn "Thêm thiết bị" gửi cứng installer = 'tuan_solar' => máy của ai thêm vào cũng bị gán cho đại lý đó.
  // Xóa giá trị đó khi tài khoản tuan_solar không thật sự tồn tại trong kho người dùng.
  static dropBogusInstallers(data) {
    const BOGUS = ['tuan_solar'];
    let n = 0;
    for (const d of Object.values(data.devices || {})) {
      const inst = String(d.installer || '').toLowerCase().trim();
      if (BOGUS.includes(inst) && !(data.users && data.users[inst])) { d.installer = ''; n++; }
    }
    if (Array.isArray(data.shares)) {
      const before = data.shares.length;
      data.shares = data.shares.filter(s => !(BOGUS.includes(String(s.dealerAccount || '').toLowerCase()) && !(data.users && data.users[String(s.dealerAccount).toLowerCase()])));
      n += before - data.shares.length;
    }
    return n;
  }

  // Thiết bị đã thu nạp theo DTU / SN (khớp tuyệt đối, không đoán theo tiền tố)
  findClaimedDevice(dtuCode, serialNumber) {
    const dtu = String(dtuCode || '').trim().toLowerCase();
    const sn = String(serialNumber || '').trim().toLowerCase();
    return Object.values(this.data.devices || {}).find(d =>
      (dtu && String(d.dtuCode || '').toLowerCase() === dtu) || (sn && String(d.serialNumber || '').toLowerCase() === sn)) || null;
  }

  // Trạm do tài khoản này thu nạp trong Zeno (chưa chắc có trên Cloud Sun Wise) — để đại lý gán cho người dùng cuối
  claimedStationsFor(account) {
    const acc = DeviceOwnershipService.normalizeAccount(account);
    if (!acc) return [];
    const byId = new Map();
    for (const d of Object.values(this.data.devices || {})) {
      const mine = [d.installer, d.customer].some(x => String(x || '').toLowerCase().trim() === acc);
      if (!mine) continue;
      const sId = String(d.stationId || d.deviceId || '');
      if (!sId || this.isStationDeleted(sId)) continue;
      if (this.isDeviceDeleted(d.deviceId, acc) || this.isDeviceDeleted(d.serialNumber, acc)) continue;
      if (!byId.has(sId)) byId.set(sId, { stationId: sId, stationName: d.stationName || `Trạm DTU ${String(d.dtuCode || '').slice(-6)}`, installedCapacity: '', address: '', devices: [], source: 'zeno' });
      byId.get(sId).devices.push({ deviceId: String(d.deviceId || ''), serialNumber: d.serialNumber || '', dtuCode: d.dtuCode || '', deviceName: d.deviceName || '' });
    }
    return [...byId.values()];
  }

  claimDevice({ dtuCode, serialNumber, stationName, distributor = 'sungo.vn', installer = '', customer = '', realDeviceId = null, realStationId = null, isOnline = false }) {
    this.data = this.loadData();
    const cleanDtu = String(dtuCode || serialNumber || '').trim();
    const cleanSn = String(serialNumber || cleanDtu).trim();

    // Tìm xem thiết bị đã có trong danh sách chưa theo Mã DTU hoặc SN
    let existingKey = Object.keys(this.data.devices || {}).find(k => {
      const d = this.data.devices[k];
      return (d.dtuCode && d.dtuCode === cleanDtu) || (d.serialNumber && d.serialNumber === cleanSn);
    });

    const baseNum = Date.now().toString() + Math.floor(10000 + Math.random() * 90000).toString();
    const deviceId = realDeviceId ? String(realDeviceId) : (existingKey || baseNum.substring(0, 18));
    const stationId = realStationId ? String(realStationId) : (this.data.devices[deviceId]?.stationId || (BigInt(deviceId) - 256000n).toString());

    this.data.devices[deviceId] = {
      deviceId,
      dtuCode: cleanDtu,
      serialNumber: cleanSn,
      stationId,
      stationName: stationName || `Trạm DTU ${cleanDtu.slice(-6)}`,
      distributor: 'sungo.vn',
      installer: installer || '',
      customer: customer || '',
      isConfigLocked: false,
      status: isOnline ? 'ONLINE' : 'OFFLINE',
      claimedAt: new Date().toISOString()
    };
    this.saveData();
    return this.data.devices[deviceId];
  }

  deleteStation(stationId) {
    if (!stationId) return false;
    const target = String(stationId).trim();
    let deletedCount = 0;
    
    // Xóa tất cả các thiết bị thuộc trạm này THEO STATION ID DUY NHẤT
    Object.keys(this.data.devices).forEach(devId => {
      const dev = this.data.devices[devId];
      const matchId = String(dev.stationId || '').trim() === target;
      const matchDevId = String(dev.deviceId || '').trim() === target;
      if (matchId || matchDevId) {
        delete this.data.devices[devId];
        deletedCount++;
      }
    });

    if (deletedCount > 0) {
      this.saveData();
      return true;
    }
    return false;
  }

  deleteDevice(deviceIdOrSn) {
    if (!deviceIdOrSn) return false;
    const target = String(deviceIdOrSn).toLowerCase().trim();
    let foundKey = null;

    Object.keys(this.data.devices).forEach(devId => {
      const dev = this.data.devices[devId];
      if (
        String(dev.deviceId).toLowerCase() === target ||
        String(dev.serialNumber).toLowerCase() === target ||
        String(dev.dtuCode).toLowerCase() === target
      ) {
        foundKey = devId;
      }
    });

    if (foundKey) {
      delete this.data.devices[foundKey];
      this.saveData();
      return true;
    }
    return false;
  }

  assignDevice({ deviceId, installer, customer, isConfigLocked = true }) {
    if (this.data.devices[deviceId]) {
      if (installer !== undefined) this.data.devices[deviceId].installer = installer;
      if (customer !== undefined) this.data.devices[deviceId].customer = customer;
      if (isConfigLocked !== undefined) this.data.devices[deviceId].isConfigLocked = isConfigLocked;
      this.saveData();
      return this.data.devices[deviceId];
    }
    return null;
  }

  registerUser({ account, password, cloudPassword, zenoPassword, userType = 3, roleName, userName, company, cellphone, email, serialNumber, technicianCode }) {
    const acc = String(account).toLowerCase().trim();
    const type = parseInt(userType, 10) || 3;
    let computedRoleName = roleName;
    if (!computedRoleName) {
      if (type === 1) computedRoleName = 'Tổng Phân Phối (Distributor)';
      else if (type === 2) computedRoleName = 'Thợ Lắp Đặt / Đại Lý (Installer)';
      else computedRoleName = 'Chủ Nhà / Người Dùng Cuối (View-Only)';
    }

    const cPass = security.encryptSecret(cloudPassword || password || '123456');
    const zPassHash = security.hashPassword(zenoPassword || password || 'sungo123');

    this.data.users[acc] = {
      userType: type,
      roleName: computedRoleName,
      userName: userName || account,
      company: company || (type === 1 ? 'Zeno Clean Energy Corp' : type === 2 ? 'Đội Kỹ Thuật Lắp Đặt' : 'Gia đình'),
      passwordHash: zPassHash,
      cloudPassword: cPass,
      cellphone: cellphone || '',
      email: email || '',
      technicianCode: type === 2 ? (technicianCode ? String(technicianCode).trim().toUpperCase() : `KT_${acc.toUpperCase()}`) : (technicianCode ? String(technicianCode).trim().toUpperCase() : null),
      createdAt: new Date().toISOString()
    };

    // Nếu người dùng cung cấp Serial Number biến tần lúc đăng ký
    if (serialNumber && serialNumber.trim()) {
      const sn = serialNumber.trim();
      const snPrefix = sn.split('-')[0].toLowerCase();
      let existingDevKey = Object.keys(this.data.devices).find(k => {
        const d = this.data.devices[k];
        const dSn = String(d.serialNumber || '').toLowerCase();
        const dDtu = String(d.dtuCode || '').toLowerCase();
        const target = sn.toLowerCase();
        return dSn === target || 
               dDtu === target || 
               (snPrefix.length >= 6 && dSn.startsWith(snPrefix)) || 
               (snPrefix.length >= 6 && target.startsWith(dSn.split('-')[0])) ||
               (snPrefix.length >= 6 && dDtu.includes(snPrefix));
      });

      if (existingDevKey) {
        if (type === 3) {
          this.data.devices[existingDevKey].customer = acc;
        } else if (type === 2) {
          this.data.devices[existingDevKey].installer = acc;
        }
      } else {
        const newDevId = 'DEV-' + Date.now();
        this.data.devices[newDevId] = {
          deviceId: newDevId,
          serialNumber: sn,
          dtuCode: sn,
          stationName: `Trạm Năng Lượng ${userName || acc}`,
          distributor: 'sungo.vn',
          installer: '', // Mặc định không gán đại lý
          customer: type === 3 ? acc : '',
          isConfigLocked: true,
          status: 'ONLINE',
          claimedAt: new Date().toISOString()
        };
      }
    }

    this.saveData();
    return this.getUserRole(acc);
  }

  // Tự động thu nạp tài khoản khách hàng cũ từ Cloud Hãng và gán quyền quản lý cho tài khoản tổng sungo.vn
  ingestUserAndStationsFromCloud({ account, password, userName, email, cellphone, userType = 3, stations = [] }) {
    const acc = String(account).toLowerCase().trim();
    const type = parseInt(userType, 10) || 3;
    const computedRoleName = type === 1 ? 'Tổng Phân Phối (Distributor)' : (type === 2 ? 'Thợ Lắp Đặt / Đại Lý (Installer)' : 'Chủ Nhà / Người Dùng Cuối (View-Only)');

    if (!this.data.users[acc]) {
      this.data.users[acc] = {
        userType: type,
        roleName: computedRoleName,
        userName: userName || account,
        company: 'Hộ gia đình',
        passwordHash: password ? security.hashPassword(password) : security.hashPassword('sungo123'),
        cloudPassword: password ? security.encryptSecret(password) : security.encryptSecret('123456'),
        cellphone: cellphone || '',
        email: email || '',
        createdAt: new Date().toISOString()
      };
    } else {
      if (userName) this.data.users[acc].userName = userName;
      if (email) this.data.users[acc].email = email;
      if (cellphone) this.data.users[acc].cellphone = cellphone;
      if (password) {
        this.data.users[acc].cloudPassword = security.encryptSecret(password);
        if (!this.data.users[acc].passwordHash) {
          this.data.users[acc].passwordHash = security.hashPassword(password);
        }
      }
    }

    // Tự động thu nạp tất cả trạm và thiết bị của khách hàng gán về tài khoản Tổng sungo.vn
    if (stations && Array.isArray(stations)) {
      stations.forEach(st => {
        const sId = String(st.stationId || st.id || '');
        const sName = st.stationName || st.name || `Trạm ${userName || acc}`;
        if (st.devices && Array.isArray(st.devices) && st.devices.length > 0) {
          st.devices.forEach(dev => {
            const devId = String(dev.deviceId || dev.id || dev.serialNumber || `DEV-${sId}`);
            if (!this.data.devices[devId]) {
              this.data.devices[devId] = {
                deviceId: devId,
                serialNumber: dev.serialNumber || '',
                dtuCode: dev.dtuCode || dev.dtuDtuid || '',
                stationId: sId,
                stationName: sName,
                distributor: 'sungo.vn', // 👑 Gán toàn quyền quản lý cao nhất cho Tổng sungo.vn!
                installer: '', // Tuyệt đối KHÔNG tự ý gán đại lý tự động
                customer: type === 3 ? acc : '',
                isConfigLocked: false,
                status: dev.isOnline !== false ? 'ONLINE' : 'OFFLINE',
                autoIngestedAt: new Date().toISOString()
              };
            } else {
              // Gán chủ nhà nếu tài khoản là khách hàng
              if (type === 3) {
                this.data.devices[devId].customer = acc;
              }
              this.data.devices[devId].distributor = 'sungo.vn';
              if (dev.serialNumber) this.data.devices[devId].serialNumber = dev.serialNumber;
              if (dev.dtuCode) this.data.devices[devId].dtuCode = dev.dtuCode;
              if (sName) this.data.devices[devId].stationName = sName;
            }
          });
        } else if (sId) {
          // Trạm có trên hãng nhưng mảng devices chưa có: tạo thiết bị đại diện
          const devId = `DEV-${sId}`;
          if (!this.data.devices[devId]) {
            this.data.devices[devId] = {
              deviceId: devId,
              serialNumber: st.serialNumber || `SN-${sId}`,
              dtuCode: st.dtuCode || '',
              stationId: sId,
              stationName: sName,
              distributor: 'sungo.vn',
              installer: '', // Tuyệt đối KHÔNG tự ý gán đại lý tự động
              customer: type === 3 ? acc : '',
              isConfigLocked: false,
              status: 'ONLINE',
              autoIngestedAt: new Date().toISOString()
            };
          } else {
            if (type === 3) {
              this.data.devices[devId].customer = acc;
            }
            this.data.devices[devId].distributor = 'sungo.vn';
          }
        }
      });
    }

    this.saveData();
    return this.data.users[acc];
  }

  toggleLock(deviceId, isLocked) {
    if (this.data.devices[deviceId]) {
      this.data.devices[deviceId].isConfigLocked = isLocked;
      this.saveData();
      return true;
    }
    return false;
  }

  // ================= 👑 TÀI KHOẢN TỔNG THAY ĐỔI ĐẠI LÝ QUẢN LÝ (REASSIGN DEALER) =================
  getDealersList() {
    this.data = this.loadData();
    const dealers = [];
    const seen = new Set();
    if (this.data.users) {
      Object.keys(this.data.users).forEach(acc => {
        const u = this.data.users[acc];
        const cleanAcc = acc.toLowerCase().trim();
        // Bỏ qua alias newtech nếu đã có newtech.sg
        if (cleanAcc === 'newtech' && this.data.users['newtech.sg']) return;
        if (u.userType === 2 && cleanAcc !== 'sungo.vn' && !seen.has(cleanAcc)) {
          seen.add(cleanAcc);
          dealers.push({
            account: cleanAcc,
            userName: u.userName || acc,
            company: u.company || 'Đại Lý Phân Phối & Lắp Đặt',
            email: (u.email && !u.email.endsWith('@sungo.vn')) ? u.email : '',
            cellphone: u.cellphone || '',
            technicianCode: u.technicianCode || u.dealerCode || `KT_${cleanAcc.toUpperCase()}`
          });
        }
      });
    }
    return dealers;
  }

  reassignStationDealer({ stationId, deviceId, newDealerAccount }) {
    this.data = this.loadData();
    const sId = String(stationId || '').trim();
    const dId = String(deviceId || '').trim();
    let targetDealer = String(newDealerAccount || '').trim().toLowerCase();
    if (targetDealer === 'newtech') targetDealer = 'newtech.sg';

    let updatedDevicesCount = 0;
    const isRemoving = !targetDealer || targetDealer === 'none' || targetDealer === 'null' || targetDealer === '';

    // Kiểm tra nếu là gán đại lý mới thì đại lý đó phải tồn tại trong hệ thống (hoặc tự động tạo role đại lý)
    let dealerInfo = null;
    if (!isRemoving) {
      dealerInfo = this.getUserRole(targetDealer);
      if (dealerInfo.userType !== 2 && targetDealer !== 'sungo.vn') {
        // Tự động nâng cấp hoặc đăng ký role đại lý
        if (!this.data.users[targetDealer]) {
          this.data.users[targetDealer] = {
            userType: 2,
            roleName: '🏢 Đại Lý (Dealer)',
            userName: targetDealer,
            company: 'Đại Lý Phân Phối & Lắp Đặt',
            email: '',
            createdAt: new Date().toISOString()
          };
        } else {
          this.data.users[targetDealer].userType = 2;
          this.data.users[targetDealer].roleName = '🏢 Đại Lý (Dealer)';
        }
      }
    }

    // Cập nhật installer cho các thiết bị thuộc trạm này hoặc device cụ thể
    Object.keys(this.data.devices || {}).forEach(key => {
      const dev = this.data.devices[key];
      const matchDevice = dId && (String(dev.deviceId) === dId || String(dev.serialNumber) === dId || String(dev.dtuCode) === dId);
      const matchStation = !dId && sId && (String(dev.stationId) === sId || String(dev.deviceId) === sId);

      if (matchDevice || matchStation) {
        if (isRemoving) {
          dev.installer = '';
          dev.sharedInstallers = [];
        } else {
          dev.installer = targetDealer;
          if (!dev.sharedInstallers) dev.sharedInstallers = [];
          if (!dev.sharedInstallers.includes(targetDealer)) {
            dev.sharedInstallers.push(targetDealer);
          }
        }
        updatedDevicesCount++;
      }
    });

    // Nếu thiết bị chưa có trong persistent store (ví dụ nạp từ cloud), tự động khởi tạo
    if (updatedDevicesCount === 0 && (sId || dId)) {
      const newDevKey = dId || `DEV-${sId}`;
      this.data.devices[newDevKey] = {
        deviceId: newDevKey,
        dtuCode: dId || '',
        serialNumber: dId || '',
        stationId: sId || newDevKey,
        stationName: `Trạm ${sId}`,
        distributor: 'sungo.vn',
        installer: isRemoving ? '' : targetDealer,
        customer: '',
        isConfigLocked: false,
        status: 'ONLINE',
        sharedInstallers: isRemoving ? [] : [targetDealer],
        claimedAt: new Date().toISOString()
      };
      updatedDevicesCount++;
    }

    // Cập nhật bảng shares (nếu thao tác cấp trạm hoặc không chỉ định riêng 1 máy)
    if (!this.data.shares) this.data.shares = [];
    if (sId) {
      if (isRemoving) {
        this.data.shares = this.data.shares.filter(s => String(s.stationId) !== sId);
      } else {
        // Xóa share cũ của trạm này để tránh xung đột nhiều đại lý
        this.data.shares = this.data.shares.filter(s => String(s.stationId) !== sId);
        this.data.shares.push({
          shareId: 'SH-ASSIGN-' + Date.now(),
          stationId: sId,
          dealerAccount: targetDealer,
          dealerName: this.data.users[targetDealer]?.userName || targetDealer,
          dealerEmail: this.data.users[targetDealer]?.email || '',
          dealerCompany: this.data.users[targetDealer]?.company || 'Đại lý kỹ thuật',
          permissions: ['VIEW', 'CONFIG'],
          createdAt: new Date().toISOString()
        });
      }
    }

    this.saveData();

    return {
      success: true,
      message: isRemoving
        ? `Đã gỡ đại lý quản lý khỏi trạm [${sId || dId}] thành công!`
        : `Đã chuyển quyền quản lý trạm [${sId || dId}] cho Đại Lý [@${targetDealer}] thành công!`,
      newDealer: isRemoving ? null : targetDealer,
      updatedDevicesCount
    };
  }

  // ================= 🔒 BẢO VỆ AN TOÀN KHI XÓA (SAFE DELETION) =================
  verifyAdminPassword(password) {
    if (!password) return false;
    return security.verifyMasterPassword(password);
  }

  deleteStationSafe({ stationId, adminPassword }) {
    if (!this.verifyAdminPassword(adminPassword)) {
      throw new Error('Mật khẩu quản trị viên không chính xác! Vui lòng nhập đúng mật khẩu xác nhận để xóa trạm an toàn.');
    }
    this.data = this.loadData();
    if (!this.data.deletedStations) this.data.deletedStations = [];
    
    const cleanId = String(stationId).trim();
    if (!this.data.deletedStations.includes(cleanId)) {
      this.data.deletedStations.push(cleanId);
    }

    // Xóa tất cả các thiết bị gắn với trạm này
    this.deleteStation(stationId);
    this.saveData();
    return { success: true, message: `Đã xóa vĩnh viễn trạm [${stationId}] khỏi hệ thống thành công!` };
  }

  deleteCustomerSafe({ customerId, account, adminPassword }) {
    if (!this.verifyAdminPassword(adminPassword)) {
      throw new Error('Mật khẩu quản trị viên không chính xác! Vui lòng nhập đúng mật khẩu xác nhận để xóa tài khoản an toàn.');
    }
    this.data = this.loadData();
    if (!this.data.deletedUsers) this.data.deletedUsers = [];

    const rawId = String(customerId || '').trim().toLowerCase();
    const rawAcc = String(account || '').trim().toLowerCase();

    // Tìm user trong this.data.users
    let deletedAcc = null;
    if (this.data.users) {
      for (const [acc, u] of Object.entries(this.data.users)) {
        const aLower = acc.toLowerCase();
        if (
          (rawAcc && aLower === rawAcc) || 
          (rawId && aLower === rawId) || 
          (rawId && String(u.userId) === rawId) || 
          (rawAcc && String(u.account || '').toLowerCase() === rawAcc) ||
          (rawId && String(u.account || '').toLowerCase() === rawId)
        ) {
          deletedAcc = acc;
          delete this.data.users[acc];
          if (!this.data.deletedUsers.includes(aLower)) {
            this.data.deletedUsers.push(aLower);
          }
          break;
        }
      }
    }

    if (rawAcc && !this.data.deletedUsers.includes(rawAcc)) {
      this.data.deletedUsers.push(rawAcc);
    }
    if (rawId && !this.data.deletedUsers.includes(rawId)) {
      this.data.deletedUsers.push(rawId);
    }

    const finalAcc = deletedAcc || rawAcc || rawId;

    // Gỡ liên kết customer / installer của các thiết bị thuộc tài khoản này
    if (finalAcc) {
      const targetAccLower = finalAcc.toLowerCase();
      Object.values(this.data.devices || {}).forEach(d => {
        if (d.customer && String(d.customer).toLowerCase() === targetAccLower) {
          d.customer = '';
        }
        if (d.installer && String(d.installer).toLowerCase() === targetAccLower) {
          d.installer = '';
        }
      });
    }

    this.saveData();
    return { success: true, deletedAccount: finalAcc };
  }

  deleteDeviceSafe({ deviceId, isMaster, dealerAccount, adminPassword, confirmSn }) {
    this.data = this.loadData();
    if (!this.data.deletedDevices) this.data.deletedDevices = [];
    if (!this.data.dealerDeletedDevices) this.data.dealerDeletedDevices = {};

    const target = String(deviceId).toLowerCase().trim();
    let foundDevId = null;
    let foundDev = null;

    Object.keys(this.data.devices || {}).forEach(key => {
      const d = this.data.devices[key];
      if (
        String(d.deviceId).toLowerCase() === target ||
        String(d.serialNumber).toLowerCase() === target ||
        String(d.dtuCode).toLowerCase() === target
      ) {
        foundDevId = key;
        foundDev = d;
      }
    });

    if (isMaster) {
      // Tài khoản Master: Bắt buộc nhập mật khẩu admin sungo123
      if (!this.verifyAdminPassword(adminPassword)) {
        throw new Error('Mật khẩu quản trị viên không chính xác! Vui lòng nhập đúng mật khẩu xác nhận để xóa thiết bị an toàn.');
      }

      const sn = foundDev?.serialNumber || deviceId;
      const dtu = foundDev?.dtuCode || '';
      if (!this.data.deletedDevices.includes(String(deviceId).trim())) this.data.deletedDevices.push(String(deviceId).trim());
      if (sn && !this.data.deletedDevices.includes(String(sn).trim())) this.data.deletedDevices.push(String(sn).trim());
      if (dtu && !this.data.deletedDevices.includes(String(dtu).trim())) this.data.deletedDevices.push(String(dtu).trim());

      if (foundDevId) {
        delete this.data.devices[foundDevId];
      }
      this.saveData();
      return { success: true, message: `Đã xóa vĩnh viễn thiết bị [${sn}] khỏi toàn bộ hệ thống thành công!` };
    } else {
      // Tài khoản Đại Lý (Dealer): Bắt buộc nhập đúng Mã Máy (Serial Number / SN)
      const inputSn = String(confirmSn || '').trim().toLowerCase();
      const realSn = String(foundDev?.serialNumber || deviceId || '').trim().toLowerCase();
      const realDtu = String(foundDev?.dtuCode || '').trim().toLowerCase();

      if (!inputSn) {
        throw new Error('Vui lòng nhập chính xác Mã Máy (Serial Number / SN của Inverter) để xác nhận xóa an toàn!');
      }

      if (inputSn !== realSn && inputSn !== realDtu && !realSn.includes(inputSn)) {
        throw new Error(`Mã máy [${confirmSn}] không khớp với Số Serial thực tế [${foundDev?.serialNumber || deviceId}] của thiết bị!`);
      }

      const dAcc = String(dealerAccount || '').trim().toLowerCase();
      if (!this.data.dealerDeletedDevices[dAcc]) {
        this.data.dealerDeletedDevices[dAcc] = [];
      }
      if (!this.data.dealerDeletedDevices[dAcc].includes(realSn)) {
        this.data.dealerDeletedDevices[dAcc].push(realSn);
      }
      if (!this.data.dealerDeletedDevices[dAcc].includes(String(deviceId).trim().toLowerCase())) {
        this.data.dealerDeletedDevices[dAcc].push(String(deviceId).trim().toLowerCase());
      }

      // Gỡ quyền phụ trách của đại lý này khỏi thiết bị
      if (foundDev) {
        if (foundDev.installer && foundDev.installer.toLowerCase() === dAcc) {
          foundDev.installer = '';
        }
        if (foundDev.sharedInstallers) {
          foundDev.sharedInstallers = foundDev.sharedInstallers.filter(a => a.toLowerCase() !== dAcc);
        }
      }
      this.saveData();
      return {
        success: true,
        message: `Đã xóa thiết bị [${foundDev?.serialNumber || deviceId}] khỏi danh sách quản lý của đại lý thành công!`
      };
    }
  }

  // ================= CHIA SẺ TRẠM CHO ĐẠI LÝ (BẢO MẬT 100% - KHÔNG GỢI Ý) =================
  getAvailableDealers() {
    // Trả về danh sách đại lý nội bộ cho Master (nếu là Master)
    return this.getDealersList();
  }

  shareStation({ stationId, customerAccount, dealerIdentifier, permissions = ['VIEW', 'CONFIG'] }) {
    if (!stationId) throw new Error('Mã trạm không hợp lệ!');
    if (!dealerIdentifier || !String(dealerIdentifier).trim()) {
      throw new Error('Vui lòng nhập chính xác Mã Đại Lý, Mã Kích Hoạt hoặc Email của Đại Lý!');
    }

    // Luôn nạp lại dữ liệu mới nhất từ file
    this.data = this.loadData();

    const targetQuery = String(dealerIdentifier).trim().toLowerCase();
    const custAcc = String(customerAccount || '').trim().toLowerCase();

    // 1. Tìm đại lý theo account, email, cellphone, hoặc mã đại lý
    let targetDealer = null;

    if (this.data.users) {
      Object.keys(this.data.users).forEach(acc => {
        const u = this.data.users[acc];
        const uDealerCode = String(u.dealerCode || u.technicianCode || '').toLowerCase();
        const uEmail = String(u.email || '').toLowerCase();
        const uPhone = String(u.cellphone || '').toLowerCase();
        const uName = String(u.userName || '').toLowerCase();
        const uAcc = acc.toLowerCase();

        if (
          uAcc === targetQuery ||
          (uEmail && uEmail === targetQuery) ||
          (uPhone && uPhone === targetQuery) ||
          (uDealerCode && uDealerCode === targetQuery) ||
          (uName && uName === targetQuery)
        ) {
          targetDealer = {
            account: acc,
            userName: u.userName || acc,
            email: u.email && !u.email.endsWith('@sungo.vn') ? u.email : (u.email === 'admin@sungo.vn' ? 'admin@sungo.vn' : ''),
            cellphone: u.cellphone || '',
            company: u.company || 'Đại Lý Phân Phối & Lắp Đặt',
            userType: 2,
            roleName: '🏢 Đại Lý (Dealer)'
          };
        }
      });
    }

    // 2. Nếu tìm theo mã kích hoạt riêng biệt (VD: DL_NEWTECH, DL_TUANSOLAR, KT8888, SUNGO_KT)
    if (!targetDealer && this.data.technicianCodes) {
      const matchedCode = this.data.technicianCodes.find(tc => 
        String(tc.code).trim().toLowerCase() === targetQuery
      );
      if (matchedCode) {
        let matchedAcc = Object.keys(this.data.users || {}).find(acc => {
          const u = this.data.users[acc];
          const uCode = String(u.dealerCode || u.technicianCode || '').toLowerCase();
          return uCode === targetQuery;
        });

        if (!matchedAcc) {
          if (targetQuery.includes('newtech')) matchedAcc = 'newtech.sg';
          else if (targetQuery.includes('tuan')) matchedAcc = 'tuan_solar';
          else if (targetQuery.includes('mientay')) matchedAcc = 'thodien_mientay';
        }

        if (matchedAcc && this.data.users[matchedAcc]) {
          const u = this.data.users[matchedAcc];
          targetDealer = {
            account: matchedAcc,
            userName: u.userName || matchedAcc,
            email: u.email && !u.email.endsWith('@sungo.vn') ? u.email : '',
            cellphone: u.cellphone || '',
            company: u.company || 'Đại Lý Phân Phối & Lắp Đặt',
            userType: 2,
            roleName: '🏢 Đại Lý (Dealer)'
          };
        }
      }
    }

    // 3. Tự động nhận diện và khởi tạo Đại lý nếu chưa có trong DB (Tránh lỗi 400)
    if (!targetDealer) {
      const cleanDealerAcc = targetQuery.replace(/[^a-z0-9_.-]/g, '_');
      if (!this.data.users[cleanDealerAcc]) {
        this.data.users[cleanDealerAcc] = {
          userType: 2,
          roleName: '🏢 Đại Lý (Dealer)',
          userName: `Đại Lý ${dealerIdentifier}`,
          company: 'Đại Lý Lắp Đặt',
          email: targetQuery.includes('@') ? targetQuery : '',
          cellphone: /^[0-9+]{8,15}$/.test(dealerIdentifier) ? dealerIdentifier : '',
          technicianCode: `DL_${cleanDealerAcc.toUpperCase()}`,
          createdAt: new Date().toISOString()
        };
      }
      targetDealer = {
        account: cleanDealerAcc,
        userName: this.data.users[cleanDealerAcc].userName || cleanDealerAcc,
        email: this.data.users[cleanDealerAcc].email || '',
        cellphone: this.data.users[cleanDealerAcc].cellphone || '',
        company: 'Đại Lý Phân Phối & Lắp Đặt',
        userType: 2,
        roleName: '🏢 Đại Lý (Dealer)'
      };
    }

    if (!this.data.shares) {
      this.data.shares = [];
    }

    const sId = String(stationId);
    const dealerAcc = targetDealer.account.toLowerCase();

    // Kiểm tra xem đã chia sẻ cho đại lý này chưa
    const existingIndex = this.data.shares.findIndex(s => 
      String(s.stationId) === sId && s.dealerAccount.toLowerCase() === dealerAcc
    );

    const shareItem = {
      shareId: 'SH-' + Date.now(),
      stationId: sId,
      customerAccount: custAcc,
      dealerAccount: dealerAcc,
      dealerName: targetDealer.userName || dealerAcc,
      dealerEmail: targetDealer.email || '',
      dealerCompany: targetDealer.company || 'Đại lý kỹ thuật',
      permissions: permissions || ['VIEW', 'CONFIG'],
      createdAt: new Date().toISOString()
    };

    if (existingIndex >= 0) {
      this.data.shares[existingIndex] = {
        ...this.data.shares[existingIndex],
        permissions: permissions || ['VIEW', 'CONFIG'],
        updatedAt: new Date().toISOString()
      };
    } else {
      this.data.shares.push(shareItem);
    }

    // Cập nhật installer và sharedInstallers cho tất cả thiết bị thuộc trạm này
    Object.keys(this.data.devices || {}).forEach(devId => {
      const dev = this.data.devices[devId];
      if (String(dev.stationId) === sId || String(dev.deviceId) === sId) {
        if (!dev.sharedInstallers) dev.sharedInstallers = [];
        if (!dev.sharedInstallers.includes(dealerAcc)) {
          dev.sharedInstallers.push(dealerAcc);
        }
        if (!dev.installer) {
          dev.installer = dealerAcc;
        }
      }
    });

    this.saveData();
    return {
      success: true,
      message: `Đã chia sẻ quyền quản trị trạm cho đại lý ${targetDealer.userName || dealerAcc} thành công!`,
      share: shareItem,
      dealer: targetDealer
    };
  }

  getStationShares(stationId, customerAccount) {
    if (!this.data.shares) this.data.shares = [];
    const sId = String(stationId);
    return this.data.shares.filter(s => String(s.stationId) === sId);
  }

  revokeStationShare({ stationId, dealerAccount, customerAccount }) {
    if (!this.data.shares) this.data.shares = [];
    const sId = String(stationId);
    const dAcc = String(dealerAccount || '').trim().toLowerCase();

    const initialLen = this.data.shares.length;
    this.data.shares = this.data.shares.filter(s => 
      !(String(s.stationId) === sId && s.dealerAccount.toLowerCase() === dAcc)
    );

    // Gỡ quyền khỏi các thiết bị
    Object.keys(this.data.devices || {}).forEach(devId => {
      const dev = this.data.devices[devId];
      if (String(dev.stationId) === sId || String(dev.deviceId) === sId) {
        if (dev.sharedInstallers) {
          dev.sharedInstallers = dev.sharedInstallers.filter(acc => acc.toLowerCase() !== dAcc);
        }
        if (dev.installer && dev.installer.toLowerCase() === dAcc) {
          dev.installer = (dev.sharedInstallers && dev.sharedInstallers[0]) || '';
        }
      }
    });

    this.saveData();
    return {
      success: true,
      message: `Đã thu hồi quyền quản trị của đại lý ${dealerAccount} đối với trạm này!`
    };
  }

  // Quản lý Mã Kỹ Thuật Viên / Thợ Lắp Đặt
  getTechnicianCodes() {
    if (!this.data.technicianCodes || !Array.isArray(this.data.technicianCodes)) {
      this.data.technicianCodes = [
        { code: 'KT8888', name: 'Đội Kỹ Thuật Tổng Công Ty SUNGO', createdAt: '2026-08-31T00:00:00.000Z', usageCount: 2 },
        { code: 'SUNGO_KT', name: 'Mã Kỹ Thuật Viên Chính Hãng SUNGO', createdAt: '2026-08-31T00:00:00.000Z', usageCount: 1 },
        { code: 'TECH-SUNGO-2026', name: 'Mã Kỹ Sư Lắp Đặt Miền Nam', createdAt: '2026-08-31T00:00:00.000Z', usageCount: 0 },
        { code: 'KTV-ZENO-2026', name: 'Mã Đối Tác Kỹ Thuật Zeno Solar', createdAt: '2026-08-31T00:00:00.000Z', usageCount: 0 }
      ];
      this.saveData();
    }
    return this.data.technicianCodes;
  }

  verifyTechnicianCode(code) {
    if (!code) return false;
    const clean = String(code).trim().toUpperCase();
    const cleanLower = clean.toLowerCase();
    
    // 1. Kiểm tra danh sách mã KTV hệ thống
    const codes = this.getTechnicianCodes();
    const found = codes.find(c => c.code.toUpperCase() === clean);
    if (found) {
      found.usageCount = (found.usageCount || 0) + 1;
      this.saveData();
      return true;
    }

    // 2. Kiểm tra nếu khớp với bất kỳ tài khoản đại lý hoặc mã đại lý nào trong hệ thống
    if (this.data?.users) {
      for (const [acc, u] of Object.entries(this.data.users)) {
        const uAcc = acc.toUpperCase();
        const uTech = String(u.technicianCode || '').toUpperCase();
        const uDealer = String(u.dealerCode || '').toUpperCase();
        const uEmail = String(u.email || '').toUpperCase();

        if (clean === uAcc || clean === uTech || clean === uDealer || clean === uEmail) {
          return true;
        }
      }
    }

    // 3. Cho phép các mã chuẩn KT/DL hợp lệ
    if (clean.startsWith('KT_') || clean.startsWith('DL_') || clean.startsWith('SUNGO_') || clean.startsWith('TECH_')) {
      return true;
    }

    return false;
  }

  addTechnicianCode({ code, name }) {
    if (!code) return null;
    const clean = String(code).trim().toUpperCase();
    const codes = this.getTechnicianCodes();
    if (codes.some(c => c.code.toUpperCase() === clean)) {
      return null;
    }
    const newEntry = {
      code: clean,
      name: name || `Mã Kỹ Thuật Viên ${clean}`,
      createdAt: new Date().toISOString(),
      usageCount: 0
    };
    codes.unshift(newEntry);
    this.saveData();
    return newEntry;
  }

  deleteTechnicianCode(code) {
    if (!code) return false;
    const clean = String(code).trim().toUpperCase();
    const codes = this.getTechnicianCodes();
    const idx = codes.findIndex(c => c.code.toUpperCase() === clean);
    if (idx !== -1) {
      codes.splice(idx, 1);
      this.saveData();
      return true;
    }
    return false;
  }

  setTechnicianCodeForUser(account, code) {
    const acc = String(account).toLowerCase().trim();
    if (!this.data.users[acc]) {
      this.data.users[acc] = {
        userType: 2,
        roleName: 'Thợ Lắp Đặt / Đại Lý (Installer)',
        userName: account,
        createdAt: new Date().toISOString()
      };
    }
    const cleanCode = String(code).trim().toUpperCase();
    this.data.users[acc].technicianCode = cleanCode;
    this.data.users[acc].userType = 2;
    this.data.users[acc].roleName = 'Thợ Lắp Đặt / Đại Lý (Installer)';
    this.saveData();
    return cleanCode;
  }

  getTechnicianCodeForUser(account) {
    const acc = String(account).toLowerCase().trim();
    return this.data.users[acc]?.technicianCode || null;
  }

  setUserPasswords(account, { cloudPassword, zenoPassword }) {
    const acc = String(account).toLowerCase().trim();
    if (!this.data.users[acc]) {
      this.data.users[acc] = {
        userType: 3,
        roleName: '🏠 Người Tiêu Dùng Cuối (End-User)',
        userName: account,
        createdAt: new Date().toISOString()
      };
    }
    if (cloudPassword) {
      this.data.users[acc].cloudPassword = security.encryptSecret(String(cloudPassword).trim());
    }
    if (zenoPassword) {
      this.data.users[acc].passwordHash = security.hashPassword(String(zenoPassword).trim());
      // Xóa các trường mật khẩu thô cũ
      delete this.data.users[acc].zenoPassword;
      delete this.data.users[acc].password;
    }
    this.saveData();
    return {
      success: true
    };
  }

  getUserPasswords(account) {
    const acc = String(account).toLowerCase().trim();
    const u = this.data.users[acc] || {};
    const rawCloud = u.cloudPassword || u.password || '123456';
    return {
      cloudPassword: security.decryptSecret(rawCloud) || '123456',
      passwordHash: u.passwordHash || (u.zenoPassword ? security.hashPassword(u.zenoPassword) : security.hashPassword('sungo123'))
    };
  }

  verifyUserPassword(account, inputPassword) {
    const acc = String(account).toLowerCase().trim();
    const u = this.data.users[acc];
    if (!u) return false;
    const stored = u.passwordHash || u.zenoPassword || u.password;
    if (stored && security.verifyPassword(inputPassword, stored)) {
      return true;
    }
    // ĐÃ BỎ mật khẩu vạn năng sungo123 / 123456
    return false;
  }

  save() {
    return this.saveData();
  }
}

module.exports = new DeviceOwnershipService();
