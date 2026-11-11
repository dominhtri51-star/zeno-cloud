/**
 * Mã hóa lệnh DTU — sao chép đúng app Sun Wise (sise_solar/ssli/aes_helper.dart + wifi_config.dart):
 *
 *   aesKey = MD5( UTF8(DTUID + "SEC_") )            // 16 byte, WiFiConfig._setActionDtuId
 *   key = iv = aesKey                                // AesHelper.doEncrypt128CBC dùng chung 1 mảng cho Key và IV
 *   AES-128-CBC, KHÔNG padding PKCS7 (padding: null), tự đệm bằng byte 0 cho đủ bội số 16
 *     (_inputPad: luôn thêm 16 - len%16 byte 0, kể cả khi len đã chia hết cho 16 -> thêm 16 byte 0)
 *   chuỗi gửi đi = base64(ciphertext)
 *
 * Viết thuần JS (không dùng WebCrypto) để chạy đồng bộ, giống nhau trên WebView Android/iOS và Node (test).
 */

// ---------------- UTF-8 ----------------
export function utf8Encode(str) {
  return Array.from(new TextEncoder().encode(String(str)));
}
export function utf8Decode(bytes) {
  return new TextDecoder('utf-8', { fatal: false }).decode(Uint8Array.from(bytes));
}

// ---------------- Base64 ----------------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64Encode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += b === undefined ? '=' : B64[(n >> 6) & 63];
    out += c === undefined ? '=' : B64[n & 63];
  }
  return out;
}
export function base64Decode(str) {
  const s = String(str).replace(/[^A-Za-z0-9+/_-]/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const out = [];
  let buf = 0, bits = 0;
  for (const ch of s) {
    buf = (buf << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}

// ---------------- Hex ----------------
export function toHex(bytes) {
  return Array.from(bytes, b => (b & 0xff).toString(16).padStart(2, '0')).join('');
}

// ---------------- MD5 (RFC 1321) ----------------
const MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

export function md5(bytes) {
  const msg = Array.from(bytes);
  const bitLen = msg.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  for (let i = 0; i < 8; i++) msg.push(i < 4 ? (bitLen >>> (8 * i)) & 0xff : Math.floor(bitLen / 2 ** (8 * i)) & 0xff);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let off = 0; off < msg.length; off += 64) {
    const M = [];
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      M[i] = (msg[j] | (msg[j + 1] << 8) | (msg[j + 2] << 16) | (msg[j + 3] << 24)) >>> 0;
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << MD5_S[i]) | (F >>> (32 - MD5_S[i])))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = [];
  for (const w of [a0, b0, c0, d0]) for (let i = 0; i < 4; i++) out.push((w >>> (8 * i)) & 0xff);
  return out;
}

// ---------------- AES-128 ----------------
const SBOX = new Uint8Array(256);
const INV_SBOX = new Uint8Array(256);
(function initSbox() {
  let p = 1, q = 1;
  do {
    p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
    if (q & 0x80) q ^= 0x09;
    const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
    SBOX[p] = (x ^ 0x63) & 0xff;
  } while (p !== 1);
  SBOX[0] = 0x63;
  for (let i = 0; i < 256; i++) INV_SBOX[SBOX[i]] = i;
})();

const xtime = b => ((b << 1) ^ (b & 0x80 ? 0x1b : 0)) & 0xff;
function gmul(a, b) {
  let r = 0;
  while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; }
  return r;
}

