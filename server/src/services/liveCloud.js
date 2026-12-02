const axios = require('axios');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const deviceOwnership = require('./deviceOwnership');
const systemSettings = require('./systemSettings');
const security = require('../utils/security');
const sessionToken = require('../utils/sessionToken');
const siseliSign = require('../utils/siseliSign');
const gcsStore = require('../utils/gcsStore');

const GCS_SESSIONS_PATH = 'config/sessions.json';

const toMd5 = (str) => (str ? crypto.createHash('md5').update(String(str)).digest('hex') : '');

// Bộ nhớ đệm Tích phân chuỗi thời gian thực tế hàng ngày (Daily Integral Cache)
const dailyIntegralCache = new Map();

// ======================= CHUẨN HÓA ĐƠN VỊ & THỜI GIAN =======================
// Ánh xạ tên thanh ghi theo từng dòng firmware + đơn vị + quy ước dấu: xem ./fieldMap.js
const fieldMap = require('./fieldMap');
const configMap = require('./configMap');
const { toNum, buildUnitMap } = fieldMap;
const normalizeRecordToKw = (rec, unitMap) => fieldMap.recordToKw(rec, unitMap);
const VN_OFFSET_MS = 7 * 3600 * 1000;

// Chỉ xin lịch sử những khóa thiết bị THỰC SỰ có (theo trạng thái mới nhất); thiếu thông tin thì xin cả danh sách ứng viên
function historyKeysFor(fields) {
  const have = fieldMap.HISTORY_CANDIDATE_KEYS.filter(k => fields && fields[k] !== undefined);
  return have.length ? have : fieldMap.HISTORY_CANDIDATE_KEYS;
}

// Tích phân hình thang các đại lượng kW -> kWh trên chuỗi bản ghi đã sắp xếp theo thời gian.
// Bỏ qua khoảng trống > maxGapHours (mất kết nối) thay vì nội suy bừa.
function integrateRecords(list, unitMap, maxGapHours = 0.5) {
  const keys = ['pv', 'chg', 'dis', 'buy', 'sell', 'load'];
  const sum = { pv: null, chg: null, dis: null, buy: null, sell: null, load: null };
  const sorted = (list || [])
    .filter(r => r && r.time)
    .map(r => ({ t: parseCloudTime(r.time), k: normalizeRecordToKw(r, unitMap) }))
    .filter(r => r.t !== null && Number.isFinite(r.t))
    .sort((a, b) => a.t - b.t);
  for (let i = 1; i < sorted.length; i++) {
    const dt = (sorted[i].t - sorted[i - 1].t) / 3600000;
    if (dt <= 0 || dt > maxGapHours) continue;
    for (const key of keys) {
      const a = sorted[i - 1].k[key];
      const b = sorted[i].k[key];
      if (a === null || b === null) continue;
      sum[key] = (sum[key] || 0) + ((a + b) / 2) * dt;
    }
  }
  for (const key of keys) if (sum[key] !== null) sum[key] = Number(sum[key].toFixed(2));
  return sum;
}

// Ngày giờ theo giờ Việt Nam, không phụ thuộc TZ của máy chủ
function vnParts(date = new Date()) {
  const d = new Date(date.getTime() + VN_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
}
const pad2 = n => String(n).padStart(2, '0');
function vnDateStr(date = new Date()) {
  const p = vnParts(date);
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}`;
}
function vnDateTimeStr(date = new Date()) {
  const p = vnParts(date);
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)} ${pad2(p.h)}:${pad2(p.mi)}:${pad2(p.s)}`;
}
// Mốc UTC (ms) của 00:00:00 và 23:59:59 một ngày theo giờ VN
function vnDayRangeUtc(y, m, d) {
  return {
    from: Date.UTC(y, m - 1, d, 0, 0, 0) - VN_OFFSET_MS,
    to: Date.UTC(y, m - 1, d, 23, 59, 59) - VN_OFFSET_MS
  };
}
// Parse thời gian Cloud trả về. Chuỗi không có múi giờ ("2026-09-11 10:05:36") được Cloud
// trả theo IOT-Time-Zone = Asia/Ho_Chi_Minh, nên gắn +07:00 thay vì để Node hiểu theo TZ máy chủ.
function parseCloudTime(t) {
  if (t === undefined || t === null || t === '') return null;
  if (typeof t === 'number') return t < 1e12 ? t * 1000 : t;
  const str = String(t).trim();
  if (/^\d+$/.test(str)) { const n = Number(str); return n < 1e12 ? n * 1000 : n; }
  const hasTz = /([zZ]|[+-]\d{2}:?\d{2})$/.test(str);
  const iso = str.replace(' ', 'T') + (hasTz ? '' : '+07:00');
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}


// Chạy hàm async trên danh sách với số luồng song song giới hạn, giữ nguyên thứ tự kết quả
async function mapWithConcurrency(items, limit, fn) {
  const out = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      try { out[i] = await fn(items[i], i); } catch (e) { out[i] = null; }
    }
  });
  await Promise.all(workers);
  return out;
}

// Dữ liệu viễn trắc cũ hơn ngưỡng này => coi như thiết bị ngoại tuyến
const STALE_MS = 15 * 60 * 1000;

class LiveCloudService {
  constructor() {
    // Gateway ký số & Kết nối trực tiếp máy chủ Cloud Hãng Siseli / SUN WISE (tự ký IOT-Open)
    this.endpoints = String(process.env.SISELI_ENDPOINTS || 'https://solar.siseli.com/apis')
      .split(',').map(x => x.trim().replace(/\/$/, '')).filter(Boolean);
    this.activeEndpointIndex = 0;
    this.activeToken = null;
    this.tokenExpiresAt = 0;
    // Tài khoản Cloud dùng làm cổng Master. Nên đặt qua biến môi trường, không viết cứng trong mã nguồn.
    this.defaultAccount = process.env.SISELI_MASTER_ACCOUNT || 'sungo123';
    this.defaultPassword = process.env.SISELI_MASTER_PASSWORD || 'sungo123';
    if (!process.env.SISELI_MASTER_PASSWORD) {
      console.warn('⚠️ [LiveCloud] Chưa đặt SISELI_MASTER_ACCOUNT / SISELI_MASTER_PASSWORD — đang dùng tài khoản Cloud viết cứng trong mã nguồn.');
    }
    this.userCloudTokens = {}; // Map account hoặc zeno_token -> raw cloudToken
    this.userTokensExpires = {}; // Map account -> timestamp hết hạn token
    this.refreshTokens = {}; // Map account -> refreshToken (chuẩn Sun Wise)
    this.userCloudUserIds = {}; // Map account -> numeric Siseli userId (cho fast-report 1s)
    this.masterCloudUserId = null;
    this.activeRefreshToken = null; // Master refreshToken
    this.tokenToAccount = {}; // Map token -> account username
    this._masterTokenPromise = null;
    this._userTokenPromises = new Map();
    this._stationsCache = new Map();
    this._stationsInFlight = new Map();
    this._liveFlowCache = new Map();
    this._liveFlowInFlight = new Map();
    this._dtuCache = new Map();
    this._fastSupportCache = new Map();

    const baseDataDir = process.env.ZENO_TEST_DATA_DIR || path.join(__dirname, '../../data');
    this.storageFile = path.join(baseDataDir, 'device_configs.json');
    this.deviceConfigCache = this.loadDeviceConfigs();
    this.sessionFile = path.join(baseDataDir, 'sessions.json');
    this.loadSessions();
    this.readyPromise = this.initCloudSessions();
    gcsStore.startGenerationPoller([
      {
        remotePath: GCS_SESSIONS_PATH,
        onRemoteUpdate: (remoteData) => this._mergeRemoteSessions(remoteData)
      }
    ], 60000);

    // ============ CACHE CLEANUP ============
    // Dọn dẹp cache mỗi 30 phút để ngăn memory leak khi server chạy liên tục
    this._cleanupInterval = setInterval(() => this._purgeStaleCache(), 30 * 60 * 1000);
    if (typeof this._cleanupInterval.unref === 'function') this._cleanupInterval.unref();

    // Proactive token refresh: tự động renew master token trước khi hết hạn
    this._tokenRefreshInterval = setInterval(async () => {
      try {
        if (this.tokenExpiresAt > 0 && this.tokenExpiresAt - Date.now() < 10 * 60 * 1000) {
          console.log('[LiveCloud] Proactive token refresh — master token sắp hết hạn, tự động renew...');
          await this.getValidToken(true);
        }
      } catch (e) {
        console.warn('[LiveCloud] Proactive token refresh failed:', e.message);
      }
    }, 5 * 60 * 1000); // Kiểm tra mỗi 5 phút
    if (typeof this._tokenRefreshInterval.unref === 'function') this._tokenRefreshInterval.unref();
  }

  // Dọn dẹp cache cũ, token hết hạn, giải phóng bộ nhớ
  _purgeStaleCache() {
    const now = Date.now();
    let cleaned = 0;

    // 1. Xóa userTokensExpires + userCloudTokens đã hết hạn
    for (const acc of Object.keys(this.userTokensExpires)) {
      if (this.userTokensExpires[acc] < now) {
        delete this.userTokensExpires[acc];
        delete this.userCloudTokens[acc];
        cleaned++;
      }
    }

    // 2. Giới hạn tokenToAccount tối đa 200 entries (FIFO)
    const tokenKeys = Object.keys(this.tokenToAccount);
    if (tokenKeys.length > 200) {
      const toRemove = tokenKeys.slice(0, tokenKeys.length - 200);
      for (const k of toRemove) {
        delete this.tokenToAccount[k];
        delete this.userCloudTokens[k];
        cleaned++;
      }
    }

    // 3. Xóa dailyIntegralCache cho ngày > 3 ngày trước (theo giờ VN)
    if (typeof dailyIntegralCache !== 'undefined' && dailyIntegralCache instanceof Map) {
      const cutoff = vnDateStr(new Date(now - 3 * 24 * 3600 * 1000));
      for (const [key] of dailyIntegralCache) {
        const dateMatch = key.match(/_(\d{4}-\d{2}-\d{2})$/);
        if (dateMatch && dateMatch[1] < cutoff) {
          dailyIntegralCache.delete(key);
          cleaned++;
        }
      }
    }

    // 4. Dọn các bộ nhớ đệm ngắn hạn đã quá hạn
    for (const map of [this._stationsCache, this._liveFlowCache, this._dtuCache, this._fastSupportCache, this._configListCache]) {
      if (map instanceof Map) {
        for (const [k, v] of map) {
          if (v && v.expiresAt && v.expiresAt < now) {
            map.delete(k);
            cleaned++;
          }
        }
      }
    }

    if (cleaned > 0) {
      console.log(`[LiveCloud] Cache cleanup: removed ${cleaned} stale entries. Memory: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)}MB`);
    }
  }

  loadSessions() {
    try {
      if (fs.existsSync(this.sessionFile)) {
        const raw = fs.readFileSync(this.sessionFile, 'utf8');
        const parsed = JSON.parse(raw);
        this.tokenToAccount = parsed.tokenToAccount || {};
        this.userCloudTokens = parsed.userCloudTokens || {};
        this.refreshTokens = parsed.refreshTokens || {};
        this.userCloudUserIds = parsed.userCloudUserIds || {};
        this.masterCloudUserId = parsed.masterCloudUserId || null;
        this.activeRefreshToken = parsed.activeRefreshToken || null;
        this.issuedSessions = parsed.issuedSessions || {};
      }
    } catch (e) {
      console.warn('[LiveCloud] Lỗi đọc sessions.json:', e.message);
    }
  }

  _serializeSessions() {
    return {
      tokenToAccount: this.tokenToAccount,
      userCloudTokens: this.userCloudTokens,
      refreshTokens: this.refreshTokens,
      userCloudUserIds: this.userCloudUserIds || {},
      masterCloudUserId: this.masterCloudUserId || null,
      activeRefreshToken: this.activeRefreshToken,
      issuedSessions: this.issuedSessions || {}
    };
  }

  _mergeRemoteSessions(parsed) {
    if (!parsed || typeof parsed !== 'object') return;
    // Hợp nhất bổ sung để không xóa mất phiên vừa tạo cục bộ trên instance hiện tại
    this.tokenToAccount = { ...(parsed.tokenToAccount || {}), ...(this.tokenToAccount || {}) };
    this.userCloudTokens = { ...(parsed.userCloudTokens || {}), ...(this.userCloudTokens || {}) };
    this.refreshTokens = { ...(parsed.refreshTokens || {}), ...(this.refreshTokens || {}) };
    this.userCloudUserIds = { ...(parsed.userCloudUserIds || {}), ...(this.userCloudUserIds || {}) };
    if (!this.masterCloudUserId && parsed.masterCloudUserId) this.masterCloudUserId = parsed.masterCloudUserId;
    if (!this.activeRefreshToken && parsed.activeRefreshToken) this.activeRefreshToken = parsed.activeRefreshToken;
    this.issuedSessions = { ...(parsed.issuedSessions || {}), ...(this.issuedSessions || {}) };
  }

  async initCloudSessions() {
    if (!gcsStore.isEnabled()) return;
    try {
      const res = await gcsStore.downloadJson(GCS_SESSIONS_PATH);
      if (res.loaded && res.data) {
        this._mergeRemoteSessions(res.data);
        try {
          const dir = path.dirname(this.sessionFile);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(this.sessionFile, JSON.stringify(this._serializeSessions(), null, 2), 'utf8');
        } catch (_) {}
        console.log('☁️ [CloudSync] Đã khôi phục sessions.json từ Google Cloud Storage.');
      } else if (res.notFound) {
        await gcsStore.flushSave(GCS_SESSIONS_PATH, () => this._serializeSessions(), 'sessions.json');
      }
    } catch (e) {
      console.warn('[LiveCloud] Không nạp được sessions.json từ GCS:', e.message);
    }
  }

  saveSessions() {
    const payload = this._serializeSessions();
    try {
      const dir = path.dirname(this.sessionFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.sessionFile, JSON.stringify(payload, null, 2), 'utf8');
    } catch (e) {
      console.warn('[LiveCloud] Lỗi ghi sessions.json:', e.message);
    }
    gcsStore.scheduleSaveJson(GCS_SESSIONS_PATH, () => this._serializeSessions(), 2000, 'sessions.json');
  }

  // ===== Phiên đăng nhập do CHÍNH server cấp (chỉ ghi khi đăng nhập/đăng ký/làm mới thành công) =====
  // Dùng để kiểm tra quyền cho thao tác nhạy cảm (ghi cấu hình inverter, làm mới phiên).
  // Lưu ý: tokenToAccount KHÔNG dùng được cho mục đích này vì nó tự ghi cả token lạ khi phân tích.
  registerSession(token, account) {
    if (!token) return;
    if (!this.issuedSessions) this.issuedSessions = {};
    this.issuedSessions[String(token)] = { account: String(account || this.getAccountFromToken(token)).toLowerCase(), issuedAt: Date.now() };
    // Giới hạn 2000 phiên gần nhất
    const keys = Object.keys(this.issuedSessions);
    if (keys.length > 2000) {
      keys.sort((a, b) => this.issuedSessions[a].issuedAt - this.issuedSessions[b].issuedAt)
        .slice(0, keys.length - 2000).forEach(k => delete this.issuedSessions[k]);
    }
    this.saveSessions();
  }

  getIssuedSession(token, maxAgeMs = 30 * 24 * 3600 * 1000) {
    // 1. Phiên có chữ ký HMAC (không phụ thuộc file sessions.json => không mất khi Cloud Run khởi động lại)
    const signed = sessionToken.verify(token);
    if (signed) {
      const cleanSignedAcc = String(signed.account || '').toLowerCase();
      if (deviceOwnership.isUserDeleted(cleanSignedAcc)) return null;
      const eu = deviceOwnership.getEndUser(cleanSignedAcc);
      if (signed.userType === 3) {
        // Phiên người dùng cuối: tài khoản phải còn tồn tại, không bị khóa, và không đổi mật khẩu sau khi cấp phiên
        if (!eu || eu.account !== cleanSignedAcc || eu.disabled) return null;
        if (eu.passwordChangedAt && Date.parse(eu.passwordChangedAt) > signed.issuedAt) return null;
      } else {
        if (eu && eu.account === cleanSignedAcc) {
          return null; // tên trùng người dùng cuối nhưng phiên mang vai trò khác => giả mạo
        }
        const storedU = deviceOwnership.data?.users?.[cleanSignedAcc];
        if (storedU?.passwordChangedAt && Date.parse(storedU.passwordChangedAt) > signed.issuedAt) {
          return null;
        }
      }
      return { account: signed.account, userType: signed.userType, issuedAt: signed.issuedAt, signed: true };
    }
    // 2. Phiên cũ (không chữ ký) chỉ hợp lệ nếu chính server đã ghi vào sổ phiên
    const sess = this.issuedSessions?.[String(token || '')];
    if (!sess) return null;
    if (deviceOwnership.isUserDeleted(sess.account)) return null;
    if (Date.now() - sess.issuedAt > maxAgeMs) return null;
    return sess;
  }

  revokeAccountSessions(account) {
    const acc = String(account || '').trim().toLowerCase();
    if (!acc) return;
    if (this.issuedSessions) {
      for (const [tok, info] of Object.entries(this.issuedSessions)) {
        if (String(info?.account || '').toLowerCase() === acc) {
          delete this.issuedSessions[tok];
        }
      }
    }
    for (const [k, v] of Object.entries(this.tokenToAccount || {})) {
      if (k.toLowerCase() === acc || String(v || '').toLowerCase() === acc) {
        delete this.tokenToAccount[k];
        delete this.userCloudTokens[k];
      }
    }
    delete this.userCloudTokens[acc];
    delete this.userTokensExpires[acc];
    delete this.refreshTokens[acc];
    if (this.userCloudUserIds) delete this.userCloudUserIds[acc];
    this.invalidateStationsCache(acc);
    this.saveSessions();
  }

  setUserCloudToken(account, cloudToken) {
    if (!account || !cloudToken) return;
    const acc = String(account).toLowerCase().trim();
    const t = String(cloudToken).trim();
    
    this.userCloudTokens[acc] = t;
    this.userCloudTokens[t] = t;

    // Không ghi đè nếu acc chính là chuỗi token dài
    if (acc !== t.toLowerCase()) {
      const realAcc = acc.startsWith('zeno_token_') ? (this.getAccountFromToken(acc) || acc) : acc;
      if (!this.tokenToAccount[t] || !acc.startsWith('zeno_token_')) {
        this.tokenToAccount[t] = realAcc.toLowerCase();
      }
      this.tokenToAccount[acc] = realAcc.toLowerCase();
      this.saveSessions();
    }
  }

  getUserCloudToken(token) {
    if (!token) return null;
    const s = String(token).trim();
    if (this.isRawCloudToken(s)) return s;
    const acc = this.getAccountFromToken(s);
    const tok = this.userCloudTokens[s] || (acc ? this.userCloudTokens[acc] : null);
    if (tok && this.isRawCloudToken(tok)) return tok;
    return null;
  }

