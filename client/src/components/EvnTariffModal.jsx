import React, { useEffect, useMemo, useState } from 'react';
import { X, Calculator, TrendingUp, Leaf, Zap, Copy, CheckCircle2, BatteryCharging } from 'lucide-react';

/**
 * Biểu giá bán lẻ điện sinh hoạt 6 bậc EVN Việt Nam (chưa VAT, cộng 8% VAT khi tính hóa đơn thực tế)
 */
const EVN_RESIDENTIAL_TIERS = [
  { tier: 1, limit: 50, price: 1984, label: 'Bậc 1 (0 – 50 kWh)' },
  { tier: 2, limit: 50, price: 2050, label: 'Bậc 2 (51 – 100 kWh)' },
  { tier: 3, limit: 100, price: 2380, label: 'Bậc 3 (101 – 200 kWh)' },
  { tier: 4, limit: 100, price: 2998, label: 'Bậc 4 (201 – 300 kWh)' },
  { tier: 5, limit: 100, price: 3350, label: 'Bậc 5 (301 – 400 kWh)' },
  { tier: 6, limit: Infinity, price: 3460, label: 'Bậc 6 (Trên 400 kWh)' }
];

/**
 * Biểu giá điện Kinh doanh hạ áp 3 khung giờ (chưa VAT)
 */
const EVN_BUSINESS_TOU = {
  offPeak: 1855, // Giờ thấp điểm (22h00 - 04h00)
  normal: 3058,  // Giờ bình thường
  peak: 5296     // Giờ cao điểm (09h30-11h30 & 17h00-20h00)
};

const VAT_FACTOR = 1.08;

export function calcEvnResidentialBill(monthlyKwh) {
  let rem = Math.max(0, Number(monthlyKwh) || 0);
  let totalPreVat = 0;
  for (const t of EVN_RESIDENTIAL_TIERS) {
    if (rem <= 0) break;
    const used = Math.min(rem, t.limit);
    totalPreVat += used * t.price;
    rem -= used;
  }
  return Math.round(totalPreVat * VAT_FACTOR);
}

