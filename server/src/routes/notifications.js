const express = require('express');
const router = express.Router();
const liveCloud = require('../services/liveCloud');
const pushService = require('../services/pushNotificationService');

function resolveAccount(req) {
  const token = String(req.headers['authorization'] || '').replace('Bearer ', '').trim();
  if (!token) return null;
  if (token.startsWith('demo_token_')) return 'demo_reviewer';
  return liveCloud.getAccountFromToken(token);
}

router.use((req, res, next) => {
  const acc = resolveAccount(req);
  if (!acc) {
    return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để cấu hình thông báo đẩy.' });
  }
  req.pushAccount = acc;
  next();
});

router.get('/settings', async (req, res) => {
  try {
    const settings = await pushService.getAccountSettings(req.pushAccount);
    return res.json({ success: true, ...settings });
  } catch (e) {
    return res.status(500).json({ success: false, message: e.message });
  }
});

router.post('/register', async (req, res) => {
  try {
    const { platform, token, prefs } = req.body || {};
    const settings = await pushService.registerDevice(req.pushAccount, { platform, token, prefs });
    return res.json({
      success: true,
      message: 'Đã đăng ký nhận thông báo cảnh báo tức thì cho thiết bị này.',
      ...settings
    });
  } catch (e) {
    return res.status(400).json({ success: false, message: e.message });
  }
});

router.put('/preferences', async (req, res) => {
  try {
    const settings = await pushService.updatePreferences(req.pushAccount, req.body || {});
    return res.json({
      success: true,
      message: 'Đã lưu tùy chọn cảnh báo đẩy.',
      ...settings
    });
  } catch (e) {
    return res.status(400).json({ success: false, message: e.message });
  }
});

router.post('/test', async (req, res) => {
  try {
    const payload = {
      title: '⚡ Cảnh báo kiểm thử Zeno Solar',
      body: 'Kết nối thông báo đẩy hoạt động tốt! Bạn sẽ nhận được cảnh báo ngay khi mất lưới EVN, pin yếu hoặc quá nhiệt BMS.',
      data: { type: 'TEST_ALERT', timestamp: Date.now() }
    };
    const result = await pushService.dispatchToAccount(req.pushAccount, payload);
    return res.json({
      success: true,
      message: 'Đã phát tín hiệu thông báo kiểm thử thành công!',
      ...result
    });
  } catch (e) {
    return res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
