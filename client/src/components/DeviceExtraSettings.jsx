import React, { useMemo, useState } from 'react';

/**
 * Tab Nâng Cao — phần mở rộng:
 *  1. "Cài đặt khác của máy": mọi cài đặt máy báo về mà form cố định chưa có ô riêng, nay CHỈNH ĐƯỢC.
 *     Kiểu ô được suy ra từ chính dữ liệu máy trả về (không đoán bảng mã):
 *       - Công tắc  : giá trị 0/1 và máy hiển thị Bật/Tắt, Sử dụng/Tắt, Enable/Disable, On/Off
 *       - Giờ       : giá trị dạng HH:MM
 *       - Số        : giá trị số (kèm đơn vị máy báo)
 *       - Lựa chọn chưa rõ bảng mã : chỉ xem (ghi sai mã có thể đổi chế độ máy ngoài ý muốn)
 *  2. "Số liệu đo trực tiếp": toàn bộ khóa viễn trắc máy đang gửi (chỉ xem, có ô tìm).
 */

const ON_WORDS = ['bật', 'sử dụng', 'enable', 'on', 'mở', 'có'];
const OFF_WORDS = ['tắt', 'disable', 'off', 'không', 'ngắt'];
const READ_ONLY_KEYS = new Set(['timeSetting']); // đồng bộ giờ đã có ở tab Cài Đặt Nhanh

// Nhóm hiển thị theo tiền tố/ý nghĩa khóa
const GROUPS = [
  { id: 'tou', title: 'Lịch sạc / xả theo giờ (TOU)', test: k => /^(TOU|GridChargingPeriod|BatteryDischargingPeriod|TIME\d|mainOutput)/i.test(k) },
  { id: 'battery', title: 'Pin & cân bằng (Equalization)', test: k => /battery|Li[A-Z]|BMS|SOC|Equaliz/i.test(k) },
  { id: 'grid', title: 'Lưới, CT & hòa lưới', test: k => /grid|CT|Feed|ZeroToGrid|OnlyPV|PVEnergy|Parallel|DualOutput|eps/i.test(k) },
  { id: 'system', title: 'Hệ thống, cảnh báo & hiển thị', test: () => true }
];

export function classifyConfig(c) {
  const key = c.key;
  const v = c.value === null || c.value === undefined ? '' : String(c.value);
  const disp = String(c.valueDisplay ?? '').trim().toLowerCase();
  if (READ_ONLY_KEYS.has(key)) return { type: 'readonly', reason: 'Đồng bộ giờ ở tab Cài Đặt Nhanh' };
  if ((v === '0' || v === '1') && (ON_WORDS.includes(disp) || OFF_WORDS.includes(disp))) return { type: 'toggle' };
  if (/^\d{1,2}:\d{2}$/.test(v)) return { type: 'time' };
  const isNum = v !== '' && Number.isFinite(Number(v));
  if (!isNum) return { type: 'readonly', reason: 'Kiểu dữ liệu chưa hỗ trợ sửa' };
  const dispNum = disp !== '' && Number.isFinite(Number(disp)) ? Number(disp) : null;
  // Máy hiển thị một con số KHÁC giá trị thô (vd Dòng GRID-Tie: thô 5 -> hiển thị 10 A) => giá trị đã mã hóa, không sửa trực tiếp
  if (dispNum !== null && dispNum !== Number(v)) return { type: 'readonly', reason: `Giá trị mã hóa (mã ${v} = ${c.valueDisplay}${c.unit ? ' ' + c.unit : ''}) — chưa rõ bảng mã nên chưa cho sửa` };
  // Máy hiển thị chữ (vd 0 -> "Tải Đầu Tiên", 0 -> "Đứng") => lựa chọn chưa rõ bảng mã
  if (disp !== '' && dispNum === null) return { type: 'readonly', reason: 'Lựa chọn của máy — chưa rõ bảng mã nên chưa cho sửa' };
  return { type: 'number' };
}

