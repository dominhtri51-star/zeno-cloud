/**
 * Ký request đăng nhập theo chuẩn "IOT Open Platform" của Cloud Siseli (solar.siseli.com).
 *
 * Cloud hãng yêu cầu 4 header IOT-Open-AppID / Nonce / Body-Hash / Sign cho /login/*.
 * Trước đây Zeno phải đi qua proxy bên thứ ba bha-solar.pages.dev để được ký hộ — nghĩa là
 * mọi mật khẩu & token của khách đi qua máy chủ của người khác. Module này tự ký, nên khi đặt
 * SISELI_ENDPOINTS=https://solar.siseli.com/apis server có thể gọi thẳng Cloud hãng.
 *
 * Thuật toán (công khai trong portal solar.siseli.com, được tích hợp Home Assistant
 * "solar-of-things-ha" kiểm chứng với máy chủ thật):
 *   bodyHash = sha256(body)               (hex thường)
 *   qs       = "IOT-Open-AppID=..&IOT-Open-Body-Hash=..&IOT-Open-Nonce=.."  (khóa xếp A-Z)
 *   sign     = md5( HMAC_SHA256(secret, base64(qs)) )  (hex)
 *   secret   = AES-128-CBC-ZeroPadding giải mã APP_SECRET_ENC, key/iv = md5(appId) [0:16]/[16:32]
 *
 * Có thể thay AppID/secret bằng biến môi trường SISELI_APP_ID / SISELI_APP_SECRET_ENC.
 */
const crypto = require('crypto');
const axios = require('axios');

const APP_ID = process.env.SISELI_APP_ID || 'rBrTRfAPXz';
const APP_SECRET_ENC = process.env.SISELI_APP_SECRET_ENC || 'I4D0KRr2339z3pQ/at91V9BpFAOe54DaTafwSm6suIQ=';

let secretCache = null;
function appSecret() {
  if (secretCache) return secretCache;
  const h = crypto.createHash('md5').update(APP_ID).digest('hex');
  const d = crypto.createDecipheriv('aes-128-cbc', Buffer.from(h.slice(0, 16), 'ascii'), Buffer.from(h.slice(16), 'ascii'));
  d.setAutoPadding(false);
  secretCache = Buffer.concat([d.update(Buffer.from(APP_SECRET_ENC, 'base64')), d.final()]).toString('utf8').replace(/\0+$/, '');
  return secretCache;
}

function signedHeaders(bodyString) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const bodyHash = crypto.createHash('sha256').update(bodyString, 'utf8').digest('hex');
  const parts = { 'IOT-Open-AppID': APP_ID, 'IOT-Open-Body-Hash': bodyHash, 'IOT-Open-Nonce': nonce };
  const qs = Object.keys(parts).sort().map(k => `${k}=${parts[k]}`).join('&');
  const hmac = crypto.createHmac('sha256', appSecret()).update(Buffer.from(qs).toString('base64')).digest();
  const sign = crypto.createHash('md5').update(hmac).digest('hex');
  return { ...parts, 'IOT-Open-Sign': sign };
}

// Gắn chữ ký tự động cho mọi request /login/* gửi THẲNG tới solar.siseli.com (proxy cũ không bị ảnh hưởng)
function install(instance = axios) {
  if (instance.__siseliSignInstalled) return;
  instance.__siseliSignInstalled = true;
  instance.interceptors.request.use((config) => {
    const url = String(config.url || '');
    if (/^https:\/\/([a-z0-9-]+\.)*siseli\.com\//i.test(url) && /\/(login|user\/(send|register|reset))\//.test(url)) {
      const body = config.data === undefined || config.data === null ? '{}'
        : (typeof config.data === 'string' ? config.data : JSON.stringify(config.data));
      config.data = body; // gửi đúng chuỗi đã băm
      const h = signedHeaders(body);
      config.headers = config.headers || {};
      for (const [k, v] of Object.entries(h)) {
        if (typeof config.headers.set === 'function') config.headers.set(k, v); else config.headers[k] = v;
      }
      if (typeof config.headers.set === 'function') config.headers.set('Content-Type', 'application/json; charset=utf-8');
      else config.headers['Content-Type'] = 'application/json; charset=utf-8';
    }
    return config;
  });
}

install();

module.exports = { signedHeaders, install, APP_ID };
