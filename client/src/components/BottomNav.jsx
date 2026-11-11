import React from 'react';
import { LayoutDashboard, Users, Zap, AlertTriangle, Settings, UserCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

export default function BottomNav({ currentPage, onNavigate }) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const userType = Number(user?.userType || 3);

  let navItems = [];
  if (userType === 1) {
    navItems = [
      { id: 'dashboard', label: 'Tổng Quan', icon: LayoutDashboard },
      { id: 'stations', label: 'Trạm & Pin', icon: Zap },
      { id: 'customers', label: 'Khách Hàng', icon: Users },
      { id: 'alarms', label: 'Cảnh Báo', icon: AlertTriangle },
      { id: 'settings', label: 'Cài Đặt', icon: Settings },
    ];
  } else if (userType === 2) {
    navItems = [
      { id: 'dashboard', label: 'Tổng Quan', icon: LayoutDashboard },
      { id: 'stations', label: 'Trạm Sun Wise', icon: Zap },
      { id: 'end-users', label: 'Người Dùng', icon: UserCheck },
      { id: 'alarms', label: 'Cảnh Báo', icon: AlertTriangle },
      { id: 'settings', label: 'Cài Đặt', icon: Settings },
    ];
  } else {
    // 🏠 Chủ nhà
    navItems = [
      { id: 'dashboard', label: 'Tổng Quan', icon: LayoutDashboard },
      { id: 'stations', label: 'Thiết Bị', icon: Zap },
      { id: 'alarms', label: 'Nhật Ký', icon: AlertTriangle },
      { id: 'settings', label: 'Cài Đặt', icon: Settings },
    ];
  }

  const gridColsClass = navItems.length === 3 
    ? 'grid-cols-3' 
    : navItems.length === 4 
    ? 'grid-cols-4' 
    : 'grid-cols-5';

  return (
    <nav 
      className={`md:hidden fixed bottom-0 left-0 right-0 z-40 ${
        isDark ? 'bg-slate-900/95 border-slate-800/80 text-slate-400' : 'bg-white/95 border-slate-200 text-slate-600 shadow-lg'
      } backdrop-blur-xl border-t px-2 select-none font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-300`}
      style={{
        paddingTop: '6px',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 8px)'
      }}
    >
      <div className={`grid ${gridColsClass} gap-1`}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`flex flex-col items-center justify-center py-1 px-1 rounded-xl transition-all duration-200 cursor-pointer ${
                isActive
                  ? isDark 
                    ? 'text-cyan-400 font-bold bg-cyan-500/10' 
                    : 'text-cyan-600 font-bold bg-cyan-50'
                  : isDark 
                    ? 'text-slate-400 hover:text-slate-200' 
                    : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-5 h-5 mb-0.5 ${isActive ? 'scale-110' : ''}`} />
              <span className="text-[10px] leading-tight font-medium truncate">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
