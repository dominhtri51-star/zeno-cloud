import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import api from './api';

const ZenoUdp = registerPlugin('ZenoUdp');
const CHANNEL_ID = 'zeno_solar_alerts';
const SEEN_ALARMS_KEY = 'zeno_seen_alarm_ids_v1';

async function isAndroidFirebaseReady() {
  if (Capacitor.getPlatform() !== 'android') return false;
  try {
    if (Capacitor.isPluginAvailable('ZenoUdp')) {
      const res = await ZenoUdp.isFirebaseConfigured();
      return Boolean(res?.configured);
    }
  } catch {
    // ignore
  }
  return false;
}

export async function ensureNotificationChannel() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: 'Cảnh báo sự cố Zeno Solar',
      description: 'Thông báo tức thì khi mất lưới EVN, pin yếu, quá nhiệt biến tần hoặc mất kết nối DTU',
      importance: 5,
      visibility: 1,
      vibration: true
    });
  } catch {
    // Bỏ qua trên iOS hoặc thiết bị không cần channel
  }
}

export async function checkNotificationPermission() {
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await LocalNotifications.checkPermissions();
      return perm?.display || 'prompt';
    } catch {
      return 'prompt';
    }
  }
  if (typeof window !== 'undefined' && 'Notification' in window) {
    return Notification.permission === 'default' ? 'prompt' : Notification.permission;
  }
  return 'denied';
}

/**
 * Xin quyền thông báo gốc (Android 13–16 POST_NOTIFICATIONS, iOS UserNotifications, Web Notification)
 * và tự động đăng ký token FCM / APNs nếu cấu hình Cloud sẵn sàng (an toàn 100%, không crash khi chưa gắn google-services.json).
 */
export async function enablePushNotifications(prefs = null) {
  const platform = Capacitor.getPlatform(); // 'ios' | 'android' | 'web'
  let granted = false;
  let remoteToken = '';

  if (Capacitor.isNativePlatform()) {
    await ensureNotificationChannel();
    const localPerm = await LocalNotifications.requestPermissions();
    granted = localPerm?.display === 'granted';

    if (granted) {
      const canRegisterRemote =
        platform === 'ios' ? true : platform === 'android' ? await isAndroidFirebaseReady() : false;

      if (canRegisterRemote) {
        try {
          remoteToken = await new Promise(async (resolve) => {
            let settled = false;
            const finish = (tok) => {
              if (settled) return;
              settled = true;
              resolve(tok || '');
            };
            const timer = setTimeout(() => finish(''), 4000);
            try {
              const regListener = await PushNotifications.addListener('registration', (t) => {
                clearTimeout(timer);
                regListener.remove().catch(() => {});
                finish(t?.value || '');
              });
              const errListener = await PushNotifications.addListener('registrationError', () => {
                clearTimeout(timer);
                errListener.remove().catch(() => {});
                finish('');
              });
              await PushNotifications.register();
            } catch {
              clearTimeout(timer);
              finish('');
            }
          });
        } catch {
          remoteToken = '';
        }
      }
    }
  } else if (typeof window !== 'undefined' && 'Notification' in window) {
    const perm = await Notification.requestPermission();
    granted = perm === 'granted';
  }

  if (!granted) {
    return { granted: false, message: 'Chưa được cấp quyền hiển thị thông báo trên thiết bị.' };
  }

  const res = await api.post('/notifications/register', {
    platform,
    token: remoteToken,
    prefs: prefs ? { ...prefs, enabled: true } : { enabled: true }
  });

  return {
    granted: true,
    remoteToken: Boolean(remoteToken),
    ...res
  };
}

export async function fireNativeBanner({ title, body, id = null }) {
  const notifId = id || Math.floor((Date.now() / 100) % 2000000000);
  if (Capacitor.isNativePlatform()) {
    await ensureNotificationChannel();
    const perm = await LocalNotifications.checkPermissions();
    if (perm?.display !== 'granted') {
      const req = await LocalNotifications.requestPermissions();
      if (req?.display !== 'granted') return false;
    }
    await LocalNotifications.schedule({
      notifications: [
        {
          id: notifId,
          title,
          body,
          channelId: CHANNEL_ID,
          schedule: { at: new Date(Date.now() + 350) }
        }
      ]
    });
    return true;
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/icon-192.png' });
      return true;
    }
  }
  return false;
}

/**
 * Phát thông báo gốc khi phát hiện cảnh báo sự cố mới chưa xử lý (chống trùng lặp bằng localStorage)
 */
export async function notifyUnseenAlarms(alarms = [], prefs = {}) {
  if (prefs?.enabled === false || !Array.isArray(alarms) || alarms.length === 0) return;
  let seen = [];
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_ALARMS_KEY) || '[]');
    if (!Array.isArray(seen)) seen = [];
  } catch {
    seen = [];
  }

  const seenSet = new Set(seen.map(String));
  const fresh = alarms.filter((a) => !a.isProcessed && a.alarmId && !seenSet.has(String(a.alarmId)));
  if (fresh.length === 0) return;

  for (const a of fresh.slice(0, 2)) {
    const text = `${a.title || ''} ${a.message || ''}`.toLowerCase();
    if (prefs.gridOutage === false && (text.includes('lưới') || text.includes('grid'))) continue;
    if (prefs.lowBattery === false && (text.includes('pin') || text.includes('bms') || text.includes('soc'))) continue;
    if (prefs.highTemp === false && (text.includes('nhiệt') || text.includes('temp'))) continue;
    if (prefs.dtuOffline === false && (text.includes('dtu') || text.includes('kết nối') || text.includes('offline'))) continue;

    await fireNativeBanner({
      title: `⚠️ ${a.title || 'Cảnh báo trạm điện mặt trời'}`,
      body: `${a.stationName ? `[${a.stationName}] ` : ''}${a.message || 'Kiểm tra ngay trong mục Cảnh báo.'}`
    }).catch(() => {});
  }

  fresh.forEach((a) => seenSet.add(String(a.alarmId)));
  try {
    localStorage.setItem(SEEN_ALARMS_KEY, JSON.stringify(Array.from(seenSet).slice(-120)));
  } catch {
    // ignore
  }
}
