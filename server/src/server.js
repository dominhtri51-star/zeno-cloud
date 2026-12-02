// Múi giờ chuẩn Việt Nam cho toàn bộ server (Cloud Run / Render mặc định chạy UTC).
// PHẢI đặt trước mọi phép tính Date: "hôm nay", nhãn giờ biểu đồ, lệnh đồng bộ giờ inverter.
process.env.TZ = process.env.TZ || 'Asia/Ho_Chi_Minh';

// Ký request tự động cho Cloud hãng Siseli / Sun Wise
require('./utils/siseliSign');

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const { initDatabase, logApiCall } = require('./db');

const app = express();
app.set('trust proxy', 1);

// Security Headers Middleware (Google & Apple Store Compliance)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
  next();
});

// Simple Rate Limiting for Auth/OTP endpoints to prevent brute force
const requestCounts = new Map();
const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_MINUTE = 30;

// Dọn dẹp rate limiter mỗi 5 phút để ngăn memory leak từ IP tracking
const _rateLimiterTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, timestamps] of requestCounts) {
    const recent = timestamps.filter(t => now - t < RATE_LIMIT_WINDOW);
    if (recent.length === 0) {
      requestCounts.delete(ip);
    } else {
      requestCounts.set(ip, recent);
    }
  }
}, 5 * 60 * 1000);
if (_rateLimiterTimer.unref) _rateLimiterTimer.unref();

app.use((req, res, next) => {
  if (req.path.startsWith('/api/auth/') || req.path.startsWith('/api/public/')) {
    const ip = req.ip || req.connection?.remoteAddress || 'unknown';
    const now = Date.now();
    const userRequests = requestCounts.get(ip) || [];
    const recentRequests = userRequests.filter(timestamp => now - timestamp < RATE_LIMIT_WINDOW);

    if (recentRequests.length >= MAX_REQUESTS_PER_MINUTE) {
      return res.status(429).json({
        success: false,
        message: 'Bạn đã gửi quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau 1 phút!'
      });
    }

    recentRequests.push(now);
    requestCounts.set(ip, recentRequests);
  }
  next();
});

// Middlewares
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(morgan('dev'));

// Audit logging middleware for TablePlus tracking
app.use((req, res, next) => {
  const oldSend = res.send;
  res.send = function (data) {
    if (req.path.startsWith('/api/')) {
      let parsed = null;
      try {
        parsed = JSON.parse(data);
      } catch (e) {}
      // Không ghi mật khẩu / token vào nhật ký
      const mask = (o) => {
        if (!o || typeof o !== 'object') return o;
        const out = Array.isArray(o) ? [] : {};
        for (const [k, v] of Object.entries(o)) {
          out[k] = /pass|token|secret|otp|code$/i.test(k) && typeof v !== 'object' ? '***' : (v && typeof v === 'object' ? mask(v) : v);
        }
        return out;
      };
      logApiCall(req.path, req.method, res.statusCode, mask(req.body), mask(parsed), req.ip);
    }
    return oldSend.apply(res, arguments);
  };
  next();
});

