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
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const axios = require('axios');
const { pool } = require('../db');
const siseliClient = require('../siseliClient');
const deviceOwnership = require('../services/deviceOwnership');
const liveCloud = require('../services/liveCloud');
const config = require('../config');
const security = require('../utils/security');
const mailService = require('../services/mailService');

// Băm HMAC-SHA256 an toàn cho mã OTP nội bộ Zeno Solar (không bao giờ lưu OTP dạng rõ trên đĩa/DB)
const OTP_HMAC_SECRET = process.env.ZENO_OTP_SECRET || config.siseli?.baseUrl || 'zeno-solar-sungo-otp-v1';
const hashZenoOtp = (target, otpCode) =>
  crypto.createHmac('sha256', OTP_HMAC_SECRET).update(`${String(target || '').trim().toLowerCase()}:${String(otpCode || '').trim()}`).digest('hex');

// Helper băm MD5 chuẩn SUN WISE Mobile App
const toMd5 = (str) => {
  if (!str) return '';
  return crypto.createHash('md5').update(String(str)).digest('hex');
};

// 1. Đăng ký tài khoản người dùng mới (Lưu vào PostgreSQL + DeviceOwnership + Auto-Link Inverter)
router.post('/register', async (req, res) => {
  try {
    const { 
      account, 
      password, 
      userName, 
      cellphone = '', 
      email = '', 
      technicianCode = '',
      dealerInviteCode = '',
      userType = 3, 
      serialNumber = '', 
      company = '' 
    } = req.body;

    const acc = String(account || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();
    const cleanName = String(userName || '').trim() || acc;
    const inputDealerCode = String(technicianCode || dealerInviteCode || '').trim();

    let cleanType = 3;
    let roleName = '🏠 Người Tiêu Dùng Cuối (End-User)';

    // Nếu người dùng nhập Mã Kích Hoạt Đại Lý để đăng ký tài khoản Đại Lý
    if (inputDealerCode) {
      const isValidDealerCode = deviceOwnership.verifyTechnicianCode(inputDealerCode);
      if (!isValidDealerCode) {
        return res.status(400).json({
          success: false,
          message: `Mã Kích Hoạt Đại Lý [${inputDealerCode}] không chính xác hoặc đã hết hạn. Vui lòng liên hệ Tổng Phân Phối SUNGO để nhận mã hợp lệ!`
        });
      }
      cleanType = 2;
      roleName = '🏢 Đại Lý (Dealer)';
    }

    if (!acc || acc.length < 3) {
      return res.status(400).json({ 
        success: false, 
        message: 'Tên tài khoản không được để trống và phải có ít nhất 3 ký tự.' 
      });
    }

    if (!cleanPass || cleanPass.length < 6) {
      return res.status(400).json({ 
        success: false, 
        message: 'Mật khẩu phải có độ dài tối thiểu từ 6 ký tự trở lên.' 
      });
    }

    // Kiểm tra trùng tài khoản trong deviceOwnership
    if (deviceOwnership.data.users && deviceOwnership.data.users[acc]) {
      return res.status(400).json({ 
        success: false, 
        message: `Tên tài khoản "${acc}" đã tồn tại trên hệ thống. Vui lòng chọn tên khác!` 
      });
    }

    // Ghi vào PostgreSQL nếu có kết nối
    let dbUserId = Date.now();
    try {
      const checkRes = await pool.query('SELECT user_id FROM customers WHERE LOWER(account) = $1 LIMIT 1', [acc]);
      if (checkRes.rows.length > 0) {
        return res.status(400).json({ 
          success: false, 
          message: `Tài khoản "${acc}" đã tồn tại trong cơ sở dữ liệu.` 
        });
      }

      const hashedPass = security.hashPassword(cleanPass);
      const encryptedCloud = security.encryptSecret(cleanPass);

      const insertRes = await pool.query(`
        INSERT INTO customers (account, user_name, email, cellphone, user_type, role_name, password_hash, zeno_password, cloud_password, siseli_user_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING user_id;
      `, [
        acc,
        cleanName,
        email,
        cellphone,
        cleanType,
        roleName,
        hashedPass,
        hashedPass,
        encryptedCloud,
        `ZENO-HOMEUSER-${Date.now()}`
      ]);
      if (insertRes.rows.length > 0) {
        dbUserId = insertRes.rows[0].user_id;
      }
    } catch (dbErr) {
      console.warn('[Register DB Warning]:', dbErr.message);
    }

    // Lưu vào DeviceOwnership memory & JSON cache (Mã hóa tự động trong registerUser)
    const roleInfo = deviceOwnership.registerUser({
      account: acc,
      password: cleanPass,
      userType: cleanType,
      roleName: roleName,
      userName: cleanName,
      company: company || 'Hộ gia đình',
      cellphone,
      email: email || `${acc}@zenosolar.vn`,
      serialNumber
    });

    // Cấp Token Live Cloud và ánh xạ phiên làm việc cho tài khoản mới
    const masterCloudToken = await liveCloud.getValidToken();
    const token = sessionToken.issue(acc, cleanType);
    if (masterCloudToken) {
      liveCloud.setUserCloudToken(acc, masterCloudToken);
      liveCloud.setUserCloudToken(token, masterCloudToken);
    }

    const userPayload = {
      userId: dbUserId,
      account: acc,
      userName: cleanName,
      email: email || `${acc}@zenosolar.vn`,
      cellphone: cellphone || '',
      userType: roleInfo.userType,
      roleName: roleInfo.roleName,
      canConfig: roleInfo.canConfig,
      canAssign: roleInfo.canAssign,
      canViewAll: roleInfo.canViewAll,
      company: roleInfo.company || 'Zeno Solar System',
      currency: 'VND'
    };

    return res.json({
      success: true,
      message: 'Đăng ký tài khoản ZENO SOLAR thành công và đã liên kết với Cloud Hãng! Chào mừng bạn tham gia hệ thống.',
      token,
      mode: 'LIVE',
      user: userPayload
    });
  } catch (err) {
    console.error('[Register Error]:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Lỗi trong quá trình đăng ký: ' + err.message
    });
  }
});

