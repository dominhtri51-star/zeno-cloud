const express = require('express');
const sessionToken = require('../utils/sessionToken');
const router = express.Router();

// Ghi nhận mọi phiên đăng nhập do server cấp (zeno_token_*) vào sổ phiên hợp lệ
router.use((req, res, next) => {
  const origJson = res.json.bind(res);
  res.json = (body) => {
    try {
      if (body && body.success !== false && typeof body.token === 'string' && body.token.startsWith('zeno_token_') && res.statusCode < 400) {
        liveCloud.registerSession(body.token, body.user?.account);
      }
    } catch (e) { /* bỏ qua */ }
    return origJson(body);
  };
  next();
});
const crypto = require('crypto');
const { pool } = require('../db');
const siseliClient = require('../siseliClient');
const deviceOwnership = require('../services/deviceOwnership');
const liveCloud = require('../services/liveCloud');
const mailService = require('../services/mailService');

const toMd5 = (str) => {
  if (!str) return '';
  return crypto.createHash('md5').update(String(str)).digest('hex');
};

// Bộ nhớ đệm lưu Captcha ID từ Cloud Hãng (Thời hạn 10 phút)
const captchaCache = new Map();

// 1. Gửi mã OTP xác nhận Email hoặc SMS trực tiếp từ Cloud Hãng Sun Wise / Siseli
router.post('/send-otp', async (req, res) => {
  try {
    const { type = 'email', email, cellphone, areaCode = '+84' } = req.body;

    if (type === 'email') {
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập địa chỉ email hợp lệ!' });
      }

      if (mailService.isConfigured()) {
        try {
          const otpCode = String(crypto.randomInt(100000, 1000000));
          const zenoCaptchaId = `zeno_otp_${crypto.randomBytes(12).toString('hex')}`;
          await mailService.sendOtpEmail(cleanEmail, otpCode, { purpose: 'register' });
          captchaCache.set(cleanEmail, { captchaId: zenoCaptchaId, otpCode, time: Date.now() });
          captchaCache.set(cleanEmail.split('@')[0], { captchaId: zenoCaptchaId, otpCode, time: Date.now() });
          return res.json({
            success: true,
            mode: 'ZENO_SMTP',
            captchaId: zenoCaptchaId,
            message: `Mã xác thực 6 số đã được gửi tới Hộp thư đến ${cleanEmail}!`
          });
        } catch (smtpErr) {
          console.warn('[Public Send OTP SMTP Fallback]:', smtpErr.message);
        }
      }

      console.log(`[Cloud OTP Email] Đang gửi yêu cầu mã OTP tới: ${cleanEmail}`);
      // Gọi trực tiếp Cloud Hãng: intent = 0 (Đăng ký tài khoản)
      const cloudRes = await siseliClient.post('/user/send/email/captcha', {
        address: cleanEmail,
        intent: 0
      });

      if (cloudRes.success && cloudRes.data && cloudRes.data.code === 0) {
        const iotCaptchaId = cloudRes.data.data?.iotCaptchaId;
        if (iotCaptchaId) {
          captchaCache.set(cleanEmail, { captchaId: iotCaptchaId, time: Date.now() });
          const accPrefix = cleanEmail.split('@')[0];
          captchaCache.set(accPrefix, { captchaId: iotCaptchaId, time: Date.now() });
        }

        console.log(`[Cloud OTP Email Success]: Đã gửi OTP tới [${cleanEmail}], captchaId = ${iotCaptchaId}`);
        return res.json({
          success: true,
          mode: 'CLOUD_LIVE',
          captchaId: iotCaptchaId,
          message: `Mã xác thực OTP đã được Cloud Hãng gửi trực tiếp về email ${cleanEmail}. Vui lòng kiểm tra Hộp thư đến (hoặc thư mục Spam)!`
        });
      } else {
        const errMsg = cloudRes.data?.localMessage || cloudRes.data?.message || 'Không thể gửi mã OTP qua Cloud Hãng';
        console.warn(`[Cloud OTP Email Warn]:`, errMsg);
        return res.status(400).json({
          success: false,
          code: cloudRes.data?.code || -1,
          message: `Lỗi Cloud Hãng: ${errMsg}`
        });
      }
    } else {
      const cleanPhone = String(cellphone || '').trim();
      if (!cleanPhone) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập số điện thoại!' });
      }

      console.log(`[Cloud OTP SMS] Đang gửi yêu cầu SMS OTP tới: ${cleanPhone}`);
      const cloudRes = await siseliClient.post('/user/send/sms/captcha', {
        address: cleanPhone,
        intent: 0
      });

      if (cloudRes.success && cloudRes.data && cloudRes.data.code === 0) {
        const iotCaptchaId = cloudRes.data.data?.iotCaptchaId;
        if (iotCaptchaId) {
          captchaCache.set(cleanPhone, { captchaId: iotCaptchaId, time: Date.now() });
        }

        return res.json({
          success: true,
          mode: 'CLOUD_LIVE',
          captchaId: iotCaptchaId,
          message: `Mã OTP xác thực đã được gửi qua tin nhắn SMS tới số ${cleanPhone}!`
        });
      } else {
        const errMsg = cloudRes.data?.localMessage || cloudRes.data?.message || 'Không thể gửi tin nhắn SMS OTP qua Cloud';
        return res.status(400).json({
          success: false,
          code: cloudRes.data?.code || -1,
          message: `Lỗi Cloud Hãng: ${errMsg}`
        });
      }
    }
  } catch (err) {
    console.error('[Send OTP Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi gửi mã xác thực OTP: ' + err.message });
  }
});

