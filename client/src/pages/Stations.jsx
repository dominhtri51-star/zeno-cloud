import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { 
  Zap, BatteryCharging, Sun, Home, MapPin, Activity, 
  CheckCircle, RefreshCw, Sliders, Radio, ArrowRight, Eye, 
  Cpu, Server, ChevronRight, ShieldCheck, Users, PlusCircle, Wifi,
  Trash2, AlertOctagon, Search, X, Filter, Hash, Tag, Check, Sparkles,
  ArrowUpDown, Layers, Share2, UserCheck, ArrowRightLeft, Building,
  Settings as SettingsIcon
} from 'lucide-react';
import { monitoringService } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAppActive } from '../platform/nativeLifecycle';
import { ErrorStateCard } from '../components/ui/StateViews';

const InverterSettingsModal = lazy(() => import('../components/InverterSettingsModal'));
const ClaimDeviceModal = lazy(() => import('../components/ClaimDeviceModal'));
const StationSettingsModal = lazy(() => import('../components/StationSettingsModal'));
const ShareStationModal = lazy(() => import('../components/ShareStationModal'));
const ReassignDealerModal = lazy(() => import('../components/ReassignDealerModal'));
const SafeDeleteModal = lazy(() => import('../components/SafeDeleteModal'));
const ClusterFleetModal = lazy(() => import('../components/ClusterFleetModal'));

