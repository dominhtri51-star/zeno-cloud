import React, { useEffect, useState } from 'react';
import { Bell, BellRing, CheckCircle2, AlertCircle, Zap, Battery, Thermometer, WifiOff, Send } from 'lucide-react';
import api from '../services/api';
import {
  checkNotificationPermission,
  enablePushNotifications,
  fireNativeBanner
} from '../services/notificationService';

const ALERT_TYPES = [
  {
    key: 'gridOutage',
    label: 'Mất điện lưới EVN & Chuyển ngõ ra EPS',
    desc: 'Báo ngay khi khu vực cúp điện hoặc điện áp AC vọt quá ngưỡng bảo vệ.',
    icon: Zap,
    color: 'text-amber-400'
  },
  {
    key: 'lowBattery',
    label: 'Pin lưu trữ yếu & Cảnh báo BMS',
    desc: 'Cảnh báo khi SOC chạm ngưỡng cắt xả hoặc mất tín hiệu cáp CAN/RS485.',
    icon: Battery,
    color: 'text-emerald-400'
  },
  {
    key: 'highTemp',
    label: 'Quá nhiệt biến tần & Lỗi phần cứng',
    desc: 'Báo khi nhiệt độ tản nhiệt cao hoặc quạt làm mát cần kiểm tra.',
    icon: Thermometer,
    color: 'text-rose-400'
  },
  {
    key: 'dtuOffline',
    label: 'Mất kết nối bộ thu Wi-Fi Datalogger (DTU)',
    desc: 'Nhắc kiểm tra mạng Wi-Fi gia đình khi trạm ngừng gửi dữ liệu lên Cloud.',
    icon: WifiOff,
    color: 'text-cyan-400'
  }
];

