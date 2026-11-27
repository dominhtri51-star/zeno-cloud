import { Capacitor } from '@capacitor/core';

export function isNativeApp() {
  if (typeof window === 'undefined') return false;
  return (
    Capacitor.isNativePlatform() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  );
}

export function isIOSClient() {
  if (typeof window === 'undefined') return false;
  if (Capacitor.getPlatform() === 'ios') return true;
  const ua = window.navigator?.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator?.platform === 'MacIntel' && window.navigator?.maxTouchPoints > 1)
  );
}

// Chỉ hiển thị nút tải file .APK Android khi mở bằng trình duyệt Web trên Android hoặc máy tính PC
export function canShowAndroidApkPromo() {
  return !isNativeApp() && !isIOSClient();
}
