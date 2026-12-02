const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const http2 = require('http2');
const { pool } = require('../db');

const DEFAULT_PREFS = {
  enabled: true,
  gridOutage: true,
  lowBattery: true,
  highTemp: true,
  dtuOffline: true
};

const DATA_FILE = path.join(__dirname, '../../data/push_subscriptions.json');

function readLocalStore() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return { accounts: {} };
}

function writeLocalStore(store) {
  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (e) {
    console.warn('[Push Local Store Write]:', e.message);
  }
}

async function ensureDbTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        subscription_id VARCHAR(120) PRIMARY KEY,
        account VARCHAR(120) NOT NULL,
        platform VARCHAR(30) NOT NULL,
        push_token TEXT,
        prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
  } catch {
    // DB offline / standalone fallback
  }
}

function getGatewayCapabilities() {
  const hasFcmV1 = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  const hasFcmLegacy = Boolean(process.env.FCM_SERVER_KEY);
  const hasApns = Boolean(process.env.APNS_KEY_P8 && process.env.APNS_KEY_ID);
  return {
    fcmReady: hasFcmV1 || hasFcmLegacy,
    apnsReady: hasApns,
    localNativeReady: true
  };
}

async function registerDevice(account, { platform = 'web', token = '', prefs = null } = {}) {
  const acc = String(account || '').trim().toLowerCase();
  if (!acc) throw new Error('Thiếu tài khoản đăng ký thông báo.');

  const cleanPlatform = ['ios', 'android', 'web'].includes(String(platform).toLowerCase())
    ? String(platform).toLowerCase()
    : 'web';
  const cleanToken = String(token || '').trim().slice(0, 1024);
  const subId = cleanToken
    ? `${acc}:${cleanPlatform}:${crypto.createHash('sha1').update(cleanToken).digest('hex').slice(0, 16)}`
    : `${acc}:${cleanPlatform}:local`;

  const store = readLocalStore();
  if (!store.accounts[acc]) {
    store.accounts[acc] = { prefs: { ...DEFAULT_PREFS }, devices: {} };
  }
  if (prefs && typeof prefs === 'object') {
    store.accounts[acc].prefs = { ...store.accounts[acc].prefs, ...prefs };
  }
  const mergedPrefs = store.accounts[acc].prefs;
  store.accounts[acc].devices[subId] = {
    subscriptionId: subId,
    platform: cleanPlatform,
    token: cleanToken,
    updatedAt: new Date().toISOString()
  };
  writeLocalStore(store);

  await ensureDbTable();
  try {
    await pool.query(
      `INSERT INTO push_subscriptions (subscription_id, account, platform, push_token, prefs, updated_at)
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
       ON CONFLICT (subscription_id) DO UPDATE SET
         push_token = EXCLUDED.push_token,
         prefs = EXCLUDED.prefs,
         updated_at = CURRENT_TIMESTAMP`,
      [subId, acc, cleanPlatform, cleanToken, JSON.stringify(mergedPrefs)]
    );
  } catch {
    // Fallback local store already saved
  }

  return getAccountSettings(acc);
}

async function updatePreferences(account, patch = {}) {
  const acc = String(account || '').trim().toLowerCase();
  if (!acc) throw new Error('Thiếu tài khoản.');

  const store = readLocalStore();
  if (!store.accounts[acc]) {
    store.accounts[acc] = { prefs: { ...DEFAULT_PREFS }, devices: {} };
  }
  const allowed = ['enabled', 'gridOutage', 'lowBattery', 'highTemp', 'dtuOffline'];
  for (const k of allowed) {
    if (k in patch) store.accounts[acc].prefs[k] = Boolean(patch[k]);
  }
  const mergedPrefs = store.accounts[acc].prefs;
  writeLocalStore(store);

  await ensureDbTable();
  try {
    await pool.query(
      `UPDATE push_subscriptions SET prefs = $1, updated_at = CURRENT_TIMESTAMP WHERE account = $2`,
      [JSON.stringify(mergedPrefs), acc]
    );
  } catch {
    // ignore
  }

  return getAccountSettings(acc);
}

async function getAccountSettings(account) {
  const acc = String(account || '').trim().toLowerCase();
  const store = readLocalStore();
  let prefs = { ...DEFAULT_PREFS, ...(store.accounts[acc]?.prefs || {}) };
  const deviceMap = { ...(store.accounts[acc]?.devices || {}) };

  try {
    const dbRes = await pool.query(
      'SELECT subscription_id, platform, push_token, prefs, updated_at FROM push_subscriptions WHERE account = $1',
      [acc]
    );
    if (dbRes?.rows?.length) {
      for (const r of dbRes.rows) {
        if (r.prefs && typeof r.prefs === 'object') prefs = { ...prefs, ...r.prefs };
        deviceMap[r.subscription_id] = {
          subscriptionId: r.subscription_id,
          platform: r.platform,
          token: r.push_token || '',
          updatedAt: r.updated_at
        };
      }
    }
  } catch {
    // ignore
  }

  const devices = Object.values(deviceMap);
  return {
    account: acc,
    prefs,
    deviceCount: devices.length,
    remoteTokenCount: devices.filter((d) => Boolean(d.token)).length,
    gateways: getGatewayCapabilities()
  };
}

