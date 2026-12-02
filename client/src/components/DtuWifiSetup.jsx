import React, { useEffect, useRef, useState } from 'react';
import {
  Bluetooth, Wifi, RefreshCw, CheckCircle2, AlertCircle, Lock, Eye, EyeOff,
  ChevronRight, Loader2, Radio, ArrowLeft, Signal, Link2, X, QrCode
} from 'lucide-react';
import { DtuSession } from '../services/dtu/dtuProtocol';
import { provisionWifi, STEP } from '../services/dtu/wifiProvision';
import { scanDtus, connectDtu, isBleAvailable } from '../services/dtu/dtuBle';
import { isUdpAvailable, getWifiInfo, openSoftApTransport } from '../services/dtu/dtuUdp';
import { useAuth } from '../contexts/AuthContext';
import QrScannerModal from './QrScannerModal';

/**
 * Cấu hình Wi-Fi cho datalogger — cùng giao thức với app Sun Wise.
 * Cách 1: Bluetooth (datalogger tên "SSL_…").  Cách 2: SoftAP (điện thoại vào Wi-Fi của datalogger).
 */
export default function DtuWifiSetup({ isDark, onUseDtu, onDtuDetected }) {
  const { mode: authMode } = useAuth();
  const allowVirtualDtu = authMode === 'DEMO' || authMode === 'REVIEW_DEMO';
  const [mode, setMode] = useState(null);          // 'ble' | 'softap' | 'virtual'
  const [isVirtualSession, setIsVirtualSession] = useState(false);
  const [stage, setStage] = useState('scan');    // choose | scan | connecting | dtuid | blekey | wifi | running | result
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // BLE
  const [devices, setDevices] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const stopScanRef = useRef(null);

  // phiên
  const sessionRef = useRef(null);
  const [dtuId, setDtuId] = useState('');
  const [dtuIdInput, setDtuIdInput] = useState('');
  const [pendingTransport, setPendingTransportState] = useState(null);
  const pendingRef = useRef(null);
  const setPendingTransport = (t) => { pendingRef.current = t; setPendingTransportState(t); };
  const [bleKey, setBleKey] = useState('');
  const [qrOpen, setQrOpen] = useState(false);

  // Wi-Fi
  const [ssidList, setSsidList] = useState(null);
  const [loadingSsid, setLoadingSsid] = useState(false);
  const [ssid, setSsid] = useState('');
  const [wifiKey, setWifiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [progress, setProgress] = useState([]);
  const [result, setResult] = useState(null);
  const cancelRef = useRef({ cancelled: false });
  const [logLines, setLogLines] = useState([]);

  const log = (s) => setLogLines(l => [...l.slice(-60), `${new Date().toLocaleTimeString()}  ${s}`]);

  const card = `p-4 rounded-2xl border ${isDark ? 'bg-[#11192d] border-slate-800' : 'bg-slate-50 border-slate-200'}`;
  const title = `text-sm font-bold ${isDark ? 'text-white' : 'text-slate-900'}`;
  const muted = `text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`;
  const input = `w-full px-3 py-2.5 rounded-xl text-sm border outline-none focus:border-cyan-500 ${isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`;
  const btn = 'px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  const btnPrimary = `${btn} bg-gradient-to-r from-cyan-500 to-teal-500 text-white hover:brightness-110`;
  const btnGhost = `${btn} border ${isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'}`;

  useEffect(() => { if (isBleAvailable()) startBle(); return () => { cleanup(); }; }, []);

  async function cleanup() {
    cancelRef.current.cancelled = true;
    try { await stopScanRef.current?.(); } catch { /* bỏ qua */ }
    stopScanRef.current = null;
    try { sessionRef.current?.close(); } catch { /* bỏ qua */ }
    sessionRef.current = null;
    try { pendingRef.current?.close(); } catch { /* bỏ qua */ }
    pendingRef.current = null;
  }

  async function resetAll() {
    await cleanup();
    setMode(null); setIsVirtualSession(false); setStage('scan'); setError(''); setInfo('');
    setDevices([]); setScanning(false); setDtuId(''); setDtuIdInput(''); setBleKey('');
    setSsidList(null); setSsid(''); setWifiKey(''); setProgress([]); setResult(null); setPendingTransport(null);
    if (isBleAvailable()) startBle();
  }

  async function startVirtualDemoDtu() {
    await cleanup();
    setError('');
    setMode('ble');
    setIsVirtualSession(true);
    setStage('connecting');
    setInfo('Đang kết nối bộ thu mẫu SSL_DEMO_8801…');
    try {
      const { connectVirtualDtu, VIRTUAL_DTU_DEVICE } = await import('../services/dtu/dtuVirtualSim.js');
      const transport = connectVirtualDtu({ log });
      await beginSession(transport, VIRTUAL_DTU_DEVICE.dtuId, true);
    } catch (e) {
      setStage('scan');
      setError(e.message || 'Không khởi tạo được bộ thu mẫu.');
    }
  }

  // ---------------- Bluetooth ----------------
  async function startBle() {
    if (!isBleAvailable()) {
      setError('Trình duyệt web không truy cập trực tiếp được Bluetooth BLE của bộ thu Wi-Fi Datalogger — vui lòng mở tính năng này trực tiếp trên ứng dụng di động Zeno Solar.');
      return;
    }
    setMode('ble'); setStage('scan'); setError(''); setDevices([]);
    log('Bắt đầu quét Bluetooth');
    setScanning(true);
    try {
      stopScanRef.current = await scanDtus((dev) => {
        setDevices(prev => {
          const others = prev.filter(d => d.deviceId !== dev.deviceId);
          return [...others, dev].sort((a, b) => (b.isDtu - a.isDtu) || (b.rssi - a.rssi));
        });
      }, { onDone: () => setScanning(false) });
    } catch (e) {
      setScanning(false);
      setError((e.message || 'Không quét được Bluetooth.') + ' — Kiểm tra: đã bật Bluetooth trên điện thoại và đã cấp quyền Bluetooth cho ứng dụng Zeno Solar trong mục Cài đặt.');
    }
  }

  async function pickBleDevice(dev) {
    try { await stopScanRef.current?.(); } catch { /* bỏ qua */ }
    setScanning(false);
    setStage('connecting'); setError('');
    setInfo(`Đang kết nối ${dev.name || dev.deviceId}…`);
    try {
      const transport = await connectDtu(dev.deviceId, {
        log,
        onDisconnect: () => setInfo(i => (stageRef.current === 'running' ? 'Bluetooth bị ngắt, datalogger có thể đang khởi động lại Wi-Fi…' : i))
      });
      log(`Đã kết nối BLE ${dev.name}`);
      if (dev.dtuId) await beginSession(transport, dev.dtuId, true);
      else { setPendingTransport(transport); setStage('dtuid'); setInfo(''); }
    } catch (e) {
      setStage('scan');
      setError(e.message || 'Kết nối Bluetooth thất bại.');
    }
  }

  // ---------------- SoftAP (UDP 10.10.100.254:58899 trên Android) ----------------
  async function startSoftAp() {
    await cleanup();
    setMode('softap');
    setIsVirtualSession(false);
    setStage('connecting');
    setError('');
    setInfo('Đang tìm datalogger trên mạng Wi-Fi nội bộ…');
    try {
      const wi = await getWifiInfo();
      if (!wi.onWifi) {
        throw new Error('Điện thoại chưa kết nối Wi-Fi. Hãy vào Cài đặt > Wi-Fi, chọn mạng do datalogger phát (mật khẩu in trên tem) rồi thử lại.');
      }
      if (wi.ip && !wi.ip.startsWith('10.10.100.')) {
        log(`IP điện thoại ${wi.ip} — lưu ý kiểm tra đã vào đúng Wi-Fi của datalogger chưa`);
      }
      const transport = await openSoftApTransport({ log });
      const beaconId = await new Promise((resolve) => {
        const off = transport.onText((t) => {
          try {
            const j = JSON.parse(t);
            if (j?.CID === 30030 && j.DTUID) { off(); resolve(String(j.DTUID)); }
          } catch { /* gói mã hóa */ }
        });
        setTimeout(() => { off(); resolve(''); }, 6000);
      });
      if (beaconId) {
        await beginSession(transport, beaconId, false);
      } else {
        log('Chưa nhận được gói chào tự động, chuyển sang nhập hoặc quét QR mã DTU');
        setPendingTransport(transport);
        setStage('dtuid');
        setInfo('');
      }
    } catch (e) {
      setStage('scan');
      setError(e.message || 'Không kết nối được datalogger qua Wi-Fi SoftAP.');
    }
  }

  // ---------------- Phiên ----------------
  const stageRef = useRef(stage);
  useEffect(() => { stageRef.current = stage; }, [stage]);

  async function beginSession(transport, id, viaBle) {
    const s = new DtuSession(transport, id, { log });
    sessionRef.current = s;
    setPendingTransport(null);
    setDtuId(id);
    onDtuDetected?.(id);
    setInfo('Đang đọc thông tin datalogger…');
    setStage('connecting');
    if (viaBle) {
      const en = await s.checkBleKeyEnabled();
      if (en === null) {
        setError('Datalogger không trả lời. Mã DTU có thể sai (khóa mã hóa tính từ mã DTU) hoặc máy ở quá xa.');
        setStage('dtuid'); setDtuIdInput(id); setPendingTransport(transport);
        s._unsub?.(); sessionRef.current = null;
        return;
      }
      if (en) { setStage('blekey'); setInfo(''); return; }
    }
    await loadSsids(s);
  }

  async function submitDtuId() {
    const id = dtuIdInput.replace(/\s/g, '');
    if (!/^\d{20}$/.test(id) && !/^[0-9a-fA-F]{8,32}$/.test(id)) {
      setError('Mã DTU trên tem datalogger thường gồm 20 chữ số.');
      return;
    }
    setError('');
    await beginSession(pendingTransport, id, mode === 'ble');
  }

  async function submitBleKey() {
    if (bleKey.length < 8 || bleKey.length > 16) { setError('Mật khẩu Bluetooth gồm 8–16 ký tự.'); return; }
    setError(''); setInfo('Đang xác thực…'); setStage('connecting');
    const ok = await sessionRef.current.verifyBleKey(bleKey);
    if (!ok) { setStage('blekey'); setInfo(''); setError('Sai mật khẩu Bluetooth, hãy nhập lại.'); return; }
    await loadSsids(sessionRef.current);
  }

  async function loadSsids(s = sessionRef.current) {
    setStage('wifi'); setInfo(''); setLoadingSsid(true);
    try {
      const list = await s.getSsidList();
      setSsidList(list || []);
      if (!list) setError('Datalogger chưa trả danh sách Wi-Fi. Bạn có thể nhập tên mạng bằng tay.');
      else setError('');
    } finally {
      setLoadingSsid(false);
    }
  }

  async function startProvision() {
    if (!ssid.trim()) { setError('Hãy chọn hoặc nhập tên Wi-Fi (SSID).'); return; }
    if (wifiKey && (wifiKey.length < 8 || wifiKey.length > 63)) { setError('Mật khẩu Wi-Fi phải từ 8 đến 63 ký tự.'); return; }
    setError(''); setProgress([]); setResult(null); setStage('running');
    cancelRef.current = { cancelled: false };
    const timingOpt = isVirtualSession
      ? (await import('../services/dtu/dtuVirtualSim.js')).VIRTUAL_PROVISION_TIMING
      : undefined;
    const r = await provisionWifi(sessionRef.current, {
      ssid: ssid.trim(), key: wifiKey, signal: cancelRef.current,
      ...(timingOpt ? { timing: timingOpt } : {}),
      onProgress: (p) => setProgress(prev => {
        const last = prev[prev.length - 1];
        if (last && last.step === p.step && last.message === p.message) return prev;
        return [...prev, p];
      })
    });
    setResult(r); setStage('result');
  }

  // ---------------- Giao diện ----------------
  
  return (
    <div className="space-y-4 animate-fade-in">
      {/* Thanh 3 bước */}
      <div className="flex items-center gap-2">
        {['Tìm datalogger', 'Chọn Wi-Fi', 'Hoàn tất'].map((label, i) => {
          const cur = ['scan', 'connecting', 'dtuid', 'blekey'].includes(stage) ? 0 : stage === 'wifi' ? 1 : 2;
          const done = i < cur, active = i === cur;
          return (
            <div key={label} className="flex-1 flex flex-col items-center gap-1">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${done ? 'bg-emerald-500 text-white' : active ? 'bg-cyan-500 text-white' : isDark ? 'bg-slate-800 text-slate-500' : 'bg-slate-200 text-slate-500'}`}>
                {done ? <CheckCircle2 className="w-4 h-4" /> : i + 1}
              </div>
              <span className={`text-[11px] font-semibold ${active ? (isDark ? 'text-cyan-300' : 'text-cyan-700') : muted}`}>{label}</span>
            </div>
          );
        })}
      </div>

      {!isBleAvailable() && stage === 'scan' && (
        <div className={`${card} text-center space-y-3`}>
          <Bluetooth className="w-8 h-8 mx-auto text-cyan-500" />
          <div className={title}>Mở bằng ứng dụng Zeno Solar trên điện thoại</div>
          <p className={muted}>Kết nối Wi-Fi cho datalogger sử dụng Bluetooth tầm ngắn của điện thoại. Trên trình duyệt bạn vẫn có thể liên kết mã thiết bị ở tab 2.</p>
          {allowVirtualDtu && (
            <button
              type="button"
              onClick={startVirtualDemoDtu}
              className={`${btnPrimary} w-full !py-3 flex items-center justify-center gap-2`}
            >
              <Radio className="w-4 h-4" />
              <span>Thử nghiệm với Datalogger mẫu (SSL_DEMO_8801)</span>
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs flex gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> <span>{error}</span>
        </div>
      )}
      {info && !error && (
        <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-600 dark:text-cyan-300 text-xs flex gap-2 items-center">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" /> <span>{info}</span>
        </div>
      )}

      {stage === 'scan' && isBleAvailable() && (
        <div className={`${card} space-y-3`}>
          <div className="text-center space-y-1 py-2">
            <div className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center bg-cyan-500/15 text-cyan-500 ${scanning ? 'animate-pulse' : ''}`}>
              <Bluetooth className="w-7 h-7" />
            </div>
            <div className={title}>{scanning ? 'Đang tìm datalogger gần bạn…' : devices.some(d => d.isDtu) ? 'Chọn datalogger cần cài Wi-Fi' : 'Chưa thấy datalogger'}</div>
            <p className={muted}>Bật Bluetooth, đứng cách datalogger dưới 3 m và tắt app Sun Wise nếu đang mở.</p>
          </div>
          <div className="space-y-2">
            {devices.filter(d => d.isDtu).map(d => (
              <button key={d.deviceId} type="button" onClick={() => pickBleDevice(d)}
                className={`w-full p-4 rounded-xl border-2 flex items-center gap-3 text-left transition active:scale-[0.99] ${isDark ? 'border-cyan-500/30 bg-cyan-500/5 hover:bg-cyan-500/10' : 'border-cyan-200 bg-cyan-50 hover:bg-cyan-100'}`}>
                <Signal className="w-5 h-5 text-cyan-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className={`text-[11px] ${muted}`}>ID datalogger</div>
                  <div className={`text-base font-bold font-mono truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>{d.dtuId || d.name}</div>
                </div>
                <span className="text-xs font-bold text-cyan-600 dark:text-cyan-300 flex items-center">Chọn <ChevronRight className="w-4 h-4" /></span>
              </button>
            ))}
          </div>
          {!scanning && (
            <button type="button" onClick={startBle} className={`${btnPrimary} w-full !py-3 flex items-center justify-center gap-2`}>
              <RefreshCw className="w-4 h-4" /> Tìm lại qua Bluetooth
            </button>
          )}
          {isUdpAvailable() && (
            <button
              type="button"
              onClick={startSoftAp}
              className={`${btnGhost} w-full !py-2.5 flex items-center justify-center gap-2`}
            >
              <Wifi className="w-4 h-4 text-teal-500" />
              <span>Cách 2: Kết nối qua Wi-Fi do Datalogger phát (SoftAP)</span>
            </button>
          )}
          {allowVirtualDtu && !devices.some(d => d.isDtu) && (
            <button
              type="button"
              onClick={startVirtualDemoDtu}
              className={`${btnGhost} w-full !py-2.5 flex items-center justify-center gap-2`}
            >
              <Radio className="w-4 h-4 text-cyan-500" />
              <span>Kết nối Datalogger mẫu (SSL_DEMO_8801)</span>
            </button>
          )}
        </div>
      )}

      {stage === 'dtuid' && (
        <div className={`${card} space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <div className={title}>Nhập hoặc quét mã DTU trên tem</div>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className={`${btnGhost} !py-1.5 !px-3 flex items-center gap-1.5`}
            >
              <QrCode className="w-3.5 h-3.5 text-cyan-500" />
              <span>Quét QR</span>
            </button>
          </div>
          <p className={muted}>Khóa mã hóa lệnh được tính từ mã DTU, nên phải nhập đúng (thường 20 chữ số).</p>
          <input className={input} inputMode="numeric" value={dtuIdInput} onChange={e => setDtuIdInput(e.target.value)} placeholder="VD: 12345678901234567890" />
          <div className="flex gap-2">
            <button type="button" onClick={submitDtuId} className={`${btnPrimary} flex-1`}>Tiếp tục</button>
            <button type="button" onClick={resetAll} className={btnGhost}>Quay lại</button>
          </div>
        </div>
      )}

      {stage === 'blekey' && (
        <div className={`${card} space-y-3`}>
          <div className={`${title} flex items-center gap-2`}><Lock className="w-4 h-4 text-amber-500" /> Datalogger có đặt mật khẩu Bluetooth</div>
          <p className={muted}>Nhập mật khẩu quản lý (8–16 ký tự) đã đặt cho datalogger này.</p>
          <input className={input} type="password" value={bleKey} onChange={e => setBleKey(e.target.value)} placeholder="Mật khẩu Bluetooth" />
          <button type="button" onClick={submitBleKey} className={btnPrimary}>Xác thực</button>
        </div>
      )}

      {(stage === 'wifi' || stage === 'running' || stage === 'result') && dtuId && (
        <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${isDark ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-emerald-300 bg-emerald-50 text-emerald-700'}`}>
          <CheckCircle2 className="w-4 h-4" /> Đã kết nối datalogger <b>{dtuId}</b> qua {mode === 'ble' ? 'Bluetooth' : 'SoftAP'}
        </div>
      )}

      {stage === 'wifi' && (
        <div className={`${card} space-y-3`}>
          <div className="flex items-center justify-between">
            <div>
              <div className={title}>Chọn Wi-Fi nhà bạn</div>
              <div className={muted}>Chỉ mạng 2.4 GHz · <button type="button" onClick={resetAll} className="underline">chọn datalogger khác</button></div>
            </div>
            <button type="button" onClick={() => loadSsids()} disabled={loadingSsid} className={`${btnGhost} !py-1.5 flex items-center gap-1`}>
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSsid ? 'animate-spin' : ''}`} /> Quét
            </button>
          </div>
          {loadingSsid && <p className={muted}>Datalogger đang quét Wi-Fi xung quanh (tối đa 8 giây)…</p>}
          {ssidList && ssidList.length > 0 && (
            <div className="max-h-48 overflow-y-auto space-y-1.5 custom-scrollbar">
              {ssidList.map(w => (
                <button key={w.ssid} type="button" onClick={() => setSsid(w.ssid)}
                  className={`w-full px-3 py-3 rounded-xl border flex items-center gap-2 text-left text-sm ${ssid === w.ssid ? 'border-cyan-500 bg-cyan-500/10' : isDark ? 'border-slate-700' : 'border-slate-200 bg-white'}`}>
                  <Signal className="w-3.5 h-3.5 text-cyan-500" />
                  <span className={`flex-1 truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>{w.ssid}</span>
                  {w.secu !== null && Number(w.secu) !== 0 && <Lock className="w-3 h-3 text-slate-400" />}
                </button>
              ))}
            </div>
          )}
          <input className={input} value={ssid} onChange={e => setSsid(e.target.value)} placeholder="Hoặc gõ tên Wi-Fi" />
          <div className="relative">
            <input className={`${input} pr-10`} type={showKey ? 'text' : 'password'} value={wifiKey} onChange={e => setWifiKey(e.target.value)} placeholder="Mật khẩu Wi-Fi" />
            <button type="button" onClick={() => setShowKey(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button type="button" onClick={startProvision} disabled={!ssid.trim()} className={`${btnPrimary} w-full !py-3.5 !text-sm`}>Kết nối Wi-Fi</button>
        </div>
      )}

      {(stage === 'running' || stage === 'result') && (
        <div className={`${card} space-y-2`}>
          <div className="flex items-center justify-between">
            <div className={title}>Tiến trình</div>
            {stage === 'running' && (
              <button type="button" onClick={() => { cancelRef.current.cancelled = true; }} className={`${btnGhost} !py-1.5 flex items-center gap-1`}><X className="w-3.5 h-3.5" /> Hủy</button>
            )}
          </div>
          {progress.map((p, i) => (
            <div key={i} className="flex gap-2 text-xs items-start">
              {p.step === STEP.FAILED || p.step === STEP.CANCELLED ? <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                : p.step === STEP.SERVER_OK ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                : i === progress.length - 1 && stage === 'running' ? <Loader2 className="w-4 h-4 animate-spin text-cyan-500 shrink-0" />
                : <CheckCircle2 className="w-4 h-4 text-cyan-500 shrink-0" />}
              <span className={isDark ? 'text-slate-200' : 'text-slate-700'}>{p.message}</span>
            </div>
          ))}
          {stage === 'result' && result && (
            <div className="pt-2 flex flex-wrap gap-2">
              {(result.ok || result.code === 802) ? (
                <button type="button" onClick={() => onUseDtu?.(dtuId)} className={`${btnPrimary} flex items-center gap-1.5`}>
                  <Link2 className="w-3.5 h-3.5" /> Liên kết datalogger {dtuId} vào tài khoản
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => { setStage('wifi'); setProgress([]); }} className={btnPrimary}>Sửa Wi-Fi và thử lại</button>
                  <button type="button" onClick={resetAll} className={btnGhost}>Làm lại từ đầu</button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {logLines.length > 0 && (
        <details className={`text-[10px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
          <summary className="cursor-pointer">Nhật ký kỹ thuật ({logLines.length})</summary>
          <pre className="whitespace-pre-wrap mt-1 max-h-40 overflow-y-auto">{logLines.join('\n')}</pre>
        </details>
      )}

      <QrScannerModal
        isOpen={qrOpen}
        onClose={() => setQrOpen(false)}
        isDark={isDark}
        allowSampleDemo={allowVirtualDtu}
        onDetected={(code) => {
          setDtuIdInput(code);
          setError('');
        }}
      />
    </div>
  );
}