export default function Stations({ onNavigate, onSelectDevice }) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const isAppActive = useAppActive();
  const [stations, setStations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [configStation, setConfigStation] = useState(null);
  
  // Modal Xem Gộp Cụm Trạm (Song Song / 3 Pha)
  const [isFleetModalOpen, setIsFleetModalOpen] = useState(false);
  const [selectedFleetStation, setSelectedFleetStation] = useState(null);

  // Modal Chia Sẻ Trạm Cho Đại Lý (Dành Cho Chủ Nhà / Người Dùng Cuối)
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [selectedStationForShare, setSelectedStationForShare] = useState(null);

  // 👑 Modal Phân Bổ / Đổi Đại Lý Quản Lý (Dành Cho Tài Khoản Tổng Master)
  const [isReassignOpen, setIsReassignOpen] = useState(false);
  const [reassignStation, setReassignStation] = useState(null);
  const [reassignDevice, setReassignDevice] = useState(null);

  // 🔒 Modal Xóa An Toàn (Master nhập mật khẩu sungo123, Dealer nhập Serial Number)
  const [isSafeDeleteOpen, setIsSafeDeleteOpen] = useState(false);
  const [safeDeleteTarget, setSafeDeleteTarget] = useState(null);

  // Bộ lọc & Tìm kiếm nhanh
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState('ALL'); // 'ALL' | 'NAME' | 'SN' | 'DTU'
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'ONLINE' | 'MULTI'
  const [sortBy, setSortBy] = useState('DEFAULT'); // 'DEFAULT' | 'NAME_ASC' | 'NAME_DESC' | 'CAPACITY_DESC'

  // Modal Cài Đặt Dự Án / Trạm
  const [isProjectSettingsOpen, setIsProjectSettingsOpen] = useState(false);
  const [selectedStationForSettings, setSelectedStationForSettings] = useState(null);

  // Modal Thêm Thiết Bị / Cấu hình WiFi
  const [isClaimOpen, setIsClaimOpen] = useState(false);

  const isDistributor = user?.userType === 1 || user?.account === 'sungo.vn' || user?.account === 'admin' || user?.account === 'zeno_admin';
  const isInstaller = user?.userType === 2 && !isDistributor;
  const isHomeowner = user?.userType === 3 && !isDistributor && !isInstaller; // người dùng cuối (tài khoản do đại lý tạo)
  // Người dùng cuối chỉ cài đặt được trạm đại lý cấp quyền CONFIG
  const canConfigStation = (st) => !isHomeowner || st?.permission === 'CONFIG';

  useEffect(() => {
    let cancelled = false;
    let timer = null;

    const scheduleNext = () => {
      if (cancelled) return;
      timer = setTimeout(async () => {
        if (cancelled) return;
        if (isAppActive && (typeof document === 'undefined' || !document.hidden)) {
          await loadStations(false);
        }
        scheduleNext();
      }, 15000);
    };

    if (isAppActive) {
      loadStations(true).finally(scheduleNext);
    }

    const onVisibility = () => {
      if (!cancelled && typeof document !== 'undefined' && !document.hidden) {
        if (timer) clearTimeout(timer);
        loadStations(false).finally(scheduleNext);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [isAppActive]);

  const loadStations = async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true);
      setLoadError('');
      const raw = await monitoringService.getStations();
      const list = Array.isArray(raw) 
        ? raw 
        : (raw?.stations || raw?.data?.stations || raw?.data || []);
      setStations(Array.isArray(list) ? list : []);
    } catch (e) {
      console.error('[Stations Load Error]:', e);
      setLoadError(e.message || 'Không thể kết nối máy chủ để tải danh sách trạm.');
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  const handleOpenConfig = (st, e) => {
    if (e) e.stopPropagation();
    // ⚡ Trong giai đoạn phát triển: Mở quyền cấu hình Inverter cho cả Chủ nhà (End-User)
    setConfigStation(st);
    setIsConfigOpen(true);
  };

  const handleOpenProjectSettings = (st, e) => {
    if (e) e.stopPropagation();
    setSelectedStationForSettings(st);
    setIsProjectSettingsOpen(true);
  };

  const handleOpenShareModal = (st, e) => {
    if (e) e.stopPropagation();
    setSelectedStationForShare(st);
    setIsShareModalOpen(true);
  };

  // Mở modal Đổi Đại Lý (Master)
  const handleOpenReassign = (st, dev, e) => {
    if (e) e.stopPropagation();
    setReassignStation(st);
    setReassignDevice(dev || null);
    setIsReassignOpen(true);
  };

  // Mở modal Xóa Trạm An Toàn (Master)
  const handleDeleteStationClick = (st, e) => {
    if (e) e.stopPropagation();
    setSafeDeleteTarget({
      type: 'station',
      id: st.stationId,
      name: st.stationName,
      title: 'Xác Nhận Xóa Trạm Năng Lượng'
    });
    setIsSafeDeleteOpen(true);
  };

  // Mở modal Xóa Thiết Bị An Toàn (Master hoặc Dealer)
  const handleDeleteDeviceClick = (st, dev, e) => {
    if (e) e.stopPropagation();
    setSafeDeleteTarget({
      type: 'device',
      id: dev.deviceId || dev.serialNumber,
      name: `Inverter ${dev.deviceName || ''} (${dev.serialNumber})`,
      serialNumber: dev.serialNumber,
      stationId: st?.stationId,
      title: isDistributor ? 'Xác Nhận Xóa Thiết Bị Vĩnh Viễn' : 'Xác Nhận Xóa Thiết Bị Khỏi Đại Lý'
    });
    setIsSafeDeleteOpen(true);
  };

  const handleExecuteSafeDelete = async ({ adminPassword, confirmSn }) => {
    if (!safeDeleteTarget) return;
    if (safeDeleteTarget.type === 'station') {
      await monitoringService.deleteStation(safeDeleteTarget.id, adminPassword);
    } else if (safeDeleteTarget.type === 'device') {
      await monitoringService.deleteDeviceSafe({
        deviceId: safeDeleteTarget.id,
        confirmSn,
        adminPassword
      });
    }
    await loadStations();
  };

  const handleDeviceClick = (st, dev) => {
    if (onSelectDevice) {
      onSelectDevice(st.stationId, dev.deviceId);
    } else if (onNavigate) {
      onNavigate('dashboard', { stationId: st.stationId, deviceId: dev.deviceId });
    }
  };

  const handleOpenFleetModal = (st, e) => {
    if (e) e.stopPropagation();
    setSelectedFleetStation(st);
    setIsFleetModalOpen(true);
  };

  const handleConfirmFleet = (fleetConfig) => {
    if (onSelectDevice) {
      onSelectDevice(fleetConfig.stationId, null, fleetConfig);
    } else if (onNavigate) {
      onNavigate('dashboard', { stationId: fleetConfig.stationId, fleetConfig });
    }
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setSearchScope('ALL');
    setStatusFilter('ALL');
    setSortBy('DEFAULT');
  };

  // Logic lọc và sắp xếp danh sách trạm & thiết bị
  const filteredStations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    let result = stations.filter((st) => {
      // 1. Kiểm tra từ khóa tìm kiếm theo Scope
      let matchQuery = true;
      if (query) {
        const nameMatch = (st.stationName && st.stationName.toLowerCase().includes(query)) ||
                          (st.stationId && String(st.stationId).toLowerCase().includes(query)) ||
                          (st.address && st.address.toLowerCase().includes(query)) ||
                          (st.ownerName && st.ownerName.toLowerCase().includes(query)) ||
                          (st.customer && st.customer.toLowerCase().includes(query)) ||
                          (st.customerName && st.customerName.toLowerCase().includes(query)) ||
                          (st.installer && st.installer.toLowerCase().includes(query)) ||
                          (st.dealerName && st.dealerName.toLowerCase().includes(query));

        const snMatch = Array.isArray(st.devices) && st.devices.some(
          (d) => d.serialNumber && d.serialNumber.toLowerCase().includes(query)
        );

        const dtuMatch = Array.isArray(st.devices) && st.devices.some(
          (d) => d.dtuCode && d.dtuCode.toLowerCase().includes(query)
        );

        const devNameMatch = Array.isArray(st.devices) && st.devices.some(
          (d) => d.deviceName && d.deviceName.toLowerCase().includes(query)
        );

        if (searchScope === 'NAME') {
          matchQuery = nameMatch;
        } else if (searchScope === 'SN') {
          matchQuery = snMatch;
        } else if (searchScope === 'DTU') {
          matchQuery = dtuMatch;
        } else {
          // 'ALL'
          matchQuery = nameMatch || snMatch || dtuMatch || devNameMatch;
        }
      }

      if (!matchQuery) return false;

      // 2. Kiểm tra bộ lọc trạng thái (Status Filter)
      if (statusFilter === 'ONLINE') {
        const hasOnline = Array.isArray(st.devices) && st.devices.some((d) => d.isOnline !== false);
        if (!hasOnline && st.devices && st.devices.length > 0) return false;
      } else if (statusFilter === 'MULTI') {
        if (!st.devices || st.devices.length < 2) return false;
      }

      return true;
    });

    // 3. Sắp xếp danh sách (Sort)
    if (sortBy === 'NAME_ASC') {
      result.sort((a, b) => (a.stationName || '').localeCompare(b.stationName || ''));
    } else if (sortBy === 'NAME_DESC') {
      result.sort((a, b) => (b.stationName || '').localeCompare(a.stationName || ''));
    } else if (sortBy === 'CAPACITY_DESC') {
      result.sort((a, b) => (parseFloat(b.capacityKw || 0) - parseFloat(a.capacityKw || 0)));
    }

    return result;
  }, [stations, searchQuery, searchScope, statusFilter, sortBy]);

  const cleanQuery = searchQuery.trim().toLowerCase();
  const isFiltering = !!cleanQuery || searchScope !== 'ALL' || statusFilter !== 'ALL' || sortBy !== 'DEFAULT';

  // Dynamic placeholder text
  const getSearchPlaceholder = () => {
    if (searchScope === 'NAME') return 'Nhập tên dự án / trạm để tìm kiếm...';
    if (searchScope === 'SN') return 'Nhập số Serial SN biến tần (VD: 3528214760-1, 6074969919-1)...';
    if (searchScope === 'DTU') return 'Nhập mã DTU truyền thông (VD: 35282147608648059097)...';
    return 'Tìm nhanh dự án theo Tên dự án, Mã SN (Serial), Mã DTU hoặc ID trạm...';
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto font-['Plus_Jakarta_Sans',sans-serif] animate-fade-in pb-16">
      
      {/* 1. Header Trang */}
      <div className={`flex flex-col md:flex-row md:items-center justify-between gap-4 ${isDark ? 'bg-[#0b101e] border-slate-800/90' : 'bg-white border-slate-200 shadow-md'} border p-5 rounded-2xl shadow-xl transition-colors duration-300`}>
        <div>
          <h1 className={`text-xl sm:text-2xl font-black ${isDark ? 'text-white' : 'text-slate-900'} flex items-center gap-2.5`}>
            <Zap className="w-6 h-6 text-amber-500" />
            {isHomeowner ? 'Trạm Của Tôi' : isDistributor ? 'Giám Sát Trạm & Kho Máy Biến Tần' : 'Trạm Trong Tài Khoản Sun Wise'}
          </h1>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'} mt-1`}>
            {isHomeowner
              ? `🏠 Tài khoản người dùng do đại lý ${user?.dealerAccount || ''} cấp. Trạm có nhãn "Chỉ xem" thì không đổi được cài đặt — liên hệ đại lý nếu cần.`
              : isDistributor
              ? '👑 Quyền Tổng Phân Phối (sungo.vn): Full quyền quản trị toàn bộ trạm trên hệ thống và phân bổ cho Đại lý.'
              : '🏢 Đại lý: hiển thị mọi trạm trong tài khoản Sun Wise của bạn (thêm trạm/máy mới bằng app Sun Wise, Zeno tự cập nhật). Bấm "Người dùng" ở từng trạm để tạo tài khoản cho chủ nhà.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Cấu hình Wi-Fi datalogger (qua Bluetooth, giống app Sun Wise) — cho đại lý & Tổng, không cho người dùng cuối */}
          {!isHomeowner && (
            <button
              onClick={() => setIsClaimOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 via-teal-500 to-amber-400 hover:from-cyan-400 text-slate-950 transition text-xs font-black flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 cursor-pointer"
            >
              <Wifi className="w-4 h-4" />
              <span>Kết nối Wi-Fi datalogger</span>
            </button>
          )}

          <button
            onClick={loadStations}
            className={`px-3.5 py-2 rounded-xl border transition text-xs font-bold flex items-center gap-1.5 cursor-pointer ${isDark ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm Mới</span>
          </button>
        </div>
      </div>

      {/* 2. Thanh Tìm Kiếm & Bộ Lọc Nhanh Tối Ưu Cho Điện Thoại & Desktop */}
      <div className={`${isDark ? 'bg-[#0b101e] border-slate-800/90' : 'bg-white border-slate-200 shadow-md'} border p-3 sm:p-4 rounded-2xl shadow-lg space-y-2.5 transition-colors duration-300`}>
        <div className="flex items-center gap-2">
          {/* Ô Nhập Tìm Kiếm Tức Thì */}
          <div className="relative flex-1">
            <Search className={`w-4 h-4 absolute left-3 top-3 ${isDark ? 'text-cyan-400' : 'text-cyan-600'} pointer-events-none`} />
            <input
              type="text"
              placeholder={getSearchPlaceholder()}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearchQuery('');
              }}
              className={`w-full pl-9 pr-9 py-2 ${
                isDark ? 'bg-slate-950/80 border-slate-800 text-white placeholder-slate-500' : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400 shadow-sm'
              } border focus:border-cyan-500 rounded-xl text-xs focus:outline-none transition font-medium`}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className={`absolute right-2.5 top-2.5 ${isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'} p-0.5 rounded-md transition cursor-pointer`}
                title="Xóa từ khóa (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sắp Xếp Nhanh (Sort Dropdown) */}
          <div className="shrink-0">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className={`px-2.5 py-2 ${isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-white border-slate-300 text-slate-800 shadow-sm'} border rounded-xl text-xs font-bold focus:outline-none focus:border-cyan-500 cursor-pointer`}
            >
              <option value="DEFAULT">Sắp xếp: Mặc định</option>
              <option value="NAME_ASC">Tên (A → Z)</option>
              <option value="NAME_DESC">Tên (Z → A)</option>
              <option value="CAPACITY_DESC">Công suất lớn nhất</option>
            </select>
          </div>
        </div>

        {/* Dải Thẻ Lọc Ngang Trượt Mượt (Scrollable Horizontal Filter Chips) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 text-xs text-nowrap">
          <button
            onClick={() => { setStatusFilter('ALL'); setSearchScope('ALL'); }}
            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition flex items-center gap-1 shrink-0 cursor-pointer ${
              statusFilter === 'ALL' && searchScope === 'ALL'
                ? isDark ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm' : 'bg-cyan-100 text-cyan-800 border border-cyan-300 shadow-sm'
                : isDark ? 'bg-slate-900/80 text-slate-400 hover:text-white border border-slate-800' : 'bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200'
            }`}
          >
            <span>Tất cả ({stations.length})</span>
          </button>

          <button
            onClick={() => setStatusFilter(statusFilter === 'ONLINE' ? 'ALL' : 'ONLINE')}
            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition flex items-center gap-1.5 shrink-0 cursor-pointer ${
              statusFilter === 'ONLINE'
                ? isDark ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm' : 'bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-sm'
                : isDark ? 'bg-slate-900/80 text-slate-400 hover:text-emerald-400 border border-slate-800' : 'bg-slate-100 text-slate-600 hover:text-emerald-700 border border-slate-200'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            <span>Trực Tuyến</span>
          </button>

          <button
            onClick={() => setStatusFilter(statusFilter === 'MULTI' ? 'ALL' : 'MULTI')}
            className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition flex items-center gap-1 shrink-0 cursor-pointer ${
              statusFilter === 'MULTI'
                ? isDark ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm' : 'bg-amber-100 text-amber-800 border border-amber-300 shadow-sm'
                : isDark ? 'bg-slate-900/80 text-slate-400 hover:text-amber-400 border border-slate-800' : 'bg-slate-100 text-slate-600 hover:text-amber-700 border border-slate-200'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Đa Inverter (≥2)</span>
          </button>

          <span className="h-4 w-px bg-slate-700/50 shrink-0 mx-0.5"></span>

          {/* Scope Pills */}
          <button
            onClick={() => setSearchScope(searchScope === 'SN' ? 'ALL' : 'SN')}
            className={`px-2 py-1 rounded-lg font-bold text-[11px] transition flex items-center gap-1 shrink-0 cursor-pointer ${
              searchScope === 'SN'
                ? isDark ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40 shadow-sm' : 'bg-teal-100 text-teal-800 border border-teal-300 shadow-sm'
                : isDark ? 'bg-slate-900/80 text-slate-400 hover:text-teal-300 border border-slate-800' : 'bg-slate-100 text-slate-600 hover:text-teal-700 border border-slate-200'
            }`}
          >
            <Hash className="w-3 h-3" />
            <span>Mã SN</span>
          </button>

          <button
            onClick={() => setSearchScope(searchScope === 'DTU' ? 'ALL' : 'DTU')}
            className={`px-2 py-1 rounded-lg font-bold text-[11px] transition flex items-center gap-1 shrink-0 cursor-pointer ${
              searchScope === 'DTU'
                ? isDark ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-sm' : 'bg-sky-100 text-sky-800 border border-sky-300 shadow-sm'
                : isDark ? 'bg-slate-900/80 text-slate-400 hover:text-sky-300 border border-slate-800' : 'bg-slate-100 text-slate-600 hover:text-sky-700 border border-slate-200'
            }`}
          >
            <Radio className="w-3 h-3" />
            <span>Mã DTU</span>
          </button>

          {isFiltering && (
            <button
              onClick={handleClearFilters}
              className="px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Đặt lại</span>
            </button>
          )}

          <span className={`text-[10px] ${isDark ? 'text-slate-500' : 'text-slate-400'} ml-auto shrink-0 pl-2`}>
            {filteredStations.length}/{stations.length} trạm
          </span>
        </div>
      </div>

      {/* 3. Danh sách các Trạm & Thiết Bị (Stations & Inverters) */}
      {loading ? (
        <div className="py-16 text-center space-y-3">
          <div className="w-8 h-8 border-3 border-cyan-400 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Đang quét trạm & thiết bị từ Cloud...</p>
        </div>
      ) : stations.length === 0 ? (
        <div className={`${isDark ? 'bg-[#0b101e] border-slate-800/90' : 'bg-white border-slate-200 shadow-md'} border rounded-2xl p-10 text-center space-y-3`}>
          <Server className={`w-12 h-12 ${isDark ? 'text-slate-600' : 'text-slate-400'} mx-auto`} />
          <h3 className={`text-base font-bold ${isDark ? 'text-slate-300' : 'text-slate-800'}`}>Chưa tìm thấy trạm nào</h3>
          <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-500'} max-w-sm mx-auto`}>
            Tài khoản hiện chưa có trạm năng lượng nào được đăng ký trên hệ thống.
          </p>
        </div>
      ) : filteredStations.length === 0 ? (
        /* Giao diện khi tìm kiếm không có kết quả */
        <div className={`${isDark ? 'bg-[#0b101e] border-slate-800/90' : 'bg-white border-slate-200 shadow-md'} border rounded-2xl p-10 text-center space-y-4 shadow-xl animate-fade-in`}>
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-500 flex items-center justify-center mx-auto shadow-lg shadow-amber-500/10">
            <Search className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className={`text-base font-bold ${isDark ? 'text-slate-200' : 'text-slate-900'}`}>Không tìm thấy dự án nào phù hợp</h3>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'} leading-relaxed`}>
              Không có dự án nào khớp với từ khóa <strong className="text-cyan-500 font-mono font-bold">"{searchQuery}"</strong> trong phạm vi đã chọn.
            </p>
          </div>
          <div>
            <button
              onClick={handleClearFilters}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 hover:from-cyan-400 text-slate-950 font-bold text-xs shadow-lg shadow-cyan-500/20 transition cursor-pointer"
            >
              Đặt Lại Tìm Kiếm & Xem Toàn Bộ
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredStations.map((st) => (
            <div 
              key={st.stationId}
              className={`${isDark ? 'bg-[#0b101e] border-slate-800/90 hover:border-slate-700/80' : 'bg-white border-slate-200 hover:border-cyan-400 shadow-md'} border rounded-2xl p-3.5 sm:p-5 shadow-xl space-y-3.5 relative overflow-hidden transition-all`}
            >
              {/* Header Trạm: Gọn gàng, hiện đại, tối ưu cho màn hình điện thoại */}
              <div className="space-y-2">
                {/* Dòng 1: Tên Trạm + Trạng Thái + Công Suất */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${st.isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'}`}></span>
                    <h2 className={`text-base sm:text-lg font-black truncate ${isDark ? 'text-white' : 'text-slate-900'} tracking-tight`}>
                      {st.stationName}
                    </h2>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                      st.isOnline 
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' 
                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                    }`}>
                      {st.isOnline ? 'Trực Tuyến' : 'Mất Kết Nối'}
                    </span>
                  </div>

                  {/* Badge Công Suất Lắp Đặt */}
                  <div className={`px-2.5 py-1 rounded-xl border flex items-center gap-1 shrink-0 ${
                    isDark ? 'bg-amber-500/10 border-amber-500/30 text-amber-400' : 'bg-amber-50 border-amber-300 text-amber-700'
                  }`}>
                    <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="font-extrabold font-mono text-xs sm:text-sm">{st.installedCapacity || `${st.capacityKw || 6} kWp`}</span>
                  </div>
                </div>

                {/* Dòng 2: Thông tin phụ (ID, Chủ trạm, Địa chỉ) */}
                <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  <span className={`font-mono font-bold px-1.5 py-0.2 rounded border ${isDark ? 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20' : 'text-cyan-700 bg-cyan-50 border-cyan-200'}`}>
                    ID: {st.stationId}
                  </span>
                  <span>•</span>
                  <span>
                    Chủ: <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>{st.customerName || st.customer || st.ownerName || 'Chưa cập nhật'}</strong>
                    {st.customer && st.customer !== (st.customerName || st.ownerName) && (
                      <span className="text-cyan-500 font-mono ml-1">(@{st.customer})</span>
                    )}
                  </span>
                  {st.address && (
                    <>
                      <span className="hidden xs:inline">•</span>
                      <span className="truncate max-w-[220px] sm:max-w-none flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-500 shrink-0 inline" />
                        {st.address}
                      </span>
                    </>
                  )}
                  {st.installer && st.installer !== 'none' && String(st.installer).toLowerCase() !== String(user?.account || '').toLowerCase() && (
                    <>
                      <span>•</span>
                      <span className="text-amber-400 font-medium">ĐL: @{st.installer}</span>
                    </>
                  )}
                </div>

                {/* Dòng 3: Thanh tác vụ nhanh đồng bộ (Horizontal Action Toolbar) */}
                <div className={`flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1.5 pb-2.5 border-b ${isDark ? 'border-slate-800/80' : 'border-slate-200'}`}>
                  {/* Người dùng */}
                  {(isInstaller || isDistributor) && onNavigate && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onNavigate('end-users', { presetStationId: st.stationId }); }}
                      className="px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition"
                      title="Quản lý tài khoản người dùng trạm này"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Người dùng{st.endUserCount ? ` (${st.endUserCount})` : ''}</span>
                    </button>
                  )}

                  {/* Cài đặt dự án */}
                  {canConfigStation(st) && (
                    <button
                      onClick={(e) => handleOpenProjectSettings(st, e)}
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition ${
                        isDark ? 'bg-slate-900 hover:bg-slate-800 text-cyan-300 border-slate-700' : 'bg-slate-100 hover:bg-slate-200 text-cyan-700 border-slate-300 shadow-sm'
                      }`}
                      title="Cài đặt đơn giá tiền điện, công suất PV và pin lưu trữ của dự án này"
                    >
                      <SettingsIcon className="w-3.5 h-3.5 text-cyan-500" />
                      <span>Dự án</span>
                    </button>
                  )}

                  {/* Cấu hình máy biến tần */}
                  {canConfigStation(st) && (
                    <button
                      onClick={(e) => handleOpenConfig(st, e)}
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition ${
                        isDark ? 'bg-slate-900 hover:bg-slate-800 text-amber-300 border-slate-700' : 'bg-slate-100 hover:bg-slate-200 text-amber-700 border-slate-300 shadow-sm'
                      }`}
                      title="Cấu hình biến tần Inverter từ xa"
                    >
                      <Sliders className="w-3.5 h-3.5 text-amber-500" />
                      <span>Cài đặt máy</span>
                    </button>
                  )}

                  {/* Quyền Người Dùng Cuối */}
                  {isHomeowner && (
                    <span className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold shrink-0 ${
                      st.permission === 'CONFIG' ? 'border-amber-500/40 text-amber-400 bg-amber-500/10' : 'border-slate-500/40 text-slate-400 bg-slate-500/10'
                    }`}>
                      {st.permission === 'CONFIG' ? '🔧 Cài đặt' : '👁 Chỉ xem'}
                    </span>
                  )}

                  {/* Đổi Đại Lý (Master) */}
                  {isDistributor && (
                    <button
                      onClick={(e) => handleOpenReassign(st, null, e)}
                      className="px-2.5 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition"
                      title="Chuyển giao hoặc gán lại Đại Lý quản lý trạm này"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      <span>Đổi ĐL</span>
                    </button>
                  )}

                  {/* Xóa Trạm (Master) */}
                  {isDistributor && (
                    <button
                      onClick={(e) => handleDeleteStationClick(st, e)}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ml-auto transition"
                      title="Xóa trạm năng lượng (yêu cầu mật khẩu sungo123)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Xóa</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Danh sách Thiết Bị (Devices / Inverters) của Trạm */}
              <div className="space-y-2.5">
                <div className={`flex items-center justify-between text-xs font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'} uppercase tracking-wider`}>
                  <div className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="text-[11px]">Thiết bị Inverter ({(st.devices && st.devices.length) || 1})</span>
                  </div>

                  {/* CHỈ hiển thị nút Xem Gộp Cụm Trạm khi trạm có TỪ 2 INVERTER TRỞ LÊN */}
                  {st.devices && st.devices.length >= 2 && (
                    <button
                      type="button"
                      onClick={(e) => handleOpenFleetModal(st, e)}
                      className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-cyan-500/20 via-teal-500/20 to-amber-500/20 hover:from-cyan-500/30 text-cyan-300 border border-cyan-500/40 text-[10px] font-bold flex items-center gap-1 cursor-pointer capitalize transition"
                      title="Xem gộp cụm trạm nhiều máy"
                    >
                      <Layers className="w-3 h-3 text-cyan-400" />
                      <span>Xem Gộp ({st.devices.length} máy)</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {(!st.devices || st.devices.length === 0) ? (
                    <div className={`col-span-full py-4 px-3 text-center rounded-xl border border-dashed ${isDark ? 'border-slate-800 text-slate-500' : 'border-slate-300 text-slate-400'} text-xs`}>
                      Chưa có thiết bị biến tần nào được liên kết trong trạm này.
                    </div>
                  ) : (
                    st.devices.map((dev) => {
                      const isSnMatch = cleanQuery && dev.serialNumber && dev.serialNumber.toLowerCase().includes(cleanQuery);
                      const isDtuMatch = cleanQuery && dev.dtuCode && dev.dtuCode.toLowerCase().includes(cleanQuery);
                      const isNameMatch = cleanQuery && dev.deviceName && dev.deviceName.toLowerCase().includes(cleanQuery);
                      const isDeviceMatched = isSnMatch || isDtuMatch || isNameMatch;

                      return (
                        <div
                          key={dev.deviceId}
                          onClick={() => handleDeviceClick(st, dev)}
                          className={`group p-3 rounded-xl cursor-pointer transition-all duration-200 flex flex-col justify-between border ${
                            isDeviceMatched
                              ? isDark
                                ? 'bg-cyan-950/40 border-cyan-400 shadow-md ring-1 ring-cyan-400/50'
                                : 'bg-cyan-50/60 border-cyan-400 shadow-sm'
                              : isDark
                                ? 'bg-slate-900/80 hover:bg-slate-850 border-slate-800/90 hover:border-cyan-500/50'
                                : 'bg-slate-50 hover:bg-cyan-50/30 border-slate-200 hover:border-cyan-400 shadow-sm'
                          }`}
                        >
                          <div className="space-y-2">
                            {/* Dòng 1: Icon + Tên Inverter + Online/Offline + Chevron */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center shrink-0">
                                  <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <h3 className={`font-bold text-xs truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                                      {dev.deviceName || 'Inverter'}
                                    </h3>
                                    <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded shrink-0 flex items-center gap-1 ${
                                      dev.isOnline !== false 
                                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                    }`}>
                                      <span className={`w-1 h-1 rounded-full ${dev.isOnline !== false ? 'bg-emerald-400' : 'bg-rose-500'}`}></span>
                                      {dev.isOnline !== false ? (dev.rssi ? `Online • ${dev.rssi}%` : 'Online') : 'Offline'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0 text-slate-400 group-hover:text-cyan-400 transition">
                                <span className="text-[10px] hidden xs:inline opacity-75">{dev.machineType || 'Hybrid'}</span>
                                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
                              </div>
                            </div>

                            {/* Dòng 2: Mã SN & Mã DTU gọn gàng (2 cột) */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px]">
                              <div className={`px-2 py-1 rounded-lg border flex items-center justify-between ${
                                isDark ? 'bg-slate-950/60 border-slate-800/80 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
                              }`}>
                                <span className="text-slate-500 text-[10px] flex items-center gap-1">
                                  <Hash className="w-2.5 h-2.5 text-slate-400" />
                                  SN:
                                </span>
                                <span className={`font-bold font-mono truncate ml-1 text-right ${isSnMatch ? 'text-amber-400' : isDark ? 'text-white' : 'text-slate-900'}`}>
                                  {dev.serialNumber || '--'}
                                </span>
                              </div>

                              <div className={`px-2 py-1 rounded-lg border flex items-center justify-between ${
                                isDark ? 'bg-slate-950/60 border-slate-800/80 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
                              }`}>
                                <span className="text-slate-500 text-[10px] flex items-center gap-1">
                                  <Radio className="w-2.5 h-2.5 text-slate-400" />
                                  DTU:
                                </span>
                                <span className={`font-bold font-mono truncate ml-1 text-right ${isDtuMatch ? 'text-amber-400' : 'text-cyan-400'}`}>
                                  {dev.dtuCode || '--'}
                                </span>
                              </div>
                            </div>

                            {/* Cảnh báo Mất Tín Hiệu DTU (nếu có) */}
                            {dev.isOnline === false && dev.lastOnlineAt && (
                              <div className={`flex items-center justify-between gap-1 text-[10px] text-rose-400 px-1`}>
                                <span className="opacity-80">Mất tín hiệu từ:</span>
                                <span className="font-mono">{dev.lastOnlineAt.replace('T', ' ').slice(0, 19)}</span>
                              </div>
                            )}
                          </div>

                          {/* Dòng 3: Tác vụ Quản Trị & Nút Mở Bảng Điều Khiển */}
                          <div className={`mt-2.5 pt-2 border-t ${isDark ? 'border-slate-800/80' : 'border-slate-200'} flex items-center justify-between text-xs`}>
                            <div className="flex items-center gap-1">
                              {/* Đổi Đại Lý (Master) */}
                              {isDistributor && (
                                <button
                                  type="button"
                                  onClick={(e) => handleOpenReassign(st, dev, e)}
                                  className="px-2 py-0.5 rounded bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 text-[10px] font-bold transition cursor-pointer"
                                  title="Đổi đại lý phụ trách máy này"
                                >
                                  Đổi ĐL
                                </button>
                              )}

                              {/* Xóa Máy */}
                              {(isDistributor || isInstaller) && (
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteDeviceClick(st, dev, e)}
                                  className="px-2 py-0.5 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[10px] font-bold transition cursor-pointer"
                                  title="Xóa máy"
                                >
                                  Xóa máy
                                </button>
                              )}
                            </div>

                            <span className="text-cyan-400 font-bold text-[11px] flex items-center gap-1 group-hover:underline">
                              <span>Mở giám sát</span>
                              <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition" />
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && loadError && stations.length === 0 && (
        <ErrorStateCard
          title="Chưa tải được danh sách trạm"
          message={loadError}
          onRetry={() => loadStations(true)}
        />
      )}

      {/* Remote Configuration Modal (nạp động khi mở) */}
      {isConfigOpen && (
        <Suspense fallback={null}>
          <InverterSettingsModal
            station={configStation}
            isOpen={isConfigOpen}
            readOnly={!canConfigStation(configStation)}
            onClose={() => setIsConfigOpen(false)}
          />
        </Suspense>
      )}

      {/* Claim Device & WiFi Provisioning Modal (nạp động khi mở) */}
      {isClaimOpen && (
        <Suspense fallback={null}>
          <ClaimDeviceModal
            isOpen={isClaimOpen}
            onClose={() => setIsClaimOpen(false)}
            onSuccess={loadStations}
          />
        </Suspense>
      )}

      {/* Station Project Settings Modal */}
      {isProjectSettingsOpen && (
        <Suspense fallback={null}>
          <StationSettingsModal
            isOpen={isProjectSettingsOpen}
            station={selectedStationForSettings}
            onClose={() => setIsProjectSettingsOpen(false)}
            onSaved={loadStations}
          />
        </Suspense>
      )}

      {/* Share Station to Dealer Modal */}
      {isShareModalOpen && (
        <Suspense fallback={null}>
          <ShareStationModal
            isOpen={isShareModalOpen}
            station={selectedStationForShare}
            onClose={() => setIsShareModalOpen(false)}
            onShared={loadStations}
          />
        </Suspense>
      )}

      {/* 👑 Reassign Dealer Modal */}
      {isReassignOpen && (
        <Suspense fallback={null}>
          <ReassignDealerModal
            isOpen={isReassignOpen}
            station={reassignStation}
            device={reassignDevice}
            onClose={() => setIsReassignOpen(false)}
            onSuccess={loadStations}
          />
        </Suspense>
      )}

      {/* 🔒 Safe Delete Modal */}
      {isSafeDeleteOpen && (
        <Suspense fallback={null}>
          <SafeDeleteModal
            isOpen={isSafeDeleteOpen}
            onClose={() => setIsSafeDeleteOpen(false)}
            onConfirm={handleExecuteSafeDelete}
            title={safeDeleteTarget?.title}
            itemName={safeDeleteTarget?.name}
            itemId={safeDeleteTarget?.id}
            itemType={safeDeleteTarget?.type}
            serialNumber={safeDeleteTarget?.serialNumber}
            isMaster={isDistributor}
            isDealer={isInstaller}
          />
        </Suspense>
      )}

      {/* ⚡ Modal Xem Gộp Cụm Trạm */}
      {isFleetModalOpen && (
        <Suspense fallback={null}>
          <ClusterFleetModal
            isOpen={isFleetModalOpen}
            station={selectedFleetStation}
            onClose={() => setIsFleetModalOpen(false)}
            onConfirmFleet={handleConfirmFleet}
          />
        </Suspense>
      )}
    </div>
  );
}
