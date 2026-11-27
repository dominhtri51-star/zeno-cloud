import React, { useEffect, useState } from 'react';
import { usePlatformState } from '../utils/platform';
import MobileShell from './MobileShell';
import DesktopShell from './DesktopShell';

/**
 * Adaptive AppShell:
 * - Khi ở chế độ Bản iOS / Bản Android (Native thật hoặc chọn trên thanh Preview) hoặc màn hình < 768px: hiển thị MobileShell chuẩn ứng dụng di động.
 * - Nếu xem chế độ Bản iOS / Android trên màn hình máy tính rộng, tự đóng khung iPhone chuẩn 430px chính giữa giúp kiểm thử trực quan.
 * - Khi ở chế độ Bản Web trên màn hình >= 768px: hiển thị DesktopShell đa cột có Sidebar.
 */
export default function AppShell({ currentPage, onNavigate, children }) {
  const { previewPlatform, isNative } = usePlatformState();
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

  const forcedMobilePreview = previewPlatform === 'ios' || previewPlatform === 'android';
  const useMobile =
    forcedMobilePreview ||
    (previewPlatform !== 'web' && (isMobileViewport || (isNative && window.innerWidth < 900)));

  if (useMobile) {
    if (forcedMobilePreview && !isMobileViewport) {
      return (
        <div className="min-h-screen bg-slate-950 flex justify-center">
          <div className="w-full max-w-[430px] min-h-screen border-x border-slate-800 shadow-2xl relative transform-gpu">
            <MobileShell currentPage={currentPage} onNavigate={onNavigate}>
              {children}
            </MobileShell>
          </div>
        </div>
      );
    }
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
