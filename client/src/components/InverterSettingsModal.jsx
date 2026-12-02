import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, X, RefreshCw, Loader2, CheckCircle2, AlertTriangle, Clock, BatteryCharging } from 'lucide-react';
import api from '../services/api';
import { SCREENS, TOU_ROWS, LITHIUM_CAN_PYLON } from './inverterSettingsSpec';
import { pushBackHandler } from '../platform/nativeLifecycle';

/**
 * Cài đặt biến tần — giao diện theo màn hình cài đặt trên máy (LCD).
 * Đọc: danh sách cài đặt Cloud (+ nút "Đọc mới từ máy"), viễn trắc để đối chiếu, định nghĩa cài đặt (lựa chọn/khoảng).
 * Ghi: từng ô hoặc từng nhóm bằng nút "cài", gửi đúng mã (RAW) qua /stations/config/batch-write.
 */
export default function InverterSettingsModal({ station, isOpen, onClose, readOnly = false }) {
  const stationDevices = Array.isArray(station?.devices) ? station.devices.filter(d => d?.deviceId) : [];
  const initialDeviceId = stationDevices[0]?.deviceId || station?.deviceId || '';
  const [resolvedDeviceId, setResolvedDeviceId] = useState(initialDeviceId);
  const deviceId = resolvedDeviceId || stationDevices[0]?.deviceId || station?.deviceId || '';
  const activeDevObj = stationDevices.find(d => String(d.deviceId) === String(deviceId)) || station?.devices?.[0] || null;
  const deviceName = activeDevObj?.deviceName || station?.stationName || '';

  useEffect(() => {
    const id = station?.devices?.[0]?.deviceId || station?.deviceId;
    if (id) {
      setResolvedDeviceId(id);
    } else if (isOpen) {
      api.get('/stations').then(res => {
        const list = Array.isArray(res) ? res : (res?.stations || res?.data?.stations || res?.data || []);
        const match = (station?.stationId ? list.find(s => String(s.stationId) === String(station.stationId)) : null) || list[0];
        const dId = match?.devices?.[0]?.deviceId || match?.deviceId;
        if (dId) setResolvedDeviceId(dId);
      }).catch(() => {});
    }
  }, [station, isOpen]);
  const [screen, setScreen] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');
  const [values, setValues] = useState({});      // key -> {value, display, unit, src}
  const [tele, setTele] = useState({});          // key -> {value, unit}
  const [schema, setSchema] = useState({});      // key -> {options, min, max, unit, name}
  const [source, setSource] = useState({ kind: 'cache', at: null });
  const [edits, setEdits] = useState({});
  const [status, setStatus] = useState({});      // key -> {state:'sending'|'ok'|'pending'|'fail', msg}
  const [confirmKey, setConfirmKey] = useState(null);
  const [toast, setToast] = useState(null);
  const confirmTimer = useRef(null);

  // ---------- tải dữ liệu ----------
  useEffect(() => {
    if (!isOpen || !deviceId) return;
    setScreen(null); setEdits({}); setStatus({}); setErr('');
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, deviceId]);

  async function load() {
    setLoading(true); setErr('');
    try {
      const [diag, sch] = await Promise.all([
        api.get(`/stations/diagnostics?deviceId=${encodeURIComponent(deviceId)}`),
        api.get(`/stations/config/schema?deviceId=${encodeURIComponent(deviceId)}`).catch(() => null)
      ]);
      const v = {};
      for (const c of (diag?.configList || [])) v[c.key] = { value: c.value ?? '', display: c.valueDisplay ?? '', unit: c.unit || '', src: 'cache' };
      const t = {};
      for (const f of (diag?.stateFields || [])) t[f.key] = { value: f.value, unit: f.unit || '' };
      setValues(v); setTele(t);
      setSchema(sch?.success ? (sch.attributes || {}) : {});
      setSource({ kind: 'cache', at: diag?.responses?.stateLatest?.time || null });
      if (!diag?.configList?.length) setErr('Cloud chưa trả danh sách cài đặt của máy này.');
    } catch (e) {
      setErr(e.message || 'Không tải được cài đặt.');
    } finally {
      setLoading(false);
    }
  }

  async function refreshFromDevice() {
    setRefreshing(true);
    try {
      const r = await api.post('/stations/config/refresh', { deviceId, stationId: station?.stationId || null });
      if (r?.success && r.map) {
        setValues(prev => {
          const next = { ...prev };
          for (const [k, e] of Object.entries(r.map)) next[k] = { value: e.value ?? '', display: e.valueDisplay ?? '', unit: e.unit || prev[k]?.unit || '', src: 'fresh' };
          return next;
        });
        setSource({ kind: 'fresh', at: new Date().toISOString() });
        showToast(r.finished ? `Đã đọc mới ${r.count} cài đặt từ máy` : (r.message || 'Đọc được một phần'), r.finished ? 'ok' : 'warn');
      } else {
        showToast(r?.message || 'Máy chưa trả lời lệnh đọc. Giá trị đang hiện là bộ nhớ Cloud.', 'warn');
      }
    } catch (e) {
      showToast(`Không đọc mới được: ${e.message}`, 'fail');
    } finally {
      setRefreshing(false);
    }
  }

  function showToast(msg, kind = 'ok') {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 5000);
  }

  // ---------- giá trị ----------
  const cur = (k) => (k in edits ? edits[k] : (values[k]?.value ?? ''));
  const isChanged = (k) => k in edits && String(edits[k]) !== String(values[k]?.value ?? '');
  const has = (k) => !!values[k];
  const setVal = (k, v) => setEdits(e => ({ ...e, [k]: v }));

  // Lựa chọn của một ô: Cloud cho biết máy CÓ những mã nào (đúng nhất), nhưng thường không kèm tên
  // => tên lấy theo màn hình máy (bảng spec), rồi tới tên Cloud, rồi tới tên Cloud báo cho giá trị đang cài.
  function optionsFor(key, specOpts = []) {
    const sOpts = schema[key]?.options || [];
    const curV = String(values[key]?.value ?? '');
    const curDisp = String(values[key]?.display ?? '').trim();
    const realLabel = (o) => { const l = String(o?.label ?? '').trim(); return l && l !== String(o?.value) ? l : ''; };
    let opts;
    if (sOpts.length) {
      opts = sOpts.map(o => {
        const v = String(o.value);
        const sp = specOpts.find(x => String(x.value) === v);
        const fromCloud = realLabel(o) || (v === curV && curDisp && curDisp !== v ? curDisp : '');
        return {
          value: v,
          label: sp?.label || fromCloud || `Mã ${v}`,
          cloudLabel: fromCloud || null,
          verified: sp ? !!(sp.verified || fromCloud) : !!fromCloud,
          ...(sp?.badge ? { badge: sp.badge } : {}),
          ...(sp?.featured ? { featured: true } : {})
        };
      });
      const order = (o) => { const i = specOpts.findIndex(x => String(x.value) === o.value); return i < 0 ? 999 : i; };
      opts.sort((a, b) => order(a) - order(b));
    } else {
      opts = specOpts;
    }
    if (curV !== '' && !opts.some(o => String(o.value) === curV)) {
      opts = [...opts, { value: curV, label: curDisp && curDisp !== curV ? curDisp : `Mã ${curV}`, verified: !!curDisp }];
    }
    return opts;
  }
  const rangeFor = (f) => {
    // Ưu tiên dải được định nghĩa chuẩn trong spec (f.min, f.max)
    // để tránh bị dải gợi ý 12V/24V của ắc quy từ Cloud ghi đè lên hệ pin lithium 48V.
    const min = f?.min !== undefined ? f.min : (schema[f?.key]?.min ?? undefined);
    const max = f?.max !== undefined ? f.max : (schema[f?.key]?.max ?? undefined);
    return { min, max };
  };

  function readbackHint(field) {
    if (!field?.readback || !tele[field.readback]) return null;
    const t = tele[field.readback].value;
    const v = values[field.key]?.value;
    if (t === undefined || t === null || t === '' || v === undefined) return null;
    const nt = Number(t), nv = Number(v);
    if (Number.isFinite(nt) && Number.isFinite(nv) && Math.abs(nt - nv) < 1e-6) return null;
    if (field.kind === 'select' || field.kind === 'toggle' || !Number.isFinite(nt)) return null; // mã viễn trắc khác bảng mã cài đặt
    return `máy báo ${t}${tele[field.readback].unit ? ' ' + tele[field.readback].unit : ''}`;
  }

  // ---------- ghi ----------
  async function apply(keys, label) {
    const send = keys.filter(k => k && has(k) && (isChanged(k) || k === 'timeSetting'));
    if (send.length === 0) { showToast('Chưa có thay đổi để cài.', 'warn'); return; }
    for (const k of send) {
      const f = findField(k);
      if (f && (f.min !== undefined || schema[k]?.min !== undefined) && f.kind !== 'time') {
        const { min, max } = rangeFor(f);
        const n = Number(cur(k));
        if (!Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
          showToast(`${f.label}: giá trị phải trong khoảng ${min} – ${max}`, 'fail');
          return;
        }
      }
    }
    const configs = Object.fromEntries(send.map(k => [k, `RAW:${String(cur(k)).trim()}`]));
    setStatus(s => ({ ...s, ...Object.fromEntries(send.map(k => [k, { state: 'sending' }])) }));
    try {
      const r = await api.post('/stations/config/batch-write', { deviceId, configs, force: true });
      handleWriteResult(r, send, label);
    } catch (e) {
      setStatus(s => ({ ...s, ...Object.fromEntries(send.map(k => [k, { state: 'fail', msg: e.message }])) }));
      showToast(`Cài ${label || ''} thất bại: ${e.message}`, 'fail');
    }
  }

  function handleWriteResult(r, send, label) {
    const byKey = Object.fromEntries((r?.results || []).map(x => [x.key, x]));
    const okKeys = send.filter(k => byKey[k]?.success);
    setStatus(s => {
      const next = { ...s };
      for (const k of send) next[k] = byKey[k]?.success ? { state: 'pending', msg: 'Cloud đã nhận, chờ máy xác nhận' } : { state: 'fail', msg: byKey[k]?.message || r?.message || 'Lỗi' };
      return next;
    });
    if (okKeys.length) {
      setValues(v => {
        const next = { ...v };
        for (const k of okKeys) next[k] = { ...next[k], value: String(cur(k)).trim(), display: '', src: 'written' };
        return next;
      });
      setEdits(e => { const n = { ...e }; okKeys.forEach(k => delete n[k]); return n; });
      const expected = Object.fromEntries(okKeys.map(k => [k, String(cur(k)).trim()]));
      setTimeout(() => verify(expected), 8000);
    }
    showToast(r?.success ? `Đã gửi ${label || 'cài đặt'} xuống máy` : (r?.message || 'Có mục chưa gửi được'), r?.success ? 'ok' : 'fail');
  }

  async function verify(expected) {
    try {
      const v = await api.post('/stations/config/verify', { deviceId, expected });
      setStatus(s => {
        const next = { ...s };
        for (const it of (v?.items || [])) {
          if (!(it.key in expected)) continue;
          next[it.key] = it.status === 'CONFIRMED' ? { state: 'ok', msg: 'Máy đã nhận' } : { state: 'pending', msg: `Cloud đang báo ${it.current ?? '?'} — kiểm tra lại trên màn hình máy` };
        }
        return next;
      });
    } catch { /* bỏ qua */ }
  }

  function findField(k) {
    for (const sc of SCREENS) for (const se of sc.sections) {
      const f = (se.fields || []).find(x => x.key === k) || (se.items || []).find(x => x.key === k);
      if (f) return f;
      if (se.key === k) return se;
    }
    return null;
  }

  // nút "cài" 2 bước (bấm lần 2 để xác nhận)
  function CaiButton({ keys, label, small }) {
    if (readOnly) return null;
    const id = keys.join('|');
    const pending = keys.some(k => status[k]?.state === 'sending');
    const anyChange = keys.some(k => isChanged(k)) || keys.includes('timeSetting');
    const confirming = confirmKey === id;
    return (
      <button
        type="button"
        disabled={pending || !keys.some(k => has(k))}
        onClick={() => {
          if (!confirming) {
            if (!anyChange) { showToast('Chưa có thay đổi để cài.', 'warn'); return; }
            setConfirmKey(id);
            clearTimeout(confirmTimer.current);
            confirmTimer.current = setTimeout(() => setConfirmKey(null), 4000);
            return;
          }
          setConfirmKey(null);
          apply(keys, label);
        }}
        className={`${small ? 'px-3 py-1' : 'px-4 py-1.5'} min-w-[56px] border-2 text-sm font-semibold transition disabled:opacity-40 ${
          confirming ? 'border-amber-300 bg-amber-400/30 text-white' : anyChange ? 'border-teal-300 bg-teal-400/25 text-white' : 'border-teal-300/80 text-white/90 hover:bg-white/10'
        }`}
      >
        {pending ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : confirming ? 'Chắc?' : 'cài'}
      </button>
    );
  }

  function StatusDot({ k }) {
    const st = status[k];
    if (!st) return null;
    const cls = st.state === 'ok' ? 'text-emerald-300' : st.state === 'fail' ? 'text-red-300' : 'text-amber-200';
    const Icon = st.state === 'ok' ? CheckCircle2 : st.state === 'fail' ? AlertTriangle : st.state === 'sending' ? Loader2 : Clock;
    return <span title={st.msg} className={`inline-flex ${cls}`}><Icon className={`w-3.5 h-3.5 ${st.state === 'sending' ? 'animate-spin' : ''}`} /></span>;
  }

  const Radio = ({ on }) => (
    <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
      {on && <span className="w-2.5 h-2.5 rounded-full bg-slate-700 ring-2 ring-white" />}
    </span>
  );
  const Check = ({ on }) => (
    <span className="w-5 h-5 bg-white flex items-center justify-center shrink-0">
      {on && <span className="w-2.5 h-2.5 bg-slate-700" />}
    </span>
  );
  const Unverified = () => <span title="Mã lựa chọn chưa xác minh trên máy thật" className="text-amber-200 text-[10px] ml-0.5">⚠</span>;

  // ---------- các khối giao diện ----------
  function NumberField({ f }) {
    if (!f.key || !has(f.key)) {
      return (
        <div className="flex items-center gap-2 py-1.5 opacity-60" title="Cloud chưa có thanh ghi cho mục này — chỉ chỉnh được trên màn hình máy">
          <span className="w-28 sm:w-32 text-sm text-white/90 shrink-0">{f.label}:</span>
          <span className="w-24 px-2 py-1 rounded-md bg-slate-500/60 text-white/70 text-center text-sm">—</span>
          <span className="text-xs text-white/70 w-8">{f.unit}</span>
          <span className="text-[10px] text-white/70">chỉ trên máy</span>
        </div>
      );
    }
    const { min, max } = rangeFor(f);
    const hint = readbackHint(f);
    const unit = f.unit || values[f.key]?.unit || '';
    return (
      <div className="py-1.5">
        <div className="flex items-center gap-2">
          <span className="w-28 sm:w-32 text-sm text-white shrink-0 leading-tight">{f.label}:</span>
          {f.kind === 'time' ? (
            <input type="time" disabled={readOnly} value={String(cur(f.key)).slice(0, 5)} onChange={e => setVal(f.key, e.target.value)}
              className={`w-24 px-2 py-1 rounded-md text-center text-sm font-semibold text-white outline-none ${isChanged(f.key) ? 'bg-amber-500' : 'bg-blue-600'}`} />
          ) : f.kind === 'toggle' ? (
            <button type="button" disabled={readOnly} onClick={() => setVal(f.key, String(cur(f.key)) === '1' ? '0' : '1')} className="flex items-center gap-2">
              <Check on={String(cur(f.key)) === '1'} />
              <span className={`text-xs ${isChanged(f.key) ? 'text-amber-200' : 'text-white/80'}`}>{String(cur(f.key)) === '1' ? 'Bật' : 'Tắt'}</span>
            </button>
          ) : f.kind === 'select' ? (
            <select disabled={readOnly} value={String(cur(f.key))} onChange={e => setVal(f.key, e.target.value)}
              className={`min-w-[96px] px-2 py-1 rounded-md text-sm font-semibold text-white outline-none border border-teal-300 ${isChanged(f.key) ? 'bg-amber-500' : 'bg-slate-600'}`}>
              {optionsFor(f.key, f.options).map(o => <option key={o.value} value={o.value}>{o.label}{o.verified ? '' : ' (?)'}</option>)}
            </select>
          ) : (
            <input type="number" inputMode="decimal" disabled={readOnly} step={f.step || 1} min={min} max={max}
              value={cur(f.key)} onChange={e => setVal(f.key, e.target.value)}
              className={`w-24 px-2 py-1 rounded-md text-center text-[15px] font-semibold text-white outline-none ${isChanged(f.key) ? 'bg-amber-500' : 'bg-blue-600'}`} />
          )}
          <span className="text-xs text-white/80 w-8 shrink-0">{f.kind === 'select' || f.kind === 'toggle' ? '' : unit}</span>
          {CaiButton({ keys: [f.key], label: f.label, small: true, })}
          {StatusDot({ k: f.key })}
        </div>
        {(hint || f.note || (min !== undefined && f.kind !== 'select' && f.kind !== 'toggle' && f.kind !== 'time')) && (
          <div className="ml-[7.5rem] sm:ml-[8.5rem] text-[10px] text-white/60 mt-0.5">
            {min !== undefined && f.kind !== 'select' && f.kind !== 'toggle' && f.kind !== 'time' && <span>{min} – {max} {unit}</span>}
            {hint && <span className="text-amber-200 ml-2">• {hint}</span>}
            {f.note && <span className="ml-2">• {f.note}</span>}
            {f.codeLabels?.[String(Number(cur(f.key)))] && <span className="ml-2 text-emerald-200 font-semibold">= {f.codeLabels[String(Number(cur(f.key)))]}{!LITHIUM_CAN_PYLON.verified && ' (?)'}</span>}
          </div>
        )}
      </div>
    );
  }

  // Cấu hình khuyên dùng: Lithium + BMS qua CAN, giao thức Pylon
  function pylonPreset() {
    const P = LITHIUM_CAN_PYLON;
    const cloudName = (o) => o.cloudLabel || '';
    const tOpts = schema[P.typeKey]?.options?.length ? optionsFor(P.typeKey, findField(P.typeKey)?.options) : [];
    const pOpts = schema[P.protocolKey]?.options?.length ? optionsFor(P.protocolKey, []) : [];
    const t = tOpts.find(o => /lith/i.test(cloudName(o)) && !/485/.test(cloudName(o)));
    const p = pOpts.find(o => /pyl/i.test(cloudName(o)) && /can/i.test(cloudName(o)));
    return {
      typeValue: String(t ? t.value : P.typeValue),
      protocolValue: String(p ? p.value : P.protocolValue),
      protocolLabel: p ? String(p.value).padStart(2, '0') : P.protocolLabel,
      verified: P.verified || (!!t && (!!p || !has(P.protocolKey)))
    };
  }

  function LithiumCanBox({ se }) {
    const P = LITHIUM_CAN_PYLON;
    const pr = pylonPreset();
    const hasProto = has(P.protocolKey);
    const keys = [P.typeKey, P.protocolKey].filter(k => has(k));
    const sameProto = (v) => !hasProto || Number(v) === Number(pr.protocolValue);
    const savedType = String(values[P.typeKey]?.value ?? '');
    const savedProto = String(values[P.protocolKey]?.value ?? '');
    const active = savedType === pr.typeValue && sameProto(savedProto);
    const staged = !active && String(cur(P.typeKey)) === pr.typeValue && sameProto(cur(P.protocolKey));
    const typeOpt = optionsFor(P.typeKey, findField(P.typeKey)?.options).find(o => String(o.value) === savedType);
    const soc = tele.batteryCapacity?.value;
    const choose = () => setEdits(e => ({ ...e, [P.typeKey]: pr.typeValue, ...(hasProto ? { [P.protocolKey]: pr.protocolValue } : {}) }));
    const unchoose = () => setEdits(e => { const n = { ...e }; delete n[P.typeKey]; delete n[P.protocolKey]; return n; });
    const Chip = ({ a, b }) => (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 border border-white/15 text-[12px] text-white/80">
        {a} <b className="text-white">{b}</b>
      </span>
    );
    return (
      <div className="rounded-xl p-[2px] bg-gradient-to-r from-emerald-300 via-teal-300 to-cyan-300 shadow-[0_0_18px_rgba(45,212,191,0.45)]">
        <div className="rounded-[10px] bg-gradient-to-br from-[#1d3a44] to-[#2a4a54] p-3 sm:p-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-400/20 border border-emerald-300/60 flex items-center justify-center shrink-0">
              <BatteryCharging className="w-6 h-6 text-emerald-200" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-white font-semibold text-[16px]">{se.title}</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-300 text-slate-900 text-[10px] font-bold uppercase tracking-wide">Khuyên dùng</span>
              </div>
              <p className="text-[12px] text-white/70 mt-0.5">Cho pin lithium có BMS — biến tần đọc SOC, dòng và áp sạc trực tiếp từ pin.</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mt-3">
            <Chip a="Kiểu pin" b="Lithium" />
            <Chip a="Cổng" b="CAN" />
            <Chip a="Giao thức" b={`Pylon${hasProto ? ` (mã ${pr.protocolLabel})` : ''}`} />
          </div>

          {!has(P.typeKey) ? (
            <p className="text-sm text-white/70 mt-3">Máy không có thanh ghi kiểu pin.</p>
          ) : (
            <div className={`mt-3 rounded-lg px-3 py-2 text-[13px] flex items-center gap-2 ${active ? 'bg-emerald-500/20 text-emerald-100' : 'bg-black/20 text-white/85'}`}>
              {active ? <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" /> : <span className="w-2 h-2 rounded-full bg-amber-300 shrink-0" />}
              <span className="flex-1">
                {active
                  ? (keys.some(k => ['pending', 'sending'].includes(status[k]?.state)) ? 'Đã gửi Lithium CAN · Pylon — chờ máy xác nhận' : 'Máy đang dùng Lithium CAN · Pylon')
                  : <>Đang dùng: <b>{typeOpt?.label || values[P.typeKey]?.display || `mã ${savedType}`}</b>{hasProto && <> · giao thức <b>{savedProto.padStart(2, '0')}</b></>}</>}
                {soc !== undefined && soc !== null && soc !== '' && <span className="text-white/60"> · SOC máy đọc: {soc}%</span>}
              </span>
              {keys.map(k => <React.Fragment key={k}>{StatusDot({ k })}</React.Fragment>)}
            </div>
          )}

          {has(P.typeKey) && !readOnly && !active && (
            <div className="flex flex-wrap items-center gap-2 mt-3">
              {!staged ? (
                <button type="button" onClick={choose}
                  className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-900 text-sm font-bold flex items-center gap-1.5">
                  <BatteryCharging className="w-4 h-4" /> Chọn Lithium CAN Pylon
                </button>
              ) : (
                <>
                  <span className="text-[12px] text-amber-200">Đã chọn — bấm <b>cài</b> rồi <b>Chắc?</b> để ghi xuống máy</span>
                  {CaiButton({ keys, label: 'Lithium CAN Pylon' })}
                  <button type="button" onClick={unchoose} className="px-3 py-1 text-[12px] text-white/70 hover:text-white underline">Bỏ chọn</button>
                </>
              )}
            </div>
          )}

          <ul className="mt-3 space-y-1 text-[11px] text-white/65 list-disc pl-4">
            <li>Nối dây CAN từ cổng CAN của pin vào cổng BMS của biến tần; trên pin đặt giao thức Pylon CAN (công tắc DIP hoặc phần mềm của pin).</li>
            <li>Khi BMS đã kết nối, các mức áp/dòng sạc thường do pin điều khiển; mục Xả pin nên dùng các mức SOC.</li>
            <li>Sau khi cài, SOC trên màn hình máy phải khớp SOC của pin. Nếu máy báo lỗi BMS, kiểm tra lại dây CAN và giao thức trên pin.</li>
          </ul>
          {!pr.verified && hasProto && (
            <p className="text-[11px] text-amber-200 mt-2">⚠ Mã giao thức {pr.protocolLabel} = Pylon CAN chưa xác minh trên máy thật — sau khi cài, kiểm tra mục "Giao thức pin" trên màn hình máy.</p>
          )}
        </div>
      </div>
    );
  }

  function Section({ se }) {
    if (se.type === 'lithiumCan') return LithiumCanBox({ se });
    if (se.type === 'fields') {
      return Box({ title: se.title, children: (<>
          <div className={`grid gap-x-6 ${se.cols === 2 ? 'md:grid-cols-2' : ''}`}>
            {se.fields.map((f, i) => <React.Fragment key={f.key || `x${i}`}>{NumberField({ f })}</React.Fragment>)}
          </div>
        </>) });
    }
    if (se.type === 'radio' || se.type === 'select') {
      const opts = optionsFor(se.key, se.options);
      if (!has(se.key)) return Box({ title: se.title, children: (<p className="text-sm text-white/70">Máy không có thanh ghi này.</p>) });
      return Box({ title: se.title, children: (<>
          {se.type === 'radio' ? (
            <div className={`grid gap-y-3 gap-x-6 ${se.cols === 2 ? 'grid-cols-2' : ''}`}>
              {opts.map(o => (
                <button key={o.value} type="button" disabled={readOnly} onClick={() => setVal(se.key, String(o.value))}
                  className={`flex items-center gap-2 text-left min-w-0 ${o.featured ? 'flex-wrap gap-y-1 rounded-md ring-2 ring-emerald-300/90 bg-emerald-400/15 px-2 py-1 -mx-2 -my-1' : ''}`}>
                  <Radio on={String(cur(se.key)) === String(o.value)} />
                  <span className={`text-[15px] text-white ${o.featured ? 'font-semibold' : ''}`}>{o.label}{!o.verified && <Unverified />}</span>
                  {o.badge && <span className="px-1.5 py-0.5 rounded bg-emerald-300 text-slate-900 text-[10px] font-bold whitespace-nowrap">{o.badge}</span>}
                </button>
              ))}
            </div>
          ) : (
            <select disabled={readOnly} value={String(cur(se.key))} onChange={e => setVal(se.key, e.target.value)}
              className="w-full sm:w-56 px-3 py-2 rounded-md bg-slate-600 border border-teal-300 text-white text-[15px] outline-none">
              {opts.map(o => <option key={o.value} value={o.value}>{o.label}{o.verified ? '' : ' (?)'}</option>)}
            </select>
          )}
          {se.extraNote && <p className="text-[11px] text-white/60 mt-2">{se.extraNote}</p>}
          {se.warn && <p className="text-[11px] text-amber-200 mt-2">⚠ {se.warn}</p>}
          <div className="flex justify-end items-center gap-2 mt-3">{StatusDot({ k: se.key })}{CaiButton({ keys: [se.key], label: se.title, })}</div>
        </>) });
    }
    if (se.type === 'toggles') {
      const keys = se.items.map(x => x.key).filter(Boolean);
      return Box({ title: se.title, children: (<>
          <div className="grid grid-cols-2 gap-y-3 gap-x-4">
            {se.items.map((it, i) => it.key && has(it.key) ? (
              <button key={it.key} type="button" disabled={readOnly} onClick={() => setVal(it.key, String(cur(it.key)) === '1' ? '0' : '1')} className="flex items-center gap-2 text-left">
                <Check on={String(cur(it.key)) === '1'} />
                <span className={`text-[15px] ${isChanged(it.key) ? 'text-amber-200' : 'text-white'}`}>{it.label}</span>
                {StatusDot({ k: it.key })}
              </button>
            ) : (
              <div key={`n${i}`} className="flex items-center gap-2 opacity-50" title="Cloud chưa có thanh ghi — chỉ thao tác trên máy">
                <Check on={false} /><span className="text-[15px] text-white">{it.label}</span><span className="text-[10px] text-white/70">chỉ trên máy</span>
              </div>
            ))}
          </div>
          {se.fields && <div className="mt-3">{se.fields.map(f => <React.Fragment key={f.key}>{NumberField({ f })}</React.Fragment>)}</div>}
          {keys.length > 0 && <div className="flex justify-end mt-3">{CaiButton({ keys: keys, label: se.title, })}</div>}
        </>) });
    }
    if (se.type === 'tou') {
      const activeRows = TOU_ROWS.filter(r => r.i <= 5 || has(r.begin));
      const keys = ['TOUEnable', ...activeRows.flatMap(r => [r.begin, r.end, r.grid, r.dis])];
      const touOn = String(cur('TOUEnable')) === '1';

      const toMins = (hhmm) => {
        const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
        if (!m) return null;
        return Math.min(1440, Math.max(0, Number(m[1]) * 60 + Number(m[2])));
      };

      // Tách dải phút trên thanh 24h (hỗ trợ cả khung giờ vắt qua nửa đêm VD 22:00 -> 04:00)
      const segmentsForRow = (r) => {
        const s = toMins(cur(r.begin));
        const e = toMins(cur(r.end));
        const g = String(cur(r.grid)) === '1';
        const d = String(cur(r.dis)) === '1';
        if (s === null || e === null || s === e || (!g && !d)) return [];
        const mode = g && d ? 'CONFLICT' : g ? 'CHARGE' : 'DISCHARGE';
        if (e > s) return [{ start: s, end: e, mode, slot: r.i }];
        return [
          { start: s, end: 1440, mode, slot: r.i },
          { start: 0, end: e, mode, slot: r.i }
        ];
      };

      const allSegments = activeRows.flatMap(segmentsForRow);
      const conflictSlots = activeRows.filter(
        r => String(cur(r.grid)) === '1' && String(cur(r.dis)) === '1'
      );

      const applyPreset = (presetId) => {
        if (readOnly) return;
        const next = { TOUEnable: '1' };
        const setSlot = (idx, b, e, g, d) => {
          const row = activeRows.find(x => x.i === idx);
          if (!row) return;
          if (has(row.begin)) next[row.begin] = b;
          if (has(row.end)) next[row.end] = e;
          if (has(row.grid)) next[row.grid] = g;
          if (has(row.dis)) next[row.dis] = d;
        };

        if (presetId === 'HOME_SELF_USE') {
          // Hộ gia đình: Ban ngày sạc từ PV (tắt sạc lưới), chiều tối & đêm xả pin nuôi tải nhà
          setSlot(1, '00:00', '06:00', '0', '1');
          setSlot(2, '06:00', '17:00', '0', '0');
          setSlot(3, '17:00', '22:00', '0', '1');
          setSlot(4, '22:00', '23:59', '0', '1');
          setSlot(5, '00:00', '00:00', '0', '0');
          setSlot(6, '00:00', '00:00', '0', '0');
        } else if (presetId === 'EVN_PEAK_VALLEY') {
          // Kinh doanh 3 khung giờ EVN: Sạc lưới thấp điểm (22h-04h), Xả pin giờ cao điểm (09h30-11h30 & 17h00-20h00)
          setSlot(1, '00:00', '04:00', '1', '0');
          setSlot(2, '09:30', '11:30', '0', '1');
          setSlot(3, '17:00', '20:00', '0', '1');
          setSlot(4, '20:00', '22:00', '0', '1');
          setSlot(5, '22:00', '23:59', '1', '0');
          setSlot(6, '04:00', '09:30', '0', '0');
        } else if (presetId === 'STORM_BACKUP') {
          // Dự phòng mưa bão / cúp điện: Sạc lưới giữ đầy pin, khóa xả khi còn lưới EVN
          setSlot(1, '00:00', '06:00', '1', '0');
          setSlot(2, '06:00', '12:00', '1', '0');
          setSlot(3, '12:00', '18:00', '1', '0');
          setSlot(4, '18:00', '23:59', '1', '0');
          setSlot(5, '00:00', '00:00', '0', '0');
          setSlot(6, '00:00', '00:00', '0', '0');
        }

        setEdits(prev => ({ ...prev, ...next }));
        showToast('Đã nạp mẫu lịch TOU — bấm "cài" rồi "Chắc?" để ghi xuống biến tần!', 'ok');
      };

      return Box({ title: 'Lịch Sạc / Xả Theo Khung Giờ (Time-of-Use)', children: (<>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setVal('TOUEnable', touOn ? '0' : '1')}
              className="flex items-center gap-2"
            >
              <Check on={touOn} />
              <span className="text-[15px] font-bold text-white">Kích hoạt chạy theo giờ (TOU)</span>
              {StatusDot({ k: 'TOUEnable' })}
            </button>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-black/25 text-teal-200 font-semibold">
              {activeRows.length} khung giờ khả dụng
            </span>
          </div>

          {/* Bộ Mẫu Cài Nhanh 1 Chạm Chuẩn EVN Việt Nam */}
          {!readOnly && (
            <div className="mb-3.5 p-2.5 rounded-xl bg-black/20 border border-white/15 space-y-2">
              <div className="text-[11px] font-bold text-teal-200 uppercase tracking-wider">
                Mẫu cấu hình thông minh 1 chạm (chuẩn biểu giá EVN):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPreset('HOME_SELF_USE')}
                  className="px-2.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-300/40 text-left transition cursor-pointer"
                >
                  <div className="text-xs font-bold text-emerald-200">🏠 Hộ Gia Đình Tự Dùng</div>
                  <div className="text-[10px] text-white/75">Sạc PV ngày · Xả pin tối 17h–06h</div>
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('EVN_PEAK_VALLEY')}
                  className="px-2.5 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-300/40 text-left transition cursor-pointer"
                >
                  <div className="text-xs font-bold text-cyan-200">⚡ Kinh Doanh 3 Giá EVN</div>
                  <div className="text-[10px] text-white/75">Sạc thấp điểm · Xả cao điểm 9h30 & 17h</div>
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('STORM_BACKUP')}
                  className="px-2.5 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-300/40 text-left transition cursor-pointer"
                >
                  <div className="text-xs font-bold text-amber-200">🛡️ Dự Phòng Mưa Bão</div>
                  <div className="text-[10px] text-white/75">Giữ pin 100% dự phòng mất lưới</div>
                </button>
              </div>
            </div>
          )}

          {/* Thanh Biểu Đồ 24 Giờ Trực Quan (Peak–Valley Visual Bar) */}
          <div className="mb-4 p-3 rounded-xl bg-slate-900/75 border border-white/15 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-white/80 flex-wrap gap-2">
              <span className="font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-teal-300" /> Sơ đồ phân bổ 24 giờ trong ngày
              </span>
              <div className="flex items-center gap-3 text-[10px]">
                <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-400 inline-block" /> Sạc lưới</span>
                <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-purple-400 inline-block" /> Xả pin</span>
                <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-rose-500/50 inline-block" /> Cao điểm EVN</span>
              </div>
            </div>

            {/* Nền đánh dấu giờ Cao điểm EVN (09:30-11:30 & 17:00-20:00) + Thanh hoạt động */}
            <div className="relative h-7 rounded-lg bg-slate-800 overflow-hidden border border-slate-600">
              {/* Đánh dấu nền giờ cao điểm EVN */}
              <div
                title="Giờ cao điểm sáng EVN (09:30–11:30)"
                style={{ left: `${(570 / 1440) * 100}%`, width: `${(120 / 1440) * 100}%` }}
                className="absolute inset-y-0 bg-rose-500/20 border-x border-rose-400/30"
              />
              <div
                title="Giờ cao điểm tối EVN (17:00–20:00)"
                style={{ left: `${(1020 / 1440) * 100}%`, width: `${(180 / 1440) * 100}%` }}
                className="absolute inset-y-0 bg-rose-500/20 border-x border-rose-400/30"
              />
              {/* Các đoạn Sạc / Xả người dùng cài */}
              {touOn && allSegments.map((seg, idx) => (
                <div
                  key={idx}
                  style={{
                    left: `${(seg.start / 1440) * 100}%`,
                    width: `${Math.max(0.8, ((seg.end - seg.start) / 1440) * 100)}%`
                  }}
                  className={`absolute top-1 bottom-1 rounded ${
                    seg.mode === 'CONFLICT'
                      ? 'bg-amber-400/90'
                      : seg.mode === 'CHARGE'
                        ? 'bg-emerald-400/90'
                        : 'bg-purple-400/90'
                  }`}
                  title={`Khung #${seg.slot}: ${seg.mode === 'CHARGE' ? 'Sạc lưới' : seg.mode === 'DISCHARGE' ? 'Xả pin' : 'Trùng Sạc & Xả'}`}
                />
              ))}
              {!touOn && (
                <div className="absolute inset-0 flex items-center justify-center text-[11px] text-white/60 font-medium">
                  Đang tắt TOU — Biến tần chạy tự động theo Chế độ H.Động
                </div>
              )}
            </div>

            <div className="flex justify-between text-[10px] font-mono text-white/60 px-0.5">
              <span>00h</span>
              <span>04h</span>
              <span>08h</span>
              <span>12h</span>
              <span>16h</span>
              <span>20h</span>
              <span>24h</span>
            </div>
          </div>

          {conflictSlots.length > 0 && (
            <div className="mb-3 p-2.5 rounded-lg bg-amber-500/25 border border-amber-300/50 text-[12px] text-amber-100 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              <span>
                Lưu ý: Khung <b>#{conflictSlots.map(x => x.i).join(', #')}</b> đang tích chọn đồng thời cả <b>Sạc lưới</b> và <b>Xả lưu trữ</b>. Nên chỉ bật 1 trong 2 cho mỗi khung giờ.
              </span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-white">
              <thead><tr className="text-white/90 border-b border-white/15">
                <th className="text-left font-medium py-1.5 pr-2">Khung</th><th className="font-medium">Bắt đầu</th><th className="font-medium">Kết thúc</th>
                <th className="font-medium">Sạc lưới</th><th className="font-medium">Xả lưu trữ</th>
              </tr></thead>
              <tbody>
                {activeRows.map(r => (
                  <tr key={r.i} className="border-b border-white/5 last:border-b-0">
                    <td className="py-2 pr-2 font-bold text-teal-200">#{r.i}</td>
                    {[r.begin, r.end].map(k => (
                      <td key={k} className="text-center py-1.5">
                        <input type="time" disabled={readOnly} value={String(cur(k) || '00:00').slice(0, 5)} onChange={e => setVal(k, e.target.value)}
                          className={`w-24 px-1 py-1 rounded-md text-center font-semibold text-white outline-none ${isChanged(k) ? 'bg-amber-500' : 'bg-blue-600'}`} />
                      </td>
                    ))}
                    {[r.grid, r.dis].map(k => (
                      <td key={k} className="text-center py-1.5">
                        <button type="button" disabled={readOnly} onClick={() => setVal(k, String(cur(k)) === '1' ? '0' : '1')} className="inline-flex"><Check on={String(cur(k)) === '1'} /></button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end mt-3">{CaiButton({ keys: keys, label: "lịch theo giờ", })}</div>
        </>) });
    }
    if (se.type === 'clock') {
      const raw = String(cur('timeSetting') || '');
      const [d, t] = raw.split(' ');
      const nowStr = () => {
        const p = n => String(n).padStart(2, '0');
        const x = new Date();
        return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
      };
      return Box({ title: "Ngày và Giờ", children: (<>
          {has('timeSetting') ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <input type="date" disabled={readOnly} value={d || ''} onChange={e => setVal('timeSetting', `${e.target.value} ${t || '00:00:00'}`)}
                  className="px-2 py-1 rounded-md bg-blue-600 text-white font-semibold outline-none" />
                <input type="time" step="1" disabled={readOnly} value={(t || '').slice(0, 8)} onChange={e => setVal('timeSetting', `${d || nowStr().slice(0, 10)} ${e.target.value.length === 5 ? e.target.value + ':00' : e.target.value}`)}
                  className="px-2 py-1 rounded-md bg-blue-600 text-white font-semibold outline-none" />
                {!readOnly && <button type="button" onClick={() => setVal('timeSetting', nowStr())} className="px-3 py-1 border-2 border-teal-300/80 text-white text-sm hover:bg-white/10">Lấy giờ điện thoại</button>}
                {CaiButton({ keys: ['timeSetting'], label: "giờ máy", })}
                {StatusDot({ k: "timeSetting" })}
              </div>
              <p className="text-[11px] text-white/60 mt-2">Giờ Cloud lưu lần đọc gần nhất: {values.timeSetting?.value || '—'}. Ngôn ngữ màn hình: chỉ chỉnh trên máy.</p>
            </>
          ) : <p className="text-sm text-white/70">Máy không có thanh ghi giờ.</p>}
        </>) });
    }
    if (se.type === 'history') {
      const rows = [
        ['Mã máy (machineType)', tele.machineType?.value],
        ['Phiên bản CPU chính', tele.mainCPUVersion?.value],
        ['Công suất định mức', tele.ratedActivePower?.value !== undefined ? `${tele.ratedActivePower.value} W` : undefined],
        ['Điện áp pin định mức', tele.ratedBatteryVoltage?.value !== undefined ? `${tele.ratedBatteryVoltage.value} V` : undefined],
        ['Trạng thái chạy (workingStates)', tele.workingStates?.value],
        ['Trạng thái lưới (mainsStatus)', tele.mainsStatus?.value],
        ['Trạng thái pin (batteryStatus)', tele.batteryStatus?.value],
        ['Lần cập nhật viễn trắc', source.at ? new Date(source.at).toLocaleString('vi-VN') : undefined]
      ];
      return Box({ title: "Thông tin máy", children: (<>
          <table className="w-full text-sm text-white">
            <tbody>{rows.map(([a, b]) => <tr key={a} className="border-b border-white/10"><td className="py-1.5 text-white/80">{a}</td><td className="py-1.5 text-right font-semibold">{b ?? '—'}</td></tr>)}</tbody>
          </table>
          <p className="text-[11px] text-white/60 mt-2">Danh sách mã lỗi chi tiết xem ở mục Cảnh Báo. Phiên bản firmware đầy đủ (vd. B02 FW6003E…) chỉ hiện trên màn hình máy.</p>
        </>) });
    }
    return null;
  }

  function Box({ title, children }) {
    return (
      <div className="border border-teal-300/80 rounded-xl p-3 sm:p-4">
        {title && <div className="text-[15px] text-white/95 mb-2">{title}:</div>}
        {children}
      </div>
    );
  }

  const current = useMemo(() => SCREENS.find(s => s.id === screen) || null, [screen]);
  const changedCount = Object.keys(edits).filter(isChanged).length;

  useEffect(() => {
    if (!isOpen) return undefined;
    return pushBackHandler(() => {
      if (screen) {
        setScreen(null);
        return true;
      }
      if (onClose) onClose();
      return true;
    });
  }, [isOpen, screen, onClose]);

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div
        className="relative w-full sm:max-w-4xl max-h-[calc(100dvh-max(env(safe-area-inset-top,0px),0.75rem))] sm:max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl overflow-hidden bg-[#0d1117] border border-slate-700 safe-bottom-pb animate-sheet-up"
        onClick={e => e.stopPropagation()}
      >
        <div className="pt-2 pb-0.5 sm:hidden flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>
        {/* thanh thông tin */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800 shrink-0">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="text-white font-bold truncate">Cài đặt biến tần {deviceName && `· ${deviceName}`}</div>
              {stationDevices.length > 1 && (
                <select
                  value={deviceId}
                  onChange={e => setResolvedDeviceId(e.target.value)}
                  className="bg-slate-800 border border-slate-700 text-cyan-300 text-xs font-mono rounded-lg px-2 py-1 outline-none"
                >
                  {stationDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.deviceName || `Inverter #${idx + 1}`}{d.serialNumber ? ` (${d.serialNumber})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {source.kind === 'fresh' ? 'Giá trị vừa đọc mới từ máy' : 'Giá trị từ bộ nhớ Cloud — có thể cũ, bấm "Đọc mới" để lấy từ máy'}
              {readOnly && ' · Chỉ xem'}
            </div>
          </div>
          <button type="button" onClick={refreshFromDevice} disabled={refreshing || loading}
            className="px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> {refreshing ? 'Đang đọc…' : 'Đọc mới'}
          </button>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>

        {/* màn hình kiểu LCD */}
        <div className="flex-1 overflow-y-auto ios-scroll p-3 sm:p-5 bg-[#0d1117]">
          <div className="rounded-lg bg-gradient-to-b from-[#6b7486] to-[#555e70] shadow-inner p-4 sm:p-6 min-h-[420px] relative">
            <div className="flex items-center justify-center relative mb-4">
              <h2 className="text-lg sm:text-xl text-white font-medium">{current ? current.title : 'Cài đặt'}</h2>
              {current && (
                <button type="button" onClick={() => setScreen(null)} className="absolute right-0 w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-500 shadow-[0_0_12px_rgba(59,130,246,0.8)] flex items-center justify-center">
                  <ChevronLeft className="w-6 h-6 text-white" />
                </button>
              )}
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-24 text-white/90 gap-2"><Loader2 className="w-5 h-5 animate-spin" /> Đang tải cài đặt…</div>
            ) : err && !Object.keys(values).length ? (
              <div className="text-center py-16 text-white/90">
                <AlertTriangle className="w-8 h-8 mx-auto mb-2 text-amber-200" />{err}
                <div><button type="button" onClick={load} className="mt-3 px-4 py-1.5 border-2 border-teal-300 text-white">Thử lại</button></div>
              </div>
            ) : !current ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-6 max-w-2xl mx-auto py-2">
                {SCREENS.map(s => (
                  <button key={s.id} type="button" onClick={() => setScreen(s.id)}
                    className="py-4 sm:py-5 border-2 border-teal-300/90 rounded-md text-white text-[15px] sm:text-base hover:bg-white/10 active:bg-white/20 transition">
                    {s.title}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {current.sections.map((se, i) => <React.Fragment key={i}>{Section({ se })}</React.Fragment>)}
              </div>
            )}
          </div>

          <div className="mt-3 text-[11px] text-slate-400 space-y-1">
            <p>Bấm <b>cài</b> rồi bấm <b>Chắc?</b> để ghi. Ô màu cam là ô đã sửa chưa cài. <span className="text-amber-300">⚠ / (?)</span> = mã lựa chọn chưa xác minh trên máy thật, nên kiểm tra lại màn hình máy sau khi cài.</p>
            {changedCount > 0 && <p className="text-amber-300">Còn {changedCount} ô đã sửa chưa cài.</p>}
          </div>
        </div>

        {toast && (
          <div className={`absolute left-1/2 -translate-x-1/2 bottom-6 px-4 py-2 rounded-xl text-sm font-semibold shadow-xl ${
            toast.kind === 'ok' ? 'bg-emerald-600 text-white' : toast.kind === 'warn' ? 'bg-amber-500 text-slate-900' : 'bg-red-600 text-white'}`}>
            {toast.msg}
          </div>
        )}
      </div>
    </div>
  );
}