  // Xác định tài khoản từ token. KHÔNG còn mặc định là 'sungo.vn' (Master) khi token lạ/thiếu,
  // KHÔNG tin payload JWT chưa kiểm chứng chữ ký, KHÔNG tin chuỗi "zeno_token_..." tự gõ.
  getAccountFromToken(token) {
    if (!token) return null;
    const s = String(token).trim();
    if (!s) return null;

    // 1. Phiên Zeno: phải có chữ ký hợp lệ (hoặc nằm trong sổ phiên server đã cấp)
    if (s.startsWith('zeno_token_')) {
      const sess = this.getIssuedSession(s);
      return sess ? String(sess.account).toLowerCase() : null;
    }

    // 2. Phiên demo (chỉ dùng dữ liệu demo cục bộ)
    if (s.startsWith('demo_token_')) {
      const withoutPrefix = s.substring('demo_token_'.length);
      const lastUnderscore = withoutPrefix.lastIndexOf('_');
      return lastUnderscore !== -1 ? withoutPrefix.substring(0, lastUnderscore).toLowerCase() : null;
    }

    // 3. Token Cloud thô mà CHÍNH server đã lấy được khi đăng nhập (đã ghi trong bảng ánh xạ)
    const mapped = this.tokenToAccount[s];
    if (mapped && mapped !== s) {
      if (String(mapped).startsWith('zeno_token_')) {
        const resolved = this.getAccountFromToken(mapped);
        if (resolved) return resolved;
      } else {
        return String(mapped).toLowerCase();
      }
    }

    // 4. Tìm ngược trong userCloudTokens nếu s là cloud token
    for (const [k, v] of Object.entries(this.userCloudTokens || {})) {
      if (v === s && k !== s && !k.startsWith('zeno_token_')) {
        return k.toLowerCase();
      }
    }

    return null;
  }

  // Lấy endpoint đang hoạt động hiện tại
  get baseUrl() {
    return this.endpoints[this.activeEndpointIndex];
  }

  // Tự động chuyển sang máy chủ dự phòng tiếp theo khi có sự cố
  switchToNextEndpoint() {
    const prev = this.baseUrl;
    this.activeEndpointIndex = (this.activeEndpointIndex + 1) % this.endpoints.length;
    console.warn(`[LiveCloud Failover] Máy chủ [${prev}] gián đoạn. Tự động chuyển sang máy chủ dự phòng: [${this.baseUrl}]`);
    // Nếu endpoint phụ (siseli.com) không trả token, tự động quay lại primary sau 2 phút
    if (this.activeEndpointIndex !== 0) {
      const recoveryTimer = setTimeout(() => {
        console.log('[LiveCloud] Auto-recovery: quay lại endpoint primary sau 2 phút');
        this.activeEndpointIndex = 0;
      }, 2 * 60 * 1000);
      if (typeof recoveryTimer.unref === 'function') recoveryTimer.unref();
    }
  }

  // Helper: catch network errors nhưng PHẢI re-throw token errors
  // Dùng trong Promise.all() bên trong callWithAutoRetry callbacks
  _safeApiCall(promise) {
    return promise.catch(err => {
      const code = err.response?.data?.code;
      const msg = (err.response?.data?.message || '').toLowerCase();
      // Token expired/invalid → throw để callWithAutoRetry xử lý refresh
      if (err.response?.status === 401 || code === 8 || code === 9 || code === 10 || code === 100009 ||
          msg.includes('token') || msg.includes('expire')) {
        throw err;
      }
      // Network/timeout error → trả null để tiếp tục với dữ liệu partial
      return null;
    });
  }

  loadDeviceConfigs() {
    try {
      if (fs.existsSync(this.storageFile)) {
        const raw = fs.readFileSync(this.storageFile, 'utf8');
        return JSON.parse(raw);
      }
    } catch (e) {
      console.warn('[LiveCloud] Không thể đọc device_configs.json:', e.message);
    }
    return {};
  }

  saveDeviceConfigs() {
    try {
      const dir = path.dirname(this.storageFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.storageFile, JSON.stringify(this.deviceConfigCache, null, 2), 'utf8');
    } catch (e) {
      console.warn('[LiveCloud] Lỗi ghi device_configs.json:', e.message);
    }
  }

  // Làm mới Token thông qua endpoint chuyên dụng của hãng (chuẩn app Sun Wise APK)
  // Không cần nhập lại mật khẩu, không bị chặn rate limit, refresh token sống 30 ngày!
  async refreshAccessToken(accessToken, refreshToken) {
    if (!accessToken || !refreshToken) return null;
    try {
      const headers = {
        'Content-Type': 'application/json',
        'IOT-Token': accessToken,
        'Access-Token': accessToken,
        'IOT-Time-Zone': 'Asia/Ho_Chi_Minh',
        'Time-Zone': 'Asia/Ho_Chi_Minh',
        'Accept-Language': 'vi',
        'X-Helios-Provider': 'sunwise',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
      };
      const res = await axios.post(
        `${this.baseUrl}/login/refresh/access/token`,
        { accessToken, refreshToken },
        { headers, timeout: 6000 }
      );
      if (res.data && res.data.code === 0 && res.data.data?.accessToken) {
        return res.data.data;
      }
    } catch (e) {
      console.warn('[LiveCloud Refresh Token Failed]:', e.response?.data?.message || e.message);
    }
    return null;
  }

  // Tự động làm mới và duy trì Token Cloud hợp lệ liên tục (hạn 2 tiếng) — chống stampede đồng thời
  async getValidToken(forceRefresh = false) {
    const now = Date.now();
    // Token Cloud có thời hạn 2 tiếng (7200s). Nếu token còn hơn 5 phút và không ép làm mới -> tái sử dụng
    if (!forceRefresh && this.activeToken && this.tokenExpiresAt > now + 300000) {
      return this.activeToken;
    }

    if (this._masterTokenPromise) {
      return await this._masterTokenPromise;
    }

    this._masterTokenPromise = (async () => {
      const startedAt = Date.now();
      // 1. Thử dùng Refresh Token trước (cực nhanh ~100ms, không tốn mật khẩu, không bị rate-limit)
      if (this.activeToken && this.activeRefreshToken) {
        const refreshed = await this.refreshAccessToken(this.activeToken, this.activeRefreshToken);
        if (refreshed?.accessToken) {
          this.activeToken = refreshed.accessToken;
          this.activeRefreshToken = refreshed.refreshToken || this.activeRefreshToken;
          const uid = refreshed.userId || refreshed.id || refreshed.iotUserId;
          if (uid && /^\d+$/.test(String(uid))) {
            this.masterCloudUserId = String(uid);
            this.userCloudUserIds[String(this.defaultAccount).toLowerCase()] = String(uid);
          }
          const expMs = Number(refreshed.accessTokenWillExpiredInMillis) || 7200000;
          this.tokenExpiresAt = startedAt + expMs;
          this.saveSessions();
          console.log(`[LiveCloud] Đã làm mới Master Token qua Refresh API: ${this.activeToken.substring(0, 15)}... (Hạn 2 tiếng, hết hạn lúc ${new Date(this.tokenExpiresAt).toLocaleTimeString('vi-VN')})`);
          return this.activeToken;
        }
      }

      // 2. Nếu không có refreshToken hoặc refresh thất bại -> Đăng nhập bằng MD5 password chuẩn APK Sun Wise
      try {
        const headers = {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'IOT-Time-Zone': 'Asia/Ho_Chi_Minh',
          'Time-Zone': 'Asia/Ho_Chi_Minh',
          'Accept-Language': 'vi',
          'X-Helios-Provider': 'sunwise'
        };

        const res = await axios.post(
          `${this.baseUrl}/login/account`,
          { account: this.defaultAccount, password: toMd5(this.defaultPassword) },
          { headers, timeout: 8000 }
        );

        if (res.data && res.data.code === 0 && res.data.data?.accessToken) {
          const d = res.data.data;
          this.activeToken = d.accessToken;
          this.activeRefreshToken = d.refreshToken || null;
          const uid = d.userId || d.id || d.iotUserId;
          if (uid && /^\d+$/.test(String(uid))) {
            this.masterCloudUserId = String(uid);
            this.userCloudUserIds[String(this.defaultAccount).toLowerCase()] = String(uid);
          }
          const expMs = Number(d.accessTokenWillExpiredInMillis) || 7200000;
          this.tokenExpiresAt = Date.now() + expMs;
          this.saveSessions();
          console.log(`[LiveCloud] Đã cấp mới Master Token thành công: ${this.activeToken.substring(0, 15)}... (Hạn 2 tiếng, RefreshToken: ${this.activeRefreshToken ? 'OK' : 'None'})`);
          return this.activeToken;
        }
      } catch (e) {
        console.warn('[LiveCloud Auto-Login Error]:', e.message);
      }

      return this.activeToken;
    })().finally(() => {
      this._masterTokenPromise = null;
    });

    return await this._masterTokenPromise;
  }

  // Tự động duy trì và làm mới Token Cloud cho bất kỳ tài khoản Đại Lý / User nào (chống stampede đồng thời)
  async getValidUserToken(account, forceRefresh = false) {
    if (!account) return await this.getValidToken();
    const accKey = String(account).trim().toLowerCase();
    if (accKey.startsWith('demo_')) return null;
    if (accKey === 'sungo.vn' || accKey === 'admin' || accKey === 'zeno_admin' || accKey === 'admin@sungo.vn') {
      return await this.getValidToken(forceRefresh);
    }
    // Người dùng cuối KHÔNG có tài khoản Cloud: luôn đọc dữ liệu bằng tài khoản Sun Wise của ĐẠI LÝ đã tạo ra họ
    const endUser = deviceOwnership.getEndUser(accKey);
    if (endUser) {
      if (endUser.disabled || !endUser.dealerAccount) return null;
      return await this.getValidUserToken(endUser.dealerAccount, forceRefresh);
    }

    // Tài khoản tự đăng ký qua Zeno Native OTP (không tạo tài khoản trên Siseli Trung Quốc):
    // dùng cổng kết nối Distributor cho các thiết bị đã được xác thực thuộc quyền sở hữu của tài khoản này
    if (deviceOwnership.data?.users?.[accKey]?.zenoNativeAccount === true) {
      return await this.getValidToken(forceRefresh);
    }

    // 1. Kiểm tra cache token nếu chưa yêu cầu làm mới ép buộc (Token hạn 2 tiếng, làm mới khi còn dưới 3 phút)
    const now = Date.now();
    if (!this.userTokensExpires) this.userTokensExpires = {};
    if (!this.refreshTokens) this.refreshTokens = {};
    if (!this.userCloudUserIds) this.userCloudUserIds = {};
    const existing = this.userCloudTokens[accKey];
    if (!forceRefresh && existing && !existing.startsWith('demo_') && (this.userTokensExpires[accKey] || 0) > now + 180000) {
      return existing;
    }

    if (this._userTokenPromises.has(accKey)) {
      return await this._userTokenPromises.get(accKey);
    }

    const promise = (async () => {
      // 2. Thử Refresh Token trước (chuẩn app Sun Wise, không gửi password, không bị chặn rate-limit)
      const userRefreshToken = this.refreshTokens[accKey];
      if (existing && userRefreshToken) {
        const refreshed = await this.refreshAccessToken(existing, userRefreshToken);
        if (refreshed?.accessToken) {
          const freshUserToken = refreshed.accessToken;
          this.refreshTokens[accKey] = refreshed.refreshToken || userRefreshToken;
          const uid = refreshed.userId || refreshed.id || refreshed.iotUserId;
          if (uid && /^\d+$/.test(String(uid))) this.userCloudUserIds[accKey] = String(uid);
          const expMs = Number(refreshed.accessTokenWillExpiredInMillis) || 7200000;
          this.userTokensExpires[accKey] = Date.now() + expMs;
          this.setUserCloudToken(accKey, freshUserToken);
          this.saveSessions();
          console.log(`[LiveCloud Refresh Token]: Đã làm mới Token cho [${accKey}]: ${freshUserToken.substring(0, 12)}... (Hạn 2 tiếng)`);
          return freshUserToken;
        }
      }

      // 3. Tìm thông tin tài khoản để tự động re-login vào Cloud Hãng (MD5 password chuẩn app)
      const storedUser = deviceOwnership.data?.users?.[accKey];
      let cloudPass = null;
      if (storedUser?.cloudPassword) {
        cloudPass = security.decryptSecret(storedUser.cloudPassword);
      }
      if (!cloudPass && storedUser?.zenoPassword) {
        cloudPass = security.decryptSecret(storedUser.zenoPassword);
      }

      const loginHeaders = {
        'Content-Type': 'application/json',
        'IOT-Time-Zone': 'Asia/Ho_Chi_Minh',
        'Time-Zone': 'Asia/Ho_Chi_Minh',
        'Accept-Language': 'vi',
        'X-Helios-Provider': 'sunwise',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
      };

      // Thử MD5 password trước (chuẩn app Sun Wise) rồi plaintext fallback nếu cần
      const tryPasses = cloudPass ? [toMd5(cloudPass)] : [];
      if (cloudPass && cloudPass !== toMd5(cloudPass)) tryPasses.push(cloudPass);
      const tryAccounts = [accKey, storedUser?.cloudAccount, storedUser?.email, storedUser?.cellphone].filter(Boolean);

      for (const loginAcc of tryAccounts) {
        for (const p of tryPasses) {
          if (!p) continue;
          try {
            const res = await axios.post(
              `${this.baseUrl}/login/account`,
              { account: loginAcc, password: p },
              { headers: loginHeaders, timeout: 6000 }
            );

            if (res.data && res.data.code === 0 && res.data.data?.accessToken) {
              const d = res.data.data;
              const freshUserToken = d.accessToken;
              if (d.refreshToken) {
                this.refreshTokens[accKey] = d.refreshToken;
              }
              const uid = d.userId || d.id || d.iotUserId;
              if (uid && /^\d+$/.test(String(uid))) this.userCloudUserIds[accKey] = String(uid);
              const expMs = Number(d.accessTokenWillExpiredInMillis) || 7200000;
              this.userTokensExpires[accKey] = Date.now() + expMs;
              this.setUserCloudToken(accKey, freshUserToken);
              this.saveSessions();
              console.log(`[LiveCloud Auto-Reauth]: Lấy Token mới từ Hãng cho [${accKey}]: ${freshUserToken.substring(0, 12)}... (Hạn 2 tiếng)`);
              return freshUserToken;
            }
          } catch (e) {
            // Bỏ qua thử tiếp
          }
        }
      }

      // 4. KHÔNG còn dùng token Master thay thế cho đại lý / người dùng cuối
      if (accKey === String(this.defaultAccount).toLowerCase()) return await this.getValidToken(forceRefresh);
      console.warn(`[LiveCloud] Không lấy được token Sun Wise cho [${accKey}] — cần đăng nhập lại bằng mật khẩu Sun Wise.`);
      return null;
    })().finally(() => {
      this._userTokenPromises.delete(accKey);
    });

    this._userTokenPromises.set(accKey, promise);
    return await promise;
  }

  // Đại lý vừa đăng nhập Sun Wise thành công: lưu (mã hóa) thông tin để server tự duy trì phiên Cloud
  // cho người dùng cuối của đại lý. Mật khẩu được mã hóa AES-GCM (utils/security.encryptSecret).
  rememberDealerCloudLogin(account, { password = null, refreshToken = null, expiresInMs = 7200000, userName, email, cellphone, userId } = {}) {
    const acc = String(account || '').trim().toLowerCase();
    if (!acc) return;
    if (!deviceOwnership.data.users) deviceOwnership.data.users = {};
    const u = deviceOwnership.data.users[acc] || (deviceOwnership.data.users[acc] = { createdAt: new Date().toISOString() });
    if (u.userType !== 1) {
      u.userType = 2;
      u.roleName = '🏢 Đại Lý (Tài khoản Sun Wise)';
    }
    if (password) u.cloudPassword = security.encryptSecret(String(password));
    if (userName && !u.userName) u.userName = userName;
    if (email && !u.email) u.email = email;
    if (cellphone && !u.cellphone) u.cellphone = cellphone;
    if (userId && /^\d+$/.test(String(userId))) u.siseliUserId = String(userId);
    u.lastCloudLoginAt = new Date().toISOString();
    deviceOwnership.saveData();
    if (!this.refreshTokens) this.refreshTokens = {};
    if (!this.userTokensExpires) this.userTokensExpires = {};
    if (!this.userCloudUserIds) this.userCloudUserIds = {};
    if (refreshToken) this.refreshTokens[acc] = refreshToken;
    if (userId && /^\d+$/.test(String(userId))) this.userCloudUserIds[acc] = String(userId);
    this.userTokensExpires[acc] = Date.now() + (Number(expiresInMs) || 7200000);
    this.invalidateStationsCache(acc);
    this.saveSessions();
  }

  // Xác định tài khoản chủ sở hữu đã đăng nhập sinh ra Dự án / Trạm này
  getStationOwnerAccount(stationId, deviceId = null) {
    const sId = String(stationId || '').trim();
    const dId = String(deviceId || '').trim();
    const claimedDevices = Object.values(deviceOwnership.data?.devices || {});

    // 0. Trạm đã thấy trong danh sách Cloud của một tài khoản Sun Wise (đại lý) => dùng đúng tài khoản đó
    const knownDealer = sId ? deviceOwnership.getStationDealer(sId) : null;
    if (knownDealer) return knownDealer;

    // 0.5. Ánh xạ trực tiếp từ deviceId -> { stationId, ownerAccount } trong bộ nhớ đệm trạm sống
    if (dId && this._deviceToStationOwner && this._deviceToStationOwner.has(dId)) {
      const entry = this._deviceToStationOwner.get(dId);
      if (entry?.stationId) {
        const sd = deviceOwnership.getStationDealer(entry.stationId);
        if (sd) return sd;
      }
      if (entry?.ownerAccount) return entry.ownerAccount;
    }
    
    // 1. Tìm trong claimedDevices
    const matched = claimedDevices.find(cd => 
      (dId && String(cd.deviceId) === dId) ||
      (sId && String(cd.stationId) === sId) ||
      (dId && cd.serialNumber === dId) ||
      (dId && cd.dtuCode === dId)
    );

    if (matched) {
      if (matched.customer && !matched.customer.startsWith('demo_')) return matched.customer.toLowerCase().trim();
      if (matched.installer && !matched.installer.startsWith('demo_')) return matched.installer.toLowerCase().trim();
    }

    // 2. Tra cứu theo mã trạm đã xác nhận trên Cloud Hãng
    const stationMap = {
      '454586755050340353': 'sungo123',
      '498807992005656576': 'dungkiep',
      '495450468162437120': 'vothehien1006',
      '178817432746558411': 'phuctrung',
      '500684576857751552': 'haithao',
      '493253693016080385': 'phanthao1234',
      '520501135215398912': 'quockhanhk9',
      '520178288689385472': 'anhquanenergy',
      '508845384359968769': 'anhquanenergy',
      '513922811532640257': 'anhquanenergy',
      '513519678647406593': 'quangteo',
      '522746923530293249': 'cuong12345',
      '507095210029711360': 'thethachsolar',
      '508901365286666240': 'phanthivui'
    };
    if (stationMap[sId]) return stationMap[sId];

    // Không đoán chủ trạm theo tên trạm nữa. Không rõ chủ => null (dùng token của chính phiên đăng nhập).
    return null;
  }

  // Lấy Token tươi mới nhất dành riêng cho Dự án / Trạm này
  async getFreshTokenForStation(stationId, deviceId = null, forceRefresh = false) {
    const ownerAccount = this.getStationOwnerAccount(stationId, deviceId);
    if (!ownerAccount) return null;
    return await this.getValidUserToken(ownerAccount, forceRefresh);
  }

