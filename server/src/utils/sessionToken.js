/**
 * Phiên đăng nhập Zeno có CHỮ KÝ HMAC-SHA256.
 *
 * Định dạng (giữ tương thích bộ tách tài khoản cũ):
 *   zeno_token_<account>_<userType>_<issuedAtMs>.<sig>
 *   sig = base64url(HMAC_SHA256(secret, "zeno_token_<account>_<userType>_<issuedAtMs>"))  (32 ký tự đầu)
 *
 * Trước đây token chỉ là chuỗi ghép "zeno_token_<account>_<type>_<time>" — ai tự gõ chuỗi
 * "zeno_token_sungo.vn_1_1" là có quyền Master. Nay token không có chữ ký hợp lệ bị từ chối.
 *
 * Khoá ký: biến môi trường ZENO_SESSION_SECRET (BẮT BUỘC đặt trên Cloud Run / Render,
 * mọi instance phải dùng cùng một giá trị, ≥ 32 ký tự ngẫu nhiên).
 */
const crypto = require('crypto');

const MAX_AGE_MS = Number(process.env.ZENO_SESSION_MAX_AGE_DAYS || 30) * 24 * 3600 * 1000;

let SECRET = String(process.env.ZENO_SESSION_SECRET || '').trim();
if (SECRET.length < 32) {
  // Dự phòng khi CHƯA đặt biến môi trường: khóa suy ra cố định từ ENCRYPTION_KEY để mọi instance
  // Cloud Run dùng chung (không đăng xuất người dùng mỗi lần khởi động lại). Khóa này nằm trong
  // mã nguồn => ai đọc được mã nguồn vẫn giả được phiên. PHẢI đặt ZENO_SESSION_SECRET khi chạy thật.
  SECRET = crypto.createHash('sha256')
    .update('zeno-session:' + (process.env.ENCRYPTION_KEY || 'sungo_zeno_solar_secret_key_32b!'))
    .digest('base64url');
  console.warn('⚠️ [Session] Chưa đặt ZENO_SESSION_SECRET (>= 32 ký tự ngẫu nhiên). Đang dùng khóa dự phòng suy ra từ mã nguồn — hãy đặt biến môi trường này trên Cloud Run.');
}

const PREFIX = 'zeno_token_';

function sign(payload) {
  return crypto.createHmac('sha256', SECRET).update(payload, 'utf8').digest('base64url').slice(0, 32);
}

function cleanAccount(account) {
  return String(account || '').trim().toLowerCase();
}

/** Cấp token phiên mới */
function issue(account, userType = 3) {
  const acc = cleanAccount(account);
  if (!acc) throw new Error('Thiếu tài khoản khi cấp phiên');
  const type = [1, 2, 3].includes(Number(userType)) ? Number(userType) : 3;
  const payload = `${PREFIX}${acc}_${type}_${Date.now()}`;
  return `${payload}.${sign(payload)}`;
}

/** Kiểm tra token. Trả {account, userType, issuedAt} hoặc null nếu giả mạo / hết hạn */
function verify(token) {
  const t = String(token || '').trim();
  if (!t.startsWith(PREFIX)) return null;
  const dot = t.lastIndexOf('.');
  if (dot <= PREFIX.length) return null;
  const payload = t.slice(0, dot);
  const sig = t.slice(dot + 1);
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  const rest = payload.slice(PREFIX.length);
  const last = rest.lastIndexOf('_');
  const secondLast = rest.lastIndexOf('_', last - 1);
  if (last < 0 || secondLast < 0) return null;
  const account = rest.slice(0, secondLast);
  const userType = Number(rest.slice(secondLast + 1, last));
  const issuedAt = Number(rest.slice(last + 1));
  if (!account || !Number.isFinite(issuedAt)) return null;
  if (Date.now() - issuedAt > MAX_AGE_MS || issuedAt - Date.now() > 5 * 60 * 1000) return null;
  return { account, userType, issuedAt };
}

module.exports = { issue, verify, PREFIX, MAX_AGE_MS };
