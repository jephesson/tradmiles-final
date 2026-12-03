"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { History, Landmark, LineChart, PieChart, RefreshCw, Save, Wallet } from "lucide-react";
import { cn } from "@/lib/cn";

type Points = { latam: number; smiles: number; livelo: number; esfera: number; iberia: number };

type Snapshot = {
  id: string;
  date: string;
  createdAt?: string;
  cashCents?: number;
  totalBruto: number;
  totalDividas: number;
  totalLiquido: number;
};

type CreditCard = {
  id: string;
  description: string;
  amountCents: number;
  liveInter?: boolean;
};

type CedenteOpt = {
  id: string;
  nomeCompleto: string;
  cpf: string;
  identificador: string;
  pontosLatam: number;
  pontosSmiles: number;
  pontosLivelo: number;
  pontosEsfera: number;
  pontosIberia: number;
};

type BlockRow = {
  id: string;
  status: "OPEN" | "UNBLOCKED" | "CANCELED";
  program: "LATAM" | "SMILES" | "LIVELO" | "ESFERA" | "IBERIA";
  createdAt: string;
  cedente: { id: string; nomeCompleto: string; cpf: string; identificador: string };
  pointsBlocked: number;
  valueBlockedCents: number;
};

type ReceberStatus = "OPEN" | "PARTIAL" | "PAID" | "CANCELED";
type DividaAReceberRow = {
  id: string;
  status?: ReceberStatus | string | null;
  totalCents?: number | null;
  receivedCents?: number | null;
};

// ✅ shape do backend (igual ao Caixa Imediato)
type DARResponse = {
  ok: boolean;
  rows?: DividaAReceberRow[];
  totalsAll?: { totalCents: number; receivedCents: number; balanceCents: number };
  totalsOpen?: { totalCents: number; receivedCents: number; balanceCents: number }; // OPEN+PARTIAL
  error?: string;
};

type PendingPointsResponse = {
  ok?: boolean;
  data?: {
    latamPoints: number;
    smilesPoints: number;
    latamCount: number;
    smilesCount: number;
  };
  error?: string;
};

type LatamVisualizarResponse = {
  ok?: boolean;
  rows?: Array<{ latamPendente?: number }>;
  error?: string;
};

type CaixaImediatoResponse = {
  ok?: boolean;
  data?: {
    snapshots?: Snapshot[];
  };
  error?: string;
};

type SnapshotHistoryRow = {
  momentKey: string;
  capturedAt: string;
  resumoTotalLiquidoCents: number | null;
  caixaImediatoTotalLiquidoCents: number | null;
};

type SnapshotChartRange = 30 | 60 | 90 | 180 | 360;
type SnapshotSeriesKey = "resumoTotalLiquidoCents" | "caixaImediatoTotalLiquidoCents";

type SnapshotSeriesStats = {
  latest: number | null;
  min: number | null;
  max: number | null;
};

type SnapshotDayPoint = {
  dayKey: string;
  label: string;
  capturedAt: string;
  rows: SnapshotHistoryRow[];
  resumo: SnapshotSeriesStats;
  caixaImediato: SnapshotSeriesStats;
};

const FIXED_CUTOFF_POINTS = 3000;

function fmtMoneyBR(cents: number) {
  const v = (cents || 0) / 100;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function fmtInt(n: number) {
  return new Intl.NumberFormat("pt-BR").format(n || 0);
}
function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return fallback;
}
function dateTimeBR(raw: string) {
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) return raw || "-";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function timeBR(raw: string) {
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) return raw || "-";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
function snapshotDayKey(raw: string) {
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) return raw.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function dayLabelBR(dayKey: string) {
  const [y, m, d] = dayKey.split("-");
  if (!y || !m || !d) return dayKey;
  return `${d}/${m}/${y}`;
}
function snapshotMomentKey(snapshot: Snapshot) {
  const raw = snapshot.date || snapshot.createdAt || "";
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) return raw || snapshot.id;
  return d.toISOString();
}
function snapshotCutoffISO(days: SnapshotChartRange) {
  const d = new Date();
  d.setDate(d.getDate() - (days - 1));
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}
function toCentsFromInput(s: string) {
  const cleaned = (s || "").trim();
  if (!cleaned) return 0;
  const normalized = cleaned.replace(/\./g, "").replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
function centsToRateInput(cents: number) {
  const v = (Number(cents || 0) / 100).toFixed(2);
  return v.replace(".", ",");
}

function snapshotStats(rows: SnapshotHistoryRow[], key: SnapshotSeriesKey): SnapshotSeriesStats {
  const values = rows
    .map((row) => row[key])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));

  if (!values.length) return { latest: null, min: null, max: null };

  return {
    latest: values[values.length - 1],
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

/* ---------- análise da série: fora da curva + regressão linear ---------- */

function medianOf(values: number[]) {
  if (!values.length) return 0;
  const a = [...values].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid]! : (a[mid - 1]! + a[mid]!) / 2;
}

/** Piso para "fora da curva": variações abaixo de R$ 5.000 nunca são tratadas como erro de medição. */
const OUTLIER_FLOOR_CENTS = 500_000;

/**
 * Marca os pontos fora da curva comparando cada um com a mediana dos vizinhos (±3 dias).
 * Assim uma tendência de alta não é confundida com outlier; só saltos isolados (ex. snapshot com erro) caem fora.
 */
function detectOutliers(values: (number | null)[]) {
  const n = values.length;
  const residuals: number[] = [];
  const localMed: (number | null)[] = values.map((v, i) => {
    if (v == null) return null;
    const neigh: number[] = [];
    for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) {
      const w = values[j];
      if (j !== i && w != null) neigh.push(w);
    }
    if (neigh.length < 2) return null;
    const med = medianOf(neigh);
    residuals.push(Math.abs(v - med));
    return med;
  });
  const mad = medianOf(residuals) * 1.4826;
  const threshold = Math.max(OUTLIER_FLOOR_CENTS, mad * 6);
  return {
    threshold,
    isOutlier: (value: number | null | undefined, i: number) => {
      const med = localMed[i];
      if (value == null || med == null) return false;
      return Math.abs(value - med) > threshold;
    },
  };
}

type Regression = { slopePerDay: number; intercept: number; r2: number; n: number };

/** Mínimos quadrados: valor = intercept + slopePerDay × dia. */
function linearRegression(points: { x: number; y: number }[]): Regression | null {
  const n = points.length;
  if (n < 3) return null;
  const mx = points.reduce((a, p) => a + p.x, 0) / n;
  const my = points.reduce((a, p) => a + p.y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const p of points) {
    sxy += (p.x - mx) * (p.y - my);
    sxx += (p.x - mx) ** 2;
    syy += (p.y - my) ** 2;
  }
  if (sxx === 0) return null;
  const slopePerDay = sxy / sxx;
  const intercept = my - slopePerDay * mx;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return { slopePerDay, intercept, r2, n };
}

function dayNumber(dayKey: string) {
  const [y, m, d] = dayKey.split("-").map(Number);
  return Math.round(Date.UTC(y || 1970, (m || 1) - 1, d || 1) / 86_400_000);
}

function fmtSignedMoneyBR(cents: number) {
  const s = fmtMoneyBR(Math.abs(Math.round(cents)));
  return cents >= 0 ? `+${s}` : `−${s}`;
}