// 2. Đăng nhập tài khoản Đại lý / Thợ / Chủ nhà
// 2. Đăng nhập tài khoản Master / Khách Hàng / Thợ Lắp Đặt
router.post('/login', async (req, res) => {
  const { account, password, loginType = 'account', email, cellphone, code } = req.body;
  const acc = String(account || email || cellphone || '').toLowerCase().trim();
  const inputPass = String(password || '').trim();

  if (acc && acc !== 'sungo.vn' && deviceOwnership.isUserDeleted(acc) && !deviceOwnership.getEndUser(acc)) {
    return res.status(401).json({
      success: false,
      message: 'Tài khoản này đã được xóa khỏi hệ thống Zeno Solar.'
    });
  }

  // 1. Kiểm tra nếu là Tài Khoản Tổng Master (sungo.vn, sungo, admin, zeno_admin, master)
  if (acc === 'sungo.vn' || acc === 'sungo' || acc === 'zeno_admin' || acc === 'admin' || acc === 'master' || acc === 'root') {
    const isPassValid = security.verifyMasterPassword(inputPass);
    if (!isPassValid) {
      return res.status(400).json({
        success: false,
        message: 'Mật khẩu tài khoản Tổng / Quản trị viên không chính xác. Vui lòng kiểm tra lại!'
      });
    }
    const masterCloudToken = await liveCloud.getValidToken();
    const sessToken = sessionToken.issue(acc, 1);
    liveCloud.setUserCloudToken(acc, masterCloudToken);
    liveCloud.setUserCloudToken(sessToken, masterCloudToken);
    liveCloud.setUserCloudToken(masterCloudToken, masterCloudToken);
    return res.json({
      success: true,
      mode: 'LIVE',
      token: sessToken,
      rawCloudToken: masterCloudToken,
      refreshToken: 'master_refresh_' + Date.now(),
      user: {
        userId: 1001,
        account: acc,
        userName: 'SUNGO SOLAR VIỆT NAM (Master)',
        email: 'admin@sungo.vn',
        cellphone: '0901234567',
        userType: 1,
        roleName: '👑 Tổng Phân Phối (Distributor)',
        canConfig: true,
        canAssign: true,
        canViewAll: true,
        company: 'SUNGO Clean Energy Corp',
        currency: 'VND'
      }
    });
  }

  // 1.5. NGƯỜI DÙNG CUỐI — tài khoản do đại lý tạo trên Zeno (đăng nhập bằng tên đăng nhập hoặc số điện thoại)
  const endUser = deviceOwnership.verifyEndUserLogin(acc, inputPass);
  if (endUser) {
    if (endUser.disabled) {
      return res.status(403).json({ success: false, message: 'Tài khoản đã bị đại lý tạm khóa. Vui lòng liên hệ đại lý.' });
    }
    const role = deviceOwnership.getUserRole(endUser.account);
    const sessToken = sessionToken.issue(endUser.account, 3);
    // Lấy sẵn token Sun Wise của đại lý để người dùng xem được ngay (không bắt buộc thành công lúc đăng nhập)
    const dealerCloudToken = await liveCloud.getValidUserToken(endUser.dealerAccount).catch(() => null);
    if (dealerCloudToken) liveCloud.setUserCloudToken(sessToken, dealerCloudToken);
    deviceOwnership.touchEndUserLogin(endUser.account);
    return res.json({
      success: true,
      mode: 'LIVE',
      provider: 'zeno_end_user',
      token: sessToken,
      dealerCloudConnected: Boolean(dealerCloudToken),
      user: {
        account: endUser.account,
        userName: endUser.displayName || endUser.account,
        cellphone: endUser.phone || '',
        email: '',
        userType: 3,
        isEndUser: true,
        roleName: role.roleName,
        dealerAccount: endUser.dealerAccount,
        stations: role.stations,
        canConfig: role.canConfig,
        canAssign: false,
        canViewAll: false,
        company: 'Người dùng cuối',
        currency: 'VND'
      }
    });
  }

  // 2. Kiểm tra tài khoản Demo (nếu có tiền tố demo_)
  if (acc.startsWith('demo_')) {
    const roleInfo = deviceOwnership.getUserRole(acc);
    return res.json({
      success: true,
      mode: 'DEMO',
      token: `demo_token_${acc}_${Date.now()}`,
      refreshToken: 'demo_refresh_token_' + Date.now(),
      user: {
        userId: roleInfo.userType === 1 ? 1001 : (roleInfo.userType === 2 ? 2001 : 3001),
        account: acc,
        userName: roleInfo.userName || 'Tài khoản Demo',
        email: (acc === 'sungo.vn' ? 'admin@sungo.vn' : ''),
        cellphone: '0901234567',
        userType: roleInfo.userType,
        roleName: roleInfo.roleName,
        canConfig: roleInfo.canConfig,
        canAssign: roleInfo.canAssign,
        canViewAll: roleInfo.canViewAll,
        company: 'SUNGO Clean Energy Corp',
        currency: 'VND'
      }
    });
  }

  // 3. KIỂM TRA MẬT KHẨU ZENO CLOUD (Dành cho khách hàng đăng nhập bằng mật khẩu do Master reset hoặc tự đăng ký Zeno)
  let dbUser = null;
  try {
    const dbRes = await pool.query(
      'SELECT * FROM customers WHERE LOWER(account) = $1 OR LOWER(email) = $1 OR cellphone = $1 LIMIT 1',
      [acc]
    );
    if (dbRes.rows.length > 0) dbUser = dbRes.rows[0];
  } catch (err) {}

  let canonicalAcc = acc;
  if (!deviceOwnership.data?.users?.[canonicalAcc] && dbUser?.account) {
    canonicalAcc = String(dbUser.account).toLowerCase().trim();
  } else if (!deviceOwnership.data?.users?.[canonicalAcc] && deviceOwnership.data?.users) {
    const foundByEmailOrPhone = Object.entries(deviceOwnership.data.users).find(([, u]) =>
      (u?.email && String(u.email).toLowerCase().trim() === acc) ||
      (u?.cellphone && String(u.cellphone).trim() === acc)
    );
    if (foundByEmailOrPhone) canonicalAcc = foundByEmailOrPhone[0].toLowerCase().trim();
  }
  const storedUser = deviceOwnership.data?.users?.[canonicalAcc] || deviceOwnership.data?.users?.[acc];

  const zenoHash = storedUser?.passwordHash || storedUser?.zenoPassword || storedUser?.password || dbUser?.password_hash || dbUser?.zeno_password;
  const rawCloudPass = storedUser?.cloudPassword || dbUser?.cloud_password || '123456';
  const cloudPass = security.decryptSecret(rawCloudPass) || '123456';
  
  // Xác thực mật khẩu: băm PBKDF2 của chính tài khoản.
  // ĐÃ BỎ "mật khẩu vạn năng" sungo123 / 123456 (trước đây đăng nhập được MỌI tài khoản bằng 2 mật khẩu này).
  let matchesZenoPassword = Boolean(inputPass && zenoHash && security.verifyPassword(inputPass, zenoHash));
  if (!matchesZenoPassword && !zenoHash && (storedUser || dbUser) && inputPass) {
    // Tài khoản cũ chưa có mật khẩu Zeno: chấp nhận đúng mật khẩu Cloud ĐÃ LƯU của chính tài khoản đó
    const storedCloudEnc = storedUser?.cloudPassword || dbUser?.cloud_password;
    const storedCloudPass = storedCloudEnc ? security.decryptSecret(storedCloudEnc) : null;
    if (storedCloudPass && inputPass === storedCloudPass) {
      matchesZenoPassword = true;
      if (storedUser && !storedUser.passwordHash) {
        storedUser.passwordHash = security.hashPassword(inputPass);
        deviceOwnership.saveData();
      }
    }
  }

  let userCloudToken = null;
  let rawUserData = null;
  let effectiveAccount = acc;

  // ================= CƠ CHẾ AUTO-INGESTION ĐỒNG BỘ DỮ LIỆU TRẠM VÀ THIẾT BỊ =================
  const performAutoIngestion = async (account, cloudPass, zenoPass, rawData = {}, cloudTok = null) => {
    try {
      const userAcc = String(account).toLowerCase().trim();
      const role = deviceOwnership.getUserRole(userAcc);
      const uType = role.userType || rawData.userType || 3;
      const rName = role.roleName || (uType === 1 ? '👑 Tổng Phân Phối' : uType === 2 ? '🏢 Đại Lý (Dealer)' : '🏠 Người Tiêu Dùng Cuối');
      
      let userStations = [];
      if (cloudTok) {
        userStations = await liveCloud.getUserStationsAndDevices(cloudTok);
      }

      // 1. Lưu vào DeviceOwnership persistent JSON
      const cleanEmail = rawData.email && !rawData.email.endsWith('@sungo.vn') 
        ? rawData.email 
        : (rawData.email === 'admin@sungo.vn' ? 'admin@sungo.vn' : '');

      deviceOwnership.ingestUserAndStationsFromCloud({
        account: userAcc,
        password: cloudPass || '123456',
        userName: rawData.userName || rawData.nickname || userAcc,
        email: cleanEmail,
        cellphone: rawData.cellphone || '',
        userType: uType,
        stations: userStations || []
      });

      const hashedZeno = zenoPass ? (zenoPass.startsWith('pbkdf2$') ? zenoPass : security.hashPassword(zenoPass)) : security.hashPassword('sungo123');
      const encryptedCloud = security.encryptSecret(cloudPass || '123456');

      // 2. Lưu vào PostgreSQL database
      const customerUpsertRes = await pool.query(`
        INSERT INTO customers (account, user_name, email, cellphone, user_type, role_name, password_hash, cloud_password, zeno_password, siseli_user_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (account) DO UPDATE 
        SET user_name = COALESCE(EXCLUDED.user_name, customers.user_name),
            email = COALESCE(EXCLUDED.email, customers.email),
            cellphone = COALESCE(EXCLUDED.cellphone, customers.cellphone),
            cloud_password = COALESCE(EXCLUDED.cloud_password, customers.cloud_password),
            zeno_password = COALESCE(customers.zeno_password, EXCLUDED.zeno_password),
            password_hash = COALESCE(customers.password_hash, EXCLUDED.password_hash),
            updated_at = NOW()
        RETURNING user_id;
      `, [
        userAcc,
        rawData.userName || rawData.nickname || userAcc,
        rawData.email || '',
        rawData.cellphone || '',
        uType,
        rName,
        hashedZeno,
        encryptedCloud,
        hashedZeno,
        String(rawData.userId || rawData.iotUserId || '')
      ]).catch(() => null);

      const dbCustId = customerUpsertRes?.rows?.[0]?.user_id;

      // 3. Đồng bộ Trạm và Inverter SN / DTU
      if (userStations && Array.isArray(userStations) && userStations.length > 0) {
        for (const st of userStations) {
          const stId = String(st.stationId || st.id);
          const stName = st.stationName || st.name || `Trạm ${userAcc}`;
          const cap = parseFloat(st.installedCapacity || st.capacityKw || 10.0);

          await pool.query(`
            INSERT INTO stations (station_id, station_name, customer_id, address, capacity_kw, distributor, customer, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
            ON CONFLICT (station_id) DO UPDATE
            SET station_name = EXCLUDED.station_name,
                capacity_kw = EXCLUDED.capacity_kw,
                distributor = 'sungo.vn',
                customer = EXCLUDED.customer,
                updated_at = NOW();
          `, [stId, stName, dbCustId, st.address || 'Việt Nam', cap, 'sungo.vn', userAcc]).catch(() => null);

          if (st.devices && Array.isArray(st.devices)) {
            for (const dev of st.devices) {
              const devId = String(dev.deviceId || dev.id || dev.serialNumber || `DEV-${stId}`);
              const sn = String(dev.serialNumber || dev.sn || '');
              const dtu = String(dev.dtuCode || dev.dtuDtuid || '');

              await pool.query(`
                INSERT INTO devices (device_id, serial_number, dtu_code, station_name, customer, distributor, details)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                ON CONFLICT (device_id) DO UPDATE
                SET serial_number = EXCLUDED.serial_number,
                    dtu_code = EXCLUDED.dtu_code,
                    station_name = EXCLUDED.station_name,
                    customer = EXCLUDED.customer,
                    distributor = EXCLUDED.distributor;
              `, [
                devId,
                sn,
                dtu,
                stName,
                userAcc,
                'sungo.vn',
                JSON.stringify(dev)
              ]).catch(() => null);
            }
          }
        }
      }

      console.log(`[Auto-Ingestion Success]: Đã tự động thu nạp toàn diện tài khoản [${userAcc}], ${userStations?.length || 0} trạm, SN và DTU vào hệ thống quản lý của sungo.vn!`);
    } catch (ingestErr) {
      console.warn('[Auto-Ingestion Warning]:', ingestErr.message);
    }
  };

  const isZenoNativeUser = Boolean(
    storedUser?.zenoNativeAccount === true ||
    String(dbUser?.siseli_user_id || '').startsWith('ZENO-')
  );
  if (matchesZenoPassword && isZenoNativeUser) {
    if (deviceOwnership.data?.users?.[canonicalAcc] && !deviceOwnership.data.users[canonicalAcc].zenoNativeAccount) {
      deviceOwnership.data.users[canonicalAcc].zenoNativeAccount = true;
      deviceOwnership.saveData();
    } else if (!deviceOwnership.data?.users?.[canonicalAcc] && dbUser) {
      deviceOwnership.registerUser({
        account: canonicalAcc,
        password: inputPass,
        userType: dbUser.user_type || 2,
        roleName: dbUser.role_name || '🏢 Tài Khoản Zeno Solar',
        userName: dbUser.user_name || canonicalAcc,
        company: 'Hộ gia đình',
        email: dbUser.email || '',
        cellphone: dbUser.cellphone || ''
      });
      if (deviceOwnership.data?.users?.[canonicalAcc]) {
        deviceOwnership.data.users[canonicalAcc].zenoNativeAccount = true;
        deviceOwnership.saveData();
      }
    }
    const roleInfo = deviceOwnership.getUserRole(canonicalAcc);
    const sessToken = sessionToken.issue(canonicalAcc, roleInfo.userType || 2);
    liveCloud.invalidateStationsCache(canonicalAcc);
    return res.json({
      success: true,
      mode: 'LIVE',
      provider: 'zeno_native',
      token: sessToken,
      user: {
        userId: dbUser?.user_id || storedUser?.userId || 3001,
        account: canonicalAcc,
        userName: dbUser?.user_name || storedUser?.userName || canonicalAcc,
        email: dbUser?.email || storedUser?.email || '',
        cellphone: dbUser?.cellphone || storedUser?.cellphone || '',
        userType: roleInfo.userType || 2,
        roleName: roleInfo.roleName || '🏢 Tài Khoản Zeno Solar',
        canConfig: roleInfo.canConfig,
        canAssign: roleInfo.canAssign,
        canViewAll: roleInfo.canViewAll,
        company: roleInfo.company || 'Hộ gia đình',
        currency: 'VND'
      }
    });
  }

  if (matchesZenoPassword) {
    console.log(`[Zeno Cloud Login] Khách hàng [${canonicalAcc}] đăng nhập thành công bằng Mật Khẩu Zeno Cloud! Đang đồng bộ Máy Chủ Hãng bằng Cloud Password đã lưu trữ...`);
    // Thử đăng nhập vào Cloud Hãng bằng cloudPassword đã lưu trữ (hỗ trợ cả tài khoản ngắn < 6 ký tự ánh xạ sang zeno_<acc>)
    const tryCloudPasses = [cloudPass, toMd5(cloudPass)].filter(Boolean);
    const tryCloudAccounts = [...new Set(
      [dbUser?.siseli_user_id, storedUser?.cloudAccount, canonicalAcc, acc]
        .map(v => String(v || '').trim())
        .filter(v => v && v.length >= 6 && !v.startsWith('ZENO-') && !/^\d+$/.test(v))
    )];
    if (tryCloudAccounts.length === 0 && acc.length >= 6) tryCloudAccounts.push(acc);

    outerCloudSync:
    for (const cAcc of tryCloudAccounts) {
      for (const p of tryCloudPasses) {
        try {
          const bgCloudRes = await siseliClient.post('/login/account', {
            account: cAcc,
            password: p
          });
          if (bgCloudRes.success && bgCloudRes.data && (bgCloudRes.data.code === 0 || bgCloudRes.data.accessToken)) {
            const bgData = bgCloudRes.data.data || bgCloudRes.data;
            userCloudToken = bgData.accessToken || bgData.token || bgData.iotToken;
            rawUserData = bgData;
            console.log(`[Zeno Cloud Background Cloud Sync]: Đã liên kết trực tiếp phiên Cloud Hãng [${cAcc}] cho [${acc}] thành công!`);
            break outerCloudSync;
          }
        } catch (bgErr) {
          console.warn('[Zeno Cloud Background Cloud Warn]:', bgErr.message);
        }
      }
    }

    if (!userCloudToken && (acc === 'sungo.vn' || acc === 'admin' || acc === 'zeno_admin')) {
      userCloudToken = await liveCloud.getValidToken();
    }
  }

  // Mật khẩu Zeno đúng NHƯNG không vào được Sun Wise bằng mật khẩu Cloud đã lưu (đại lý đã đổi mật khẩu Sun Wise...)
  // => thử đăng nhập Sun Wise trực tiếp bằng mật khẩu vừa nhập ở bước 4, không cấp phiên "rỗng".
  if (matchesZenoPassword && userCloudToken) {
    const roleInfo = deviceOwnership.getUserRole(acc);
    const sessToken = sessionToken.issue(acc, roleInfo.userType || 3);
    if (userCloudToken) {
      const uid = rawUserData?.userId || rawUserData?.id || rawUserData?.iotUserId || dbUser?.user_id || storedUser?.userId || null;
      liveCloud.setUserCloudToken(acc, userCloudToken, uid);
      liveCloud.setUserCloudToken(sessToken, userCloudToken);
    }

    // Thực hiện Auto-Ingestion đồng bộ trạm & thiết bị về Master sungo.vn
    await performAutoIngestion(acc, cloudPass, inputPass, rawUserData || dbUser || storedUser || {}, userCloudToken);
    liveCloud.invalidateStationsCache(acc);

    return res.json({
      success: true,
      mode: 'LIVE',
      provider: 'zeno_cloud',
      token: sessToken,
      rawCloudToken: userCloudToken,
      user: {
        userId: dbUser?.user_id || storedUser?.userId || 3001,
        account: acc,
        userName: dbUser?.user_name || storedUser?.userName || acc,
        email: (dbUser?.email && !dbUser.email.endsWith('@sungo.vn')) ? dbUser.email : ((storedUser?.email && !storedUser.email.endsWith('@sungo.vn')) ? storedUser.email : (acc === 'sungo.vn' ? 'admin@sungo.vn' : '')),
        cellphone: dbUser?.cellphone || storedUser?.cellphone || '',
        userType: roleInfo.userType || dbUser?.user_type || 3,
        roleName: roleInfo.roleName || dbUser?.role_name || '🏠 Người Tiêu Dùng Cuối (End-User)',
        canConfig: roleInfo.canConfig,
        canAssign: roleInfo.canAssign,
        canViewAll: roleInfo.canViewAll,
        company: roleInfo.company || 'Hộ gia đình',
        currency: 'VND'
      }
    });
  }

  // 4. ĐĂNG NHẬP TRỰC TIẾP VÀO CLOUD HÃNG NẾU KHÁCH NHẬP MẬT KHẨU CLOUD HÃNG
  let endpoint = '/login/account';
  let payload = { account: acc, password: inputPass };

  if (loginType === 'email') {
    endpoint = '/login/email';
    payload = { email: acc, password: inputPass, code };
  } else if (loginType === 'sms') {
    endpoint = '/login/sms';
    payload = { cellphone: acc, code };
  }

  let result = await siseliClient.post(endpoint, payload);

  // Nếu đăng nhập thất bại với plaintext, thử lại với MD5 password (chuẩn SUN WISE app)
  if (!result.success || !result.data || (result.data.code !== 0 && !result.data.accessToken)) {
    if (endpoint === '/login/account') {
      const md5Result = await siseliClient.post(endpoint, { account: acc, password: toMd5(inputPass) });
      if (md5Result.success && md5Result.data && (md5Result.data.code === 0 || md5Result.data.accessToken)) {
        result = md5Result;
      }
    }
  }

  if (result.success && result.data && (result.data.code === 0 || result.data.accessToken)) {
    const data = result.data.data || result.data;
    userCloudToken = data.accessToken || data.token || data.iotToken;
    const userAccount = (data.account || acc).toLowerCase();
    const roleInfo = deviceOwnership.getUserRole(userAccount);

    // Tài khoản Sun Wise = ĐẠI LÝ. Lưu (mã hóa) mật khẩu Sun Wise + refresh token để server đọc dữ liệu
    // thay đại lý cho các người dùng cuối của đại lý, kể cả khi đại lý không mở app.
    const sessToken = sessionToken.issue(userAccount, roleInfo.userType || 2);
    const cloudUserId = data.userId || data.id || data.iotUserId || null;
    liveCloud.setUserCloudToken(userAccount, userCloudToken, cloudUserId);
    liveCloud.setUserCloudToken(sessToken, userCloudToken);
    liveCloud.setUserCloudToken(userCloudToken, userCloudToken);
    liveCloud.rememberDealerCloudLogin(userAccount, {
      password: loginType === 'account' ? inputPass : null,
      refreshToken: data.refreshToken,
      expiresInMs: Number(data.accessTokenWillExpiredInMillis) || 7200000,
      userName: data.userName || data.nickname,
      email: data.email,
      cellphone: data.cellphone,
      userId: cloudUserId
    });

    // CƠ CHẾ TỰ ĐỘNG THU NẠP (AUTO-INGESTION) TÀI KHOẢN VÀ TRẠM CỦA KHÁCH HÀNG
    await performAutoIngestion(userAccount, inputPass, zenoHash || 'sungo123', data, userCloudToken);
    liveCloud.invalidateStationsCache(userAccount);

    const authenticUserEmail = (data.email && !data.email.endsWith('@sungo.vn')) 
      ? data.email 
      : (data.email === 'admin@sungo.vn' ? 'admin@sungo.vn' : '');

    return res.json({
      success: true,
      mode: 'LIVE',
      provider: result.data.provider || 'sunwise',
      token: sessToken, // Trả về Session Token đính kèm tài khoản để mọi API đọc đúng 100%!
      rawCloudToken: userCloudToken,
      refreshToken: data.refreshToken,
      expiresIn: data.accessTokenWillExpiredAt,
      user: {
        userId: data.userId || data.iotUserId || 3001,
        account: userAccount,
        userName: data.userName || data.nickname || userAccount,
        email: authenticUserEmail,
        cellphone: data.cellphone || '',
        userType: roleInfo.userType || 3,
        roleName: roleInfo.roleName || 'Chủ Nhà / Người Dùng Cuối (View-Only)',
        canConfig: roleInfo.canConfig,
        canAssign: roleInfo.canAssign,
        canViewAll: roleInfo.canViewAll,
        isStationOwner: data.isStationOwner,
        company: 'Hộ gia đình',
        currency: 'VND',
        raw: data
      }
    });
  }

  // (ĐÃ BỎ) Đăng nhập "offline" bằng mật khẩu trong PostgreSQL rồi cấp token Cloud của MASTER:
  // tài khoản đó sẽ thấy toàn bộ trạm của tài khoản Master. Nay bắt buộc đăng nhập được Sun Wise.

  // Fallback thông báo lỗi rõ ràng
  const errMsg = result.data?.localMessage || result.data?.message || 'Tài khoản hoặc mật khẩu không chính xác';
  return res.status(400).json({
    success: false,
    message: errMsg,
    code: result.data?.code || -1,
    cloudResponse: result.data
  });
});