export default function DeviceExtraSettings({ isDark, configs = [], liveFields = [], edits = {}, onEdit }) {
  const [showLive, setShowLive] = useState(false);
  const [query, setQuery] = useState('');
  const [openGroups, setOpenGroups] = useState({ tou: false, battery: true, grid: true, system: false });

  const grouped = useMemo(() => {
    const out = GROUPS.map(g => ({ ...g, items: [] }));
    for (const c of configs) {
      const g = out.find(x => x.test(c.key));
      g.items.push({ ...c, kind: classifyConfig(c) });
    }
    return out.filter(g => g.items.length > 0);
  }, [configs]);

  const editableCount = grouped.reduce((n, g) => n + g.items.filter(i => i.kind.type !== 'readonly').length, 0);
  const changedCount = Object.keys(edits).length;

  const q = query.trim().toLowerCase();
  const liveShown = !q ? liveFields : liveFields.filter(f =>
    String(f.key).toLowerCase().includes(q) || String(f.name || '').toLowerCase().includes(q));

  const box = isDark ? 'border-slate-800 bg-[#0a0f1d]' : 'border-slate-200 bg-slate-50/70';
  const inputCls = `w-full ${isDark ? 'bg-slate-900 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'} border text-xs rounded-lg p-2 font-mono focus:outline-none focus:border-cyan-500 disabled:opacity-50`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-600';

  const currentValue = (c) => (edits[c.key] !== undefined ? edits[c.key] : String(c.value ?? ''));

  const renderControl = (c) => {
    const val = currentValue(c);
    if (c.kind.type === 'toggle') {
      const on = val === '1';
      return (
        <button
          type="button"
          onClick={() => onEdit(c.key, on ? '0' : '1', String(c.value))}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition cursor-pointer ${on ? 'bg-emerald-500' : (isDark ? 'bg-slate-700' : 'bg-slate-300')}`}
          aria-pressed={on}
          aria-label={c.name || c.key}
        >
          <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
      );
    }
    if (c.kind.type === 'time') {
      return (
        <input type="time" value={val.padStart(5, '0')} className={inputCls}
          onChange={e => onEdit(c.key, e.target.value, String(c.value))} />
      );
    }
    if (c.kind.type === 'number') {
      return (
        <div className="flex items-center gap-1.5">
          <input type="number" step="any" value={val} className={inputCls}
            min={c.min ?? undefined} max={c.max ?? undefined}
            onChange={e => onEdit(c.key, e.target.value, String(c.value))} />
          {c.unit && <span className={`text-[11px] font-mono ${muted}`}>{c.unit}</span>}
        </div>
      );
    }
    return (
      <div className={`text-xs font-mono font-bold ${isDark ? 'text-slate-200' : 'text-slate-800'}`} title={c.kind.reason}>
        {c.valueDisplay ?? c.value ?? '--'}{c.unit && !c.valueDisplay ? ` ${c.unit}` : ''}
        <span className={`block text-[10px] font-normal ${muted}`}>🔒 {c.kind.reason}</span>
      </div>
    );
  };

  if (configs.length === 0 && liveFields.length === 0) return null;

  return (
    <div className="mt-3 space-y-3">
      {configs.length > 0 && (
        <div className={`rounded-xl border ${box}`}>
          <div className="px-3.5 pt-3 pb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className={`text-[11px] font-black uppercase tracking-wider ${isDark ? 'text-cyan-400' : 'text-cyan-700'}`}>
                Cài đặt khác của máy ({configs.length})
              </div>
              <div className={`text-[10px] ${muted}`}>
                Đọc trực tiếp từ inverter • {editableCount} mục chỉnh được • nhấn "Lưu" để gửi các mục đã đổi
              </div>
            </div>
            {changedCount > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 border border-amber-500/30">
                {changedCount} mục đã đổi
              </span>
            )}
          </div>

          {grouped.map(g => (
            <div key={g.id} className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
              <button type="button"
                onClick={() => setOpenGroups(p => ({ ...p, [g.id]: !p[g.id] }))}
                className={`w-full flex justify-between items-center px-3.5 py-2 text-xs font-bold cursor-pointer ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                <span>{g.title} <span className={`font-normal ${muted}`}>({g.items.length})</span></span>
                <span className={muted}>{openGroups[g.id] ? '▾' : '▸'}</span>
              </button>
              {openGroups[g.id] && (
                <div className="px-3.5 pb-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {g.items.map(c => {
                    const changed = edits[c.key] !== undefined;
                    return (
                      <div key={c.key} className={`rounded-lg p-2 ${changed ? 'ring-1 ring-amber-500/60' : ''}`}>
                        <label className={`text-[11px] font-semibold block mb-1 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                          {c.name || c.key}
                          <span className={`block font-mono font-normal text-[10px] ${muted}`}>
                            {c.key}{c.kind.type !== 'readonly' && c.valueDisplay ? ` • máy: ${c.valueDisplay}${c.unit && c.valueDisplay === String(c.value) ? ` ${c.unit}` : ''}` : ''}
                          </span>
                        </label>
                        {renderControl(c)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {liveFields.length > 0 && (
        <div className={`rounded-xl border ${box}`}>
          <button type="button" onClick={() => setShowLive(v => !v)}
            className="w-full px-3.5 py-3 flex justify-between items-center cursor-pointer">
            <div className="text-left">
              <div className={`text-[11px] font-black uppercase tracking-wider ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                Số liệu đo trực tiếp ({liveFields.length} khóa) — chỉ xem
              </div>
              <div className={`text-[10px] ${muted}`}>Toàn bộ thanh ghi viễn trắc máy đang gửi lên Cloud, giống mục "Dữ liệu lịch sử" của app Sun Wise</div>
            </div>
            <span className={muted}>{showLive ? '▾' : '▸'}</span>
          </button>
          {showLive && (
            <div className="px-3.5 pb-3 space-y-2">
              <input type="search" value={query} onChange={e => setQuery(e.target.value)}
                placeholder="Tìm theo tên hoặc khóa (vd: pin, CT, GridPower)…" className={inputCls} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 text-[11px]">
                {liveShown.map(f => (
                  <div key={f.key} className={`flex justify-between gap-2 border-b border-dashed py-1 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                    <span className={muted} title={f.key}>
                      {f.name || f.key}
                      <span className="block font-mono text-[9px] opacity-70">{f.key}</span>
                    </span>
                    <span className={`font-mono font-bold text-right ${isDark ? 'text-slate-100' : 'text-slate-900'}`}>
                      {f.value === null || f.value === undefined || f.value === '' ? '--' : String(f.value)}{f.unit ? ` ${f.unit}` : ''}
                    </span>
                  </div>
                ))}
                {liveShown.length === 0 && <div className={muted}>Không có khóa nào khớp.</div>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
