import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { App as CapApp } from '@capacitor/app';
import { Keyboard } from '@capacitor/keyboard';

// Ngăn xếp xử lý nút Back vật lý trên Android (ưu tiên đóng Modal/Sheet trước khi lùi trang)
const backHandlers = [];

export function pushBackHandler(handler) {
  backHandlers.push(handler);
  return () => {
    const idx = backHandlers.lastIndexOf(handler);
    if (idx !== -1) backHandlers.splice(idx, 1);
  };
}

// Đồng bộ màu thanh trạng thái iOS / Android theo giao diện Sáng / Tối
export async function syncNativeStatusBar(isDark) {
  if (typeof window === 'undefined') return;
  // Cập nhật meta theme-color cho Safari / PWA / Mobile Web
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#070b14' : '#f1f5f9');
  }

  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    if (Capacitor.getPlatform() === 'android') {
      await StatusBar.setOverlaysWebView({ overlay: false });
      await StatusBar.setBackgroundColor({ color: isDark ? '#070b14' : '#ffffff' });
    }
  } catch {
    // Bỏ qua trên thiết bị không hỗ trợ plugin
  }
}

// Ẩn màn hình chờ Native mượt mà sau khi giao diện React đã render xong khung đầu tiên
export async function hideNativeSplashSafely() {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 220 });
  } catch {
    // Bỏ qua nếu đã ẩn
  }
}

// Hook theo dõi trạng thái hoạt động của ứng dụng (Foreground vs Background)
// Dùng để tạm dừng polling API khi người dùng khóa màn hình iPhone / chuyển sang app khác
export function useAppActive() {
  const [isActive, setIsActive] = useState(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );

  useEffect(() => {
    const onVisibility = () => {
      setIsActive(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);

    let capListener = null;
    if (Capacitor.isNativePlatform()) {
      CapApp.addListener('appStateChange', ({ isActive: nativeActive }) => {
        setIsActive(Boolean(nativeActive));
      })
        .then((handle) => {
          capListener = handle;
        })
        .catch(() => {});
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (capListener) {
        capListener.remove().catch(() => {});
      }
    };
  }, []);

  return isActive;
}

// Hook gắn nút Back cứng Android điều hướng thông minh (đóng modal -> về Tổng quan -> thoát)
export function useAndroidBackNavigation({ currentPage, isAuthenticated, onNavigate }) {
  useEffect(() => {
    if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return undefined;

    let listenerHandle = null;
    CapApp.addListener('backButton', ({ canGoBack }) => {
      // 1. Nếu đang mở Modal / Sheet => đóng Modal trước
      if (backHandlers.length > 0) {
        const topHandler = backHandlers[backHandlers.length - 1];
        try {
          const handled = topHandler();
          if (handled !== false) return;
        } catch {
          // tiếp tục fallback
        }
      }

      // 2. Nếu đang ở trang phụ sau đăng nhập => lùi về Bảng điều khiển chính
      if (isAuthenticated && currentPage && currentPage !== 'dashboard') {
        onNavigate('dashboard');
        return;
      }

      // 3. Nếu đang ở trang công khai (privacy / public-register) => quay lại màn hình trước
      if (!isAuthenticated && (currentPage === 'privacy' || currentPage === 'public-register')) {
        onNavigate('login');
        return;
      }

      // 4. Ở màn hình gốc => thu nhỏ app chuẩn Android thay vì văng đột ngột
      if (!canGoBack) {
        CapApp.minimizeApp().catch(() => {});
      }
    })
      .then((h) => {
        listenerHandle = h;
      })
      .catch(() => {});

    return () => {
      if (listenerHandle) {
        listenerHandle.remove().catch(() => {});
      }
    };
  }, [currentPage, isAuthenticated, onNavigate]);
}

// Hook phát hiện bàn phím ảo mở trên iPhone / Android để tránh che nút thao tác & ẩn BottomNav
export function useKeyboardState() {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    let showHandle = null;
    let hideHandle = null;

    if (Capacitor.isNativePlatform()) {
      Keyboard.addListener('keyboardWillShow', () => setKeyboardOpen(true))
        .then((h) => { showHandle = h; })
        .catch(() => {});
      Keyboard.addListener('keyboardWillHide', () => setKeyboardOpen(false))
        .then((h) => { hideHandle = h; })
        .catch(() => {});
    }

    // Hỗ trợ cả Mobile Safari / Chrome & WKWebView qua visualViewport + focusin
    const onFocusIn = (e) => {
      const el = e.target;
      if (!el || typeof el.tagName !== 'string') return;
      const tag = el.tagName.toLowerCase();
      const type = String(el.getAttribute('type') || '').toLowerCase();
      const isTextInput =
        tag === 'textarea' ||
        (tag === 'input' && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(type));

      if (isTextInput && window.innerWidth < 768) {
        setKeyboardOpen(true);
        setTimeout(() => {
          try {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } catch {
            // ignore
          }
        }, 220);
      }
    };

    const onFocusOut = () => {
      setTimeout(() => {
        const active = document.activeElement;
        const tag = active?.tagName?.toLowerCase();
        if (tag !== 'input' && tag !== 'textarea') {
          setKeyboardOpen(false);
        }
      }, 120);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);

    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      if (showHandle) showHandle.remove().catch(() => {});
      if (hideHandle) hideHandle.remove().catch(() => {});
    };
  }, []);

  return keyboardOpen;
}