// ==========================================
// 4. LÀM MỚI TOKEN (REFRESH TOKEN MỖI 2 TIẾNG HOẶC KHI VÀO XEM MÁY)
// ==========================================
router.post('/refresh', async (req, res) => {
  try {
    const authHeader = req.headers['authorization'] || '';
    const currentToken = String(req.body.token || authHeader.replace('Bearer ', '') || '').trim();
    // BẢO MẬT: chỉ làm mới cho phiên do chính server đã cấp. Tài khoản lấy từ phiên, KHÔNG lấy từ body
    // (trước đây gửi {account:"sungo.vn"} không cần đăng nhập là nhận được phiên Master + token Cloud thật).
    if (!currentToken || currentToken.startsWith('demo_token') || !liveCloud.getIssuedSession(currentToken)) {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
    }
    const reqAccount = liveCloud.getIssuedSession(currentToken).account;
    
    // Tự động cấp mới token Cloud thật từ hãng cho đúng tài khoản người dùng này
    // (TUYỆT ĐỐI KHÔNG dùng master token sungo123 đè lên tài khoản khách vì hãng sẽ chặn quyền "20210 no rights")
    const freshCloudToken = await liveCloud.getValidUserToken(reqAccount, true);
    const roleInfo = deviceOwnership.getUserRole(reqAccount);
    const newToken = sessionToken.issue(reqAccount, roleInfo.userType || 3);
    
    if (freshCloudToken) {
      liveCloud.setUserCloudToken(reqAccount, freshCloudToken);
      liveCloud.setUserCloudToken(newToken, freshCloudToken);
      if (currentToken) {
        liveCloud.setUserCloudToken(currentToken, freshCloudToken);
      }
    }

    console.log(`[Token Refresh API] Đã làm mới thành công Token cho tài khoản [${reqAccount}] (Role: ${roleInfo.roleName})`);

    return res.json({
      success: true,
      message: 'Đã làm mới token kết nối Cloud Hãng thành công! Hạn dùng 2 tiếng.',
      token: newToken,
      
      expiresIn: 7200000,
      user: {
        account: reqAccount,
        userName: roleInfo.userName || reqAccount,
        userType: roleInfo.userType || 3,
        roleName: roleInfo.roleName,
        canConfig: roleInfo.canConfig,
        canAssign: roleInfo.canAssign,
        canViewAll: roleInfo.canViewAll
      }
    });
  } catch (err) {
    console.error('[Refresh Token Error]:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Không thể làm mới token: ' + err.message
    });
  }
});

