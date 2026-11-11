import React, { useState, useEffect, useRef } from 'react';
import { 
  Settings, X, Sliders, Shield, Zap, RefreshCw, 
  CheckCircle2, CheckCircle, AlertTriangle, Battery, Clock, 
  Cpu, Radio, Activity, Check, Gauge, ChevronDown, 
  Sparkles, Layers, ChevronRight, HelpCircle, Save,
  Flame, Power, Wrench, RotateCcw
} from 'lucide-react';
import api from '../services/api';
import { useTheme } from '../contexts/ThemeContext';
import DeviceExtraSettings from './DeviceExtraSettings';

export default function RemoteConfigModal({ station, isOpen, onClose }) {
  const { isDark } = useTheme();
  const [activeTab, setActiveTab] = useState('quick'); // 'quick' | 'advanced'

  // ================= 1. CÀI ĐẶT NHANH (MẶC ĐỊNH CHUẨN XÁC THEO HÌNH) =================
  const [workMode, setWorkMode] = useState('SELF_CONSUMPTION'); // Tự Dùng Tối Đa
  const [pvEnergyModel, setPvEnergyModel] = useState('LOAD_FIRST'); // Ưu Tiên Tải Đầu Tiên
  const [ctMeterType, setCtMeterType] = useState('CT'); // Kẹp Dòng CT
  const [ctRatio, setCtRatio] = useState('2500'); // Tỷ lệ biến dòng CT (Chuẩn Zeno Solar Inverter: 2500)
  const [syncVnTime, setSyncVnTime] = useState(true); // Tự đồng bộ UTC+7 (VN)
  const [batteryType, setBatteryType] = useState('lithium'); // Mặc định: lithium (Lithium BMS CAN/485)
  const [liProtocol, setLiProtocol] = useState('1'); // Mặc định: 1: CANBUS (CANBUS Lithium BMS)

  // Giao diện cố định 10/10 Quản Lý Pin (Mặc định chuẩn theo hình)
  const [chargeCurrent, setChargeCurrent] = useState(60); // 60 A
  const [dischargeCurrent, setDischargeCurrent] = useState(100); // 100 A
  const [dischargeInGridCurrent, setDischargeInGridCurrent] = useState(80); // 80 A (BatteryDischargeCurrentInGrid)
  const [cutoffSoc, setCutoffSoc] = useState(20); // 20 %

  // ================= 2. CÀI ĐẶT NÂNG CAO (41 THANH GHI MODBUS) =================
  const [advConfig, setAdvConfig] = useState({
    // Nhóm 1: Chế Độ Nguồn & Vận Hành
    outputSourcePrioritySetting: '4',
    chargerSourcePrioritySetting: '2',
    gridTieOperationSetting: '0',
    OnlyPVSell: '0',
    machineNotAllowOutput: '0',

    // Nhóm 2: Đo Đếm & Bám Tải
    CT_MeterSetting: '1',
    CTRatio: '2500',
    ZeroToGrid: '0',
    FeedPower: '0',

    // Nhóm 3: Cấu Hình Pin & BMS Lithium
    batteryTypeSettings: '3',
    LiActive: '1',
    LiProtocol: '1',
    BMSAddress: '0',
    BMSError: '0',
    timeSetting: '',
    TOUEnable: '0',

    // Nhóm 4: Quản Lý Dòng & Ngưỡng Dung Lượng Pin
    maxTotalChargeCurrentSetting: '60',
    maxUtilityChargeCurrentSetting: '60',
    MaximumBatteryDischargeCurrent: '100',
    BatteryDischargeCurrentInGrid: '80',
    StopDischargeSOC: '20',
    UnderSOC: '10',
    RedischargeSOC: '20',
    MaxChargeSOC: '100',
    EPSOffSOC: '15',

    // Nhóm 5: Cài Đặt Điện Áp Sạc/Xả Theo Volt
    bulkChargingVoltageSetting: '55.8',
    flotingChargingVoltageSetting: '54.0',
    LowBatteryCutOffVoltageSetting: '48',
    comebackBatteryModeVolSBUPriority: '52.0',
    comebackUtilityModeVolSBUPriority: '46.0',
    batteryEqualizationVoltageSetting: '56.4',
    batteryEqualizationIntervalSetting: '30',
    batteryEqualizationTimeoutSetting: '120',

    // Nhóm 6: Lưới Điện AC & Tiêu Chuẩn Hòa Lưới
    acInputRangeSetting: '1',
    outputVoltageSettings: '230',
    outputFrequencySetting: '0',
    GridCode: '0',
    GFCICheck: '1',
    ParallelModel: '0',

    // Nhóm 7: Nguồn Dự Phòng EPS & Bảo Vệ Tự Động
    DualOutputSwitch: '0',
    EnterDualOutputFunctionalVoltage: '48.0',
    epsOnSOC: '25',
    epsOnVoltage: '48.0',
    epsPower: '100',
    overloadAutoRestartStatusSetting: '1',
    overTemperatureAutoRestartStatusSetting: '1',
    transferToBypassOverloadStatusSetting: '1',
    ledPatternLightSetting: '1'
  });

  const [expandedSections, setExpandedSections] = useState({
    group1: true,
    group2: false,
    group3: false,
    group4: false,
    group5: false,
    group6: false,
    group7: false
  });

  const toggleSection = (grp) => {
    setExpandedSections(prev => ({ ...prev, [grp]: !prev[grp] }));
  };

  const handleAdvChange = (key, val) => {
    setAdvConfig(prev => ({ ...prev, [key]: val }));
    if (key === 'batteryTypeSettings') {
      if (val === '2') setBatteryType('use');
      else if (val === '0') setBatteryType('agm');
      else if (val === '1') setBatteryType('fld');
      else if (val === '3') setBatteryType('lithium');
    } else if ((key === 'outputSourcePrioritySetting') && workModeOptions.length) {
      setWorkMode(`RAW:${val}`);
    } else if ((key === 'chargerSourcePrioritySetting') && pvModelOptions.length) {
      setPvEnergyModel(`RAW:${val}`);
    } else if (key === 'outputSourcePrioritySetting' || key === 'outputSourcePriority') {
      let mappedWorkMode = 'SELF_CONSUMPTION';
      if (val === '4' || val === 'self' || val === 'SELF') mappedWorkMode = 'SELF_CONSUMPTION';
      else if (val === '1' || val === 'solar_first') mappedWorkMode = 'BATTERY_FIRST';
      else if (val === '2' || val === 'utility_first') mappedWorkMode = 'BACKUP_UPS';
      else if (val === '3' || val === 'sub' || val === 'SUB') mappedWorkMode = 'FEED_IN_GRID';
      setWorkMode(mappedWorkMode);
    } else if (key === 'chargerSourcePrioritySetting') {
      if (val === '2') setPvEnergyModel('LOAD_FIRST');
      else if (val === '1') setPvEnergyModel('BATTERY_FIRST');
      else if (val === '3') setPvEnergyModel('GRID_FIRST');
    } else if (key === 'CT_MeterSetting') {
      setCtMeterType(val === '1' ? 'CT' : 'METER');
    } else if (key === 'CTRatio') {
      setCtRatio(String(val));
    } else if (key === 'maxTotalChargeCurrentSetting') {
      setChargeCurrent(parseInt(val, 10) || 60);
    } else if (key === 'MaximumBatteryDischargeCurrent') {
      setDischargeCurrent(parseInt(val, 10) || 100);
    } else if (key === 'BatteryDischargeCurrentInGrid') {
      setDischargeInGridCurrent(parseInt(val, 10) || 80);
    } else if (key === 'StopDischargeSOC') {
      setCutoffSoc(parseInt(val, 10) || 20);
    }
  };

  const handleCtRatioChange = (val) => {
    setCtRatio(String(val));
    setAdvConfig(prev => ({ ...prev, CTRatio: String(val) }));
  };

  const handleBatteryTypeChange = (val) => {
    setBatteryType(val);
    let numVal = '3';
    let liActive = '1';
    let liProt = liProtocol || '1';
    if (val === 'use') { numVal = '2'; liActive = '0'; }
    else if (val === 'agm') { numVal = '0'; liActive = '0'; }
    else if (val === 'fld') { numVal = '1'; liActive = '0'; }
    else if (val === 'pylon485') { numVal = '3'; liProt = '0'; liActive = '1'; }
    else if (val === 'lithium') { numVal = '3'; liProt = '1'; liActive = '1'; }
    setAdvConfig(prev => ({
      ...prev,
      batteryTypeSettings: numVal,
      LiActive: liActive,
      LiProtocol: liProt
    }));
  };

  const handleWorkModeChange = (val) => {
    setWorkMode(val);
    if (String(val).startsWith('RAW:')) {
      setAdvConfig(prev => ({ ...prev, outputSourcePrioritySetting: String(val).slice(4) }));
      return;
    }
    let numVal = '4';
    if (val === 'BATTERY_FIRST' || val === '1') numVal = '1';
    else if (val === 'BACKUP_UPS' || val === '2') numVal = '2';
    else if (val === 'FEED_IN_GRID' || val === '3') numVal = '3';
    else if (val === 'SELF_CONSUMPTION' || val === '4' || val === 'self') numVal = '4';
    setAdvConfig(prev => ({ ...prev, outputSourcePrioritySetting: numVal }));
  };

  const handlePvModelChange = (val) => {
    setPvEnergyModel(val);
    if (String(val).startsWith('RAW:')) {
      setAdvConfig(prev => ({ ...prev, chargerSourcePrioritySetting: String(val).slice(4) }));
      return;
    }
    let numVal = '2';
    if (val === 'BATTERY_FIRST') numVal = '1';
    else if (val === 'GRID_FIRST') numVal = '3';
    setAdvConfig(prev => ({ ...prev, chargerSourcePrioritySetting: numVal }));
  };

  const handleCtMeterChange = (val) => {
    setCtMeterType(val);
    setAdvConfig(prev => ({ ...prev, CT_MeterSetting: val === 'CT' ? '1' : '2' }));
  };

  const handleLiProtocolChange = (val) => {
    setLiProtocol(val);
    setAdvConfig(prev => ({ ...prev, LiProtocol: String(val), LiActive: '1' }));
  };

  const handleChargeCurrentChange = (val) => {
    setChargeCurrent(val);
    setAdvConfig(prev => ({ ...prev, maxTotalChargeCurrentSetting: String(val) })); // không đụng dòng sạc từ lưới
  };

  const handleDischargeCurrentChange = (val) => {
    setDischargeCurrent(val);
    setAdvConfig(prev => ({ ...prev, MaximumBatteryDischargeCurrent: String(val) }));
  };

  const handleDischargeInGridCurrentChange = (val) => {
    setDischargeInGridCurrent(val);
    setAdvConfig(prev => ({ ...prev, BatteryDischargeCurrentInGrid: String(val) }));
  };

  const handleCutoffSocChange = (val) => {
    setCutoffSoc(val);
    setAdvConfig(prev => ({ ...prev, StopDischargeSOC: String(val) }));
  };

  const [currentTimeVn, setCurrentTimeVn] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingCurrent, setLoadingCurrent] = useState(false);
  const [loadedFromCloud, setLoadedFromCloud] = useState(false);
  // Thông tin THẬT từ danh sách cài đặt của máy (giống app Sun Wise)
  const [cfgMeta, setCfgMeta] = useState({});          // key -> {supported, writeKey, options, min, max, valueDisplay, unit}
  const [cfgSources, setCfgSources] = useState({});    // key -> DEVICE | DEVICE_STATE | LAST_WRITE | DEFAULT
  const [configListInfo, setConfigListInfo] = useState(null); // {available, count, error}
  const [otherConfigs, setOtherConfigs] = useState([]); // cài đặt máy có nhưng form cố định chưa có ô riêng
  const [extraEdits, setExtraEdits] = useState({});     // các thay đổi người dùng làm trên "Cài đặt khác của máy"
  const [liveFields, setLiveFields] = useState([]);     // toàn bộ khóa viễn trắc máy đang gửi
  const handleExtraEdit = (key, value, original) => {
    setExtraEdits(prev => {
      const next = { ...prev };
      if (String(value) === String(original ?? '')) delete next[key]; else next[key] = String(value);
      return next;
    });
  };
  const [workModeOptions, setWorkModeOptions] = useState([]);
  const [pvModelOptions, setPvModelOptions] = useState([]);
  const [verifyInfo, setVerifyInfo] = useState(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagData, setDiagData] = useState(null);   // kết quả chẩn đoán hiển thị NGAY trong app
  const [diagError, setDiagError] = useState('');
  const [diagCopied, setDiagCopied] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [presetAppliedToast, setPresetAppliedToast] = useState(false);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) + ' ' + now.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
      setCurrentTimeVn(timeStr);
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, []);

  const prevOpenRef = useRef(false);
  const initialConfigRef = useRef({});

  // Tự động tải trạng thái hiện tại thực tế của Inverter chỉ 1 lần duy nhất khi mở Modal
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      loadCurrentConfig();
    }
    prevOpenRef.current = isOpen;
  }, [isOpen]);

  const loadCurrentConfig = async () => {
    setLoadingCurrent(true);
    try {
      const deviceId = station?.devices?.[0]?.deviceId;
      if (!deviceId) {
        setErrorMsg('Trạm chưa có Inverter liên kết — không thể đọc cấu hình.');
        return;
      }
      setErrorMsg('');
      const res = await api.get(`/stations/config/current?deviceId=${deviceId}`);
      // Hỗ trợ cả trường hợp response đã được unwrap bởi axios interceptor lẫn raw response
      const payload = res?.quick ? res : (res?.data?.quick ? res.data : (res?.data || res));
      if (payload && (payload.quick || payload.advanced)) {
        const { quick, advanced } = payload;
        const initialMap = {};

        if (quick) {
          if (quick.workMode) { setWorkMode(quick.workMode); initialMap.workMode = quick.workMode; }
          if (quick.pvEnergyModel) { setPvEnergyModel(quick.pvEnergyModel); initialMap.pvEnergyModel = quick.pvEnergyModel; }
          if (quick.ctMeterType) { setCtMeterType(quick.ctMeterType); initialMap.ctMeterType = quick.ctMeterType; }
          if (quick.ctRatio !== undefined) { setCtRatio(String(quick.ctRatio)); initialMap.ctRatio = String(quick.ctRatio); }
          else if (advanced?.CTRatio) { setCtRatio(String(advanced.CTRatio)); initialMap.ctRatio = String(advanced.CTRatio); }
          if (quick.batteryType) { setBatteryType(quick.batteryType); initialMap.batteryType = quick.batteryType; }
          if (quick.liProtocol) { setLiProtocol(String(quick.liProtocol)); initialMap.liProtocol = String(quick.liProtocol); }
          if (quick.chargeCurrent !== undefined) { setChargeCurrent(Number(quick.chargeCurrent)); initialMap.chargeCurrent = Number(quick.chargeCurrent); }
          if (quick.dischargeCurrent !== undefined) { setDischargeCurrent(Number(quick.dischargeCurrent)); initialMap.dischargeCurrent = Number(quick.dischargeCurrent); }
          if (quick.dischargeInGridCurrent !== undefined) { setDischargeInGridCurrent(Number(quick.dischargeInGridCurrent)); initialMap.dischargeInGridCurrent = Number(quick.dischargeInGridCurrent); }
          if (quick.cutoffSoc !== undefined) { setCutoffSoc(Number(quick.cutoffSoc)); initialMap.cutoffSoc = Number(quick.cutoffSoc); }
        }
        if (advanced) {
          setAdvConfig(prev => {
            const next = { ...prev, ...advanced };
            Object.assign(initialMap, next);
            if (advanced.CTRatio) {
              setCtRatio(String(advanced.CTRatio));
            }
            return next;
          });
        }
        initialConfigRef.current = initialMap;
        setCfgMeta(payload.meta || {});
        setCfgSources(payload.sources || {});
        setOtherConfigs(Array.isArray(payload.otherDeviceConfigs) ? payload.otherDeviceConfigs : []);
        setLiveFields(Array.isArray(payload.liveFields) ? payload.liveFields : []);
        setExtraEdits({});
        setWorkModeOptions(Array.isArray(quick?.workModeOptions) ? quick.workModeOptions : []);
        setPvModelOptions(Array.isArray(quick?.pvEnergyModelOptions) ? quick.pvEnergyModelOptions : []);
        setConfigListInfo({ available: Boolean(payload.configListAvailable), count: payload.configListCount || 0, error: payload.configListError || null });
        // Chỉ coi là "đã đọc từ Inverter" khi Cloud thực sự trả về thông số của thiết bị
        const reported = Number(payload.deviceReportedCount || 0);
        setLoadedFromCloud(reported > 0 || payload.sources === undefined);
        if (payload.sources && reported === 0) {
          setErrorMsg('⚠️ Inverter chưa báo thông số cài đặt về Cloud (DTU ngoại tuyến?). Các giá trị đang hiển thị là mặc định, KHÔNG phải giá trị thật trên máy.');
        }
      }
    } catch (e) {
      console.warn('Lỗi đọc trạng thái cấu hình hiện tại từ Inverter:', e);
      setLoadedFromCloud(false);
      setErrorMsg(`Không đọc được cấu hình hiện tại từ Inverter: ${e.message}`);
    } finally {
      setLoadingCurrent(false);
    }
  };

  const isRecommendedActive = 
    workMode === 'SELF_CONSUMPTION' &&
    pvEnergyModel === 'LOAD_FIRST' &&
    ctMeterType === 'CT' &&
    String(ctRatio) === '2500' &&
    syncVnTime === true &&
    batteryType === 'lithium' &&
    liProtocol === '1' &&
    chargeCurrent === 60 &&
    dischargeCurrent === 100 &&
    dischargeInGridCurrent === 80 &&
    cutoffSoc === 20;

  const handleApplyRecommendedPreset = () => {
    // Máy tự công bố bảng mã chế độ => không áp mã mặc định của Zeno (có thể là chế độ khác trên máy này)
    if (!workModeOptions.length) handleWorkModeChange('SELF_CONSUMPTION');
    if (!pvModelOptions.length) handlePvModelChange('LOAD_FIRST');
    handleCtMeterChange('CT');
    handleCtRatioChange('2500');
    setSyncVnTime(true);
    handleBatteryTypeChange('lithium');
    handleLiProtocolChange('1');
    handleChargeCurrentChange(60);
    handleDischargeCurrentChange(100);
    handleDischargeInGridCurrentChange(80);
    handleCutoffSocChange(20);

    setPresetAppliedToast(true);
    setTimeout(() => setPresetAppliedToast(false), 2000);
  };

  const isAdvRecommendedActive =
    advConfig.outputSourcePrioritySetting === '4' &&
    advConfig.chargerSourcePrioritySetting === '2' &&
    advConfig.gridTieOperationSetting === '0' &&
    advConfig.CT_MeterSetting === '1' &&
    advConfig.CTRatio === '2500' &&
    advConfig.batteryTypeSettings === '3' &&
    advConfig.LiProtocol === '1' &&
    advConfig.maxTotalChargeCurrentSetting === '60' &&
    advConfig.MaximumBatteryDischargeCurrent === '100' &&
    advConfig.BatteryDischargeCurrentInGrid === '80' &&
    advConfig.StopDischargeSOC === '20' &&
    advConfig.bulkChargingVoltageSetting === '55.8' &&
    advConfig.LowBatteryCutOffVoltageSetting === '48' &&
    advConfig.epsOnSOC === '25';

  const handleApplyAdvRecommendedPreset = () => {
    setAdvConfig(prev => ({
      ...prev,
      outputSourcePrioritySetting: workModeOptions.length ? prev.outputSourcePrioritySetting : '4',
      chargerSourcePrioritySetting: pvModelOptions.length ? prev.chargerSourcePrioritySetting : '2',
      gridTieOperationSetting: '0',
      OnlyPVSell: '0',
      machineNotAllowOutput: '0',
      CT_MeterSetting: '1',
      CTRatio: '2500',
      ZeroToGrid: '0',
      FeedPower: '0',
      batteryTypeSettings: '3',
      LiActive: '1',
      LiProtocol: '1',
      BMSAddress: '0',
      BMSError: '0',
      TOUEnable: '0',
      maxTotalChargeCurrentSetting: '60',
      MaximumBatteryDischargeCurrent: '100',
      BatteryDischargeCurrentInGrid: '80',
      StopDischargeSOC: '20',
      UnderSOC: '10',
      RedischargeSOC: '20',
      MaxChargeSOC: '100',
      EPSOffSOC: '15',
      bulkChargingVoltageSetting: '55.8',
      flotingChargingVoltageSetting: '54.0',
      LowBatteryCutOffVoltageSetting: '48',
      comebackBatteryModeVolSBUPriority: '52.0',
      comebackUtilityModeVolSBUPriority: '46.0',
      batteryEqualizationVoltageSetting: '56.4',
      batteryEqualizationIntervalSetting: '30',
      batteryEqualizationTimeoutSetting: '120',
      acInputRangeSetting: '1',
      outputVoltageSettings: '230',
      outputFrequencySetting: '0',
      GridCode: '0',
      GFCICheck: '1',
      ParallelModel: '0',
      DualOutputSwitch: '0',
      EnterDualOutputFunctionalVoltage: '48.0',
      epsOnSOC: '25',
      epsOnVoltage: '48.0',
      epsPower: '100',
      overloadAutoRestartStatusSetting: '1',
      overTemperatureAutoRestartStatusSetting: '1',
      transferToBypassOverloadStatusSetting: '1',
      ledPatternLightSetting: '1'
    }));

    setBatteryType('lithium');
    if (!workModeOptions.length) setWorkMode('SELF_CONSUMPTION');
    if (!pvModelOptions.length) setPvEnergyModel('LOAD_FIRST');
    setCtMeterType('CT');
    setCtRatio('2500');
    setLiProtocol('1');
    setChargeCurrent(60);
    setDischargeCurrent(100);
    setDischargeInGridCurrent(80);
    setCutoffSoc(20);

    setPresetAppliedToast(true);
    setTimeout(() => setPresetAppliedToast(false), 2000);
  };

  // ======== Hỗ trợ hiển thị theo danh sách cài đặt THẬT của máy ========
  const isUnsupported = (key) => cfgMeta?.[key]?.supported === false;

  const SOURCE_LABEL = {
    DEVICE: { text: 'Máy báo', cls: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30' },
    DEVICE_STATE: { text: 'Viễn trắc', cls: 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30' },
    LAST_WRITE: { text: 'Vừa ghi, chờ máy xác nhận', cls: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
    DEFAULT: { text: 'Mặc định — KHÔNG phải giá trị trên máy', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' }
  };

  const FieldInfo = ({ k }) => {
    const m = cfgMeta?.[k];
    const src = cfgSources?.[k];
    if (!m && !src) return null;
    if (m?.supported === false) {
      return (
        <div className="mb-1 text-[10px] font-semibold text-rose-400">Máy này không có thông số này — đã khóa, không gửi</div>
      );
    }
    const sl = SOURCE_LABEL[src];
    return (
      <div className="mb-1 flex flex-wrap items-center gap-1 text-[10px]">
        {sl && <span className={`px-1.5 py-0.5 rounded border font-semibold ${sl.cls}`}>{sl.text}</span>}
        {m?.valueDisplay && <span className={`px-1.5 py-0.5 rounded border ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'}`}>Sun Wise: {m.valueDisplay}{m.unit ? ` ${m.unit}` : ''}</span>}
        {(m?.min !== null && m?.min !== undefined) || (m?.max !== null && m?.max !== undefined)
          ? <span className={isDark ? 'text-slate-500' : 'text-slate-500'}>Giới hạn máy: {m.min ?? '…'} – {m.max ?? '…'}</span>
          : null}
        {m?.writeKey && m.writeKey !== k && <span className={isDark ? 'text-slate-500' : 'text-slate-500'}>khóa trên máy: {m.writeKey}</span>}
      </div>
    );
  };

  // Lựa chọn của select: dùng danh sách máy công bố; nếu không có thì dùng bảng mặc định của Zeno.
  // Giá trị máy đang dùng mà không có trong bảng => vẫn hiện ra (không lặng lẽ nhảy sang lựa chọn đầu tiên).
  const renderDeviceOptions = (key, fallback) => {
    const opts = cfgMeta?.[key]?.options;
    const current = String(advConfig[key] ?? '');
    if (Array.isArray(opts) && opts.length) {
      const list = opts.map(o => <option key={`dev-${o.value}`} value={String(o.value)}>{o.value}: {o.label}</option>);
      if (current && !opts.some(o => String(o.value) === current)) list.unshift(<option key="dev-current" value={current}>{current}: (giá trị lạ máy đang dùng)</option>);
      return list;
    }
    const fbValues = React.Children.toArray(fallback?.props?.children).map(c => String(c?.props?.value ?? ''));
    if (current && !fbValues.includes(current)) {
      return <>{<option key="cur-unknown" value={current}>{current}: (máy đang dùng — chưa rõ nghĩa)</option>}{fallback}</>;
    }
    return fallback;
  };

  // Hỏi lại Cloud xem Inverter đã nhận giá trị chưa (thử 4 lần, mỗi lần cách 6 giây)
  const verifyWrites = async (deviceId, expected) => {
    setVerifyInfo({ status: 'checking', confirmed: 0, total: Object.keys(expected).length, items: [] });
    for (let attempt = 1; attempt <= 4; attempt++) {
      await new Promise(r => setTimeout(r, 6000));
      try {
        const v = await api.post('/stations/config/verify', { deviceId, expected });
        const data = v?.items ? v : (v?.data || v);
        const items = Array.isArray(data?.items) ? data.items : [];
        const confirmed = items.filter(i => i.status === 'CONFIRMED').length;
        setVerifyInfo({ status: confirmed === items.length ? 'done' : 'checking', confirmed, total: items.length, items, attempt, listAvailable: data?.configListAvailable });
        if (items.length && confirmed === items.length) {
          setSuccessMsg(`✅ Inverter đã xác nhận đủ ${confirmed}/${items.length} thông số.`);
          return;
        }
      } catch (e) {
        setVerifyInfo(prev => ({ ...(prev || {}), status: 'error', error: e.message }));
        return;
      }
    }
    setVerifyInfo(prev => ({ ...(prev || {}), status: 'timeout' }));
  };

  // Lấy dữ liệu chẩn đoán (dữ liệu thô của Cloud + cách Zeno hiểu) và HIỂN THỊ ngay trong app.
  // Trước đây tạo file tải về bằng <a download> — WebView của app Android bỏ qua lệnh này nên bấm không có gì xảy ra.
  const downloadDiagnostics = async () => {
    const deviceId = station?.devices?.[0]?.deviceId;
    setDiagError('');
    setDiagCopied(false);
    if (!deviceId) {
      setDiagData(null);
      setDiagError('Trạm chưa có Inverter liên kết (không có deviceId) — không thể lấy dữ liệu chẩn đoán.');
      return;
    }
    setDiagLoading(true);
    setDiagData({ loading: true });
    try {
      const res = await api.get(`/stations/diagnostics?deviceId=${encodeURIComponent(deviceId)}`);
      const data = res?.stateFields ? res : (res?.data?.stateFields ? res.data : res);
      if (!data || data.success === false) throw new Error(data?.message || 'Server không trả dữ liệu chẩn đoán');
      setDiagData(data);
    } catch (e) {
      setDiagData(null);
      setDiagError(`Không lấy được dữ liệu chẩn đoán: ${e.response?.data?.message || e.message}. Nếu báo "phiên không hợp lệ", hãy Đăng xuất rồi đăng nhập lại.`);
    } finally {
      setDiagLoading(false);
    }
  };

  const diagText = diagData && !diagData.loading ? JSON.stringify(diagData, null, 2) : '';

  const copyDiagnostics = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(diagText);
      } else {
        throw new Error('no clipboard');
      }
      setDiagCopied(true);
    } catch (e) {
      // Dự phòng cho WebView cũ: chọn sẵn nội dung để người dùng tự giữ & sao chép
      const ta = document.getElementById('zeno-diag-text');
      if (ta) { ta.focus(); ta.select(); }
      try { document.execCommand('copy'); setDiagCopied(true); } catch (_) {}
    }
    setTimeout(() => setDiagCopied(false), 2500);
  };

  const shareDiagnostics = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Zeno - dữ liệu chẩn đoán', text: diagText });
        return;
      }
    } catch (e) { /* người dùng hủy */ }
    // Trình duyệt máy tính: tải file
    try {
      const blob = new Blob([diagText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zeno-chan-doan-${diagData?.deviceId || 'thiet-bi'}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      copyDiagnostics();
    }
  };

  if (!isOpen) return null;

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setLoading(true);
    setSuccessMsg('');
    setErrorMsg('');

    try {
      const deviceId = station?.devices?.[0]?.deviceId;
      if (!deviceId) {
        setErrorMsg('Trạm chưa có Inverter liên kết — không thể ghi cấu hình.');
        return;
      }
      // An toàn: không ghi tab Nâng Cao khi chưa đọc được cấu hình thật của Inverter,
      // nếu không toàn bộ ~41 thanh ghi sẽ bị ghi đè bằng giá trị mặc định.
      if (activeTab !== 'quick' && !loadedFromCloud) {
        setErrorMsg('Chưa đọc được cấu hình thật từ Inverter nên không thể ghi Cài Đặt Nâng Cao. Vui lòng kiểm tra DTU trực tuyến rồi mở lại.');
        return;
      }

      let batTypeVal = '3';
      if (batteryType === 'use') batTypeVal = '2';
      else if (batteryType === 'agm') batTypeVal = '0';
      else if (batteryType === 'fld') batTypeVal = '1';
      else if (batteryType === 'pylon485') batTypeVal = '3';

      let workModeVal = advConfig.outputSourcePrioritySetting || '4';
      if (String(workMode).startsWith('RAW:')) workModeVal = String(workMode).slice(4);
      else if (workMode === 'BATTERY_FIRST' || workMode === '1') workModeVal = '1';
      else if (workMode === 'BACKUP_UPS' || workMode === '2') workModeVal = '2';
      else if (workMode === 'FEED_IN_GRID' || workMode === '3') workModeVal = '3';
      else if (workMode === 'SELF_CONSUMPTION' || workMode === '4' || workMode === 'self') workModeVal = '4';

      let pvModelVal = '2';
      if (String(pvEnergyModel).startsWith('RAW:')) pvModelVal = String(pvEnergyModel).slice(4);
      else if (pvEnergyModel === 'BATTERY_FIRST' || pvEnergyModel === '1') pvModelVal = '1';
      else if (pvEnergyModel === 'GRID_FIRST' || pvEnergyModel === '3') pvModelVal = '3';

      const initial = initialConfigRef.current || {};
      const changedConfigs = {};

      if (activeTab === 'quick') {
        // So sánh từng trường của Cài Đặt Nhanh với trạng thái ban đầu của Inverter
        if (workMode !== initial.workMode) {
          changedConfigs.outputSourcePrioritySetting = workModeVal;
        }
        if (pvEnergyModel !== initial.pvEnergyModel) {
          changedConfigs.chargerSourcePrioritySetting = pvModelVal;
        }
        if (ctMeterType !== initial.ctMeterType) {
          changedConfigs.CT_MeterSetting = ctMeterType === 'CT' ? '1' : '2';
        }
        if (ctMeterType === 'CT' && String(ctRatio) !== String(initial.ctRatio || initial.CTRatio || '2500')) {
          changedConfigs.CTRatio = String(ctRatio);
        }
        if (batteryType !== initial.batteryType) {
          changedConfigs.batteryTypeSettings = batTypeVal;
          changedConfigs.LiActive = batTypeVal === '3' ? '1' : '0';
        }
        if (String(liProtocol) !== String(initial.liProtocol)) {
          changedConfigs.LiProtocol = String(liProtocol || '1');
          changedConfigs.LiActive = '1';
        }
        if (Number(chargeCurrent) !== Number(initial.chargeCurrent)) {
          changedConfigs.maxTotalChargeCurrentSetting = String(chargeCurrent);
        }
        if (Number(dischargeCurrent) !== Number(initial.dischargeCurrent)) {
          changedConfigs.MaximumBatteryDischargeCurrent = String(dischargeCurrent);
        }
        if (Number(dischargeInGridCurrent) !== Number(initial.dischargeInGridCurrent)) {
          changedConfigs.BatteryDischargeCurrentInGrid = String(dischargeInGridCurrent);
        }
        if (Number(cutoffSoc) !== Number(initial.cutoffSoc)) {
          changedConfigs.StopDischargeSOC = String(cutoffSoc);
        }
      } else {
        // So sánh từng thanh ghi trong Cài Đặt Nâng Cao
        for (const [k, v] of Object.entries(advConfig)) {
          if (k === 'timeSetting' || isUnsupported(k)) continue;
          const initVal = initial[k] !== undefined ? String(initial[k]) : undefined;
          if (initVal !== undefined && String(v) !== initVal) {
            changedConfigs[k] = String(v);
          }
        }
      }

      if (activeTab !== 'quick') {
        for (const [k, v] of Object.entries(extraEdits)) {
          if (v === '' || v === undefined || v === null) continue;
          changedConfigs[k] = String(v);
        }
      }
      for (const k of Object.keys(changedConfigs)) {
        if (isUnsupported(k)) delete changedConfigs[k];
      }
      const changedCount = Object.keys(changedConfigs).length;

      // Nếu không có thay đổi nào so với Inverter thực tế, thông báo ngay và đóng modal
      if (changedCount === 0) {
        setSuccessMsg('✨ Thông số hiện tại đã khớp 100% với Inverter thực tế (Không có thay đổi cần gửi)!');
        setTimeout(() => {
          setSuccessMsg('');
          onClose();
        }, 1200);
        return;
      }

      console.log(`[RemoteConfigModal] Đẩy ${changedCount} thanh ghi thay đổi xuống Inverter:`, changedConfigs);

      if (syncVnTime) changedConfigs.sync_vn_time = '1'; // server tự điền giờ Việt Nam hiện tại

      const result = await api.post('/stations/config/batch-write', { deviceId, configs: changedConfigs });
      const results = Array.isArray(result?.results) ? result.results : [];
      const failed = results.filter(r => !r.success);

      // Cập nhật snapshot CHỈ với các thanh ghi Cloud đã nhận thành công
      for (const r of results) {
        if (r.success) initialConfigRef.current[r.key] = r.value;
      }
      const okKeys = new Set(results.filter(r => r.success).map(r => r.key));
      if (okKeys.size) {
        setOtherConfigs(prev => prev.map(c => (okKeys.has(c.key) && extraEdits[c.key] !== undefined ? { ...c, value: extraEdits[c.key], valueDisplay: c.valueDisplay === String(c.value) ? extraEdits[c.key] : c.valueDisplay } : c)));
        setExtraEdits(prev => { const n = { ...prev }; okKeys.forEach(k => delete n[k]); return n; });
      }
      if (failed.length > 0 || result?.success === false) {
        const okCount = result?.syncedCount ?? (results.length - failed.length);
        setErrorMsg(`⚠️ Chỉ ghi được ${okCount}/${result?.total ?? results.length} thông số. Thất bại: ${failed.map(f => `${f.key}${f.message ? ` (${f.message})` : ''}`).join(', ') || result?.message}`);
        return;
      }
      if (activeTab === 'quick') {
        initialConfigRef.current.workMode = workMode;
        initialConfigRef.current.pvEnergyModel = pvEnergyModel;
        initialConfigRef.current.ctMeterType = ctMeterType;
        initialConfigRef.current.ctRatio = ctRatio;
        initialConfigRef.current.CTRatio = ctRatio;
        initialConfigRef.current.batteryType = batteryType;
        initialConfigRef.current.liProtocol = liProtocol;
        initialConfigRef.current.chargeCurrent = chargeCurrent;
        initialConfigRef.current.dischargeCurrent = dischargeCurrent;
        initialConfigRef.current.dischargeInGridCurrent = dischargeInGridCurrent;
        initialConfigRef.current.cutoffSoc = cutoffSoc;
      }

      const sentOk = results.filter(r => r.success && !r.skipped);
      setSuccessMsg(`✅ Cloud hãng đã nhận ${sentOk.length} lệnh${result?.skippedCount ? ` (${result.skippedCount} thông số đã đúng sẵn)` : ''}. Đang chờ Inverter xác nhận...`);
      if (sentOk.length > 0) {
        verifyWrites(deviceId, Object.fromEntries(sentOk.map(r => [r.key, r.value])));
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || err.message || 'Lỗi ghi cấu hình từ xa');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Cửa sổ Popup */}
      <div className={`w-full max-w-2xl sm:rounded-3xl rounded-2xl shadow-2xl animate-scale-up h-[90vh] max-h-[820px] flex flex-col overflow-hidden relative transition-colors duration-300 ${
        isDark ? 'bg-[#0b101e] border border-slate-800/90 text-white' : 'bg-white border border-slate-200 text-slate-900 shadow-2xl'
      }`}>
        
        {/* Header - Cố định ở đỉnh */}
        <div className={`shrink-0 flex items-center justify-between p-3.5 sm:p-5 border-b z-20 ${
          isDark ? 'border-slate-800 bg-[#0d1424]' : 'border-slate-200 bg-slate-50/90'
        }`}>
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0 pr-2">
            <div className="p-2 sm:p-2.5 rounded-xl bg-amber-500/15 text-amber-500 border border-amber-500/25 shrink-0">
              <Sliders className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h3 className={`font-extrabold text-sm sm:text-base ${isDark ? 'text-white' : 'text-slate-900'}`}>Cấu Hình Inverter & Pin BMS</h3>
                {loadingCurrent ? (
                  <span className="text-[9px] sm:text-[10px] text-amber-500 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full font-medium flex items-center gap-1 animate-pulse">
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" /> Đang đọc...
                  </span>
                ) : (
                  loadedFromCloud && (
                    <span className="text-[9px] sm:text-[10px] text-emerald-600 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                      <CheckCircle className="w-2.5 h-2.5" /> Đã nạp thông số
                    </span>
                  )
                )}
              </div>
              <p className={`text-[11px] sm:text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'} truncate mt-0.5`}>Trạm: <span className="text-cyan-500 font-bold">{station?.stationName || 'sungoPlant'}</span> (41 Thanh Ghi Chuẩn)</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className={`p-1.5 sm:p-2 rounded-xl transition cursor-pointer shrink-0 ${
              isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Tab Selector - Cố định */}
        <div className={`shrink-0 flex border-b px-4 pt-2 z-20 ${
          isDark ? 'border-slate-800 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-100/80'
        }`}>
          <button
            type="button"
            onClick={() => setActiveTab('quick')}
            className={`pb-2.5 px-4 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer ${
              activeTab === 'quick'
                ? 'border-amber-500 text-amber-500'
                : isDark ? 'border-transparent text-slate-400 hover:text-slate-200' : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>Cài Đặt Nhanh (Preset Chuẩn)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('advanced')}
            className={`pb-2.5 px-4 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition cursor-pointer ${
              activeTab === 'advanced'
                ? 'border-amber-500 text-amber-500'
                : isDark ? 'border-transparent text-slate-400 hover:text-slate-200' : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Cài Đặt Nâng Cao (41 Thanh Ghi)</span>
          </button>
        </div>

        {/* Form Body - Cuộn mượt mà bên trong, không che khuất Header & Footer */}
        <form id="remoteConfigForm" onSubmit={handleSaveConfig} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 min-h-0">
          {presetAppliedToast && (
            <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs sm:text-sm font-bold flex items-center space-x-2 animate-fade-in">
              <Sparkles className="w-4 h-4 text-emerald-400 flex-shrink-0 animate-spin" />
              <span>Đã kích hoạt và nạp toàn bộ cấu hình Chuẩn Khuyên Dùng 100%!</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-xs sm:text-sm font-semibold flex items-center space-x-2 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-400 text-xs sm:text-sm font-semibold flex items-center space-x-2 animate-fade-in">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}


          {/* Trạng thái nguồn dữ liệu cấu hình + xác nhận sau khi ghi + chẩn đoán */}
          <div className={`p-3 rounded-xl border text-[11px] sm:text-xs space-y-2 ${isDark ? 'bg-slate-900/60 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {configListInfo === null ? 'Đang đọc danh sách cài đặt của Inverter...'
                  : configListInfo.available
                    ? <>📋 Đã đọc <b>{configListInfo.count}</b> cài đặt từ chính Inverter (giống app Sun Wise). Ô có nhãn <b>“Mặc định”</b> là máy không báo giá trị.</>
                    : <>⚠️ Không đọc được danh sách cài đặt của Inverter{configListInfo.error ? ` (${configListInfo.error})` : ''}. Chỉ hiển thị giá trị viễn trắc đọc lại — hãy kiểm tra DTU trực tuyến.</>}
              </span>
              <button
                type="button"
                onClick={downloadDiagnostics}
                disabled={diagLoading}
                className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1 cursor-pointer ${isDark ? 'border-slate-700 hover:border-cyan-500 text-slate-200' : 'border-slate-300 hover:border-cyan-600 text-slate-700 bg-white'}`}
                title="Tải file JSON gồm dữ liệu thô của Cloud và cách Zeno đang hiểu, để đối chiếu với app Sun Wise"
              >
                <Activity className="w-3.5 h-3.5" /> {diagLoading ? 'Đang lấy...' : 'Xem dữ liệu chẩn đoán'}
              </button>
            </div>
            {diagError && (
              <div className="text-rose-400 font-semibold">{diagError}</div>
            )}
            {diagData && (
              <div className={`rounded-lg border p-2 space-y-2 ${isDark ? 'border-slate-700 bg-slate-950/60' : 'border-slate-300 bg-white'}`}>
                {diagData.loading ? (
                  <div className="text-amber-500">⏳ Đang đọc dữ liệu thô từ Cloud hãng...</div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 font-mono text-[10px]">
                      <span>Viễn trắc: <b>{diagData.responses?.stateLatest?.fieldCount ?? 0}</b> khóa</span>
                      <span>Luồng NL: <b>{diagData.responses?.energyFlow?.fieldCount ?? 0}</b> khóa</span>
                      <span>Cài đặt: <b>{diagData.responses?.configList?.count ?? 0}</b> mục</span>
                      <span>Cân bằng NL: <b className={diagData.interpreted?.energyBalance?.ok === false ? 'text-rose-400' : 'text-emerald-500'}>{diagData.interpreted?.energyBalance?.bestConvention || diagData.interpreted?.energyBalance?.reason || '--'}</b></span>
                    </div>
                    {diagData.interpreted?.keysUsed && (
                      <div className="font-mono text-[10px] leading-relaxed">
                        {Object.entries(diagData.interpreted.keysUsed).map(([k, v]) => `${k} ← ${v}`).join(' · ')}
                      </div>
                    )}
                    <textarea
                      id="zeno-diag-text"
                      readOnly
                      value={diagText}
                      className={`w-full h-40 font-mono text-[10px] rounded border p-1.5 ${isDark ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-300 text-slate-800'}`}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={copyDiagnostics} className="px-2.5 py-1 rounded-lg border border-cyan-500/40 text-cyan-500 font-bold cursor-pointer">
                        {diagCopied ? '✓ Đã sao chép' : 'Sao chép'}
                      </button>
                      <button type="button" onClick={shareDiagnostics} className="px-2.5 py-1 rounded-lg border border-emerald-500/40 text-emerald-500 font-bold cursor-pointer">
                        Chia sẻ / Lưu file
                      </button>
                      <button type="button" onClick={() => setDiagData(null)} className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${isDark ? 'border-slate-700 text-slate-400' : 'border-slate-300 text-slate-600'}`}>
                        Đóng
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            {verifyInfo && (
              <div className={verifyInfo.status === 'done' ? 'text-emerald-500 font-semibold' : (verifyInfo.status === 'checking' ? 'text-amber-500' : 'text-rose-400')}>
                {verifyInfo.status === 'checking' && `⏳ Đang chờ Inverter xác nhận: ${verifyInfo.confirmed}/${verifyInfo.total} thông số...`}
                {verifyInfo.status === 'done' && `✅ Inverter đã xác nhận ${verifyInfo.confirmed}/${verifyInfo.total} thông số.`}
                {verifyInfo.status === 'timeout' && `⚠️ Sau ~25 giây Inverter mới xác nhận ${verifyInfo.confirmed}/${verifyInfo.total} thông số. Lệnh đã nằm trên Cloud; nếu DTU đang ngoại tuyến, máy sẽ nhận khi kết nối lại. Mở lại cửa sổ này sau ít phút để kiểm tra.`}
                {verifyInfo.status === 'error' && `⚠️ Không kiểm tra lại được: ${verifyInfo.error}`}
                {Array.isArray(verifyInfo.items) && verifyInfo.items.some(i => i.status !== 'CONFIRMED') && verifyInfo.status !== 'checking' && (
                  <div className="mt-1 font-mono text-[10px] opacity-90">
                    {verifyInfo.items.filter(i => i.status !== 'CONFIRMED').map(i => `${i.key}: gửi ${i.expected}, máy đang ${i.current ?? '?'}`).join(' · ')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ================= TAB 1: CÀI ĐẶT NHANH (MẶC ĐỊNH CHUẨN THEO HÌNH) ================= */}
          {activeTab === 'quick' && (
            <div className="space-y-4 animate-fade-in">
              <div className="space-y-3">
                <div className={`flex items-center justify-between pb-1 border-b ${isDark ? 'border-slate-800/80' : 'border-slate-200'}`}>
                  <label className={`block text-xs font-black ${isDark ? 'text-amber-400' : 'text-amber-600'} uppercase tracking-wider flex items-center gap-1.5`}>
                    <Zap className="w-3.5 h-3.5" /> CÀI ĐẶT NHANH (QUICK SETUP)
                  </label>

                  <button
                    type="button"
                    onClick={handleApplyRecommendedPreset}
                    className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all duration-200 flex items-center gap-1.5 cursor-pointer shadow-md ${
                      isRecommendedActive
                        ? isDark
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-emerald-500/10 ring-1 ring-emerald-500/30'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-300 shadow-sm ring-1 ring-emerald-400/30'
                        : isDark
                          ? 'bg-slate-800/90 text-slate-300 border border-slate-700 hover:border-emerald-500 hover:text-emerald-400'
                          : 'bg-white text-slate-700 border border-slate-300 hover:border-emerald-500 hover:text-emerald-700 shadow-sm'
                    }`}
                    title="Nhấp để tự động nạp cấu hình tối ưu 100%"
                  >
                    <Check className={`w-3.5 h-3.5 ${isRecommendedActive ? (isDark ? 'text-emerald-400' : 'text-emerald-600') : (isDark ? 'text-slate-400' : 'text-slate-500')}`} />
                    <span>Chuẩn Khuyên Dùng 100%</span>
                  </button>
                </div>

                {/* 1. Chế Độ Hoạt Động -> Mặc định: Tự Dùng Tối Đa */}
                <div className="space-y-1">
                  <label className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} block`}>
                    1. Chế Độ Hoạt Động (Chế độ ưu tiên đầu ra — outputSourcePrioritySetting)
                  </label>
                  <div className="relative">
                    <select
                      value={workMode}
                      onChange={(e) => handleWorkModeChange(e.target.value)}
                      className={`w-full ${
                        isDark ? 'bg-[#101828] border-slate-800 text-slate-100 hover:border-amber-500/60' : 'bg-white border-slate-300 text-slate-900 shadow-sm hover:border-amber-500'
                      } border focus:border-amber-500 text-xs font-bold rounded-xl py-2.5 pl-3.5 pr-9 appearance-none cursor-pointer focus:outline-none transition`}
                    >
                      {workModeOptions.length > 0 ? workModeOptions.map(o => (
                        <option key={o.value} value={`RAW:${o.value}`} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>{o.value}: {o.label}</option>
                      )) : (<>
                      {String(workMode).startsWith('RAW:') && (
                        <option value={workMode} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>Mã {String(workMode).slice(4)} (máy đang dùng — chưa rõ nghĩa)</option>
                      )}
                      <option value="SELF_CONSUMPTION" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        ⚡ 4: Selfuse (Tự dùng)
                      </option>
                      <option value="BATTERY_FIRST" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        🔋 1: SBU (PV → Pin → Lưới)
                      </option>
                      <option value="BACKUP_UPS" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        🛡️ 2: MKS (Ưu tiên lưới)
                      </option>
                      <option value="FEED_IN_GRID" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        🌐 3: SUB (Solar Utility Battery)
                      </option>
                      </>)}
                    </select>
                    <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none`} />
                  </div>
                </div>

                {/* 2. Mô Hình Năng Lượng PV -> Mặc định: Load First */}
                <div className="space-y-1">
                  <label className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} block`}>
                    2. Ưu Tiên Nguồn Sạc Pin (chargerSourcePrioritySetting)
                  </label>
                  <div className="relative">
                    <select
                      value={pvEnergyModel}
                      onChange={(e) => handlePvModelChange(e.target.value)}
                      className={`w-full ${
                        isDark ? 'bg-[#101828] border-slate-800 text-slate-100 hover:border-cyan-500/60' : 'bg-white border-slate-300 text-slate-900 shadow-sm hover:border-cyan-500'
                      } border focus:border-cyan-500 text-xs font-bold rounded-xl py-2.5 pl-3.5 pr-9 appearance-none cursor-pointer focus:outline-none transition`}
                    >
                      {pvModelOptions.length > 0 ? pvModelOptions.map(o => (
                        <option key={o.value} value={`RAW:${o.value}`} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>{o.value}: {o.label}</option>
                      )) : (<>
                      {String(pvEnergyModel).startsWith('RAW:') && (
                        <option value={pvEnergyModel} className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>Mã {String(pvEnergyModel).slice(4)} (máy đang dùng — chưa rõ nghĩa)</option>
                      )}
                      <option value="LOAD_FIRST" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        ☀️ 2: Chỉ năng lượng mặt trời (không sạc từ lưới)
                      </option>
                      <option value="BATTERY_FIRST" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        ⚡ 1: Lưới điện hoặc năng lượng mặt trời
                      </option>
                      <option value="GRID_FIRST" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        🔆 3: Năng lượng mặt trời trước, thiếu thì sạc lưới
                      </option>
                      </>)}
                    </select>
                    <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none`} />
                  </div>
                </div>

                {/* 3. Thiết Bị Đo Đếm Phụ Tải -> Mặc định: Kẹp Dòng CT & Tỷ lệ CT = 2500 */}
                <div className="space-y-2">
                  <div className="space-y-1">
                    <label className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} block`}>
                      3. Thiết Bị Đo Đếm Phụ Tải (Cảm biến đo bám tải — CT_MeterSetting)
                    </label>
                    <div className="relative">
                      <select
                        value={ctMeterType}
                        onChange={(e) => handleCtMeterChange(e.target.value)}
                        className={`w-full ${
                          isDark ? 'bg-[#101828] border-slate-800 text-slate-100 hover:border-teal-500/60' : 'bg-white border-slate-300 text-slate-900 shadow-sm hover:border-teal-500'
                        } border focus:border-teal-500 text-xs font-bold rounded-xl py-2.5 pl-3.5 pr-9 appearance-none cursor-pointer focus:outline-none transition`}
                      >
                        <option value="CT" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                          🧲 Kẹp Dòng CT (CT Clamp) — Đo tức thời chống phát ngược
                        </option>
                        <option value="METER" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                          📟 Đồng Hồ Điện Meter — Đo 2 chiều qua cổng RS485
                        </option>
                      </select>
                      <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none`} />
                    </div>
                  </div>

                  {/* Thông số tỷ lệ biến dòng CT chuẩn 2500 khi chọn Kẹp CT */}
                  {ctMeterType === 'CT' && (
                    <div className={`p-3 rounded-xl border ${
                      isDark ? 'bg-teal-950/20 border-teal-800/40 text-teal-300' : 'bg-teal-50/70 border-teal-200 text-teal-800'
                    } flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 animate-fade-in`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <Gauge className="w-4 h-4 text-teal-400 shrink-0" />
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold">Tỷ lệ biến dòng CT (CTRatio):</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-400 font-extrabold border border-teal-500/30">
                              Chuẩn 2500:1 (Zeno Solar)
                            </span>
                          </div>
                          <p className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'} mt-0.5`}>
                            Cài đặt chuẩn cho Inverter Zeno Solar / Sun Wise là 2500
                          </p>
                        </div>
                      </div>
                      <div className="relative w-full sm:w-auto shrink-0">
                        <select
                          value={ctRatio}
                          onChange={(e) => handleCtRatioChange(e.target.value)}
                          className={`w-full sm:w-auto ${
                            isDark ? 'bg-slate-900 border-teal-700/60 text-teal-300' : 'bg-white border-teal-300 text-teal-800 shadow-sm'
                          } border text-xs font-bold font-mono rounded-lg py-1.5 pl-3 pr-8 focus:outline-none focus:border-teal-500 cursor-pointer`}
                        >
                          <option value="2500">2500 (Chuẩn Zeno Solar)</option>
                          <option value="2000">2000 (Tùy chọn CT 2000:1)</option>
                          <option value="3000">3000 (Tùy chọn CT 3000:1)</option>
                          <option value="1000">1000 (Tùy chọn CT 1000:1)</option>
                        </select>
                        <ChevronDown className={`w-3.5 h-3.5 ${isDark ? 'text-teal-400' : 'text-teal-600'} absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Cài Đặt Thời Gian & 5. Loại Pin (Mặc định lithium theo hình) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <div className="space-y-1">
                    <label className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} block flex items-center gap-1.5`}>
                      <Clock className="w-3.5 h-3.5 text-sky-500" /> 4. Cài Đặt Thời Gian
                    </label>
                    <div className={`${isDark ? 'bg-[#101828] border-slate-800' : 'bg-white border-slate-300 shadow-sm'} border rounded-xl py-2 px-3 flex items-center justify-between`}>
                      <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'} font-medium`}>UTC+7 (VN):</span>
                      <span className={`text-xs font-bold ${isDark ? 'text-sky-300' : 'text-sky-700'} font-mono`}>{currentTimeVn || 'Đang đồng bộ...'}</span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} block flex items-center gap-1.5`}>
                      <Battery className="w-3.5 h-3.5 text-emerald-500" /> 5. Loại Pin (Battery Type)
                    </label>
                    <div className="relative">
                      <select
                        value={batteryType}
                        onChange={(e) => handleBatteryTypeChange(e.target.value)}
                        className={`w-full ${
                          isDark ? 'bg-[#101828] border-slate-800 text-emerald-300 hover:border-emerald-500/60' : 'bg-white border-slate-300 text-emerald-700 shadow-sm hover:border-emerald-500'
                        } border focus:border-emerald-500 text-xs font-bold rounded-xl py-2 pl-3 pr-8 appearance-none cursor-pointer focus:outline-none transition font-mono`}
                      >
                        <option value="lithium" className={isDark ? 'bg-slate-900 text-emerald-300' : 'bg-white text-emerald-700'}>
                          lithium (Lithium BMS CAN/485)
                        </option>
                        <option value="pylon485" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                          pylon485 (Pylontech RS485 - Chuẩn)
                        </option>
                        <option value="use" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                          use (User-Defined Tùy Chỉnh)
                        </option>
                        <option value="agm" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                          agm (Kín Khí AGM)
                        </option>
                        <option value="fld" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                          fld (Axit Ngập Nước Flooded)
                        </option>
                      </select>
                      <ChevronDown className={`w-3.5 h-3.5 ${isDark ? 'text-slate-400' : 'text-slate-500'} absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
                    </div>
                  </div>
                </div>

                {/* 6. Giao Thức Lithium (Mặc định 1: CANBUS theo hình) */}
                <div className="space-y-1 pt-1">
                  <label className={`text-xs font-bold ${isDark ? 'text-slate-300' : 'text-slate-700'} block flex items-center gap-1.5`}>
                    <Cpu className="w-3.5 h-3.5 text-purple-500" /> 6. Giao Thức Lithium (LiProtocol)
                  </label>
                  <div className="relative">
                    <select
                      value={liProtocol}
                      onChange={(e) => handleLiProtocolChange(e.target.value)}
                      className={`w-full ${
                        isDark ? 'bg-[#101828] border-slate-800 text-purple-300 hover:border-purple-500/60' : 'bg-white border-slate-300 text-purple-700 shadow-sm hover:border-purple-500'
                      } border focus:border-purple-500 text-xs font-bold rounded-xl py-2.5 pl-3.5 pr-9 appearance-none cursor-pointer focus:outline-none transition font-mono`}
                    >
                      <option value="1" className={isDark ? 'bg-slate-900 text-purple-300' : 'bg-white text-purple-700'}>
                        1: CANBUS (CANBUS Lithium BMS)
                      </option>
                      <option value="0" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        0: pylon485 (Pylontech RS485)
                      </option>
                      <option value="2" className={isDark ? 'bg-slate-900 text-white' : 'bg-white text-slate-900'}>
                        2: Deye / Growatt (Giao thức Deye / Growatt)
                      </option>
                    </select>
                    <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none`} />
                  </div>
                </div>
              </div>

              {/* Khối Quản Lý Pin 10/10 (Mặc định: Sạc 60A, Xả 100A, SOC 20%) */}
              <div className={`space-y-3.5 pt-2 border-t ${isDark ? 'border-slate-800/80' : 'border-slate-200'}`}>
                <div className={`flex items-center justify-between text-xs font-black ${isDark ? 'text-slate-300' : 'text-slate-700'} uppercase tracking-wider`}>
                  <span>QUẢN LÝ PIN LƯU TRỮ BMS</span>
                  <span className={`${isDark ? 'text-emerald-400' : 'text-emerald-600'} text-[11px] font-mono font-bold`}>● TỰ ĐỘNG CÂN BẰNG</span>
                </div>

                {/* Dòng Sạc Pin: 60A */}
                <div className={`${isDark ? 'bg-slate-900/90 border-slate-800/90' : 'bg-slate-50 border-slate-200 shadow-sm'} p-3.5 rounded-2xl border space-y-1.5`}>
                  <div className="flex justify-between items-center">
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>Dòng Sạc Pin BMS Tối Đa</span>
                    <span className="text-sm font-extrabold text-amber-500 font-mono">{chargeCurrent} A</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    step="5"
                    value={chargeCurrent}
                    onChange={(e) => handleChargeCurrentChange(Number(e.target.value))}
                    className={`w-full h-1.5 ${isDark ? 'bg-slate-750' : 'bg-slate-200'} rounded-lg appearance-none cursor-pointer accent-amber-500`}
                  />
                  <div className={`flex justify-between text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'} font-medium`}>
                    <span>10A (Êm dịu)</span>
                    <span>100A (Sạc nhanh)</span>
                  </div>
                </div>

                {/* Dòng Xả Pin BMS Tối Đa: 100A */}
                <div className={`${isDark ? 'bg-slate-900/90 border-slate-800/90' : 'bg-slate-50 border-slate-200 shadow-sm'} p-3.5 rounded-2xl border space-y-1.5`}>
                  <div className="flex justify-between items-center">
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>Dòng Xả Pin BMS Tối Đa (MaximumBatteryDischargeCurrent)</span>
                    <span className="text-sm font-extrabold text-cyan-500 font-mono">{dischargeCurrent} A</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="120"
                    step="5"
                    value={dischargeCurrent}
                    onChange={(e) => handleDischargeCurrentChange(Number(e.target.value))}
                    className={`w-full h-1.5 ${isDark ? 'bg-slate-750' : 'bg-slate-200'} rounded-lg appearance-none cursor-pointer accent-cyan-500`}
                  />
                  <div className={`flex justify-between text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'} font-medium`}>
                    <span>10A (Tiết kiệm)</span>
                    <span>120A (Công suất cao)</span>
                  </div>
                </div>

                {/* Dòng Xả Pin Khi Có Lưới: 80A */}
                <div className={`${isDark ? 'bg-slate-900/90 border-slate-800/90' : 'bg-slate-50 border-slate-200 shadow-sm'} p-3.5 rounded-2xl border space-y-1.5`}>
                  <div className="flex justify-between items-center">
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>Dòng Xả Pin Khi Có Lưới (BatteryDischargeCurrentInGrid)</span>
                    <span className="text-sm font-extrabold text-teal-500 font-mono">{dischargeInGridCurrent} A</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="120"
                    step="5"
                    value={dischargeInGridCurrent}
                    onChange={(e) => handleDischargeInGridCurrentChange(Number(e.target.value))}
                    className={`w-full h-1.5 ${isDark ? 'bg-slate-750' : 'bg-slate-200'} rounded-lg appearance-none cursor-pointer accent-teal-500`}
                  />
                  <div className={`flex justify-between text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'} font-medium`}>
                    <span>10A (Bảo vệ lưới)</span>
                    <span>120A (Xả tối đa)</span>
                  </div>
                </div>

                {/* Ngưỡng Ngắt Xả Pin: 20% */}
                <div className={`${isDark ? 'bg-slate-900/90 border-slate-800/90' : 'bg-slate-50 border-slate-200 shadow-sm'} p-3.5 rounded-2xl border space-y-1.5`}>
                  <div className="flex justify-between items-center">
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>Ngưỡng Ngắt Xả Pin (Cut-off SOC)</span>
                    <span className="text-sm font-extrabold text-emerald-500 font-mono">{cutoffSoc} %</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="30"
                    step="1"
                    value={cutoffSoc}
                    onChange={(e) => handleCutoffSocChange(Number(e.target.value))}
                    className={`w-full h-1.5 ${isDark ? 'bg-slate-750' : 'bg-slate-200'} rounded-lg appearance-none cursor-pointer accent-emerald-500`}
                  />
                  <div className={`flex justify-between text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'} font-medium`}>
                    <span>5% (Xả kiệt)</span>
                    <span>30% (Bảo vệ pin tối đa)</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 2: CÀI ĐẶT NÂNG CAO (41 THANH GHI MODBUS) ================= */}
          {activeTab === 'advanced' && (
            <div className="space-y-3.5 animate-fade-in">
              <div className={`p-3 border rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 ${
                isDark ? 'bg-cyan-950/40 border-cyan-800/60' : 'bg-cyan-50 border-cyan-200 shadow-sm'
              }`}>
                <div className="flex items-center space-x-2">
                  <Wrench className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-cyan-600'} flex-shrink-0`} />
                  <div>
                    <span className={`${isDark ? 'text-cyan-300' : 'text-cyan-900'} text-xs font-bold block`}>Cấu hình chuyên sâu 41 thanh ghi Modbus chuẩn hãng</span>
                    <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'} font-mono`}>41 / 41 Registers</span>
                  </div>
                </div>

                {/* NÚT BẤM CẤU HÌNH CHUẨN KHUYÊN DÙNG (KHÔI PHỤC) */}
                <button
                  type="button"
                  onClick={handleApplyAdvRecommendedPreset}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all duration-200 flex items-center gap-1.5 cursor-pointer shadow-md w-full sm:w-auto justify-center ${
                    isAdvRecommendedActive
                      ? isDark
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-emerald-500/10 ring-1 ring-emerald-500/30'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-300 shadow-sm ring-1 ring-emerald-400/30'
                      : isDark
                        ? 'bg-slate-800/90 text-amber-300 border border-amber-500/50 hover:bg-amber-500/20 hover:border-amber-400'
                        : 'bg-white text-amber-700 border border-amber-300 hover:bg-amber-50 shadow-sm'
                  }`}
                  title="Khôi phục toàn bộ 41 thanh ghi Modbus về chuẩn khuyên dùng 100%"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${isAdvRecommendedActive ? (isDark ? 'text-emerald-400' : 'text-emerald-600') : (isDark ? 'text-amber-400' : 'text-amber-600')}`} />
                  <span>Chuẩn Khuyên Dùng 100% (Khôi Phục)</span>
                </button>
              </div>

              {/* NHÓM 1: Chế Độ Nguồn & Vận Hành */}
              <div className={`${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200 shadow-sm'} rounded-xl border overflow-hidden`}>
                <button
                  type="button"
                  onClick={() => toggleSection('group1')}
                  className={`w-full p-3.5 flex items-center justify-between text-left ${isDark ? 'hover:bg-slate-850' : 'hover:bg-slate-50'} transition cursor-pointer`}
                >
                  <div className="flex items-center space-x-2">
                    <Power className={`w-4 h-4 ${isDark ? 'text-amber-400' : 'text-amber-500'}`} />
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>1. Chế Độ Nguồn & Vận Hành (Priority & Operation)</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} transition-transform ${expandedSections.group1 ? 'rotate-180' : ''}`} />
                </button>
                {expandedSections.group1 && (
                  <div className={`p-3.5 border-t ${isDark ? 'border-slate-800/80 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70'} space-y-3`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          outputSourcePrioritySetting
                        </label>
                        <FieldInfo k="outputSourcePrioritySetting" />
                        <select
                          value={advConfig.outputSourcePrioritySetting}
                          disabled={isUnsupported('outputSourcePrioritySetting')}
                          onChange={e => handleAdvChange('outputSourcePrioritySetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('outputSourcePrioritySetting', <>
                          <option value="4">4: Selfuse (Tự dùng)</option>
                          <option value="1">1: SBU (PV → Pin → Lưới)</option>
                          <option value="2">2: MKS (Ưu tiên lưới)</option>
                          <option value="3">3: SUB (Solar Utility Battery)</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          chargerSourcePrioritySetting
                        </label>
                        <FieldInfo k="chargerSourcePrioritySetting" />
                        <select
                          value={advConfig.chargerSourcePrioritySetting}
                          disabled={isUnsupported('chargerSourcePrioritySetting')}
                          onChange={e => handleAdvChange('chargerSourcePrioritySetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('chargerSourcePrioritySetting', <>
                          <option value="2">2: Chỉ năng lượng mặt trời</option>
                          <option value="1">1: Lưới điện hoặc NLMT</option>
                          <option value="3">3: NLMT trước, thiếu thì lưới</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          gridTieOperationSetting (Hòa lưới)
                        </label>
                        <FieldInfo k="gridTieOperationSetting" />
                        <select
                          value={advConfig.gridTieOperationSetting}
                          disabled={isUnsupported('gridTieOperationSetting')}
                          onChange={e => handleAdvChange('gridTieOperationSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('gridTieOperationSetting', <>
                          <option value="0">0: Zero Export (Bám tải)</option>
                          <option value="1">1: Feed-in (Phát lưới)</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          OnlyPVSell (Chỉ bán điện PV)
                        </label>
                        <FieldInfo k="OnlyPVSell" />
                        <select
                          value={advConfig.OnlyPVSell}
                          disabled={isUnsupported('OnlyPVSell')}
                          onChange={e => handleAdvChange('OnlyPVSell', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('OnlyPVSell', <>
                          <option value="0">0: Tắt</option>
                          <option value="1">1: Bật</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          machineNotAllowOutput (Khóa ngắt ngõ ra)
                        </label>
                        <FieldInfo k="machineNotAllowOutput" />
                        <select
                          value={advConfig.machineNotAllowOutput}
                          disabled={isUnsupported('machineNotAllowOutput')}
                          onChange={e => handleAdvChange('machineNotAllowOutput', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('machineNotAllowOutput', <>
                          <option value="0">0: Bình thường</option>
                          <option value="1">1: Khóa ngắt đầu ra</option>
                          </>)}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* NHÓM 2: Đo Đếm & Bám Tải */}
              <div className={`${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200 shadow-sm'} rounded-xl border overflow-hidden`}>
                <button
                  type="button"
                  onClick={() => toggleSection('group2')}
                  className={`w-full p-3.5 flex items-center justify-between text-left ${isDark ? 'hover:bg-slate-850' : 'hover:bg-slate-50'} transition cursor-pointer`}
                >
                  <div className="flex items-center space-x-2">
                    <Gauge className={`w-4 h-4 ${isDark ? 'text-teal-400' : 'text-teal-500'}`} />
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>2. Đo Đếm & Bám Tải (CT & Zero-Export Settings)</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} transition-transform ${expandedSections.group2 ? 'rotate-180' : ''}`} />
                </button>
                {expandedSections.group2 && (
                  <div className={`p-3.5 border-t ${isDark ? 'border-slate-800/80 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70'} space-y-3`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          CT_MeterSetting (Cảm biến đo)
                        </label>
                        <FieldInfo k="CT_MeterSetting" />
                        <select
                          value={advConfig.CT_MeterSetting}
                          disabled={isUnsupported('CT_MeterSetting')}
                          onChange={e => handleAdvChange('CT_MeterSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('CT_MeterSetting', <>
                          <option value="1">1: Kẹp dòng CT</option>
                          <option value="2">2: Đồng hồ Meter RS485</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          CTRatio (Tỷ lệ biến dòng CT)
                        </label>
                        <FieldInfo k="CTRatio" />
                        <input
                          type="number"
                          value={advConfig.CTRatio}
                          disabled={isUnsupported('CTRatio')}
                          onChange={e => handleAdvChange('CTRatio', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                          placeholder="1"
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          ZeroToGrid (Công suất bù Zero Watt)
                        </label>
                        <FieldInfo k="ZeroToGrid" />
                        <input
                          type="number"
                          value={advConfig.ZeroToGrid}
                          disabled={isUnsupported('ZeroToGrid')}
                          onChange={e => handleAdvChange('ZeroToGrid', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                          placeholder="0 W"
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          FeedPower (Giới hạn công suất phát Watt)
                        </label>
                        <FieldInfo k="FeedPower" />
                        <input
                          type="number"
                          value={advConfig.FeedPower}
                          disabled={isUnsupported('FeedPower')}
                          onChange={e => handleAdvChange('FeedPower', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                          placeholder="0 W"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* NHÓM 3: Cấu Hình Pin & BMS Lithium */}
              <div className={`${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200 shadow-sm'} rounded-xl border overflow-hidden`}>
                <button
                  type="button"
                  onClick={() => toggleSection('group3')}
                  className={`w-full p-3.5 flex items-center justify-between text-left ${isDark ? 'hover:bg-slate-850' : 'hover:bg-slate-50'} transition cursor-pointer`}
                >
                  <div className="flex items-center space-x-2">
                    <Battery className={`w-4 h-4 ${isDark ? 'text-emerald-400' : 'text-emerald-500'}`} />
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>3. Cấu Hình Pin & BMS Lithium (Battery Protocol)</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} transition-transform ${expandedSections.group3 ? 'rotate-180' : ''}`} />
                </button>
                {expandedSections.group3 && (
                  <div className={`p-3.5 border-t ${isDark ? 'border-slate-800/80 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70'} space-y-3`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          batteryTypeSettings (Loại pin)
                        </label>
                        <FieldInfo k="batteryTypeSettings" />
                        <select
                          value={advConfig.batteryTypeSettings}
                          disabled={isUnsupported('batteryTypeSettings')}
                          onChange={e => handleAdvChange('batteryTypeSettings', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('batteryTypeSettings', <>
                          <option value="3">3: Lithium (Giao tiếp BMS)</option>
                          <option value="2">2: USE (User-defined Tự định nghĩa)</option>
                          <option value="0">0: AGM (Kín khí)</option>
                          <option value="1">1: FLD (Axit ngập)</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          LiProtocol (Giao thức Lithium)
                        </label>
                        <FieldInfo k="LiProtocol" />
                        <select
                          value={advConfig.LiProtocol}
                          disabled={isUnsupported('LiProtocol')}
                          onChange={e => handleAdvChange('LiProtocol', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('LiProtocol', <>
                          <option value="1">1: CANBUS (CANBUS Lithium)</option>
                          <option value="0">0: pylon485 (Pylontech)</option>
                          <option value="2">2: Deye / Growatt</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          LiActive (Kích hoạt Lithium)
                        </label>
                        <FieldInfo k="LiActive" />
                        <select
                          value={advConfig.LiActive}
                          disabled={isUnsupported('LiActive')}
                          onChange={e => handleAdvChange('LiActive', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('LiActive', <>
                          <option value="1">1: Bật</option>
                          <option value="0">0: Tắt</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          BMSAddress (Địa chỉ cổng BMS)
                        </label>
                        <FieldInfo k="BMSAddress" />
                        <input
                          type="number"
                          value={advConfig.BMSAddress}
                          disabled={isUnsupported('BMSAddress')}
                          onChange={e => handleAdvChange('BMSAddress', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                          placeholder="0"
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          BMSError (Xử lý khi lỗi BMS)
                        </label>
                        <FieldInfo k="BMSError" />
                        <select
                          value={advConfig.BMSError}
                          disabled={isUnsupported('BMSError')}
                          onChange={e => handleAdvChange('BMSError', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('BMSError', <>
                          <option value="0">0: Cảnh báo</option>
                          <option value="1">1: Ngắt sạc / xả</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          TOUEnable (Cài đặt theo khung giờ)
                        </label>
                        <FieldInfo k="TOUEnable" />
                        <select
                          value={advConfig.TOUEnable}
                          disabled={isUnsupported('TOUEnable')}
                          onChange={e => handleAdvChange('TOUEnable', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('TOUEnable', <>
                          <option value="0">0: Tắt</option>
                          <option value="1">1: Bật</option>
                          </>)}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* NHÓM 4: Quản Lý Dòng & Ngưỡng Dung Lượng Pin */}
              <div className={`${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200 shadow-sm'} rounded-xl border overflow-hidden`}>
                <button
                  type="button"
                  onClick={() => toggleSection('group4')}
                  className={`w-full p-3.5 flex items-center justify-between text-left ${isDark ? 'hover:bg-slate-850' : 'hover:bg-slate-50'} transition cursor-pointer`}
                >
                  <div className="flex items-center space-x-2">
                    <Activity className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-cyan-500'}`} />
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>4. Quản Lý Dòng & Ngưỡng Dung Lượng (Current & SOC)</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} transition-transform ${expandedSections.group4 ? 'rotate-180' : ''}`} />
                </button>
                {expandedSections.group4 && (
                  <div className={`p-3.5 border-t ${isDark ? 'border-slate-800/80 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70'} space-y-3`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          maxTotalChargeCurrentSetting (Dòng sạc tối đa A)
                        </label>
                        <FieldInfo k="maxTotalChargeCurrentSetting" />
                        <input
                          type="number"
                          value={advConfig.maxTotalChargeCurrentSetting}
                          disabled={isUnsupported('maxTotalChargeCurrentSetting')}
                          onChange={e => handleAdvChange('maxTotalChargeCurrentSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-amber-400' : 'bg-white border-slate-300 text-amber-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          maxUtilityChargeCurrentSetting (Dòng sạc lưới A)
                        </label>
                        <FieldInfo k="maxUtilityChargeCurrentSetting" />
                        <input
                          type="number"
                          value={advConfig.maxUtilityChargeCurrentSetting}
                          disabled={isUnsupported('maxUtilityChargeCurrentSetting')}
                          onChange={e => handleAdvChange('maxUtilityChargeCurrentSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-amber-400' : 'bg-white border-slate-300 text-amber-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          MaximumBatteryDischargeCurrent (Dòng xả tối đa A)
                        </label>
                        <FieldInfo k="MaximumBatteryDischargeCurrent" />
                        <input
                          type="number"
                          value={advConfig.MaximumBatteryDischargeCurrent}
                          disabled={isUnsupported('MaximumBatteryDischargeCurrent')}
                          onChange={e => handleAdvChange('MaximumBatteryDischargeCurrent', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-cyan-400' : 'bg-white border-slate-300 text-cyan-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          BatteryDischargeCurrentInGrid (Dòng xả khi có lưới A)
                        </label>
                        <FieldInfo k="BatteryDischargeCurrentInGrid" />
                        <input
                          type="number"
                          value={advConfig.BatteryDischargeCurrentInGrid}
                          disabled={isUnsupported('BatteryDischargeCurrentInGrid')}
                          onChange={e => handleAdvChange('BatteryDischargeCurrentInGrid', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-cyan-400' : 'bg-white border-slate-300 text-cyan-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          StopDischargeSOC (Ngưỡng ngắt xả %)
                        </label>
                        <FieldInfo k="StopDischargeSOC" />
                        <input
                          type="number"
                          value={advConfig.StopDischargeSOC}
                          disabled={isUnsupported('StopDischargeSOC')}
                          onChange={e => handleAdvChange('StopDischargeSOC', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-emerald-400' : 'bg-white border-slate-300 text-emerald-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          UnderSOC (Ngưỡng cảnh báo pin yếu %)
                        </label>
                        <FieldInfo k="UnderSOC" />
                        <input
                          type="number"
                          value={advConfig.UnderSOC}
                          disabled={isUnsupported('UnderSOC')}
                          onChange={e => handleAdvChange('UnderSOC', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-emerald-400' : 'bg-white border-slate-300 text-emerald-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          RedischargeSOC (Ngưỡng phục hồi xả %)
                        </label>
                        <FieldInfo k="RedischargeSOC" />
                        <input
                          type="number"
                          value={advConfig.RedischargeSOC}
                          disabled={isUnsupported('RedischargeSOC')}
                          onChange={e => handleAdvChange('RedischargeSOC', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-emerald-400' : 'bg-white border-slate-300 text-emerald-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          MaxChargeSOC (Ngưỡng sạc đầy tối đa %)
                        </label>
                        <FieldInfo k="MaxChargeSOC" />
                        <input
                          type="number"
                          value={advConfig.MaxChargeSOC}
                          disabled={isUnsupported('MaxChargeSOC')}
                          onChange={e => handleAdvChange('MaxChargeSOC', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-emerald-400' : 'bg-white border-slate-300 text-emerald-700 shadow-sm'} border text-xs rounded-lg p-2 font-mono font-bold focus:outline-none focus:border-cyan-500`}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* NHÓM 5: Cài Đặt Điện Áp Sạc/Xả Theo Volt */}
              <div className={`${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200 shadow-sm'} rounded-xl border overflow-hidden`}>
                <button
                  type="button"
                  onClick={() => toggleSection('group5')}
                  className={`w-full p-3.5 flex items-center justify-between text-left ${isDark ? 'hover:bg-slate-850' : 'hover:bg-slate-50'} transition cursor-pointer`}
                >
                  <div className="flex items-center space-x-2">
                    <Zap className={`w-4 h-4 ${isDark ? 'text-yellow-400' : 'text-amber-500'}`} />
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>5. Điện Áp Sạc/Xả Theo Volt (Voltage Levels & Equalization)</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} transition-transform ${expandedSections.group5 ? 'rotate-180' : ''}`} />
                </button>
                {expandedSections.group5 && (
                  <div className={`p-3.5 border-t ${isDark ? 'border-slate-800/80 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70'} space-y-3`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          bulkChargingVoltageSetting (Điện áp sạc hấp thụ V)
                        </label>
                        <FieldInfo k="bulkChargingVoltageSetting" />
                        <input
                          type="number"
                          step="0.1"
                          value={advConfig.bulkChargingVoltageSetting}
                          disabled={isUnsupported('bulkChargingVoltageSetting')}
                          onChange={e => handleAdvChange('bulkChargingVoltageSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          flotingChargingVoltageSetting (Điện áp sạc thả nổi V)
                        </label>
                        <FieldInfo k="flotingChargingVoltageSetting" />
                        <input
                          type="number"
                          step="0.1"
                          value={advConfig.flotingChargingVoltageSetting}
                          disabled={isUnsupported('flotingChargingVoltageSetting')}
                          onChange={e => handleAdvChange('flotingChargingVoltageSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          LowBatteryCutOffVoltageSetting (Điện áp cắt pin yếu V)
                        </label>
                        <FieldInfo k="LowBatteryCutOffVoltageSetting" />
                        <input
                          type="number"
                          step="0.1"
                          value={advConfig.LowBatteryCutOffVoltageSetting}
                          disabled={isUnsupported('LowBatteryCutOffVoltageSetting')}
                          onChange={e => handleAdvChange('LowBatteryCutOffVoltageSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          comebackBatteryModeVolSBUPriority (V phục hồi Pin)
                        </label>
                        <FieldInfo k="comebackBatteryModeVolSBUPriority" />
                        <input
                          type="number"
                          step="0.1"
                          value={advConfig.comebackBatteryModeVolSBUPriority}
                          disabled={isUnsupported('comebackBatteryModeVolSBUPriority')}
                          onChange={e => handleAdvChange('comebackBatteryModeVolSBUPriority', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          batteryEqualizationVoltageSetting (Điện áp cân bằng V)
                        </label>
                        <FieldInfo k="batteryEqualizationVoltageSetting" />
                        <input
                          type="number"
                          step="0.1"
                          value={advConfig.batteryEqualizationVoltageSetting}
                          disabled={isUnsupported('batteryEqualizationVoltageSetting')}
                          onChange={e => handleAdvChange('batteryEqualizationVoltageSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          batteryEqualizationIntervalSetting (Chu kỳ cân bằng ngày)
                        </label>
                        <FieldInfo k="batteryEqualizationIntervalSetting" />
                        <input
                          type="number"
                          value={advConfig.batteryEqualizationIntervalSetting}
                          disabled={isUnsupported('batteryEqualizationIntervalSetting')}
                          onChange={e => handleAdvChange('batteryEqualizationIntervalSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* NHÓM 6: Lưới Điện AC & Tiêu Chuẩn Hòa Lưới */}
              <div className={`${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200 shadow-sm'} rounded-xl border overflow-hidden`}>
                <button
                  type="button"
                  onClick={() => toggleSection('group6')}
                  className={`w-full p-3.5 flex items-center justify-between text-left ${isDark ? 'hover:bg-slate-850' : 'hover:bg-slate-50'} transition cursor-pointer`}
                >
                  <div className="flex items-center space-x-2">
                    <Radio className={`w-4 h-4 ${isDark ? 'text-indigo-400' : 'text-indigo-500'}`} />
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>6. Lưới Điện AC & Tiêu Chuẩn (Grid & Output Standards)</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} transition-transform ${expandedSections.group6 ? 'rotate-180' : ''}`} />
                </button>
                {expandedSections.group6 && (
                  <div className={`p-3.5 border-t ${isDark ? 'border-slate-800/80 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70'} space-y-3`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          acInputRangeSetting (Dải điện lưới đầu vào)
                        </label>
                        <FieldInfo k="acInputRangeSetting" />
                        <select
                          value={advConfig.acInputRangeSetting}
                          disabled={isUnsupported('acInputRangeSetting')}
                          onChange={e => handleAdvChange('acInputRangeSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('acInputRangeSetting', <>
                          <option value="1">1: UPS (170V - 280V)</option>
                          <option value="0">0: Appliance (90V - 280V)</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          outputVoltageSettings (Điện áp đầu ra)
                        </label>
                        <FieldInfo k="outputVoltageSettings" />
                        <select
                          value={advConfig.outputVoltageSettings}
                          disabled={isUnsupported('outputVoltageSettings')}
                          onChange={e => handleAdvChange('outputVoltageSettings', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('outputVoltageSettings', <>
                          <option value="230">230 V (Chuẩn Việt Nam)</option>
                          <option value="220">220 V</option>
                          <option value="240">240 V</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          outputFrequencySetting (Tần số đầu ra)
                        </label>
                        <FieldInfo k="outputFrequencySetting" />
                        <select
                          value={advConfig.outputFrequencySetting}
                          disabled={isUnsupported('outputFrequencySetting')}
                          onChange={e => handleAdvChange('outputFrequencySetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('outputFrequencySetting', <>
                          <option value="0">50 Hz</option>
                          <option value="1">60 Hz</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          GFCICheck (Kiểm tra rò điện đất GFCI)
                        </label>
                        <FieldInfo k="GFCICheck" />
                        <select
                          value={advConfig.GFCICheck}
                          disabled={isUnsupported('GFCICheck')}
                          onChange={e => handleAdvChange('GFCICheck', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('GFCICheck', <>
                          <option value="1">1: Bật</option>
                          <option value="0">0: Tắt</option>
                          </>)}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* NHÓM 7: Nguồn Dự Phòng EPS & Bảo Vệ Tự Động */}
              <div className={`${isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200 shadow-sm'} rounded-xl border overflow-hidden`}>
                <button
                  type="button"
                  onClick={() => toggleSection('group7')}
                  className={`w-full p-3.5 flex items-center justify-between text-left ${isDark ? 'hover:bg-slate-850' : 'hover:bg-slate-50'} transition cursor-pointer`}
                >
                  <div className="flex items-center space-x-2">
                    <Shield className={`w-4 h-4 ${isDark ? 'text-rose-400' : 'text-rose-500'}`} />
                    <span className={`text-xs font-bold ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>7. Nguồn Dự Phòng EPS & Bảo Vệ Tự Động (EPS & Protections)</span>
                  </div>
                  <ChevronDown className={`w-4 h-4 ${isDark ? 'text-slate-400' : 'text-slate-500'} transition-transform ${expandedSections.group7 ? 'rotate-180' : ''}`} />
                </button>
                {expandedSections.group7 && (
                  <div className={`p-3.5 border-t ${isDark ? 'border-slate-800/80 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70'} space-y-3`}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          DualOutputSwitch (Công tắc ngõ ra phụ SmartLoad)
                        </label>
                        <FieldInfo k="DualOutputSwitch" />
                        <select
                          value={advConfig.DualOutputSwitch}
                          disabled={isUnsupported('DualOutputSwitch')}
                          onChange={e => handleAdvChange('DualOutputSwitch', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('DualOutputSwitch', <>
                          <option value="0">0: Tắt</option>
                          <option value="1">1: Bật</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          epsOnSOC (Ngưỡng SOC bật lại EPS %)
                        </label>
                        <FieldInfo k="epsOnSOC" />
                        <input
                          type="number"
                          value={advConfig.epsOnSOC}
                          disabled={isUnsupported('epsOnSOC')}
                          onChange={e => handleAdvChange('epsOnSOC', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500`}
                        />
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          overloadAutoRestartStatusSetting (Tự khởi động khi quá tải)
                        </label>
                        <FieldInfo k="overloadAutoRestartStatusSetting" />
                        <select
                          value={advConfig.overloadAutoRestartStatusSetting}
                          disabled={isUnsupported('overloadAutoRestartStatusSetting')}
                          onChange={e => handleAdvChange('overloadAutoRestartStatusSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('overloadAutoRestartStatusSetting', <>
                          <option value="1">1: Bật</option>
                          <option value="0">0: Tắt</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          overTemperatureAutoRestartStatusSetting (Tự khởi động quá nhiệt)
                        </label>
                        <FieldInfo k="overTemperatureAutoRestartStatusSetting" />
                        <select
                          value={advConfig.overTemperatureAutoRestartStatusSetting}
                          disabled={isUnsupported('overTemperatureAutoRestartStatusSetting')}
                          onChange={e => handleAdvChange('overTemperatureAutoRestartStatusSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('overTemperatureAutoRestartStatusSetting', <>
                          <option value="1">1: Bật</option>
                          <option value="0">0: Tắt</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          transferToBypassOverloadStatusSetting (Chuyển Bypass khi quá tải)
                        </label>
                        <FieldInfo k="transferToBypassOverloadStatusSetting" />
                        <select
                          value={advConfig.transferToBypassOverloadStatusSetting}
                          disabled={isUnsupported('transferToBypassOverloadStatusSetting')}
                          onChange={e => handleAdvChange('transferToBypassOverloadStatusSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('transferToBypassOverloadStatusSetting', <>
                          <option value="1">1: Bật</option>
                          <option value="0">0: Tắt</option>
                          </>)}
                        </select>
                      </div>

                      <div>
                        <label className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-700'} block mb-1`}>
                          ledPatternLightSetting (Đèn LED trang trí)
                        </label>
                        <FieldInfo k="ledPatternLightSetting" />
                        <select
                          value={advConfig.ledPatternLightSetting}
                          disabled={isUnsupported('ledPatternLightSetting')}
                          onChange={e => handleAdvChange('ledPatternLightSetting', e.target.value)}
                          className={`w-full ${isDark ? 'bg-slate-900 border-slate-750 text-white' : 'bg-white border-slate-300 text-slate-900 shadow-sm'} border text-xs font-medium rounded-lg p-2 focus:outline-none focus:border-cyan-500`}
                        >
                          {renderDeviceOptions('ledPatternLightSetting', <>
                          <option value="1">1: Bật RGB</option>
                          <option value="0">0: Tắt</option>
                          </>)}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <DeviceExtraSettings
                isDark={isDark}
                configs={otherConfigs}
                liveFields={liveFields}
                edits={extraEdits}
                onEdit={handleExtraEdit}
              />
            </div>
          )}
        </form>

        {/* Footer Cố Định Ghim Đáy Tuyệt Đối - Không bao giờ bị khuyết hoặc che khuất */}
        <div className={`shrink-0 p-3 sm:p-4 ${isDark ? 'bg-[#0d1424] border-slate-800' : 'bg-slate-50 border-slate-200'} border-t flex space-x-3 z-30 shadow-2xl`}>
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 py-3 px-4 rounded-xl border ${
              isDark ? 'border-slate-750 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-700 hover:bg-slate-200 bg-white shadow-sm'
            } text-xs sm:text-sm font-bold transition cursor-pointer`}
          >
            Hủy
          </button>
          <button
            type="submit"
            form="remoteConfigForm"
            disabled={loading}
            className={`flex-1 py-3 px-4 rounded-xl text-slate-950 text-xs sm:text-sm font-black shadow-lg transition flex items-center justify-center space-x-2 cursor-pointer ${
              activeTab === 'quick'
                ? 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 shadow-amber-500/20'
                : 'bg-gradient-to-r from-cyan-500 to-cyan-600 hover:from-cyan-400 shadow-cyan-500/20'
            }`}
          >
            {loading ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Đang ghi cấu hình...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>{activeTab === 'quick' ? 'Áp Dụng Cấu Hình Nhanh' : 'Áp Dụng Cấu Hình Nâng Cao'}</span>
              </>
            )}
          </button>
        </div>

      </div>
    </div>
  );
}
