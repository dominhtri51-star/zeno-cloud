import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import ErrorBoundary from './components/ErrorBoundary';
import AppShell from './layouts/AppShell';
import { PageLoadingFallback } from './components/ui/StateViews';
import { canShowAndroidApkPromo } from './utils/platform';
import {
  hideNativeSplashSafely,
  useAndroidBackNavigation
} from './platform/nativeLifecycle';

// Route-based Code Splitting (React.lazy): chỉ tải đúng màn hình người dùng đang mở
const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Stations = lazy(() => import('./pages/Stations'));
const Alarms = lazy(() => import('./pages/Alarms'));
const Settings = lazy(() => import('./pages/Settings'));
const Customers = lazy(() => import('./pages/Customers'));
const EndUsers = lazy(() => import('./pages/EndUsers'));
const PublicRegister = lazy(() => import('./pages/PublicRegister'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const DownloadPage =
  import.meta.env.VITE_TARGET_PLATFORM === 'ios' || import.meta.env.VITE_TARGET_PLATFORM === 'android'
    ? null
    : lazy(() => import('./pages/DownloadPage'));
const SecurityPhoneModal = lazy(() => import('./components/SecurityPhoneModal'));

function MainApp() {
  const { isAuthenticated, user, mode } = useAuth();
  const { isDark } = useTheme();
  const [currentPage, setCurrentPage] = useState(() => {
    if (typeof window !== 'undefined') {
      if (window.location.pathname.startsWith('/privacy') || window.location.hash.includes('privacy')) {
        return 'privacy';
      }
      if (
        canShowAndroidApkPromo() &&
        (window.location.pathname === '/download' || window.location.hash.includes('download'))
      ) {
        return 'download';
      }
    }
    return 'dashboard';
  });
  const [selectedDeviceContext, setSelectedDeviceContext] = useState({
    stationId: null,
    deviceId: null,
    fleetConfig: null
  });
  const [showSecurityPhoneModal, setShowSecurityPhoneModal] = useState(false);
  const [endUsersPreset, setEndUsersPreset] = useState(null);
  const [currentUser, setCurrentUser] = useState(user);

  const userType = Number(currentUser?.userType || user?.userType || 3);

  // Ẩn màn hình chờ Native mượt mà sau khi giao diện khởi tạo xong
  useEffect(() => {
    hideNativeSplashSafely();
  }, []);

  // Hiển thị Popup bổ sung số điện thoại bảo mật khi người dùng cuối vào app thật lần đầu tiên
  useEffect(() => {
    setCurrentUser(user);
    if (isAuthenticated && user && mode !== 'DEMO') {
      const isEndUser = Number(user.userType || 3) === 3;
      const hasPhone = Boolean(user.cellphone && String(user.cellphone).trim().length >= 9);
      const isDismissed = localStorage.getItem(`phone_prompt_done_${user.account}`) === 'true';

      if (isEndUser && !hasPhone && !isDismissed) {
        const timer = setTimeout(() => {
          setShowSecurityPhoneModal(true);
        }, 800);
        return () => clearTimeout(timer);
      }
    }
    return undefined;
  }, [isAuthenticated, user, mode]);

  // Route Guard: Tự động chặn và chuyển hướng nếu không có quyền
  useEffect(() => {
    if (userType === 3) {
      if (['customers', 'public-register', 'end-users'].includes(currentPage)) {
        setCurrentPage('dashboard');
      }
    } else if (userType === 2) {
      if (['public-register'].includes(currentPage)) {
        setCurrentPage('stations');
      }
    }
  }, [userType, currentPage]);

  const handleSelectDevice = (stationId, deviceId, fleetConfig = null) => {
    setSelectedDeviceContext({ stationId, deviceId, fleetConfig });
    setCurrentPage('dashboard');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (page, context = null) => {
    if (page === 'login') {
      setCurrentPage('dashboard');
      return;
    }
    if (userType === 3 && ['customers', 'public-register', 'end-users'].includes(page)) {
      return;
    }
    if (page === 'end-users') {
      setEndUsersPreset(context?.presetStationId || null);
      setCurrentPage(page);
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (userType === 2 && ['public-register'].includes(page)) {
      return;
    }

    if (context && (context.stationId || context.fleetConfig)) {
      setSelectedDeviceContext(context);
    } else if (!context && page === 'dashboard') {
      setSelectedDeviceContext({ stationId: null, deviceId: null, fleetConfig: null });
    }
    setCurrentPage(page);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Xử lý nút Back cứng trên Android
  useAndroidBackNavigation({
    currentPage,
    isAuthenticated,
    onNavigate: handleNavigate
  });

  // Trang cổng tự đăng ký công khai
  if (currentPage === 'public-register') {
    return (
      <div
        className={`min-h-screen safe-header-pt safe-bottom-pb ${
          isDark ? 'bg-[#070b14] text-slate-100' : 'bg-slate-100 text-slate-900'
        } flex flex-col font-['Plus_Jakarta_Sans',sans-serif]`}
      >
        <Suspense fallback={<PageLoadingFallback label="Đang tải cổng đăng ký..." />}>
          <PublicRegister
            onBackToDashboard={isAuthenticated ? () => setCurrentPage('stations') : null}
          />
        </Suspense>
      </div>
    );
  }

  // Trang chính sách quyền riêng tư công khai (hoặc mở từ Cài đặt)
  if (currentPage === 'privacy') {
    return (
      <Suspense fallback={<PageLoadingFallback label="Đang tải chính sách quyền riêng tư..." />}>
        <PrivacyPolicy
          onBack={() => {
            if (typeof window !== 'undefined' && window.location.pathname.startsWith('/privacy')) {
              window.history.pushState({}, '', '/');
            }
            setCurrentPage(isAuthenticated ? 'settings' : 'dashboard');
          }}
        />
      </Suspense>
    );
  }

  // Trang tải APK công khai (chỉ dành cho Web PC / Android, cắt bỏ tĩnh khỏi iOS/Android Native)
  if (
    import.meta.env.VITE_TARGET_PLATFORM !== 'ios' &&
    import.meta.env.VITE_TARGET_PLATFORM !== 'android' &&
    currentPage === 'download' &&
    canShowAndroidApkPromo() &&
    DownloadPage
  ) {
    return (
      <Suspense fallback={<PageLoadingFallback label="Đang tải trang cài đặt..." />}>
        <DownloadPage
          onBackToHome={() => {
            if (typeof window !== 'undefined') window.history.pushState({}, '', '/');
            setCurrentPage(isAuthenticated ? 'stations' : 'dashboard');
          }}
        />
      </Suspense>
    );
  }

  // Màn hình đăng nhập khi chưa xác thực
  if (!isAuthenticated) {
    return (
      <Suspense fallback={<PageLoadingFallback label="Đang khởi tạo Zeno Solar..." />}>
        <Login
          onLoginSuccess={(loggedInUser) => {
            const roleType = Number(loggedInUser?.userType || 3);
            setCurrentPage(roleType === 3 ? 'dashboard' : 'stations');
          }}
          onNavigateToPrivacy={() => setCurrentPage('privacy')}
        />
      </Suspense>
    );
  }

  return (
    <AppShell currentPage={currentPage} onNavigate={handleNavigate}>
      <Suspense fallback={<PageLoadingFallback />}>
        {currentPage === 'stations' && (
          <Stations onNavigate={handleNavigate} onSelectDevice={handleSelectDevice} />
        )}
        {currentPage === 'dashboard' && (
          <Dashboard
            initialStationId={selectedDeviceContext.stationId}
            initialDeviceId={selectedDeviceContext.deviceId}
            initialFleetConfig={selectedDeviceContext.fleetConfig}
            onNavigate={handleNavigate}
          />
        )}
        {currentPage === 'customers' && userType <= 2 && <Customers />}
        {currentPage === 'end-users' && userType <= 2 && (
          <EndUsers presetStationId={endUsersPreset} />
        )}
        {currentPage === 'alarms' && <Alarms />}
        {currentPage === 'settings' && <Settings onNavigate={handleNavigate} />}
      </Suspense>

      {showSecurityPhoneModal && (
        <Suspense fallback={null}>
          <SecurityPhoneModal
            user={currentUser || user}
            isOpen={showSecurityPhoneModal}
            onClose={() => setShowSecurityPhoneModal(false)}
            onPhoneUpdated={(updatedUser) => {
              setCurrentUser(updatedUser);
            }}
          />
        </Suspense>
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <MainApp />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