// 2. Đăng ký tài khoản công khai (Tạo tài khoản trên Cloud Hãng + Lưu PostgreSQL)
router.post('/register', async (req, res) => {
  try {
    const { 
      email = '', 
      cellphone = '', 
      password = '', 
      code = '', 
      userName = '', 
      dealerInviteCode = '', 
      captchaId = '', 
      areaCode = '+84',
      serialNumber = ''
    } = req.body;

    const cleanPass = String(password || '').trim();
    const cleanCode = String(code || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(cellphone || '').trim();

    if ((!cleanEmail && !cleanPhone) || !cleanPass) {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ thông tin và mật khẩu!' });
    }

    if (cleanPass.length < 6) {
      return res.status(400).json({ success: false, message: 'Mật khẩu phải từ 6 ký tự trở lên!' });
    }

    if (!cleanCode) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã xác thực OTP đã nhận!' });
    }

    const account = cleanEmail ? cleanEmail.split('@')[0] : cleanPhone;
    const name = String(userName || '').trim() || account;

    let cleanType = 3;
    let roleName = 'Chủ Nhà / Người Dùng Cuối (View-Only)';

    if (dealerInviteCode && dealerInviteCode.trim()) {
      const isValid = deviceOwnership.verifyTechnicianCode(dealerInviteCode.trim());
      if (!isValid) {
        return res.status(400).json({
          success: false,
          message: `Mã Kỹ Thuật Viên [${dealerInviteCode}] không hợp lệ hoặc đã hết hạn. Vui lòng liên hệ Tổng Phân Phối SUNGO để nhận mã!`
        });
      }
      cleanType = 2;
      roleName = 'Thợ Lắp Đặt / Đại Lý (Installer)';
    }

    // Tìm Captcha ID trong cache nếu client không gửi kèm
    let effectiveCaptchaId = captchaId;
    if (!effectiveCaptchaId) {
      const cached = (cleanEmail && captchaCache.get(cleanEmail)) || 
                     (cleanPhone && captchaCache.get(cleanPhone)) ||
                     captchaCache.get(account);
      if (cached && (Date.now() - cached.time < 10 * 60 * 1000)) {
        effectiveCaptchaId = cached.captchaId;
      }
    }

    let cloudAccessToken = null;
    let siseliUserId = `SIS-USER-${Date.now()}`;
    let cloudRawUser = null;

    const md5Pass = toMd5(cleanPass);

    // 1. XÁC THỰC MÃ OTP ZENO HOẶC GỌI API ĐĂNG KÝ TRÊN CLOUD HÃNG
    const cachedOtpEntry = (cleanEmail && captchaCache.get(cleanEmail)) || captchaCache.get(account);
    const isZenoPublicOtp = String(effectiveCaptchaId || '').startsWith('zeno_otp_') || Boolean(cachedOtpEntry?.otpCode);
    if (cleanEmail && isZenoPublicOtp) {
      if (!cachedOtpEntry || (Date.now() - cachedOtpEntry.time > 10 * 60 * 1000) || String(cachedOtpEntry.otpCode) !== cleanCode) {
        return res.status(400).json({
          success: false,
          message: 'Mã xác thực OTP không chính xác hoặc đã hết hạn. Vui lòng nhận mã mới!'
        });
      }
      captchaCache.delete(cleanEmail);
      siseliUserId = `ZENO-NATIVE-${Date.now()}`;
    } else if (cleanEmail && effectiveCaptchaId) {
      console.log(`[Cloud Register Email] Đang đăng ký tài khoản [${account}] trên Cloud Hãng...`);
      let regRes = await siseliClient.post('/user/register/email', {
        account: account,
        password: md5Pass,
        email: cleanEmail,
        captchaId: effectiveCaptchaId,
        verifyCode: cleanCode
      });

      if (!regRes.success || (regRes.data && regRes.data.code !== 0 && regRes.data.code !== 20002)) {
        regRes = await siseliClient.post('/user/register/email', {
          account: account,
          password: cleanPass,
          email: cleanEmail,
          captchaId: effectiveCaptchaId,
          verifyCode: cleanCode
        });
      }

      if (regRes.success && regRes.data && (regRes.data.code === 0 || regRes.data.accessToken)) {
        console.log(`[Cloud Register Success]: Đăng ký thành công tài khoản [${account}] trên Cloud Hãng!`);
      } else if (regRes.data && regRes.data.code === 20002) {
        // Tài khoản đã tồn tại trên cloud -> tiếp tục thử đăng nhập
        console.log(`[Cloud Register Info]: Tài khoản [${account}] đã tồn tại trên Cloud, tiếp tục liên kết.`);
      } else if (regRes.data && regRes.data.code !== 0) {
        const errMsg = regRes.data.localMessage || regRes.data.message || 'Đăng ký trên Cloud Hãng thất bại';
        return res.status(400).json({
          success: false,
          code: regRes.data.code,
          message: `Lỗi xác thực Cloud Hãng: ${errMsg}`
        });
      }
    } else if (cleanPhone && effectiveCaptchaId) {
      console.log(`[Cloud Register Phone] Đang đăng ký số điện thoại [${cleanPhone}] trên Cloud Hãng...`);
      let regRes = await siseliClient.post('/user/register/cellphone', {
        account: account,
        password: md5Pass,
        cellphone: cleanPhone,
        countryTelephoneCode: areaCode.replace('+', ''),
        captchaId: effectiveCaptchaId,
        verifyCode: cleanCode
      });

      if (!regRes.success || (regRes.data && regRes.data.code !== 0 && regRes.data.code !== 20002)) {
        regRes = await siseliClient.post('/user/register/cellphone', {
          account: account,
          password: cleanPass,
          cellphone: cleanPhone,
          countryTelephoneCode: areaCode.replace('+', ''),
          captchaId: effectiveCaptchaId,
          verifyCode: cleanCode
        });
      }

      if (regRes.data && regRes.data.code !== 0 && regRes.data.code !== 20002) {
        const errMsg = regRes.data.localMessage || regRes.data.message || 'Đăng ký số điện thoại trên Cloud thất bại';
        return res.status(400).json({
          success: false,
          code: regRes.data.code,
          message: `Lỗi xác thực Cloud Hãng: ${errMsg}`
        });
      }
    }

    // 2. TỰ ĐỘNG ĐĂNG NHẬP VÀO CLOUD ĐỂ LẤY TOKEN THỰC TẾ (bỏ qua nếu dùng Zeno Native OTP siêu tốc)
    if (!isZenoPublicOtp) {
      try {
        let loginRes = await siseliClient.post('/login/account', {
          account: account,
          password: md5Pass
        });

        if (!loginRes.success || !loginRes.data || (loginRes.data.code !== 0 && !loginRes.data.accessToken)) {
          loginRes = await siseliClient.post('/login/account', {
            account: account,
            password: cleanPass
          });
        }

        if (loginRes.success && loginRes.data && (loginRes.data.code === 0 || loginRes.data.accessToken)) {
          const data = loginRes.data.data || loginRes.data;
          cloudAccessToken = data.accessToken || data.token || data.iotToken;
          siseliUserId = String(data.userId || data.iotUserId || siseliUserId);
          cloudRawUser = data;
          console.log(`[Cloud Login Success]: Đã lấy Cloud Token thành công cho [${account}]: ${cloudAccessToken?.substring(0, 12)}...`);
        }
      } catch (loginErr) {
        console.warn('[Cloud Auto-Login Warn]:', loginErr.message);
      }
    }

    const appToken = sessionToken.issue(account, 3);

    // Ánh xạ token và account vào LiveCloud nếu đăng ký thành công trên Cloud
    if (cloudAccessToken) {
      liveCloud.setUserCloudToken(account, cloudAccessToken);
      liveCloud.setUserCloudToken(appToken, cloudAccessToken);
    }

    // 3. LƯU VÀO CƠ SỞ DỮ LIỆU POSTGRESQL
    let dbUserId = Date.now();
    try {
      const insertQuery = `
        INSERT INTO customers (account, user_name, email, cellphone, user_type, role_name, group_id, password_hash, siseli_user_id)
        VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
        ON CONFLICT (account) DO UPDATE
        SET user_name = EXCLUDED.user_name,
            email = EXCLUDED.email,
            cellphone = EXCLUDED.cellphone,
            password_hash = EXCLUDED.password_hash,
            siseli_user_id = EXCLUDED.siseli_user_id,
            updated_at = NOW()
        RETURNING *;
      `;
      const dbRes = await pool.query(insertQuery, [
        account,
        name,
        cleanEmail || '',
        cleanPhone || '',
        cleanType,
        roleName,
        cleanPass,
        siseliUserId
      ]);

      if (dbRes.rows.length > 0) {
        dbUserId = dbRes.rows[0].user_id;
      }
    } catch (dbErr) {
      console.warn('[Register DB Insert Warning]:', dbErr.message);
    }

    // 4. LƯU VÀO DEVICE OWNERSHIP & LIÊN KẾT INVERTER
    deviceOwnership.registerUser({
      account,
      password: cleanPass,
      userType: cleanType,
      roleName: roleName,
      userName: name,
      cellphone: cleanPhone || '',
      email: cleanEmail || '',
      company: cleanType === 2 ? 'Đội Kỹ Thuật Lắp Đặt' : 'Gia đình',
      serialNumber: serialNumber || ''
    });
    if (isZenoPublicOtp && deviceOwnership.data?.users?.[account.toLowerCase()]) {
      deviceOwnership.data.users[account.toLowerCase()].zenoNativeAccount = true;
      deviceOwnership.saveData();
    }

    // 5. TỰ ĐỘNG THU NẠP TRẠM VÀ THIẾT BỊ TỪ CLOUD HÃNG VỀ CHO MASTER SUNGO.VN
    if (cloudAccessToken) {
      liveCloud.getUserStationsAndDevices(cloudAccessToken).then(stations => {
        if (stations && stations.length > 0) {
          deviceOwnership.ingestUserAndStationsFromCloud({
            account,
            password: cleanPass,
            userName: name,
            email: cleanEmail || '',
            cellphone: cleanPhone || '',
            userType: cleanType,
            stations
          });
        }
      }).catch(() => null);
    }

    return res.json({
      success: true,
      mode: 'LIVE_CLOUD_LINKED',
      message: cleanType === 2 
        ? 'Đăng ký thành công tài khoản Kỹ Thuật Viên và đã liên kết với Cloud Hãng!' 
        : 'Đăng ký thành công tài khoản Chủ Nhà và đã liên kết thành công với Cloud Hãng!',
      token: appToken,
      cloudToken: cloudAccessToken,
      user: {
        userId: dbUserId,
        account: account,
        userName: name,
        email: cleanEmail || `${account}@zenosolar.vn`,
        cellphone: cleanPhone || '',
        userType: cleanType,
        roleName: roleName,
        canConfig: cleanType === 2,
        canAssign: cleanType === 2,
        canViewAll: false,
        company: cleanType === 2 ? 'Đội Kỹ Thuật Lắp Đặt' : 'Gia đình',
        currency: 'VND'
      }
    });
  } catch (err) {
    console.error('[Public Register Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi đăng ký tài khoản: ' + err.message });
  }
});

