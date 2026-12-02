import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { 
  X, PlusCircle, CheckCircle2, AlertCircle, ShieldCheck, Cpu,
  Wifi, RefreshCw, Radio, Server, Check, ArrowRight, ArrowLeft,
  Signal, ExternalLink, HelpCircle, Laptop, Smartphone, Home, Bluetooth,
  Search, ChevronRight, Activity, Wrench, MapPin, Zap, UserCheck, Link2,
  Battery, SlidersHorizontal, SignalHigh, QrCode
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { bleService, classifyBleDevice } from '../services/bleService';
import { scanDtus, isBleAvailable } from '../services/dtu/dtuBle';
import { pushBackHandler } from '../platform/nativeLifecycle';

const DtuWifiSetup = lazy(() => import('./DtuWifiSetup'));
const QrScannerModal = lazy(() => import('./QrScannerModal'));

export default function ClaimDeviceModal({ isOpen, onClose, onSuccess }) {
  const { user, mode: authMode } = useAuth();
  const { isDark } = useTheme();
  const allowSampleQr = authMode === 'DEMO' || authMode === 'REVIEW_DEMO';
  const [qrTarget, setQrTarget] = useState(null); // 'dtu' | 'sn' | null
  const currentAccount = user?.account || user?.username || 'khach_hang';
  const isHomeowner = user?.role === 'homeowner' || user?.role === 'customer' || user?.userType === 3;

  // Tab 1: 'wifi' (Cài đặt Wi-Fi Datalogger) | Tab 2: 'claim' (Liên kết thiết bị vào tài khoản)
  const [activeTab, setActiveTab] = useState('wifi');

  // ================= TAB 1: WI-FI SETUP (BLUETOOTH) =================
  const [bleStage, setBleStage] = useState('guide'); // 'guide' | 'connected' | 'done'
  const [connectedBleDevice, setConnectedBleDevice] = useState(null);
  const [discoveredBleDevices, setDiscoveredBleDevices] = useState([]);
  const [isScanningBle, setIsScanningBle] = useState(false);
  const [filterOnlySolar, setFilterOnlySolar] = useState(true);
  const scanHandleRef = useRef(null);

  const [detectedDtuCode, setDetectedDtuCode] = useState('');
  const [detectedSn, setDetectedSn] = useState('');
  const [bleError, setBleError] = useState('');
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [showWifiPassword, setShowWifiPassword] = useState(false);
  const [scannedWifis, setScannedWifis] = useState([]);
  const [isScanningWifi, setIsScanningWifi] = useState(false);
  const [wifiConfiguring, setWifiConfiguring] = useState(false);
  const [wifiSuccessData, setWifiSuccessData] = useState(null);

  // ================= TAB 2: LIÊN KẾT THIẾT BỊ (MÃ DTU / SN) =================
  const [dtuCode, setDtuCode] = useState('');
  const [claimScan, setClaimScan] = useState({ on: false, list: [], err: '' });
  const claimStopRef = useRef(null);
  const startClaimBleScan = async () => {
    if (!isBleAvailable()) { setClaimScan({ on: false, list: [], err: 'Quét Bluetooth chỉ chạy trong app Zeno trên điện thoại.' }); return; }
    setClaimScan({ on: true, list: [], err: '' });
    try {
      claimStopRef.current = await scanDtus((d) => {
        if (!d.dtuId) return;
        setClaimScan(s => ({ ...s, list: [...s.list.filter(x => x.deviceId !== d.deviceId), d].sort((a, b) => b.rssi - a.rssi) }));
      }, { durationMs: 12000, onDone: () => setClaimScan(s => ({ ...s, on: false })) });
    } catch (e) { setClaimScan({ on: false, list: [], err: e.message }); }
  };
  const pickClaimDtu = async (d) => {
    try { await claimStopRef.current?.(); } catch { /* bỏ qua */ }
    setClaimScan({ on: false, list: [], err: '' });
    setDtuCode(d.dtuId); setError('');
    handleLookupDtu(d.dtuId);
  };
  const [serialNumber, setSerialNumber] = useState('');
  const [stationName, setStationName] = useState(`Trạm Năng Lượng Nhà ${user?.fullName || currentAccount}`);
  const [customer, setCustomer] = useState(currentAccount);
  
  // Trạng thái tra cứu DTU trên Cloud Hãng
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupError, setLookupError] = useState('');

  // Danh sách đại lý
  const [dealerList, setDealerList] = useState([
    { account: 'tuan_solar', name: 'Đại Lý Tuấn Solar Miền Nam' },
    { account: 'newtech.sg', name: 'Đại Lý Newtech Solar' },
    { account: 'thodien_mientay', name: 'Đại Lý Miền Tây' }
  ]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setActiveTab('wifi');
      setLookupResult(null);
      setLookupError('');
      setError('');
      setSuccessMsg('');
      setBleStage('guide');
      setConnectedBleDevice(null);
      setDiscoveredBleDevices([]);
      setIsScanningBle(false);
      setDetectedDtuCode('');
      setDetectedSn('');
      setBleError('');
      setCustomer(currentAccount);
      setStationName(`Trạm Năng Lượng Nhà ${user?.fullName || currentAccount}`);

    } else {
      handleStopBleScan();
    }
  }, [isOpen, user]);

  // Dọn dẹp BLE khi unmount
  useEffect(() => {
    return () => {
      handleStopBleScan();
    };
  }, []);

  // Quét mạng Wi-Fi thực tế từ máy tính
  const scanWifiNetworks = async () => {
    setIsScanningWifi(true);
    try {
      const res = await api.get('/stations/wifi-scan');
      const list = res?.data || (Array.isArray(res) ? res : []);
      if (Array.isArray(list) && list.length > 0) {
        setScannedWifis(list);
        const preferred = list.find(w => w.isCurrent && w.is24G) || list.find(w => w.isCurrent) || list.find(w => w.is24G) || list[0];
        if (preferred && !ssid) setSsid(preferred.ssid);
      }
    } catch (e) {
      console.warn('Lỗi quét WiFi:', e.message);
    } finally {
      setIsScanningWifi(false);
    }
  };

  // Bắt đầu quét Bluetooth BLE Native / Web
  const handleStartBleScan = async () => {
    setBleError('');
    setIsScanningBle(true);
    setDiscoveredBleDevices([]);

    const result = await bleService.startScan({
      onDeviceDiscovered: (device) => {
        setDiscoveredBleDevices((prev) => {
          const index = prev.findIndex((d) => d.id === device.id);
          if (index >= 0) {
            const updated = [...prev];
            updated[index] = { ...updated[index], ...device };
            return updated;
          }
          return [...prev, device];
        });
      },
      onError: (errorMsg) => {
        setBleError(errorMsg);
        setIsScanningBle(false);
      },
      onScanComplete: () => {
        setIsScanningBle(false);
      }
    });

    if (result && result.stop) {
      scanHandleRef.current = result.stop;
    }
  };

  // Dừng quét Bluetooth
  const handleStopBleScan = async () => {
    if (scanHandleRef.current) {
      try {
        await scanHandleRef.current();
      } catch (e) {}
      scanHandleRef.current = null;
    }
    await bleService.stopScan();
    setIsScanningBle(false);
  };

  // Chọn và ghép nối thiết bị BLE được phát hiện
  const handleSelectBleDevice = (device) => {
    handleStopBleScan();
    setConnectedBleDevice(device);
    setBleStage('connected');

    if (device.extractedDtu) {
      const dtu = device.extractedDtu;
      const sn = dtu.length >= 10 ? `${dtu.slice(0, 10)}-1` : `${dtu}-1`;
      setDetectedDtuCode(dtu);
      setDetectedSn(sn);
      setDtuCode(dtu);
      setSerialNumber(sn);
    }
  };

  // Gửi cấu hình Wi-Fi xuống Inverter
  const handleSendWifiConfig = async (e) => {
    e.preventDefault();
    if (!ssid.trim()) {
      setBleError('Vui lòng nhập tên mạng Wi-Fi (SSID) 2.4GHz!');
      return;
    }

    setWifiConfiguring(true);
    setBleError('');

    try {
      const res = await api.post('/stations/wifi-config', {
        ssid: ssid.trim(),
        password: password.trim(),
        mode: connectedBleDevice ? 'ble' : 'smartconfig',
        dtuSerial: dtuCode || detectedDtuCode || connectedBleDevice?.id || ''
      });

      // Chỉ báo thành công khi server xác nhận thật (không còn dữ liệu thành công giả)
      if (!res || res.success !== true || !res.data) {
        throw new Error(res?.message || 'DTU chưa xác nhận nhận cấu hình Wi-Fi');
      }
      setWifiSuccessData(res.data);
      setBleStage('done');

      // Tự động chuyển DTU / SN sang tab liên kết tài khoản
      if (detectedDtuCode) {
        setDtuCode(detectedDtuCode);
        setSerialNumber(detectedSn || `${detectedDtuCode.slice(0, 10)}-1`);
      }
    } catch (err) {
      setBleError(err.response?.data?.message || err.message || 'Lỗi gửi cấu hình Wi-Fi');
    } finally {
      setWifiConfiguring(false);
    }
  };

  // Chuyển sang Tab 2 với mã DTU / SN đã được thu nạp sẵn
  const handleProceedToClaim = () => {
    setActiveTab('claim');
    if (dtuCode.trim() || detectedDtuCode) {
      handleLookupDtu(dtuCode.trim() || detectedDtuCode);
    }
  };

  // Tra cứu mã DTU trực tiếp từ máy chủ hãng
  const handleLookupDtu = async (overrideCode = null) => {
    const codeToQuery = (overrideCode || dtuCode).trim();
    if (!codeToQuery) {
      setLookupError('Vui lòng nhập Mã DTU (20 số) hoặc Serial Number để tra cứu!');
      return;
    }

    setIsLookingUp(true);
    setLookupError('');
    setLookupResult(null);

    try {
      const res = await api.post('/stations/lookup-dtu', { dtuCode: codeToQuery });
      if (res.found && res.data) {
        setLookupResult(res.data);
        if (res.data.stationName) {
          setStationName(res.data.stationName);
        }
        if (res.data.devices?.[0]?.serialNumber) {
          setSerialNumber(res.data.devices[0].serialNumber);
        }
      } else {
        setLookupError(res.message || 'Không tìm thấy trạm nào khớp với mã DTU này trên máy chủ hãng.');
      }
    } catch (err) {
      setLookupError(err.response?.data?.message || err.message || 'Lỗi kết nối máy chủ khi tra cứu DTU');
    } finally {
      setIsLookingUp(false);
    }
  };

  // Xử lý nạp thiết bị vào hệ thống và liên kết cho tài khoản hiện tại
  const handleSubmitClaim = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const cleanDtu = dtuCode.trim();
    const cleanSn = serialNumber.trim() || (cleanDtu.length >= 10 ? `${cleanDtu.slice(0, 10)}-1` : cleanDtu);

    if (!cleanDtu && !cleanSn) {
      return setError('Vui lòng nhập Mã DTU Datalogger (20 số) hoặc Serial Number Biến Tần!');
    }

    try {
      setLoading(true);
      const res = await api.post('/stations/claim-device', {
        serialNumber: cleanSn,
        dtuCode: cleanDtu || cleanSn,
        stationName: stationName.trim() || lookupResult?.stationName || `Trạm DTU ${cleanDtu.slice(-6)}`,
        // Đại lý phụ trách do server tự xác định theo tài khoản đang đăng nhập (không gửi từ app)
      });

      if (res.code === 0 || res.success) {
        setSuccessMsg(res.message || `⚡ Liên kết thiết bị thành công vào tài khoản @${currentAccount}!`);
        setTimeout(() => {
          if (onSuccess) onSuccess();
          onClose();
        }, 1200);
      } else {
        setError(res.message || 'Không thể liên kết thiết bị');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Lỗi kết nối máy chủ');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    return pushBackHandler(() => {
      if (onClose) onClose();
      return true;
    });
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in font-['Plus_Jakarta_Sans',sans-serif]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-max(env(safe-area-inset-top,0px),0.75rem))] sm:max-h-[90vh] safe-bottom-pb animate-sheet-up transition-colors duration-300 ${
          isDark ? 'bg-[#0c1222] border border-slate-800/90 text-white' : 'bg-white border border-slate-200 text-slate-900'
        }`}
      >
        <div className="pt-2 pb-0.5 sm:hidden flex justify-center shrink-0">
          <div className={`w-10 h-1 rounded-full ${isDark ? 'bg-slate-700' : 'bg-slate-300'}`} />
        </div>
        
        {/* Header Modal */}
        <div className={`p-4 border-b flex items-center justify-between ${
          isDark ? 'border-slate-800/90 bg-[#0e1628]' : 'border-slate-200 bg-slate-50'
        }`}>
          <div className="flex items-center space-x-3 min-w-0 pr-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/20 via-teal-500/20 to-emerald-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
              <Wifi className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className={`text-base font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  Cài Đặt Wi-Fi & Liên Kết Thiết Bị
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30">
                  DÀNH CHO CHỦ TRẠM
                </span>
              </div>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'} truncate mt-0.5`}>
                Thiết lập kết nối mạng và liên kết Inverter vào tài khoản <strong className="text-emerald-500">@{currentAccount}</strong>
              </p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className={`p-2 rounded-xl transition cursor-pointer shrink-0 ${
              isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2 Tabs Chuyển Đổi (Tab 1: Wi-Fi, Tab 2: Liên kết thiết bị) */}
        <div className={`flex border-b p-1.5 gap-1.5 ${isDark ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-100'}`}>
          <button
            type="button"
            onClick={() => setActiveTab('wifi')}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
              activeTab === 'wifi'
                ? isDark
                  ? 'bg-gradient-to-r from-cyan-500/20 to-teal-500/10 text-cyan-300 border border-cyan-500/30 shadow-lg'
                  : 'bg-white text-cyan-700 border border-cyan-300 shadow-sm'
                : isDark ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-900' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
            }`}
          >
            <Wifi className="w-4 h-4 text-cyan-500" />
            <span>1. Cài Đặt Wi-Fi Datalogger</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('claim')}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
              activeTab === 'claim'
                ? isDark
                  ? 'bg-gradient-to-r from-emerald-500/20 to-teal-500/10 text-emerald-300 border border-emerald-500/30 shadow-lg'
                  : 'bg-white text-emerald-700 border border-emerald-300 shadow-sm'
                : isDark ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-900' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
            }`}
          >
            <Link2 className="w-4 h-4 text-emerald-500" />
            <span>2. Liên Kết Thiết Bị & Trạm</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="overflow-y-auto ios-scroll p-4 sm:p-5 flex-1 space-y-4">

          {/* ========================================================= */}
          {/* ========== TAB 1: CÀI ĐẶT WI-FI DATALOGGER ============== */}
          {/* ========================================================= */}
          {activeTab === 'wifi' && (
            <Suspense fallback={<div className="py-10 text-center text-xs text-slate-400">Đang tải bộ kết nối Bluetooth DTU...</div>}>
              <DtuWifiSetup
                isDark={isDark}
                onDtuDetected={(id) => setDtuCode(id)}
                onUseDtu={(id) => { setDtuCode(id); setActiveTab('claim'); handleLookupDtu(id); }}
              />
            </Suspense>
          )}

          {/* ========================================================= */}
          {/* ========== TAB 2: LIÊN KẾT THIẾT BỊ VÀO TÀI KHOẢN ======= */}
          {/* ========================================================= */}
          {activeTab === 'claim' && (
            <form onSubmit={handleSubmitClaim} className="space-y-4 animate-fade-in">
              
              {/* Badge gắn chặt tài khoản người dùng cuối */}
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-emerald-500" />
                  <span className={`font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                    Tài khoản liên kết:
                  </span>
                </div>
                <span className="font-extrabold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 px-2.5 py-0.5 rounded-full border border-emerald-500/25">
                  @{currentAccount}
                </span>
              </div>

              {/* Ô nhập mã DTU */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold flex items-center justify-between ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                  <span>Mã DTU Datalogger:</span>
                  <span className="text-[10px] text-amber-500 font-semibold">* Tự điền từ QR, Bluetooth hoặc tem máy</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button type="button" onClick={startClaimBleScan} disabled={claimScan.on}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-teal-500 text-white flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer">
                    <Bluetooth className="w-4 h-4 shrink-0" /> <span>{claimScan.on ? 'Đang tìm gần bạn…' : 'Quét Bluetooth'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrTarget('dtu')}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-2 cursor-pointer transition ${
                      isDark
                        ? 'border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300'
                        : 'border-cyan-300 bg-cyan-50 hover:bg-cyan-100 text-cyan-700'
                    }`}
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>Quét tem QR / Mã vạch</span>
                  </button>
                </div>
                {claimScan.err && <p className="text-[11px] text-red-500">{claimScan.err}</p>}
                {claimScan.list.map(d => (
                  <button key={d.deviceId} type="button" onClick={() => pickClaimDtu(d)}
                    className={`w-full p-2.5 rounded-xl border text-left text-xs flex items-center justify-between ${isDark ? 'border-slate-700 hover:bg-slate-800 text-white' : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-900'}`}>
                    <span className="font-mono font-bold">ID: {d.dtuId}</span>
                    <span className="text-slate-400">{d.rssi} dBm ›</span>
                  </button>
                ))}
                <input
                  type="text"
                  value={dtuCode}
                  onChange={(e) => {
                    setDtuCode(e.target.value);
                    setError('');
                  }}
                  placeholder="VD: 96796956562056303625"
                  className={`w-full py-2.5 px-3.5 rounded-xl text-sm font-mono font-bold transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                    isDark 
                      ? 'bg-[#11192d] border border-slate-700 text-white placeholder-slate-500' 
                      : 'bg-white border border-slate-300 text-slate-900 placeholder-slate-400'
                  }`}
                />
              </div>

              {/* Tên trạm hiển thị */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                  Tên Trạm / Dự Án:
                </label>
                <input
                  type="text"
                  value={stationName}
                  onChange={(e) => setStationName(e.target.value)}
                  placeholder="VD: Trạm Năng Lượng Nhà Tôi"
                  className={`w-full py-2.5 px-3.5 rounded-xl text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                    isDark 
                      ? 'bg-[#11192d] border border-slate-700 text-white placeholder-slate-500' 
                      : 'bg-white border border-slate-300 text-slate-900 placeholder-slate-400'
                  }`}
                />
              </div>

              {/* Số Serial Inverter */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                    Mã Serial Number Biến Tần (SN):
                  </label>
                  <button
                    type="button"
                    onClick={() => setQrTarget('sn')}
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border flex items-center gap-1 cursor-pointer ${
                      isDark
                        ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-cyan-300'
                        : 'border-slate-300 bg-slate-100 hover:bg-slate-200 text-cyan-700'
                    }`}
                  >
                    <QrCode className="w-3 h-3" /> Quét SN
                  </button>
                </div>
                <input
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  placeholder="VD: 9679695656-1 hoặc 3528214760-1"
                  className={`w-full py-2.5 px-3.5 rounded-xl text-sm font-mono font-medium transition focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                    isDark 
                      ? 'bg-[#11192d] border border-slate-700 text-white placeholder-slate-500' 
                      : 'bg-white border border-slate-300 text-slate-900 placeholder-slate-400'
                  }`}
                />
              </div>

              {error && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs rounded-xl flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {/* Nút Submit: Đổi tên thành "🔗 Liên Kết Tài Khoản" */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold text-sm shadow-xl shadow-emerald-500/20 flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <Link2 className="w-4 h-4" />
                  <span>{loading ? 'Đang liên kết...' : '🔗 Liên Kết Tài Khoản'}</span>
                </button>
              </div>
            </form>
          )}

        </div>

        {qrTarget && (
          <Suspense fallback={null}>
            <QrScannerModal
              isOpen={Boolean(qrTarget)}
              onClose={() => setQrTarget(null)}
              isDark={isDark}
              allowSampleDemo={allowSampleQr}
              onDetected={(code) => {
                if (qrTarget === 'sn') {
                  setSerialNumber(code);
                } else {
                  setDtuCode(code);
                  setError('');
                  handleLookupDtu(code);
                }
                setQrTarget(null);
              }}
            />
          </Suspense>
        )}

      </div>
    </div>
  );
}