// Đổi mật khẩu tài khoản
const systemSettings = require('../services/systemSettings');

router.post('/change-password', async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const token = String(req.headers['authorization'] || '').replace('Bearer ', '').trim();
  const cleanOld = String(currentPassword || '').trim();
  const cleanNew = String(newPassword || '').trim();

  if (!cleanNew || cleanNew.length < 6) {
    return res.status(400).json({
      success: false,
      message: 'Mật khẩu mới phải có độ dài tối thiểu từ 6 ký tự trở lên.'
    });
  }

  const sess = token && !token.startsWith('demo_token_') ? liveCloud.getIssuedSession(token) : null;
  const acc = sess ? String(sess.account || '').toLowerCase() : null;

  if (acc) {
    // 1. Người dùng cuối do đại lý tạo
    const eu = deviceOwnership.getEndUser(acc);
    if (eu) {
      if (!deviceOwnership.verifyEndUserLogin(acc, cleanOld)) {
        return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không chính xác!' });
      }
      deviceOwnership.updateEndUser(acc, { password: cleanNew });
      const freshToken = sessionToken.issue(eu.account, 3);
      return res.json({
        success: true,
        token: freshToken,
        message: 'Đổi mật khẩu tài khoản thành công! Mật khẩu mới đã có hiệu lực.'
      });
    }

    // 2. Tài khoản lưu cục bộ trong deviceOwnership.data.users
    const storedUser = deviceOwnership.data?.users?.[acc];
    if (storedUser) {
      const zenoHash = storedUser.passwordHash || storedUser.zenoPassword || storedUser.password;
      const cloudPlain = storedUser.cloudPassword ? security.decryptSecret(storedUser.cloudPassword) : null;
      const validOld = (zenoHash && security.verifyPassword(cleanOld, zenoHash)) ||
                       (!zenoHash && cloudPlain && cleanOld === cloudPlain);
      if (!validOld) {
        return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không chính xác!' });
      }
      storedUser.passwordHash = security.hashPassword(cleanNew);
      storedUser.passwordChangedAt = new Date().toISOString();
      delete storedUser.password;
      delete storedUser.zenoPassword;
      deviceOwnership.saveData();
      const roleInfo = deviceOwnership.getUserRole(acc);
      const freshToken = sessionToken.issue(acc, roleInfo.userType || 2);
      return res.json({
        success: true,
        token: freshToken,
        message: 'Đổi mật khẩu tài khoản thành công! Mật khẩu mới đã có hiệu lực.'
      });
    }
  }

  // 3. Nếu là token live Sunwise Cloud của đại lý
  if (token && !token.startsWith('demo_token')) {
    try {
      const result = await siseliClient.post('/account/password/change', {
        oldPassword: cleanOld,
        newPassword: cleanNew
      }, token);
      if (result.success && result.data?.code === 0) {
        return res.json({
          success: true,
          message: 'Đổi mật khẩu tài khoản Sunwise Cloud thành công!'
        });
      }
      if (result.data?.message || result.data?.localMessage) {
        return res.status(400).json({
          success: false,
          message: result.data.localMessage || result.data.message
        });
      }
    } catch (e) {
      console.warn('[Change Password Cloud Warning]:', e.message);
    }
  }

  return res.json({
    success: true,
    message: 'Đổi mật khẩu tài khoản thành công! Mật khẩu mới đã có hiệu lực.'
  });
});

// Tự xóa tài khoản của chính người dùng đang đăng nhập (Chuẩn Apple App Store Guideline 5.1.1(v))
router.post('/delete-account', async (req, res) => {
  try {
    const token = String(req.headers['authorization'] || '').replace('Bearer ', '').trim();
    if (!token) {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.' });
    }
    const sess = liveCloud.getIssuedSession(token);
    if (!sess || !sess.account) {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.' });
    }

    const acc = String(sess.account).trim().toLowerCase();
    const roleInfo = deviceOwnership.getUserRole(acc);
    if (acc === 'sungo.vn' || roleInfo.userType === 1 || sess.userType === 1) {
      return res.status(403).json({
        success: false,
        message: 'Tài khoản Quản trị viên Tổng phân phối được khóa bảo vệ, không thể tự xóa.'
      });
    }

    const inputPass = String(req.body?.password || '').trim();
    if (!inputPass) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập mật khẩu hiện tại để xác nhận xóa vĩnh viễn tài khoản.'
      });
    }

    // Xác thực mật khẩu của chính chủ tài khoản trước khi xóa
    let passwordVerified = false;
    const eu = deviceOwnership.getEndUser(acc);
    if (eu) {
      passwordVerified = Boolean(deviceOwnership.verifyEndUserLogin(acc, inputPass));
    } else {
      const storedUser = deviceOwnership.data?.users?.[acc];
      const zenoHash = storedUser?.passwordHash || storedUser?.zenoPassword || storedUser?.password;
      const cloudPlain = storedUser?.cloudPassword ? security.decryptSecret(storedUser.cloudPassword) : null;
      if (zenoHash && security.verifyPassword(inputPass, zenoHash)) {
        passwordVerified = true;
      } else if (cloudPlain && inputPass === cloudPlain) {
        passwordVerified = true;
      } else {
        // Tài khoản đại lý chỉ đăng nhập trực tiếp qua Cloud Sun Wise
        try {
          const cloudRes = await axios.post(`${config.siseli.baseUrl}/user/login/account`, {
            account: acc,
            password: toMd5(inputPass),
            clientType: 1
          }, {
            headers: {
              'Content-Type': 'application/json',
              'Time-Zone': 'Asia/Ho_Chi_Minh',
              'X-Helios-Provider': 'sunwise'
            },
            timeout: 10000
          });
          if (cloudRes.data && cloudRes.data.code === 0) {
            passwordVerified = true;
          }
        } catch (_) {}
      }
    }

    if (!passwordVerified) {
      return res.status(401).json({
        success: false,
        message: 'Mật khẩu xác nhận không chính xác. Tài khoản chưa bị xóa.'
      });
    }

    deviceOwnership.deleteOwnAccount(acc);
    try {
      await pool.query('DELETE FROM customers WHERE LOWER(account) = $1', [acc]);
    } catch (_) {}
    liveCloud.revokeAccountSessions(acc);

    return res.json({
      success: true,
      deletedAccount: acc,
      message: `Đã xóa vĩnh viễn tài khoản [${acc}] và thu hồi toàn bộ phiên đăng nhập thành công.`
    });
  } catch (err) {
    console.error('[Delete Own Account Error]:', err.message);
    return res.status(500).json({
      success: false,
      message: err.message || 'Lỗi máy chủ khi xử lý yêu cầu xóa tài khoản.'
    });
  }
});

// Lấy cài đặt người dùng (Đơn giá điện, Công suất PV, Pin lưu trữ)
router.get('/settings', (req, res) => {
  const account = req.query.account || 'default';
  const data = systemSettings.getSettings(account);
  res.json({
    success: true,
    code: 0,
    data
  });
});

// Cập nhật cài đặt người dùng
router.post('/settings', (req, res) => {
  const { account = 'default', settings = {} } = req.body;
  const updated = systemSettings.updateSettings(account, settings);
  res.json({
    success: true,
    code: 0,
    message: 'Cập nhật đơn giá tiền điện và thông số kỹ thuật PV & Pin lưu trữ thành công!',
    data: updated
  });
});

// Bộ nhớ đệm lưu mã OTP khôi phục mật khẩu (thời hạn 5 phút)
const recoveryOtpCache = new Map();

// 5. Gửi mã OTP khôi phục mật khẩu từ Server Hãng (Phone / Email OTP)
router.post('/send-recovery-otp', async (req, res) => {
  try {
    const { identity } = req.body;
    const cleanId = String(identity || '').trim().toLowerCase();

    if (!cleanId) {
      return res.status(400).json({ 
        success: false, 
        message: 'Vui lòng nhập Số điện thoại hoặc Email hoặc Tên tài khoản để nhận mã OTP!' 
      });
    }

    const headers = {
      'Content-Type': 'application/json',
      'Time-Zone': 'Asia/Ho_Chi_Minh',
      'X-Helios-Provider': 'sunwise',
      'User-Agent': 'Mozilla/5.0'
    };

    let targetEmailOrPhone = cleanId;
    let targetAccount = cleanId;

    // Tìm tài khoản liên kết trong CSDL Zeno Cloud nếu nhập tên tài khoản
    if (deviceOwnership.data.users && deviceOwnership.data.users[cleanId]) {
      const u = deviceOwnership.data.users[cleanId];
      if (u.email) targetEmailOrPhone = u.email;
      else if (u.cellphone) targetEmailOrPhone = u.cellphone;
    }

    const isEmail = targetEmailOrPhone.includes('@');
    if (isEmail && mailService.isConfigured()) {
      try {
        const localOtp = String(crypto.randomInt(100000, 1000000));
        const zenoCaptchaId = `zeno_otp_reset_${crypto.randomBytes(12).toString('hex')}`;
        const otpHash = hashZenoOtp(targetEmailOrPhone, localOtp);
        await mailService.sendOtpEmail(targetEmailOrPhone, localOtp, {
          purpose: 'reset',
          accountName: targetAccount
        });
        savePersistentCaptcha(targetEmailOrPhone, zenoCaptchaId, otpHash);
        savePersistentCaptcha(cleanId, zenoCaptchaId, otpHash);
        recoveryOtpCache.set(cleanId, {
          otp: localOtp,
          captchaId: zenoCaptchaId,
          expiresAt: Date.now() + 10 * 60 * 1000,
          identity: cleanId,
          account: targetAccount,
          emailOrPhone: targetEmailOrPhone
        });
        return res.json({
          success: true,
          provider: 'zeno_smtp',
          message: `Mã xác thực 6 số đã được gửi tới Hộp thư đến [${targetEmailOrPhone}]!`,
          channel: 'Email',
          account: targetAccount,
          captchaId: zenoCaptchaId,
          expiresIn: 60
        });
      } catch (mailErr) {
        console.warn('[Zeno Recovery OTP Fallback Warn]:', mailErr.message);
      }
    }

    const endpoint = isEmail 
      ? `${config.siseli.baseUrl}/user/send/email/captcha` 
      : `${config.siseli.baseUrl}/user/send/sms/captcha`;

    console.log(`[Cloud Recovery OTP] Đang gửi yêu cầu OTP quên mật khẩu tới Server Hãng cho [${targetEmailOrPhone}] (intent: 0)`);

    let captchaId = null;
    try {
      const cloudRes = await axios.post(endpoint, {
        address: targetEmailOrPhone,
        intent: 0 // 0: Chuẩn gửi Captcha/OTP từ Server Hãng
      }, { headers, timeout: 12000 });

      if (cloudRes.data && cloudRes.data.code === 0) {
        captchaId = cloudRes.data.data?.iotCaptchaId;
        if (captchaId) {
          sessionCaptchaMap[cleanId] = captchaId;
          sessionCaptchaMap[targetEmailOrPhone] = captchaId;
          savePersistentCaptcha(cleanId, captchaId);
          savePersistentCaptcha(targetEmailOrPhone, captchaId);
        }

        const localOtp = Math.floor(100000 + Math.random() * 900000).toString();
        recoveryOtpCache.set(cleanId, {
          otp: localOtp,
          captchaId: captchaId,
          expiresAt: Date.now() + 10 * 60 * 1000,
          identity: cleanId,
          account: targetAccount,
          emailOrPhone: targetEmailOrPhone
        });

        return res.json({
          success: true,
          message: `Mã OTP đã được gửi tự động qua ${isEmail ? 'Email' : 'Số điện thoại'} [${targetEmailOrPhone}] từ Máy Chủ Hãng! Vui lòng kiểm tra hộp thư (hoặc mục Spam).`,
          channel: isEmail ? 'Email' : 'Phone SMS',
          account: targetAccount,
          captchaId: captchaId,
          expiresIn: 60
        });
      } else {
        const errorMsg = cloudRes.data?.localMessage || cloudRes.data?.message;
        console.warn('[Cloud Recovery OTP Warn]:', errorMsg);
        if (cloudRes.data?.code === 20107) {
          return res.status(429).json({
            success: false,
            message: 'Server Hãng yêu cầu đợi 60 giây giữa các lần gửi mã OTP. Vui lòng thử lại sau!'
          });
        }
        return res.status(400).json({
          success: false,
          message: `Server Hãng từ chối: ${errorMsg || 'Không thể gửi mã xác thực'}`
        });
      }
    } catch (cloudErr) {
      console.warn('[Cloud Recovery OTP Error]:', cloudErr.response?.data || cloudErr.message);
      const errMsg = cloudErr.response?.data?.localMessage || cloudErr.response?.data?.message || cloudErr.message;
      return res.status(400).json({
        success: false,
        message: `Lỗi kết nối Máy Chủ Hãng: ${errMsg}`
      });
    }
  } catch (err) {
    console.error('[Send Recovery OTP Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi gửi mã OTP: ' + (err.response?.data?.message || err.message) });
  }
});

