import React, { useEffect, useState } from 'react';
import { isNativeApp } from '../utils/platform';
import MobileShell from './MobileShell';
import DesktopShell from './DesktopShell';

/**
 * Adaptive AppShell:
 * - Trên điện thoại (< 768px) hoặc khi chạy Native trên iPhone/Android màn hình dọc: render MobileShell chuẩn ứng dụng di động.
 * - Trên máy tính / iPad màn hình lớn (>= 768px trên Web): render DesktopShell đa cột có Sidebar.
 */
export default function AppShell({ currentPage, onNavigate, children }) {
  const [isMobileViewport, setIsMobileViewport] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  });

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);

    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  // Trên Native iPhone luôn ưu tiên MobileShell; trên iPad ngang (>= 768px) hoặc Web Desktop dùng DesktopShell
  const useMobile = isMobileViewport || (isNativeApp() && window.innerWidth < 900);

  if (useMobile) {
    return (
      <MobileShell currentPage={currentPage} onNavigate={onNavigate}>
        {children}
      </MobileShell>
    );
  }

  return (
    <DesktopShell currentPage={currentPage} onNavigate={onNavigate}>
      {children}
    </DesktopShell>
  );
}