// ---------------- Gửi FCM HTTP v1 (Google Service Account OAuth2 JWT) ----------------
function base64Url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function getFcmAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600
    })
  );
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(`${header}.${claim}`);
  const sig = base64Url(sign.sign(sa.private_key));
  const assertion = `${header}.${claim}.${sig}`;
  const body = `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${assertion}`;

  return new Promise((resolve, reject) => {
    const req = https.request(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const j = JSON.parse(data);
            if (j.access_token) resolve(j.access_token);
            else reject(new Error(j.error_description || 'FCM OAuth failed'));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function sendFcmMessage(token, { title, body, data = {} }) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    const accessToken = await getFcmAccessToken(sa);
    const payload = JSON.stringify({
      message: {
        token,
        notification: { title, body },
        data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
        android: { priority: 'HIGH', notification: { channel_id: 'zeno_solar_alerts', sound: 'default' } }
      }
    });
    return new Promise((resolve, reject) => {
      const req = https.request(
        `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload)
          }
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, raw }));
        }
      );
      req.on('error', reject);
      req.write(payload);
      req.end();
    });
  }
  return { ok: false, skipped: 'NO_FCM_CREDENTIALS' };
}

// ---------------- Gửi Apple APNs HTTP/2 (Token-based .p8) ----------------
async function sendApnsMessage(deviceToken, { title, body, data = {} }) {
  if (!process.env.APNS_KEY_P8 || !process.env.APNS_KEY_ID) {
    return { ok: false, skipped: 'NO_APNS_CREDENTIALS' };
  }
  const teamId = process.env.APNS_TEAM_ID || '2YW78256CJ';
  const bundleId = process.env.APNS_BUNDLE_ID || 'com.zenosolar.app';
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'ES256', kid: process.env.APNS_KEY_ID }));
  const claim = base64Url(JSON.stringify({ iss: teamId, iat: now }));
  const jwt = `${header}.${claim}.${base64Url(
    crypto.sign('sha256', Buffer.from(`${header}.${claim}`), {
      key: process.env.APNS_KEY_P8.replace(/\\n/g, '\n'),
      dsaEncoding: 'ieee-p1363'
    })
  )}`;

  const host = process.env.APNS_SANDBOX === 'true' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  const payload = JSON.stringify({
    aps: { alert: { title, body }, sound: 'default', badge: 1 },
    ...data
  });

  return new Promise((resolve) => {
    const client = http2.connect(host);
    client.on('error', (err) => {
      client.close();
      resolve({ ok: false, error: err.message });
    });
    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${deviceToken}`,
      authorization: `bearer ${jwt}`,
      'apns-topic': bundleId,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'content-type': 'application/json'
    });
    let status = 0;
    req.on('response', (headers) => {
      status = Number(headers[':status'] || 0);
    });
    req.on('end', () => {
      client.close();
      resolve({ ok: status >= 200 && status < 300, status });
    });
    req.write(payload);
    req.end();
  });
}

async function dispatchToAccount(account, notification) {
  const settings = await getAccountSettings(account);
  if (!settings.prefs.enabled) {
    return { sentRemote: 0, skipped: 'DISABLED_BY_USER', notification };
  }

  const store = readLocalStore();
  const acc = String(account || '').trim().toLowerCase();
  const devices = Object.values(store.accounts[acc]?.devices || {}).filter((d) => Boolean(d.token));

  let sentRemote = 0;
  for (const dev of devices) {
    try {
      if (dev.platform === 'ios') {
        const r = await sendApnsMessage(dev.token, notification);
        if (r.ok) sentRemote++;
      } else if (dev.platform === 'android' || dev.platform === 'web') {
        const r = await sendFcmMessage(dev.token, notification);
        if (r.ok) sentRemote++;
      }
    } catch (e) {
      console.warn('[Push Dispatch Error]:', e.message);
    }
  }

  return { sentRemote, totalDevices: settings.deviceCount, notification };
}

module.exports = {
  DEFAULT_PREFS,
  registerDevice,
  updatePreferences,
  getAccountSettings,
  dispatchToAccount,
  getGatewayCapabilities
};
