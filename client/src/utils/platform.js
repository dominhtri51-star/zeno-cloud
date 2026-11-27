import { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';

// Hằng số mục tiêu biên dịch tĩnh (được Rollup loại bỏ nhánh chết ở thời điểm build)
const BUILD_TARGET = import.meta.env.VITE_TARGET_PLATFORM || '';
const IS_NATIVE_COMPILE_TARGET = BUILD_TARGET === 'ios' || BUILD_TARGET === 'android';

const PREVIEW_STORAGE_KEY = 'zeno_preview_platform';
const PLATFORM_EVENT = 'zeno-platform-preview-change';

// Chỉ phục vụ Live Preview khi đang phát triển: mặc định ưu tiên xem bản 'ios'
export function getPreviewPlatform() {
  if (IS_NATIVE_COMPILE_TARGET) return BUILD_TARGET;
  if (typeof window === 'undefined') return 'auto';
  if (!isPreviewSandboxAllowed()) return 'auto';
  try {
    const saved = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (saved === 'ios' || saved === 'android' || saved === 'web' || saved === 'auto') {
      return saved;
    }
    // Trên môi trường Dev Live Preview, mặc định hiển thị chế độ iOS App để kiểm tra chuẩn App Store
    if (import.meta.env?.DEV) return 'ios';
  } catch {
    // ignore
  }
  return 'auto';
}

export function setPreviewPlatform(nextMode) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREVIEW_STORAGE_KEY, nextMode);
    window.dispatchEvent(new CustomEvent(PLATFORM_EVENT, { detail: nextMode }));
  } catch {
    // ignore
  }
}

export function isNativeApp() {
  if (IS_NATIVE_COMPILE_TARGET) return true;
  if (typeof window === 'undefined') return false;
  const preview = getPreviewPlatform();
  if (preview === 'ios' || preview === 'android') return true;
  if (preview === 'web') return false;
  return (
    Capacitor.isNativePlatform() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:' ||
    window.location.protocol === 'file:'
  );
}

export function getNativePlatform() {
  if (BUILD_TARGET === 'ios' || BUILD_TARGET === 'android') return BUILD_TARGET;
  if (typeof window === 'undefined') return 'web';
  const preview = getPreviewPlatform();
  if (preview === 'ios' || preview === 'android' || preview === 'web') return preview;
  const p = Capacitor.getPlatform();
  if (p === 'ios' || p === 'android') return p;
  return 'web';
}

export function isIOSClient() {
  if (BUILD_TARGET === 'ios') return true;
  if (BUILD_TARGET === 'android') return false;
  if (typeof window === 'undefined') return false;

  const preview = getPreviewPlatform();
  if (preview === 'ios') return true;
  if (preview === 'android' || preview === 'web') return false;

  if (Capacitor.getPlatform() === 'ios') return true;

  const ua = window.navigator?.userAgent || '';
  const vendor = window.navigator?.vendor || '';
  const platform = window.navigator?.platform || '';
  const touchPoints = Number(window.navigator?.maxTouchPoints || 0);

  // Bắt chính xác mọi trình duyệt & WebView trên iPhone/iPad (Safari, Safari Desktop Mode, Chrome CriOS, Firefox FxiOS, Edge EdgiOS, Zalo/FB WebView)
  return (
    /iPad|iPhone|iPod|CriOS|FxiOS|EdgiOS/i.test(ua) ||
    /iPad|iPhone|iPod/i.test(platform) ||
    (/Macintosh|Mac OS X/i.test(ua) && touchPoints > 0) ||
    (/Apple/i.test(vendor) && touchPoints > 0) ||
    (window.webkit && window.webkit.messageHandlers && touchPoints > 0)
  );
}

export function isAndroidClient() {
  if (BUILD_TARGET === 'android') return true;
  if (BUILD_TARGET === 'ios') return false;
  if (typeof window === 'undefined') return false;

  const preview = getPreviewPlatform();
  if (preview === 'android') return true;
  if (preview === 'ios' || preview === 'web') return false;

  if (Capacitor.getPlatform() === 'android') return true;
  const ua = window.navigator?.userAgent || '';
  return /Android/i.test(ua);
}

// Chỉ hiển thị nút tải file .APK Android khi:
// 1. KHÔNG phải bản build Native iOS / Android (VITE_TARGET_PLATFORM=ios|android => Rollup cắt bỏ tĩnh 100% lúc build!)
// 2. KHÔNG chạy trong vỏ Native Capacitor hoặc chế độ giả lập iOS/Android
// 3. KHÔNG phải thiết bị iOS / iPadOS (Safari, Chrome iOS, Zalo iOS...)
export function canShowAndroidApkPromo() {
  if (import.meta.env.VITE_TARGET_PLATFORM === 'ios' || import.meta.env.VITE_TARGET_PLATFORM === 'android') {
    return false;
  }
  return !isNativeApp() && !isIOSClient();
}

export function isPreviewSandboxAllowed() {
  if (IS_NATIVE_COMPILE_TARGET) return false;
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

// React Hook lắng nghe thay đổi chế độ giả lập nền tảng theo thời gian thực trên Live Preview
export function usePlatformState() {
  const [, setTick] = useState(0);

  useEffect(() => {
    const onUpdate = () => setTick((t) => t + 1);
    window.addEventListener(PLATFORM_EVENT, onUpdate);
    window.addEventListener('storage', onUpdate);
    return () => {
      window.removeEventListener(PLATFORM_EVENT, onUpdate);
      window.removeEventListener('storage', onUpdate);
    };
  }, []);

  return {
    previewPlatform: getPreviewPlatform(),
    setPreviewPlatform,
    showApkPromo: canShowAndroidApkPromo(),
    isNative: isNativeApp(),
    isIOS: isIOSClient(),
    isAndroid: isAndroidClient()
  };
}