// Xác thực phiên cho các API dữ liệu: token gửi lên phải là phiên có chữ ký do server cấp
// (hoặc token demo). Token lạ / tự gõ => 401 thay vì được coi là tài khoản Tổng như trước.
const liveCloudSvc = require('./services/liveCloud');
const requireValidSessionIfPresent = (req, res, next) => {
  const token = String(req.headers['authorization'] || '').replace('Bearer ', '').trim();
  if (!token || token === 'null' || token === 'undefined') return next(); // route tự quyết định khi không có token
  if (token.startsWith('demo_token_')) return next();
  if (liveCloudSvc.getAccountFromToken(token)) return next();
  return res.status(401).json({ code: 401, success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
};
app.use(['/api/customers', '/api/groups', '/api/stations', '/api/alarms', '/api/end-users'], requireValidSessionIfPresent);

// Người dùng cuối (tài khoản do đại lý tạo) không được vào các khu quản trị
const deviceOwnershipSvc = require('./services/deviceOwnership');
app.use(['/api/customers', '/api/groups', '/api/end-users', '/api/alarms'], (req, res, next) => {
  const token = String(req.headers['authorization'] || '').replace('Bearer ', '').trim();
  if (!token || token.startsWith('demo_token_')) return next();
  const role = deviceOwnershipSvc.getUserRole(liveCloudSvc.getAccountFromToken(token));
  if (!role.isEndUser) return next();
  // Cảnh báo: danh sách chung của hệ thống chưa lọc theo trạm => người dùng cuối nhận danh sách rỗng
  if (req.baseUrl === '/api/alarms' && req.method === 'GET') {
    return res.json({ success: true, total: 0, alarms: [], unprocessedCount: 0, message: 'Cảnh báo theo trạm sẽ hiển thị trong Bảng điều khiển.' });
  }
  return res.status(403).json({ code: 403, success: false, message: 'Tài khoản người dùng cuối không có quyền truy cập mục này.' });
});

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/groups', require('./routes/groups'));
app.use('/api/public', require('./routes/public'));
app.use('/api/stations', require('./routes/stations'));
app.use('/api/alarms', require('./routes/alarms'));
app.use('/api/end-users', require('./routes/endUsers'));
app.use('/api/notifications', require('./routes/notifications'));

// Health check & Diagnostics API
app.get('/api/health', (req, res) => {
  res.json({
    status: 'UP',
    app: 'Zeno Solar Dealer & Customer Portal',
    version: '1.3.0',
    deployId: '2026-12-02-v1.3.0-instant-inbox-otp-v9',
    smtpReady: require('./services/mailService').isConfigured(),
    nodeVersion: process.version,
    siseliCloud: config.siseli.baseUrl,
    database: 'PostgreSQL (zeno_solar:5432)',
    time: new Date().toISOString()
  });
});

// Serve frontend built assets in production
const candidateDist1 = path.join(__dirname, '../../client/dist');
const candidateDist2 = path.join(__dirname, '../public');
const clientDistPath = fs.existsSync(path.join(candidateDist1, 'index.html')) ? candidateDist1 : candidateDist2;

const APK_STORAGE_URL = process.env.APK_DOWNLOAD_URL || 'https://storage.googleapis.com/zeno-solar-downloads-718053420093/Zeno-Solar-v1.2.0.apk';

// Direct APK Download route for Android / Samsung phones (bypassing Cloud Run 32MB limit via Google Cloud Storage CDN)
app.get(['/download/app', '/download/apk', '/Zeno-Solar.apk', '/zeno.apk', '/app.apk', '/Zeno-Solar-v1.1.8.apk', '/Zeno-Solar-v1.2.0.apk'], (req, res) => {
  res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  res.redirect(302, `${APK_STORAGE_URL}?v=1.2.0&t=${Date.now()}`);
});

// Tệp trong /assets có tên kèm mã băm => cache lâu dài. index.html KHÔNG được cache,
// nếu không, sau mỗi lần deploy trình duyệt vẫn mở index.html cũ trỏ tới tệp js/css đã bị xóa => trang trắng.
app.use(express.static(clientDistPath, {
  setHeaders: (res, filePath) => {
    const base = path.basename(filePath);
    if (base === 'index.html' || base === 'sw.js' || base === 'manifest.json') {
      res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found' });
  }
  // Tệp tĩnh không có (vd. js/css của bản build cũ) => 404 thật, không trả index.html giả làm js/css
  if (req.path.startsWith('/assets/') || /\.(js|css|map|png|jpe?g|svg|ico|woff2?)$/i.test(req.path)) {
    return res.status(404).type('text/plain').send('Not found');
  }
  res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(clientDistPath, 'index.html'), (err) => {
    if (err) {
      res.status(200).send(`
        <!DOCTYPE html>
        <html>
          <head><title>Zeno Solar Platform</title></head>
          <body style="font-family: sans-serif; text-align: center; padding: 50px; background: #0f172a; color: #f8fafc;">
            <h1>🚀 Zeno Solar Backend is Running!</h1>
            <p>API is available at <code>/api/health</code></p>
            <p>Database: <strong>PostgreSQL</strong> (zeno_solar on port 5432 - TablePlus Ready)</p>
          </body>
        </html>
      `);
    }
  });
});

// ============ GLOBAL ERROR HANDLERS ============
// Express error handling middleware — bắt mọi lỗi từ route handlers
app.use((err, req, res, next) => {
  console.error(`[Server Error] ${req.method} ${req.path}:`, err.message, err.stack?.split('\n').slice(0,3).join(' '));
  if (!res.headersSent) {
    res.status(500).json({
      code: -1,
      success: false,
      message: 'Lỗi máy chủ nội bộ. Vui lòng thử lại sau.',
      error: process.env.NODE_ENV === 'production' ? undefined : err.message
    });
  }
});

// Bắt uncaught exceptions — log lỗi nhưng KHÔNG crash server
process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught Exception:', err.message, err.stack?.split('\n').slice(0,5).join('\n'));
  // KHÔNG gọi process.exit() — Cloud Run sẽ tự restart nếu cần
});

// Bắt unhandled promise rejections — log nhưng không crash
process.on('unhandledRejection', (reason, promise) => {
  console.error('[FATAL] Unhandled Rejection:', reason instanceof Error ? reason.message : reason);
});

const PORT = config.port;
const systemSettingsSvc = require('./services/systemSettings');

// Đợi nạp xong dữ liệu phân quyền & cấu hình từ GCS (tối đa 3s khi cold-start) trước khi mở cổng HTTP
(async () => {
  try {
    await Promise.race([
      Promise.all([deviceOwnershipSvc.readyPromise, systemSettingsSvc.readyPromise, liveCloudSvc.readyPromise]),
      new Promise(r => { const t = setTimeout(r, 3000); if (t.unref) t.unref(); })
    ]);
  } catch (e) {
    console.warn('[Startup GCS Ready Warn]:', e.message);
  }

  app.listen(PORT, async () => {
    console.log(`=======================================================`);
    console.log(`🚀 Zeno Web App đang chạy tại: http://localhost:${PORT}`);
    console.log(`🔗 Siseli API Proxy Base: ${config.siseli.baseUrl}`);
    console.log(`🗄️ PostgreSQL Database: localhost:5432/zeno_solar`);
    console.log(`🛡️ Global error handlers: ACTIVE`);
    console.log(`🔄 Cache cleanup interval: 30min`);
    console.log(`🔑 Proactive token refresh: 5min check`);
    console.log(`=======================================================`);
    await initDatabase();
  });
})();
