import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { pushBackHandler } from '../../platform/nativeLifecycle';

/**
 * MobileSheet: Khung hiển thị thích ứng tự động:
 * - Mobile (< 640px): Bottom Sheet chuẩn iOS (bo tròn đỉnh, thanh nắm kéo, tôn trọng Safe Area & nút Back Android).
 * - Desktop (>= 640px): Dialog trung tâm sắc nét.
 */
export default function MobileSheet({
  isOpen,
  onClose,
  title,
  subtitle,
  icon: Icon,
  maxWidth = 'sm:max-w-lg',
  fullHeightMobile = false,
  children,
  footer
}) {
  const { isDark } = useTheme();

  useEffect(() => {
    if (!isOpen) return undefined;
    const removeBack = pushBackHandler(() => {
      if (onClose) onClose();
      return true;
    });
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      removeBack();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidth} ${
          fullHeightMobile ? 'h-[94dvh] sm:h-auto sm:max-h-[90vh]' : 'max-h-[90dvh] sm:max-h-[88vh]'
        } flex flex-col rounded-t-3xl sm:rounded-2xl border shadow-2xl overflow-hidden animate-sheet-up ${
          isDark ? 'bg-[#0b101e] border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Thanh kéo giả lập chuẩn iOS Sheet trên màn hình cảm ứng */}
        <div className="pt-2.5 pb-1 sm:hidden flex justify-center shrink-0">
          <div className={`w-10 h-1 rounded-full ${isDark ? 'bg-slate-700' : 'bg-slate-300'}`} />
        </div>

        {/* Header cố định */}
        {(title || onClose) && (
          <div
            className={`px-4 sm:px-5 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${
              isDark ? 'border-slate-800/90' : 'border-slate-200'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {Icon && (
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-cyan-400 shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0">
                {title && <h3 className="text-sm sm:text-base font-extrabold truncate">{title}</h3>}
                {subtitle && (
                  <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng"
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition shrink-0 cursor-pointer ${
                  isDark
                    ? 'bg-slate-800/80 hover:bg-slate-700 text-slate-300'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Nội dung cuộn mượt */}
        <div className="flex-1 overflow-y-auto ios-scroll p-4 sm:p-5">{children}</div>

        {/* Footer tôn trọng Home Indicator iPhone */}
        {footer && (
          <div
            className={`px-4 sm:px-5 pt-3 border-t shrink-0 safe-bottom-pb ${
              isDark ? 'border-slate-800/90 bg-slate-950/60' : 'border-slate-200 bg-slate-50/90'
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
