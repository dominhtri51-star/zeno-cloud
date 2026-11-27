import React, { useState, lazy, Suspense } from 'react';
import {
  Sun,
  Moon,
  Grid,
  Users,
  UserCheck,
  UserPlus,
  Crown,
  Zap,
  BatteryCharging,
  Diamond,
  Feather,
  Rocket,
  Flame,
  ChevronRight
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import BottomNav from '../components/BottomNav';
import MobileSheet from '../components/ui/MobileSheet';
import { OfflineBanner, DemoSafeBanner } from '../components/ui/StateViews';
import { useKeyboardState } from '../platform/nativeLifecycle';

const AvatarModal = lazy(() => import('../components/AvatarModal'));

const PRESET_MAP = {
  'solar-king': { icon: Crown, bg: 'from-amber-500 to-yellow-300', text: 'text-amber-950' },
  'cyber-solar': { icon: Zap, bg: 'from-cyan-500 to-blue-600', text: 'text-slate-950' },
  'sun-god': { icon: Sun, bg: 'from-orange-500 to-amber-400', text: 'text-orange-950' },
  'bms-master': { icon: BatteryCharging, bg: 'from-emerald-500 to-teal-400', text: 'text-emerald-950' },
  'diamond-vip': { icon: Diamond, bg: 'from-purple-600 to-pink-500', text: 'text-white' },
  'falcon-eco': { icon: Feather, bg: 'from-sky-500 to-indigo-600', text: 'text-white' },
  'solar-future': { icon: Rocket, bg: 'from-indigo-600 via-purple-500 to-rose-500', text: 'text-white' },
  'fire-energy': { icon: Flame, bg: 'from-rose-600 to-amber-500', text: 'text-white' }
};

const PAGE_TITLES = {
  dashboard: 'Tổng Quan Năng Lượng',
  stations: 'Hệ Thống Trạm & Thiết Bị',
  alarms: 'Trung Tâm Cảnh Báo',
  settings: 'Cài Đặt & Tài Khoản',
  customers: 'Quản Lý Đại Lý & Khách',
  'end-users': 'Tài Khoản Chủ Nhà',
  'public-register': 'Cổng Tự Đăng Ký'
};

export default function MobileShell({ currentPage, onNavigate, children }) {
  const { user } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const keyboardOpen = useKeyboardState();
  const [isAvatarOpen, setIsAvatarOpen] = useState(false);
  const [isAdminToolsOpen, setIsAdminToolsOpen] = useState(false);

  const userType = Number(user?.userType || 3);
  const roleTag =
    userType === 1 ? 'Master' : userType === 2 ? 'Đại Lý' : 'Chủ Nhà';

  // Các công cụ quản trị mở rộng không nằm trong 5 nút đáy của Master / Đại lý
  const extraTools =
    userType === 1
      ? [
          {
            id: 'end-users',
            label: 'Quản Lý Tài Khoản Chủ Nhà',
            desc: 'Cấp quyền xem / cài đặt theo từng trạm',
            icon: UserCheck
          },
          {
            id: 'public-register',
            label: 'Cổng Tự Đăng Ký Đại Lý',
            desc: 'Trang đăng ký tài khoản trực tuyến',
            icon: UserPlus
          }
        ]
      : userType === 2
        ? [
            {
              id: 'customers',
              label: 'Danh Bạ Khách Hàng Của Tôi',
              desc: 'Quản lý thông tin khách hàng lắp đặt',
              icon: Users
            }
          ]
        : [];

  const renderAvatar = () => {
    if (user?.avatarType === 'image' && (user?.avatarUrl || user?.avatar)) {
      return (
        <img
          src={user.avatarUrl || user.avatar}
          alt="Avatar"
          className="w-full h-full object-cover rounded-full"
        />
      );
    }
    if (user?.avatarPreset && PRESET_MAP[user.avatarPreset]) {
      const preset = PRESET_MAP[user.avatarPreset];
      const Icon = preset.icon;
      return (
        <div
          className={`w-full h-full rounded-full bg-gradient-to-br ${preset.bg} flex items-center justify-center`}
        >
          <Icon className={`w-4 h-4 ${preset.text}`} />
        </div>
      );
    }
    const initial =
      user?.avatarInitial ||
      (user?.userName || user?.account || 'Z').charAt(0).toUpperCase();
    return (
      <div className="w-full h-full rounded-full bg-gradient-to-br from-cyan-500 to-teal-600 flex items-center justify-center font-extrabold text-xs text-slate-950">
        {initial}
      </div>
    );
  };

  return (
    <div
      className={`min-h-screen flex flex-col font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-300 ${
        isDark ? 'bg-[#070b14] text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Top App Bar chuẩn iOS Safe Area (tránh Dynamic Island / Notch) */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-xl transition-colors duration-300 safe-area-left safe-area-right ${
          isDark
            ? 'bg-[#090e1c]/90 border-slate-800/80'
            : 'bg-white/90 border-slate-200/90 shadow-sm'
        }`}
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 8px)'
        }}
      >
        <div className="px-3.5 pb-2.5 flex items-center justify-between gap-2">
          {/* Thương hiệu & tiêu đề ngữ cảnh */}
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-500 to-cyan-400 flex items-center justify-center text-slate-950 font-black text-sm shadow-md shadow-cyan-500/20 shrink-0">
              <Zap className="w-4 h-4 fill-slate-950" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-black tracking-wide text-cyan-500 uppercase">
                  Zeno Solar
                </span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md border ${
                    isDark
                      ? 'bg-slate-800/90 border-slate-700 text-slate-300'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {roleTag}
                </span>
              </div>
              <h1
                className={`text-[13px] font-extrabold truncate leading-snug ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {PAGE_TITLES[currentPage] || 'Zeno Solar'}
              </h1>
            </div>
          </button>

          {/* Cụm thao tác nhanh gọn một tay */}
          <div className="flex items-center gap-1.5 shrink-0">
            {extraTools.length > 0 && (
              <button
                type="button"
                onClick={() => setIsAdminToolsOpen(true)}
                aria-label="Công cụ quản trị mở rộng"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center transition active:scale-95 cursor-pointer ${
                  ['end-users', 'public-register'].includes(currentPage) && userType === 1
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-400'
                    : isDark
                      ? 'bg-slate-900/90 border-slate-800 text-slate-300 hover:bg-slate-800'
                      : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Grid className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition active:scale-95 cursor-pointer ${
                isDark
                  ? 'bg-slate-900/90 border-slate-800 text-amber-400 hover:bg-slate-800'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setIsAvatarOpen(true)}
              aria-label="Hồ sơ cá nhân"
              className="w-9 h-9 rounded-full p-0.5 border border-cyan-500/40 active:scale-95 transition cursor-pointer"
            >
              {renderAvatar()}
            </button>
          </div>
        </div>

        <OfflineBanner />
        <DemoSafeBanner onSwitchRole={() => onNavigate('dashboard')} />
      </header>

      {/* Vùng nội dung chính cuộn mượt, chừa khoảng cách chuẩn cho BottomNav + Home Indicator */}
      <main
        className={`flex-1 w-full max-w-full overflow-x-hidden px-3 pt-3 safe-area-left safe-area-right ${
          keyboardOpen
            ? 'pb-6'
            : 'pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))]'
        }`}
      >
        {children}
      </main>

      {/* Thanh điều hướng đáy iOS/Android — tự ẩn khi mở bàn phím ảo */}
      <BottomNav
        currentPage={currentPage}
        onNavigate={onNavigate}
        hidden={keyboardOpen}
      />

      {/* Action Sheet công cụ mở rộng cho Master / Đại lý */}
      <MobileSheet
        isOpen={isAdminToolsOpen}
        onClose={() => setIsAdminToolsOpen(false)}
        title="Công Cụ Quản Trị Mở Rộng"
        subtitle="Truy cập nhanh các phân hệ quản lý"
        icon={Grid}
      >
        <div className="space-y-2.5">
          {extraTools.map((tool) => {
            const Icon = tool.icon;
            const active = currentPage === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setIsAdminToolsOpen(false);
                  onNavigate(tool.id);
                }}
                className={`w-full p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                  active
                    ? isDark
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                      : 'bg-cyan-50 border-cyan-300 text-cyan-800'
                    : isDark
                      ? 'bg-slate-900/80 border-slate-800 hover:bg-slate-800/80 text-slate-200'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{tool.label}</div>
                    <div className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      {tool.desc}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
              </button>
            );
          })}
        </div>
      </MobileSheet>

      {isAvatarOpen && (
        <Suspense fallback={null}>
          <AvatarModal isOpen={isAvatarOpen} onClose={() => setIsAvatarOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
