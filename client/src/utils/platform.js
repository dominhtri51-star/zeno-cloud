import { Capacitor } from '@capacitor/core';

export function isNativeApp() {
  if (typeof window === 'undefined') return false;
  return (
    Capacitor.isNativePlatform() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  );
}

export function getNativePlatform() {
  if (typeof window === 'undefined') return 'web';
  const p = Capacitor.getPlatform();
  if (p === 'ios' || p === 'android') return p;
  return 'web';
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

export function isAndroidClient() {
  if (typeof window === 'undefined') return false;
  if (Capacitor.getPlatform() === 'android') return true;
  const ua = window.navigator?.userAgent || '';
  return /Android/i.test(ua);
}

// Chỉ hiển thị nút tải file .APK Android khi mở bằng trình duyệt Web trên Android hoặc máy tính PC.
// Tuyệt đối ẩn 100% trên iOS (Native + Safari) và bên trong ứng dụng Native Android.
export function canShowAndroidApkPromo() {
  return !isNativeApp() && !isIOSClient();
}

// Chỉ cho phép hiển thị thanh công cụ Demo Preview trên môi trường Dev hoặc khi gắn cờ ?preview_demo=1
export function isPreviewSandboxAllowed() {
  if (typeof window === 'undefined') return false;
  if (import.meta.env?.DEV) return true;
  const search = window.location.search || '';
  const hash = window.location.hash || '';
  return (
    search.includes('preview_demo=1') ||
    hash.includes('preview_demo=1') ||
    localStorage.getItem('zeno_mode') === 'DEMO'
  );
}