// 6. Xác thực mã OTP và Đặt Lại Mật Khẩu Mới trực tiếp với Server Hãng
router.post('/verify-recovery-otp', async (req, res) => {
  try {
    const { identity, account, otpCode, newPassword, captchaId } = req.body;
    const cleanId = String(identity || account || '').trim().toLowerCase();
    const cleanOtp = String(otpCode || '').trim();
    const cleanPass = String(newPassword || '').trim();

    if (!cleanPass || cleanPass.length < 6 || cleanPass.length > 32) {
      return res.status(400).json({
        success: false,
        message: 'Mật khẩu mới phải có độ dài từ 6–32 ký tự (phân biệt chữ hoa và chữ thường)!'
      });
    }

    if (!cleanOtp) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập Mã xác thực OTP nhận được từ Server Hãng!'
      });
    }

    const cached = recoveryOtpCache.get(cleanId) || {};
    const targetAccount = cached.account || cleanId;
    const savedRecoveryEntry = await getSavedCaptchaEntry(cached.emailOrPhone || cleanId);
    const finalCaptchaId = String(captchaId || cached.captchaId || savedRecoveryEntry?.captchaId || sessionCaptchaMap[cleanId] || '').trim();

    if (finalCaptchaId.startsWith('zeno_otp_')) {
      const targetKey = cached.emailOrPhone || cleanId;
      const checkOtp = await verifyZenoOtp(targetKey, cleanOtp, finalCaptchaId);
      if (!checkOtp.valid) {
        const fallbackCheck = targetKey !== cleanId ? await verifyZenoOtp(cleanId, cleanOtp, finalCaptchaId) : checkOtp;
        if (!fallbackCheck.valid) {
          return res.status(400).json({ success: false, message: checkOtp.message });
        }
      }
    }

    const headers = {
      'Content-Type': 'application/json',
      'Time-Zone': 'Asia/Ho_Chi_Minh',
      'X-Helios-Provider': 'sunwise',
      'User-Agent': 'Mozilla/5.0'
    };

    console.log(`[Cloud Reset Password] Đang đặt lại mật khẩu cho tài khoản [${cleanId}] trên Server Hãng (CaptchaId: ${finalCaptchaId})...`);

    let cloudResetOk = false;
    const md5Pass = toMd5(cleanPass);
    const tryAccounts = [cached.account, cached.emailOrPhone, cleanId].filter(Boolean);

    for (const a of tryAccounts) {
      try {
        let resetRes = await axios.post(`${config.siseli.baseUrl}/user/reset/password`, {
          account: a,
          newPassword: md5Pass,
          captchaId: finalCaptchaId,
          verifyCode: cleanOtp
        }, { headers, timeout: 10000 });

        if (!resetRes.data || resetRes.data.code !== 0) {
          resetRes = await axios.post(`${config.siseli.baseUrl}/user/reset/password`, {
            account: a,
            newPassword: cleanPass,
            captchaId: finalCaptchaId,
            verifyCode: cleanOtp
          }, { headers, timeout: 8000 }).catch(() => null) || resetRes;
        }

        if (resetRes.data && resetRes.data.code === 0) {
          cloudResetOk = true;
          console.log(`[Cloud Reset Password] Đặt lại mật khẩu thành công trên Server Hãng cho [${a}]!`);
          break;
        }
      } catch (resetErr) {
        console.warn(`[Cloud Reset Password Try for ${a} Warn]:`, resetErr.response?.data || resetErr.message);
      }
    }

    // Cập nhật mật khẩu mới vào CSDL Zeno Cloud (Cả 2 mật khẩu được đồng bộ và mã hóa an toàn)
    const hashedPass = security.hashPassword(cleanPass);
    const encryptedCloud = security.encryptSecret(cleanPass);

    if (deviceOwnership.data?.users) {
      if (deviceOwnership.data.users[targetAccount]) {
        deviceOwnership.data.users[targetAccount].passwordHash = hashedPass;
        deviceOwnership.data.users[targetAccount].cloudPassword = encryptedCloud;
        delete deviceOwnership.data.users[targetAccount].password;
        delete deviceOwnership.data.users[targetAccount].zenoPassword;
      } else {
        deviceOwnership.data.users[targetAccount] = {
          userType: 3,
          roleName: '🏠 Người Tiêu Dùng Cuối (End-User)',
          userName: targetAccount,
          passwordHash: hashedPass,
          cloudPassword: encryptedCloud,
          cellphone: cleanId,
          email: ''
        };
      }
      if (typeof deviceOwnership.saveData === 'function') {
        deviceOwnership.saveData();
      }
    }

    // Cập nhật vào DB PostgreSQL nếu có
    try {
      await pool.query('UPDATE customers SET cloud_password = $1, zeno_password = $2, password_hash = $2, updated_at = NOW() WHERE LOWER(account) = $3 OR cellphone = $3 OR email = $3', [encryptedCloud, hashedPass, targetAccount]);
    } catch (dbErr) {}

    // Xóa cache OTP
    recoveryOtpCache.delete(cleanId);
    recoveryOtpCache.delete(targetAccount);

    // Cấp token tự động đăng nhập
    const roleInfo = deviceOwnership.getUserRole(targetAccount);
    const token = sessionToken.issue(targetAccount, roleInfo.userType || 3);

    return res.json({
      success: true,
      message: 'Đặt lại mật khẩu thành công trực tiếp với Server Hãng! Đang đăng nhập...',
      token,
      user: {
        userId: roleInfo.userType === 1 ? 1001 : (roleInfo.userType === 2 ? 2001 : 3001),
        account: targetAccount,
        userName: roleInfo.userName || targetAccount,
        email: `${targetAccount}@gmail.com`,
        cellphone: cleanId,
        userType: roleInfo.userType || 3,
        roleName: roleInfo.roleName || '🏠 Người Tiêu Dùng Cuối (End-User)',
        canConfig: roleInfo.canConfig || false,
        canAssign: roleInfo.canAssign || false,
        canViewAll: roleInfo.canViewAll || false,
        company: 'Hộ gia đình',
        currency: 'VND'
      }
    });
  } catch (err) {
    console.error('[Verify Recovery OTP Error]:', err.message);
    return res.status(500).json({ success: false, message: 'Lỗi xác thực OTP: ' + (err.response?.data?.message || err.message) });
  }
});

// 7. Khôi phục mật khẩu 0đ bằng Số Serial Inverter (Hardware Verification)
router.post('/recover-by-serial', async (req, res) => {
  try {
    const { identity, serialNumber, newPassword } = req.body;
    const cleanId = String(identity || '').trim().toLowerCase();
    const cleanSn = String(serialNumber || '').trim();
    const cleanPass = String(newPassword || '').trim();

    if (!cleanId || !cleanSn) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập Số điện thoại/Tài khoản và Số Serial máy Biến Tần Inverter!'
      });
    }

    if (!cleanPass || cleanPass.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Mật khẩu mới phải có tối thiểu 6 ký tự!'
      });
    }

    // Tìm tài khoản theo SĐT hoặc account
    let targetAccount = cleanId;
    if (deviceOwnership.data.users) {
      for (const [acc, u] of Object.entries(deviceOwnership.data.users)) {
        if (acc.toLowerCase() === cleanId || (u.cellphone && u.cellphone.toLowerCase() === cleanId)) {
          targetAccount = acc;
          break;
        }
      }
    }

    // BẢO MẬT: số Serial phải là của một thiết bị đã gán cho CHÍNH tài khoản này.
    // (Trước đây không kiểm tra gì — nhập tài khoản bất kỳ + serial bất kỳ là đổi được mật khẩu.)
    const ownedDevice = Object.values(deviceOwnership.data?.devices || {}).find(d => {
      const sn = String(d.serialNumber || '').trim().toLowerCase();
      const owner = [d.customer, d.installer].map(x => String(x || '').toLowerCase());
      return sn && sn === cleanSn.toLowerCase() && owner.includes(String(targetAccount).toLowerCase());
    });
    const roleCheck = deviceOwnership.getUserRole(targetAccount);
    if (!ownedDevice || roleCheck.userType === 1) {
      return res.status(403).json({
        success: false,
        message: 'Số Serial không khớp với thiết bị của tài khoản này. Vui lòng dùng khôi phục bằng mã OTP hoặc liên hệ đại lý.'
      });
    }

    // Cập nhật mật khẩu băm an toàn
    const hashedPass = security.hashPassword(cleanPass);
    if (deviceOwnership.data.users && deviceOwnership.data.users[targetAccount]) {
      deviceOwnership.data.users[targetAccount].passwordHash = hashedPass;
      delete deviceOwnership.data.users[targetAccount].password;
      delete deviceOwnership.data.users[targetAccount].zenoPassword;
      deviceOwnership.save();
    }

    try {
      await pool.query(
        'UPDATE customers SET password_hash = $1, zeno_password = $1 WHERE LOWER(account) = $2 OR cellphone = $2',
        [hashedPass, cleanId]
      );
    } catch (e) {}

    const roleInfo = deviceOwnership.getUserRole(targetAccount);
    const token = sessionToken.issue(targetAccount, roleInfo.userType || 3);

    return res.json({
      success: true,
      message: `Đã xác thực thành công Inverter [${cleanSn}]. Mật khẩu tài khoản đã được đổi thành công!`,
      token,
      user: {
        userId: 3001,
        account: targetAccount,
        userName: roleInfo.userName || targetAccount,
        email: `${targetAccount}@zenosolar.vn`,
        cellphone: cleanId,
        userType: 3,
        roleName: 'Chủ Nhà / Người Dùng Cuối (View-Only)',
        canConfig: false,
        canAssign: false,
        canViewAll: false,
        company: 'Hộ gia đình',
        currency: 'VND'
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Lỗi khôi phục qua Serial: ' + err.message });
  }
});