function expandKey(key) {
  const w = Array.from(key);
  let rcon = 1;
  for (let i = 16; i < 176; i += 4) {
    let t = w.slice(i - 4, i);
    if (i % 16 === 0) {
      t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
      rcon = xtime(rcon);
    }
    for (let j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}

function encryptBlock(block, w) {
  let s = block.map((b, i) => b ^ w[i]);
  for (let round = 1; round <= 10; round++) {
    s = s.map(b => SBOX[b]);
    s = [0, 5, 10, 15, 4, 9, 14, 3, 8, 13, 2, 7, 12, 1, 6, 11].map(i => s[i]);
    if (round < 10) {
      const m = [];
      for (let c = 0; c < 4; c++) {
        const [a0, a1, a2, a3] = s.slice(c * 4, c * 4 + 4);
        m.push(gmul(a0, 2) ^ gmul(a1, 3) ^ a2 ^ a3, a0 ^ gmul(a1, 2) ^ gmul(a2, 3) ^ a3,
          a0 ^ a1 ^ gmul(a2, 2) ^ gmul(a3, 3), gmul(a0, 3) ^ a1 ^ a2 ^ gmul(a3, 2));
      }
      s = m;
    }
    s = s.map((b, i) => b ^ w[round * 16 + i]);
  }
  return s;
}

function decryptBlock(block, w) {
  let s = block.map((b, i) => b ^ w[160 + i]);
  for (let round = 9; round >= 0; round--) {
    s = [0, 13, 10, 7, 4, 1, 14, 11, 8, 5, 2, 15, 12, 9, 6, 3].map(i => s[i]);
    s = s.map(b => INV_SBOX[b]);
    s = s.map((b, i) => b ^ w[round * 16 + i]);
    if (round > 0) {
      const m = [];
      for (let c = 0; c < 4; c++) {
        const [a0, a1, a2, a3] = s.slice(c * 4, c * 4 + 4);
        m.push(gmul(a0, 14) ^ gmul(a1, 11) ^ gmul(a2, 13) ^ gmul(a3, 9),
          gmul(a0, 9) ^ gmul(a1, 14) ^ gmul(a2, 11) ^ gmul(a3, 13),
          gmul(a0, 13) ^ gmul(a1, 9) ^ gmul(a2, 14) ^ gmul(a3, 11),
          gmul(a0, 11) ^ gmul(a1, 13) ^ gmul(a2, 9) ^ gmul(a3, 14));
      }
      s = m;
    }
  }
  return s;
}

/** AES-128-CBC không padding (dữ liệu phải là bội số 16) */
export function aesCbcEncryptNoPad(data, key, iv) {
  if (data.length % 16) throw new Error('AES: dữ liệu phải là bội số 16 byte');
  const w = expandKey(key);
  const out = [];
  let prev = Array.from(iv);
  for (let i = 0; i < data.length; i += 16) {
    const blk = Array.from(data.slice(i, i + 16)).map((b, j) => b ^ prev[j]);
    prev = encryptBlock(blk, w);
    out.push(...prev);
  }
  return out;
}
export function aesCbcDecryptNoPad(data, key, iv) {
  if (data.length % 16) throw new Error('AES: dữ liệu mã hóa không phải bội số 16 byte');
  const w = expandKey(key);
  const out = [];
  let prev = Array.from(iv);
  for (let i = 0; i < data.length; i += 16) {
    const blk = Array.from(data.slice(i, i + 16));
    out.push(...decryptBlock(blk, w).map((b, j) => b ^ prev[j]));
    prev = blk;
  }
  return out;
}

// ---------------- Theo đúng Sun Wise ----------------

/**
 * WiFiConfig._setActionDtuId: aesKey = MD5(dtuId + "SEC_")
 * (mã máy: stp x16("SEC_"), x2(dtuId) rồi gọi String.+ — đối tượng nhận là ô [SP+8] = dtuId,
 *  tức dtuId + "SEC_"; cùng quy ước với log "SoftAP config loop:ms=" + ms)
 */
export function dtuAesKey(dtuId) {
  return md5(utf8Encode(String(dtuId || '').trim() + 'SEC_'));
}

/** AesHelper._inputPad: thêm (16 - len%16) byte 0 (len%16 == 0 vẫn thêm 16 byte) */
export function zeroPad(bytes) {
  const out = Array.from(bytes);
  const n = 16 - (out.length % 16);
  for (let i = 0; i < n; i++) out.push(0);
  return out;
}

/** Bỏ các byte 0 ở cuối (AesHelper._outputUnpad) */
export function zeroUnpad(bytes) {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return bytes.slice(0, end);
}

/** Chuỗi JSON -> base64 đã mã hóa (WiFiConfig._cmdEncrypt) */
export function encryptCommand(jsonText, aesKey) {
  return base64Encode(aesCbcEncryptNoPad(zeroPad(utf8Encode(jsonText)), aesKey, aesKey));
}

/** base64 đã mã hóa -> chuỗi JSON (WiFiConfig._cmdDecrypt) */
export function decryptCommand(b64Text, aesKey) {
  const raw = base64Decode(b64Text);
  const usable = raw.slice(0, raw.length - (raw.length % 16));
  return utf8Decode(zeroUnpad(aesCbcDecryptNoPad(usable, aesKey, aesKey)));
}
