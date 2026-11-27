import React, { useEffect, useMemo, useState } from 'react';
import {
  UserCheck, UserPlus, Search, RefreshCw, Eye, Wrench, Lock, Unlock, Trash2, KeyRound,
  Pencil, X, Check, Copy, Zap, AlertTriangle, Phone
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

/**
 * Trang "Người Dùng Cuối" (dành cho ĐẠI LÝ = tài khoản Sun Wise)
 *  - Đại lý tạo tài khoản cho chủ nhà trên server Zeno, gắn với từng trạm trong tài khoản Sun Wise của mình.
 *  - Mỗi trạm chọn quyền: Chỉ xem (VIEW) hoặc Được cài đặt (CONFIG).
 */

const PERM = {
  VIEW: { label: 'Chỉ xem', icon: Eye, cls: 'border-slate-500/40 text-slate-400 bg-slate-500/10' },
  CONFIG: { label: 'Được cài đặt', icon: Wrench, cls: 'border-amber-500/40 text-amber-500 bg-amber-500/10' }
};

const APP_URL = typeof window !== 'undefined' ? window.location.origin : '';

function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function PermissionToggle({ value, onChange, isDark }) {
  return (
    <div className={`inline-flex rounded-lg border p-0.5 ${isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-300 bg-white'}`}>
      {['VIEW', 'CONFIG'].map(p => {
        const Icon = PERM[p].icon;
        const active = value === p;
        return (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={`px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 transition cursor-pointer ${
              active
                ? (p === 'CONFIG' ? 'bg-amber-500 text-slate-950' : (isDark ? 'bg-slate-600 text-white' : 'bg-slate-700 text-white'))
                : (isDark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800')
            }`}
          >
            <Icon className="w-3 h-3" /> {PERM[p].label}
          </button>
        );
      })}
    </div>
  );
}

function UserFormModal({ isDark, mode, initial, stations, stationsLoading, stationsError, presetStationId, onClose, onSaved }) {
  const isCreate = mode === 'create';
  const [account, setAccount] = useState(initial?.account || '');
  const [displayName, setDisplayName] = useState(initial?.displayName || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [password, setPassword] = useState(isCreate ? randomPassword() : '');
  const [assign, setAssign] = useState(() => {
    const m = {};
    (initial?.stations || []).forEach(s => { m[s.stationId] = s.permission || 'VIEW'; });
    if (isCreate && presetStationId && !m[presetStationId]) m[presetStationId] = 'VIEW';
    return m;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleStation = (id) => setAssign(prev => {
    const n = { ...prev };
    if (n[id]) delete n[id]; else n[id] = 'VIEW';
    return n;
  });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const stationList = Object.entries(assign).map(([stationId, permission]) => ({ stationId, permission }));
    if (stationList.length === 0) { setError('Hãy chọn ít nhất 1 trạm.'); return; }
    if (isCreate && !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(account.trim().toLowerCase())) {
      setError('Tên đăng nhập 3–32 ký tự: chữ thường không dấu, số và . _ -'); return;
    }
    if ((isCreate || password) && password.length < 6) { setError('Mật khẩu tối thiểu 6 ký tự.'); return; }
    setSaving(true);
    try {
      const body = { displayName: displayName.trim(), phone: phone.trim(), stations: stationList };
      if (password) body.password = password;
      const res = isCreate
        ? await api.post('/end-users', { ...body, account: account.trim().toLowerCase() })
        : await api.put(`/end-users/${encodeURIComponent(initial.account)}`, body);
      if (res?.success === false) throw new Error(res.message);
      onSaved(res.user, isCreate ? { account: res.user.account, password } : (password ? { account: res.user.account, password } : null));
    } catch (err) {
      setError(err.message || 'Không lưu được.');
    } finally {
      setSaving(false);
    }
  };

  const field = `w-full ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'} border text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-emerald-500`;
  const label = `block text-xs font-bold mb-1 ${isDark ? 'text-slate-300' : 'text-slate-700'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm p-0 sm:p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={e => e.stopPropagation()}
        className={`w-full sm:max-w-xl max-h-[calc(100dvh-max(env(safe-area-inset-top,0px),0.75rem))] sm:max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-3xl border shadow-2xl safe-bottom-pb animate-sheet-up ${isDark ? 'bg-[#0c1322] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'}`}
      >
        <div className="pt-2 pb-0.5 sm:hidden flex justify-center shrink-0">
          <div className={`w-10 h-1 rounded-full ${isDark ? 'bg-slate-700' : 'bg-slate-300'}`} />
        </div>
        <div className={`px-5 py-4 border-b flex items-center justify-between ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-emerald-500" />
            <h2 className="font-black text-base">{isCreate ? 'Tạo tài khoản người dùng cuối' : `Sửa ${initial.account}`}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-500/10 cursor-pointer" aria-label="Đóng"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={label}>Tên đăng nhập</label>
              <input className={`${field} font-mono`} value={account} disabled={!isCreate} autoCapitalize="none" autoComplete="off"
                onChange={e => setAccount(e.target.value.toLowerCase().replace(/\s+/g, ''))} placeholder="vd: nha.anh.a" />
            </div>
            <div>
              <label className={label}>Họ tên / tên hiển thị</label>
              <input className={field} value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="vd: Anh Nguyễn Văn A" />
            </div>
            <div>
              <label className={label}>Số điện thoại (đăng nhập thay tên)</label>
              <input className={field} value={phone} inputMode="tel" onChange={e => setPhone(e.target.value)} placeholder="tùy chọn" />
            </div>
            <div>
              <label className={label}>{isCreate ? 'Mật khẩu' : 'Mật khẩu mới (để trống = giữ nguyên)'}</label>
              <div className="flex gap-1.5">
                <input className={`${field} font-mono`} value={password} onChange={e => setPassword(e.target.value)} placeholder={isCreate ? '' : '••••••'} autoComplete="new-password" />
                <button type="button" onClick={() => setPassword(randomPassword())}
                  className={`px-2.5 rounded-xl border text-xs font-bold cursor-pointer shrink-0 ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'}`} title="Tạo mật khẩu ngẫu nhiên">
                  Tạo
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className={label}>Trạm được xem & quyền</label>
              <span className={`text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>{Object.keys(assign).length} trạm đã chọn</span>
            </div>
            {stationsLoading && <div className="text-xs text-slate-400 py-3">Đang tải trạm từ tài khoản Sun Wise…</div>}
            {stationsError && <div className="text-xs text-rose-400 py-2">{stationsError}</div>}
            {!stationsLoading && stations.length === 0 && !stationsError && (
              <div className="text-xs text-slate-400 py-3">Tài khoản Sun Wise của bạn chưa có trạm nào. Thêm trạm bằng app Sun Wise trước.</div>
            )}
            <div className="space-y-1.5">
              {stations.map(st => {
                const checked = Boolean(assign[st.stationId]);
                return (
                  <div key={st.stationId}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                      checked ? 'border-emerald-500/50 bg-emerald-500/5' : (isDark ? 'border-slate-800' : 'border-slate-200')}`}>
                    <label className="flex items-center gap-2.5 cursor-pointer min-w-0 flex-1">
                      <input type="checkbox" checked={checked} onChange={() => toggleStation(st.stationId)} className="w-4 h-4 accent-emerald-500" />
                      <span className="min-w-0">
                        <span className="block text-sm font-bold truncate">{st.stationName || st.stationId}</span>
                        <span className={`block text-[10px] font-mono ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
                          {st.stationId} • {st.devices?.length || 0} máy{st.endUserCount ? ` • ${st.endUserCount} người dùng` : ''}
                        </span>
                      </span>
                    </label>
                    {checked && (
                      <PermissionToggle isDark={isDark} value={assign[st.stationId]} onChange={p => setAssign(prev => ({ ...prev, [st.stationId]: p }))} />
                    )}
                  </div>
                );
              })}
            </div>
            <p className={`mt-2 text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
              <b>Chỉ xem</b>: xem số liệu, biểu đồ. <b>Được cài đặt</b>: thêm quyền đổi thông số inverter (chế độ làm việc, dòng sạc, SOC…).
            </p>
          </div>

          {error && <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-semibold">{error}</div>}
        </div>

        <div className={`px-5 py-3 border-t flex justify-end gap-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <button type="button" onClick={onClose} className={`px-4 py-2 rounded-xl text-sm font-bold border cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>Hủy</button>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-sm font-black bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-50 cursor-pointer flex items-center gap-1.5">
            <Check className="w-4 h-4" /> {saving ? 'Đang lưu…' : (isCreate ? 'Tạo tài khoản' : 'Lưu thay đổi')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function EndUsers({ presetStationId = null }) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stations, setStations] = useState([]);
  const [stationsLoading, setStationsLoading] = useState(true);
  const [stationsError, setStationsError] = useState('');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null); // {mode:'create'|'edit', user}
  const [credentials, setCredentials] = useState(null); // thông tin đăng nhập vừa tạo để gửi cho khách
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');

  const loadUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/end-users');
      setUsers(Array.isArray(res?.users) ? res.users : []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const loadStations = async () => {
    setStationsLoading(true);
    setStationsError('');
    try {
      const res = await api.get('/end-users/stations');
      setStations(Array.isArray(res?.stations) ? res.stations : []);
    } catch (e) {
      setStationsError(`Không lấy được trạm từ Sun Wise: ${e.message}`);
    } finally {
      setStationsLoading(false);
    }
  };

  useEffect(() => { loadUsers(); loadStations(); }, []);
  useEffect(() => { if (presetStationId) setModal({ mode: 'create', user: null }); }, [presetStationId]);

  const stationName = (id) => stations.find(s => s.stationId === id)?.stationName;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = users;
    if (presetStationId) list = list.filter(u => u.stations.some(s => s.stationId === presetStationId)).concat(list.filter(u => !u.stations.some(s => s.stationId === presetStationId)));
    if (!q) return list;
    return list.filter(u =>
      u.account.includes(q) || (u.displayName || '').toLowerCase().includes(q) || (u.phone || '').includes(q) ||
      u.stations.some(s => (s.stationName || stationName(s.stationId) || '').toLowerCase().includes(q) || s.stationId.includes(q)));
  }, [users, query, presetStationId, stations]);

  const patchUser = async (u, body, okText) => {
    try {
      const res = await api.put(`/end-users/${encodeURIComponent(u.account)}`, body);
      setUsers(prev => prev.map(x => (x.account === u.account ? res.user : x)));
      setNotice(okText);
      setTimeout(() => setNotice(''), 2500);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };

  const doDelete = async (u) => {
    try {
      await api.delete(`/end-users/${encodeURIComponent(u.account)}`);
      setUsers(prev => prev.filter(x => x.account !== u.account));
      setConfirmDelete(null);
      setNotice(`Đã xóa ${u.account}`);
      setTimeout(() => setNotice(''), 2500);
    } catch (e) {
      setError(e.message);
    }
  };

  const credText = credentials
    ? `Tài khoản Zeno Solar của bạn:\n• Tên đăng nhập: ${credentials.account}\n• Mật khẩu: ${credentials.password}\n• Mở app Zeno Solar hoặc ${APP_URL} để đăng nhập.`
    : '';

  const copyCred = async () => {
    try { await navigator.clipboard.writeText(credText); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch (e) {}
  };

  const card = `${isDark ? 'bg-[#0b101e] border-slate-800' : 'bg-white border-slate-200 shadow-sm'} border rounded-2xl`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="space-y-4 font-['Plus_Jakarta_Sans',sans-serif]">
      <div className={`${card} p-5 flex flex-col md:flex-row md:items-center justify-between gap-4`}>
        <div>
          <h1 className={`text-xl sm:text-2xl font-black flex items-center gap-2.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
            <UserCheck className="w-6 h-6 text-emerald-500" /> Người Dùng Cuối
          </h1>
          <p className={`text-xs mt-1 ${muted}`}>
            Tạo tài khoản Zeno cho chủ nhà, gắn với từng trạm trong tài khoản Sun Wise <b>{user?.account}</b>.
            Chủ nhà không cần tài khoản Sun Wise.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => { loadUsers(); loadStations(); }}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </button>
          <button onClick={() => setModal({ mode: 'create', user: null })}
            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-500/20">
            <UserPlus className="w-4 h-4" /> Tạo người dùng
          </button>
        </div>
      </div>

      {credentials && (
        <div className="p-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="text-sm font-bold text-emerald-500">✅ Gửi thông tin này cho khách (mật khẩu chỉ hiện một lần)</div>
            <button onClick={() => setCredentials(null)} className="p-1 rounded-lg hover:bg-emerald-500/20 cursor-pointer" aria-label="Đóng"><X className="w-4 h-4 text-emerald-500" /></button>
          </div>
          <pre className={`text-xs font-mono whitespace-pre-wrap ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>{credText}</pre>
          <button onClick={copyCred} className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer">
            <Copy className="w-3.5 h-3.5" /> {copied ? 'Đã sao chép' : 'Sao chép để gửi Zalo/SMS'}
          </button>
        </div>
      )}

      {notice && <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs font-semibold">{notice}</div>}
      {error && (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      <div className={`${card} p-3 flex items-center gap-2`}>
        <Search className={`w-4 h-4 ${muted}`} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm theo tên, tài khoản, số điện thoại, trạm…"
          className={`flex-1 bg-transparent text-sm focus:outline-none ${isDark ? 'text-white placeholder-slate-500' : 'text-slate-900 placeholder-slate-400'}`} />
        <span className={`text-xs ${muted}`}>{filtered.length}/{users.length}</span>
      </div>

      {loading ? (
        <div className={`${card} p-8 text-center text-sm ${muted}`}>Đang tải…</div>
      ) : filtered.length === 0 ? (
        <div className={`${card} p-8 text-center space-y-2`}>
          <UserCheck className="w-10 h-10 mx-auto text-emerald-500/60" />
          <div className={`text-sm font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{users.length === 0 ? 'Chưa có người dùng cuối nào' : 'Không có kết quả'}</div>
          {users.length === 0 && <div className={`text-xs ${muted}`}>Bấm "Tạo người dùng" để cấp tài khoản cho chủ nhà.</div>}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map(u => (
            <div key={u.account} className={`${card} p-4 space-y-3 ${u.disabled ? 'opacity-60' : ''} ${presetStationId && u.stations.some(s => s.stationId === presetStationId) ? 'ring-1 ring-emerald-500/50' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className={`font-black truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>{u.displayName || u.account}</div>
                  <div className={`text-[11px] font-mono ${muted} flex flex-wrap gap-x-3`}>
                    <span>@{u.account}</span>
                    {u.phone && <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{u.phone}</span>}
                    {user?.userType === 1 && <span>đại lý: {u.dealerAccount}</span>}
                  </div>
                </div>
                {u.disabled
                  ? <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border border-rose-500/40 text-rose-400 bg-rose-500/10 shrink-0">Đã khóa</span>
                  : <span className={`text-[10px] shrink-0 ${muted}`}>{u.lastLoginAt ? `Đăng nhập ${new Date(u.lastLoginAt).toLocaleDateString('vi-VN')}` : 'Chưa đăng nhập'}</span>}
              </div>

              <div className="space-y-1.5">
                {u.stations.map(s => {
                  const P = PERM[s.permission] || PERM.VIEW;
                  const Icon = P.icon;
                  return (
                    <div key={s.stationId} className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 ${isDark ? 'bg-slate-900/60' : 'bg-slate-50'}`}>
                      <span className="flex items-center gap-1.5 min-w-0 text-xs">
                        <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span className={`truncate font-semibold ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>{s.stationName || stationName(s.stationId) || s.stationId}</span>
                      </span>
                      <button
                        type="button"
                        title="Bấm để đổi quyền"
                        onClick={() => patchUser(u, { stations: u.stations.map(x => ({ stationId: x.stationId, permission: x.stationId === s.stationId ? (x.permission === 'CONFIG' ? 'VIEW' : 'CONFIG') : x.permission })) }, 'Đã đổi quyền')}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 cursor-pointer ${P.cls}`}
                      >
                        <Icon className="w-3 h-3" /> {P.label}
                      </button>
                    </div>
                  );
                })}
              </div>

              {confirmDelete === u.account ? (
                <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-rose-500/10 border border-rose-500/30">
                  <span className="text-xs text-rose-400 font-semibold">Xóa tài khoản {u.account}? Khách sẽ không đăng nhập được nữa.</span>
                  <div className="flex gap-1.5 shrink-0">
                    <button onClick={() => setConfirmDelete(null)} className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300'}`}>Hủy</button>
                    <button onClick={() => doDelete(u)} className="px-2.5 py-1 rounded-lg text-xs font-black bg-rose-500 text-white cursor-pointer">Xóa</button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => setModal({ mode: 'edit', user: u })}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>
                    <Pencil className="w-3.5 h-3.5" /> Sửa & trạm
                  </button>
                  <button onClick={async () => { const p = randomPassword(); if (await patchUser(u, { password: p }, 'Đã đặt lại mật khẩu — khách cần đăng nhập lại')) setCredentials({ account: u.account, password: p }); }}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>
                    <KeyRound className="w-3.5 h-3.5" /> Đặt lại mật khẩu
                  </button>
                  <button onClick={() => patchUser(u, { disabled: !u.disabled }, u.disabled ? 'Đã mở khóa' : 'Đã khóa — khách bị đăng xuất ngay')}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-700'}`}>
                    {u.disabled ? <><Unlock className="w-3.5 h-3.5" /> Mở khóa</> : <><Lock className="w-3.5 h-3.5" /> Khóa</>}
                  </button>
                  <button onClick={() => setConfirmDelete(u.account)}
                    className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" /> Xóa
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {modal && (
        <UserFormModal
          isDark={isDark}
          mode={modal.mode}
          initial={modal.user}
          stations={stations}
          stationsLoading={stationsLoading}
          stationsError={stationsError}
          presetStationId={presetStationId}
          onClose={() => setModal(null)}
          onSaved={(saved, cred) => {
            setUsers(prev => (modal.mode === 'create' ? [saved, ...prev] : prev.map(x => (x.account === saved.account ? saved : x))));
            setModal(null);
            if (cred) setCredentials(cred);
            loadStations();
          }}
        />
      )}
    </div>
  );
}