  // Lấy chi tiết số liệu thực tế (Sản lượng ngày, tháng, năm, tổng, công suất hiện tại) cho trạm
  async getStationRealDetails(stationId, deviceId = null) {
    if (!stationId) return null;
    const sId = String(stationId);
    const now = Date.now();

    if (!this.stationDetailsCache) this.stationDetailsCache = {};
    const cached = this.stationDetailsCache[sId];
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    try {
      const token = await this.getFreshTokenForStation(sId, deviceId);
      const headers = this.getHeaders(token);
      const res = await axios.get(`${this.baseUrl}/station/details?stationId=${sId}&_t=${now}`, { headers, timeout: 5000 });
      if (res?.data?.code === 0 && res.data.data) {
        const d = res.data.data;
        const details = {
          dailyKwh: parseFloat(d.dailyProducedQuantity || 0),
          monthlyKwh: parseFloat(d.monthlyProducedQuantity || 0),
          yearlyKwh: parseFloat(d.yearlyProducedQuantity || 0),
          totalKwh: parseFloat(d.totalProducedQuantity || 0),
          currentPowerKw: parseFloat(d.producingPower || 0),
          batterySoc: d.batteryCapacity ? parseInt(d.batteryCapacity, 10) : undefined
        };
        this.stationDetailsCache[sId] = {
          data: details,
          expiresAt: now + 8000 // Cache 8 giây
        };
        return details;
      }
    } catch (e) {
      // ignore
    }
    return cached ? cached.data : null;
  }

  // Lấy thông tin thực tế của tài khoản từ Cloud Hãng (Email thật, Số điện thoại thật, Tên thật)
  async fetchRealUserProfileFromCloud(account, password = null) {
    const accKey = String(account || '').trim().toLowerCase();
    if (!accKey || accKey.startsWith('demo_')) return null;

    const storedUser = deviceOwnership.data?.users?.[accKey];
    let cloudPass = password;
    if (!cloudPass && storedUser?.cloudPassword) {
      cloudPass = security.decryptSecret(storedUser.cloudPassword);
    }
    if (!cloudPass) return null; // không đoán mật khẩu

    // Thử đúng mật khẩu của tài khoản (MD5 theo chuẩn app, rồi dạng thô). KHÔNG thử mật khẩu Master lên tài khoản khách.
    const tryPasses = [toMd5(cloudPass), cloudPass];
    const tryAccounts = [accKey, storedUser?.email, storedUser?.cellphone].filter(Boolean);

    for (const loginAcc of tryAccounts) {
      for (const p of tryPasses) {
        try {
          const res = await axios.post(
            `${this.baseUrl}/login/account`,
            { account: loginAcc, password: p },
            { headers: { 'Content-Type': 'application/json', 'Time-Zone': 'Asia/Ho_Chi_Minh', 'X-Helios-Provider': 'sunwise' }, timeout: 8000 }
          );

          if (res.data && res.data.code === 0 && res.data.data) {
            const d = res.data.data;
            const rawEmail = String(d.email || '').trim();
            const realEmail = rawEmail && !rawEmail.endsWith('@sungo.vn') ? rawEmail : (rawEmail === 'admin@sungo.vn' ? 'admin@sungo.vn' : (storedUser?.email && !storedUser.email.endsWith('@sungo.vn') ? storedUser.email : ''));
            const realPhone = String(d.cellphone || d.telephone || storedUser?.cellphone || '').trim();
            const realName = d.userName || d.nickname || d.account || storedUser?.userName || accKey;
            const realUserId = d.userId || d.id || storedUser?.userId;

            // Cập nhật lại deviceOwnership với thông tin chính xác từ Hãng
            if (storedUser) {
              storedUser.email = realEmail;
              storedUser.cellphone = realPhone;
              storedUser.userName = realName;
              if (realUserId) storedUser.userId = realUserId;
              deviceOwnership.saveData();
            }

            return {
              account: accKey,
              userId: realUserId,
              userName: realName,
              email: realEmail,
              cellphone: realPhone,
              accessToken: d.accessToken || d.token,
              userType: d.userType
            };
          }
        } catch (e) {}
      }
    }

    return null;
  }

  isRawCloudToken(token) {
    if (!token || typeof token !== 'string') return false;
    if (token.startsWith('demo_token') || token.startsWith('zeno_token')) return false;
    return token.length >= 30;
  }

  // Tạo headers chuẩn gọi tới Cloud Hãng (khớp 100% app gốc Sun Wise APK)
  getHeaders(token) {
    const userCloudToken = this.getUserCloudToken(token);
    // Chỉ lệnh nội bộ (không truyền token) mới được dùng token Master
    const activeToken = userCloudToken || (this.isRawCloudToken(token) ? token : (token ? null : this.activeToken));
    const headers = {
      'Content-Type': 'application/json',
      'IOT-Time-Zone': 'Asia/Ho_Chi_Minh',
      'Time-Zone': 'Asia/Ho_Chi_Minh',
      'Accept-Language': 'vi',
      'X-Helios-Provider': 'sunwise',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    };
    if (activeToken) {
      headers['IOT-Token'] = activeToken;
      headers['Access-Token'] = activeToken;
      headers['Authorization'] = `Bearer ${activeToken}`;
    }
    return headers;
  }

  // Kiểm tra trạng thái DTU đơn lẻ có bộ nhớ đệm ngắn hạn (15 giây) để giảm tải vòng lặp 5s
  async _getCachedDtuStatus(dtuId, headers = null) {
    if (!dtuId) return null;
    const clean = String(dtuId).trim();
    if (!clean || clean.startsWith('DTU-')) return null;
    const now = Date.now();
    const cached = this._dtuCache.get(clean);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
    try {
      const activeHeaders = headers || this.getHeaders(await this.getValidToken());
      const res = await axios.post(
        `${this.baseUrl}/dtu/select/dtu/withDtuID?DtuID=${encodeURIComponent(clean)}`,
        {},
        { headers: activeHeaders, timeout: 3500 }
      );
      if (res?.data?.code === 0 && res.data.data) {
        const d = res.data.data;
        const normalized = {
          ...d,
          isOnline: Boolean(d.isOnline),
          lastOnlineAt: d.lastOnlineAt || null,
          rssi: d.rssi ?? 100
        };
        this._dtuCache.set(clean, { data: normalized, expiresAt: now + 15000 });
        return normalized;
      }
    } catch (e) {
      // ignore transient DTU lookup errors
    }
    return cached ? cached.data : null;
  }

  // Batch check trạng thái trực tuyến DTU cho toàn bộ danh sách thiết bị (chia sẻ cache 15s)
  async getBatchDtuStatus(dtuList) {
    if (!Array.isArray(dtuList) || dtuList.length === 0) return {};
    const results = {};
    const token = await this.getValidToken();
    const headers = this.getHeaders(token);

    await mapWithConcurrency(dtuList.filter(Boolean), 6, async (dtu) => {
      const info = await this._getCachedDtuStatus(dtu, headers);
      if (info) {
        results[dtu] = {
          isOnline: Boolean(info.isOnline),
          lastOnlineAt: info.lastOnlineAt,
          rssi: info.rssi ?? 100
        };
      } else {
        results[dtu] = { isOnline: false, lastOnlineAt: null, rssi: 0 };
      }
    });
    return results;
  }

  // Cache nhiệt độ môi trường theo vị trí trạm (Open-Meteo, cập nhật 30 phút một lần)
  async getAmbientTemperature(lat, lon) {
    const validLat = Number.isFinite(Number(lat)) ? Number(lat) : 10.83;
    const validLon = Number.isFinite(Number(lon)) ? Number(lon) : 106.76;
    const key = `${validLat.toFixed(2)},${validLon.toFixed(2)}`;
    const now = Date.now();
    if (this._weatherCache && this._weatherCache[key] && (now - this._weatherCache[key].time < 30 * 60 * 1000)) {
      return this._weatherCache[key].temp;
    }
    try {
      const res = await axios.get(
        `https://api.open-meteo.com/v1/forecast?latitude=${validLat}&longitude=${validLon}&current=temperature_2m`,
        { timeout: 3500 }
      );
      const t = res.data?.current?.temperature_2m;
      if (typeof t === 'number') {
        if (!this._weatherCache) this._weatherCache = {};
        this._weatherCache[key] = { temp: t, time: now };
        return t;
      }
    } catch (e) {}
    return 32.0; // Nhiệt độ trung bình miền Nam (TP.HCM)
  }

  // Wrapper gọi Cloud API với khả năng tự động Retry, Auto-Failover & Auto-Refresh khi token hết hạn sau 2 tiếng
  async callWithAutoRetry(apiFn, explicitToken = null) {
    let token = null;
    let acc = this.getAccountFromToken(explicitToken);
    const isRaw = this.isRawCloudToken(explicitToken);
    if (isRaw) {
      token = explicitToken;
      if (!acc) {
        for (const [k, v] of Object.entries(this.userCloudTokens || {})) {
          if (v === explicitToken && k !== explicitToken && !k.startsWith('zeno_token_')) {
            acc = k.toLowerCase();
            break;
          }
        }
      }
    }

    // Có gửi token mà không xác định được tài khoản (và không phải raw token) => từ chối
    if (explicitToken && !isRaw && (!acc || acc.startsWith('demo_'))) {
      const err = new Error('Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.');
      err.status = 401;
      err.response = { status: 401, data: { code: 401, message: err.message } };
      throw err;
    }
    // Không truyền token = lệnh nội bộ của server => dùng cổng Master
    const isMaster = !explicitToken || acc === 'sungo.vn' || acc === 'admin' || acc === 'zeno_admin';

    // 1. Thử lấy token từ userCloudTokens hoặc explicitToken
    const userCloudToken = this.getUserCloudToken(explicitToken);
    if (userCloudToken && !userCloudToken.startsWith('demo_')) {
      token = userCloudToken;
    } else if (explicitToken && this.isRawCloudToken(explicitToken)) {
      token = explicitToken;
    }

    // 2. Nếu chưa có token hợp lệ -> Tự động re-login lấy token cho tài khoản hoặc Master Gateway
    if (!token) {
      token = acc && !isMaster 
        ? await this.getValidUserToken(acc) 
        : await this.getValidToken();

      if (token && explicitToken) {
        this.setUserCloudToken(explicitToken, token);
      }
    }

    if (!token) {
      if (isMaster) {
        token = await this.getValidToken();
      } else {
        // KHÔNG mượn token Master cho đại lý / người dùng cuối
        const err = new Error(deviceOwnership.getEndUser(acc)
          ? 'Chưa kết nối được tài khoản Sun Wise của đại lý quản lý trạm này. Vui lòng báo đại lý đăng nhập lại Zeno.'
          : 'Phiên Sun Wise đã hết hạn. Vui lòng đăng nhập lại bằng tài khoản Sun Wise.');
        err.status = 401;
        err.code = 'CLOUD_SESSION_REQUIRED';
        err.response = { status: 401, data: { code: 401, message: err.message } };
        throw err;
      }
    }

    for (let attempt = 0; attempt < this.endpoints.length; attempt++) {
      try {
        const res = await apiFn(token);
        // Kiểm tra mã lỗi Token Expired / Token Invalid (Code 8, 9, 10, 401, 100009)
        const resCode = res?.data?.code;
        const resMsg = (res?.data?.message || '').toLowerCase();
        const resLocal = (res?.data?.localMessage || '').toLowerCase();
        const isTokenExpired = resCode === 8 || resCode === 9 || resCode === 10 || 
                               resCode === 401 || resCode === 100009 ||
                               resMsg.includes('token') || resMsg.includes('expire') ||
                               resLocal.includes('token') || resLocal.includes('hết hạn');

        if (isTokenExpired) {
          console.log(`[LiveCloud] Token hết hạn (Code ${resCode}), đang tự động cấp mới cho [${acc || 'Master'}]...`);
          try {
            const freshToken = acc && !isMaster 
              ? await this.getValidUserToken(acc, true) 
              : await this.getValidToken(true);
            if (explicitToken) this.setUserCloudToken(explicitToken, freshToken);
            token = freshToken;
          } catch (refreshErr) {
            console.warn(`[LiveCloud] Lỗi refresh token: ${refreshErr.message}`);
          }
          continue; // ← Quay lại loop thay vì return trực tiếp — cho phép retry/failover
        }
        return res;
      } catch (err) {
        const errCode = err.response?.data?.code;
        const errMsg = (err.response?.data?.message || '').toLowerCase();
        const isTokenErr = err.response?.status === 401 || 
                           errCode === 8 || errCode === 9 || errCode === 10 || errCode === 100009 ||
                           errMsg.includes('token') || errMsg.includes('expire');

        if (isTokenErr) {
          console.log(`[LiveCloud] HTTP 401/Token Error, đang tự động cấp mới cho [${acc || 'Master'}]...`);
          try {
            const freshToken = acc && !isMaster 
              ? await this.getValidUserToken(acc, true) 
              : await this.getValidToken(true);
            if (explicitToken) this.setUserCloudToken(explicitToken, freshToken);
            token = freshToken;
          } catch (refreshErr) {
            console.warn(`[LiveCloud] Lỗi refresh token: ${refreshErr.message}`);
          }
          continue; // ← Quay lại loop — thử lại với token mới hoặc failover endpoint
        }

        const isNetworkOrServerError = !err.response || err.response.status >= 500 || err.response.status === 405 || err.code === 'ECONNABORTED' || err.code === 'ENOTFOUND';
        if (isNetworkOrServerError && attempt < this.endpoints.length - 1) {
          console.warn(`[LiveCloud] Lỗi kết nối máy chủ [${this.baseUrl}]: ${err.message}. Đang tự động chuyển sang máy chủ dự phòng...`);
          this.switchToNextEndpoint();
          try {
            token = acc && !isMaster 
              ? await this.getValidUserToken(acc, true) 
              : await this.getValidToken(true);
            if (explicitToken) this.setUserCloudToken(explicitToken, token);
          } catch (refreshErr) {
            console.warn(`[LiveCloud] Lỗi refresh sau failover: ${refreshErr.message}`);
          }
          continue;
        }

        throw err;
      }
    }
  }

  // Lọc danh sách trạm theo quyền: Chủ nhà chỉ thấy trạm của mình, Thợ/Đại lý thấy trạm được giao/chia sẻ
  filterStationsForUser(userStations, userToken) {
    const list = Array.isArray(userStations) ? userStations : [];
    const claimedDevices = Object.values(deviceOwnership.data?.devices || {});
    const accLower = String(this.getAccountFromToken(userToken) || '').toLowerCase();
    const roleInfo = deviceOwnership.getUserRole(accLower);

    // 🏠 Người dùng cuối: CHỈ các trạm đại lý đã gán, kèm quyền VIEW / CONFIG của từng trạm
    if (roleInfo.isEndUser) {
      return list
        .map(st => {
          const permission = deviceOwnership.endUserPermission(accLower, { stationId: st.stationId })
            || (st.devices || []).map(d => deviceOwnership.endUserPermission(accLower, { deviceId: d.deviceId })).find(Boolean)
            || null;
          if (permission) deviceOwnership.syncEndUserStationDevices(accLower, st.stationId, st.devices || []);
          return permission ? { ...st, permission } : null;
        })
        .filter(Boolean);
    }

    // 🏢 Đại lý (tài khoản Sun Wise): toàn bộ trạm trong tài khoản Sun Wise của mình
    //    + các trạm được chia sẻ / gán theo cơ chế cũ (giữ tương thích)
    if (roleInfo.userType === 2) {
      return list.filter(st => {
        if (st.fromOwnCloud) return true;
        const isShared = Array.isArray(st.sharedDealers) && st.sharedDealers.some(s => s.dealerAccount && s.dealerAccount.toLowerCase() === accLower);
        const matchDev = (st.devices || []).some(dev => {
          const dObj = claimedDevices.find(cd => String(cd.deviceId) === String(dev.deviceId) || cd.serialNumber === dev.serialNumber);
          return dObj && (
            (dObj.installer && dObj.installer.toLowerCase() === accLower) ||
            (dObj.customer && dObj.customer.toLowerCase() === accLower) ||
            (Array.isArray(dObj.sharedInstallers) && dObj.sharedInstallers.some(a => a.toLowerCase() === accLower))
          );
        });
        return isShared || matchDev;
      });
    }
    return list;
  }

  // Quyền của phiên đăng nhập trên 1 trạm (giao diện dùng để ẩn/hiện nút Cấu hình)
  describeAccess(userToken, station) {
    const acc = String(this.getAccountFromToken(userToken) || '').toLowerCase();
    const role = deviceOwnership.getUserRole(acc);
    if (role.isEndUser) {
      const permission = station?.permission
        || deviceOwnership.endUserPermission(acc, { stationId: station?.stationId })
        || 'VIEW';
      return { role: 'END_USER', permission, canConfig: permission === 'CONFIG', dealerAccount: role.dealerAccount };
    }
    if (role.userType === 1) return { role: 'MASTER', permission: 'CONFIG', canConfig: true };
    return { role: 'DEALER', permission: 'CONFIG', canConfig: true };
  }

  // Lấy TOÀN BỘ lịch sử viễn trắc trong khoảng thời gian (có phân trang).
  // Trước đây chỉ lấy 1 trang 500 bản ghi => ngày có > 500 mẫu bị cắt mất buổi chiều.
  async fetchDeviceHistory(headers, deviceId, keys, fromTime, toTime, pageSize = 1000, maxPages = 10) {
    const all = [];
    for (let page = 1; page <= maxPages; page++) {
      const res = await axios.post(
        `${this.baseUrl}/deviceState/attribute/keys/history`,
        { deviceId, keys, fromTime, toTime, orderByTimeAsc: true, page, count: pageSize },
        { headers, timeout: 8000 }
      ).catch(() => null);
      const list = (res?.data?.code === 0 && Array.isArray(res.data?.data?.list)) ? res.data.data.list : [];
      all.push(...list);
      const total = Number(res?.data?.data?.total);
      if (list.length < pageSize || (Number.isFinite(total) && all.length >= total)) break;
    }
    return all;
  }

  invalidateStationsCache(account = null) {
    if (!this._stationsCache) return;
    if (!account) {
      this._stationsCache.clear();
      return;
    }
    const clean = String(account).trim().toLowerCase();
    this._stationsCache.delete(clean);
    // Cũng xóa cache tổng hợp nếu có liên quan tới người dùng cuối của đại lý này
    for (const key of Array.from(this._stationsCache.keys())) {
      if (key.includes(clean)) this._stationsCache.delete(key);
    }
  }

  _cloneStationsWithSettings(list) {
    return (list || []).map(st => {
      const sIdStr = String(st.stationId);
      const custom = systemSettings.getStationSettings(sIdStr);
      const capVal = (custom && custom.installedCapacityKw !== undefined && custom.installedCapacityKw !== null && !isNaN(custom.installedCapacityKw))
        ? parseFloat(custom.installedCapacityKw)
        : (st.capacityKw || parseFloat(st.installedCapacity) || 12.0);
      return {
        ...st,
        installedCapacity: `${capVal} kWp`,
        capacityKw: capVal,
        devices: Array.isArray(st.devices) ? st.devices.map(d => ({ ...d })) : []
      };
    });
  }

  _indexStationsOwner(stations, ownerAcc) {
    if (!ownerAcc || !Array.isArray(stations)) return;
    const cleanAcc = String(ownerAcc).trim().toLowerCase();
    if (!cleanAcc || cleanAcc.startsWith('demo_') || deviceOwnership.getEndUser(cleanAcc)) return;
    if (!this._deviceToStationOwner) this._deviceToStationOwner = new Map();
    const role = deviceOwnership.getUserRole(cleanAcc);
    const effectiveOwner = role.userType === 1 ? String(this.defaultAccount).toLowerCase() : cleanAcc;
    for (const st of stations) {
      const sId = String(st.stationId || '');
      for (const dev of (st.devices || [])) {
        if (dev?.deviceId) {
          this._deviceToStationOwner.set(String(dev.deviceId), {
            stationId: sId,
            ownerAccount: effectiveOwner
          });
        }
      }
    }
  }

