import React, { useEffect, useState } from 'react';
import {
  WifiOff,
  RefreshCw,
  AlertTriangle,
  Inbox,
  ShieldCheck,
  LogOut,
  X
} from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { usePlatformState } from '../../utils/platform';

/**
 * Thanh cảnh báo khi thiết bị mất mạng Internet thực sự.
 * Tuyệt đối trung thực: không tự tạo số liệu giả khi mất kết nối.
 */
export function OfflineBanner({ onRetry }) {
  const { isDark } = useTheme();
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className={`px-3.5 py-2.5 border-b text-xs font-semibold flex items-center justify-between gap-2 ${
        isDark
          ? 'bg-amber-950/85 border-amber-500/40 text-amber-200'
          : 'bg-amber-50 border-amber-300 text-amber-900'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="truncate">
          Mất kết nối mạng — đang tạm ngưng đồng bộ thời gian thực (không hiển thị số giả).
        </span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-bold shrink-0 cursor-pointer"
        >
          Thử lại
        </button>
      )}
    </div>
  );
}

/**
 * Thanh trạng thái Chế độ Demo An Toàn (chỉ hiển thị khi đang ở phiên Demo kiểm thử giao diện)
 * Cho phép chuyển đổi nhanh 3 vai trò (Chủ nhà / Đại lý / Master) mà không tác động dữ liệu thật.
 */
export function DemoSafeBanner({ onSwitchRole }) {
  const { mode, user, loginDemo, logout } = useAuth();
  const { isDark } = useTheme();
  const { previewPlatform, setPreviewPlatform } = usePlatformState();
  const [switching, setSwitching] = useState(false);

  if (mode !== 'DEMO') return null;

  const currentType = Number(user?.userType || 3);
  const roles = [
    { key: 'enduser', type: 3, label: 'Chủ Nhà' },
    { key: 'dealer', type: 2, label: 'Đại Lý' },
    { key: 'master', type: 1, label: 'Master' }
  ];
  const platforms = [
    { id: 'ios', label: '🍎 iOS' },
    { id: 'android', label: '🤖 Android' },
    { id: 'web', label: '🌐 Web' }
  ];

  const handlePick = async (roleKey) => {
    setSwitching(true);
    try {
      await loginDemo(roleKey);
      if (onSwitchRole) onSwitchRole(roleKey);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div
      className={`px-3 py-1.5 border-b text-[11px] flex flex-wrap items-center justify-between gap-2 ${
        isDark
          ? 'bg-emerald-950/60 border-emerald-500/30 text-emerald-200'
          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
      }`}
    >
      <div className="flex items-center gap-1.5 font-bold">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>Demo An Toàn</span>
        <div className="inline-flex rounded-md bg-slate-900/80 border border-slate-700 p-0.5 gap-0.5 ml-1">
          {platforms.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreviewPlatform(p.id)}
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                previewPlatform === p.id
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1 flex-wrap">
        {roles.map((r) => {
          const active = currentType === r.type;
          return (
            <button
              key={r.key}
              type="button"
              disabled={switching}
              onClick={() => handlePick(r.key)}
              className={`px-2 py-0.5 rounded-md font-bold transition cursor-pointer ${
                active
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : isDark
                    ? 'bg-slate-800/90 text-slate-300 hover:bg-slate-700'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {r.label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={logout}
          title="Thoát chế độ Demo"
          className={`ml-1 px-2 py-0.5 rounded-md font-bold flex items-center gap-1 cursor-pointer ${
            isDark
              ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
              : 'bg-rose-100 text-rose-700 hover:bg-rose-200'
          }`}
        >
          <LogOut className="w-3 h-3" />
          <span>Thoát</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Màn hình Skeleton khi chuyển route bất đồng bộ (React.lazy + Suspense)
 */
export function PageLoadingFallback({ label = 'Đang tải giao diện...' }) {
  const { isDark } = useTheme();
  return (
    <div className="py-10 px-4 max-w-5xl mx-auto space-y-4 animate-pulse">
      <div
        className={`h-20 rounded-2xl border ${
          isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200'
        }`}
      />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className={`h-24 rounded-2xl border ${
              isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
            }`}
          />
        ))}
      </div>
      <div
        className={`h-64 rounded-2xl border flex items-center justify-center text-xs font-semibold ${
          isDark
            ? 'bg-slate-900/50 border-slate-800 text-slate-400'
            : 'bg-white border-slate-200 text-slate-500'
        }`}
      >
        <RefreshCw className="w-4 h-4 mr-2 animate-spin text-cyan-500" />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function EmptyStateCard({ icon: Icon = Inbox, title, description, actionLabel, onAction }) {
  const { isDark } = useTheme();
  return (
    <div
      className={`p-8 sm:p-10 rounded-2xl border text-center flex flex-col items-center justify-center gap-3 ${
        isDark ? 'bg-[#0b101e] border-slate-800/90' : 'bg-white border-slate-200 shadow-sm'
      }`}
    >
      <div
        className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
          isDark
            ? 'bg-slate-800/80 text-cyan-400 border border-slate-700'
            : 'bg-cyan-50 text-cyan-600 border border-cyan-100'
        }`}
      >
        <Icon className="w-6 h-6" />
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className={`text-sm sm:text-base font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>
          {title}
        </h3>
        {description && (
          <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {description}
          </p>
        )}
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 hover:brightness-110 text-slate-950 font-extrabold text-xs transition cursor-pointer shadow-md shadow-cyan-500/15"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorStateCard({ title = 'Không thể tải dữ liệu', message, onRetry }) {
  const { isDark } = useTheme();
  return (
    <div
      className={`p-6 sm:p-8 rounded-2xl border text-center flex flex-col items-center justify-center gap-3 ${
        isDark
          ? 'bg-rose-950/20 border-rose-500/30 text-rose-200'
          : 'bg-rose-50 border-rose-200 text-rose-900'
      }`}
    >
      <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
        <AlertTriangle className="w-5 h-5" />
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-sm font-extrabold">{title}</h3>
        {message && (
          <p className={`text-xs leading-relaxed ${isDark ? 'text-rose-300/80' : 'text-rose-700'}`}>
            {message}
          </p>
        )}
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-sm"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Thử tải lại</span>
        </button>
      )}
    </div>
  );
}

export function ConfirmActionDialog({
  isOpen,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy bỏ',
  danger = true,
  loading = false,
  onConfirm,
  onCancel
}) {
  const { isDark } = useTheme();
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border p-5 space-y-4 animate-sheet-up safe-bottom-pb ${
          isDark ? 'bg-[#0b101e] border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900 shadow-2xl'
        }`}
      >
        <div className="w-10 h-1 rounded-full bg-slate-600/40 mx-auto sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                danger
                  ? 'bg-rose-500/15 border border-rose-500/30 text-rose-400'
                  : 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-400'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-sm sm:text-base font-extrabold">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className={`p-1.5 rounded-lg ${isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-100'}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {description && (
          <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            {description}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-200' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${
              danger
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/20'
                : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/20'
            }`}
          >
            {loading ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
