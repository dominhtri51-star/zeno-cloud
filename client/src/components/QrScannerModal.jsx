import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, Flashlight, Upload, Sparkles, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { dtuIdFromBleName } from '../services/dtu/dtuProtocol';

/**
 * Tách mã DTU 20 số hoặc Serial biến tần từ nội dung QR / Barcode trên tem thiết bị
 * (Hỗ trợ định dạng tem Sun Wise / SiSeLi, chuỗi SSL_..., URL cài đặt, JSON, hoặc mã thuần).
 */
export function extractSerialFromScan(rawText) {
  if (!rawText) return '';
  const text = String(rawText).trim();
  if (!text) return '';

  // 1. Nếu là tên BLE kiểu SSL_<base64>
  if (text.startsWith('SSL_')) {
    const decoded = dtuIdFromBleName(text);
    if (decoded) return decoded;
  }

  // 2. Nếu có dãy đúng 20 chữ số (chuẩn mã DTU SiSeLi / Sun Wise)
  const twentyDigits = text.match(/(?:^|\D)(\d{20})(?:\D|$)/);
  if (twentyDigits && twentyDigits[1]) {
    return twentyDigits[1];
  }

  // 3. Nếu là JSON trên tem QR
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const obj = JSON.parse(text);
      const candidate = obj.DTUID || obj.dtuId || obj.dtuid || obj.sn || obj.SN || obj.serial || obj.id;
      if (candidate) return String(candidate).trim();
    } catch {
      // Bỏ qua nếu không phải JSON hợp lệ
    }
  }

  // 4. Nếu là URL chứa query param (?dtu=...&sn=...)
  if (/^https?:\/\//i.test(text) || text.includes('=')) {
    try {
      const qIndex = text.indexOf('?');
      const params = new URLSearchParams(qIndex >= 0 ? text.slice(qIndex + 1) : text);
      for (const key of ['dtuid', 'dtuId', 'DTUID', 'dtu', 'sn', 'SN', 'serial', 'deviceSn', 'id']) {
        const val = params.get(key);
        if (val && /^[A-Za-z0-9_-]{8,32}$/.test(val.trim())) {
          return val.trim();
        }
      }
    } catch {
      // Bỏ qua
    }
  }

  // 5. Cặp nhãn kiểu "DTU: 9679..." hoặc "SN: ZN..."
  const labeled = text.match(/(?:DTU(?:ID)?|SN|SERIAL|ID)\s*[:=#-]?\s*([A-Za-z0-9]{8,32})/i);
  if (labeled && labeled[1]) {
    return labeled[1].trim();
  }

  // 6. Mã chữ-số thuần từ 8–32 ký tự
  const clean = text.replace(/\s+/g, '');
  if (/^[A-Za-z0-9_-]{8,32}$/.test(clean)) {
    return clean;
  }

  return '';
}

const SUPPORTED_FORMATS = ['qr_code', 'code_128', 'code_39', 'ean_13', 'data_matrix'];

export default function QrScannerModal({ isOpen, onClose, onDetected, isDark = true, allowSampleDemo = false }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const detectorRef = useRef(null);
  const fileInputRef = useRef(null);

  const [status, setStatus] = useState('starting'); // starting | scanning | unsupported | denied | detected
  const [errorMsg, setErrorMsg] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scannedValue, setScannedValue] = useState('');

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return undefined;
    }
    startCamera();
    return () => {
      stopCamera();
    };
  }, [isOpen]);

  async function stopCamera() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
      streamRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }

  async function initDetector() {
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      return null;
    }
    try {
      let formats = SUPPORTED_FORMATS;
      if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
        const avail = await window.BarcodeDetector.getSupportedFormats();
        const filtered = SUPPORTED_FORMATS.filter((f) => avail.includes(f));
        if (filtered.length > 0) formats = filtered;
      }
      return new window.BarcodeDetector({ formats });
    } catch {
      try {
        return new window.BarcodeDetector();
      } catch {
        return null;
      }
    }
  }

  async function startCamera() {
    await stopCamera();
    setErrorMsg('');
    setScannedValue('');
    setStatus('starting');

    if (!navigator?.mediaDevices?.getUserMedia) {
      setStatus('unsupported');
      setErrorMsg('Thiết bị hoặc trình duyệt hiện tại không hỗ trợ mở camera trực tiếp. Bạn có thể chọn ảnh chụp tem DTU bên dưới.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      });
      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === 'function') {
        try {
          const caps = track.getCapabilities();
          if (caps && caps.torch) setTorchSupported(true);
        } catch {
          // ignore
        }
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      const detector = await initDetector();
      detectorRef.current = detector;
      setStatus('scanning');

      if (detector) {
        timerRef.current = setInterval(async () => {
          const video = videoRef.current;
          if (!video || video.readyState < 2) return;
          try {
            const codes = await detector.detect(video);
            if (codes && codes.length > 0) {
              for (const item of codes) {
                const parsed = extractSerialFromScan(item.rawValue);
                if (parsed) {
                  finishSuccess(parsed);
                  break;
                }
              }
            }
          } catch {
            // Bỏ qua khung hình lỗi tạm thời
          }
        }, 160);
      }
    } catch (err) {
      setStatus('denied');
      setErrorMsg(
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
          ? 'Chưa được cấp quyền Camera. Vui lòng cho phép quyền Máy ảnh trong Cài đặt điện thoại để quét mã tem DTU.'
          : 'Không thể khởi động camera sau: ' + (err?.message || 'Lỗi không xác định')
      );
    }
  }

  function finishSuccess(code) {
    setScannedValue(code);
    setStatus('detected');
    stopCamera();
    setTimeout(() => {
      onDetected?.(code);
      onClose?.();
    }, 350);
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      // Thiết bị không cho bật đèn flash khi đang stream
    }
  }

  async function handleImagePick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const detector = detectorRef.current || (await initDetector());
      if (!detector) {
        setErrorMsg('Trình giải mã ảnh tự động chưa sẵn sàng trên thiết bị này. Vui lòng nhập dãy 20 số dưới mã vạch.');
        return;
      }
      const bitmap = await createImageBitmap(file);
      const codes = await detector.detect(bitmap);
      if (codes && codes.length > 0) {
        for (const c of codes) {
          const parsed = extractSerialFromScan(c.rawValue);
          if (parsed) {
            finishSuccess(parsed);
            return;
          }
        }
      }
      setErrorMsg('Không tìm thấy mã QR / mã vạch hợp lệ trong ảnh. Hãy chụp rõ nét phần tem dán trên hông cục Wi-Fi DTU.');
    } catch {
      setErrorMsg('Không đọc được ảnh vừa chọn. Vui lòng thử chụp lại gần hơn.');
    } finally {
      e.target.value = '';
    }
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl overflow-hidden border shadow-2xl ${
          isDark ? 'bg-[#0b1120] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className={`px-4 py-3.5 border-b flex items-center justify-between ${isDark ? 'border-slate-800 bg-[#0f172a]' : 'border-slate-200 bg-slate-50'}`}>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold">Quét Tem QR / Mã Vạch DTU</h3>
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Hướng camera vào tem dán trên bộ thu Wi-Fi hoặc hông biến tần
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl cursor-pointer ${isDark ? 'text-slate-400 hover:bg-slate-800 hover:text-white' : 'text-slate-500 hover:bg-slate-200'}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Khung ngắm Camera */}
        <div className="p-4 space-y-3">
          <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />

            {/* Khung ngắm góc vuông */}
            {status === 'scanning' && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-52 h-52 relative rounded-2xl border border-cyan-400/40 shadow-[0_0_0_9999px_rgba(2,6,23,0.48)]">
                  <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-cyan-400 rounded-tl-xl" />
                  <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-cyan-400 rounded-tr-xl" />
                  <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-cyan-400 rounded-bl-xl" />
                  <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-cyan-400 rounded-br-xl" />
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent animate-pulse" />
                </div>
              </div>
            )}

            {status === 'detected' && (
              <div className="absolute inset-0 bg-emerald-950/85 flex flex-col items-center justify-center gap-2 text-emerald-300 p-4 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                <div className="text-xs font-bold uppercase tracking-wider">Đã nhận diện mã thiết bị</div>
                <div className="font-mono text-sm font-black bg-black/40 px-3 py-1.5 rounded-lg border border-emerald-500/40">
                  {scannedValue}
                </div>
              </div>
            )}

            {torchSupported && status === 'scanning' && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`absolute bottom-3 right-3 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 backdrop-blur-md border cursor-pointer ${
                  torchOn
                    ? 'bg-amber-500/90 text-slate-950 border-amber-300'
                    : 'bg-slate-900/75 text-white border-slate-700'
                }`}
              >
                <Flashlight className="w-3.5 h-3.5" />
                <span>{torchOn ? 'Tắt đèn tủ điện' : 'Bật đèn soi'}</span>
              </button>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <p>{errorMsg}</p>
                {status === 'denied' && (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Thử cấp quyền lại
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Nút phụ: Chọn ảnh chụp tem & Nút Demo cho Reviewer */}
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImagePick}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                isDark
                  ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
                  : 'border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800'
              }`}
            >
              <Upload className="w-3.5 h-3.5 text-cyan-500" />
              <span>Quét từ ảnh chụp tem</span>
            </button>

            {allowSampleDemo && (
              <button
                type="button"
                onClick={() => finishSuccess('96796956562056303625')}
                className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-teal-500 text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Dùng mã tem mẫu</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