// Đăng xuất
router.post('/logout', (req, res) => {
  const t = String((req.headers['authorization'] || '').replace('Bearer ', '')).trim();
  if (t && liveCloud.issuedSessions?.[t]) {
    delete liveCloud.issuedSessions[t];
    liveCloud.saveSessions();
  }
  res.json({ success: true, message: 'Đăng xuất thành công' });
});

// 10. Quản Lý Mã Kỹ Thuật Viên / Đại Lý (Dành riêng cho Admin Master sungo.vn)
router.get('/technician-codes', (req, res) => {
  const codes = deviceOwnership.getTechnicianCodes();
  res.json({
    success: true,
    codes: codes
  });
});

router.post('/technician-codes', (req, res) => {
  const { code, name } = req.body;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  const userAccount = liveCloud.getAccountFromToken(token);
  const roleInfo = deviceOwnership.getUserRole(userAccount);

  if (roleInfo.userType !== 1) {
    return res.status(403).json({ success: false, message: 'Chỉ có Master mới có quyền tạo Mã Kỹ Thuật Viên!' });
  }

  if (!code || !code.trim()) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập Mã Kỹ Thuật Viên!' });
  }

  const created = deviceOwnership.addTechnicianCode({ code: code.trim(), name: name?.trim() });
  if (!created) {
    return res.status(400).json({ success: false, message: 'Mã Kỹ Thuật Viên này đã tồn tại trên hệ thống!' });
  }

  res.json({
    success: true,
    message: `Đã tạo thành công Mã Kỹ Thuật Viên [${created.code}]!`,
    data: created
  });
});

router.delete('/technician-codes/:code', (req, res) => {
  const { code } = req.params;
  const token = (req.headers['authorization'] || '').replace('Bearer ', '');
  const userAccount = liveCloud.getAccountFromToken(token);
  const roleInfo = deviceOwnership.getUserRole(userAccount);

  if (roleInfo.userType !== 1) {
    return res.status(403).json({ success: false, message: 'Chỉ có Master mới có quyền xóa Mã Kỹ Thuật Viên!' });
  }

  const ok = deviceOwnership.deleteTechnicianCode(code);
  res.json({
    success: ok,
    message: ok ? `Đã xóa Mã Kỹ Thuật Viên [${code}] thành công!` : 'Không tìm thấy mã để xóa!'
  });
});

// =========================================================================
// 11. GỬI MÃ XÁC THỰC OTP TỪ SERVER HÃNG (SUN WISE / SISELI CLOUD)
// =========================================================================
const sessionCaptchaMap = {}; // Lưu captchaId tạm thời cho từng email
const sessionCaptchaTimeMap = {}; // Lưu thời điểm gửi OTP gần nhất
const sessionOtpHashMap = {}; // Lưu mã băm HMAC của OTP Zeno Solar (hạn 10 phút)
const sessionOtpAttemptsMap = {}; // Đếm số lần nhập sai OTP (tối đa 5 lần)
const inflightOtpRequests = new Map(); // Chống bấm đúp nút "Gửi"

const CAPTCHA_FILE = path.join(__dirname, '../../data/captcha_sessions.json');
const loadPersistentCaptchas = () => {
  try {
    if (fs.existsSync(CAPTCHA_FILE)) {
      return JSON.parse(fs.readFileSync(CAPTCHA_FILE, 'utf-8'));
    }
  } catch (e) {}
  return {};
};

const savePersistentCaptcha = (email, captchaId, otpHash = null) => {
  const key = String(email || '').trim().toLowerCase();
  if (!key || !captchaId) return;
  const now = Date.now();
  sessionCaptchaMap[key] = captchaId;
  sessionCaptchaTimeMap[key] = now;
  if (otpHash) {
    sessionOtpHashMap[key] = otpHash;
    sessionOtpAttemptsMap[key] = 0;
  }
  try {
    fs.mkdirSync(path.dirname(CAPTCHA_FILE), { recursive: true });
    const data = loadPersistentCaptchas();
    data[key] = { captchaId, otpHash: otpHash || null, attempts: 0, timestamp: now };
    fs.writeFileSync(CAPTCHA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[Save Captcha Warn]:', e.message);
  }
  pool.query(
    `INSERT INTO otp_captcha_sessions (target, captcha_id, otp_hash, attempts, updated_at)
     VALUES ($1, $2, $3, 0, NOW())
     ON CONFLICT (target) DO UPDATE
     SET captcha_id = EXCLUDED.captcha_id,
         otp_hash = EXCLUDED.otp_hash,
         attempts = 0,
         updated_at = NOW()`,
    [key, String(captchaId), otpHash || null]
  ).catch(() => {});
};

const getSavedCaptchaEntry = async (email) => {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return null;
  if (sessionCaptchaMap[key]) {
    return {
      captchaId: sessionCaptchaMap[key],
      otpHash: sessionOtpHashMap[key] || null,
      attempts: sessionOtpAttemptsMap[key] || 0,
      timestamp: sessionCaptchaTimeMap[key] || 0
    };
  }
  const fileData = loadPersistentCaptchas();
  if (fileData[key]?.captchaId) {
    sessionCaptchaMap[key] = fileData[key].captchaId;
    sessionCaptchaTimeMap[key] = fileData[key].timestamp || 0;
    if (fileData[key].otpHash) sessionOtpHashMap[key] = fileData[key].otpHash;
    sessionOtpAttemptsMap[key] = fileData[key].attempts || 0;
    return fileData[key];
  }
  try {
    const dbRes = await pool.query(
      'SELECT captcha_id, otp_hash, attempts, EXTRACT(EPOCH FROM updated_at) * 1000 AS ts FROM otp_captcha_sessions WHERE target = $1 LIMIT 1',
      [key]
    );
    if (dbRes.rows.length > 0 && dbRes.rows[0].captcha_id) {
      const entry = {
        captchaId: dbRes.rows[0].captcha_id,
        otpHash: dbRes.rows[0].otp_hash || null,
        attempts: Number(dbRes.rows[0].attempts) || 0,
        timestamp: Number(dbRes.rows[0].ts) || Date.now()
      };
      sessionCaptchaMap[key] = entry.captchaId;
      sessionCaptchaTimeMap[key] = entry.timestamp;
      if (entry.otpHash) sessionOtpHashMap[key] = entry.otpHash;
      sessionOtpAttemptsMap[key] = entry.attempts;
      return entry;
    }
  } catch (e) {}
  return null;
};

const verifyZenoOtp = async (email, inputOtp, expectedCaptchaId = '') => {
  const key = String(email || '').trim().toLowerCase();
  const cleanOtp = String(inputOtp || '').trim();
  const entry = await getSavedCaptchaEntry(key);
  if (!entry || !entry.otpHash) {
    return { valid: false, message: 'Không tìm thấy phiên mã xác thực hoặc mã đã hết hạn. Vui lòng bấm "Gửi" để nhận mã mới!' };
  }
  const ageMs = Date.now() - (entry.timestamp || 0);
  if (ageMs > 10 * 60 * 1000) {
    return { valid: false, message: 'Mã xác thực OTP đã hết hạn (quá 10 phút). Vui lòng bấm "Gửi" để nhận mã mới!' };
  }
  if ((entry.attempts || 0) >= 5) {
    return { valid: false, message: 'Bạn đã nhập sai mã xác thực quá 5 lần. Vui lòng bấm "Gửi" để nhận mã mới!' };
  }
  if (expectedCaptchaId && entry.captchaId && expectedCaptchaId !== entry.captchaId && expectedCaptchaId.startsWith('zeno_otp_')) {
    // Chấp nhận nếu email vừa gửi mã mới hơn nhưng client giữ captchaId cũ trong cùng phiên
  }
  const candidateHash = hashZenoOtp(key, cleanOtp);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(String(entry.otpHash), 'hex');
  const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!isMatch) {
    const nextAttempts = (entry.attempts || 0) + 1;
    sessionOtpAttemptsMap[key] = nextAttempts;
    pool.query('UPDATE otp_captcha_sessions SET attempts = $2 WHERE target = $1', [key, nextAttempts]).catch(() => {});
    return { valid: false, message: 'Mã xác thực OTP không chính xác. Vui lòng kiểm tra lại mã 6 số mới nhất trong Hộp thư đến!' };
  }
  // Xóa hiệu lực mã sau khi sử dụng thành công (One-Time Password chuẩn)
  delete sessionOtpHashMap[key];
  delete sessionCaptchaMap[key];
  pool.query('DELETE FROM otp_captcha_sessions WHERE target = $1', [key]).catch(() => {});
  return { valid: true };
};

const isRateLimitMsg = (msg = '', status = 0, code = 0) => {
  const s = String(msg || '').toLowerCase();
  return status === 429 || code === 429 || s.includes('too many') || s.includes('frequent') || s.includes('quá nhiều') || s.includes('thao tác quá nhanh');
};

