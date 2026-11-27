import React from 'react';
import { LayoutDashboard, Users, Zap, AlertTriangle, Settings, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

export default function BottomNav({ currentPage, onNavigate, hidden = false }) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const userType = Number(user?.userType || 3);

  if (hidden) return null;

  let navItems = [];
  if (userType === 1) {
    navItems = [
      { id: 'dashboard', label: 'Tổng Quan', icon: LayoutDashboard },
      { id: 'stations', label: 'Trạm & Pin', icon: Zap },
      { id: 'customers', label: 'Đại Lý', icon: Users },
      { id: 'alarms', label: 'Cảnh Báo', icon: AlertTriangle },
      { id: 'settings', label: 'Cài Đặt', icon: Settings }
    ];
  } else if (userType === 2) {
    navItems = [
      { id: 'dashboard', label: 'Tổng Quan', icon: LayoutDashboard },
      { id: 'stations', label: 'Trạm', icon: Zap },
      { id: 'end-users', label: 'Chủ Nhà', icon: UserCheck },
      { id: 'alarms', label: 'Cảnh Báo', icon: AlertTriangle },
      { id: 'settings', label: 'Cài Đặt', icon: Settings }
    ];
  } else {
    navItems = [
      { id: 'dashboard', label: 'Tổng Quan', icon: LayoutDashboard },
      { id: 'stations', label: 'Thiết Bị', icon: Zap },
      { id: 'alarms', label: 'Nhật Ký', icon: AlertTriangle },
      { id: 'settings', label: 'Cài Đặt', icon: Settings }
    ];
  }

  const gridColsClass =
    navItems.length === 3
      ? 'grid-cols-3'
      : navItems.length === 4
        ? 'grid-cols-4'
        : 'grid-cols-5';

  return (
    <nav
      aria-label="Điều hướng chính trên di động"
      className={`md:hidden fixed bottom-0 left-0 right-0 z-40 ${
        isDark
          ? 'bg-[#090e1c]/95 border-slate-800/90 text-slate-400'
          : 'bg-white/95 border-slate-200/90 text-slate-600 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]'
      } backdrop-blur-xl border-t px-1.5 select-none font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-300 safe-area-left safe-area-right`}
      style={{
        paddingTop: '6px',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 8px)'
      }}
    >
      <div className={`grid ${gridColsClass} gap-1 max-w-lg mx-auto`}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`relative flex flex-col items-center justify-center min-h-[48px] py-1 px-1 rounded-2xl transition-all duration-200 active:scale-95 focus:outline-none cursor-pointer ${
                isActive
                  ? isDark
                    ? 'text-cyan-400 font-extrabold bg-cyan-500/12'
                    : 'text-cyan-700 font-extrabold bg-cyan-50'
                  : isDark
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {isActive && (
                <span className="absolute top-0.5 w-5 h-0.5 rounded-full bg-cyan-400" />
              )}
              <Icon className={`w-5 h-5 mb-0.5 transition-transform ${isActive ? 'scale-105' : ''}`} />
              <span className="text-[10.5px] leading-tight tracking-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