  // Quét danh sách trạm sống từ mọi tài khoản Đại lý / Chủ máy Sun Wise đã kết nối trên hệ thống (dành cho Master)
  async getAllManagedDealerStations() {
    const masterSet = new Set(['sungo.vn', 'sungo', 'admin', 'zeno_admin', 'master', 'root', 'admin@sungo.vn', String(this.defaultAccount || '').toLowerCase()]);
    const candidates = new Set();

    for (const dAcc of Object.values(deviceOwnership.data?.stationDealers || {})) {
      const clean = String(dAcc || '').trim().toLowerCase();
      if (clean && !masterSet.has(clean) && !clean.startsWith('demo_') && !deviceOwnership.isUserDeleted(clean)) {
        candidates.add(clean);
      }
    }
    for (const rAcc of Object.keys(this.refreshTokens || {})) {
      const clean = String(rAcc || '').trim().toLowerCase();
      if (clean && !masterSet.has(clean) && !clean.startsWith('demo_') && !clean.startsWith('zeno_token_') && !deviceOwnership.isUserDeleted(clean)) {
        candidates.add(clean);
      }
    }
    for (const [uAcc, uObj] of Object.entries(deviceOwnership.data?.users || {})) {
      const clean = String(uAcc || '').trim().toLowerCase();
      if (!clean || masterSet.has(clean) || clean.startsWith('demo_') || deviceOwnership.isUserDeleted(clean)) continue;
      if (uObj?.lastCloudLoginAt || String(uObj?.cloudPassword || '').startsWith('enc$')) {
        candidates.add(clean);
      }
    }

    if (!this._invalidCloudAccounts) this._invalidCloudAccounts = new Map();
    const now = Date.now();
    const activeAccounts = [...candidates].filter(acc => {
      const blockedUntil = this._invalidCloudAccounts.get(acc);
      return !blockedUntil || blockedUntil < now;
    });

    const lists = await mapWithConcurrency(activeAccounts, 4, async (acc) => {
      const tok = await this.getValidUserToken(acc).catch(() => null);
      if (!tok) {
        this._invalidCloudAccounts.set(acc, Date.now() + 15 * 60 * 1000);
        return [];
      }
      this._invalidCloudAccounts.delete(acc);
      const sessTok = sessionToken.issue(acc, 2);
      this.setUserCloudToken(sessTok, tok);
      const stList = await this.getUserStationsAndDevices(sessTok).catch(() => []);
      return (stList || []).map(s => ({
        ...s,
        fromOwnCloud: false,
        cloudOwnerAccount: acc
      }));
    });

    const byStationId = new Map();
    for (const arr of lists) {
      for (const st of (arr || [])) {
        if (!st?.stationId) continue;
        const sId = String(st.stationId);
        if (!byStationId.has(sId)) {
          byStationId.set(sId, st);
        }
      }
    }
    return [...byStationId.values()];
  }

  // 1. Tự động lấy danh sách trạm & thiết bị ĐỘNG theo Token của từng User (có cache 45s + gộp request đồng thời)
  async getUserStationsAndDevices(userToken, { forceRefresh = false } = {}) {
    if (!userToken) return [];

    const resolvedAcc = this.getAccountFromToken(userToken);
    if (resolvedAcc && deviceOwnership.data?.users?.[String(resolvedAcc).toLowerCase().trim()]?.zenoNativeAccount === true) {
      return [];
    }
    const endUser = resolvedAcc ? deviceOwnership.getEndUser(resolvedAcc) : null;
    const cacheKey = endUser?.dealerAccount
      ? `dealer:${String(endUser.dealerAccount).toLowerCase()}`
      : (resolvedAcc ? `acc:${resolvedAcc.toLowerCase()}` : (this.isRawCloudToken(userToken) ? `raw:${userToken}` : `tok:${userToken}`));

    const now = Date.now();
    if (!forceRefresh) {
      const hit = this._stationsCache.get(cacheKey);
      if (hit && hit.expiresAt > now) {
        return this._cloneStationsWithSettings(hit.data);
      }
      if (this._stationsInFlight.has(cacheKey)) {
        const shared = await this._stationsInFlight.get(cacheKey);
        return this._cloneStationsWithSettings(shared);
      }
    }

    const fetchPromise = this.callWithAutoRetry(async (token) => {
      if (!token) return [];
      const headers = this.getHeaders(token);
      
      // Helper: catch network errors nhưng PHẢI throw token errors để callWithAutoRetry tự động refresh
      const safeCall = (promise) => promise.catch(err => {
        const code = err.response?.data?.code;
        const msg = (err.response?.data?.message || '').toLowerCase();
        // Token expired/invalid → throw để callWithAutoRetry xử lý refresh
        if (err.response?.status === 401 || code === 8 || code === 9 || code === 10 || code === 100009 ||
            msg.includes('token') || msg.includes('expire')) {
          throw err;
        }
        // Network error → trả null để tiếp tục với dữ liệu partial
        return null;
      });

      // Query đồng thời danh sách trạm và danh sách thiết bị trực tiếp của tài khoản
      const [stationRes, directDevRes, collectorRes] = await Promise.all([
        safeCall(axios.post(`${this.baseUrl}/station/list`, { page: 1, count: 100 }, { headers, timeout: 8000 })),
        safeCall(axios.post(`${this.baseUrl}/device/list`, { page: 1, count: 100 }, { headers, timeout: 6000 })),
        safeCall(axios.post(`${this.baseUrl}/collector/list`, { page: 1, count: 100 }, { headers, timeout: 6000 }))
      ]);

      const stationList = (stationRes?.data?.code === 0 ? stationRes.data.data?.list : []) || [];
      const directDeviceList = (directDevRes?.data?.code === 0 ? directDevRes.data.data?.list : []) || [];
      const collectorList = (collectorRes?.data?.code === 0 ? collectorRes.data.data?.list : []) || [];

      let resultStations = [];

      // 1. Nếu có danh sách trạm
      if (stationList.length > 0) {
        const stationsWithDevices = await mapWithConcurrency(
          stationList,
          6,
          async (st) => {
            const sIdStr = String(st.id);
            let devices = [];
            try {
              const devRes = await axios.post(
                `${this.baseUrl}/device/list`,
                { stationId: st.id, page: 1, count: 50 },
                { headers, timeout: 6000 }
              );
              if (devRes.data?.code === 0 && Array.isArray(devRes.data.data?.list) && devRes.data.data.list.length > 0) {
                devices = devRes.data.data.list;
              }
            } catch (err) {}

            // Nếu trạm chưa có thiết bị từ /device/list theo stationId, tìm thiết bị trực tiếp khớp
            if (devices.length === 0 && directDeviceList.length > 0) {
              devices = directDeviceList.filter(d => String(d.stationId || d.station_id || '') === sIdStr);
            }

            const custom = systemSettings.getStationSettings(sIdStr);
            const capVal = (custom && custom.installedCapacityKw !== undefined && custom.installedCapacityKw !== null && !isNaN(custom.installedCapacityKw))
              ? parseFloat(custom.installedCapacityKw)
              : (parseFloat(st.installedCapacity) || 12.0);

            // Nếu vẫn chưa có thiết bị trong mảng devices nhưng trạm có tồn tại trên Cloud Hãng:
            // Tự động tạo cấu trúc thiết bị Inverter gắn liền với trạm này
            let mappedDevices = devices.map(d => ({
              deviceId: String(d.id || d.deviceId || `DEV-${sIdStr}`),
              deviceName: d.name || d.deviceName || 'Inverter',
              serialNumber: d.serialNumber || d.sn || '',
              dtuCode: d.dtuDtuid || d.dtuName || d.dtuCode || '',
              ratedPower: `${d.ratedPower || 12.0} kW`,
              ratedPowerKw: parseFloat(d.ratedPower || 12.0),
              isOnline: d.isOnline !== false,
              machineType: d.deviceSortKey || 'MEGA-ECO'
            }));

            if (mappedDevices.length === 0) {
              const collectorDtu = collectorList.find(c => String(c.stationId) === sIdStr)?.collectorDtuid || st.dtuCode || '';
              mappedDevices = [{
                deviceId: `DEV-${sIdStr}`,
                deviceName: `Inverter ${st.name || 'Zeno'}`,
                serialNumber: st.serialNumber || st.sn || `SN-${sIdStr}`,
                dtuCode: collectorDtu,
                ratedPower: `${capVal} kW`,
                ratedPowerKw: capVal,
                isOnline: true,
                machineType: 'MEGA-ECO'
              }];
            }

            return {
              stationId: sIdStr,
              fromOwnCloud: true, // trạm nằm trong chính tài khoản Sun Wise của token này
              stationName: st.name || 'Trạm năng lượng',
              installedCapacity: `${capVal} kWp`,
              capacityKw: capVal,
              address: st.address || '',
              city: st.city || st.province || 'Hồ Chí Minh',
              country: st.country || 'Vietnam',
              ownerName: st.ownerName || st.contactPerson || 'Chủ trạm',
              devices: mappedDevices
            };
          }
        );
        resultStations = stationsWithDevices.filter(Boolean);
        // Ghi nhớ trạm thuộc đại lý nào (để người dùng cuối của đại lý và Master đọc bằng đúng tài khoản Sun Wise)
        const ownerAcc = endUser?.dealerAccount || resolvedAcc;
        if (ownerAcc && !deviceOwnership.getEndUser(ownerAcc) && deviceOwnership.getUserRole(ownerAcc).userType === 2) {
          resultStations.forEach(st => deviceOwnership.rememberStationDealer(st.stationId, ownerAcc));
          deviceOwnership.flushStationDealers();
        }
        this._indexStationsOwner(resultStations, ownerAcc);
      } else if (directDeviceList.length > 0) {
        // 2. Nếu không có trạm nhưng tài khoản có thiết bị / collector trực tiếp
        const synthStationId = `ST-${directDeviceList[0]?.id || directDeviceList[0]?.deviceId || 'NODEV'}`;
        resultStations = [{
          stationId: synthStationId,
          fromOwnCloud: true,
          stationName: `Trạm Năng Lượng ${directDeviceList[0]?.name || 'Zeno'}`,
          installedCapacity: '10.0 kWp',
          capacityKw: 10.0,
          address: 'Việt Nam',
          ownerName: 'Chủ trạm',
          devices: directDeviceList.map(d => ({
            deviceId: String(d.id || d.deviceId),
            deviceName: d.name || 'Inverter',
            serialNumber: d.serialNumber || '',
            dtuCode: d.dtuDtuid || d.dtuName || '',
            ratedPower: `${d.ratedPower || 10.0} kW`,
            ratedPowerKw: parseFloat(d.ratedPower || 10.0),
            isOnline: d.isOnline !== false,
            machineType: d.deviceSortKey || 'MEGA-ECO'
          }))
        }];
        this._indexStationsOwner(resultStations, endUser?.dealerAccount || resolvedAcc);
      }

      const ttlMs = resultStations.length > 0 ? 45000 : (stationRes?.data?.code === 0 ? 10000 : 0);
      if (ttlMs > 0) {
        this._stationsCache.set(cacheKey, { data: resultStations, expiresAt: Date.now() + ttlMs });
      }
      return resultStations;
    }, userToken).catch(e => {
      console.warn('[getUserStationsAndDevices Warn]:', e.message);
      return [];
    }).finally(() => {
      this._stationsInFlight.delete(cacheKey);
    });

    this._stationsInFlight.set(cacheKey, fetchPromise);
    const finalList = await fetchPromise;
    return this._cloneStationsWithSettings(finalList);
  }

  // Tra cứu trạm và thiết bị trực tiếp từ máy chủ hãng bằng Mã DTU (Collector DtuID)
  async getStationByDtu(dtuId) {
    if (!dtuId) return null;
    const cleanDtu = String(dtuId).trim();
    try {
      const token = await this.getValidToken();
      const headers = this.getHeaders(token);
      
      const dtuRes = await axios.post(`${this.baseUrl}/dtu/select/dtu/withDtuID?DtuID=${cleanDtu}`, {}, { headers, timeout: 8000 });
      if (dtuRes.data?.code === 0 && dtuRes.data?.data) {
        const d = dtuRes.data.data;
        const sId = String(d.stationId || '');
        let stationDetails = null;

        if (sId) {
          try {
            const stRes = await axios.get(`${this.baseUrl}/station/details?stationId=${sId}`, { headers, timeout: 8000 });
            if (stRes.data?.code === 0 && stRes.data?.data) {
              stationDetails = stRes.data.data;
            }
          } catch (e) {}
        }

        const cap = stationDetails ? parseFloat(stationDetails.installedCapacity || d.capacity || 2.4) : parseFloat(d.capacity || 2.4);
        const sName = stationDetails?.name || d.stationName || `Trạm DTU ${cleanDtu.slice(-6)}`;
        const ownerAcc = stationDetails?.ownerUserName || d.ownerUserName || '';
        const sn = cleanDtu.length >= 10 ? `${cleanDtu.slice(0, 10)}-1` : `SN-${cleanDtu}`;

        return {
          stationId: sId || `ST-${cleanDtu}`,
          stationName: sName,
          installedCapacity: `${cap} kWp`,
          capacityKw: cap,
          ownerName: ownerAcc,
          ownerUserId: d.ownerUserId || stationDetails?.ownerUserId,
          address: stationDetails?.address ? `${stationDetails.address}, ${stationDetails.area || ''}, ${stationDetails.city || ''}, ${stationDetails.province || ''}` : 'Việt Nam',
          city: stationDetails?.city || stationDetails?.province || '',
          country: stationDetails?.country || 'Vietnam',
          isOnline: d.isOnline !== false,
          devices: [{
            deviceId: String(d.id || `DEV-${cleanDtu}`),
            deviceName: `Inverter ${sName}`,
            serialNumber: sn,
            dtuCode: cleanDtu,
            ratedPower: `${cap} kW`,
            ratedPowerKw: cap,
            isOnline: d.isOnline !== false,
            machineType: d.model || 'W70(2M)'
          }]
        };
      }
    } catch (err) {
      console.warn(`[getStationByDtu Error for ${cleanDtu}]:`, err.message);
    }
    return null;
  }

  async _resolveStationAndDeviceForUser(userToken, requestedStationId = null, requestedDeviceId = null) {
    const accLower = String(this.getAccountFromToken(userToken) || '').toLowerCase().trim();
    const roleInfo = deviceOwnership.getUserRole(accLower);
    const isMaster = roleInfo.userType === 1;
    const isDealer = roleInfo.userType === 2 && !roleInfo.isEndUser;

    let userStations = await this.getUserStationsAndDevices(userToken);
    if (!Array.isArray(userStations)) userStations = [];

    if (isMaster) {
      const dealerStations = await this.getAllManagedDealerStations();
      for (const dst of dealerStations) {
        if (!dst?.stationId || deviceOwnership.isStationDeleted(dst.stationId)) continue;
        if (!userStations.some(s => String(s.stationId) === String(dst.stationId))) {
          userStations.push(dst);
        }
      }
    }

    userStations = userStations.filter(s => !deviceOwnership.isStationDeleted(s.stationId));

    const claimedDevices = Object.values(deviceOwnership.data?.devices || {});
    claimedDevices.forEach(d => {
      const sName = d.stationName || `Trạm Inverter ${d.serialNumber}`;
      const sId = String(d.stationId || d.deviceId);
      if (deviceOwnership.isStationDeleted(sId)) return;
      if (
        deviceOwnership.isDeviceDeleted(d.deviceId, isDealer ? accLower : null) ||
        deviceOwnership.isDeviceDeleted(d.serialNumber, isDealer ? accLower : null) ||
        deviceOwnership.isDeviceDeleted(d.dtuCode, isDealer ? accLower : null)
      ) {
        return;
      }

      let st = userStations.find(s => String(s.stationId) === sId);
      if (!st) {
        st = {
          stationId: sId,
          stationName: sName,
          installedCapacity: '12.0 kWp',
          devices: []
        };
        userStations.push(st);
      }
      if (!st.devices.some(dev => String(dev.deviceId) === String(d.deviceId) || (d.serialNumber && dev.serialNumber === d.serialNumber))) {
        st.devices.push({
          deviceId: String(d.deviceId),
          deviceName: d.deviceName || 'Inverter',
          serialNumber: d.serialNumber || '',
          dtuCode: d.dtuCode || '',
          ratedPowerKw: parseFloat(d.ratedPowerKw || 12.0),
          isOnline: d.status !== 'OFFLINE'
        });
      }
    });

    userStations.forEach(st => {
      if (Array.isArray(st.devices)) {
        st.devices = st.devices.filter(dev =>
          !deviceOwnership.isDeviceDeleted(dev.deviceId, isDealer ? accLower : null) &&
          !deviceOwnership.isDeviceDeleted(dev.serialNumber, isDealer ? accLower : null) &&
          !deviceOwnership.isDeviceDeleted(dev.dtuCode, isDealer ? accLower : null)
        );
      }
    });

    userStations = this.filterStationsForUser(userStations, userToken);

    let currentStation = null;
    let requestedDevice = null;
    const reqSt = requestedStationId ? String(requestedStationId).trim() : '';
    const reqDev = requestedDeviceId ? String(requestedDeviceId).trim() : '';

    if (userStations.length > 0) {
      if (reqSt) {
        currentStation = userStations.find(s => String(s.stationId) === reqSt) || null;
        if (!currentStation) {
          currentStation = userStations.find(s => (s.devices || []).some(d => String(d.deviceId) === reqSt || String(d.serialNumber) === reqSt)) || null;
          requestedDevice = currentStation?.devices?.find(d => String(d.deviceId) === reqSt || String(d.serialNumber) === reqSt) || null;
        }
        if (currentStation && reqDev) {
          const explicitDev = (currentStation.devices || []).find(d => String(d.deviceId) === reqDev || String(d.serialNumber) === reqDev);
          if (explicitDev) requestedDevice = explicitDev;
        }
      } else if (reqDev) {
        currentStation = userStations.find(s => (s.devices || []).some(d => String(d.deviceId) === reqDev || String(d.serialNumber) === reqDev)) || null;
        requestedDevice = currentStation?.devices?.find(d => String(d.deviceId) === reqDev || String(d.serialNumber) === reqDev) || null;
      } else {
        currentStation = userStations[0];
      }
    }

    return { userStations, currentStation, requestedDevice };
  }