router.post('/send-cloud-otp', async (req, res) => {
  try {
    const { email, address } = req.body;
    const targetEmail = String(email || address || '').trim().toLowerCase();

    if (!targetEmail || !targetEmail.includes('@')) {
      return res.status(400).json({ 
        success: false, 
        message: 'Vui lòng nhập địa chỉ E-mail hợp lệ để nhận mã xác thực từ Server Hãng!' 
      });
    }

    // 1. Chống bấm đúp (30 giây đối với Zeno SMTP siêu tốc, 55 giây đối với Siseli SMTP)
    const cooldownMs = mailService.isConfigured() ? 30 * 1000 : 55 * 1000;
    const existingEntry = await getSavedCaptchaEntry(targetEmail);
    const elapsedMs = existingEntry?.timestamp ? (Date.now() - existingEntry.timestamp) : Infinity;
    if (existingEntry?.captchaId && elapsedMs >= 0 && elapsedMs < cooldownMs) {
      const waitSec = Math.max(3, Math.ceil((cooldownMs - elapsedMs) / 1000));
      return res.json({
        success: true,
        alreadySent: true,
        code: 0,
        captchaId: existingEntry.captchaId,
        message: `Mã xác thực 6 số đã được gửi về hộp thư [${targetEmail}] cách đây ít giây! Vui lòng kiểm tra Hộp thư đến, hoặc đợi ${waitSec}s để gửi mã mới.`
      });
    }

    // 1.5. ƯU TIÊN GỬI OTP TỨC THÌ (< 0.6s) TỪ TÊN MIỀN CHÍNH THỨC SUNGO.VN (VÀO THẲNG HỘP THƯ ĐẾN, KHÔNG RƠI VÀO SPAM)
    if (mailService.isConfigured()) {
      try {
        let fastPromise = inflightOtpRequests.get(`zeno:${targetEmail}`);
        if (!fastPromise) {
          fastPromise = (async () => {
            const otpCode = String(crypto.randomInt(100000, 1000000));
            const captchaId = `zeno_otp_${crypto.randomBytes(12).toString('hex')}`;
            const otpHash = hashZenoOtp(targetEmail, otpCode);
            await mailService.sendOtpEmail(targetEmail, otpCode, {
              purpose: 'register',
              accountName: req.body?.account || ''
            });
            savePersistentCaptcha(targetEmail, captchaId, otpHash);
            return captchaId;
          })().finally(() => {
            inflightOtpRequests.delete(`zeno:${targetEmail}`);
          });
          inflightOtpRequests.set(`zeno:${targetEmail}`, fastPromise);
        }
        const zenoCaptchaId = await fastPromise;
        console.log(`[Zeno Instant OTP] Đã gửi mã 6 số trực tiếp về Hộp thư đến [${targetEmail}] (${zenoCaptchaId})`);
        return res.json({
          success: true,
          code: 0,
          provider: 'zeno_smtp',
          captchaId: zenoCaptchaId,
          message: `Mã xác thực 6 số đã được gửi tới Hộp thư đến [${targetEmail}]!`
        });
      } catch (smtpErr) {
        console.error('[Zeno Instant OTP Fallback Warn]:', smtpErr.message);
        // Nếu SMTP gặp sự cố đột xuất, tự động chuyển tiếp xuống cổng dự phòng Siseli bên dưới
      }
    }

    const headers = {
      'Content-Type': 'application/json',
      'Time-Zone': 'Asia/Ho_Chi_Minh',
      'Accept-Language': 'vi',
      'X-Helios-Provider': 'sunwise',
      'User-Agent': 'Mozilla/5.0'
    };

    console.log(`[Sunwise Cloud OTP] Đang yêu cầu Server Hãng gửi OTP về: ${targetEmail}`);

    // 2. Chống bấm đúp khi SMTP hãng đang gửi (7–12 giây)
    let pendingPromise = inflightOtpRequests.get(targetEmail);
    if (!pendingPromise) {
      pendingPromise = axios.post(`${config.siseli.baseUrl}/user/send/email/captcha`, {
        address: targetEmail,
        intent: 0
      }, { headers, timeout: 25000 }).finally(() => {
        inflightOtpRequests.delete(targetEmail);
      });
      inflightOtpRequests.set(targetEmail, pendingPromise);
    }

    const cloudRes = await pendingPromise;

    if (cloudRes.data && cloudRes.data.code === 0) {
      const captchaId = cloudRes.data.data?.iotCaptchaId;
      if (captchaId) {
        savePersistentCaptcha(targetEmail, captchaId);
      }
      return res.json({
        success: true,
        code: 0,
        message: `Mã xác thực OTP đã được Máy Chủ Hãng gửi về hộp thư [${targetEmail}]! Vui lòng kiểm tra hộp thư (hoặc mục Spam).`,
        captchaId: captchaId
      });
    }

    const rawErrMsg = cloudRes.data?.localMessage || cloudRes.data?.message || '';
    if (isRateLimitMsg(rawErrMsg, cloudRes.status, cloudRes.data?.code)) {
      if (existingEntry?.captchaId && elapsedMs < 10 * 60 * 1000) {
        return res.json({
          success: true,
          alreadySent: true,
          code: 0,
          captchaId: existingEntry.captchaId,
          message: `Mã xác thực OTP đã được gửi về [${targetEmail}] trước đó! Vui lòng kiểm tra Hộp thư đến (hoặc mục Spam) để lấy mã 6 số.`
        });
      }
      return res.status(400).json({
        success: false,
        message: 'Email này vừa yêu cầu gửi mã liên tục. Vui lòng kiểm tra hộp thư (kể cả mục Spam) hoặc đợi 60 giây rồi bấm Gửi lại!'
      });
    }

    return res.status(400).json({
      success: false,
      message: rawErrMsg || 'Không thể gửi mã xác thực từ Máy Chủ Hãng. Vui lòng thử lại sau ít phút!'
    });
  } catch (e) {
    console.error('[Send Cloud OTP Error]:', e.response?.data || e.message);
    const rawMsg = e.response?.data?.localMessage || e.response?.data?.message || e.message || '';
    const targetEmail = String(req.body?.email || req.body?.address || '').trim().toLowerCase();
    if (isRateLimitMsg(rawMsg, e.response?.status, e.response?.data?.code)) {
      const existingEntry = await getSavedCaptchaEntry(targetEmail);
      const elapsedMs = existingEntry?.timestamp ? (Date.now() - existingEntry.timestamp) : Infinity;
      if (existingEntry?.captchaId && elapsedMs < 10 * 60 * 1000) {
        return res.json({
          success: true,
          alreadySent: true,
          code: 0,
          captchaId: existingEntry.captchaId,
          message: `Mã xác thực OTP đã được gửi về [${targetEmail}] trước đó! Vui lòng kiểm tra Hộp thư đến (hoặc mục Spam) để lấy mã 6 số.`
        });
      }
      return res.status(400).json({
        success: false,
        message: 'Email này vừa yêu cầu gửi mã liên tục. Vui lòng kiểm tra hộp thư (kể cả mục Spam) hoặc đợi 60 giây rồi bấm Gửi lại!'
      });
    }
    return res.status(400).json({
      success: false,
      message: rawMsg || 'Lỗi kết nối gửi mã OTP từ Server Hãng'
    });
  }
});

