#!/usr/bin/env node
/**
 * Xuất TOÀN BỘ khóa (thanh ghi) mà server đọc được của từng inverter trong tài khoản:
 *   - Danh sách cài đặt (ghi được): key, tên, giá trị, hiển thị, đơn vị, lựa chọn, min/max/bước
 *   - Viễn trắc (chỉ đọc): key, tên, giá trị, đơn vị, nguồn (state/latest, energy/flow)
 * Dùng API chẩn đoán của Zeno (GET /api/stations/diagnostics), không ghi gì lên máy.
 *
 * Chạy:
 *   node scripts/export_registers.mjs <tài_khoản> <mật_khẩu> [deviceId] [--server URL]
 * Mặc định server = https://zeno-solar-718053420093.asia-southeast1.run.app
 * Kết quả: thư mục registers_export/ gồm REGISTERS_<deviceId>.md, .csv, .json
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const sIdx = args.indexOf('--server');
const SERVER = (sIdx >= 0 ? args.splice(sIdx, 2)[1] : 'https://zeno-solar-718053420093.asia-southeast1.run.app').replace(/\/$/, '');
const [account, password, onlyDevice] = args;
if (!account || !password) {
  console.error('Cách dùng: node scripts/export_registers.mjs <tài_khoản> <mật_khẩu> [deviceId] [--server URL]');
  process.exit(1);
}

async function api(method, p, body, token) {
  const r = await fetch(`${SERVER}/api${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let j; try { j = JSON.parse(text); } catch { j = { raw: text }; }
  if (!r.ok) throw new Error(`${method} ${p} -> ${r.status}: ${j.message || text.slice(0, 200)}`);
  return j;
}

const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const optStr = (o) => (o || []).map(x => `${x.value}=${x.label}`).join('; ');

function buildTelemetry(d) {
  const map = new Map();
  for (const [src, list] of [['state', d.stateFields || []], ['flow', d.energyFlowFields || []]]) {
    for (const f of list) {
      const cur = map.get(f.key);
      if (cur) { cur.source = cur.source.includes(src) ? cur.source : `${cur.source}+${src}`; continue; }
      map.set(f.key, { ...f, source: src });
    }
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function toMarkdown(dev, d) {
  const cfg = [...(d.configList || [])].sort((a, b) => a.key.localeCompare(b.key));
  const tel = buildTelemetry(d);
  const L = [];
  L.push(`# Thanh ghi đọc được — ${dev.stationName || ''} / ${dev.deviceName || ''}`);
  L.push('');
  L.push(`- deviceId: \`${d.deviceId}\` · SN: \`${dev.serialNumber || ''}\` · DTU: \`${dev.dtuCode || ''}\``);
  L.push(`- Thời điểm: ${d.generatedAt} · Cloud: ${d.endpoint}`);
  L.push(`- Cài đặt (ghi được): **${cfg.length}** khóa · Viễn trắc (chỉ đọc): **${tel.length}** khóa`);
  L.push(`- Trả lời Cloud: state ${d.responses?.stateLatest?.code}, flow ${d.responses?.energyFlow?.code}, configList ${d.responses?.configList?.code ?? (d.responses?.configList?.ok ? 0 : '?')}`);
  L.push('');
  L.push('## 1. Danh sách cài đặt (configs/cache/get — ghi bằng config/write)');
  L.push('');
  L.push('| # | Khóa | Tên | Giá trị | Hiển thị | Đơn vị | Lựa chọn (mã=nhãn) | Min | Max | Bước |');
  L.push('|---|---|---|---|---|---|---|---|---|---|');
  cfg.forEach((c, i) => L.push(`| ${i + 1} | \`${esc(c.key)}\` | ${esc(c.name)} | ${esc(c.value)} | ${esc(c.valueDisplay)} | ${esc(c.unit)} | ${esc(optStr(c.options))} | ${esc(c.min)} | ${esc(c.max)} | ${esc(c.step)} |`));
  L.push('');
  L.push('## 2. Viễn trắc (state/latest + energy/flow — chỉ đọc)');
  L.push('');
  L.push('| # | Khóa | Tên | Giá trị | Đơn vị | Nguồn |');
  L.push('|---|---|---|---|---|---|');
  tel.forEach((t, i) => L.push(`| ${i + 1} | \`${esc(t.key)}\` | ${esc(t.name)} | ${esc(t.value)} | ${esc(t.unit)} | ${t.source} |`));
  L.push('');
  return { md: L.join('\n'), cfg, tel };
}

function toCsv(cfg, tel) {
  const rows = [['loai', 'khoa', 'ten', 'gia_tri', 'hien_thi', 'don_vi', 'lua_chon', 'min', 'max', 'buoc', 'nguon']];
  for (const c of cfg) rows.push(['cai_dat', c.key, c.name, c.value, c.valueDisplay, c.unit, optStr(c.options), c.min, c.max, c.step, 'configs']);
  for (const t of tel) rows.push(['vien_trac', t.key, t.name, t.value, '', t.unit, '', '', '', '', t.source]);
  return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\n');
}

(async () => {
  console.log(`Server: ${SERVER}`);
  const login = await api('POST', '/auth/login', { account, password });
  if (!login.success || !login.token) throw new Error('Đăng nhập thất bại: ' + (login.message || ''));
  const token = login.token;
  console.log(`Đã đăng nhập ${login.user?.account} (${login.user?.roleName || ''})`);

  const raw = await api('GET', '/stations', null, token);
  const stations = Array.isArray(raw) ? raw : (raw?.stations || raw?.data?.stations || raw?.data || []);
  const devices = [];
  for (const st of stations) for (const dv of (st.devices || [])) {
    if (dv.deviceId && !String(dv.deviceId).startsWith('DEV-')) devices.push({ ...dv, stationName: st.stationName });
  }
  const targets = onlyDevice ? devices.filter(d => String(d.deviceId) === String(onlyDevice)) : devices;
  if (onlyDevice && targets.length === 0) targets.push({ deviceId: onlyDevice });
  console.log(`Tìm thấy ${devices.length} thiết bị; xuất ${targets.length}.`);

  const out = path.resolve('registers_export');
  fs.mkdirSync(out, { recursive: true });
  for (const dev of targets) {
    try {
      const d = await api('GET', `/stations/diagnostics?deviceId=${encodeURIComponent(dev.deviceId)}`, null, token);
      const { md, cfg, tel } = toMarkdown(dev, d);
      const base = path.join(out, `REGISTERS_${dev.deviceId}`);
      fs.writeFileSync(base + '.md', md);
      fs.writeFileSync(base + '.csv', toCsv(cfg, tel));
      fs.writeFileSync(base + '.json', JSON.stringify(d, null, 2));
      console.log(`✔ ${dev.deviceId} ${dev.serialNumber || ''}: ${cfg.length} cài đặt, ${tel.length} viễn trắc -> ${base}.md`);
    } catch (e) {
      console.log(`✘ ${dev.deviceId}: ${e.message}`);
    }
  }
  console.log(`\nXong. Thư mục: ${out}`);
})().catch(e => { console.error('Lỗi:', e.message); process.exit(1); });
