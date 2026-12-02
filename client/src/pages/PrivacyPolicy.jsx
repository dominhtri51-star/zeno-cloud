import React, { useState, useEffect } from 'react';
import { Shield, Lock, Smartphone, HardDrive, Mail, ArrowLeft, CheckCircle2, AlertCircle } from 'lucide-react';
import { authService } from '../services/api';
import { pushBackHandler } from '../platform/nativeLifecycle';

export default function PrivacyPolicy({ onBack }) {
  const [identifier, setIdentifier] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    if (!onBack) return undefined;
    return pushBackHandler(() => {
      onBack();
      return true;
    });
  }, [onBack]);

  return (
    <div
      className="min-h-screen bg-[#070b14] text-slate-100 font-['Plus_Jakarta_Sans',sans-serif] px-4 sm:px-6 max-w-4xl mx-auto safe-area-left safe-area-right"
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 1.25rem)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 2.5rem)'
      }}
    >
      
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-400 flex items-center justify-center text-slate-950 font-black text-lg shadow-lg shadow-emerald-500/30">
            ☀️
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-white">Chính Sách Quyền Riêng Tư (Privacy Policy)</h1>
            <p className="text-xs text-slate-400 mt-0.5">Ứng Dụng Zeno Solar • Phiên bản áp dụng: v1.3.0 (iOS & Android)</p>
          </div>
        </div>

        {onBack && (
          <button
            onClick={onBack}
            className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition border border-slate-700 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại</span>
          </button>
        )}
      </div>

      {/* Content */}
      <div className="space-y-6 text-xs sm:text-sm text-slate-300 leading-relaxed">
        
        {/* Section 1 */}
        <section className="bg-slate-900/80 border border-slate-800 p-5 rounded-2xl">
          <h2 className="text-base font-bold text-white flex items-center gap-2 mb-2 text-emerald-400">
            <Shield className="w-4 h-4" /> 1. Giới Thiệu & Mục Đích Thu Thập
          </h2>
          <p>
            Ứng dụng <strong>Zeno Solar</strong> (được phát triển và vận hành bởi SUNGO SOLAR VIỆT NAM) là nền tảng quản lý và giám sát hệ thống điện mặt trời, biến tần Inverter Hybrid và pin lưu trữ lithium BMS.
            Chúng tôi cam kết bảo vệ tối đa quyền riêng tư và dữ liệu cá nhân của người dùng theo các tiêu chuẩn bảo mật quốc tế và quy định bảo vệ dữ liệu của nền tảng kho ứng dụng chính thức.
          </p>
        </section>

        {/* Section 2 */}
        <section className="bg-slate-900/80 border border-slate-800 p-5 rounded-2xl">
          <h2 className="text-base font-bold text-white flex items-center gap-2 mb-2 text-cyan-400">
            <Smartphone className="w-4 h-4" /> 2. Quyền Truy Cập Thiết Bị (Device Permissions)
          </h2>
          <div className="space-y-3 mt-3">
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <strong className="text-white block mb-1">📶 Quyền Kết Nối Bluetooth Tầm Ngắn (Bluetooth Low Energy - BLE):</strong>
              <p className="text-xs text-slate-400">
                Chỉ được sử dụng để quét tìm và kết nối trực tiếp với cục Datalogger Wi-Fi của Biến Tần Inverter ở khoảng cách gần nhằm truyền cấu hình tên mạng Wi-Fi và mật khẩu. Chúng tôi <strong>không sử dụng Bluetooth để theo dõi vị trí GPS</strong> của người dùng.
              </p>
            </div>
            <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
              <strong className="text-white block mb-1">📷 Quyền Camera & Thư viện ảnh:</strong>
              <p className="text-xs text-slate-400">
                Chỉ được kích hoạt khi người dùng chủ động quét mã QR / mã vạch trên thân Inverter, bộ Datalogger để điền số Serial Number (SN) hoặc khi chọn ảnh đại diện hồ sơ tài khoản. Ứng dụng không tự ý thu thập hình ảnh riêng tư.
              </p>
            </div>
          </div>
        </section>

        {/* Section 3 */}
        <section className="bg-slate-900/80 border border-slate-800 p-5 rounded-2xl">
          <h2 className="text-base font-bold text-white flex items-center gap-2 mb-2 text-amber-400">
            <HardDrive className="w-4 h-4" /> 3. Dữ Liệu Thu Thập & Xử Lý
          </h2>
          <ul className="list-disc list-inside space-y-1.5 text-xs text-slate-300">
            <li><strong>Thông tin tài khoản:</strong> Tên đăng nhập, Email, Số điện thoại (dùng để đăng nhập, nhận mã xác thực OTP và khôi phục mật khẩu).</li>
            <li><strong>Dữ liệu viễn trắc Inverter:</strong> Công suất phát quang điện (PV), trạng thái pin BMS (SOC %, Điện áp), lượng điện tiêu thụ và lưới điện EVN.</li>
            <li><strong>Bảo mật mật khẩu:</strong> Toàn bộ mật khẩu được băm mã hóa một chiều bằng thuật toán PBKDF2 (100.000 vòng lặp) và mã hóa AES-256-GCM.</li>
          </ul>
        </section>

        {/* Section 4 */}
        <section id="delete-account" className="bg-slate-900/80 border border-slate-800 p-5 rounded-2xl">
          <h2 className="text-base font-bold text-white flex items-center gap-2 mb-2 text-rose-400">
            <Lock className="w-4 h-4" /> 4. Quyền Yêu Cầu Xóa Tài Khoản & Dữ Liệu (Account Deletion Request)
          </h2>
          <p className="mb-3">
            Người dùng đang đăng nhập có thể <strong>xóa vĩnh viễn tài khoản ngay lập tức</strong> bên trong ứng dụng tại mục <strong>Cài Đặt &rarr; Hồ Sơ Tài Khoản &rarr; Xóa Tài Khoản Vĩnh Viễn</strong>. Trường hợp quên mật khẩu hoặc không còn giữ thiết bị, bạn cũng có thể gửi yêu cầu xóa trực tuyến tại đây:
          </p>

          {/* Form Gửi Yêu Cầu Xóa Trực Tuyến */}
          <div className="bg-slate-950/80 p-4 rounded-xl border border-rose-500/30 space-y-3">
            <h3 className="text-xs font-bold text-rose-300">Gửi Yêu Cầu Xóa Tài Khoản Trực Tuyến:</h3>
            {feedback.text && (
              <div className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}>
                {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{feedback.text}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Nhập Tên tài khoản hoặc Email cần xóa..."
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-rose-500"
              />
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Lý do xóa (không bắt buộc)..."
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-rose-500"
              />
            </div>
            <div className="flex items-center justify-between pt-1 gap-3 flex-wrap">
              <p className="text-[11px] text-slate-400">
                * Hoặc xóa tức thì ngay trong mục Cài Đặt của ứng dụng khi đang đăng nhập.
              </p>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const val = identifier.trim();
                  if (!val) {
                    setFeedback({ type: 'error', text: 'Vui lòng nhập Tên tài khoản hoặc Email cần yêu cầu xóa!' });
                    return;
                  }
                  setSubmitting(true);
                  setFeedback({ type: '', text: '' });
                  try {
                    const data = await authService.requestPublicDeleteAccount({ identifier: val, reason: reason.trim() });
                    setFeedback({
                      type: 'success',
                      text: data?.message || 'Yêu cầu xóa tài khoản đã được gửi thành công!'
                    });
                    setIdentifier('');
                    setReason('');
                  } catch (e) {
                    setFeedback({
                      type: 'error',
                      text: e.message || 'Không thể gửi yêu cầu lúc này. Vui lòng thử lại sau.'
                    });
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-lg transition shadow-lg shadow-rose-600/20 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Đang gửi...' : 'Gửi Yêu Cầu Xóa'}
              </button>
            </div>
          </div>
        </section>

        {/* Section 5 */}
        <section className="bg-slate-900/80 border border-slate-800 p-5 rounded-2xl">
          <h2 className="text-base font-bold text-white flex items-center gap-2 mb-2 text-indigo-400">
            <Mail className="w-4 h-4" /> 5. Thông Tin Liên Hệ Đơn Vị Phát Hành
          </h2>
          <p className="text-xs text-slate-300 space-y-1">
            <span className="block"><strong>Đơn vị:</strong> SUNGO SOLAR VIỆT NAM (Zeno Solar Energy Tech)</span>
            <span className="block"><strong>Email hỗ trợ:</strong> admin@sungo.vn / support@sungo.vn</span>
            <span className="block"><strong>Cổng dịch vụ chính thức:</strong> <a href="https://zeno-solar-718053420093.asia-southeast1.run.app" className="text-cyan-400 underline" target="_blank" rel="noreferrer">https://zeno-solar-718053420093.asia-southeast1.run.app</a></span>
          </p>
        </section>

      </div>

      {/* Footer */}
      <div className="mt-8 pt-4 border-t border-slate-800 text-center text-[11px] text-slate-500">
        © 2026 Zeno Solar • SUNGO Solar Vietnam. All rights reserved.
      </div>
    </div>
  );
}
