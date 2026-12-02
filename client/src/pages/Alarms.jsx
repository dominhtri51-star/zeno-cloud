import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  RefreshCw,
  Clock,
  MapPin,
  Cpu,
  ShieldCheck,
  Wrench,
  ChevronDown
} from 'lucide-react';
import { monitoringService } from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import { EmptyStateCard, ErrorStateCard } from '../components/ui/StateViews';
import { diagnoseSolarAlarm } from '../utils/alarmDiagnostics';
import PushNotificationCard from '../components/PushNotificationCard';
import { notifyUnseenAlarms } from '../services/notificationService';

export default function Alarms() {
  const { isDark } = useTheme();
  const [alarms, setAlarms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [resolvingId, setResolvingId] = useState(null);
  const [openDiagId, setOpenDiagId] = useState(null);

  useEffect(() => {
    loadAlarms();
  }, []);

  const loadAlarms = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await monitoringService.getAlarms();
      const list = res.alarms || [];
      setAlarms(list);
      notifyUnseenAlarms(list).catch(() => {});
    } catch (e) {
      setError(e.message || 'Không thể tải danh sách cảnh báo lúc này.');
    } finally {
      setLoading(false);
    }
  };

  const handleResolve = async (alarmId) => {
    try {
      setResolvingId(alarmId);
      const res = await monitoringService.resolveAlarm(alarmId);
      if (res.success) {
        setAlarms((prev) =>
          prev.map((a) => (a.alarmId === alarmId ? { ...a, isProcessed: true } : a))
        );
      }
    } catch (e) {
      alert(e.message || 'Lỗi xử lý cảnh báo');
    } finally {
      setResolvingId(null);
    }
  };

  const filteredAlarms = alarms.filter((a) => {
    if (filter === 'UNPROCESSED') return !a.isProcessed;
    if (filter === 'PROCESSED') return a.isProcessed;
    return true;
  });

  const unprocessedCount = alarms.filter((a) => !a.isProcessed).length;
  const processedCount = alarms.filter((a) => a.isProcessed).length;

  return (
    <div className="space-y-4 sm:space-y-6 font-['Plus_Jakarta_Sans',sans-serif] animate-fade-in pb-8">
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-3 p-4 sm:p-5 rounded-2xl border transition-colors duration-300 ${
          isDark
            ? 'bg-[#0b101e] border-slate-800/90 shadow-xl'
            : 'bg-white border-slate-200 shadow-md'
        }`}
      >
        <div className="min-w-0">
          <h1
            className={`text-base sm:text-2xl font-black ${
              isDark ? 'text-white' : 'text-slate-900'
            } flex items-center gap-2`}
          >
            <AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6 text-rose-500 shrink-0" />
            <span className="truncate">Cảnh Báo & Xử Lý Sự Cố</span>
          </h1>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'} mt-1`}>
            Giám sát nhiệt độ BMS, điện áp cell pin và trạng thái lưới điện từ các trạm.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAlarms}
          disabled={loading}
          aria-label="Làm mới cảnh báo"
          className={`w-10 h-10 rounded-xl border flex items-center justify-center transition shrink-0 active:scale-95 cursor-pointer ${
            isDark
              ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
          }`}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Thanh bật nhanh & kiểm thử Push Notification */}
      <PushNotificationCard isDark={isDark} compact />

      {/* Filter Tabs — vuốt ngang mượt trên iPhone màn hình nhỏ */}
      <div
        className={`flex items-center gap-2 border-b ${
          isDark ? 'border-slate-800' : 'border-slate-200'
        } pb-3 overflow-x-auto no-scrollbar`}
      >
        <button
          type="button"
          onClick={() => setFilter('ALL')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
            filter === 'ALL'
              ? isDark
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                : 'bg-cyan-50 text-cyan-700 border border-cyan-200 shadow-sm'
              : isDark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Tất cả ({alarms.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('UNPROCESSED')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
            filter === 'UNPROCESSED'
              ? isDark
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                : 'bg-rose-50 text-rose-700 border border-rose-200 shadow-sm'
              : isDark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Chưa xử lý ({unprocessedCount})
        </button>
        <button
          type="button"
          onClick={() => setFilter('PROCESSED')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
            filter === 'PROCESSED'
              ? isDark
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-sm'
              : isDark
                ? 'text-slate-400 hover:text-slate-200'
                : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Đã xử lý ({processedCount})
        </button>
      </div>

      {/* Loading / Error / Empty / List */}
      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className={`h-28 rounded-2xl border ${
                isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'
              }`}
            />
          ))}
        </div>
      ) : error ? (
        <ErrorStateCard title="Không tải được cảnh báo" message={error} onRetry={loadAlarms} />
      ) : filteredAlarms.length === 0 ? (
        <EmptyStateCard
          icon={ShieldCheck}
          title="Hệ thống vận hành ổn định"
          description={
            filter === 'UNPROCESSED'
              ? 'Tuyệt vời! Tất cả cảnh báo kỹ thuật đều đã được kiểm tra và xử lý.'
              : 'Chưa ghi nhận cảnh báo bất thường nào trong danh mục này.'
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredAlarms.map((a) => (
            <div
              key={a.alarmId}
              className={`p-4 sm:p-5 rounded-2xl border transition-colors duration-200 ${
                !a.isProcessed
                  ? isDark
                    ? 'border-rose-500/40 bg-rose-950/15'
                    : 'border-rose-300 bg-rose-50/70 shadow-sm'
                  : isDark
                    ? 'border-slate-800 bg-[#0b101e] opacity-80'
                    : 'border-slate-200 bg-white opacity-85 shadow-sm'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      a.level === 'WARNING'
                        ? isDark
                          ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                          : 'bg-rose-100 text-rose-600 border border-rose-200'
                        : isDark
                          ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                          : 'bg-amber-100 text-amber-600 border border-amber-200'
                    }`}
                  >
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4
                        className={`font-extrabold text-sm ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {a.title}
                      </h4>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          a.level === 'WARNING'
                            ? isDark
                              ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                            : isDark
                              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {a.level}
                      </span>
                    </div>
                    <p
                      className={`text-xs leading-relaxed ${
                        isDark ? 'text-slate-300' : 'text-slate-600'
                      } mt-1`}
                    >
                      {a.message}
                    </p>

                    <div
                      className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      } mt-2.5`}
                    >
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {a.stationName}
                          {a.customerName ? ` (${a.customerName})` : ''}
                        </span>
                      </span>
                      <span className="flex items-center gap-1 font-mono">
                        <Cpu className="w-3.5 h-3.5 shrink-0" /> SN: {a.deviceSn}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 shrink-0" /> {a.time}
                      </span>
                      <button
                        type="button"
                        onClick={() => setOpenDiagId(openDiagId === a.alarmId ? null : a.alarmId)}
                        className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 rounded-lg border transition cursor-pointer ${
                          isDark
                            ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
                            : 'border-cyan-300 bg-cyan-50 text-cyan-700 hover:bg-cyan-100'
                        }`}
                      >
                        <Wrench className="w-3 h-3" />
                        <span>Hướng dẫn xử lý</span>
                        <ChevronDown className={`w-3 h-3 transition-transform ${openDiagId === a.alarmId ? 'rotate-180' : ''}`} />
                      </button>
                    </div>

                    {openDiagId === a.alarmId && (() => {
                      const diag = diagnoseSolarAlarm(a);
                      return (
                        <div
                          className={`mt-3 p-3.5 rounded-xl border text-xs space-y-2 animate-fade-in ${
                            isDark
                              ? 'bg-slate-950/80 border-cyan-500/30 text-slate-200'
                              : 'bg-white border-cyan-200 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-extrabold text-cyan-500 dark:text-cyan-400">
                              Chẩn đoán nhanh: {diag.category}
                            </span>
                          </div>
                          <p className={isDark ? 'text-slate-300' : 'text-slate-600'}>
                            <b>Nguyên nhân thường gặp:</b> {diag.cause}
                          </p>
                          <ul className="list-disc pl-4 space-y-1">
                            {diag.steps.map((st, idx) => (
                              <li key={idx}>{st}</li>
                            ))}
                          </ul>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="sm:shrink-0">
                  {a.isProcessed ? (
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border ${
                        isDark
                          ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20'
                          : 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" /> Đã kiểm tra
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={resolvingId === a.alarmId}
                      onClick={() => handleResolve(a.alarmId)}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs transition active:scale-98 cursor-pointer shadow-md shadow-cyan-500/15 disabled:opacity-50"
                    >
                      {resolvingId === a.alarmId ? 'Đang ghi nhận...' : 'Xác Nhận Xử Lý'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