export default function PushNotificationCard({ isDark = true, compact = false }) {
  const [permState, setPermState] = useState('prompt');
  const [prefs, setPrefs] = useState({
    enabled: true,
    gridOutage: true,
    lowBattery: true,
    highTemp: true,
    dtuOffline: true
  });
  const [deviceCount, setDeviceCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    loadState();
  }, []);

  async function loadState() {
    const p = await checkNotificationPermission();
    setPermState(p);
    try {
      const res = await api.get('/notifications/settings');
      if (res?.prefs) setPrefs((prev) => ({ ...prev, ...res.prefs }));
      if (typeof res?.deviceCount === 'number') setDeviceCount(res.deviceCount);
    } catch {
      // ignore offline
    }
  }

  async function handleEnable() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await enablePushNotifications(prefs);
      const p = await checkNotificationPermission();
      setPermState(p);
      if (res.granted) {
        if (typeof res.deviceCount === 'number') setDeviceCount(res.deviceCount);
        setFeedback({
          type: 'ok',
          text: 'Đã bật thông báo đẩy trên thiết bị này! Bấm "Gửi thử ngay" để kiểm tra chuông báo.'
        });
      } else {
        setFeedback({
          type: 'err',
          text: res.message || 'Vui lòng cấp quyền Thông báo trong Cài đặt điện thoại.'
        });
      }
    } catch (e) {
      setFeedback({ type: 'err', text: e.message || 'Không thể bật thông báo lúc này.' });
    } finally {
      setBusy(false);
    }
  }

  async function togglePref(key) {
    const nextVal = !prefs[key];
    const nextPrefs = { ...prefs, [key]: nextVal };
    setPrefs(nextPrefs);
    try {
      await api.put('/notifications/preferences', { [key]: nextVal });
    } catch {
      // ignore
    }
  }

  async function handleSendTest() {
    setTesting(true);
    setFeedback(null);
    try {
      if (permState !== 'granted') {
        const en = await enablePushNotifications(prefs);
        const p = await checkNotificationPermission();
        setPermState(p);
        if (!en.granted) {
          setFeedback({ type: 'err', text: 'Hãy cho phép quyền Thông báo để nhận cảnh báo kiểm thử.' });
          setTesting(false);
          return;
        }
      }
      await api.post('/notifications/test').catch(() => null);
      const shown = await fireNativeBanner({
        title: '⚡ Zeno Solar — Cảnh báo tức thì sẵn sàng',
        body: 'Thiết bị của bạn đã kết nối kênh cảnh báo Mất lưới EVN, Pin BMS & Biến tần Hybrid!'
      });
      setFeedback({
        type: 'ok',
        text: shown
          ? 'Đã bắn thông báo kiểm thử lên thanh trạng thái điện thoại!'
          : 'Đã gửi tín hiệu kiểm thử từ máy chủ Zeno Solar.'
      });
    } catch (e) {
      setFeedback({ type: 'err', text: e.message || 'Lỗi gửi thông báo kiểm thử.' });
    } finally {
      setTesting(false);
    }
  }

  if (compact) {
    return (
      <div
        className={`p-3.5 sm:p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isDark ? 'bg-[#0b101e] border-slate-800/90' : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className={`text-xs sm:text-sm font-extrabold flex items-center gap-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              <span>Thông báo đẩy sự cố tức thì</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  permState === 'granted' && prefs.enabled
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                }`}
              >
                {permState === 'granted' && prefs.enabled ? 'ĐANG BẬT' : 'CHƯA BẬT'}
              </span>
            </div>
            <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {feedback?.text || 'Nhận chuông báo ngay trên màn hình khóa khi mất lưới EVN, pin yếu hoặc lỗi BMS.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {permState !== 'granted' ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleEnable}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Đang bật...' : 'Bật thông báo'}
            </button>
          ) : (
            <button
              type="button"
              disabled={testing}
              onClick={handleSendTest}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition ${
                isDark
                  ? 'border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300'
                  : 'border-cyan-300 bg-cyan-50 hover:bg-cyan-100 text-cyan-700'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testing ? 'Đang gửi...' : 'Gửi thử ngay'}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${
        isDark ? 'bg-[#0b101e] border-slate-800/90' : 'bg-white border-slate-200 shadow-md'
      } border p-5 sm:p-6 rounded-2xl shadow-xl space-y-5 transition-colors duration-300`}
    >
      <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'} pb-4`}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h3 className={`font-extrabold text-base ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
              Cảnh Báo Đẩy Thời Gian Thực (Push Notifications)
            </h3>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Bắn thông báo về điện thoại (Android & iOS) ngay khi hệ thống điện mặt trời có biến động quan trọng.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={permState !== 'granted' ? handleEnable : () => togglePref('enabled')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              permState === 'granted' && prefs.enabled
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                : 'bg-gradient-to-r from-cyan-500 to-teal-500 text-slate-950'
            }`}
          >
            {permState !== 'granted'
              ? busy
                ? 'Đang cấp quyền...'
                : 'Cấp quyền Thông báo'
              : prefs.enabled
                ? `Đang bật (${Math.max(1, deviceCount)} thiết bị)`
                : 'Đang tạm tắt — Bấm để bật'}
          </button>

          <button
            type="button"
            disabled={testing}
            onClick={handleSendTest}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${
              isDark
                ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-cyan-300'
                : 'border-slate-300 bg-slate-100 hover:bg-slate-200 text-cyan-700'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>{testing ? 'Đang gửi...' : 'Bắn thử chuông'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {ALERT_TYPES.map((item) => {
          const Icon = item.icon;
          const active = Boolean(prefs[item.key]) && prefs.enabled;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => togglePref(item.key)}
              className={`p-3.5 rounded-xl border text-left flex items-start justify-between gap-3 transition cursor-pointer ${
                active
                  ? isDark
                    ? 'bg-slate-900/90 border-cyan-500/35'
                    : 'bg-cyan-50/40 border-cyan-300'
                  : isDark
                    ? 'bg-slate-950/50 border-slate-800 opacity-65'
                    : 'bg-slate-50 border-slate-200 opacity-65'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${item.color}`} />
                <div className="min-w-0">
                  <div className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{item.label}</div>
                  <div className={`text-[11px] mt-0.5 leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {item.desc}
                  </div>
                </div>
              </div>
              <div
                className={`w-9 h-5 rounded-full p-0.5 transition shrink-0 mt-0.5 ${
                  active ? 'bg-emerald-500' : 'bg-slate-600'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    active ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