// 3. Lấy danh sách mã quốc gia
router.get('/area-codes', (req, res) => {
  return res.json({
    success: true,
    codes: [
      { code: '+84', name: 'Vietnam (+84)' },
      { code: '+86', name: 'China (+86)' },
      { code: '+1', name: 'United States (+1)' },
      { code: '+49', name: 'Germany (+49)' },
      { code: '+33', name: 'France (+33)' },
      { code: '+81', name: 'Japan (+81)' },
      { code: '+82', name: 'South Korea (+82)' },
      { code: '+66', name: 'Thailand (+66)' },
      { code: '+65', name: 'Singapore (+65)' },
      { code: '+60', name: 'Malaysia (+60)' },
      { code: '+61', name: 'Australia (+61)' }
    ]
  });
});

// 4. Yêu cầu xóa tài khoản & dữ liệu công khai (Google Play & Apple Account Deletion Requirement)
router.post('/request-delete-account', async (req, res) => {
  const { identifier, reason } = req.body || {};
  if (!identifier || !String(identifier).trim()) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng cung cấp Tên tài khoản, Email hoặc Số điện thoại cần xóa!'
    });
  }

  const cleanId = String(identifier).trim().toLowerCase().slice(0, 150);
  const cleanReason = String(reason || '').trim().slice(0, 500);
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const rand = require('crypto').randomBytes(3).toString('hex').toUpperCase();
  const requestCode = `ZENO-DEL-${ymd}-${rand}`;
  const clientIp = String(req.headers['x-forwarded-for'] || req.ip || '127.0.0.1').split(',')[0].trim();

  let persistedDb = false;
  let persistedFile = false;

  // 4a. Lưu vào PostgreSQL (tự khởi tạo bảng nếu chạy trên DB chưa migrate)
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS account_deletion_requests (
        request_code VARCHAR(50) PRIMARY KEY,
        identifier VARCHAR(150) NOT NULL,
        reason TEXT,
        status VARCHAR(30) DEFAULT 'PENDING',
        client_ip VARCHAR(100),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        processed_at TIMESTAMP WITH TIME ZONE
      );
    `);
    const ins = await pool.query(
      `INSERT INTO account_deletion_requests (request_code, identifier, reason, status, client_ip, created_at)
       VALUES ($1, $2, $3, 'PENDING', $4, $5)
       RETURNING request_code`,
      [requestCode, cleanId, cleanReason, clientIp, now]
    );
    if (ins && Array.isArray(ins.rows) && ins.rows.length > 0) {
      persistedDb = true;
    }
  } catch (dbErr) {
    console.warn('[Public Account Deletion DB Persist Warning]:', dbErr.message);
  }

  // 4b. Ghi bền vững xuống kho JSON cục bộ để không mất yêu cầu ngay cả khi chạy độc lập không DB
  try {
    const fs = require('fs');
    const path = require('path');
    const dataDir = path.join(__dirname, '../../data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    const reqFile = path.join(dataDir, 'deletion_requests.json');
    let list = [];
    if (fs.existsSync(reqFile)) {
      try {
        list = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
        if (!Array.isArray(list)) list = [];
      } catch {
        list = [];
      }
    }
    list.push({
      requestCode,
      identifier: cleanId,
      reason: cleanReason,
      status: 'PENDING',
      clientIp,
      createdAt: now.toISOString()
    });
    fs.writeFileSync(reqFile, JSON.stringify(list, null, 2), 'utf8');
    persistedFile = true;
  } catch (fileErr) {
    console.error('[Public Account Deletion File Persist Error]:', fileErr.message);
  }

  if (!persistedDb && !persistedFile) {
    return res.status(503).json({
      success: false,
      message: 'Hệ thống lưu trữ đang bận tạm thời, chưa thể ghi nhận yêu cầu xóa. Vui lòng thử lại sau ít phút hoặc gửi email tới support@sungo.vn.'
    });
  }

  console.log(`[Public Account Deletion Request] Mã ${requestCode} cho: ${cleanId}`);

  return res.json({
    success: true,
    requestCode,
    status: 'PENDING',
    message: `Yêu cầu xóa tài khoản [${identifier}] đã được lưu trữ với mã theo dõi ${requestCode}. Đội ngũ quản trị sẽ xác minh chủ sở hữu và xóa vĩnh viễn dữ liệu cá nhân trong vòng 24–48 giờ.`
  });
});

// 5. Tra cứu trạng thái mã yêu cầu xóa tài khoản
router.get('/request-delete-account/:code', async (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!/^ZENO-DEL-\d{8}-[0-9A-F]{6}$/.test(code)) {
    return res.status(400).json({ success: false, message: 'Mã theo dõi yêu cầu xóa không hợp lệ.' });
  }

  try {
    const dbRes = await pool.query(
      'SELECT request_code, status, created_at, processed_at FROM account_deletion_requests WHERE request_code = $1 LIMIT 1',
      [code]
    );
    if (dbRes?.rows?.length > 0) {
      const r = dbRes.rows[0];
      return res.json({
        success: true,
        requestCode: r.request_code,
        status: r.status,
        createdAt: r.created_at,
        processedAt: r.processed_at
      });
    }
  } catch {
    // Fallback xuống file
  }

  try {
    const fs = require('fs');
    const path = require('path');
    const reqFile = path.join(__dirname, '../../data/deletion_requests.json');
    if (fs.existsSync(reqFile)) {
      const list = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
      const found = Array.isArray(list) ? list.find((x) => x.requestCode === code) : null;
      if (found) {
        return res.json({
          success: true,
          requestCode: found.requestCode,
          status: found.status,
          createdAt: found.createdAt,
          processedAt: found.processedAt || null
        });
      }
    }
  } catch {
    // ignore
  }

  return res.status(404).json({ success: false, message: 'Không tìm thấy mã yêu cầu xóa này.' });
});

module.exports = router;

