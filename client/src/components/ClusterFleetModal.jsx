import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, Cpu, Layers, CheckCircle2, Zap, Globe, Share2, 
  ArrowRight, ShieldCheck, Check, Radio, Sparkles, ChevronDown
} from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';

export default function ClusterFleetModal({ isOpen, onClose, station, onConfirmFleet }) {
  const { isDark } = useTheme();

  // Kiểu cụm: '3PHASE' (Điện 3 Pha L1-L2-L3) | 'PARALLEL' (1 Pha Song Song Đa Biến Tần)
  const [clusterType, setClusterType] = useState('3PHASE');

  // Lấy danh sách toàn bộ các SN khả dụng trong trạm
  const availableOptions = useMemo(() => {
    const opts = [];
    const devs = Array.isArray(station?.devices) ? station.devices : [];
    
    // 1. Thêm tất cả thiết bị thực tế của trạm
    devs.forEach((d, idx) => {
      if (d.serialNumber) {
        opts.push({
          sn: d.serialNumber,
          label: `${d.serialNumber} (${d.deviceName || `Biến Tần #${idx + 1}`})`
        });
      }
    });

    // Chỉ liệt kê máy THẬT của trạm (trước đây tự tạo SN giả <base>-2, <base>-3 không tồn tại)
    return opts;
  }, [station]);

  // Gán pha cho chế độ 3 Pha
  const [phase1Sn, setPhase1Sn] = useState('');
  const [phase2Sn, setPhase2Sn] = useState('');
  const [phase3Sn, setPhase3Sn] = useState('');

  // Danh sách SN được tích chọn cho chế độ 1 Pha Song Song
  const [parallelSns, setParallelSns] = useState([]);

  useEffect(() => {
    if (isOpen && station) {
      const devs = Array.isArray(station.devices) && station.devices.length > 0 ? station.devices : [];
      const sns = devs.map(d => d.serialNumber).filter(Boolean);
      setPhase1Sn(sns[0] || '');
      setPhase2Sn(sns[1] || '');
      setPhase3Sn(sns[2] || '');
      setParallelSns(sns);
    }
  }, [isOpen, station]);

  if (!isOpen || !station) return null;

  // Toggle chọn SN trong chế độ Song Song
  const toggleParallelSn = (sn) => {
    if (parallelSns.includes(sn)) {
      if (parallelSns.length <= 1) return; // Giữ lại ít nhất 1 máy
      setParallelSns(parallelSns.filter(s => s !== sn));
    } else {
      setParallelSns([...parallelSns, sn]);
    }
  };

  const realDeviceCount = availableOptions.length;
  const chosenCount = clusterType === '3PHASE'
    ? new Set([phase1Sn, phase2Sn, phase3Sn].filter(Boolean)).size
    : parallelSns.filter(Boolean).length;
  const canLaunch = realDeviceCount >= 2 && chosenCount >= 2;

  const handleLaunchFleet = () => {
    if (!canLaunch) return;
    const fleetConfig = {
      isFleet: true,
      stationId: station.stationId,
      stationName: station.stationName,
      clusterType,
      phases: clusterType === '3PHASE' ? {
        L1: phase1Sn,
        L2: phase2Sn,
        L3: phase3Sn
      } : null,
      parallelSns: clusterType === 'PARALLEL' ? parallelSns : null,
      deviceCount: chosenCount
    };

    if (onConfirmFleet) {
      onConfirmFleet(fleetConfig);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in font-['Plus_Jakarta_Sans',sans-serif]"
      onClick={onClose}
    >
      <div 
        className={`w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden max-h-[calc(100dvh-max(env(safe-area-inset-top,0px),0.75rem))] sm:max-h-[90vh] flex flex-col safe-bottom-pb animate-sheet-up transition-all ${
          isDark ? 'bg-[#0c1322] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2 pb-0.5 sm:hidden flex justify-center shrink-0">
          <div className={`w-10 h-1 rounded-full ${isDark ? 'bg-slate-700' : 'bg-slate-300'}`} />
        </div>
        {/* Header Modal */}
        <div className={`p-4 sm:p-5 border-b flex items-center justify-between ${
          isDark ? 'border-slate-800/90 bg-slate-900/50' : 'border-slate-200 bg-slate-50'
        }`}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-cyan-500 via-teal-500 to-amber-400 p-0.5 shadow-lg shadow-cyan-500/20 flex items-center justify-center">
              <div className={`w-full h-full rounded-[14px] flex items-center justify-center ${isDark ? 'bg-slate-950' : 'bg-white'}`}>
                <Layers className="w-5 h-5 text-cyan-500" />
              </div>
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight">
                Cấu Hình Xem Gộp Cụm Trạm
              </h2>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Dự án: <strong className="text-cyan-500 font-mono">{station.stationName}</strong>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className={`p-2 rounded-xl transition cursor-pointer ${
              isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Nội dung cấu hình */}
        <div className="p-4 sm:p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          
          {/* 1. Chọn kiểu cụm: 3 Pha hoặc 1 Pha Song Song */}
          <div className="space-y-2">
            <label className={`text-xs font-extrabold uppercase tracking-wider block ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              1. Chọn Mô Hình Đấu Nối Cụm:
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setClusterType('3PHASE')}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between relative ${
                  clusterType === '3PHASE'
                    ? 'bg-gradient-to-br from-cyan-500/15 via-teal-500/10 to-transparent border-cyan-500 ring-2 ring-cyan-500/30 shadow-lg'
                    : isDark ? 'bg-slate-900/60 border-slate-800 hover:border-slate-700' : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                }`}
              >
                {clusterType === '3PHASE' && (
                  <span className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-cyan-500 text-slate-950 flex items-center justify-center text-[10px] font-bold">
                    ✓
                  </span>
                )}
                <div className="flex items-center gap-2 mb-1.5">
                  <Globe className={`w-4 h-4 ${clusterType === '3PHASE' ? 'text-cyan-500' : 'text-slate-400'}`} />
                  <span className="font-extrabold text-xs sm:text-sm">Điện 3 Pha</span>
                </div>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'} leading-tight`}>
                  3 biến tần tạo điện 380V (L1 - L2 - L3)
                </p>
              </button>

              <button
                type="button"
                onClick={() => setClusterType('PARALLEL')}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between relative ${
                  clusterType === 'PARALLEL'
                    ? 'bg-gradient-to-br from-amber-500/15 via-yellow-500/10 to-transparent border-amber-500 ring-2 ring-amber-500/30 shadow-lg'
                    : isDark ? 'bg-slate-900/60 border-slate-800 hover:border-slate-700' : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                }`}
              >
                {clusterType === 'PARALLEL' && (
                  <span className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center text-[10px] font-bold">
                    ✓
                  </span>
                )}
                <div className="flex items-center gap-2 mb-1.5">
                  <Zap className={`w-4 h-4 ${clusterType === 'PARALLEL' ? 'text-amber-500' : 'text-slate-400'}`} />
                  <span className="font-extrabold text-xs sm:text-sm">1 Pha Song Song</span>
                </div>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'} leading-tight`}>
                  Nhiều máy 220V đấu song song tăng công suất
                </p>
              </button>
            </div>
          </div>

          {/* 2. Cấu hình gán Mã SN theo Pha (DANH SÁCH SỔ XUỐNG CHUẨN XÁC) */}
          {clusterType === '3PHASE' && (
            <div className="space-y-3 animate-fade-in">
              <div className="flex items-center justify-between">
                <label className={`text-xs font-extrabold uppercase tracking-wider block ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  2. Chọn Mã SN Cho Từng Pha (Menu Sổ Xuống):
                </label>
                <span className="text-[10px] text-cyan-400 font-bold">• Chọn nhanh từ danh sách</span>
              </div>

              {/* Pha 1 (L1 / Master) */}
              <div className={`p-3 rounded-2xl border space-y-1.5 ${
                isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-500 font-extrabold font-mono text-[10px] border border-amber-500/30">
                      PHA 1 (L1 - MASTER)
                    </span>
                    <span className="font-bold text-slate-300 text-xs">Máy chủ điều phối</span>
                  </div>
                  <span className="text-[10px] text-slate-500">220V Phase A</span>
                </div>
                <div className="relative">
                  <select
                    value={phase1Sn}
                    onChange={(e) => setPhase1Sn(e.target.value)}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-mono font-bold transition focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer appearance-none ${
                      isDark ? 'bg-slate-950 border border-slate-700 text-amber-400' : 'bg-white border border-slate-300 text-amber-600'
                    }`}
                  >
                    {availableOptions.map((opt) => (
                      <option key={opt.sn} value={opt.sn} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>

              {/* Pha 2 (L2 / Slave 1) */}
              <div className={`p-3 rounded-2xl border space-y-1.5 ${
                isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-cyan-500/20 text-cyan-400 font-extrabold font-mono text-[10px] border border-cyan-500/30">
                      PHA 2 (L2 - SLAVE 1)
                    </span>
                    <span className="font-bold text-slate-300 text-xs">Máy phụ 1</span>
                  </div>
                  <span className="text-[10px] text-slate-500">220V Phase B</span>
                </div>
                <div className="relative">
                  <select
                    value={phase2Sn}
                    onChange={(e) => setPhase2Sn(e.target.value)}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-mono font-bold transition focus:outline-none focus:ring-2 focus:ring-cyan-500 cursor-pointer appearance-none ${
                      isDark ? 'bg-slate-950 border border-slate-700 text-cyan-400' : 'bg-white border border-slate-300 text-cyan-600'
                    }`}
                  >
                    {availableOptions.map((opt) => (
                      <option key={opt.sn} value={opt.sn} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>

              {/* Pha 3 (L3 / Slave 2) */}
              <div className={`p-3 rounded-2xl border space-y-1.5 ${
                isDark ? 'bg-slate-900/80 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-400 font-extrabold font-mono text-[10px] border border-purple-500/30">
                      PHA 3 (L3 - SLAVE 2)
                    </span>
                    <span className="font-bold text-slate-300 text-xs">Máy phụ 2</span>
                  </div>
                  <span className="text-[10px] text-slate-500">220V Phase C</span>
                </div>
                <div className="relative">
                  <select
                    value={phase3Sn}
                    onChange={(e) => setPhase3Sn(e.target.value)}
                    className={`w-full py-2.5 px-3 rounded-xl text-xs font-mono font-bold transition focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer appearance-none ${
                      isDark ? 'bg-slate-950 border border-slate-700 text-purple-400' : 'bg-white border border-slate-300 text-purple-600'
                    }`}
                  >
                    {availableOptions.map((opt) => (
                      <option key={opt.sn} value={opt.sn} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>
            </div>
          )}

          {/* 3. Cấu hình tích chọn SN cho chế độ Song Song */}
          {clusterType === 'PARALLEL' && (
            <div className="space-y-3 animate-fade-in">
              <label className={`text-xs font-extrabold uppercase tracking-wider block ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                2. Tích Chọn Các Thiết Bị Đấu Song Song:
              </label>

              <div className="space-y-2">
                {availableOptions.map((opt, idx) => {
                  const isChecked = parallelSns.includes(opt.sn);
                  return (
                    <div
                      key={opt.sn}
                      onClick={() => toggleParallelSn(opt.sn)}
                      className={`p-3 rounded-2xl border flex items-center justify-between cursor-pointer transition ${
                        isChecked
                          ? isDark ? 'bg-emerald-950/30 border-emerald-500/50' : 'bg-emerald-50 border-emerald-300'
                          : isDark ? 'bg-slate-900/60 border-slate-800 opacity-60' : 'bg-slate-100 border-slate-200 opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-5 h-5 rounded-md border flex items-center justify-center transition ${
                          isChecked 
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950' 
                            : isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
                        }`}>
                          {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <strong className="text-xs font-bold">{opt.label}</strong>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-cyan-400 border border-slate-700">
                              {idx === 0 ? 'Master' : `Slave ${idx}`}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-400 block mt-0.5">
                            SN: {opt.sn}
                          </span>
                        </div>
                      </div>
                      <span className={`text-xs font-bold ${isChecked ? 'text-emerald-500' : 'text-slate-500'}`}>
                        {isChecked ? 'Đã gộp' : 'Không gộp'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>

        {realDeviceCount < 2 && (
          <div className="mx-4 sm:mx-5 mb-2 p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-500 text-[11px] font-semibold">
            Trạm này mới có {realDeviceCount} inverter trên Cloud. Cần ít nhất 2 máy thật để xem cụm gộp — Zeno không tự tạo số liệu cho máy không tồn tại.
          </div>
        )}
        {/* Footer Actions */}
        <div className={`p-4 sm:p-5 border-t flex items-center justify-between gap-3 ${
          isDark ? 'border-slate-800/90 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
        }`}>
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
              isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Hủy Bỏ
          </button>

          <button
            type="button"
            onClick={handleLaunchFleet}
            disabled={!canLaunch}
            title={canLaunch ? '' : 'Cần ít nhất 2 inverter thật trong trạm để gộp cụm'}
            className={`flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 via-teal-500 to-amber-400 hover:from-cyan-400 text-slate-950 text-xs font-black shadow-lg shadow-cyan-500/20 flex items-center justify-center gap-1.5 transition ${canLaunch ? 'cursor-pointer' : 'opacity-40 cursor-not-allowed'}`}
          >
            <span>🚀 Mở Bảng Điều Khiển Cụm Gộp</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

      </div>
    </div>
  );
}
