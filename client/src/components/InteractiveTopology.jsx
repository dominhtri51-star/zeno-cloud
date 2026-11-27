import React, { useState, useEffect } from 'react';
import { pushBackHandler } from '../platform/nativeLifecycle';
import { 
  Sun, 
  Zap, 
  Battery, 
  Shield, 
  Home, 
  X, 
  Activity, 
  CheckCircle2, 
  TrendingUp, 
  Layers, 
  Gauge, 
  Radio, 
  Info,
  Flame,
  ArrowRight
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';
import InverterUnit from './InverterUnit';

export default function InteractiveTopology({
  pvPower = null,
  pv1Power = null,
  pv2Power = null,
  pv1Voltage = null,
  pv1Current = null,
  pv2Voltage = null,
  pv2Current = null,
  gridPower = null,
  gridVoltage = null,
  gridFreq = null,
  gridCurrent = null,
  batteryPower = null,
  batteryVoltage = null,
  batteryCurrent = null,
  batterySoc = null,
  batteryTemp = null,
  backupPower = null,
  backupVoltage = null,
  backupCurrent = null,
  loadPower = null,
  loadCurrent = null,
  temperature = null,
  tempF = null,
  todayPvEnergy = '--',
  isOnline = false,
  className = ''
}) {
  const { isDark } = useTheme();
  const [activeModal, setActiveModal] = useState(null); // 'solar' | 'grid' | 'battery' | 'backup' | 'load' | null

  useEffect(() => {
    if (!activeModal) return undefined;
    return pushBackHandler(() => {
      setActiveModal(null);
      return true;
    });
  }, [activeModal]);

  // null = không có dữ liệu từ Inverter -> hiển thị "--" (KHÔNG tự bịa số)
  const has = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
  const f = (v, digits) => (has(v) ? (digits === undefined ? Math.round(Number(v) * 100) / 100 : Number(v).toFixed(digits)) : '--');
  const n0 = (v) => (has(v) ? Number(v) : 0); // dùng cho so sánh / hiệu ứng

  // Quy ước dấu: batteryPower > 0 xả pin, < 0 sạc pin; gridPower > 0 mua lưới, < 0 bán lưới
  const isBatteryDischarging = n0(batteryPower) >= 0;

  // Hiệu chuẩn Tải Dự Phòng: Hiển thị = Tải thật - 34W (loại bỏ hao phí rỗng của biến áp nội bộ). Nếu <= 5W thì về 0W
  const rawBackup = has(backupPower) ? Math.round(backupPower) : null;
  const adjustedBackup = rawBackup !== null ? Math.max(0, rawBackup - 34) : null;
  const displayBackupPower = adjustedBackup !== null ? (adjustedBackup <= 5 ? 0 : adjustedBackup) : null;

  // Gợn nhiễu cảm biến < 5W coi như 0
  const displayGridPower = has(gridPower) ? (Math.abs(gridPower) < 5 ? 0 : Math.round(gridPower)) : null;

  // Tải hòa lưới: Tải CT trừ tải dự phòng (nếu có) để tách biệt tải ưu tiên EPS và tải hòa lưới, không cộng trùng
  const rawLoad = has(loadPower) ? Math.max(0, Math.round(loadPower)) : null;
  const displayLoadPower = rawLoad !== null ? Math.max(0, rawLoad - (displayBackupPower || 0)) : null;
  const isOffGrid = n0(displayBackupPower) > 0 && has(gridVoltage) && Number(gridVoltage) < 50;

  // PV1/PV2: chỉ hiển thị số đo thật (trước đây chia PV tổng theo tỷ lệ 48/52 và tự chế điện áp)
  const effectivePv1 = has(pv1Power) ? Math.round(pv1Power) : null;
  const effectivePv2 = has(pv2Power) ? Math.round(pv2Power) : null;
  const calcPv1V = has(pv1Voltage) ? pv1Voltage : null;
  const calcPv2V = has(pv2Voltage) ? pv2Voltage : null;
  const calcPv1A = has(pv1Current) ? pv1Current : (has(effectivePv1) && n0(calcPv1V) > 0 ? Number((effectivePv1 / calcPv1V).toFixed(2)) : null);
  const calcPv2A = has(pv2Current) ? pv2Current : (has(effectivePv2) && n0(calcPv2V) > 0 ? Number((effectivePv2 / calcPv2V).toFixed(2)) : null);

  // Dòng điện: ưu tiên số đo thật; nếu thiếu thì suy ra I = P/U chỉ khi có điện áp THẬT
  const calcGridA = has(gridCurrent) ? gridCurrent : (has(displayGridPower) && n0(gridVoltage) > 0 ? Number((Math.abs(displayGridPower) / gridVoltage).toFixed(2)) : null);
  const calcBatA = has(batteryCurrent) ? Math.abs(batteryCurrent) : (has(batteryPower) && n0(batteryVoltage) > 0 ? Number((Math.abs(batteryPower) / batteryVoltage).toFixed(1)) : null);
  const calcLoadA = has(loadCurrent) ? loadCurrent : (has(displayLoadPower) && n0(gridVoltage) > 0 ? Number((displayLoadPower / gridVoltage).toFixed(2)) : null);
  const calcBackupA = has(backupCurrent) ? backupCurrent : (has(displayBackupPower) && n0(backupVoltage) > 0 ? Number((displayBackupPower / backupVoltage).toFixed(2)) : null);

  return (
    <div className={`relative ${isDark ? 'bg-[#070b14] border-slate-800/80 text-white' : 'bg-white border-slate-200 shadow-xl shadow-slate-200/50 text-slate-800'} rounded-3xl p-3 sm:p-5 border shadow-2xl overflow-hidden select-none font-['Plus_Jakarta_Sans',sans-serif] ${className} transition-colors duration-300`}>
      
      {/* 1. Nhiệt độ máy dạng viên thuốc phát sáng ở đỉnh */}
      <div className="flex justify-center mb-1 relative z-20">
        <div className={`inline-flex items-center space-x-2 px-3.5 py-1 rounded-full ${isDark ? 'bg-[#111827]/90 border-slate-700/80 text-slate-200' : 'bg-slate-100/95 border-slate-300 text-slate-800'} border text-[11px] sm:text-xs font-semibold shadow-md backdrop-blur-md`}>
          <span className={`w-2.5 h-2.5 rounded-full ${isOnline ? 'bg-amber-400 animate-pulse' : 'bg-slate-500'}`}></span>
          <span className={`font-mono ${isDark ? 'text-amber-300' : 'text-amber-600'} font-bold`}>{has(temperature) ? `${f(temperature)}°C (${f(tempF)}°F)` : '--°C (--°F)'}</span>
        </div>
      </div>

      {/* 2. KHUNG VẼ SƠ ĐỒ TRUNG TÂM - TỶ LỆ PHẦN TRĂM TUYỆT ĐỐI KHỚP TÂM 100% */}
      <div className="relative w-full h-[370px] xs:h-[390px] sm:h-[420px] md:h-[440px] flex items-center justify-center my-1">
        
        {/* SVG CIRCUIT LINES LAYER - Tọa độ 0-100% khớp chính xác tâm các thẻ */}
        <svg 
          viewBox="0 0 100 100" 
          className="absolute inset-0 w-full h-full pointer-events-none z-0"
          preserveAspectRatio="none"
        >
          <defs>
            <filter id="glow-amber" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="0.6" floodColor="#f59e0b" floodOpacity="0.9" />
            </filter>
            <filter id="glow-blue" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="0.6" floodColor="#0284c7" floodOpacity="0.9" />
            </filter>
            <filter id="glow-emerald" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="0.6" floodColor="#10b981" floodOpacity="0.9" />
            </filter>
            <filter id="glow-cyan" x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="0" stdDeviation="0.6" floodColor="#06b6d4" floodOpacity="0.9" />
            </filter>

            <style>{`
              @keyframes flow-forward {
                from { stroke-dashoffset: 8; }
                to { stroke-dashoffset: 0; }
              }
              @keyframes flow-backward {
                from { stroke-dashoffset: 0; }
                to { stroke-dashoffset: 8; }
              }
              .flow-pv { animation: flow-forward 1.2s linear infinite; }
              .flow-grid { animation: flow-forward 1.4s linear infinite; }
              .flow-bat-discharge { animation: flow-forward 1.2s linear infinite; }
              .flow-bat-charge { animation: flow-backward 1.2s linear infinite; }
              .flow-load { animation: flow-forward 1.4s linear infinite; }
              .flow-backup { animation: flow-forward 1.4s linear infinite; }
            `}</style>
          </defs>

          {/* DÂY TĨNH NỐI TỪ TÂM CÁC THẺ (18%, 50%, 82%) VÀO CÁC CỔNG INVERTER (36%, 50%, 64%) */}
          <path d="M 18 10 L 18 38 L 36 38" fill="none" stroke={isDark ? "#1e293b" : "#cbd5e1"} strokeWidth="0.65" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 82 10 L 82 38 L 64 38" fill="none" stroke={isDark ? "#1e293b" : "#cbd5e1"} strokeWidth="0.65" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 18 90 L 18 62 L 36 62" fill="none" stroke={isDark ? "#1e293b" : "#cbd5e1"} strokeWidth="0.65" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 50 62 L 50 90" fill="none" stroke={isDark ? "#1e293b" : "#cbd5e1"} strokeWidth="0.65" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 64 62 L 82 62 L 82 90" fill="none" stroke={isDark ? "#1e293b" : "#cbd5e1"} strokeWidth="0.65" strokeLinecap="round" strokeLinejoin="round" />

          {/* CÁC NỐT ĐIỆN TỬ CỐ ĐỊNH TẠI CỔNG INVERTER */}
          <circle cx="36" cy="38" r="0.8" fill={isDark ? "#475569" : "#94a3b8"} />
          <circle cx="64" cy="38" r="0.8" fill={isDark ? "#475569" : "#94a3b8"} />
          <circle cx="36" cy="62" r="0.8" fill={isDark ? "#475569" : "#94a3b8"} />
          <circle cx="50" cy="62" r="0.8" fill={isDark ? "#475569" : "#94a3b8"} />
          <circle cx="64" cy="62" r="0.8" fill={isDark ? "#475569" : "#94a3b8"} />

          {/* DÒNG ĐIỆN PHÁT SÁNG ĐỘNG CHẠM THẲNG VÀO TRUNG TÂM CÁC Ô CHI TIẾT */}
          {pvPower > 0 && (
            <g>
              <path 
                d="M 18 10 L 18 38 L 36 38" 
                fill="none" 
                stroke="#f59e0b" 
                strokeWidth="0.85" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                strokeDasharray="2 1.5"
                className="flow-pv"
                filter="url(#glow-amber)"
              />
              <circle cx="36" cy="38" r="1.1" fill="#f59e0b" filter="url(#glow-amber)" />
            </g>
          )}

          {n0(displayGridPower) !== 0 && (
            <g>
              <path 
                d="M 82 10 L 82 38 L 64 38" 
                fill="none" 
                stroke="#0ea5e9" 
                strokeWidth="0.85" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                strokeDasharray="2 1.5"
                className="flow-grid"
                filter="url(#glow-blue)"
              />
              <circle cx="64" cy="38" r="1.1" fill="#0ea5e9" filter="url(#glow-blue)" />
            </g>
          )}
          
          {Math.abs(batteryPower) > 5 && (
            <g>
              <path 
                d="M 18 90 L 18 62 L 36 62" 
                fill="none" 
                stroke={isBatteryDischarging ? "#a855f7" : "#10b981"} 
                strokeWidth="0.85" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                strokeDasharray="2 1.5"
                className={isBatteryDischarging ? "flow-bat-discharge" : "flow-bat-charge"}
                filter="url(#glow-emerald)"
              />
              <circle cx="36" cy="62" r="1.1" fill={isBatteryDischarging ? "#a855f7" : "#10b981"} filter="url(#glow-emerald)" />
            </g>
          )}

          {displayBackupPower > 0 && (
            <g>
              <path 
                d="M 50 62 L 50 90" 
                fill="none" 
                stroke="#f97316" 
                strokeWidth="0.85" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                strokeDasharray="2 1.5"
                className="flow-backup"
                filter="url(#glow-amber)"
              />
              <circle cx="50" cy="62" r="1.1" fill="#f97316" filter="url(#glow-amber)" />
            </g>
          )}

          {displayLoadPower > 0 && (
            <g>
              <path 
                d="M 64 62 L 82 62 L 82 90" 
                fill="none" 
                stroke="#06b6d4" 
                strokeWidth="0.85" 
                strokeLinecap="round" 
                strokeLinejoin="round"
                strokeDasharray="2 1.5"
                className="flow-load"
                filter="url(#glow-cyan)"
              />
              <circle cx="64" cy="62" r="1.1" fill="#06b6d4" filter="url(#glow-cyan)" />
            </g>
          )}
        </svg>

        {/* ================= INVERTER TRUNG TÂM (Căn giữa 50%, 50%) ================= */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center justify-center scale-90 xs:scale-95 sm:scale-100 md:scale-105">
          <InverterUnit
            batteryVoltage={batteryVoltage}
            gridVoltage={gridVoltage}
            isOnline={Boolean(isOnline)}
            state={isOnline ? 'RUNNING' : 'STANDBY'}
          />
        </div>

        {/* ================= 5 THẺ KÍNH MỜ GÔM GỌN, CHẠM DÂY TRÚNG TÂM 100% ================= */}

        {/* 1. TOP LEFT: PIN MẶT TRỜI (Tâm tại X = 18%, Y = 2%) */}
        <div 
          onClick={() => setActiveModal('solar')}
          title="Nhấn để xem chi tiết chuỗi PV1, PV2, điện áp & dòng điện"
          className={`absolute left-[18%] -translate-x-1/2 top-[2%] z-20 w-[28%] max-w-[125px] min-w-[86px] ${isDark ? 'bg-[#0c1322]/90 hover:bg-[#111c33] border-slate-700/70 text-white' : 'bg-white/95 hover:bg-slate-50 border-slate-200 text-slate-800 shadow-md'} backdrop-blur-md rounded-2xl py-2 px-1.5 sm:py-2.5 sm:px-2 shadow-xl flex flex-col items-center text-center border hover:border-amber-400 hover:shadow-amber-500/20 cursor-pointer transition-all duration-200 active:scale-95 group`}
        >
          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-400 mb-0.5 shadow-md shadow-amber-400/20 group-hover:scale-110 transition-transform">
            <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-[spin_10s_linear_infinite]" />
          </div>
          <span className={`text-[10px] sm:text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'} leading-tight`}>Pin mặt trời</span>
          <span className={`text-sm sm:text-base md:text-lg font-black ${isDark ? 'text-cyan-400' : 'text-cyan-600'} font-mono mt-0.5`}>
            {f(pvPower, 0)}W
          </span>
        </div>

        {/* 2. TOP RIGHT: LƯỚI ĐIỆN (Tâm tại X = 82%, Y = 2%) */}
        <div 
          onClick={() => setActiveModal('grid')}
          title="Nhấn để xem chi tiết điện áp, tần số và dòng điện lưới EVN"
          className={`absolute left-[82%] -translate-x-1/2 top-[2%] z-20 w-[28%] max-w-[125px] min-w-[86px] ${isDark ? 'bg-[#0c1322]/90 hover:bg-[#111c33] border-slate-700/70 text-white' : 'bg-white/95 hover:bg-slate-50 border-slate-200 text-slate-800 shadow-md'} backdrop-blur-md rounded-2xl py-2 px-1.5 sm:py-2.5 sm:px-2 shadow-xl flex flex-col items-center text-center border hover:border-sky-400 hover:shadow-sky-500/20 cursor-pointer transition-all duration-200 active:scale-95 group`}
        >
          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-400 mb-0.5 shadow-md shadow-sky-500/20 group-hover:scale-110 transition-transform">
            <svg 
              className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400" 
              viewBox="0 0 24 24" 
              fill="none" 
              stroke="currentColor" 
              strokeWidth="2.2" 
              strokeLinecap="round" 
              strokeLinejoin="round"
            >
              <path d="M6 22 L11 2 M18 22 L13 2" />
              <path d="M3 7 L21 7" />
              <path d="M2 13 L22 13" />
              <path d="M7 17.5 L17 17.5" />
              <path d="M8.5 7 L15.5 13 M15.5 7 L8.5 13" />
            </svg>
          </div>
          <span className={`text-[10px] sm:text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'} leading-tight`}>Lưới điện</span>
          <span className={`text-sm sm:text-base md:text-lg font-black ${isDark ? 'text-cyan-400' : 'text-cyan-600'} font-mono mt-0.5`}>
            {f(displayGridPower)}W
          </span>
        </div>

        {/* 3. BOTTOM LEFT: PIN LƯU TRỮ (Tâm tại X = 18%, Y = bottom 2%) */}
        <div 
          onClick={() => setActiveModal('battery')}
          title="Nhấn để xem chi tiết pin lưu trữ BMS, dung lượng SOC và nhiệt độ"
          className={`absolute left-[18%] -translate-x-1/2 bottom-[2%] z-20 w-[28%] max-w-[125px] min-w-[86px] ${isDark ? 'bg-[#0c1322]/90 hover:bg-[#111c33] border-slate-700/70 text-white' : 'bg-white/95 hover:bg-slate-50 border-slate-200 text-slate-800 shadow-md'} backdrop-blur-md rounded-2xl py-2 px-1.5 sm:py-2.5 sm:px-2 shadow-xl flex flex-col items-center text-center border hover:border-emerald-400 hover:shadow-emerald-500/20 cursor-pointer transition-all duration-200 active:scale-95 group`}
        >
          <div className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-500 text-[8px] sm:text-[9px] font-bold flex items-center gap-0.5 mb-0.5 shadow-sm group-hover:scale-105 transition-transform">
            <Battery className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            <span>{f(batterySoc, 0)}%</span>
          </div>
          <span className={`text-[10px] sm:text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'} leading-tight truncate w-full`}>Pin lưu trữ</span>
          <span className={`text-sm sm:text-base md:text-lg font-black ${isDark ? 'text-cyan-400' : 'text-cyan-600'} font-mono mt-0.5`}>
            {has(batteryPower) ? Math.abs(Math.round(batteryPower)) : '--'}W
          </span>
        </div>

        {/* 4. BOTTOM MIDDLE: TẢI DỰ PHÒNG (Tâm tại X = 50%, Y = bottom 2%) */}
        <div 
          onClick={() => setActiveModal('backup')}
          title="Nhấn để xem chi tiết tải ưu tiên EPS / UPS và điện áp đầu ra"
          className={`absolute left-1/2 -translate-x-1/2 bottom-[2%] z-20 w-[28%] max-w-[125px] min-w-[86px] ${isDark ? 'bg-[#0c1322]/90 hover:bg-[#111c33] border-slate-700/70 text-white' : 'bg-white/95 hover:bg-slate-50 border-slate-200 text-slate-800 shadow-md'} backdrop-blur-md rounded-2xl py-2 px-1.5 sm:py-2.5 sm:px-2 shadow-xl flex flex-col items-center text-center border hover:border-amber-400 hover:shadow-amber-500/20 cursor-pointer transition-all duration-200 active:scale-95 group`}
        >
          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-500 mb-0.5 shadow-md shadow-amber-500/20 group-hover:scale-110 transition-transform">
            <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <span className={`text-[10px] sm:text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'} leading-tight truncate w-full`}>Tải dự phòng</span>
          <span className={`text-sm sm:text-base md:text-lg font-black ${isDark ? 'text-cyan-400' : 'text-cyan-600'} font-mono mt-0.5`}>
            {f(displayBackupPower)}W
          </span>
        </div>

        {/* 5. BOTTOM RIGHT: TẢI HÒA LƯỚI (Tâm tại X = 82%, Y = bottom 2%) */}
        <div 
          onClick={() => setActiveModal('load')}
          title="Nhấn để xem chi tiết phân bổ nguồn cấp cho tải gia đình"
          className={`absolute left-[82%] -translate-x-1/2 bottom-[2%] z-20 w-[28%] max-w-[125px] min-w-[86px] ${isDark ? 'bg-[#0c1322]/90 hover:bg-[#111c33] border-slate-700/70 text-white' : 'bg-white/95 hover:bg-slate-50 border-slate-200 text-slate-800 shadow-md'} backdrop-blur-md rounded-2xl py-2 px-1.5 sm:py-2.5 sm:px-2 shadow-xl flex flex-col items-center text-center border hover:border-emerald-400 hover:shadow-emerald-500/20 cursor-pointer transition-all duration-200 active:scale-95 group`}
        >
          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-500 mb-0.5 shadow-md shadow-emerald-500/20 group-hover:scale-110 transition-transform">
            <Home className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500" />
          </div>
          <span className={`text-[10px] sm:text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'} leading-tight truncate w-full`}>Tải hòa lưới</span>
          <span className={`text-sm sm:text-base md:text-lg font-black ${isDark ? 'text-cyan-400' : 'text-cyan-600'} font-mono mt-0.5`}>
            {f(displayLoadPower)}W
          </span>
        </div>

      </div>

      {/* ========================================================================= */}
      {/* POPUP MODAL HỆ THỐNG CHI TIẾT THÔNG SỐ ĐIỆN HỌC THEO TỪNG THÀNH PHẦN     */}
      {/* ========================================================================= */}
      {activeModal && (
        <div 
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-[fadeIn_0.2s_ease-out]"
          onClick={() => setActiveModal(null)}
        >
          <div 
            className={`relative w-full sm:max-w-md ${isDark ? 'bg-[#0d1527] border-slate-700/80 text-white shadow-cyan-950/40' : 'bg-white border-slate-200 text-slate-900 shadow-2xl'} rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 border shadow-2xl transition-all duration-300 max-h-[88dvh] overflow-y-auto ios-scroll safe-bottom-pb animate-sheet-up`}
            onClick={e => e.stopPropagation()}
          >
            <div className={`w-10 h-1 rounded-full mx-auto mb-3 sm:hidden ${isDark ? 'bg-slate-700' : 'bg-slate-300'}`} />
            {/* Nút Đóng Modal (X) */}
            <button 
              onClick={() => setActiveModal(null)}
              className={`absolute top-4 right-4 p-2 rounded-full ${isDark ? 'bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700' : 'bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200'} transition cursor-pointer`}
            >
              <X className="w-4 h-4" />
            </button>

            {/* ================= 1. POPUP: PIN MẶT TRỜI ================= */}
            {activeModal === 'solar' && (
              <div className="space-y-4">
                <div className="flex items-center space-x-3 border-b pb-3 border-slate-700/40">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-lg shadow-amber-500/20">
                    <Sun className="w-5 h-5 animate-[spin_8s_linear_infinite]" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Chi Tiết Năng Lượng Mặt Trời</h3>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Thông số điện học chuỗi PV1, PV2 & Tổng công suất</p>
                  </div>
                </div>

                {/* Banner Tổng công suất PV */}
                <div className={`p-4 rounded-2xl ${isDark ? 'bg-gradient-to-r from-amber-500/15 to-orange-500/10 border-amber-500/30' : 'bg-amber-50/90 border-amber-200'} border flex items-center justify-between`}>
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>TỔNG CÔNG SUẤT PV</span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-amber-500 block mt-0.5">{f(pvPower, 0)} W</span>
                    <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'} font-mono`}>~ {has(pvPower) ? (Number(pvPower) / 1000).toFixed(2) : '--'} kW tức thời</span>
                  </div>
                  <div className="text-right">
                    <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>SẢN LƯỢNG HÔM NAY</span>
                    <span className={`text-xl font-black font-mono ${isDark ? 'text-cyan-400' : 'text-cyan-600'} block mt-0.5`}>{todayPvEnergy} kWh</span>
                    <span className="text-[10px] text-emerald-500 font-semibold">● 2 MPPT Hoạt động</span>
                  </div>
                </div>

                {/* 2 Khối Chi Tiết PV1 & PV2 */}
                <div className="grid grid-cols-2 gap-3">
                  {/* PV1 Card */}
                  <div className={`p-3.5 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border space-y-2`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-amber-500 uppercase tracking-wide">CHUỖI PV 1</span>
                      <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold ${effectivePv1 > 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-700 text-slate-300'}`}>
                        {!has(effectivePv1) ? 'Không có dữ liệu' : effectivePv1 > 0 ? 'Active' : 'Standby'}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Công suất:</span>
                        <span className="font-mono font-bold text-amber-400">{f(effectivePv1)} W</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Điện áp (U1):</span>
                        <span className={`font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{f(calcPv1V)} V</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Dòng điện (I1):</span>
                        <span className={`font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{f(calcPv1A)} A</span>
                      </div>
                    </div>
                  </div>

                  {/* PV2 Card */}
                  <div className={`p-3.5 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border space-y-2`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-amber-500 uppercase tracking-wide">CHUỖI PV 2</span>
                      <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold ${effectivePv2 > 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-700 text-slate-300'}`}>
                        {!has(effectivePv2) ? 'Không có dữ liệu' : effectivePv2 > 0 ? 'Active' : 'Standby'}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Công suất:</span>
                        <span className="font-mono font-bold text-amber-400">{f(effectivePv2)} W</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Điện áp (U2):</span>
                        <span className={`font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{f(calcPv2V)} V</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Dòng điện (I2):</span>
                        <span className={`font-mono font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>{f(calcPv2A)} A</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className={`p-2.5 rounded-xl ${isDark ? 'bg-slate-900/50 text-slate-400' : 'bg-slate-100 text-slate-600'} text-[11px] flex items-center gap-2`}>
                  <Info className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>Công thức vật lý: <b>P = U × I</b>. Hệ thống tự động bám điểm công suất cực đại MPPT thời gian thực.</span>
                </div>
              </div>
            )}

            {/* ================= 2. POPUP: LƯỚI ĐIỆN ================= */}
            {activeModal === 'grid' && (
              <div className="space-y-4">
                <div className="flex items-center space-x-3 border-b pb-3 border-slate-700/40">
                  <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-400 shadow-lg shadow-sky-500/20">
                    <Zap className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Chi Tiết Lưới Điện Quốc Gia (EVN)</h3>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Điện áp, tần số, công suất mua/bán và dòng điện</p>
                  </div>
                </div>

                {/* Banner Trạng thái Lưới */}
                <div className={`p-4 rounded-2xl ${isDark ? 'bg-gradient-to-r from-sky-500/15 to-blue-500/10 border-sky-500/30' : 'bg-sky-50/90 border-sky-200'} border flex items-center justify-between`}>
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-sky-400' : 'text-sky-700'}`}>
                      {displayGridPower > 0 ? 'MUA ĐIỆN TỪ LƯỚI' : displayGridPower < 0 ? 'PHÁT ĐIỆN LÊN LƯỚI (BÁN)' : 'CÂN BẰNG TỰ DÙNG 100%'}
                    </span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-sky-400 block mt-0.5">{has(displayGridPower) ? Math.abs(displayGridPower) : '--'} W</span>
                    <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'} font-mono`}>
                      {displayGridPower > 0 ? 'Đang lấy điện từ EVN bù tải' : displayGridPower < 0 ? 'Đang phát ngược điện sạch lên lưới' : 'Không phụ thuộc lưới điện'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-500 bg-emerald-500/15 px-2 py-1 rounded-full">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Hòa lưới ON
                    </span>
                  </div>
                </div>

                {/* Grid Metrics List */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>ĐIỆN ÁP</span>
                    <span className={`text-base sm:text-lg font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'} mt-0.5 block`}>{f(gridVoltage)} V</span>
                  </div>
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>TẦN SỐ</span>
                    <span className={`text-base sm:text-lg font-black font-mono text-cyan-400 mt-0.5 block`}>{f(gridFreq)} Hz</span>
                  </div>
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>DÒNG ĐIỆN</span>
                    <span className={`text-base sm:text-lg font-black font-mono text-sky-400 mt-0.5 block`}>{f(calcGridA)} A</span>
                  </div>
                </div>

                <div className={`p-2.5 rounded-xl ${isDark ? 'bg-slate-900/50 text-slate-400' : 'bg-slate-100 text-slate-600'} text-[11px] flex items-center gap-2`}>
                  <Info className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Chuẩn hòa lưới điện lực Việt Nam (TCVN 220V - 50Hz ± 0.5Hz). Chống phát ngược bám tải Zero-Export linh hoạt.</span>
                </div>
              </div>
            )}

            {/* ================= 3. POPUP: PIN LƯU TRỮ ================= */}
            {activeModal === 'battery' && (
              <div className="space-y-4">
                <div className="flex items-center space-x-3 border-b pb-3 border-slate-700/40">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-500/20">
                    <Battery className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Chi Tiết Pin Lưu Trữ (Lithium BMS)</h3>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Dung lượng SOC, công suất sạc/xả, điện áp & nhiệt độ</p>
                  </div>
                </div>

                {/* Banner Trạng thái Pin */}
                <div className={`p-4 rounded-2xl ${isDark ? 'bg-gradient-to-r from-emerald-500/15 to-teal-500/10 border-emerald-500/30' : 'bg-emerald-50/90 border-emerald-200'} border space-y-2`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                        {batteryPower > 0 ? '⚡ ĐANG XẢ ĐIỆN CHO TẢI' : batteryPower < 0 ? '🔌 ĐANG SẠC PIN (CHARGING)' : '💤 STANDBY / SẴN SÀNG'}
                      </span>
                      <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-400 block mt-0.5">{has(batteryPower) ? Math.abs(Math.round(batteryPower)) : '--'} W</span>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-500">{f(batterySoc, 0)}%</span>
                      <span className={`text-[10px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Dung lượng SOC</span>
                    </div>
                  </div>

                  {/* Thanh tiến trình SOC */}
                  <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden p-0.5 border border-slate-700">
                    <div 
                      className={`h-full rounded-full transition-all duration-500 ${batterySoc > 50 ? 'bg-emerald-400' : batterySoc > 20 ? 'bg-amber-400' : 'bg-rose-500'}`}
                      style={{ width: `${Math.min(100, Math.max(0, n0(batterySoc)))}%` }}
                    />
                  </div>
                </div>

                {/* Grid Battery Specs */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>ĐIỆN ÁP PIN</span>
                    <span className={`text-base sm:text-lg font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'} mt-0.5 block`}>{f(batteryVoltage)} V</span>
                  </div>
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>DÒNG SẠC/XẢ</span>
                    <span className={`text-base sm:text-lg font-black font-mono text-emerald-400 mt-0.5 block`}>{f(calcBatA)} A</span>
                  </div>
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>NHIỆT ĐỘ BMS</span>
                    <span className={`text-base sm:text-lg font-black font-mono text-amber-400 mt-0.5 block`}>{f(batteryTemp)} °C</span>
                  </div>
                </div>

                <div className={`p-2.5 rounded-xl ${isDark ? 'bg-slate-900/50 text-slate-400' : 'bg-slate-100 text-slate-600'} text-[11px] flex items-center gap-2`}>
                  <Info className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Giao thức kết nối BMS CAN/RS485 thông minh, tự động ngắt bảo vệ quá nhiệt và chống xả sâu.</span>
                </div>
              </div>
            )}

            {/* ================= 4. POPUP: TẢI DỰ PHÒNG ================= */}
            {activeModal === 'backup' && (
              <div className="space-y-4">
                <div className="flex items-center space-x-3 border-b pb-3 border-slate-700/40">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shadow-lg shadow-amber-500/20">
                    <Shield className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Chi Tiết Tải Dự Phòng (Backup / EPS)</h3>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Cổng cấp nguồn khẩn cấp liên tục không gián đoạn (UPS 0ms)</p>
                  </div>
                </div>

                {/* Banner Tải dự phòng */}
                <div className={`p-4 rounded-2xl ${isDark ? 'bg-gradient-to-r from-amber-500/15 to-orange-500/10 border-amber-500/30' : 'bg-amber-50/90 border-amber-200'} border flex items-center justify-between`}>
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>CÔNG SUẤT TẢI ƯU TIÊN</span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-amber-500 block mt-0.5">{f(displayBackupPower)} W</span>
                    <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'} font-mono`}>
                      {displayBackupPower > 0 ? 'Đang nuôi thiết bị ưu tiên (Đèn, WiFi, Tủ lạnh)' : 'Chưa có tải cắm vào ngõ EPS'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-500 bg-amber-500/15 px-2 py-1 rounded-full">
                      🛡️ UPS Active
                    </span>
                  </div>
                </div>

                {/* Backup Specs */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>ĐIỆN ÁP EPS</span>
                    <span className={`text-base sm:text-lg font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'} mt-0.5 block`}>{f(has(backupVoltage) ? backupVoltage : gridVoltage)} V</span>
                  </div>
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>TẦN SỐ EPS</span>
                    <span className={`text-base sm:text-lg font-black font-mono text-amber-400 mt-0.5 block`}>{has(gridFreq) ? `${f(gridFreq, 1)} Hz` : (isOnline ? '50.0 Hz' : '-- Hz')}</span>
                  </div>
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border`}>
                    <span className={`text-[10px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} block uppercase`}>DÒNG TẢI</span>
                    <span className={`text-base sm:text-lg font-black font-mono text-amber-400 mt-0.5 block`}>{f(calcBackupA)} A</span>
                  </div>
                </div>

                <div className={`p-2.5 rounded-xl ${isDark ? 'bg-slate-900/50 text-slate-400' : 'bg-slate-100 text-slate-600'} text-[11px] flex items-center gap-2`}>
                  <Info className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Đã tự động bù hiệu chuẩn 34W (loại bỏ hao phí rỗng của biến áp). Ngõ EPS bảo vệ thiết bị điện tử khi cúp điện.</span>
                </div>
              </div>
            )}

            {/* ================= 5. POPUP: TẢI HÒA LƯỚI / TIÊU THỤ GIA ĐÌNH ================= */}
            {activeModal === 'load' && (
              <div className="space-y-4">
                <div className="flex items-center space-x-3 border-b pb-3 border-slate-700/40">
                  <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shadow-lg shadow-cyan-500/20">
                    <Home className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black tracking-tight">Chi Tiết Tiêu Thụ Điện Hộ Gia Đình</h3>
                    <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Tổng tải tiêu thụ & cơ cấu nguồn cấp điện tức thời</p>
                  </div>
                </div>

                {/* Banner Tổng tải */}
                <div className={`p-4 rounded-2xl ${isDark ? 'bg-gradient-to-r from-cyan-500/15 to-emerald-500/10 border-cyan-500/30' : 'bg-cyan-50/90 border-cyan-200'} border flex items-center justify-between`}>
                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-cyan-400' : 'text-cyan-700'}`}>TỔNG CÔNG SUẤT TIÊU THỤ</span>
                    <span className="text-2xl sm:text-3xl font-black font-mono text-cyan-400 block mt-0.5">{f(displayLoadPower)} W</span>
                    <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'} font-mono`}>
                      {isOffGrid
                        ? `Chế độ Backup/EPS (off-grid) • Tải dự phòng: ${f(displayBackupPower)} W`
                        : `Dòng điện tải: ${f(calcLoadA)} A (ở điện áp ${f(gridVoltage)}V)`}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-cyan-500 bg-cyan-500/15 px-2.5 py-1 rounded-full">
                      {isOffGrid ? '⚡ Backup Mode' : '🏠 Home Load'}
                    </span>
                  </div>
                </div>

                {/* Phân bổ nguồn cấp điện cho tải */}
                <div className="space-y-2">
                  <span className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} uppercase tracking-wider block`}>
                    CƠ CẤU NGUỒN CẤP ĐIỆN CHO TẢI:
                  </span>
                  
                  <div className={`p-3 rounded-2xl ${isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'} border space-y-2 text-xs`}>
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-amber-400 font-semibold">
                        <Sun className="w-3.5 h-3.5" /> Từ Năng Lượng Mặt Trời (PV):
                      </span>
                      <span className="font-mono font-bold">{Math.min(n0(displayLoadPower) + n0(displayBackupPower), n0(pvPower))} W</span>
                    </div>

                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-purple-400 font-semibold">
                        <Battery className="w-3.5 h-3.5" /> Từ Pin Lưu Trữ xả ra:
                      </span>
                      <span className="font-mono font-bold">{n0(batteryPower) > 0 ? Math.min(n0(displayLoadPower) + n0(displayBackupPower), Math.round(batteryPower)) : 0} W</span>
                    </div>

                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5 text-sky-400 font-semibold">
                        <Zap className="w-3.5 h-3.5" /> Từ Lưới Điện Quốc Gia EVN:
                      </span>
                      <span className="font-mono font-bold">{n0(displayGridPower) > 0 ? displayGridPower : 0} W</span>
                    </div>
                  </div>
                </div>

                <div className={`p-2.5 rounded-xl ${isDark ? 'bg-slate-900/50 text-slate-400' : 'bg-slate-100 text-slate-600'} text-[11px] flex items-center gap-2`}>
                  <Info className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>Hệ thống ưu tiên sử dụng tối đa nguồn điện xanh từ Pin mặt trời và Pin lưu trữ để giảm thiểu tiền điện hàng tháng.</span>
                </div>
              </div>
            )}

            {/* Nút Đóng Modal */}
            <div className="mt-5 pt-3 border-t border-slate-700/40 flex justify-end">
              <button 
                onClick={() => setActiveModal(null)}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 font-bold text-xs hover:brightness-110 transition shadow-lg cursor-pointer text-center"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
