import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Đã xảy ra sự cố hiển thị ngoài dự kiến.'
    };
  }

  componentDidCatch(error, info) {
    console.error('[Zeno ErrorBoundary]:', error, info?.componentStack);
  }

  handleReload = () => {
    try {
      if ('caches' in window) {
        caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
      }
    } catch (e) {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070b14] text-slate-100 flex items-center justify-center p-6 font-['Plus_Jakarta_Sans',sans-serif]">
          <div className="max-w-md w-full bg-[#0d1527] border border-slate-800 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 text-xl font-black">
              !
            </div>
            <h2 className="text-lg font-extrabold text-white">Đang khôi phục giao diện Zeno Solar</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Phiên bản ứng dụng vừa được cập nhật hoặc gặp gián đoạn dữ liệu tạm thời. Nhấn nút bên dưới để tải lại trang sạch.
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-mono text-slate-500 bg-slate-950/70 border border-slate-800 rounded-xl px-3 py-2 break-words">
                {this.state.errorMessage}
              </p>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 text-slate-950 font-extrabold text-sm hover:brightness-110 transition cursor-pointer shadow-lg"
            >
              Tải lại ứng dụng ngay
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