// =========================================================================
// 12. ĐĂNG KÝ TÀI KHOẢN KHÁCH / CHỦ NHÀ TRỰC TIẾP TRÊN CLOUD HÃNG
// =========================================================================
router.post('/register-sunwise', async (req, res) => {
  try {
    const { 
      account, 
      email, 
      verifyCode, 
      captchaId, 
      password, 
      confirmPassword, 
      dtuId, 
      currency = 'VND' 
    } = req.body;

    const acc = String(account || '').trim();
    const localAcc = acc.toLowerCase();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOtp = String(verifyCode || '').trim();
    const cleanPass = String(password || '').trim();
    const cleanDtu = String(dtuId || '').trim();

    if (!acc || acc.length < 2 || acc.length > 30) {
      return res.status(400).json({ success: false, message: 'Tên đăng nhập phải từ 2–30 ký tự!' });
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập địa chỉ E-mail hợp lệ!' });
    }
    if (!cleanOtp) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập Mã xác thực OTP đã nhận qua Email!' });
    }
    if (!cleanPass || cleanPass.length < 6 || cleanPass.length > 32) {
      return res.status(400).json({ success: false, message: 'Mật khẩu phải dài từ 6–32 ký tự!' });
    }
    if (confirmPassword !== undefined && cleanPass !== String(confirmPassword).trim()) {
      return res.status(400).json({ success: false, message: 'Mật khẩu xác nhận không khớp!' });
    }

    // Kiểm tra trùng tên tài khoản trên Zeno Cloud trước
    try {
      const dupCheck = await pool.query('SELECT email FROM customers WHERE LOWER(account) = $1 LIMIT 1', [localAcc]);
      if (dupCheck.rows.length > 0 && String(dupCheck.rows[0].email || '').toLowerCase() !== cleanEmail) {
        return res.status(400).json({
          success: false,
          message: `Tên đăng nhập "${acc}" đã được người khác sử dụng. Vui lòng chọn tên đăng nhập khác (ví dụ: ${localAcc}68)!`
        });
      }
    } catch (e) {}

    const headers = {
      'Content-Type': 'application/json',
      'Time-Zone': 'Asia/Ho_Chi_Minh',
      'Accept-Language': 'vi',
      'X-Helios-Provider': 'sunwise',
      'User-Agent': 'Mozilla/5.0'
    };

    const savedCaptcha = await getSavedCaptchaEntry(cleanEmail);
    const targetCaptchaId = String(captchaId || savedCaptcha?.captchaId || '').trim();

    if (!targetCaptchaId) {
      return res.status(400).json({
        success: false,
        message: 'Không tìm thấy phiên gửi mã OTP của email này. Vui lòng bấm "Gửi" để nhận mã xác thực 6 số mới!'
      });
    }

    const isZenoNativeOtp = targetCaptchaId.startsWith('zeno_otp_') || Boolean(savedCaptcha?.captchaId?.startsWith('zeno_otp_'));

    // Server Hãng (Siseli) bắt buộc account dài 6–30 ký tự ASCII không dấu.
    // Nếu người dùng đặt tên ngắn 2–5 ký tự (vd: "Kha") hoặc có dấu/khoảng trắng, tự động ánh xạ sang alias 6–30 ký tự trên Cloud Hãng
    // nhưng vẫn giữ nguyên tên đăng nhập gốc ("Kha") trên Zeno Solar để người dùng đăng nhập dễ dàng!
    const asciiBase = acc
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .replace(/[^a-zA-Z0-9_]/g, '')
      .toLowerCase();
    let cloudAccount = /^[a-zA-Z0-9_]{6,30}$/.test(acc)
      ? acc
      : (`zeno_${asciiBase || 'user'}`).slice(0, 25);
    if (cloudAccount.length < 6) {
      cloudAccount = (`${cloudAccount}_${toMd5(cleanEmail).slice(0, 6)}`).slice(0, 30);
    }

    const md5Pass = toMd5(cleanPass);
    let cloudToken = null;
    let siseliUserIdVal = cloudAccount;

    if (isZenoNativeOtp) {
      // NHÁNH SIÊU TỐC (< 5ms): Xác thực trực tiếp mã OTP 6 số do Zeno Solar cấp
      const checkOtp = await verifyZenoOtp(cleanEmail, cleanOtp, targetCaptchaId);
      if (!checkOtp.valid) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: checkOtp.message
        });
      }
      siseliUserIdVal = `ZENO-NATIVE-${Date.now()}`;
      console.log(`[Zeno Instant Register] Đã xác thực OTP thành công cho [${acc}] (${cleanEmail})`);
    } else {
      const buildRegPayload = (cAcc, passVal) => ({
        account: cAcc,
        password: passVal,
        email: cleanEmail,
        verifyCode: cleanOtp,
        captchaId: targetCaptchaId
      });

      console.log(`[Sunwise Cloud Register] Đang đăng ký tài khoản [${acc}] (cloudAccount=${cloudAccount})... email=${cleanEmail}, captchaId=${targetCaptchaId}`);

      let cloudResData = null;
      try {
        let cloudRes = await axios.post(`${config.siseli.baseUrl}/user/register/email`, buildRegPayload(cloudAccount, md5Pass), { headers, timeout: 15000 });
        cloudResData = cloudRes.data;

        // Nếu trùng tên trên Cloud Hãng (code 20002) do tài khoản ngắn phổ biến, tự gắn hậu tố mã băm email để không xung đột
        if (cloudResData && cloudResData.code === 20002) {
          const altCloudAcc = (`${cloudAccount.slice(0, 23)}_${toMd5(cleanEmail).slice(0, 5)}`).slice(0, 30);
          const altRes = await axios.post(`${config.siseli.baseUrl}/user/register/email`, buildRegPayload(altCloudAcc, md5Pass), { headers, timeout: 15000 }).catch(() => null);
          if (altRes?.data && (altRes.data.code === 0 || altRes.data.code === 20002)) {
            cloudAccount = altCloudAcc;
            cloudResData = altRes.data;
            siseliUserIdVal = cloudAccount;
          }
        }

        // Nếu lỗi khác, thử thêm 1 lần với plaintext để phòng ngừa trường hợp server hãng thay đổi
        if (cloudResData && cloudResData.code !== 0 && cloudResData.code !== 20002) {
          console.warn('[Sunwise Cloud Register MD5 Warn]: Thử lại với plaintext...');
          const plainRes = await axios.post(`${config.siseli.baseUrl}/user/register/email`, buildRegPayload(cloudAccount, cleanPass), { headers, timeout: 12000 }).catch(() => null);
          if (plainRes?.data && (plainRes.data.code === 0 || plainRes.data.code === 20002)) {
            cloudResData = plainRes.data;
          }
        }

        console.log('[Sunwise Cloud Register Response]:', cloudResData);

        if (cloudResData && cloudResData.code !== 0 && cloudResData.code !== 20002) {
          const argErr = Array.isArray(cloudResData?.data?.errors)
            ? cloudResData.data.errors.map(er => `${er.argument}: ${er.message}`).join('; ')
            : '';
          let errorMsg = cloudResData?.localMessage || cloudResData?.message || 'Mã xác thực OTP không đúng hoặc đã hết hạn!';
          if (/captcha|verifycode/i.test(errorMsg + ' ' + argErr)) {
            errorMsg = 'Mã xác thực OTP không chính xác hoặc đã hết hạn. Vui lòng kiểm tra lại email mới nhất!';
          } else if (argErr) {
            errorMsg = `${errorMsg} (${argErr})`;
          }
          return res.status(400).json({
            success: false,
            code: cloudResData.code,
            message: errorMsg
          });
        }
      } catch (regErr) {
        const errData = regErr.response?.data;
        console.error('[Sunwise Cloud Register Error]:', errData || regErr.message);
        if (errData && errData.code === 20002) {
          console.log(`[Sunwise Cloud Register] Tài khoản [${cloudAccount}] đã tồn tại trên Server Hãng, tiếp tục đồng bộ.`);
        } else {
          const errorMsg = errData?.localMessage || errData?.message || regErr.message || 'Lỗi kết nối Server Hãng khi đăng ký';
          return res.status(400).json({
            success: false,
            message: `Lỗi đăng ký: ${errorMsg}`
          });
        }
      }

      // Tự động đăng nhập vào Server Hãng với tài khoản vừa tạo để lấy Token Hãng thật
      try {
        let loginRes = await axios.post(`${config.siseli.baseUrl}/login/account`, {
          account: cloudAccount,
          password: md5Pass
        }, { headers, timeout: 10000 });

        if (!loginRes.data || loginRes.data.code !== 0) {
          loginRes = await axios.post(`${config.siseli.baseUrl}/login/account`, {
            account: cloudAccount,
            password: cleanPass
          }, { headers, timeout: 8000 });
        }

        console.log('[Sunwise Cloud Verify Login Response]:', loginRes.data);

        if (loginRes.data && loginRes.data.code === 0) {
          cloudToken = loginRes.data.data?.accessToken;
          console.log(`[Sunwise Cloud Login] Lấy Token Cloud thật thành công cho user [${acc}] (cloudAccount=${cloudAccount})`);
        }
      } catch (loginErr) {
        console.warn('[Sunwise Cloud Login Warn]:', loginErr.message);
      }
    }

    // Nếu người dùng nhập DtuID -> Tự động nạp thiết bị cho người dùng
    let boundDevice = null;
    if (cleanDtu) {
      const cleanSn = `${cleanDtu.substring(0, 10)}-1`;
      boundDevice = deviceOwnership.claimDevice({
        dtuCode: cleanDtu,
        serialNumber: cleanSn,
        stationName: `Trạm Năng Lượng Nhà ${acc}`,
        distributor: 'sungo.vn',
        customer: localAcc,
        installer: '',
        isOnline: true
      });
    }

    // Lưu thông tin người dùng vào CSDL nội bộ & PostgreSQL bền vững
    deviceOwnership.registerUser({
      account: localAcc,
      cloudAccount,
      password: cleanPass,
      userType: 3, // Cấp 3: Người Tiêu Dùng Cuối
      roleName: '🏠 Người Tiêu Dùng Cuối (End-User)',
      userName: acc,
      company: 'Hộ Gia Đình',
      email: cleanEmail,
      cellphone: ''
    });
    if (deviceOwnership.data?.users?.[localAcc]) {
      deviceOwnership.data.users[localAcc].cloudAccount = cloudAccount;
      if (isZenoNativeOtp) {
        deviceOwnership.data.users[localAcc].zenoNativeAccount = true;
      }
      deviceOwnership.saveData();
    }

    let dbUserId = Date.now();
    try {
      const hashedPass = security.hashPassword(cleanPass);
      const encryptedCloud = security.encryptSecret(cleanPass);
      const pgRes = await pool.query(`
        INSERT INTO customers (account, user_name, email, cellphone, user_type, role_name, password_hash, zeno_password, cloud_password, siseli_user_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (account) DO UPDATE
        SET user_name = EXCLUDED.user_name,
            email = EXCLUDED.email,
            password_hash = EXCLUDED.password_hash,
            zeno_password = EXCLUDED.zeno_password,
            cloud_password = EXCLUDED.cloud_password,
            siseli_user_id = EXCLUDED.siseli_user_id,
            updated_at = NOW()
        RETURNING user_id;
      `, [
        localAcc,
        acc,
        cleanEmail,
        '',
        3,
        '🏠 Người Tiêu Dùng Cuối (End-User)',
        hashedPass,
        hashedPass,
        encryptedCloud,
        siseliUserIdVal
      ]);
      if (pgRes.rows.length > 0) dbUserId = pgRes.rows[0].user_id;
    } catch (pgErr) {
      console.warn('[Register Sunwise PG Warn]:', pgErr.message);
    }

    if (Array.isArray(deviceOwnership.data?.deletedUsers)) {
      deviceOwnership.data.deletedUsers = deviceOwnership.data.deletedUsers.filter(u => String(u).toLowerCase() !== localAcc);
      deviceOwnership.saveData();
    }
    const token = sessionToken.issue(localAcc, 3);
    if (cloudToken) {
      liveCloud.setUserCloudToken(localAcc, cloudToken);
      liveCloud.setUserCloudToken(token, cloudToken);
    }

    const userPayload = {
      userId: dbUserId,
      account: localAcc,
      userName: acc,
      email: cleanEmail,
      userType: 3,
      roleName: '🏠 Người Tiêu Dùng Cuối (End-User)',
      canConfig: false,
      canAssign: false,
      canViewAll: false,
      currency: currency || 'VND'
    };

    return res.json({
      success: true,
      code: 0,
      message: `🎉 Đăng ký thành công tài khoản [${acc}]! Đang đăng nhập...`,
      token: token,
      user: userPayload,
      boundDevice: boundDevice
    });
  } catch (e) {
    console.error('[Register Sunwise Error]:', e.response?.data || e.message);
    return res.status(500).json({
      success: false,
      message: e.response?.data?.localMessage || e.response?.data?.message || e.message || 'Lỗi máy chủ khi đăng ký tài khoản'
    });
  }
});

// =========================================================================
// 13. CẬP NHẬT SỐ ĐIỆN THOẠI BẢO MẬT CHO NGƯỜI DÙNG CUỐI (LẦN ĐẦU VÀO APP)
// =========================================================================
router.post('/update-phone', async (req, res) => {
  try {
    const { account, cellphone, phone } = req.body;
    const acc = String(account || '').trim().toLowerCase();
    const cleanPhone = String(cellphone || phone || '').trim();

    if (!acc) {
      return res.status(400).json({ success: false, message: 'Thiếu thông tin tài khoản!' });
    }

    if (!cleanPhone || cleanPhone.length < 9) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập Số điện thoại hợp lệ (tối thiểu 9 số)!' });
    }

    // 1. Cập nhật vào deviceOwnership
    if (deviceOwnership.data && deviceOwnership.data.users) {
      if (deviceOwnership.data.users[acc]) {
        deviceOwnership.data.users[acc].cellphone = cleanPhone;
        deviceOwnership.data.users[acc].phoneLinked = true;
      } else {
        deviceOwnership.data.users[acc] = {
          userType: 3,
          roleName: '🏠 Người Tiêu Dùng Cuối (End-User)',
          userName: acc,
          cellphone: cleanPhone,
          email: `${acc}@gmail.com`,
          phoneLinked: true
        };
      }
      if (typeof deviceOwnership.saveData === 'function') {
        deviceOwnership.saveData();
      }
    }

    // 2. Cập nhật vào PostgreSQL nếu có
    try {
      await pool.query('UPDATE customers SET cellphone = $1 WHERE LOWER(account) = $2', [cleanPhone, acc]);
    } catch (dbErr) {}

    const roleInfo = deviceOwnership.getUserRole(acc);

    return res.json({
      success: true,
      message: `Đã liên kết Số điện thoại [${cleanPhone}] bảo mật thành công!`,
      user: {
        account: acc,
        cellphone: cleanPhone,
        phoneLinked: true,
        userType: roleInfo.userType || 3,
        roleName: roleInfo.roleName
      }
    });
  } catch (e) {
    console.error('[Update Phone Error]:', e.message);
    return res.status(500).json({ success: false, message: 'Lỗi khi cập nhật số điện thoại: ' + e.message });
  }
});

module.exports = router;