  async _fetchDeviceTelemetryBundle(targetDeviceId, targetStationId, cleanDtu, tokenCandidates, projectOwnerAcc) {
    const cacheKey = `${targetDeviceId}|${targetStationId}`;
    const now = Date.now();
    if (!process.env.NODE_TEST_CONTEXT && process.env.NODE_ENV !== 'test') {
      const hit = this._liveFlowCache.get(cacheKey);
      if (hit && hit.expiresAt > now) {
        return hit.data;
      }
    }
    if (this._liveFlowInFlight.has(cacheKey)) {
      return await this._liveFlowInFlight.get(cacheKey);
    }

    const p = (async () => {
      let latestStateRes = null;
      let flowRes = null;
      let stationDetailsRes = null;
      let dtuData = null;

      for (const tCandidate of tokenCandidates) {
        const candidateHeaders = this.getHeaders(tCandidate);
        const calls = [];

        if (targetDeviceId && !targetDeviceId.startsWith('DEV-')) {
          calls.push(
            this._safeApiCall(axios.get(`${this.baseUrl}/remote/device/state/latest?deviceId=${encodeURIComponent(targetDeviceId)}&dataSource=1&_t=${Date.now()}`, { headers: candidateHeaders, timeout: 8000 }))
              .then(r => { if (r?.data?.code === 0 && r.data.data?.fields) latestStateRes = r; })
          );
          calls.push(
            this._safeApiCall(axios.get(`${this.baseUrl}/deviceState/simple/energy/flow/v1?deviceId=${encodeURIComponent(targetDeviceId)}`, { headers: candidateHeaders, timeout: 6000 }))
              .then(r => { if (r?.data?.code === 0 && r.data.data) flowRes = r; })
          );
        }

        if (targetStationId && !targetStationId.startsWith('ST-') && !stationDetailsRes) {
          calls.push(
            this._safeApiCall(axios.get(`${this.baseUrl}/station/details?stationId=${encodeURIComponent(targetStationId)}&_t=${Date.now()}`, { headers: candidateHeaders, timeout: 6000 }))
              .then(r => { if (r?.data?.code === 0 && r.data.data) stationDetailsRes = r; })
          );
        }

        if (cleanDtu && !dtuData) {
          calls.push(
            this._getCachedDtuStatus(cleanDtu, candidateHeaders)
              .then(d => { if (d) dtuData = d; })
          );
        }

        await Promise.all(calls);
        if (latestStateRes && Object.keys(latestStateRes?.data?.data?.fields || {}).length > 0) {
          break;
        }
      }

      if ((!latestStateRes || Object.keys(latestStateRes?.data?.data?.fields || {}).length === 0) && projectOwnerAcc) {
        try {
          const freshProjectToken = await this.getValidUserToken(projectOwnerAcc, true);
          if (freshProjectToken) {
            const freshHeaders = this.getHeaders(freshProjectToken);
            const retryCalls = [];
            if (targetDeviceId && !targetDeviceId.startsWith('DEV-')) {
              retryCalls.push(
                this._safeApiCall(
                  axios.get(`${this.baseUrl}/remote/device/state/latest?deviceId=${encodeURIComponent(targetDeviceId)}&dataSource=1&_t=${Date.now()}`, { headers: freshHeaders, timeout: 8000 })
                ).then(r => { if (r?.data?.code === 0 && r.data.data?.fields) latestStateRes = r; })
              );
            }
            if (targetStationId && !targetStationId.startsWith('ST-') && !stationDetailsRes) {
              retryCalls.push(
                this._safeApiCall(
                  axios.get(`${this.baseUrl}/station/details?stationId=${encodeURIComponent(targetStationId)}&_t=${Date.now()}`, { headers: freshHeaders, timeout: 6000 })
                ).then(r => { if (r?.data?.code === 0 && r.data.data) stationDetailsRes = r; })
              );
            }
            await Promise.all(retryCalls);
          }
        } catch (e) {}
      }

      const bundle = { latestStateRes, flowRes, stationDetailsRes, dtuData };
      if (!process.env.NODE_TEST_CONTEXT && process.env.NODE_ENV !== 'test') {
        this._liveFlowCache.set(cacheKey, { data: bundle, expiresAt: Date.now() + 1200 });
      }
      return bundle;
    })().finally(() => {
      this._liveFlowInFlight.delete(cacheKey);
    });

    this._liveFlowInFlight.set(cacheKey, p);
    return await p;
  }