export default function EvnTariffModal({
  isOpen,
  onClose,
  isDark = true,
  stationId = 'default',
  stationName = 'Trạm Điện Mặt Trời',
  timeScope = 'DAY',
  pvKwh = 0,
  loadKwh = 0,
  buyKwh = 0,
  dischargeKwh = 0
}) {
  const storageKey = `zeno_evn_roi_${stationId || 'default'}`;
  const [tariffType, setTariffType] = useState('RESIDENTIAL'); // RESIDENTIAL | BUSINESS_TOU
  const [systemCostMil, setSystemCostMil] = useState(85); // Triệu VNĐ
  const [peakSharePct, setPeakSharePct] = useState(40); // % sản lượng cắt giờ cao điểm KD
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.tariffType) setTariffType(parsed.tariffType);
        if (parsed.systemCostMil) setSystemCostMil(Number(parsed.systemCostMil));
        if (parsed.peakSharePct !== undefined) setPeakSharePct(Number(parsed.peakSharePct));
      }
    } catch {
      // ignore
    }
  }, [storageKey]);

  const savePrefs = (next) => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          tariffType,
          systemCostMil,
          peakSharePct,
          ...next
        })
      );
    } catch {
      // ignore
    }
  };

  const cleanPv = Math.max(0, Number(pvKwh) || 0);
  const cleanLoad = Math.max(0, Number(loadKwh) || cleanPv);
  const cleanBuy = Math.max(0, Number(buyKwh) || 0);
  const cleanDischarge = Math.max(0, Number(dischargeKwh) || 0);

  // Quy đổi sản lượng đang xem ra ước tính Tháng (30 ngày) để cắt đúng bậc thang EVN
  const scaleToMonth = timeScope === 'DAY' ? 30 : timeScope === 'YEAR' ? 1 / 12 : 1;

  const metrics = useMemo(() => {
    const monthlyLoad = Math.max(cleanLoad * scaleToMonth, (cleanPv + cleanBuy) * scaleToMonth, 350);
    const solarUsedDirectlyOrStored = Math.max(0, monthlyLoad - cleanBuy * scaleToMonth) || cleanPv * scaleToMonth;
    const gridRemainingMonthly = Math.max(0, monthlyLoad - solarUsedDirectlyOrStored);

    let monthlySavedVnd = 0;
    let effectiveRateVnd = 0;

    if (tariffType === 'RESIDENTIAL') {
      const billWithoutSolar = calcEvnResidentialBill(monthlyLoad);
      const billWithSolar = calcEvnResidentialBill(gridRemainingMonthly);
      monthlySavedVnd = Math.max(0, billWithoutSolar - billWithSolar);
      effectiveRateVnd = solarUsedDirectlyOrStored > 0 ? Math.round(monthlySavedVnd / solarUsedDirectlyOrStored) : 3200;
    } else {
      const peakRatio = Math.min(100, Math.max(0, peakSharePct)) / 100;
      const peakKwh = solarUsedDirectlyOrStored * peakRatio + cleanDischarge * scaleToMonth * 0.35;
      const clampedPeak = Math.min(solarUsedDirectlyOrStored, peakKwh);
      const normalKwh = Math.max(0, solarUsedDirectlyOrStored - clampedPeak);
      monthlySavedVnd = Math.round(
        (clampedPeak * EVN_BUSINESS_TOU.peak + normalKwh * EVN_BUSINESS_TOU.normal) * VAT_FACTOR
      );
      effectiveRateVnd = solarUsedDirectlyOrStored > 0 ? Math.round(monthlySavedVnd / solarUsedDirectlyOrStored) : 4100;
    }

    const periodSavedVnd =
      timeScope === 'DAY'
        ? Math.round(monthlySavedVnd / 30)
        : timeScope === 'YEAR'
          ? Math.round(monthlySavedVnd * 12)
          : monthlySavedVnd;

    const annualSavedVnd = monthlySavedVnd * 12;
    const investVnd = Math.max(10, Number(systemCostMil) || 85) * 1_000_000;
    const paybackYears = annualSavedVnd > 0 ? (investVnd / annualSavedVnd).toFixed(1) : '--';
    const selfSufficiency =
      cleanLoad > 0 ? Math.min(100, Math.max(0, Math.round(((cleanLoad - cleanBuy) / cleanLoad) * 100))) : cleanPv > 0 ? 82 : 0;
    const co2Kg = (cleanPv * 0.676).toFixed(1); // Hệ số phát thải lưới điện VN ~0.6766 tCO2/MWh

    return {
      monthlyLoad: Math.round(monthlyLoad),
      gridRemainingMonthly: Math.round(gridRemainingMonthly),
      monthlySavedVnd,
      periodSavedVnd,
      annualSavedVnd,
      effectiveRateVnd,
      paybackYears,
      selfSufficiency,
      co2Kg
    };
  }, [cleanPv, cleanLoad, cleanBuy, cleanDischarge, scaleToMonth, tariffType, peakSharePct, systemCostMil, timeScope]);

  const handleCopyReport = async () => {
    const scopeLabel = timeScope === 'DAY' ? 'Hôm nay' : timeScope === 'YEAR' ? 'Năm nay' : 'Tháng này';
    const text = [
      `📊 BÁO CÁO HIỆU QUẢ ĐIỆN MẶT TRỜI — ZENO SOLAR`,
      `• Trạm: ${stationName}`,
      `• Kỳ thống kê (${scopeLabel}): Sản lượng PV ${cleanPv} kWh | Tự chủ điện năng ${metrics.selfSufficiency}%`,
      `• Tiết kiệm thực tế (${tariffType === 'RESIDENTIAL' ? 'Cắt bậc thang EVN + VAT' : 'Giá Kinh doanh 3 khung giờ + VAT'}): ${metrics.periodSavedVnd.toLocaleString('vi-VN')} đ`,
      `• Ước tính tiết kiệm cả năm: ~${metrics.annualSavedVnd.toLocaleString('vi-VN')} đ/năm (Hoàn vốn ~${metrics.paybackYears} năm)`,
      `• Giảm phát thải môi trường: ${metrics.co2Kg} kg CO2`
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] ${
          isDark ? 'bg-[#0b1120] border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header */}
        <div className={`p-4 border-b flex items-center justify-between ${isDark ? 'border-slate-800 bg-[#0f172a]' : 'border-slate-200 bg-slate-50'}`}>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold">Tính Tiền Điện Bậc Thang EVN & ROI</h3>
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Đã cộng 8% thuế GTGT (VAT) theo biểu giá bán lẻ điện Việt Nam
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl cursor-pointer ${isDark ? 'text-slate-400 hover:bg-slate-800 hover:text-white' : 'text-slate-500 hover:bg-slate-200'}`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Chuyển đổi Sinh hoạt 6 bậc vs Kinh doanh 3 khung giờ */}
          <div className={`grid grid-cols-2 p-1 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
            <button
              type="button"
              onClick={() => {
                setTariffType('RESIDENTIAL');
                savePrefs({ tariffType: 'RESIDENTIAL' });
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                tariffType === 'RESIDENTIAL'
                  ? 'bg-emerald-500 text-slate-950 font-extrabold shadow'
                  : isDark
                    ? 'text-slate-400 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sinh Hoạt 6 Bậc EVN
            </button>
            <button
              type="button"
              onClick={() => {
                setTariffType('BUSINESS_TOU');
                savePrefs({ tariffType: 'BUSINESS_TOU' });
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                tariffType === 'BUSINESS_TOU'
                  ? 'bg-cyan-500 text-slate-950 font-extrabold shadow'
                  : isDark
                    ? 'text-slate-400 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kinh Doanh 3 Khung Giờ
            </button>
          </div>

          {/* Kết quả nổi bật */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/15 via-teal-500/10 to-cyan-500/10 border border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between">
              <span className={`text-xs font-bold ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                Tiền điện thực giảm ({timeScope === 'DAY' ? 'Hôm nay' : timeScope === 'YEAR' ? 'Năm nay' : 'Tháng này'})
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold">
                ~{metrics.effectiveRateVnd.toLocaleString('vi-VN')} đ/kWh
              </span>
            </div>
            <div className="text-2xl sm:text-3xl font-black font-mono text-emerald-400">
              {metrics.periodSavedVnd.toLocaleString('vi-VN')} <span className="text-sm font-bold">VNĐ</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
              <div className={`p-2 rounded-xl border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-white/80 border-slate-200'}`}>
                <div className={isDark ? 'text-slate-400' : 'text-slate-500'}>Tự chủ điện</div>
                <div className="font-mono font-extrabold text-cyan-400 text-sm flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5" /> {metrics.selfSufficiency}%
                </div>
              </div>
              <div className={`p-2 rounded-xl border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-white/80 border-slate-200'}`}>
                <div className={isDark ? 'text-slate-400' : 'text-slate-500'}>Hoàn vốn ROI</div>
                <div className="font-mono font-extrabold text-amber-400 text-sm flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5" /> {metrics.paybackYears} năm
                </div>
              </div>
              <div className={`p-2 rounded-xl border ${isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-white/80 border-slate-200'}`}>
                <div className={isDark ? 'text-slate-400' : 'text-slate-500'}>Giảm phát thải</div>
                <div className="font-mono font-extrabold text-emerald-400 text-sm flex items-center gap-1">
                  <Leaf className="w-3.5 h-3.5" /> {metrics.co2Kg} kg
                </div>
              </div>
            </div>
          </div>

          {tariffType === 'RESIDENTIAL' ? (
            <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className="font-bold flex items-center justify-between">
                <span>Cơ chế cắt ngọn Bậc 5 – Bậc 6 EVN</span>
                <span className="font-mono text-cyan-400">
                  {metrics.monthlyLoad} → còn mua {metrics.gridRemainingMonthly} kWh/tháng
                </span>
              </div>
              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                Điện mặt trời ưu tiên cắt trực tiếp các kWh ở bậc cao nhất của hộ gia đình (Bậc 5–6 từ{' '}
                <b>3.618 – 3.737 đ/kWh</b> sau thuế VAT), giúp số tiền tiết kiệm thực tế cao hơn nhiều so với tính giá bình quân.
              </p>
            </div>
          ) : (
            <div className={`p-3.5 rounded-2xl border text-xs space-y-2.5 ${isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5">
                  <BatteryCharging className="w-4 h-4 text-cyan-400" />
                  Tỷ trọng cắt tải Giờ Cao Điểm (5.720 đ/kWh sau VAT)
                </span>
                <span className="font-mono text-cyan-400">{peakSharePct}%</span>
              </div>
              <input
                type="range"
                min="15"
                max="80"
                step="5"
                value={peakSharePct}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPeakSharePct(v);
                  savePrefs({ peakSharePct: v });
                }}
                className="w-full accent-cyan-500 cursor-pointer"
              />
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                Kết hợp xả pin Lithium BMS vào khung 09h30–11h30 & 17h00–20h00 giúp tối đa hóa chênh lệch giá điện kinh doanh.
              </p>
            </div>
          )}

          {/* Cấu hình tổng mức đầu tư để tính ROI */}
          <div className={`p-3.5 rounded-2xl border text-xs space-y-2 ${isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'}`}>
            <div className="flex items-center justify-between font-bold">
              <span>Chi phí đầu tư hệ thống (Triệu VNĐ):</span>
              <span className="font-mono text-amber-400">
                Tiết kiệm ~{(metrics.annualSavedVnd / 1_000_000).toFixed(1)} tr/năm
              </span>
            </div>
            <input
              type="number"
              min="10"
              max="5000"
              value={systemCostMil}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSystemCostMil(v);
                savePrefs({ systemCostMil: v });
              }}
              className={`w-full px-3 py-2 rounded-xl font-mono font-bold text-sm border focus:outline-none focus:border-cyan-500 ${
                isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
          </div>

          {/* Nút Sao chép báo cáo gửi Zalo cho chủ nhà */}
          <button
            type="button"
            onClick={handleCopyReport}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer transition"
          >
            {copied ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Đã sao chép báo cáo — Dán gửi Zalo ngay!' : 'Sao Chép Phiếu Báo Cáo Hiệu Quả (Gửi Zalo)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