function fmtCompactBR(cents: number) {
  const v = (cents || 0) / 100;
  const abs = Math.abs(v);
  if (abs >= 1000) {
    return `R$ ${(v / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  }
  return fmtMoneyBR(cents);
}

function fmtPct(n: number, digits = 1) {
  const s = Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${n >= 0 ? "+" : "−"}${s}%`;
}

/** Curva suave (Catmull-Rom → Bézier) passando pelos pontos. */
function smoothPath(pts: { x: number; y: number }[]) {
  if (!pts.length) return "";
  if (pts.length === 1) return `M${pts[0]!.x},${pts[0]!.y}`;
  let d = `M${pts[0]!.x.toFixed(1)},${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] || p2;
    const t = 0.18;
    const c1x = p1.x + (p2.x - p0.x) * t;
    const c1y = p1.y + (p2.y - p0.y) * t;
    const c2x = p2.x - (p3.x - p1.x) * t;
    const c2y = p2.y - (p3.y - p1.y) * t;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/** Valores "redondos" para as linhas de grade. */
function niceTicks(min: number, max: number, count = 4) {
  const span = Math.max(1, max - min);
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 1) || raw;
  const start = Math.ceil(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max; v += step) out.push(v);
  return out;
}

type LaneKey = "resumo" | "caixaImediato";

type TrendInfo = {
  reg: Regression;
  perMonthCents: number;
  pctPerMonth: number;
  periodPct: number;
  in30Cents: number;
  reliable: "forte" | "moderada" | "fraca";
};

function trendInfo(reg: Regression | null, firstDay: number, lastDay: number): TrendInfo | null {
  if (!reg) return null;
  const start = reg.intercept + reg.slopePerDay * firstDay;
  const end = reg.intercept + reg.slopePerDay * lastDay;
  const perMonthCents = reg.slopePerDay * 30;
  return {
    reg,
    perMonthCents,
    // % ao mês sobre o nível atual da tendência (sobre o começo do período exagera quando a base era baixa).
    pctPerMonth: (perMonthCents / (Math.abs(end) || 1)) * 100,
    periodPct: ((end - start) / (Math.abs(start) || 1)) * 100,
    in30Cents: reg.intercept + reg.slopePerDay * (lastDay + 30),
    reliable: reg.r2 >= 0.6 ? "forte" : reg.r2 >= 0.3 ? "moderada" : "fraca",
  };
}

const LANE_META: Record<LaneKey, { label: string; color: string; dark: string; soft: string; hint: string }> = {
  resumo: {
    label: "Patrimônio total",
    color: "#0ea5e9",
    dark: "#0369a1",
    soft: "#e0f2fe",
    hint: "Pontos, cartões, a receber e dívidas a receber, menos dívidas e valores a pagar.",
  },
  caixaImediato: {
    label: "Caixa com liquidez",
    color: "#10b981",
    dark: "#047857",
    soft: "#d1fae5",
    hint: "Só o que vira dinheiro rápido, menos o que sai.",
  },
};

export function SnapshotEvolutionChart({
  rows,
  range,
}: {
  rows: SnapshotHistoryRow[];
  range: SnapshotChartRange;
}) {
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showTrend, setShowTrend] = useState(true);
  const [hideOutliers, setHideOutliers] = useState(true);

  const rawData = useMemo(() => {
    const cutoff = snapshotCutoffISO(range);
    return [...rows]
      .filter((row) => row.capturedAt >= cutoff)
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  }, [rows, range]);

  const data = useMemo<SnapshotDayPoint[]>(() => {
    const byDay = new Map<string, SnapshotHistoryRow[]>();
    for (const row of rawData) {
      const dayKey = snapshotDayKey(row.capturedAt);
      const bucket = byDay.get(dayKey) || [];
      bucket.push(row);
      byDay.set(dayKey, bucket);
    }
    return Array.from(byDay.entries()).map(([dayKey, dayRows]) => {
      const sortedRows = [...dayRows].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
      const latest = sortedRows[sortedRows.length - 1];
      return {
        dayKey,
        label: dayLabelBR(dayKey),
        capturedAt: latest?.capturedAt || dayKey,
        rows: sortedRows,
        resumo: snapshotStats(sortedRows, "resumoTotalLiquidoCents"),
        caixaImediato: snapshotStats(sortedRows, "caixaImediatoTotalLiquidoCents"),
      };
    });
  }, [rawData]);

  const analysis = useMemo(() => {
    const first = data.length ? dayNumber(data[0]!.dayKey) : 0;
    const last = data.length ? dayNumber(data[data.length - 1]!.dayKey) : 0;
    const build = (key: LaneKey) => {
      const det = detectOutliers(data.map((d) => d[key].latest));
      const flags = data.map((d, i) => det.isOutlier(d[key].latest, i));
      const fitPoints = data
        .map((d, i) => ({ x: dayNumber(d.dayKey), y: d[key].latest, out: flags[i]! }))
        .filter((p): p is { x: number; y: number; out: boolean } => p.y != null && (!hideOutliers || !p.out));
      const trend = trendInfo(linearRegression(fitPoints), first, last);
      return { flags, trend, outlierCount: flags.filter(Boolean).length, threshold: det.threshold };
    };
    return { resumo: build("resumo"), caixaImediato: build("caixaImediato") };
  }, [data, hideOutliers]);

  const hasValues = data.some((day) => day.resumo.latest != null || day.caixaImediato.latest != null);

  if (!data.length || !hasValues) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/80 p-6 text-center text-sm text-slate-600">
        Sem snapshots manuais nos últimos {range} dias.
      </div>
    );
  }

  const latest = data[data.length - 1]!;
  const selectedDay = selectedDayKey ? data.find((day) => day.dayKey === selectedDayKey) || null : null;
  const outliers = analysis.resumo.outlierCount + analysis.caixaImediato.outlierCount;

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/50">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="text-base font-semibold tracking-tight text-slate-900">Evolução do patrimônio</div>
          <div className="text-xs text-slate-500">
            {data.length} dia(s) com medição nos últimos {range} dias · último: {dateTimeBR(latest.capturedAt)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <ToggleChip on={showTrend} onClick={() => setShowTrend((v) => !v)}>
            Tendência
          </ToggleChip>
          <ToggleChip
            on={hideOutliers}
            onClick={() => setHideOutliers((v) => !v)}
            title={`Ignora dias que fogem mais de ${fmtMoneyBR(analysis.resumo.threshold)} dos dias vizinhos`}
          >
            Ignorar fora da curva{outliers ? ` (${outliers})` : ""}
          </ToggleChip>
        </div>
      </div>

      <div className="space-y-4">
        {(["resumo", "caixaImediato"] as const).map((key) => (
          <SnapshotLane
            key={key}
            laneKey={key}
            data={data}
            flags={analysis[key].flags}
            trend={analysis[key].trend}
            showTrend={showTrend}
            hideOutliers={hideOutliers}
            hoverIdx={hoverIdx}
            onHover={setHoverIdx}
            selectedDayKey={selectedDayKey}
            onSelect={setSelectedDayKey}
          />
        ))}
      </div>

      {selectedDay ? (
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold">{selectedDay.label}</div>
              <div className="text-xs text-slate-500">
                {selectedDay.rows.length} medição(ões) • último ponto: {timeBR(selectedDay.capturedAt)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDayKey(null)}
              className="rounded-lg border bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
            >
              Fechar
            </button>
          </div>

          <div className="mb-3 grid gap-2 md:grid-cols-2">
            {(["resumo", "caixaImediato"] as const).map((key) => (
              <div
                key={key}
                className="border-l-4 pl-3 text-xs"
                style={{ borderColor: LANE_META[key].color }}
              >
                <div className="font-medium" style={{ color: LANE_META[key].dark }}>
                  {LANE_META[key].label}
                </div>
                <div className="text-slate-600">
                  último {selectedDay[key].latest == null ? "—" : fmtMoneyBR(selectedDay[key].latest!)} • mín{" "}
                  {selectedDay[key].min == null ? "—" : fmtMoneyBR(selectedDay[key].min!)} • máx{" "}
                  {selectedDay[key].max == null ? "—" : fmtMoneyBR(selectedDay[key].max!)}
                </div>
              </div>
            ))}
          </div>

          <div className="max-h-56 overflow-auto rounded-lg border bg-white">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white">
                <tr>
                  <th className="px-2 py-1.5 text-left">Hora</th>
                  <th className="px-2 py-1.5 text-right">Patrimônio total</th>
                  <th className="px-2 py-1.5 text-right">Caixa com liquidez</th>
                </tr>
              </thead>
              <tbody>
                {[...selectedDay.rows].reverse().map((row) => (
                  <tr key={row.momentKey} className="border-t">
                    <td className="px-2 py-1.5">{timeBR(row.capturedAt)}</td>
                    <td className="px-2 py-1.5 text-right">
                      {row.resumoTotalLiquidoCents == null ? "—" : fmtMoneyBR(row.resumoTotalLiquidoCents)}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {row.caixaImediatoTotalLiquidoCents == null ? "—" : fmtMoneyBR(row.caixaImediatoTotalLiquidoCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ToggleChip({
  on,
  onClick,
  title,
  children,
}: {
  on: boolean;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition",
        on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", on ? "bg-emerald-400" : "bg-slate-300")} />
      {children}
    </button>
  );
}

function TrendBadge({ trend }: { trend: TrendInfo | null }) {
  if (!trend) {
    return <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-500">poucos dados</span>;
  }
  const flat = trend.reliable === "fraca" || Math.abs(trend.pctPerMonth) < 0.5;
  const up = trend.pctPerMonth >= 0;
  const cls = flat
    ? "bg-slate-100 text-slate-700 ring-slate-200"
    : up
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : "bg-rose-50 text-rose-700 ring-rose-200";
  const arrow = flat ? "→" : up ? "↑" : "↓";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold ring-1", cls)}>
      <span aria-hidden>{arrow}</span>
      {fmtPct(trend.pctPerMonth)} ao mês
    </span>
  );
}

function SnapshotLane(props: {
  laneKey: LaneKey;
  data: SnapshotDayPoint[];
  flags: boolean[];
  trend: TrendInfo | null;
  showTrend: boolean;
  hideOutliers: boolean;
  hoverIdx: number | null;
  onHover: (idx: number | null) => void;
  selectedDayKey: string | null;
  onSelect: (dayKey: string) => void;
}) {
  const { laneKey, data, flags, trend, showTrend, hideOutliers, hoverIdx } = props;
  const meta = LANE_META[laneKey];
  const gradId = `snap-grad-${laneKey}`;

  const W = 1000;
  const H = 210;
  const padL = 78;
  const padR = 18;
  const padT = 14;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const firstDay = dayNumber(data[0]!.dayKey);
  const lastDay = dayNumber(data[data.length - 1]!.dayKey);
  const daySpan = Math.max(1, lastDay - firstDay);
  const xForDay = (d: number) => padL + (data.length <= 1 ? plotW / 2 : ((d - firstDay) / daySpan) * plotW);
  const xFor = (i: number) => xForDay(dayNumber(data[i]!.dayKey));

  const points = data
    .map((d, i) => ({ i, v: d[laneKey].latest }))
    .filter((p): p is { i: number; v: number } => p.v != null && !(hideOutliers && flags[p.i]));

  const scaleVals = points.map((p) => p.v);
  if (showTrend && trend) {
    scaleVals.push(trend.reg.intercept + trend.reg.slopePerDay * firstDay);
    scaleVals.push(trend.reg.intercept + trend.reg.slopePerDay * lastDay);
  }
  if (!hideOutliers) {
    for (const d of data) if (d[laneKey].latest != null) scaleVals.push(d[laneKey].latest!);
  }
  const rawMin = scaleVals.length ? Math.min(...scaleVals) : 0;
  const rawMax = scaleVals.length ? Math.max(...scaleVals) : 1;
  const pad = Math.max(50_000, (rawMax - rawMin) * 0.12);
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;
  const ySpan = Math.max(1, yMax - yMin);
  const yFor = (v: number) => padT + ((yMax - Math.min(yMax, Math.max(yMin, v))) / ySpan) * plotH;

  const linePts = points.map((p) => ({ x: xFor(p.i), y: yFor(p.v) }));
  const line = smoothPath(linePts);
  const area = linePts.length
    ? `${line} L${linePts[linePts.length - 1]!.x.toFixed(1)},${padT + plotH} L${linePts[0]!.x.toFixed(1)},${padT + plotH} Z`
    : "";
  const ticks = niceTicks(yMin, yMax, 5);

  // Datas do eixo: espaçadas pelo calendário, sem encavalar (mín. 90px entre elas).
  const xLabels: { x: number; text: string; anchor: "start" | "middle" | "end" }[] = [];
  {
    const lastX = xFor(data.length - 1);
    const wanted = 6;
    for (let k = 0; k <= wanted; k++) {
      const target = firstDay + (daySpan * k) / wanted;
      let best = 0;
      for (let i = 1; i < data.length; i++) {
        if (Math.abs(dayNumber(data[i]!.dayKey) - target) < Math.abs(dayNumber(data[best]!.dayKey) - target)) best = i;
      }
      const x = xFor(best);
      const tooCloseToPrev = xLabels.length && x - xLabels[xLabels.length - 1]!.x < 90;
      const tooCloseToLast = k < wanted && lastX - x < 90;
      if (tooCloseToPrev || tooCloseToLast) continue;
      xLabels.push({
        x,
        text: data[best]!.label.slice(0, 5),
        anchor: k === 0 ? "start" : k === wanted ? "end" : "middle",
      });
    }
  }

  const current = data[data.length - 1]![laneKey].latest;
  const hover = hoverIdx != null ? data[hoverIdx] : null;
  const hoverVal = hover ? hover[laneKey].latest : null;
  const hoverIsOut = hoverIdx != null && flags[hoverIdx];

  function idxFromEvent(e: React.MouseEvent<SVGRectElement>) {
    const svg = e.currentTarget.ownerSVGElement;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < data.length; i++) {
      const dist = Math.abs(xFor(i) - x);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-white to-slate-50/40 p-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
            {meta.label}
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
            {hover && hoverVal != null ? fmtMoneyBR(hoverVal) : current == null ? "—" : fmtMoneyBR(current)}
          </div>
          <div className="text-xs text-slate-500">
            {hover ? `em ${hover.label}${hoverIsOut ? " · fora da curva" : ""}` : meta.hint}
          </div>
        </div>
        {showTrend ? (
          <div className="flex flex-col items-end gap-1 text-right">
            <TrendBadge trend={trend} />
            {trend ? (
              <div className="text-xs leading-relaxed text-slate-500">
                {fmtSignedMoneyBR(trend.perMonthCents)}/mês · {fmtPct(trend.periodPct)} no período
                <br />
                Em 30 dias: ~{fmtMoneyBR(Math.round(trend.in30Cents))} · confiança {trend.reliable}
                {trend.reliable === "fraca" ? " (oscila muito)" : ""}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[620px]" role="img" aria-label={meta.label}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={meta.color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={meta.color} stopOpacity="0" />
            </linearGradient>
          </defs>

          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={yFor(t)} y2={yFor(t)} stroke="#e2e8f0" strokeWidth="1" />
              <text x={padL - 10} y={yFor(t) + 4} textAnchor="end" className="fill-slate-400 text-[12px]">
                {fmtCompactBR(t)}
              </text>
            </g>
          ))}

          {area ? <path d={area} fill={`url(#${gradId})`} /> : null}
          {line ? (
            <path d={line} fill="none" stroke={meta.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          ) : null}

          {showTrend && trend ? (
            <line
              x1={xForDay(firstDay)}
              y1={yFor(trend.reg.intercept + trend.reg.slopePerDay * firstDay)}
              x2={xForDay(lastDay)}
              y2={yFor(trend.reg.intercept + trend.reg.slopePerDay * lastDay)}
              stroke={meta.dark}
              strokeWidth="1.5"
              strokeDasharray="6 5"
              strokeOpacity="0.7"
            />
          ) : null}

          {hideOutliers
            ? data.map((d, i) => {
                const v = d[laneKey].latest;
                if (!flags[i] || v == null) return null;
                const top = v > yMax;
                const y = top ? padT + 6 : padT + plotH - 6;
                return (
                  <g key={`out-${d.dayKey}`}>
                    <title>{`${d.label}: ${fmtMoneyBR(v)} — fora da curva (ignorado)`}</title>
                    <circle cx={xFor(i)} cy={y} r="4" fill="#fff" stroke="#f43f5e" strokeWidth="1.5" />
                  </g>
                );
              })
            : null}

          {props.selectedDayKey
            ? data.map((d, i) =>
                d.dayKey === props.selectedDayKey ? (
                  <line
                    key="sel"
                    x1={xFor(i)}
                    x2={xFor(i)}
                    y1={padT}
                    y2={padT + plotH}
                    stroke={meta.dark}
                    strokeOpacity="0.35"
                  />
                ) : null
              )
            : null}

          {hover && hoverVal != null ? (
            <g pointerEvents="none">
              <line x1={xFor(hoverIdx!)} x2={xFor(hoverIdx!)} y1={padT} y2={padT + plotH} stroke="#94a3b8" strokeDasharray="3 4" />
              <circle cx={xFor(hoverIdx!)} cy={yFor(hoverVal)} r="5.5" fill={meta.color} stroke="#fff" strokeWidth="2.5" />
            </g>
          ) : null}

          {current != null && !(hideOutliers && flags[data.length - 1]) ? (
            <g pointerEvents="none">
              <circle cx={xFor(data.length - 1)} cy={yFor(current)} r="9" fill={meta.color} opacity="0.18" />
              <circle cx={xFor(data.length - 1)} cy={yFor(current)} r="4.5" fill={meta.color} stroke="#fff" strokeWidth="2" />
            </g>
          ) : null}

          {xLabels.map((l) => (
            <text key={`${l.x}-${l.text}`} x={l.x} y={H - 8} textAnchor={l.anchor} className="fill-slate-400 text-[12px]">
              {l.text}
            </text>
          ))}

          <rect
            x={padL}
            y={padT}
            width={plotW}
            height={plotH}
            fill="transparent"
            className="cursor-crosshair"
            onMouseMove={(e) => props.onHover(idxFromEvent(e))}
            onMouseLeave={() => props.onHover(null)}
            onClick={(e) => {
              const i = idxFromEvent(e);
              if (i != null) props.onSelect(data[i]!.dayKey);
            }}
          />
        </svg>
      </div>
    </div>
  );
}

function Input({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </span>
      <input
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

function Line({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "neutral" | "plus" | "minus";
}) {
  const vCls =
    tone === "plus"
      ? "font-semibold text-emerald-700"
      : tone === "minus"
      ? "font-semibold text-rose-700"
      : "font-semibold text-slate-900";

  return (
    <div className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-slate-700">{label}</div>
        {hint ? <div className="mt-0.5 text-xs leading-snug text-slate-500">{hint}</div> : null}
      </div>
      <div className={cn("shrink-0 text-[13px] tabular-nums", vCls)}>{value}</div>
    </div>
  );
}

// ✅ fallback (caso totalsOpen não venha)
function computeDividasAReceberOpenCents(list: DividaAReceberRow[]) {
  let sum = 0;

  for (const r of list || []) {
    const status = String(r?.status || "").toUpperCase();
    if (status === "CANCELED") continue; // ignora canceladas

    const total = Math.max(0, Number(r?.totalCents ?? 0) || 0);
    const received = Math.max(0, Number(r?.receivedCents ?? 0) || 0);
    const remaining = total - received;

    if (remaining > 0) sum += remaining;
  }

  return sum;
}

export default function CedentesResumoClient() {
  const [loading, setLoading] = useState(false);

  const [points, setPoints] = useState<Points>({
    latam: 0,
    smiles: 0,
    livelo: 0,
    esfera: 0,
    iberia: 0,
  });

  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [caixaImediatoSnapshots, setCaixaImediatoSnapshots] = useState<Snapshot[]>([]);
  const [snapshotChartRange, setSnapshotChartRange] = useState<SnapshotChartRange>(30);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [creditCardDescription, setCreditCardDescription] = useState("");
  const [creditCardAmount, setCreditCardAmount] = useState("");
  const [savingCreditCard, setSavingCreditCard] = useState(false);
  const [cedentes, setCedentes] = useState<CedenteOpt[]>([]);
  const [blockedRows, setBlockedRows] = useState<BlockRow[]>([]);

  const [debtsOpenCents, setDebtsOpenCents] = useState<number>(0);

  // ✅ comissões pendentes (cedentes)
  const [pendingCedenteCommissionsCents, setPendingCedenteCommissionsCents] = useState<number>(0);

  // ✅ recebimentos em aberto (A RECEBER - vendas)
  const [receivablesOpenCents, setReceivablesOpenCents] = useState<number>(0);

  // ✅ dívidas a receber (OPEN+PARTIAL pelo totalsOpen.balanceCents)
  const [dividasAReceberOpenCents, setDividasAReceberOpenCents] = useState<number>(0);

  // ✅ a pagar funcionários (pendente)
  const [employeePayoutsPendingCents, setEmployeePayoutsPendingCents] = useState<number>(0);

  const [employeeDebtsOpenCents, setEmployeeDebtsOpenCents] = useState<number>(0);

  // ✅ impostos pendentes (mês não pago)
  const [taxesPendingCents, setTaxesPendingCents] = useState<number>(0);

  // ✅ pontos pendentes de compras OPEN (para caixa imediato)
  const [pendingPurchaseLatamPoints, setPendingPurchaseLatamPoints] = useState(0);
  const [pendingPurchaseSmilesPoints, setPendingPurchaseSmilesPoints] = useState(0);
  const [pendingPurchaseLatamCount, setPendingPurchaseLatamCount] = useState(0);
  const [pendingPurchaseSmilesCount, setPendingPurchaseSmilesCount] = useState(0);

  // ✅ opcional: se o backend mandar pronto, usamos (senão calculamos)
  const [rateLatam, setRateLatam] = useState("20,00");
  const [rateSmiles, setRateSmiles] = useState("18,00");
  const [rateLivelo, setRateLivelo] = useState("22,00");
  const [rateEsfera, setRateEsfera] = useState("17,00");
  const [rateIberia, setRateIberia] = useState("20,00");

  const [didLoad, setDidLoad] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [rResumo, rDAR, rCedentes, rBloq, rPendingPts, rLatamVisualizar, rCaixaImediato] = await Promise.all([
        fetch("/api/resumo", { cache: "no-store" }),
        // ✅ se teu endpoint suportar, pode reduzir payload (totalsOpen continua vindo)
        fetch("/api/dividas-a-receber?take=1", { cache: "no-store" }),
        fetch("/api/cedentes/options", { cache: "no-store" }),
        fetch("/api/bloqueios", { cache: "no-store" }),
        fetch("/api/compras/pending-points", { cache: "no-store" }),
        fetch("/api/cedentes/latam", { cache: "no-store" }),
        fetch("/api/caixa-imediato", { cache: "no-store" }),
      ]);

      const j = await rResumo.json();
      const jDAR = (await rDAR.json()) as DARResponse;
      const jCed = await rCedentes.json();
      const jBloq = await rBloq.json();
      const jPending = (await rPendingPts.json()) as PendingPointsResponse;
      const jLatam = (await rLatamVisualizar.json()) as LatamVisualizarResponse;
      const jCaixaImediato = (await rCaixaImediato.json()) as CaixaImediatoResponse;

      if (!j?.ok) throw new Error(j?.error || "Erro ao carregar resumo");
      if (!jDAR?.ok) throw new Error(jDAR?.error || "Erro ao carregar dívidas a receber");
      if (!jCed?.ok) throw new Error(jCed?.error || "Erro ao carregar cedentes");
      if (!jBloq?.ok) throw new Error(jBloq?.error || "Erro ao carregar bloqueios");
      if (!jPending?.ok) throw new Error(jPending?.error || "Erro ao carregar pontos pendentes");
      if (!jCaixaImediato?.ok) throw new Error(jCaixaImediato?.error || "Erro ao carregar caixa imediato");

      setPoints(j.data.points);
      setSnapshots(j.data.snapshots);
      setCaixaImediatoSnapshots(jCaixaImediato.data?.snapshots || []);
      setCreditCards(Array.isArray(j.data.creditCards) ? j.data.creditCards : []);
      setCedentes(jCed.data || []);
      setBlockedRows(jBloq.data?.rows || []);

      const rates = j.data.ratesCents;
      if (rates) {
        setRateLatam(centsToRateInput(rates.latamRateCents));
        setRateSmiles(centsToRateInput(rates.smilesRateCents));
        setRateLivelo(centsToRateInput(rates.liveloRateCents));
        setRateEsfera(centsToRateInput(rates.esferaRateCents));
        if (rates.iberiaRateCents != null) setRateIberia(centsToRateInput(rates.iberiaRateCents));
      }

      setDebtsOpenCents(Number(j.data.debtsOpenCents || 0));
      setPendingCedenteCommissionsCents(Number(j.data.pendingCedenteCommissionsCents || 0));
      setReceivablesOpenCents(Number(j.data.receivablesOpenCents || 0));

      setEmployeePayoutsPendingCents(Number(j.data.employeePayoutsPendingCents || 0));
      setEmployeeDebtsOpenCents(Number(j.data.employeeDebtsOpenCents || 0));
      setTaxesPendingCents(Number(j.data.taxesPendingCents || 0));

      /**
       * ✅ DÍVIDAS A RECEBER:
       * Igual ao Caixa Imediato:
       * usa totalsOpen.balanceCents (OPEN+PARTIAL).
       * Se não vier, faz fallback pelos rows.
       */
      const darOpen = Number(jDAR?.totalsOpen?.balanceCents ?? NaN);
      if (Number.isFinite(darOpen)) {
        setDividasAReceberOpenCents(darOpen);
      } else {
        const rows = Array.isArray(jDAR?.rows) ? jDAR.rows : [];
        setDividasAReceberOpenCents(computeDividasAReceberOpenCents(rows));
      }

      const pendingLatamFromCompras = Number(jPending.data?.latamPoints || 0);
      const pendingLatamCountFromCompras = Number(jPending.data?.latamCount || 0);

      let pendingLatamFromVisualizar = 0;
      let pendingLatamCountFromVisualizar = 0;
      if (rLatamVisualizar.ok && jLatam?.ok && Array.isArray(jLatam.rows)) {
        pendingLatamFromVisualizar = jLatam.rows.reduce(
          (acc, row) => acc + Number(row?.latamPendente || 0),
          0
        );
        pendingLatamCountFromVisualizar = jLatam.rows.filter(
          (row) => Number(row?.latamPendente || 0) > 0
        ).length;
      }

      const shouldUseLatamVisualizarFallback =
        pendingLatamFromCompras <= 0 && pendingLatamFromVisualizar > 0;

      if (shouldUseLatamVisualizarFallback) {
        setPendingPurchaseLatamPoints(pendingLatamFromVisualizar);
        setPendingPurchaseLatamCount(pendingLatamCountFromVisualizar);
      } else {
        setPendingPurchaseLatamPoints(pendingLatamFromCompras);
        setPendingPurchaseLatamCount(pendingLatamCountFromCompras);
      }

      setPendingPurchaseSmilesPoints(Number(jPending.data?.smilesPoints || 0));
      setPendingPurchaseSmilesCount(Number(jPending.data?.smilesCount || 0));

      setDidLoad(true);
    } catch (e: unknown) {
      alert(getErrorMessage(e, "Erro ao carregar resumo"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function salvarRates() {
    const res = await fetch("/api/resumo/rates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        latam: rateLatam,
        smiles: rateSmiles,
        livelo: rateLivelo,
        esfera: rateEsfera,
        iberia: rateIberia,
      }),
    });
    const j = await res.json();
    if (!j?.ok) throw new Error(j?.error || "Erro ao salvar milheiros");
  }

  useEffect(() => {
    if (!didLoad) return;
    const t = setTimeout(() => {
      salvarRates().catch(() => {});
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rateLatam, rateSmiles, rateLivelo, rateEsfera, rateIberia, didLoad]);

  const blockedTotals = useMemo(() => {
    const open = blockedRows.filter((r) => r.status === "OPEN");
    const openCount = open.length;
    const valueBlockedCents = open.reduce((a, r) => a + (r.valueBlockedCents || 0), 0);
    return { openCount, valueBlockedCents };
  }, [blockedRows]);

  const eligible = useMemo(() => {
    const cutoff = FIXED_CUTOFF_POINTS;

    const pts: Points = { latam: 0, smiles: 0, livelo: 0, esfera: 0, iberia: 0 };
    const counts = { latam: 0, smiles: 0, livelo: 0, esfera: 0, iberia: 0 };

    for (const c of cedentes) {
      const pLatam = Number(c.pontosLatam || 0);
      const pSmiles = Number(c.pontosSmiles || 0);
      const pLivelo = Number(c.pontosLivelo || 0);
      const pEsfera = Number(c.pontosEsfera || 0);
      const pIberia = Number(c.pontosIberia || 0);

      if (pLatam >= cutoff) {
        pts.latam += pLatam;
        counts.latam += 1;
      }
      if (pSmiles >= cutoff) {
        pts.smiles += pSmiles;
        counts.smiles += 1;
      }
      if (pLivelo >= cutoff) {
        pts.livelo += pLivelo;
        counts.livelo += 1;
      }
      if (pEsfera >= cutoff) {
        pts.esfera += pEsfera;
        counts.esfera += 1;
      }
      if (pIberia >= cutoff) {
        pts.iberia += pIberia;
        counts.iberia += 1;
      }
    }

    return { cutoff, pts, counts };
  }, [cedentes]);

  const creditCardsTotalCents = useMemo(
    () => creditCards.reduce((sum, card) => sum + Number(card.amountCents || 0), 0),
    [creditCards]
  );

  async function addCreditCard() {
    const description = creditCardDescription.trim();
    const amountCents = toCentsFromInput(creditCardAmount);

    if (!description) {
      alert("Informe a descrição do cartão.");
      return;
    }
    if (amountCents < 0) {
      alert("Informe um valor válido para o cartão.");
      return;
    }

    try {
      setSavingCreditCard(true);
      const res = await fetch("/api/resumo/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description,
          amountCents,
        }),
      });
      const j = await res.json();
      if (!j?.ok) throw new Error(j?.error || "Erro ao adicionar cartão.");

      setCreditCardDescription("");
      setCreditCardAmount("");
      await load();
    } catch (e: unknown) {
      alert(getErrorMessage(e, "Erro ao adicionar cartão."));
    } finally {
      setSavingCreditCard(false);
    }
  }

  async function removeCreditCard(id: string) {
    try {
      setSavingCreditCard(true);
      const res = await fetch(`/api/resumo/cards?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const j = await res.json();
      if (!j?.ok) throw new Error(j?.error || "Erro ao remover cartão.");

      await load();
    } catch (e: unknown) {
      alert(getErrorMessage(e, "Erro ao remover cartão."));
    } finally {
      setSavingCreditCard(false);
    }
  }

  const caixaImediatoCalc = useMemo(() => {
    const milLatam = Math.floor((eligible.pts.latam || 0) / 1000);
    const milSmiles = Math.floor((eligible.pts.smiles || 0) / 1000);
    const milLivelo = Math.floor((eligible.pts.livelo || 0) / 1000);
    const milEsfera = Math.floor((eligible.pts.esfera || 0) / 1000);
    const milIberia = Math.floor((eligible.pts.iberia || 0) / 1000);

    const rateLatamCents = Math.round((Number(String(rateLatam).replace(",", ".")) || 0) * 100);
    const rateSmilesCents = Math.round((Number(String(rateSmiles).replace(",", ".")) || 0) * 100);
    const rateLiveloCents = Math.round((Number(String(rateLivelo).replace(",", ".")) || 0) * 100);
    const rateEsferaCents = Math.round((Number(String(rateEsfera).replace(",", ".")) || 0) * 100);
    const rateIberiaCents = Math.round((Number(String(rateIberia).replace(",", ".")) || 0) * 100);

    const milesValueEligibleCents =
      milLatam * rateLatamCents +
      milSmiles * rateSmilesCents +
      milLivelo * rateLiveloCents +
      milEsfera * rateEsferaCents +
      milIberia * rateIberiaCents;

    const pendingLatamMil = Math.floor((pendingPurchaseLatamPoints || 0) / 1000);
    const pendingSmilesMil = Math.floor((pendingPurchaseSmilesPoints || 0) / 1000);

    const pendingLatamValueCents = pendingLatamMil * rateLatamCents;
    const pendingSmilesValueCents = pendingSmilesMil * rateSmilesCents;
    const pendingPurchasesValueCents = pendingLatamValueCents + pendingSmilesValueCents;

    const cashCents = 0;
    const cashAndCardsCents = creditCardsTotalCents;
    const receivableSalesCents = Number(receivablesOpenCents || 0);
    const receivableDARcents = Number(dividasAReceberOpenCents || 0);
    const receivableEmployeeDebtCents = Number(employeeDebtsOpenCents || 0);

    const totalGrossCents =
      milesValueEligibleCents +
      pendingPurchasesValueCents +
      cashAndCardsCents +
      receivableSalesCents +
      receivableDARcents +
      receivableEmployeeDebtCents;

    const outCents =
      (debtsOpenCents || 0) +
      (blockedTotals.valueBlockedCents || 0) +
      (pendingCedenteCommissionsCents || 0) +
      (employeePayoutsPendingCents || 0) +
      (taxesPendingCents || 0);

    const totalImmediateCents = totalGrossCents - outCents;

    const cashProjectedInterCents =
      cashAndCardsCents +
      receivableSalesCents +
      receivableDARcents +
      receivableEmployeeDebtCents -
      (employeePayoutsPendingCents || 0) -
      (taxesPendingCents || 0);

    return {
      milLatam,
      milSmiles,
      milLivelo,
      milEsfera,
      milIberia,
      milesValueEligibleCents,
      pendingLatamMil,
      pendingSmilesMil,
      pendingLatamValueCents,
      pendingSmilesValueCents,
      pendingPurchasesValueCents,
      cashCents,
      cashAndCardsCents,
      receivableSalesCents,
      receivableDARcents,
      receivableEmployeeDebtCents,
      totalGrossCents,
      outCents,
      totalImmediateCents,
      cashProjectedInterCents,
    };
  }, [
    eligible,
    rateLatam,
    rateSmiles,
    rateLivelo,
    rateEsfera,
    rateIberia,
    pendingPurchaseLatamPoints,
    pendingPurchaseSmilesPoints,
    creditCardsTotalCents,
    receivablesOpenCents,
    dividasAReceberOpenCents,
    employeeDebtsOpenCents,
    debtsOpenCents,
    blockedTotals.valueBlockedCents,
    pendingCedenteCommissionsCents,
    employeePayoutsPendingCents,
    taxesPendingCents,
  ]);

  const calc = useMemo(() => {
    const milLatam = Math.floor((points.latam || 0) / 1000);
    const milSmiles = Math.floor((points.smiles || 0) / 1000);
    const milLivelo = Math.floor((points.livelo || 0) / 1000);
    const milEsfera = Math.floor((points.esfera || 0) / 1000);
    const milIberia = Math.floor((points.iberia || 0) / 1000);

    const rLatam = Number(String(rateLatam).replace(",", ".")) || 0;
    const rSmiles = Number(String(rateSmiles).replace(",", ".")) || 0;
    const rLivelo = Number(String(rateLivelo).replace(",", ".")) || 0;
    const rEsfera = Number(String(rateEsfera).replace(",", ".")) || 0;
    const rIberia = Number(String(rateIberia).replace(",", ".")) || 0;

    const vLatamCents = Math.round(milLatam * rLatam * 100);
    const vSmilesCents = Math.round(milSmiles * rSmiles * 100);
    const vLiveloCents = Math.round(milLivelo * rLivelo * 100);
    const vEsferaCents = Math.round(milEsfera * rEsfera * 100);
    const vIberiaCents = Math.round(milIberia * rIberia * 100);

    const pendingLatamMil = Math.floor((pendingPurchaseLatamPoints || 0) / 1000);
    const pendingSmilesMil = Math.floor((pendingPurchaseSmilesPoints || 0) / 1000);
    const pendingLatamValueCents = Math.round(pendingLatamMil * rLatam * 100);
    const pendingSmilesValueCents = Math.round(pendingSmilesMil * rSmiles * 100);
    const pendingPurchasesValueCents = pendingLatamValueCents + pendingSmilesValueCents;

    const cashCents = 0;
    const cashAndCardsCents = creditCardsTotalCents;

    const receivableSalesCents = Number(receivablesOpenCents || 0);
    const receivableDARcents = Number(dividasAReceberOpenCents || 0);
    const receivableEmployeeDebtCents = Number(employeeDebtsOpenCents || 0);

    const totalGrossCents =
      vLatamCents +
      vSmilesCents +
      vLiveloCents +
      vEsferaCents +
      vIberiaCents +
      pendingPurchasesValueCents +
      cashAndCardsCents +
      receivableSalesCents +
      receivableDARcents +
      receivableEmployeeDebtCents;

    const totalNetCents = totalGrossCents - (debtsOpenCents || 0);

    const totalAfterPendingsCents =
      totalNetCents -
      (pendingCedenteCommissionsCents || 0) -
      (employeePayoutsPendingCents || 0) -
      (taxesPendingCents || 0);

    const cashProjectedCents =
      cashAndCardsCents +
      receivableSalesCents +
      receivableDARcents +
      receivableEmployeeDebtCents -
      (employeePayoutsPendingCents || 0) -
      (taxesPendingCents || 0);

    return {
      milLatam,
      milSmiles,
      milLivelo,
      milEsfera,
      milIberia,
      vLatamCents,
      vSmilesCents,
      vLiveloCents,
      vEsferaCents,
      vIberiaCents,
      pendingLatamMil,
      pendingSmilesMil,
      pendingLatamValueCents,
      pendingSmilesValueCents,
      pendingPurchasesValueCents,
      cashCents,
      cashAndCardsCents,

      receivableSalesCents,
      receivableDARcents,
      receivableEmployeeDebtCents,

      totalGrossCents,
      totalNetCents,
      totalAfterPendingsCents,
      cashProjectedCents,
    };
  }, [
    points,
    rateLatam,
    rateSmiles,
    rateLivelo,
    rateEsfera,
    rateIberia,
    pendingPurchaseLatamPoints,
    pendingPurchaseSmilesPoints,
    creditCardsTotalCents,
    debtsOpenCents,
    pendingCedenteCommissionsCents,
    receivablesOpenCents,
    dividasAReceberOpenCents,
    employeeDebtsOpenCents,
    employeePayoutsPendingCents,
    taxesPendingCents,
  ]);

  const snapshotRows = useMemo(() => {
    const byDate = new Map<
      string,
      SnapshotHistoryRow
    >();

    for (const s of snapshots) {
      const momentKey = snapshotMomentKey(s);
      if (!momentKey) continue;
      const row = byDate.get(momentKey) || {
        momentKey,
        capturedAt: momentKey,
        resumoTotalLiquidoCents: null,
        caixaImediatoTotalLiquidoCents: null,
      };
      row.resumoTotalLiquidoCents = Number(s.totalLiquido || 0);
      byDate.set(momentKey, row);
    }

    for (const s of caixaImediatoSnapshots) {
      const momentKey = snapshotMomentKey(s);
      if (!momentKey) continue;
      const row = byDate.get(momentKey) || {
        momentKey,
        capturedAt: momentKey,
        resumoTotalLiquidoCents: null,
        caixaImediatoTotalLiquidoCents: null,
      };
      row.caixaImediatoTotalLiquidoCents = Number(s.totalLiquido || 0);
      byDate.set(momentKey, row);
    }

    return Array.from(byDate.values())
      .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
      .slice(0, 500);
  }, [snapshots, caixaImediatoSnapshots]);

  async function salvarSnapshotsHoje() {
    try {
      const capturedAt = new Date().toISOString();
      const resumoSaidasCents =
        (debtsOpenCents || 0) +
        (pendingCedenteCommissionsCents || 0) +
        (employeePayoutsPendingCents || 0) +
        (taxesPendingCents || 0);

      const [resResumo, resCaixaImediato] = await Promise.all([
        fetch("/api/resumo/snapshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            capturedAt,
            cashCents: calc.cashCents,
            totalBrutoCents: calc.totalGrossCents,
            totalDividasCents: resumoSaidasCents,
            totalLiquidoCents: calc.totalAfterPendingsCents,
          }),
        }),
        fetch("/api/caixa-imediato/snapshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            capturedAt,
            cashCents: caixaImediatoCalc.cashCents,
            cutoffPoints: eligible.cutoff,
            totalBrutoCents: caixaImediatoCalc.totalGrossCents,
            totalDividasCents: caixaImediatoCalc.outCents,
            totalLiquidoCents: caixaImediatoCalc.totalImmediateCents,
          }),
        }),
      ]);

      const [jResumo, jCaixaImediato] = await Promise.all([
        resResumo.json().catch(() => null),
        resCaixaImediato.json().catch(() => null),
      ]);
      if (!jResumo?.ok) throw new Error(jResumo?.error || "Erro ao salvar snapshot do resumo");
      if (!jCaixaImediato?.ok) throw new Error(jCaixaImediato?.error || "Erro ao salvar snapshot do caixa imediato");

      await load();
      alert("✅ Snapshot manual do resumo e do caixa imediato salvo!");
    } catch (e: unknown) {
      alert(getErrorMessage(e, "Erro ao salvar snapshots."));
    }
  }

  return (
    <div className="space-y-8 pb-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 shadow-sm">
            <PieChart className="h-3.5 w-3.5 text-slate-400" strokeWidth={2} aria-hidden />
            Visão geral
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900">Resumo</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
              Patrimônio estimado: milhas (por milheiro) + saldos + a receber (vendas) + dívidas a receber −
              dívidas − pendências (comissões/funcionários/impostos).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={load}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-55"
          disabled={loading}
        >
          <RefreshCw
            className={cn("h-4 w-4 text-slate-500", loading && "animate-spin")}
            strokeWidth={2}
            aria-hidden
          />
          {loading ? "Atualizando..." : "Atualizar"}
        </button>
      </div>

      {/* Top cards */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Milhas */}
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                <Wallet className="h-4 w-4" strokeWidth={2} aria-hidden />
              </div>
              <div>
                <div className="font-semibold tracking-tight text-slate-900">Milhas atuais</div>
                <div className="text-xs text-slate-500">Somatório dos cedentes</div>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
              somatório cedentes
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { label: "LATAM", value: points.latam, bar: "bg-sky-500" },
                { label: "Smiles", value: points.smiles, bar: "bg-rose-500" },
                { label: "Livelo", value: points.livelo, bar: "bg-violet-500" },
                { label: "Esfera", value: points.esfera, bar: "bg-amber-500" },
                { label: "Iberia", value: points.iberia, bar: "bg-red-500" },
              ] as const
            ).map((row) => (
              <div
                key={row.label}
                className="relative overflow-hidden rounded-xl border border-slate-100 bg-gradient-to-br from-slate-50/90 to-white px-4 py-3 shadow-sm"
              >
                <div className={cn("absolute left-0 top-0 h-full w-1 rounded-r", row.bar)} aria-hidden />
                <div className="pl-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{row.label}</div>
                  <div className="mt-1 text-lg font-bold tabular-nums tracking-tight text-slate-900">
                    {fmtInt(row.value)}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs leading-snug text-slate-600">
            * Cálculo usa milheiros inteiros (pontos/1000 arredondado para baixo).
          </p>
        </div>

        {/* Caixa */}
        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                <Landmark className="h-4 w-4" strokeWidth={2} aria-hidden />
              </div>
              <div>
                <div className="font-semibold tracking-tight text-slate-900">Caixa (saldos)</div>
                <div className="text-xs text-slate-500">Referência operacional</div>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
              referência operacional
            </span>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-100 bg-slate-50/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/60 pb-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">Saldos</div>
                <div className="text-xs text-slate-500">
                  Inter atualiza pelo banco. Os outros saldos você lança na mão.
                </div>
              </div>
              <div className="text-base font-bold tabular-nums text-slate-900">
                {fmtMoneyBR(creditCardsTotalCents)}
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_auto]">
              <Input
                label="Descrição"
                value={creditCardDescription}
                onChange={setCreditCardDescription}
                placeholder="Ex: RecargaPay / Nubank / Caixa Lucas"
              />
              <Input
                label="Valor disponível (R$)"
                value={creditCardAmount}
                onChange={setCreditCardAmount}
                placeholder="Ex: 1500,00"
              />
              <button
                type="button"
                onClick={addCreditCard}
                disabled={savingCreditCard}
                className="self-end rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
              >
                {savingCreditCard ? "Salvando..." : "Adicionar saldo"}
              </button>
            </div>

            {creditCards.length ? (
              <div className="space-y-2">
                {creditCards.map((card) => (
                  <div
                    key={card.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">{card.description}</div>
                      <div className="text-xs text-slate-500">
                        {card.liveInter
                          ? "Atualizado do Banco Inter"
                          : "Saldo disponível"}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-sm font-bold tabular-nums text-slate-900">
                        {fmtMoneyBR(card.amountCents)}
                      </div>
                      {card.liveInter ? (
                        <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                          Automático
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => removeCreditCard(card.id)}
                          disabled={savingCreditCard}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-200 bg-white/60 px-3 py-4 text-center text-xs text-slate-500">
                Nenhum saldo cadastrado ainda.
              </div>
            )}
          </div>

          <p className="text-xs text-slate-600">
            Ponto de corte fixo para caixa imediato:{" "}
            <span className="font-semibold text-slate-900">{fmtInt(FIXED_CUTOFF_POINTS)} pts</span>
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-gradient-to-br from-emerald-50/50 to-white p-4 shadow-sm">
              <div className="text-xs font-medium text-emerald-800/90">Caixa projetado</div>
              <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900">
                {fmtMoneyBR(caixaImediatoCalc.cashProjectedInterCents)}
              </div>
              <div className="mt-2 text-xs leading-snug text-slate-600">
                saldos + a receber (vendas) + dívidas a receber − (a pagar funcionários + impostos)
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-gradient-to-br from-slate-50 to-white p-4 shadow-sm">
              <div className="text-xs font-medium text-slate-600">Caixa total (sem corte)</div>
              <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900">
                {fmtMoneyBR(calc.totalAfterPendingsCents)}
              </div>
              <div className="mt-2 text-xs leading-snug text-slate-600">
                milhas totais + pontos pendentes + saldos + a receber − dívidas − pendências
              </div>
            </div>
          </div>

          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Elegíveis no corte: LATAM {fmtInt(eligible.counts.latam)} • Smiles {fmtInt(eligible.counts.smiles)} •
            Livelo {fmtInt(eligible.counts.livelo)} • Esfera {fmtInt(eligible.counts.esfera)} • Iberia{" "}
            {fmtInt(eligible.counts.iberia)}
          </p>
        </div>
      </div>

      {/* Milheiro */}
      <div className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-100">
              <PieChart className="h-5 w-5" strokeWidth={2} aria-hidden />
            </div>
            <div>
              <div className="font-semibold tracking-tight text-slate-900">Valor do milheiro</div>
              <div className="text-xs text-slate-500">Taxa em R$ por 1.000 pontos</div>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              try {
                await salvarRates();
                alert("✅ Milheiros salvos!");
              } catch (e: unknown) {
                alert(getErrorMessage(e, "Erro ao salvar milheiros."));
              }
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800"
          >
            <Save className="h-4 w-4" strokeWidth={2} aria-hidden />
            Salvar milheiros
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="LATAM" value={rateLatam} onChange={setRateLatam} />
          <Input label="Smiles" value={rateSmiles} onChange={setRateSmiles} />
          <Input label="Livelo" value={rateLivelo} onChange={setRateLivelo} />
          <Input label="Esfera" value={rateEsfera} onChange={setRateEsfera} />
          <Input label="Iberia" value={rateIberia} onChange={setRateIberia} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              { label: "LATAM", mil: calc.milLatam, val: calc.vLatamCents, accent: "border-sky-100 bg-sky-50/30" },
              { label: "Smiles", mil: calc.milSmiles, val: calc.vSmilesCents, accent: "border-rose-100 bg-rose-50/30" },
              { label: "Livelo", mil: calc.milLivelo, val: calc.vLiveloCents, accent: "border-violet-100 bg-violet-50/30" },
              { label: "Esfera", mil: calc.milEsfera, val: calc.vEsferaCents, accent: "border-amber-100 bg-amber-50/30" },
              { label: "Iberia", mil: calc.milIberia, val: calc.vIberiaCents, accent: "border-red-100 bg-red-50/30" },
            ] as const
          ).map((row) => (
            <div
              key={row.label}
              className={cn(
                "rounded-xl border p-4 shadow-sm transition hover:shadow-md",
                row.accent
              )}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{row.label}</div>
              <div className="mt-2 text-sm leading-snug text-slate-800">
                Milheiros: <span className="font-bold tabular-nums">{fmtInt(row.mil)}</span>
                <span className="mx-1.5 text-slate-300">•</span>
                Valor:{" "}
                <span className="font-bold tabular-nums text-slate-900">{fmtMoneyBR(row.val)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-200/70 bg-slate-50/40 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="font-semibold tracking-tight text-slate-900">Caixa imediato (integrado)</div>
              <div className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">
                Entradas e saídas consolidadas em lista para leitura rápida.
              </div>
            </div>
            <button
              type="button"
              onClick={salvarSnapshotsHoje}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800"
            >
              <Save className="h-4 w-4" strokeWidth={2} aria-hidden />
              Salvar snapshot manual
            </button>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="text-sm font-semibold text-slate-900">Entradas</div>
                <div className="text-xs text-slate-600">
                  Total:{" "}
                  <span className="font-bold text-emerald-700 tabular-nums">
                    +{fmtMoneyBR(caixaImediatoCalc.totalGrossCents)}
                  </span>
                </div>
              </div>
              <div className="mt-1 divide-y divide-slate-100">
                <Line
                  label="Milhas elegíveis (valor estimado)"
                  value={`+${fmtMoneyBR(caixaImediatoCalc.milesValueEligibleCents)}`}
                  tone="plus"
                  hint={`milheiros inteiros • corte ${fmtInt(eligible.cutoff)}`}
                />
                <Line
                  label="Pontos pendentes (compras OPEN) — LATAM"
                  value={`+${fmtMoneyBR(caixaImediatoCalc.pendingLatamValueCents)}`}
                  tone="plus"
                  hint={`${fmtInt(pendingPurchaseLatamPoints)} pts • ${fmtInt(caixaImediatoCalc.pendingLatamMil)} milheiros • ${fmtInt(
                    pendingPurchaseLatamCount
                  )} compras`}
                />
                <Line
                  label="Pontos pendentes (compras OPEN) — Smiles"
                  value={`+${fmtMoneyBR(caixaImediatoCalc.pendingSmilesValueCents)}`}
                  tone="plus"
                  hint={`${fmtInt(pendingPurchaseSmilesPoints)} pts • ${fmtInt(caixaImediatoCalc.pendingSmilesMil)} milheiros • ${fmtInt(
                    pendingPurchaseSmilesCount
                  )} compras`}
                />
                <Line
                  label="Saldos"
                  value={`+${fmtMoneyBR(creditCardsTotalCents)}`}
                  tone="plus"
                  hint={`${fmtInt(creditCards.length)} saldo(s)`}
                />
                <Line label="A receber (Vendas)" value={`+${fmtMoneyBR(caixaImediatoCalc.receivableSalesCents)}`} tone="plus" />
                <Line
                  label="Dívidas a receber"
                  value={`+${fmtMoneyBR(caixaImediatoCalc.receivableDARcents)}`}
                  tone="plus"
                  hint="OPEN + PARTIAL"
                />
                <Line
                  label="Dívida do funcionário"
                  value={`+${fmtMoneyBR(caixaImediatoCalc.receivableEmployeeDebtCents)}`}
                  tone="plus"
                  hint="saldo em aberto"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="text-sm font-semibold text-slate-900">Saídas</div>
                <div className="text-xs text-slate-600">
                  Total:{" "}
                  <span className="font-bold text-rose-700 tabular-nums">
                    -{fmtMoneyBR(caixaImediatoCalc.outCents)}
                  </span>
                </div>
              </div>
              <div className="mt-1 divide-y divide-slate-100">
                <Line label="Dívidas em aberto" value={`-${fmtMoneyBR(debtsOpenCents)}`} tone="minus" hint="saldo OPEN" />
                <Line
                  label="Bloqueado (OPEN)"
                  value={`-${fmtMoneyBR(blockedTotals.valueBlockedCents)}`}
                  tone="minus"
                  hint={`${fmtInt(blockedTotals.openCount)} bloqueios`}
                />
                <Line
                  label="Comissões pendentes (cedentes)"
                  value={`-${fmtMoneyBR(pendingCedenteCommissionsCents)}`}
                  tone="minus"
                />
                <Line
                  label="A pagar (funcionários)"
                  value={`-${fmtMoneyBR(employeePayoutsPendingCents)}`}
                  tone="minus"
                />
                <Line label="Impostos pendentes" value={`-${fmtMoneyBR(taxesPendingCents)}`} tone="minus" />
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-800 p-5 text-white shadow-lg shadow-slate-900/20">
              <div className="text-xs font-medium text-white/70">Caixa imediato (referência)</div>
              <div className="mt-2 text-3xl font-bold tabular-nums tracking-tight">
                {fmtMoneyBR(caixaImediatoCalc.totalImmediateCents)}
              </div>
              <div className="mt-2 text-xs leading-snug text-white/65">
                entradas − (dívidas + bloqueios + pendências)
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="text-xs font-medium text-slate-600">Caixa total (sem corte)</div>
              <div className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-slate-900">
                {fmtMoneyBR(calc.totalAfterPendingsCents)}
              </div>
              <div className="mt-2 text-xs leading-snug text-slate-500">
                milhas totais + pontos pendentes + saldos + a receber − dívidas − pendências
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Histórico */}
      <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 ring-1 ring-slate-200/80">
              <History className="h-5 w-5" strokeWidth={2} aria-hidden />
            </div>
            <div>
              <div className="font-semibold tracking-tight text-slate-900">Histórico manual do caixa</div>
              <div className="text-xs text-slate-500">
                Últimos {Math.min(500, snapshotRows.length)} snapshots salvos manualmente
              </div>
            </div>
          </div>
          <Link
            href="/dashboard/resumo/analise-caixa"
            className="inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm font-semibold text-sky-900 shadow-sm transition hover:border-sky-300 hover:bg-sky-100"
          >
            <LineChart className="h-4 w-4" strokeWidth={2.2} aria-hidden />
            Analisar
          </Link>
        </div>

        {snapshotRows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center text-sm text-slate-600">
            Nenhum snapshot salvo ainda.
          </div>
        ) : (
          <div className="max-h-80 overflow-auto rounded-xl border border-slate-200/80 shadow-inner">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur-sm">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Data e hora
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Resumo (snapshot)
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Caixa imediato (snapshot)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {snapshotRows.map((row) => (
                  <tr key={row.momentKey} className="transition hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 text-slate-700">{dateTimeBR(row.capturedAt)}</td>
                    <td className="px-4 py-2.5 text-right font-medium tabular-nums text-slate-900">
                      {row.resumoTotalLiquidoCents == null ? "—" : fmtMoneyBR(row.resumoTotalLiquidoCents)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium tabular-nums text-slate-900">
                      {row.caixaImediatoTotalLiquidoCents == null
                        ? "—"
                        : fmtMoneyBR(row.caixaImediatoTotalLiquidoCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <span className="text-xs font-medium text-slate-500">Período do gráfico:</span>
          {([30, 60, 90, 180, 360] as SnapshotChartRange[]).map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => setSnapshotChartRange(range)}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                snapshotChartRange === range
                  ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              )}
            >
              {range} dias
            </button>
          ))}
        </div>

        <SnapshotEvolutionChart rows={snapshotRows} range={snapshotChartRange} />
      </div>
    </div>
  );
}