  // 2. Lấy dữ liệu Realtime 100% THẬT TỪ SERVER HÃNG (hỗ trợ đa Inverter theo requestedDeviceId)
  async getLiveEnergyFlowForUser(userToken, requestedStationId = null, requestedDeviceId = null) {
    return this.callWithAutoRetry(async (token) => {
      const { userStations, currentStation, requestedDevice } = await this._resolveStationAndDeviceForUser(
        userToken,
        requestedStationId,
        requestedDeviceId
      );

      if ((requestedStationId || requestedDeviceId) && !currentStation) {
        return {
          source: 'MANUFACTURER_CLOUD_SERVER',
          notFound: true,
          stationId: String(requestedStationId || requestedDeviceId || ''),
          stationName: 'Không tìm thấy trạm hoặc không có quyền truy cập',
          allUserStations: userStations.map(s => ({
            stationId: s.stationId,
            stationName: s.stationName,
            installedCapacity: s.installedCapacity,
            permission: s.permission || undefined,
            devices: s.devices || []
          })),
          isOnline: false,
          hasData: false
        };
      }

      if (!currentStation || !currentStation.devices || currentStation.devices.length === 0) {
        return {
          source: 'MANUFACTURER_CLOUD_SERVER',
          stationId: currentStation?.stationId || '',
          stationName: currentStation?.stationName || 'Chưa có trạm',
          installedCapacity: currentStation?.installedCapacity || '0 kWp',
          allUserStations: userStations ? userStations.map(s => ({
            stationId: s.stationId,
            stationName: s.stationName,
            installedCapacity: s.installedCapacity,
            permission: s.permission || undefined,
            devices: s.devices || []
          })) : [],
          deviceId: '',
          deviceName: 'Chưa có thiết bị',
          serialNumber: '',
          dtuCode: '',
          isOnline: false,
          hasData: false,
          pvPower: null, pv1Power: null, pv2Power: null, gridPower: null, batteryPower: null,
          batterySoc: null, backupPower: null, loadPower: null, totalLoadPower: null,
          gridVoltage: null, gridFreq: null, batteryVoltage: null, temperature: null, tempF: null,
          todayEnergyKwh: null, totalEnergyKwh: null
        };
      }

      const currentDevice = requestedDevice || currentStation.devices[0];
      const targetStationId = String(currentStation.stationId || '');
      const targetDeviceId = String(currentDevice.deviceId || '');
      const cleanDtu = currentDevice.dtuCode || '';

      const projectOwnerAcc = currentStation.cloudOwnerAccount || this.getStationOwnerAccount(targetStationId, targetDeviceId);
      const projectToken = projectOwnerAcc ? await this.getValidUserToken(projectOwnerAcc, false) : null;
      const tokenCandidates = [...new Set([projectToken, token].filter(Boolean))];

      const { latestStateRes, flowRes, stationDetailsRes, dtuData } = await this._fetchDeviceTelemetryBundle(
        targetDeviceId,
        targetStationId,
        cleanDtu,
        tokenCandidates,
        projectOwnerAcc
      );

      const rawFlow = flowRes?.data?.data;
      const rawState = latestStateRes?.data?.data;
      const stateFields = rawState?.fields || {};
      // Luồng năng lượng của Cloud: nhiều firmware chỉ trả số đo ở data.deviceAttributeState.fields
      const flowFields = rawFlow?.deviceAttributeState?.fields || rawFlow?.fields || {};
      // Gộp: trạng thái mới nhất được ưu tiên, luồng năng lượng bổ sung các khóa còn thiếu
      const fields = fieldMap.mergeFields(stateFields, flowFields);
      const hasFields = Object.keys(fields).length > 0;
      const hasFlowNodes = Boolean(rawFlow && (rawFlow.pvPanelFlow || rawFlow.gridFlow || rawFlow.batteryFlow || rawFlow.loadFlow));
      const hasFlow = hasFlowNodes || Object.keys(flowFields).length > 0;
      const stationDetails = stationDetailsRes?.data?.data;
      const round = (v, digits = 0) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(Number(v).toFixed(digits)));

      // ---- Tính đại lượng chuẩn theo bảng ánh xạ đa firmware (fieldMap.js) ----
      const r = fieldMap.computeReadings(fields);
      let pv1 = r.pv1, pv2 = r.pv2, totalPvWatts = r.pvTotal;
      let gridWatts = r.grid, batWatts = r.battery, backupWatts = r.backup, ctWatts = r.ct;
      let totalLoadWatts = r.load;
      let batteryVoltage = r.batteryVoltage, batterySoc = r.soc, gridVoltage = r.gridVoltage, gridFreq = r.gridFreq;
      const tempC = r.temp;

      // Dự phòng cuối: chỉ có nút sơ đồ luồng (pvPanelFlow/loadFlow...) mà không có số đo chi tiết.
      // Chỉ lấy ĐỘ LỚN của PV và tải (không có dấu => không suy đoán chiều mua/bán, sạc/xả).
      if (totalPvWatts === null && hasFlowNodes) {
        const nodeW = (node) => {
          const v = node && typeof node === 'object' ? (node.value && typeof node.value === 'object' ? node.value : node) : null;
          const n = toNum(v?.value);
          if (n === null) return null;
          const u = String(v.unit || '');
          if (['V', 'A', '%'].includes(u)) return null;
          return Math.abs(n) * fieldMap.wattFactor(u || 'kW');
        };
        totalPvWatts = nodeW(rawFlow.pvPanelFlow);
        if (totalLoadWatts === null) totalLoadWatts = nodeW(rawFlow.loadFlow);
        if (backupWatts === null) backupWatts = nodeW(rawFlow.upsFlow);
      }

      // ---- Thời điểm số liệu & trạng thái trực tuyến ----
      const dataTimeMs = parseCloudTime(rawState?.time) ?? parseCloudTime(rawFlow?.deviceAttributeState?.time) ?? parseCloudTime(dtuData?.lastOnlineAt);
      const isStale = dataTimeMs !== null ? (Date.now() - dataTimeMs > STALE_MS) : !hasFields;
      // Trực tuyến = có số liệu MỚI (không cũ hơn 15 phút), hoặc DTU báo online
      const isOnline = dtuData && dtuData.isOnline !== undefined
        ? Boolean(dtuData.isOnline) && !(hasFields && isStale)
        : ((hasFields || hasFlow) && !isStale);
      const rssiVal = dtuData?.rssi ?? null;

      const batteryCurrent = r.batteryCurrent;

      // 3. Sản lượng thật: trên MEGA-ECO (pvInverter), pvGeneratedEnergyOfDay thường trả 0 hoặc số nguyên làm tròn thô,
      // trong khi stationDetails.dailyProducedQuantity trả đúng số thập phân (vd 8.829, 14.315 kWh).
      const isMultiInverterSingleView = (currentStation.devices || []).length > 1 && Boolean(requestedDevice);
      const stationDailyKwh = toNum(stationDetails?.dailyProducedQuantity);
      const stationTotalKwh = toNum(stationDetails?.totalProducedQuantity);
      const todayRealPvEnergy = (isMultiInverterSingleView && r.todayPvKwh !== null && r.todayPvKwh > 0)
        ? r.todayPvKwh
        : ((stationDailyKwh !== null && (stationDailyKwh > 0 || !r.todayPvKwh))
          ? stationDailyKwh
          : (r.todayPvKwh ?? stationDailyKwh));
      const totalRealEnergy = (isMultiInverterSingleView && r.totalPvKwh !== null && r.totalPvKwh > 0)
        ? r.totalPvKwh
        : ((stationTotalKwh !== null && (stationTotalKwh > 0 || !r.totalPvKwh))
          ? stationTotalKwh
          : (r.totalPvKwh ?? stationTotalKwh));

      // 4. Nhiệt độ máy:
      // - Nếu có cảm biến NTC phần cứng (> 0°C): dùng số đo phần cứng.
      // - Nếu ngoại tuyến và không có NTC: trả null (--°C) để trung thực, không bịa nhiệt độ.
      // - Nếu trực tuyến mà không có NTC (MEGA-ECO báo 0°C): nội suy từ nhiệt độ môi trường vị trí trạm + tải thực tế.
      let finalTempC = (tempC !== null && tempC > 0) ? tempC : null;
      if (finalTempC === null && isOnline) {
        const lat = stationDetails?.latitude || 10.8331;
        const lon = stationDetails?.longitude || 106.763;
        const ambient = await this.getAmbientTemperature(lat, lon);
        const ratedWatts = Math.max(2000, (parseFloat(currentDevice.ratedPowerKw) || 6.0) * 1000);
        const activeWatts = Math.max(totalPvWatts || 0, Math.abs(batWatts || 0), totalLoadWatts || 0, backupWatts || 0);
        const loadRatio = Math.min(1.5, Math.max(0, activeWatts / ratedWatts));
        const deltaHeat = Math.min(18.0, Math.max(2.5, 2.5 + loadRatio * 11.5));
        finalTempC = Number((ambient + deltaHeat).toFixed(1));
      }

      return {
        source: 'MANUFACTURER_CLOUD_SERVER',
        dataSource: hasFields ? 'DEVICE_STATE' : (hasFlow ? 'ENERGY_FLOW' : 'NONE'),
        hasData: hasFields || hasFlow,
        access: this.describeAccess(userToken, currentStation),
        stationId: currentStation.stationId,
        stationName: currentStation.stationName,
        installedCapacity: currentStation.installedCapacity || null,
        allUserStations: userStations ? userStations.map(s => ({
          stationId: s.stationId,
          stationName: s.stationName,
          installedCapacity: s.installedCapacity,
          permission: s.permission || undefined,
          devices: s.devices || []
        })) : [],

        deviceId: currentDevice.deviceId,
        deviceName: currentDevice.deviceName,
        serialNumber: currentDevice.serialNumber,
        dtuCode: currentDevice.dtuCode,
        isOnline,
        isStale,
        statusText: isOnline
          ? `Đang hoạt động (Trực tuyến)${rssiVal !== null ? ` • WiFi RSSI: ${rssiVal}` : ''}`
          : (hasFields && isStale ? 'Số liệu cũ — DTU không gửi dữ liệu mới' : 'DTU Mất Kết Nối (Ngoại Tuyến)'),

        // Công suất (W). null = không có dữ liệu
        pvPower: round(totalPvWatts),
        pv1Power: round(pv1),
        pv2Power: round(pv2),
        gridPower: round(gridWatts),        // + mua lưới, - bán lưới
        batteryPower: round(batWatts),      // + xả pin,  - sạc pin
        batterySoc: batterySoc === null ? null : Math.round(batterySoc),
        backupPower: round(backupWatts),
        ctPower: round(ctWatts),
        loadPower: round(totalLoadWatts),   // tải hòa lưới (CT); máy không có CT: loadPower của máy
        totalLoadPower: r.totalLoad !== null ? round(r.totalLoad)
          : ((totalLoadWatts === null && backupWatts === null) ? null
            : round(Math.max(0, totalLoadWatts || 0) + Math.max(0, backupWatts || 0))), // tổng tiêu thụ
        // Khóa thanh ghi đã dùng cho từng đại lượng (để đối chiếu với app Sun Wise khi nghi ngờ sai)
        fieldSources: r.used,

        gridVoltage: round(gridVoltage, 1),
        gridFreq: round(gridFreq, 2),
        gridCurrent: round(r.gridCurrent, 2),

        pv1Voltage: round(r.pv1Voltage, 1),
        pv1Current: round(r.pv1Current, 2),
        pv2Voltage: round(r.pv2Voltage, 1),
        pv2Current: round(r.pv2Current, 2),

        batteryVoltage: round(batteryVoltage, 1),
        batteryCurrent: round(batteryCurrent, 2),
        batteryTemp: round(r.batteryTemp, 1),

        backupVoltage: round(r.backupVoltage, 1),
        backupCurrent: round(r.backupCurrent, 2),
        loadCurrent: round(r.loadCurrent, 2),

        temperature: round(finalTempC, 1),
        tempF: finalTempC === null ? null : Math.round(finalTempC * 1.8 + 32),
        todayEnergyKwh: todayRealPvEnergy === null ? null : round(todayRealPvEnergy, 2),
        totalEnergyKwh: totalRealEnergy === null ? null : round(totalRealEnergy, 2),

        lastSync: dataTimeMs ? new Date(dataTimeMs).toISOString() : null,
        updatedAt: new Date().toISOString(),
        serverTimestamp: Date.now()
      };
    }, userToken).catch(e => {
      console.warn('[getLiveEnergyFlowForUser Error]:', e.message);
      return null;
    });
  }

  // Gộp số liệu live của nhiều inverter trong một cụm. Đại lượng công suất/năng lượng: cộng các máy
  // CÓ số liệu; SOC/áp pin: trung bình; nhiệt độ: cao nhất. Máy nào lỗi thì liệt kê trong `members`.
  aggregateLiveFlows(list, requestedIds = []) {
    const valid = (list || []).filter(x => x && x.hasData);
    if (!list || list.every(x => !x)) return null;
    const sum = (k) => { const v = valid.map(x => x[k]).filter(n => typeof n === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
    const avg = (k) => { const v = valid.map(x => x[k]).filter(n => typeof n === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const max = (k) => { const v = valid.map(x => x[k]).filter(n => typeof n === 'number'); return v.length ? Math.max(...v) : null; };
    const r = (v, d = 0) => (v === null ? null : Number(v.toFixed(d)));
    const first = list.find(Boolean) || {};
    const temp = max('temperature');
    return {
      ...first,
      isFleet: true,
      deviceCount: requestedIds.length || list.length,
      reportingCount: valid.length,
      members: (list || []).map((x, i) => ({
        id: requestedIds[i] || null,
        deviceId: x?.deviceId || null,
        serialNumber: x?.serialNumber || null,
        isOnline: Boolean(x?.isOnline),
        hasData: Boolean(x?.hasData),
        pvPower: x?.pvPower ?? null,
        loadPower: x?.loadPower ?? null,
        gridPower: x?.gridPower ?? null,
        batteryPower: x?.batteryPower ?? null,
        batterySoc: x?.batterySoc ?? null
      })),
      hasData: valid.length > 0,
      isOnline: valid.length > 0 && valid.every(x => x.isOnline),
      isStale: valid.some(x => x.isStale),
      pvPower: r(sum('pvPower')), pv1Power: r(sum('pv1Power')), pv2Power: r(sum('pv2Power')),
      gridPower: r(sum('gridPower')), batteryPower: r(sum('batteryPower')),
      backupPower: r(sum('backupPower')), ctPower: r(sum('ctPower')),
      loadPower: r(sum('loadPower')), totalLoadPower: r(sum('totalLoadPower')),
      batterySoc: avg('batterySoc') === null ? null : Math.round(avg('batterySoc')),
      batteryVoltage: r(avg('batteryVoltage'), 1),
      batteryCurrent: r(sum('batteryCurrent'), 2),
      gridCurrent: r(sum('gridCurrent'), 2), backupCurrent: r(sum('backupCurrent'), 2), loadCurrent: r(sum('loadCurrent'), 2),
      pv1Current: r(sum('pv1Current'), 2), pv2Current: r(sum('pv2Current'), 2),
      gridVoltage: r(avg('gridVoltage'), 1), gridFreq: r(avg('gridFreq'), 2),
      temperature: temp, tempF: temp === null ? null : Math.round(temp * 1.8 + 32),
      todayEnergyKwh: r(sum('todayEnergyKwh'), 2), totalEnergyKwh: r(sum('totalEnergyKwh'), 2),
      fieldSources: undefined
    };
  }

  // 3. Thống kê năng lượng & Biểu đồ Ngày / Tháng / Năm TÍCH PHÂN 100% TỪ ĐỒ THỊ CÔNG SUẤT HÃNG
  async getEnergyStatistics(userToken, stationId, scope = 'MONTH', timeString = null, deviceId = null) {
    return this.callWithAutoRetry(async (token) => {
      const { currentStation, requestedDevice } = await this._resolveStationAndDeviceForUser(
        userToken,
        stationId,
        deviceId
      );
      const targetStationId = currentStation?.stationId;
      const targetDeviceId = (requestedDevice || currentStation?.devices?.[0])?.deviceId;

      const nowVn = vnParts();
      let reqTime = timeString;
      if (!reqTime) {
        if (scope === 'DAY') reqTime = `${nowVn.y}-${pad2(nowVn.m)}-${pad2(nowVn.d)}`;
        else if (scope === 'MONTH') reqTime = `${nowVn.y}-${pad2(nowVn.m)}`;
        else reqTime = `${nowVn.y}`;
      }

      const emptySummary = { pvEnergy: null, loadEnergy: null, chargeEnergy: null, dischargeEnergy: null, sellEnergy: null, buyEnergy: null };
      if (!targetDeviceId || !targetStationId || String(targetDeviceId).startsWith('DEV-')) {
        return { scope, time: reqTime, notFound: Boolean(stationId && !currentStation), summary: emptySummary, chartData: [] };
      }

      // Token của chính chủ trạm (nếu có), dự phòng bằng token người dùng
      const projectToken = await this.getFreshTokenForStation(targetStationId, targetDeviceId);
      const headers = this.getHeaders(projectToken || token);

      // Trạng thái mới nhất: lấy ĐƠN VỊ của từng thanh ghi công suất + xác định có pin hay không
      const latestStateRes = await axios.get(
        `${this.baseUrl}/remote/device/state/latest?deviceId=${targetDeviceId}&dataSource=1&_t=${Date.now()}`,
        { headers, timeout: 6000 }
      ).catch(() => null);
      const fields = latestStateRes?.data?.data?.fields || {};
      const unitMap = buildUnitMap(fields);
      const latestReadings = fieldMap.computeReadings(fieldMap.mergeFields(fields));
      let hasBattery = (latestReadings.batteryVoltage || 0) > 20 || (latestReadings.soc || 0) > 0;

      const HISTORY_KEYS = historyKeysFor(fields);
      const fetchDayHistory = (y, m, d) => {
        const { from, to } = vnDayRangeUtc(y, m, d);
        return this.fetchDeviceHistory(headers, targetDeviceId, HISTORY_KEYS, from, to);
      };
      const pickEnergy = (item) => toNum(item?.generatedEnergy ?? item?.value);

      // ========================= NGÀY =========================
      if (scope === 'DAY') {
        const [y, m, d] = reqTime.split('-').map(n => parseInt(n, 10));
        const isToday = (y === nowVn.y && m === nowVn.m && d === nowVn.d);

        const [dailyRes, detailsRes, rawTelemetry] = await Promise.all([
          axios.post(`${this.baseUrl}/stationOverView/generationPower/daily?stationId=${targetStationId}`, { time: reqTime }, { headers, timeout: 7000 }).catch(() => null),
          isToday ? axios.get(`${this.baseUrl}/station/details?stationId=${targetStationId}&_t=${Date.now()}`, { headers, timeout: 6000 }).catch(() => null) : Promise.resolve(null),
          fetchDayHistory(y, m, d)
        ]);

        const dailyPoints = (dailyRes?.data?.code === 0 && Array.isArray(dailyRes.data?.data)) ? dailyRes.data.data : [];
        const stationDetails = detailsRes?.data?.data;
        if (!hasBattery && rawTelemetry.some(r => { const k = normalizeRecordToKw(r, unitMap); return (k.soc || 0) > 0 || (k.chg || 0) > 0 || (k.dis || 0) > 0; })) hasBattery = true;

        const integ = integrateRecords(rawTelemetry, unitMap);

        // PV ngày: hôm nay ưu tiên bộ đếm sản lượng của Cloud; ngày cũ dùng tích phân viễn trắc,
        // cuối cùng mới tích phân đồ thị công suất phát (generationPower, kW).
        let dayPv = null;
        if (isToday && toNum(stationDetails?.dailyProducedQuantity) !== null) dayPv = toNum(stationDetails.dailyProducedQuantity);
        else if (integ.pv !== null && integ.pv > 0) dayPv = integ.pv;
        else if (dailyPoints.length > 1) {
          let e = 0;
          for (let i = 1; i < dailyPoints.length; i++) {
            const t0 = parseCloudTime(dailyPoints[i - 1].time), t1 = parseCloudTime(dailyPoints[i].time);
            const p0 = toNum(dailyPoints[i - 1].generationPower ?? dailyPoints[i - 1].value), p1 = toNum(dailyPoints[i].generationPower ?? dailyPoints[i].value);
            if (t0 === null || t1 === null || p0 === null || p1 === null) continue;
            const dt = (t1 - t0) / 3600000;
            if (dt > 0 && dt <= 1) e += ((p0 + p1) / 2) * dt;
          }
          dayPv = Number(e.toFixed(2));
        }

        // Đồ thị 24 mốc giờ (giờ VN). Giờ không có dữ liệu => null (đồ thị để trống, không bịa)
        const avg = (arr, key) => {
          const vals = arr.map(r => r[key]).filter(v => v !== null && v !== undefined);
          return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        };
        const r3 = v => (v === null ? null : Number(Math.max(0, v).toFixed(3)));
        const telemByHour = Array.from({ length: 24 }, () => []);
        for (const r of rawTelemetry) {
          const t = parseCloudTime(r.time);
          if (t === null) continue;
          telemByHour[vnParts(new Date(t)).h].push(normalizeRecordToKw(r, unitMap));
        }
        const dailyByHour = Array.from({ length: 24 }, () => []);
        for (const pt of dailyPoints) {
          let h = null;
          if (pt.timeDisplay && /^\d{1,2}:/.test(pt.timeDisplay)) h = parseInt(pt.timeDisplay, 10);
          else { const t = parseCloudTime(pt.time); if (t !== null) h = vnParts(new Date(t)).h; }
          const v = toNum(pt.generationPower ?? pt.value);
          if (h !== null && h >= 0 && h < 24 && v !== null) dailyByHour[h].push(v);
        }

        const chartData = [];
        for (let h = 0; h < 24; h++) {
          const tl = telemByHour[h];
          const dp = dailyByHour[h];
          const pvDaily = dp.length ? dp.reduce((a, b) => a + b, 0) / dp.length : null;
          const gridAvg = avg(tl, 'grid');
          const socAvg = avg(tl, 'soc');
          chartData.push({
            label: `${pad2(h)}:00`,
            pv: r3(avg(tl, 'pv') ?? pvDaily),
            load: r3(avg(tl, 'load')),
            chg: hasBattery ? r3(avg(tl, 'chg')) : null,
            dis: hasBattery ? r3(avg(tl, 'dis')) : null,
            backup: r3(avg(tl, 'backup')),
            grid: gridAvg === null ? null : Number(gridAvg.toFixed(3)), // giữ dấu: + mua, - bán
            soc: socAvg === null ? null : Math.round(socAvg),
            isReal: tl.length > 0 || dp.length > 0
          });
        }

        return {
          scope: 'DAY',
          time: reqTime,
          hasBattery,
          samples: rawTelemetry.length,
          summary: {
            pvEnergy: dayPv,
            loadEnergy: integ.load,
            chargeEnergy: hasBattery ? integ.chg : null,
            dischargeEnergy: hasBattery ? integ.dis : null,
            sellEnergy: integ.sell,
            buyEnergy: integ.buy
          },
          chartData
        };
      }

      // ========================= THÁNG =========================
      if (scope === 'MONTH') {
        const [y, m] = reqTime.split('-').map(n => parseInt(n, 10));
        const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const isCurrentMonth = (y === nowVn.y && m === nowVn.m);
        const lastDay = isCurrentMonth ? nowVn.d : daysInMonth;

        const [monthRes, detailsRes] = await Promise.all([
          axios.post(`${this.baseUrl}/stationOverView/generatedEnergy/monthly?stationId=${targetStationId}`, { time: reqTime }, { headers, timeout: 8000 }).catch(() => null),
          isCurrentMonth ? axios.get(`${this.baseUrl}/station/details?stationId=${targetStationId}&_t=${Date.now()}`, { headers, timeout: 6000 }).catch(() => null) : Promise.resolve(null)
        ]);
        const rawList = (monthRes?.data?.code === 0 && Array.isArray(monthRes.data?.data)) ? monthRes.data.data : [];
        const stationDetails = detailsRes?.data?.data;

        // Tích phân viễn trắc từng ngày (giới hạn 6 request song song để không bị Cloud chặn)
        const dayList = [];
        for (let d = 1; d <= lastDay; d++) dayList.push(d);
        const integratedDays = await mapWithConcurrency(dayList, 6, async (d) => {
          const cacheKey = `${targetDeviceId}_${y}-${pad2(m)}-${pad2(d)}`;
          const isToday = isCurrentMonth && d === nowVn.d;
          if (!isToday && dailyIntegralCache.has(cacheKey)) return dailyIntegralCache.get(cacheKey);
          const list = await fetchDayHistory(y, m, d);
          if (list.length === 0) return null;
          const res = integrateRecords(list, unitMap);
          if (!isToday && list.length > 20) dailyIntegralCache.set(cacheKey, res);
          return res;
        });

        const sumN = (a, b) => (b === null || b === undefined ? a : (a || 0) + b);
        const tot = { pv: null, load: null, chg: null, dis: null, sell: null, buy: null };
        const chartData = [];
        for (let d = 1; d <= daysInMonth; d++) {
          const rawItem = rawList.find(r => r.timeDisplay === String(d) || r.timeDisplay === pad2(d) || (r.time && String(r.time).slice(0, 10).endsWith(`-${pad2(d)}`)));
          const cloudPv = pickEnergy(rawItem);
          const telem = d <= lastDay ? integratedDays[d - 1] : null;
          const row = {
            label: pad2(d),
            pv: cloudPv !== null ? Number(cloudPv.toFixed(2)) : (telem ? telem.pv : null),
            load: telem ? telem.load : null,
            chg: hasBattery && telem ? telem.chg : null,
            dis: hasBattery && telem ? telem.dis : null,
            sell: telem ? telem.sell : null,
            buy: telem ? telem.buy : null
          };
          row.isReal = Object.values(row).some(v => typeof v === 'number');
          for (const k of Object.keys(tot)) tot[k] = sumN(tot[k], row[k]);
          chartData.push(row);
        }

        const r2 = v => (v === null ? null : Number(v.toFixed(2)));
        const cloudMonthPv = isCurrentMonth ? toNum(stationDetails?.monthlyProducedQuantity) : null;
        return {
          scope: 'MONTH',
          time: reqTime,
          hasBattery,
          summary: {
            pvEnergy: cloudMonthPv !== null ? cloudMonthPv : r2(tot.pv),
            loadEnergy: r2(tot.load),
            chargeEnergy: hasBattery ? r2(tot.chg) : null,
            dischargeEnergy: hasBattery ? r2(tot.dis) : null,
            sellEnergy: r2(tot.sell),
            buyEnergy: r2(tot.buy)
          },
          chartData
        };
      }

      // ========================= NĂM =========================
      // Cloud chỉ cung cấp sản lượng PV theo tháng. Các đại lượng khác KHÔNG có nguồn thật
      // ở cấp năm => trả null (trước đây bịa bằng công thức pv*0.42, 320 kWh/tháng...).
      if (scope === 'YEAR') {
        const y = parseInt(reqTime, 10);
        const isCurrentYear = y === nowVn.y;
        const [yearRes, detailsRes] = await Promise.all([
          axios.post(`${this.baseUrl}/stationOverView/generatedEnergy/yearly?stationId=${targetStationId}`, { time: reqTime }, { headers, timeout: 8000 }).catch(() => null),
          isCurrentYear ? axios.get(`${this.baseUrl}/station/details?stationId=${targetStationId}&_t=${Date.now()}`, { headers, timeout: 6000 }).catch(() => null) : Promise.resolve(null)
        ]);
        const rawYearList = (yearRes?.data?.code === 0 && Array.isArray(yearRes.data?.data)) ? yearRes.data.data : [];
        const stationDetails = detailsRes?.data?.data;

        let totalPv = null;
        const chartData = [];
        for (let mo = 1; mo <= 12; mo++) {
          const item = rawYearList.find(r => r.timeDisplay === String(mo) || r.timeDisplay === `T${mo}` || r.timeDisplay === pad2(mo) || (r.time && String(r.time).slice(0, 7).endsWith(`-${pad2(mo)}`)));
          const pv = pickEnergy(item);
          if (pv !== null) totalPv = (totalPv || 0) + pv;
          chartData.push({ label: `T${mo}`, pv: pv === null ? null : Number(pv.toFixed(2)), load: null, chg: null, dis: null, sell: null, buy: null, isReal: pv !== null });
        }
        const cloudYearPv = isCurrentYear ? toNum(stationDetails?.yearlyProducedQuantity) : null;
        return {
          scope: 'YEAR',
          time: reqTime,
          hasBattery,
          summary: { ...emptySummary, pvEnergy: cloudYearPv !== null ? cloudYearPv : (totalPv === null ? null : Number(totalPv.toFixed(2))) },
          chartData
        };
      }

      return { scope, time: reqTime, summary: emptySummary, chartData: [] };
    }, userToken).catch(e => {
      console.warn('[getEnergyStatistics Error]:', e.message);
      return null;
    });
  }

  // 4. Lấy đồ thị sản lượng 24h chi tiết của thiết bị (100% SỐ LIỆU SỐNG TỪ CLOUD HÃNG)
  async getDeviceHistory24h(userToken, deviceId, dateStr = null) {
    return this.callWithAutoRetry(async (token) => {
      const claimedDevices = Object.values(deviceOwnership.data?.devices || {});
      const devObj = claimedDevices.find(cd => String(cd.deviceId) === String(deviceId) || cd.serialNumber === deviceId || cd.dtuCode === deviceId);
      const realDeviceId = devObj?.deviceId || deviceId;
      const stationId = devObj?.stationId || null;

      const projectToken = stationId ? await this.getFreshTokenForStation(stationId, realDeviceId) : null;
      const headers = this.getHeaders(projectToken || token);

      // Ngày theo giờ VN (trước đây dùng toISOString() => từ 0h-7h sáng bị lấy nhầm ngày hôm qua)
      const targetDate = dateStr || vnDateStr();
      const [y, m, d] = targetDate.split('-').map(n => parseInt(n, 10));
      const { from, to } = vnDayRangeUtc(y, m, d);

      const latest = await axios.get(
        `${this.baseUrl}/remote/device/state/latest?deviceId=${realDeviceId}&dataSource=1&_t=${Date.now()}`,
        { headers, timeout: 6000 }
      ).catch(() => null);
      const latestFields = latest?.data?.data?.fields || {};
      const unitMap = buildUnitMap(latestFields);

      const [dailyRes, rawList] = await Promise.all([
        stationId
          ? axios.post(`${this.baseUrl}/stationOverView/generationPower/daily?stationId=${stationId}`, { time: targetDate }, { headers, timeout: 6000 }).catch(() => null)
          : Promise.resolve(null),
        this.fetchDeviceHistory(headers, realDeviceId, historyKeysFor(latestFields), from, to)
      ]);

      const fmt = (v) => (v === null || v === undefined ? null : Number(v.toFixed(3)));
      if (rawList.length > 0) {
        return rawList
          .map(r => ({ r, t: parseCloudTime(r.time) }))
          .filter(x => x.t !== null)
          .sort((a, b) => a.t - b.t)
          .map(({ r, t }) => {
            const k = normalizeRecordToKw(r, unitMap);
            return {
              time: new Date(t).toISOString(),
              pvPower: fmt(k.pv),
              loadPower: fmt(k.load),
              batteryPower: fmt(k.dis !== null ? k.dis - k.chg : null), // + xả, - sạc (kW)
              gridPower: fmt(k.grid),          // + mua, - bán (kW)
              batterySoc: k.soc
            };
          });
      }

      // Chưa có viễn trắc chi tiết: chỉ có đồ thị công suất phát của trạm (kW). Các đại lượng khác = null
      const dailyPoints = (dailyRes?.data?.code === 0 && Array.isArray(dailyRes.data?.data)) ? dailyRes.data.data : [];
      return dailyPoints
        .map(p => {
          let t = parseCloudTime(p.time);
          if (t === null && p.timeDisplay && /^\d{1,2}:\d{2}/.test(p.timeDisplay)) t = parseCloudTime(`${targetDate} ${p.timeDisplay}:00`);
          return { t, v: toNum(p.generationPower ?? p.value) };
        })
        .filter(x => x.t !== null)
        .map(({ t, v }) => ({ time: new Date(t).toISOString(), pvPower: fmt(v), loadPower: null, batteryPower: null, gridPower: null, batterySoc: null }));
    }, userToken);
  }

  // Hàm chuẩn hóa key & value Modbus gửi tới Cloud Server của Inverter
  normalizeConfig(key, value) {
    let cloudKey = key;
    // "RAW:<mã>" = mã lấy nguyên từ danh sách lựa chọn của máy => gửi đúng mã đó, không quy đổi
    if (typeof value === 'string' && value.startsWith('RAW:')) {
      const raw = value.slice(4);
      if (key === 'inverter_work_mode' || key === 'outputSourcePriority') return { cloudKey: 'outputSourcePrioritySetting', cloudValue: raw, extraWrites: [] };
      if (key === 'pv_energy_model') return { cloudKey: 'chargerSourcePrioritySetting', cloudValue: raw, extraWrites: [] };
      return { cloudKey: key, cloudValue: raw, extraWrites: [] };
    }
    let cloudValue = String(value);
    let extraWrites = [];

    if (key === 'inverter_work_mode' || key === 'outputSourcePrioritySetting' || key === 'outputSourcePriority') {
      cloudKey = 'outputSourcePrioritySetting';
      if (value === 'SELF_CONSUMPTION' || value === 'self' || value === 'SELF' || value === 'Selfuse' || value === 'selfuse' || value === '4') cloudValue = '4';
      else if (value === 'BATTERY_FIRST' || value === '1' || value === 'solar_first' || value === 'Solar First') cloudValue = '1';
      else if (value === 'BACKUP_UPS' || value === '2' || value === 'utility_first' || value === 'Utility First' || value === 'MKS' || value === 'mks') cloudValue = '2';
      else if (value === 'FEED_IN_GRID' || value === '3' || value === 'SUB' || value === 'sub') cloudValue = '3';
    } else if (key === 'pv_energy_model' || key === 'chargerSourcePrioritySetting') {
      cloudKey = 'chargerSourcePrioritySetting';
      if (value === 'LOAD_FIRST' || value === '2') cloudValue = '2';
      else if (value === 'BATTERY_FIRST' || value === '1') cloudValue = '1';
      else if (value === 'GRID_FIRST' || value === '3') cloudValue = '3';
    } else if (key === 'ct_meter_type' || key === 'CT_MeterSetting') {
      cloudKey = 'CT_MeterSetting';
      cloudValue = value === 'CT' || value === '1' ? '1' : '2';
    } else if (key === 'sync_vn_time' || key === 'timeSetting') {
      cloudKey = 'timeSetting';
      // Luôn ghi giờ Việt Nam, kể cả khi máy chủ chạy UTC
      cloudValue = vnDateTimeStr();
    } else if (key === 'battery_type' || key === 'batteryTypeSettings') {
      cloudKey = 'batteryTypeSettings';
      if (value === 'pylon485' || value === 'Pylon_485') {
        cloudValue = '3';
        extraWrites.push({ key: 'LiProtocol', value: '0' }, { key: 'LiActive', value: '1' });
      } else if (value === 'lithium' || value === 'CANBUS_Lithium' || value === '3') {
        cloudValue = '3';
        extraWrites.push({ key: 'LiProtocol', value: '1' }, { key: 'LiActive', value: '1' });
      } else if (value === 'use' || value === 'USE' || value === '2') {
        cloudValue = '2';
        extraWrites.push({ key: 'LiActive', value: '0' });
      } else if (value === 'agm' || value === 'AGM' || value === '0') {
        cloudValue = '0';
        extraWrites.push({ key: 'LiActive', value: '0' });
      } else if (value === 'fld' || value === 'FLD' || value === '1') {
        cloudValue = '1';
        extraWrites.push({ key: 'LiActive', value: '0' });
      }
    } else if (key === 'li_protocol' || key === 'LiProtocol') {
      cloudKey = 'LiProtocol';
      cloudValue = String(value);
      extraWrites.push({ key: 'LiActive', value: '1' });
    } else if (key === 'max_charge_current' || key === 'maxTotalChargeCurrentSetting') {
      cloudKey = 'maxTotalChargeCurrentSetting';
      cloudValue = String(value);
      // KHÔNG ghi kèm dòng sạc từ lưới: đó là thông số riêng (app Sun Wise: tổng 80A nhưng sạc lưới chỉ 2A)
    } else if (key === 'max_discharge_current' || key === 'MaximumBatteryDischargeCurrent') {
      cloudKey = 'MaximumBatteryDischargeCurrent';
      cloudValue = String(value);
    } else if (key === 'discharge_in_grid_current' || key === 'BatteryDischargeCurrentInGrid') {
      cloudKey = 'BatteryDischargeCurrentInGrid';
      cloudValue = String(value);
    } else if (key === 'cutoff_soc' || key === 'StopDischargeSOC') {
      cloudKey = 'StopDischargeSOC';
      cloudValue = String(value);
    }

    return { cloudKey, cloudValue, extraWrites };
  }

  // ===================== DANH SÁCH CÀI ĐẶT THẬT CỦA INVERTER =====================
  // Giống app Sun Wise: đọc danh sách cài đặt (khóa + giá trị + lựa chọn) của CHÍNH máy này,
  // thay vì đoán từ dữ liệu viễn trắc. Bộ nhớ đệm 20 giây/thiết bị.
  async fetchConfigCache(headers, deviceId, { force = false } = {}) {
    if (!this._configListCache) this._configListCache = new Map();
    const id = String(deviceId);
    const hit = this._configListCache.get(id);
    if (!force && hit && hit.expiresAt > Date.now()) return hit.data;

    const url = `${this.baseUrl}/remote/device/configs/cache/get?deviceId=${encodeURIComponent(id)}`;
    let res = await this._safeApiCall(axios.post(url, {}, { headers, timeout: 8000 }));
    if (!res || res?.data?.code !== 0) {
      const alt = await this._safeApiCall(axios.get(url, { headers, timeout: 8000 }));
      if (alt?.data?.code === 0) res = alt;
    }
    const ok = res?.data?.code === 0;
    const map = ok ? configMap.normalizeConfigList(res.data.data) : {};
    const data = {
      ok,
      code: res?.data?.code ?? null,
      message: res?.data?.message || (res ? null : 'Không kết nối được Cloud'),
      map,
      count: Object.keys(map).length
    };
    this._configListCache.set(id, { data, expiresAt: Date.now() + 20000 });
    return data;
  }

  // Gửi 1 lệnh ghi thanh ghi lên Cloud. Thành công CHỈ khi Cloud trả code === 0.
  async _writeOneKey(headers, deviceId, key, value, timeout = 10000) {
    try {
      const res = await axios.post(
        `${this.baseUrl}/remote/device/config/write?deviceId=${encodeURIComponent(deviceId)}`,
        { deviceId: String(deviceId), key, value: String(value) },
        { headers, timeout }
      );
      const code = res?.data?.code;
      let message = res?.data?.localMessage || res?.data?.message || (code === 0 ? 'OK' : 'Cloud từ chối lệnh');
      if (String(code) === '70134') message = `Inverter này không có thông số "${key}" (Cloud: Config attribute not exists)`;
      return { key, value: String(value), success: code === 0, code, message };
    } catch (err) {
      const code = err.response?.data?.code;
      const msg = (err.response?.data?.message || '').toLowerCase();
      if (err.response?.status === 401 || [8, 9, 10, 100009].includes(code) || msg.includes('token') || msg.includes('expire')) {
        throw err; // để callWithAutoRetry làm mới token và thử lại
      }
      return { key, value: String(value), success: false, code: code ?? -1, message: err.response?.data?.message || err.message };
    }
  }

  // Chuẩn bị danh sách lệnh ghi: đổi sang đúng tên khóa của máy, chặn khóa máy không có,
  // chặn giá trị ngoài danh sách lựa chọn / ngoài min-max, bỏ qua giá trị đã đúng sẵn.
  async _prepareWrites(headers, deviceId, entries, { force = false } = {}) {
    const cfg = await this.fetchConfigCache(headers, deviceId, { force: true });
    const known = cfg.count > 0;
    const toSend = [];
    const rejected = [];
    const seen = new Set();
    for (const [key, value] of entries) {
      const resolved = known ? configMap.resolveConfigKey(cfg.map, key) : key;
      if (!resolved) {
        if (key === 'timeSetting') {
          rejected.push({ key, value: String(value), success: true, skipped: true, code: 'UNSUPPORTED', message: 'Máy không hỗ trợ đồng bộ giờ từ xa — bỏ qua' });
        } else {
          rejected.push({ key, value: String(value), success: false, code: 'UNSUPPORTED', message: `Inverter này không có thông số "${key}" — đã bỏ qua, không gửi` });
        }
        continue;
      }
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      const entry = known ? cfg.map[resolved] : null;
      const err = configMap.validateConfigValue(entry, value);
      if (err) {
        rejected.push({ key: resolved, value: String(value), success: false, code: 'INVALID', message: `Không gửi ${resolved}: ${err}` });
        continue;
      }
      // force: bộ nhớ đệm Cloud có thể cũ (khác màn hình máy) => vẫn gửi dù trùng giá trị đệm
      if (!force && entry && entry.value !== null && String(entry.value) === String(value) && resolved !== 'timeSetting') {
        rejected.push({ key: resolved, value: String(value), success: true, skipped: true, code: 0, message: 'Máy đang ở đúng giá trị này — không cần ghi' });
        continue;
      }
      toSend.push([resolved, String(value)]);
    }
    return { toSend, rejected, configListAvailable: known };
  }

  // 4. Ghi cấu hình điều khiển từ xa (1 thông số)
  async writeDeviceConfig(userToken, deviceId, key, value) {
    if (!deviceId) throw new Error('Thiếu deviceId khi ghi cấu hình'); // KHÔNG dùng deviceId mặc định
    return this.writeBatchDeviceConfig(userToken, deviceId, { [key]: value });
  }

  // Ghi nhớ giá trị đã GỬI THÀNH CÔNG (chỉ dùng để hiển thị khi Cloud chưa trả giá trị đọc lại)
  _rememberWrites(deviceId, results) {
    if (!this.deviceConfigCache[deviceId]) this.deviceConfigCache[deviceId] = {};
    let changed = false;
    for (const r of results) {
      if (r.success && !r.skipped) {
        this.deviceConfigCache[deviceId][r.key] = { value: r.value, writtenAt: Date.now() };
        changed = true;
      }
    }
    if (changed) this.saveDeviceConfigs();
  }

  // Chọn đúng Cloud token cho các thao tác đọc/ghi cấu hình & fast-report theo vai trò:
  // - Master (userType 1): tự động dùng token Sun Wise của đại lý sở hữu trạm để không bị lỗi 20210 "no rights".
  // - Đại lý (userType 2): mặc định dùng chính token Sun Wise của đại lý (đảm bảo cách ly quyền giữa các đại lý),
  //   chỉ mượn token chủ trạm gốc khi Master đã gán/chia sẻ tường minh thiết bị đó cho đại lý trong deviceOwnership.
  // - Người dùng cuối (userType 3): dùng token đại lý cấp trên do callWithAutoRetry giải quyết (sau khi route đã kiểm quyền).
  async _resolveDeviceCloudAuth(userToken, fallbackToken, deviceId, stationId = null) {
    const callerAcc = String(this.getAccountFromToken(userToken) || '').toLowerCase().trim();
    const role = callerAcc ? deviceOwnership.getUserRole(callerAcc) : { userType: 1, isEndUser: false };

    if (!userToken || role.userType === 1) {
      let ownerAcc = this.getStationOwnerAccount(stationId, deviceId);
      if (!ownerAcc && deviceId) {
        await this.getAllManagedDealerStations().catch(() => []);
        ownerAcc = this.getStationOwnerAccount(stationId, deviceId);
      }
      if (ownerAcc) {
        const projTok = await this.getValidUserToken(ownerAcc, false);
        if (projTok) {
          return { token: projTok, headers: this.getHeaders(projTok), account: ownerAcc };
        }
      }
      return { token: fallbackToken, headers: this.getHeaders(fallbackToken), account: callerAcc || 'sungo.vn' };
    }

    if (role.isEndUser) {
      return { token: fallbackToken, headers: this.getHeaders(fallbackToken), account: String(role.dealerAccount || callerAcc).toLowerCase() };
    }

    if (deviceId) {
      const idStr = String(deviceId);
      const dObj = Object.values(deviceOwnership.data?.devices || {}).find(
        d => String(d.deviceId) === idStr || d.serialNumber === idStr || d.dtuCode === idStr
      );
      const shares = Array.isArray(deviceOwnership.data?.shares) ? deviceOwnership.data.shares : [];
      const stId = stationId || dObj?.stationId;
      const explicitlyAssigned = (dObj && String(dObj.installer || '').toLowerCase().trim() === callerAcc)
        || (stId && shares.some(s => String(s.stationId) === String(stId) && String(s.sharedWith || '').toLowerCase().trim() === callerAcc));
      if (explicitlyAssigned) {
        const ownerAcc = this.getStationOwnerAccount(stId, idStr);
        if (ownerAcc && ownerAcc !== callerAcc) {
          const projTok = await this.getValidUserToken(ownerAcc, false);
          if (projTok) {
            return { token: projTok, headers: this.getHeaders(projTok), account: ownerAcc };
          }
        }
      }
    }

    return { token: fallbackToken, headers: this.getHeaders(fallbackToken), account: callerAcc };
  }

  // Khởi động chế độ truyền dữ liệu nhanh 1s chuẩn giao thức Sun Wise (report/fast/supported + report/fast/start)
  async startFastReport(userToken, deviceId, stationId = null) {
    if (!deviceId) return { code: 400, success: false, message: 'Thiếu deviceId' };
    return this.callWithAutoRetry(async (token) => {
      const devKey = String(deviceId);
      const auth = await this._resolveDeviceCloudAuth(userToken, token, devKey, stationId);
      const headers = auth.headers;

      const cachedSup = this._fastSupportCache.get(devKey);
      let supported = (cachedSup && cachedSup.expiresAt > Date.now()) ? cachedSup.supported : null;
      if (supported === null) {
        const supRes = await this._safeApiCall(axios.get(
          `${this.baseUrl}/remote/device/state/report/fast/supported?deviceId=${encodeURIComponent(devKey)}`,
          { headers, timeout: 6000 }
        ));
        if (supRes?.data?.code === 0) {
          supported = Boolean(supRes.data.data);
          this._fastSupportCache.set(devKey, { supported, expiresAt: Date.now() + 10 * 60 * 1000 });
        }
      }

      if (supported === false) {
        return {
          code: 0,
          success: true,
          supported: false,
          mode: 'STANDARD_POLL',
          intervalMs: 5000,
          message: 'Thiết bị sử dụng chế độ đồng bộ chuẩn 5s.'
        };
      }

      const accKey = String(auth.account || '').toLowerCase().trim();
      const rand6 = () => Math.random().toString(36).replace(/[^a-z0-9]/gi, '').padEnd(6, '0').slice(0, 6);
      let uid = (accKey === 'sungo.vn' && this.masterCloudUserId)
        ? this.masterCloudUserId
        : (accKey ? this.userCloudUserIds[accKey] : null);
      let clientID = `user_${uid || '0'}_${rand6()}`;

      let startRes = await this._safeApiCall(axios.post(
        `${this.baseUrl}/remote/device/state/report/fast/start?deviceId=${encodeURIComponent(devKey)}`,
        { clientID, scene: 1 },
        { headers, timeout: 8000 }
      ));

      if (startRes?.data?.code === 20101) {
        const msg = String(startRes.data.message || '');
        const m = msg.match(/\^user_(\d+)_/);
        if (m && m[1]) {
          uid = String(m[1]);
          if (accKey === 'sungo.vn') this.masterCloudUserId = uid;
          if (accKey) this.userCloudUserIds[accKey] = uid;
          this.saveSessions();
          clientID = `user_${uid}_${rand6()}`;
          startRes = await this._safeApiCall(axios.post(
            `${this.baseUrl}/remote/device/state/report/fast/start?deviceId=${encodeURIComponent(devKey)}`,
            { clientID, scene: 1 },
            { headers, timeout: 8000 }
          ));
        }
      }

      const code = startRes?.data?.code;
      if (code === 20105) {
        this._fastSupportCache.set(devKey, { supported: false, expiresAt: Date.now() + 10 * 60 * 1000 });
        return {
          code: 0,
          success: true,
          supported: false,
          mode: 'STANDARD_POLL',
          intervalMs: 5000,
          message: 'Thiết bị sử dụng chế độ đồng bộ chuẩn 5s.'
        };
      }

      if (code === 0) {
        this._fastSupportCache.set(devKey, { supported: true, expiresAt: Date.now() + 10 * 60 * 1000 });
        return {
          code: 0,
          success: true,
          supported: true,
          mode: 'FAST_1S',
          intervalMs: 1000,
          clientID,
          data: startRes.data?.data || { clientID, scene: 1 }
        };
      }

      return {
        code: code ?? -1,
        success: false,
        supported: supported ?? null,
        mode: 'STANDARD_POLL',
        intervalMs: 5000,
        message: startRes?.data?.message || 'Không khởi động được chế độ fast-report.'
      };
    }, userToken);
  }

  // 5. Ghi cấu hình hàng loạt — báo cáo ĐÚNG từng thanh ghi thành công / thất bại / bị chặn
  async writeBatchDeviceConfig(userToken, deviceId, configs, { force = false } = {}) {
    if (!deviceId) throw new Error('Thiếu deviceId khi ghi cấu hình');
    return this.callWithAutoRetry(async (token) => {
      const { headers } = await this._resolveDeviceCloudAuth(userToken, token, deviceId);

      const uniqueMap = new Map();
      for (const [k, v] of Object.entries(configs || {})) {
        if (v === undefined || v === null || v === '') continue;
        const { cloudKey, cloudValue, extraWrites } = this.normalizeConfig(k, v);
        uniqueMap.set(cloudKey, cloudValue);
        for (const ew of (extraWrites || [])) if (!uniqueMap.has(ew.key)) uniqueMap.set(ew.key, ew.value);
      }
      if (uniqueMap.size === 0) {
        return { code: 0, success: true, message: 'Không có thông số nào thay đổi cần gửi xuống Inverter!', total: 0, syncedCount: 0, failedCount: 0, results: [] };
      }

      const { toSend, rejected, configListAvailable } = await this._prepareWrites(headers, deviceId, Array.from(uniqueMap.entries()), { force });
      console.log(`[LiveCloud Write] ${deviceId}: gửi ${toSend.length}, bỏ qua/chặn ${rejected.length} (danh sách cài đặt của máy: ${configListAvailable ? 'có' : 'KHÔNG đọc được'})`);

      // Ghi tuần tự: DTU xử lý lệnh nối tiếp qua RS485, gửi song song dễ rớt lệnh
      const sent = [];
      for (const [key, value] of toSend) {
        sent.push(await this._writeOneKey(headers, deviceId, key, value, 15000));
        await new Promise(r => setTimeout(r, 150));
      }
      this._rememberWrites(deviceId, sent);
      if (this._configListCache) this._configListCache.delete(String(deviceId));

      const results = [...sent, ...rejected];
      const ok = results.filter(r => r.success && !r.skipped);
      const skipped = results.filter(r => r.skipped);
      const failed = results.filter(r => !r.success);
      const total = results.length;
      return {
        code: failed.length === 0 ? 0 : (ok.length > 0 ? 1 : -1),
        success: failed.length === 0,
        partial: failed.length > 0 && ok.length > 0,
        configListAvailable,
        message: failed.length === 0
          ? `Cloud đã nhận ${ok.length} lệnh${skipped.length ? `, ${skipped.length} thông số đã đúng sẵn` : ''}. Inverter áp dụng khi DTU trực tuyến.`
          : `Thành công ${ok.length}/${total}. Lỗi: ${failed.map(f => `${f.key} (${f.message})`).join('; ')}`,
        total,
        syncedCount: ok.length,
        skippedCount: skipped.length,
        failedCount: failed.length,
        results
      };
    }, userToken);
  }

  // 5.0 Kiểm tra inverter đã thực sự nhận giá trị chưa (so với danh sách cài đặt máy báo về)
  async verifyDeviceConfig(userToken, deviceId, expected = {}) {
    if (!deviceId) throw new Error('Thiếu deviceId');
    return this.callWithAutoRetry(async (token) => {
      const { headers } = await this._resolveDeviceCloudAuth(userToken, token, deviceId);
      const cfg = await this.fetchConfigCache(headers, deviceId, { force: true });
      const items = Object.entries(expected || {}).map(([key, value]) => {
        const k = configMap.resolveConfigKey(cfg.map, key) || key;
        const cur = cfg.map[k]?.value ?? null;
        const status = cur === null ? 'UNKNOWN' : (String(cur) === String(value) ? 'CONFIRMED' : 'PENDING');
        return { key: k, expected: String(value), current: cur, currentDisplay: cfg.map[k]?.valueDisplay ?? null, status };
      });
      return {
        code: 0,
        success: true,
        configListAvailable: cfg.count > 0,
        confirmed: items.filter(i => i.status === 'CONFIRMED').length,
        total: items.length,
        items
      };
    }, userToken);
  }

  // 5.1 Đọc 1 thông số: ưu tiên danh sách cài đặt của máy, sau đó viễn trắc đọc lại
  async readDeviceConfig(userToken, deviceId, key) {
    if (!deviceId) throw new Error('Thiếu deviceId');
    return this.callWithAutoRetry(async (token) => {
      const { headers } = await this._resolveDeviceCloudAuth(userToken, token, deviceId);
      const cfg = await this.fetchConfigCache(headers, deviceId);
      const k = configMap.resolveConfigKey(cfg.map, key);
      if (k && cfg.map[k] && cfg.map[k].value !== null) {
        const e = cfg.map[k];
        return { code: 0, success: true, data: { key: k, value: e.value, valueDisplay: e.valueDisplay, unit: e.unit || '', source: 'DEVICE_CONFIG', time: e.time } };
      }
      const res = await axios.get(
        `${this.baseUrl}/remote/device/state/latest?deviceId=${deviceId}&dataSource=1&_t=${Date.now()}`,
        { headers, timeout: 8000 }
      );
      const fields = res?.data?.data?.fields || {};
      const rk = configMap.readbackKeys(key).find(x => fields[x] && fields[x].value !== undefined && fields[x].value !== null && fields[x].value !== '');
      if (!rk) return { code: 404, success: false, message: `Inverter không trả về thông số ${key}`, data: { key, value: null } };
      return { code: 0, success: true, data: { key: rk, value: fields[rk].value, unit: fields[rk].unit || '', source: 'DEVICE_STATE', time: res.data.data.time || null } };
    }, userToken);
  }

  // 6. Lấy cấu hình hiện tại THẬT của Inverter
  async getCurrentDeviceConfig(userToken, deviceId) {
    return this.callWithAutoRetry(async (token) => {
      const targetDeviceId = deviceId;
      if (!targetDeviceId) throw new Error('Không tìm thấy thiết bị Inverter của tài khoản');

      const { headers } = await this._resolveDeviceCloudAuth(userToken, token, targetDeviceId);
      const [cfg, stateRes] = await Promise.all([
        this.fetchConfigCache(headers, targetDeviceId, { force: true }),
        this._safeApiCall(axios.get(`${this.baseUrl}/remote/device/state/latest?deviceId=${targetDeviceId}&dataSource=1&_t=${Date.now()}`, { headers, timeout: 8000 }))
      ]);
      const fields = stateRes?.data?.data?.fields || {};
      const cached = this.deviceConfigCache[targetDeviceId] || {};
      const listKnown = cfg.count > 0;

      // Thứ tự ưu tiên giá trị:
      //  (1) DEVICE       — danh sách cài đặt của chính máy (như app Sun Wise)
      //  (2) DEVICE_STATE — viễn trắc đọc lại (khóa ...r)
      //  (3) LAST_WRITE   — giá trị vừa ghi thành công nhưng máy chưa báo lại
      //  (4) DEFAULT      — mặc định của Zeno, KHÔNG phải giá trị trên máy
      const sources = {};
      const meta = {};
      const usedConfigKeys = new Set();
      const val = (name, defaultVal) => {
        const resolved = configMap.resolveConfigKey(cfg.map, name);
        const entry = listKnown && resolved ? cfg.map[resolved] : null;
        if (resolved) usedConfigKeys.add(resolved);
        meta[name] = {
          supported: listKnown ? Boolean(resolved) : null, // null = không rõ (chưa đọc được danh sách)
          writeKey: resolved || name,
          label: entry?.name || null,
          valueDisplay: entry?.valueDisplay ?? null,
          unit: entry?.unit || null,
          options: entry?.options || [],
          min: entry?.min ?? null,
          max: entry?.max ?? null
        };
        if (entry && entry.value !== null) { sources[name] = 'DEVICE'; return String(entry.value); }
        const rk = configMap.readbackKeys(name).find(k => fields[k] && fields[k].value !== undefined && fields[k].value !== null && fields[k].value !== '');
        if (rk) { sources[name] = 'DEVICE_STATE'; return String(fields[rk].value); }
        const c = cached[resolved || name] ?? cached[name];
        const cv = c && typeof c === 'object' ? c.value : c;
        if (cv !== undefined && cv !== null) { sources[name] = 'LAST_WRITE'; return String(cv); }
        sources[name] = 'DEFAULT';
        return defaultVal;
      };

      const currentAdv = {
        outputSourcePrioritySetting: val('outputSourcePrioritySetting', '4'),
        chargerSourcePrioritySetting: val('chargerSourcePrioritySetting', '2'),
        gridTieOperationSetting: val('gridTieOperationSetting', '0'),
        OnlyPVSell: val('OnlyPVSell', '0'),
        machineNotAllowOutput: val('machineNotAllowOutput', '0'),
        CT_MeterSetting: val('CT_MeterSetting', '1'),
        CTRatio: val('CTRatio', '2500'),
        ZeroToGrid: val('ZeroToGrid', '0'),
        FeedPower: val('FeedPower', '0'),
        batteryTypeSettings: val('batteryTypeSettings', '3'),
        LiActive: val('LiActive', '1'),
        LiProtocol: val('LiProtocol', '1'),
        BMSAddress: val('BMSAddress', '0'),
        BMSError: val('BMSError', '0'),
        TOUEnable: val('TOUEnable', '0'),
        maxTotalChargeCurrentSetting: val('maxTotalChargeCurrentSetting', '60'),
        maxUtilityChargeCurrentSetting: val('maxUtilityChargeCurrentSetting', '60'),
        MaximumBatteryDischargeCurrent: val('MaximumBatteryDischargeCurrent', '100'),
        BatteryDischargeCurrentInGrid: val('BatteryDischargeCurrentInGrid', '80'),
        StopDischargeSOC: val('StopDischargeSOC', '20'),
        UnderSOC: val('UnderSOC', '10'),
        RedischargeSOC: val('RedischargeSOC', '20'),
        MaxChargeSOC: val('MaxChargeSOC', '100'),
        EPSOffSOC: val('EPSOffSOC', '15'),
        bulkChargingVoltageSetting: val('bulkChargingVoltageSetting', '55.8'),
        flotingChargingVoltageSetting: val('flotingChargingVoltageSetting', '54.0'),
        LowBatteryCutOffVoltageSetting: val('LowBatteryCutOffVoltageSetting', '48'),
        comebackBatteryModeVolSBUPriority: val('comebackBatteryModeVolSBUPriority', '52.0'),
        comebackUtilityModeVolSBUPriority: val('comebackUtilityModeVolSBUPriority', '46.0'),
        batteryEqualizationVoltageSetting: val('batteryEqualizationVoltageSetting', '56.4'),
        batteryEqualizationIntervalSetting: val('batteryEqualizationIntervalSetting', '30'),
        batteryEqualizationTimeoutSetting: val('batteryEqualizationTimeoutSetting', '120'),
        acInputRangeSetting: val('acInputRangeSetting', '1'),
        outputVoltageSettings: val('outputVoltageSettings', '230'),
        outputFrequencySetting: val('outputFrequencySetting', '0'),
        GridCode: val('GridCode', '0'),
        GFCICheck: val('GFCICheck', '1'),
        ParallelModel: val('ParallelModel', '0'),
        DualOutputSwitch: val('DualOutputSwitch', '0'),
        EnterDualOutputFunctionalVoltage: val('EnterDualOutputFunctionalVoltage', '48.0'),
        epsOnSOC: val('epsOnSOC', '25'),
        epsOnVoltage: val('epsOnVoltage', '48.0'),
        epsPower: val('epsPower', '100'),
        overloadAutoRestartStatusSetting: val('overloadAutoRestartStatusSetting', '1'),
        overTemperatureAutoRestartStatusSetting: val('overTemperatureAutoRestartStatusSetting', '1'),
        transferToBypassOverloadStatusSetting: val('transferToBypassOverloadStatusSetting', '1'),
        ledPatternLightSetting: val('ledPatternLightSetting', '1')
      };

      let quickBatteryType = 'lithium';
      if (currentAdv.batteryTypeSettings === '2') quickBatteryType = 'use';
      else if (currentAdv.batteryTypeSettings === '0') quickBatteryType = 'agm';
      else if (currentAdv.batteryTypeSettings === '1') quickBatteryType = 'fld';

      // Bảng mã chế độ KHÁC NHAU theo dòng máy. Nếu máy tự công bố danh sách lựa chọn thì dùng đúng
      // danh sách đó ("RAW:<mã>"); chỉ khi máy không công bố mới dùng bảng mã Zeno cũ (4=Self, 1, 2, 3).
      const wm = currentAdv.outputSourcePrioritySetting;
      const cm = currentAdv.chargerSourcePrioritySetting;
      const wmOptions = meta.outputSourcePrioritySetting?.options || [];
      const cmOptions = meta.chargerSourcePrioritySetting?.options || [];
      const quick = {
        workMode: wmOptions.length ? `RAW:${wm}`
          : (wm === '4' ? 'SELF_CONSUMPTION' : (wm === '1' ? 'BATTERY_FIRST' : (wm === '2' ? 'BACKUP_UPS' : (wm === '3' ? 'FEED_IN_GRID' : `RAW:${wm}`)))),
        workModeRaw: wm,
        workModeOptions: wmOptions,
        pvEnergyModel: cmOptions.length ? `RAW:${cm}`
          : (cm === '2' ? 'LOAD_FIRST' : (cm === '1' ? 'BATTERY_FIRST' : (cm === '3' ? 'GRID_FIRST' : `RAW:${cm}`))),
        pvEnergyModelOptions: cmOptions,
        ctMeterType: currentAdv.CT_MeterSetting === '1' ? 'CT' : 'METER',
        ctRatio: currentAdv.CTRatio,
        syncVnTime: true,
        batteryType: quickBatteryType,
        liProtocol: currentAdv.LiProtocol || '1',
        chargeCurrent: parseInt(currentAdv.maxTotalChargeCurrentSetting, 10) || 60,
        dischargeCurrent: parseInt(currentAdv.MaximumBatteryDischargeCurrent, 10) || 100,
        dischargeInGridCurrent: parseInt(currentAdv.BatteryDischargeCurrentInGrid, 10) || 80,
        cutoffSoc: parseInt(currentAdv.StopDischargeSOC, 10) || 20
      };

      // Các cài đặt máy CÓ nhưng Zeno chưa có ô nhập riêng — trả về để hiển thị chỉ-đọc
      const otherDeviceConfigs = Object.values(cfg.map).filter(e => !usedConfigKeys.has(e.key));

      const reported = Object.values(sources).filter(v => v === 'DEVICE' || v === 'DEVICE_STATE').length;
      return {
        code: 0,
        message: listKnown
          ? `Đã đọc ${cfg.count} cài đặt từ danh sách cấu hình của Inverter.`
          : 'Không đọc được danh sách cài đặt của Inverter — chỉ có viễn trắc đọc lại.',
        data: {
          deviceId: targetDeviceId,
          quick,
          advanced: currentAdv,
          sources,
          meta,
          configListAvailable: listKnown,
          configListCount: cfg.count,
          configListError: listKnown ? null : (cfg.message || (cfg.code !== null ? `Cloud code ${cfg.code}` : null)),
          otherDeviceConfigs,
          // Toàn bộ khóa viễn trắc (tên tiếng Việt do Cloud cấp) — để tab Nâng Cao hiển thị đầy đủ như app Sun Wise
          liveFields: Object.entries(fields).map(([key, f]) => ({
            key,
            name: f && typeof f === 'object' ? (f.name || f.keyName || null) : null,
            value: f && typeof f === 'object' ? (f.valueDisplay ?? f.value ?? null) : f,
            unit: f && typeof f === 'object' ? (f.unit || '') : ''
          })).sort((a, b) => String(a.name || a.key).localeCompare(String(b.name || b.key), 'vi')),
          deviceReportedCount: reported,
          lastReportTime: stateRes?.data?.data?.time || null,
          rawFieldsCount: Object.keys(fields).length
        }
      };
    }, userToken);
  }

  // 7. CHẨN ĐOÁN: dữ liệu thô từ mọi nguồn + cách Zeno đang hiểu, để đối chiếu với app Sun Wise
  async getDeviceDiagnostics(userToken, deviceId) {
    if (!deviceId) throw new Error('Thiếu deviceId');
    return this.callWithAutoRetry(async (token) => {
      const { headers } = await this._resolveDeviceCloudAuth(userToken, token, deviceId);
      const t0 = Date.now();
      const [stateRes, flowRes, cfg] = await Promise.all([
        this._safeApiCall(axios.get(`${this.baseUrl}/remote/device/state/latest?deviceId=${deviceId}&dataSource=1&_t=${t0}`, { headers, timeout: 8000 })),
        this._safeApiCall(axios.get(`${this.baseUrl}/deviceState/simple/energy/flow/v1?deviceId=${deviceId}&dataSource=1`, { headers, timeout: 8000 })),
        this.fetchConfigCache(headers, deviceId, { force: true })
      ]);
      const state = stateRes?.data?.data || null;
      const flow = flowRes?.data?.data || null;
      const stateFields = state?.fields || {};
      const flowFields = flow?.deviceAttributeState?.fields || flow?.fields || {};
      const merged = fieldMap.mergeFields(stateFields, flowFields);
      const readings = fieldMap.computeReadings(merged);
      const listFields = (f) => Object.entries(f).map(([key, v]) => ({
        key,
        name: v && typeof v === 'object' ? (v.name || v.keyName || null) : null,
        value: v && typeof v === 'object' ? (v.value ?? null) : v,
        unit: v && typeof v === 'object' ? (v.unit || '') : ''
      }));
      return {
        code: 0,
        success: true,
        generatedAt: new Date().toISOString(),
        endpoint: this.baseUrl,
        deviceId: String(deviceId),
        responses: {
          stateLatest: { code: stateRes?.data?.code ?? null, message: stateRes?.data?.message ?? null, time: state?.time || null, fieldCount: Object.keys(stateFields).length },
          energyFlow: { code: flowRes?.data?.code ?? null, message: flowRes?.data?.message ?? null, nodes: flow ? Object.keys(flow) : [], fieldCount: Object.keys(flowFields).length },
          configList: { ok: cfg.ok, code: cfg.code, message: cfg.message, count: cfg.count }
        },
        interpreted: {
          pvW: readings.pvTotal, pv1W: readings.pv1, pv2W: readings.pv2,
          batteryW: readings.battery, batteryV: readings.batteryVoltage, batteryA: readings.batteryCurrent, socPercent: readings.soc,
          gridW: readings.grid, ctW: readings.ct, backupW: readings.backup, loadW: readings.load, totalLoadW: readings.totalLoad,
          gridV: readings.gridVoltage, gridHz: readings.gridFreq, tempC: readings.temp,
          conventions: 'pin: + xả / - sạc; lưới: + mua / - bán (đơn vị W)',
          keysUsed: readings.used,
          energyBalance: fieldMap.energyBalanceCheck(readings)
        },
        stateFields: listFields(stateFields),
        energyFlowFields: listFields(flowFields),
        energyFlowNodes: flow ? Object.fromEntries(Object.entries(flow).filter(([k]) => /Flow$/.test(k))) : {},
        configList: Object.values(cfg.map)
      };
    }, userToken);
  }
  // ===================== BỘ CÀI ĐẶT (giống app Sun Wise) =====================
  // Định nghĩa các mục cài đặt của CHÍNH máy: tên, đơn vị, kiểu, khoảng giá trị ("hint" vd "10~260"),
  // danh sách lựa chọn (enumValueDisplays). App Sun Wise: GET /device/query/attribute/group?deviceId=&category=3
  async getDeviceSettingsSchema(userToken, deviceId) {
    if (!deviceId) throw new Error('Thiếu deviceId');
    return this.callWithAutoRetry(async (token) => {
      const { headers } = await this._resolveDeviceCloudAuth(userToken, token, deviceId);
      const res = await this._safeApiCall(axios.get(
        `${this.baseUrl}/device/query/attribute/group?deviceId=${encodeURIComponent(deviceId)}&category=3`, { headers, timeout: 10000 }));
      const code = res?.data?.code ?? null;
      const data = res?.data?.data;
      const groupsRaw = Array.isArray(data) ? data : (data?.attributesGroups || data?.groups || data?.list || []);
      const attributes = {};
      const groups = [];
      const parseHint = (h) => {
        const str = String(h || '');
        // Inverter Hybrid luôn dùng hệ 48V (hoặc cao áp).
        // Nếu chuỗi gợi ý có nhiều cấp điện áp (12V:... 24V:... 48V:...) -> Ưu tiên dải 48V
        const m48 = str.match(/48V\s*[:：]\s*(-?\d+(?:\.\d+)?)\s*[~\-]\s*(-?\d+(?:\.\d+)?)/i);
        if (m48) return { min: Number(m48[1]), max: Number(m48[2]) };
        const m24 = str.match(/24V\s*[:：]\s*(-?\d+(?:\.\d+)?)\s*[~\-]\s*(-?\d+(?:\.\d+)?)/i);
        if (m24 && !str.includes('12V')) return { min: Number(m24[1]), max: Number(m24[2]) };
        const m = str.match(/(-?\d+(?:\.\d+)?)\s*[~\-]\s*(-?\d+(?:\.\d+)?)/);
        return m ? { min: Number(m[1]), max: Number(m[2]) } : {};
      };
      for (const g of (Array.isArray(groupsRaw) ? groupsRaw : [])) {
        const attrs = Array.isArray(g?.attributes) ? g.attributes : [];
        const keys = [];
        for (const a of attrs) {
          if (!a?.key) continue;
          // Tên lựa chọn: Cloud có thể để ở nhiều trường khác nhau; KHÔNG lấy mã làm tên (để client dùng tên theo màn hình máy)
          const LABEL_FIELDS = ['valueDisplay', 'display', 'displayValue', 'valueName', 'label', 'text', 'name', 'desc', 'description', 'title', 'showValue', 'enumDisplay'];
          const enumRaw = Array.isArray(a.enumValueDisplays) ? a.enumValueDisplays
            : (Array.isArray(a.enumValues) ? a.enumValues : (Array.isArray(a.options) ? a.options : []));
          const opts = enumRaw.map(o => {
            if (o === null || typeof o !== 'object') return { value: String(o ?? ''), label: '' };
            const value = String(o.value ?? o.code ?? o.key ?? '');
            let label = '';
            for (const f of LABEL_FIELDS) {
              const t = o[f];
              if (t !== undefined && t !== null && String(t).trim() !== '' && String(t).trim() !== value) { label = String(t).trim(); break; }
            }
            if (!label && o.key !== undefined && String(o.key) !== value && !/^-?\d+$/.test(String(o.key))) label = String(o.key);
            return { value, label };
          }).filter(o => o.value !== '');
          if (enumRaw.length && !opts.some(o => o.label) && !this._enumSampleLogged) {
            this._enumSampleLogged = true;
            console.warn('[SettingsSchema] Cloud không gửi tên lựa chọn, mẫu:', JSON.stringify(enumRaw.slice(0, 2)).slice(0, 300));
          }
          attributes[a.key] = {
            key: a.key, name: a.name || null, unit: a.unit || null, valueType: a.valueType ?? null,
            hint: a.hint || null, ...parseHint(a.hint), formatter: a.formatter || null,
            options: opts, optionsSample: enumRaw.slice(0, 2), isHidden: !!a.isHidden, isWarningBeforeSetting: !!a.isWarningBeforeSetting,
            value: a.value ?? null, valueDisplay: a.valueDisplay ?? null
          };
          keys.push(a.key);
        }
        groups.push({ name: g?.name || g?.text || '', keys });
      }
      return { code: code === 0 ? 0 : (code ?? -1), success: code === 0, message: res?.data?.message || (res ? null : 'Không kết nối được Cloud'), count: Object.keys(attributes).length, groups, attributes };
    }, userToken);
  }

  // Đọc MỚI toàn bộ cài đặt từ máy (không dùng bộ nhớ đệm Cloud) — giống nút "Batch Read" của Sun Wise:
  //   POST /remote/device/configs/read?deviceId=  -> { id }
  //   GET  /remote/device/configs/read/details?batchReadId=id  (lặp tới khi isFinished) -> configAttributeStates
  async refreshDeviceConfigs(userToken, deviceId, { timeoutMs = 30000 } = {}) {
    if (!deviceId) throw new Error('Thiếu deviceId');
    return this.callWithAutoRetry(async (token) => {
      const { headers } = await this._resolveDeviceCloudAuth(userToken, token, deviceId);
      const start = await this._safeApiCall(axios.post(
        `${this.baseUrl}/remote/device/configs/read?deviceId=${encodeURIComponent(deviceId)}`, {}, { headers, timeout: 10000 }));
      const sd = start?.data;
      const batchId = sd?.data?.id ?? sd?.data?.batchReadId ?? (typeof sd?.data === 'string' || typeof sd?.data === 'number' ? sd.data : null);
      if (sd?.code !== 0 || batchId === null || batchId === undefined) {
        return { code: sd?.code ?? -1, success: false, message: sd?.message || 'Cloud không nhận lệnh đọc mới cấu hình', finished: false, map: {}, count: 0 };
      }
      const t0 = Date.now();
      let last = null;
      while (Date.now() - t0 < timeoutMs) {
        await new Promise(r => setTimeout(r, 2500));
        const det = await this._safeApiCall(axios.get(
          `${this.baseUrl}/remote/device/configs/read/details?batchReadId=${encodeURIComponent(batchId)}`, { headers, timeout: 10000 }));
        const d = det?.data?.data;
        if (det?.data?.code !== 0 || !d) continue;
        last = d;
        if (d.isFinished) break;
      }
      const states = last?.configAttributeStates || last?.states || last?.list || {};
      const map = configMap.normalizeConfigList(states);
      if (this._configListCache) this._configListCache.delete(String(deviceId));
      return {
        code: 0, success: Object.keys(map).length > 0, finished: !!last?.isFinished, batchReadId: batchId,
        message: last ? (last.isFinished ? 'Đã đọc mới từ máy' : 'Máy chưa trả hết trong thời gian chờ — đang hiện phần đã đọc được') : 'Không nhận được kết quả đọc từ máy',
        map, count: Object.keys(map).length
      };
    }, userToken);
  }
}

module.exports = new LiveCloudService();
