"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Package,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  UserRound,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/cn";
import {
  computeLiveloCycleMonth,
  liveloCycleBadgeClass,
} from "@/lib/livelo-clube";
import { parseLatamClubEmail } from "@/lib/latam/parseClubEmail";
import {
  DEFAULT_CEDENTE_PAY_CENTS,
  DEFAULT_TARGET_MARKUP_CENTS,
  DEFAULT_CAIXA_VIAS_AEREAS_CENTS,
  defaultClubRenewalDay,
} from "@/lib/purchases/purchaseDefaults";

type LoyaltyProgram = "LATAM" | "SMILES" | "LIVELO" | "ESFERA" | "IBERIA";

type Cedente = {
  id: string;
  identificador: string;
  nomeCompleto: string;
  cpf: string;
  pontosLatam: number;
  pontosSmiles: number;
  pontosLivelo: number;
  pontosEsfera: number;
  pontosIberia: number;
  scoreMedia?: number;
};

type PurchaseStatus = "OPEN" | "DRAFT" | "READY" | "CLOSED" | "CANCELED";

type PurchaseItemType =
  | "CLUB"
  | "POINTS_BUY"
  | "TRANSFER"
  | "ADJUSTMENT"
  | "EXTRA_COST";

type TransferMode = "FULL_POINTS" | "POINTS_PLUS_CASH";

type PurchaseItem = {
  id?: string;
  type: PurchaseItemType;
  status?: "PENDING" | "RELEASED" | "CANCELED";
  title: string;
  details?: string;

  programFrom?: LoyaltyProgram | null;
  programTo?: LoyaltyProgram | null;

  pointsBase: number;
  bonusMode?: "PERCENT" | "TOTAL" | "" | null;
  bonusValue?: number | null;
  pointsFinal: number;

  transferMode?: TransferMode | null;
  pointsDebitedFromOrigin: number;

  amountCents: number;
};

type PurchaseDraft = {
  id: string;
  numero: string;
  status: PurchaseStatus;

  cedenteId: string;

  ciaProgram: LoyaltyProgram | null;
  ciaPointsTotal: number;

  cedentePayCents: number;
  remainingCostCents: number;
  vendorCommissionBps: number;
  targetMarkupCents: number;
  caixaViasAereasCents: number;

  subtotalCostCents: number;
  vendorCommissionCents: number;
  totalCostCents: number;

  costPerKiloCents: number;
  targetPerKiloCents: number;

  expectedLatamPoints: number | null;
  expectedSmilesPoints: number | null;
  expectedLiveloPoints: number | null;
  expectedEsferaPoints: number | null;
  expectedIberiaPoints: number | null;

  note: string | null;
  finalizedAt?: string | null;

  items: PurchaseItem[];
};

type ClubMeta = {
  program: LoyaltyProgram;
  tierK: number;
  priceCents: number;
  renewalDay: number;
  startDateISO: string;
  bonusPoints: number;
  clubSubscriptionId?: string;
  renewedThisCycle?: boolean;
};

type LiveloClubSub = {
  id: string;
  tierK: number;
  renewalDay: number;
  monthlyBonusPoints: number;
  subscribedAt: string;
  renewedThisCycle: boolean;
  status: "ACTIVE" | "PAUSED" | "CANCELED";
};

type ActivePurchaseSnapshot = {
  purchaseId: string;
  numero: string;
  pointsTotal: number;
  soldPoints: number;
  remainingPoints: number;
  purchaseTotalCents: number;
  salesPointsValueCents: number;
  avgMilheiroCents: number | null;
  estimatedRevenueCents: number;
  profitGapToZeroCents: number;
  projectedProfitCents: number | null;
};

type ActivePurchaseContextResponse = {
  ok: true;
  activePurchase: ActivePurchaseSnapshot | null;
  draftAvgMilheiroCents: number | null;
};

function fmtMoneyBR(cents: number) {
  const v = (cents || 0) / 100;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function normalizeScore(v: unknown) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(10, Math.round(n * 100) / 100));
}
function fmtScore(v: unknown) {
  return normalizeScore(v).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}
function scoreBadgeClass(v: unknown) {
  const s = normalizeScore(v);
  if (s >= 8) return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (s >= 6) return "border-amber-200 bg-amber-50 text-amber-700";
  if (s >= 4) return "border-orange-200 bg-orange-50 text-orange-700";
  return "border-rose-200 bg-rose-50 text-rose-700";
}
function clampInt(n: any) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.trunc(x);
}
function roundCents(n: number) {
  return Math.round(n);
}
function isoToday() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
function clampDay(n: any) {
  const x = clampInt(n);
  if (x <= 0) return 1;
  if (x > 31) return 31;
  return x;
}
function safeJsonParse<T>(s?: string | null): T | null {
  if (!s) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

function calcItemPointsFinal(item: PurchaseItem) {
  const base = clampInt(item.pointsBase);
  const mode = item.bonusMode || "";
  const val = item.bonusValue ?? 0;

  if (!mode) return base;

  if (mode === "PERCENT") {
    const pct = Math.max(0, clampInt(val));
    const bonus = Math.round((base * pct) / 100);
    return base + bonus;
  }

  if (mode === "TOTAL") {
    const total = Math.max(0, clampInt(val));
    return base + total;
  }

  return base;
}

function itemPointsToCia(d: PurchaseDraft) {
  const cia = d.ciaProgram;
  if (!cia) return 0;
  return (d.items ?? []).reduce((acc, it) => {
    if (it.programTo !== cia) return acc;
    return acc + clampInt(it.pointsFinal);
  }, 0);
}

function expectedCiaPoints(d: PurchaseDraft) {
  const cia = d.ciaProgram;
  if (cia === "LATAM") return clampInt(d.expectedLatamPoints ?? 0);
  if (cia === "SMILES") return clampInt(d.expectedSmilesPoints ?? 0);
  if (cia === "IBERIA") return clampInt(d.expectedIberiaPoints ?? 0);
  return 0;
}

function pointsForMilheiro(d: PurchaseDraft) {
  const itemPts = itemPointsToCia(d);
  if (clampInt(d.remainingCostCents) > 0) {
    const leftover = Math.max(0, expectedCiaPoints(d) - itemPts);
    return itemPts + leftover;
  }
  return itemPts;
}

function costFromPointsAndMilheiro(points: number, milheiroCents: number) {
  const pts = clampInt(points);
  const mil = clampInt(milheiroCents);
  if (pts <= 0 || mil <= 0) return 0;
  return Math.round((pts * mil) / 1000);
}

function computeTotals(d: PurchaseDraft) {
  const itemsArr = Array.isArray(d.items) ? d.items : [];
  const itemsCost = itemsArr.reduce(
    (acc, it) => acc + (it.amountCents || 0),
    0
  );

  const subtotal =
    itemsCost + (d.cedentePayCents || 0) + (d.remainingCostCents || 0);

  const vendor = roundCents(
    (subtotal * (d.vendorCommissionBps || 0)) / 10000
  );
  const caixa = Math.max(0, d.caixaViasAereasCents || 0);
  const total = subtotal + vendor + caixa;

  const pts = Math.max(0, pointsForMilheiro(d));
  const denom = pts / 1000;

  const costPerKilo = denom > 0 ? roundCents(total / denom) : 0;
  const markup = Math.max(0, d.targetMarkupCents || 0);
  const targetPerKilo = costPerKilo + markup;

  return {
    subtotalCostCents: subtotal,
    vendorCommissionCents: vendor,
    caixaViasAereasCents: caixa,
    totalCostCents: total,
    costPerKiloCents: costPerKilo,
    targetPerKiloCents: targetPerKilo,
  };
}

function computeProgramDeltas(items: PurchaseItem[]) {
  const out: Record<LoyaltyProgram, number> = {
    LATAM: 0,
    SMILES: 0,
    LIVELO: 0,
    ESFERA: 0,
    IBERIA: 0,
  };

  const arr = Array.isArray(items) ? items : [];
  for (const it of arr) {
    if (isAutoRemainingItem(it)) continue;
    if (it.programTo) out[it.programTo] += clampInt(it.pointsFinal);
    if (it.programFrom)
      out[it.programFrom] -= clampInt(it.pointsDebitedFromOrigin);
  }
  return out;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });

  const text = await res.text().catch(() => "");
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!res.ok || data?.ok === false) {
    console.error("API FAIL:", url, res.status, data);
    throw new Error(data?.error || `Erro ${res.status}`);
  }
  return data as T;
}

function norm(v?: string) {
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
function onlyDigits(v?: string) {
  return (v || "").replace(/\D+/g, "");
}

const PROGRAM_LABEL: Record<LoyaltyProgram, string> = {
  LATAM: "LATAM",
  SMILES: "Smiles",
  LIVELO: "Livelo",
  ESFERA: "Esfera",
  IBERIA: "Iberia",
};

const FIELD_LABEL =
  "text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const CONTROL_INPUT =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const CONTROL_INPUT_MONO = cn(CONTROL_INPUT, "font-mono tabular-nums");
/** Mesmo visual de CONTROL_INPUT_MONO, porém sem w-full (para usar em flex sem esmagar o vizinho). */
const CONTROL_INPUT_MONO_FLEX =
  "min-w-[7.5rem] flex-1 basis-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-mono tabular-nums text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
/** Select compacto (% / +Pts) — CONTROL_SELECT inclui w-full e quebra layout em flex quando cn não faz merge. */
const BONUS_MODE_SELECT_CLASS =
  "w-[6.25rem] shrink-0 self-stretch rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const CONTROL_SELECT =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const CONTROL_SELECT_SM =
  "w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const BTN_PRIMARY =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:pointer-events-none disabled:opacity-50";
const BTN_SECONDARY =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50";
const BTN_EMERALD =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:pointer-events-none disabled:opacity-50";
const BTN_GHOST =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50";
const SECTION =
  "relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50/60 shadow-sm shadow-slate-200/35";
const TABLE_HEAD = "bg-slate-50/90 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";

const CLUB_TIERS = [1, 2, 3, 5, 7, 10, 12, 15, 20];

function StepSection({
  step,
  title,
  hint,
  action,
  children,
}: {
  step: number;
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={`etapa-${step}`} className={cn(SECTION, "scroll-mt-4")}>
      <div className="p-4 sm:p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white shadow-sm"
              aria-hidden
            >
              {step}
            </span>
            <div className="min-w-0 pt-0.5">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">{title}</h2>
              {hint ? (
                <p className="mt-1 text-xs leading-relaxed text-slate-500">{hint}</p>
              ) : null}
            </div>
          </div>
          {action ? <div className="shrink-0 flex flex-wrap gap-2">{action}</div> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

function normalizeItem(it: any): PurchaseItem {
  return {
    id: it?.id ?? undefined,
    type: (it?.type || "TRANSFER") as PurchaseItemType,
    status: it?.status || undefined,
    title: String(it?.title || ""),
    details: it?.details ? String(it.details) : "",

    programFrom: (it?.programFrom ?? null) as any,
    programTo: (it?.programTo ?? null) as any,

    pointsBase: clampInt(it?.pointsBase),
    bonusMode: (it?.bonusMode ?? "") as any,
    bonusValue:
      it?.bonusValue === null || it?.bonusValue === undefined
        ? 0
        : clampInt(it?.bonusValue),
    pointsFinal: clampInt(it?.pointsFinal),

    transferMode: (it?.transferMode ?? null) as any,
    pointsDebitedFromOrigin: clampInt(it?.pointsDebitedFromOrigin),

    amountCents: clampInt(it?.amountCents),
  };
}

function stripAutoRemainingItems(items: PurchaseItem[]) {
  let migratedCostCents = 0;
  const kept = items.filter((it) => {
    if (!isAutoRemainingItem(it)) return true;
    migratedCostCents += clampInt(it.amountCents);
    return false;
  });
  return { items: kept, migratedCostCents };
}

function normalizeDraft(raw: any, cedenteSel?: Cedente | null): PurchaseDraft {
  const rawItems = Array.isArray(raw?.items)
    ? raw.items
        .map(normalizeItem)
        .filter((it: PurchaseItem) => it.status !== "CANCELED")
    : [];
  const stripped = stripAutoRemainingItems(rawItems);
  const items = stripped.items;

  let remainingCostCents = clampInt(raw?.remainingCostCents ?? 0);
  if (remainingCostCents <= 0 && stripped.migratedCostCents > 0) {
    remainingCostCents = stripped.migratedCostCents;
  }

  const d: PurchaseDraft = {
    id: String(raw?.id || ""),
    numero: String(raw?.numero || ""),
    status: (raw?.status || "DRAFT") as PurchaseStatus,

    cedenteId: String(raw?.cedenteId || cedenteSel?.id || ""),

    ciaProgram: (raw?.ciaProgram ?? raw?.ciaAerea ?? null) as any,
    ciaPointsTotal: clampInt(raw?.ciaPointsTotal ?? raw?.pontosCiaTotal ?? 0),

    cedentePayCents: Math.max(
      0,
      clampInt(raw?.cedentePayCents ?? DEFAULT_CEDENTE_PAY_CENTS)
    ),
    remainingCostCents,
    vendorCommissionBps: clampInt(raw?.vendorCommissionBps ?? 100),
    targetMarkupCents: (() => {
      const rawMarkup = raw?.targetMarkupCents ?? raw?.metaMarkupCents;
      if (rawMarkup == null || rawMarkup === "") return DEFAULT_TARGET_MARKUP_CENTS;
      const n = clampInt(rawMarkup);
      return n < 0 ? DEFAULT_TARGET_MARKUP_CENTS : n;
    })(),
    caixaViasAereasCents: (() => {
      const rawCaixa = raw?.caixaViasAereasCents;
      if (rawCaixa == null || rawCaixa === "") return DEFAULT_CAIXA_VIAS_AEREAS_CENTS;
      const n = clampInt(rawCaixa);
      return n < 0 ? DEFAULT_CAIXA_VIAS_AEREAS_CENTS : n;
    })(),

    subtotalCostCents: clampInt(
      raw?.subtotalCostCents ?? raw?.subtotalCents ?? 0
    ),
    vendorCommissionCents: clampInt(
      raw?.vendorCommissionCents ?? raw?.comissaoCents ?? 0
    ),
    totalCostCents: clampInt(raw?.totalCostCents ?? raw?.totalCents ?? 0),

    costPerKiloCents: clampInt(
      raw?.costPerKiloCents ?? raw?.custoMilheiroCents ?? 0
    ),
    targetPerKiloCents: clampInt(
      raw?.targetPerKiloCents ?? raw?.metaMilheiroCents ?? 0
    ),

    expectedLatamPoints: raw?.expectedLatamPoints ?? raw?.saldoPrevistoLatam ?? null,
    expectedSmilesPoints:
      raw?.expectedSmilesPoints ?? raw?.saldoPrevistoSmiles ?? null,
    expectedLiveloPoints:
      raw?.expectedLiveloPoints ?? raw?.saldoPrevistoLivelo ?? null,
    expectedEsferaPoints:
      raw?.expectedEsferaPoints ?? raw?.saldoPrevistoEsfera ?? null,
    expectedIberiaPoints:
      raw?.expectedIberiaPoints ?? raw?.saldoPrevistoIberia ?? null,

    note: raw?.note ?? raw?.observacao ?? null,
    finalizedAt: raw?.finalizedAt ?? null,

    items,
  };

  // defaults pelo cedente (se tiver)
  if (cedenteSel) {
    if (d.expectedLatamPoints === null || d.expectedLatamPoints === undefined)
      d.expectedLatamPoints = cedenteSel.pontosLatam ?? 0;
    if (d.expectedSmilesPoints === null || d.expectedSmilesPoints === undefined)
      d.expectedSmilesPoints = cedenteSel.pontosSmiles ?? 0;
    if (d.expectedLiveloPoints === null || d.expectedLiveloPoints === undefined)
      d.expectedLiveloPoints = cedenteSel.pontosLivelo ?? 0;
    if (d.expectedEsferaPoints === null || d.expectedEsferaPoints === undefined)
      d.expectedEsferaPoints = cedenteSel.pontosEsfera ?? 0;
    if (d.expectedIberiaPoints === null || d.expectedIberiaPoints === undefined)
      d.expectedIberiaPoints = cedenteSel.pontosIberia ?? 0;
  }

  return d;
}

function remainingItemMeta(it: PurchaseItem) {
  return safeJsonParse<{
    autoRemaining?: boolean;
    sourcePurchaseId?: string;
    sourceNumero?: string;
    sourceKind?: "active_purchase" | "cedente_balance";
    cedenteBalanceProgram?: LoyaltyProgram;
  }>(it.details);
}

function cedenteBalanceForProgram(cedente: Cedente, program: LoyaltyProgram) {
  if (program === "LATAM") return clampInt(cedente.pontosLatam);
  if (program === "SMILES") return clampInt(cedente.pontosSmiles);
  if (program === "IBERIA") return clampInt(cedente.pontosIberia);
  return 0;
}

function isAutoRemainingItem(
  it: PurchaseItem,
  source?: { purchaseId?: string; cia?: LoyaltyProgram | null }
) {
  const meta = remainingItemMeta(it);
  if (meta?.autoRemaining) {
    if (meta.sourceKind === "cedente_balance" && meta.cedenteBalanceProgram) {
      return !source?.cia || meta.cedenteBalanceProgram === source.cia;
    }
    if (meta.sourcePurchaseId) {
      return !source?.purchaseId || meta.sourcePurchaseId === source.purchaseId;
    }
  }
  return /^Remanescente /i.test(it.title || "");
}

function balanceRemainingDismissKey(cia: LoyaltyProgram) {
  return `balance:${cia}`;
}

export default function NovaCompraClient({ purchaseId }: { purchaseId?: string }) {
  // ✅ pega /.../[id] quando existir (e mantém compatível com prop purchaseId)
  const router = useRouter();
  const params = useParams() as Record<string, string | string[] | undefined>;
  const routeIdRaw = params?.id;
  const routeId = Array.isArray(routeIdRaw) ? routeIdRaw[0] : routeIdRaw;
  const purchaseIdFinal = purchaseId || routeId;
  const searchParams = useSearchParams();
  const alertPrefillRan = useRef(false);

  const [query, setQuery] = useState("");
  const [allCedentes, setAllCedentes] = useState<Cedente[]>([]);
  const [cedenteSel, setCedenteSel] = useState<Cedente | null>(null);
  const [loadingCed, setLoadingCed] = useState(false);
  const [alertPrefillNote, setAlertPrefillNote] = useState<string | null>(null);

  const [draft, setDraft] = useState<PurchaseDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<number | null>(null);

  const [itemsAllowManualFinal, setItemsAllowManualFinal] = useState<
    Record<string, boolean>
  >({});
  const [expectedAuto, setExpectedAuto] = useState<
    Record<LoyaltyProgram, boolean>
  >({
    LATAM: true,
    SMILES: true,
    LIVELO: true,
    ESFERA: true,
    IBERIA: true,
  });

  const [liveloClubSub, setLiveloClubSub] = useState<LiveloClubSub | null>(null);
  const [liveloClubLoading, setLiveloClubLoading] = useState(false);
  const [clubRenewSavingId, setClubRenewSavingId] = useState<string | null>(null);

  const [defaultVendorBps, setDefaultVendorBps] = useState(100);
  const [activeContext, setActiveContext] = useState<ActivePurchaseContextResponse | null>(null);
  const [activeContextLoading, setActiveContextLoading] = useState(false);
  const [suggestedRemainingCostCents, setSuggestedRemainingCostCents] = useState(0);
  const [suggestedMilheiroCents, setSuggestedMilheiroCents] = useState(0);
  const [cancelingActiveId, setCancelingActiveId] = useState<string | null>(null);
  const [remainingDismissedIds, setRemainingDismissedIds] = useState<Set<string>>(() => new Set());
  const lastAutoRemainingKey = useRef("");
  const remainingCostTouchedRef = useRef(false);
  const milheiroTouchedRef = useRef(false);

  // ===== comissão vendedor padrão (settings)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const out = await api<{ ok: true; data: { vendorCommissionBps: number } }>(
          "/api/settings/purchase-defaults"
        );
        if (!alive) return;
        const bps = clampInt(out?.data?.vendorCommissionBps ?? 100) || 100;
        setDefaultVendorBps(bps);
      } catch {
        if (!alive) return;
        setDefaultVendorBps(100);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const isReleased = draft?.status === "CLOSED";
  const isFinalized = !!draft?.finalizedAt;
  const itemsLocked =
    isFinalized || draft?.status === "CANCELED" || !draft;

  const [baselineDeltas, setBaselineDeltas] = useState<Record<
    LoyaltyProgram,
    number
  > | null>(null);

  const totals = useMemo(() => {
    if (!draft) return null;
    return computeTotals(draft);
  }, [draft]);

  // ===== sincroniza comissão do rascunho com o padrão global
  useEffect(() => {
    if (!draft || isReleased) return;
    if (draft.vendorCommissionBps === defaultVendorBps) return;
    const next = normalizeDraft({ ...draft, vendorCommissionBps: defaultVendorBps }, cedenteSel);
    const t = computeTotals(next);
    const merged = { ...next, ...t };
    setDraft(merged);
    scheduleAutosave(merged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultVendorBps, draft?.id, isReleased]);

  // ===== load compra existente (modo edição)
  useEffect(() => {
    if (!purchaseIdFinal) return;

    (async () => {
      try {
        setSaving(true);

        const out = await api<{ compra: any; cedente: Cedente }>(
          `/api/compras/${purchaseIdFinal}`
        );

        setCedenteSel(out.cedente);

        const p = normalizeDraft(out.compra, out.cedente);
        const totals = computeTotals(p);

        setDraft({ ...p, ...totals });
        setBaselineDeltas(
          p.status === "CLOSED" ? computeProgramDeltas(p.items ?? []) : null
        );

        if (p.remainingCostCents > 0) {
          setSuggestedRemainingCostCents(p.remainingCostCents);
          remainingCostTouchedRef.current = true;
        }
      } catch (e: any) {
        setError(e?.message || "Falha ao carregar compra.");
      } finally {
        setSaving(false);
      }
    })();
  }, [purchaseIdFinal]);

  // ===== clube Livelo do cedente (bônus mensal + ciclo)
  useEffect(() => {
    if (!cedenteSel?.id) {
      setLiveloClubSub(null);
      return;
    }

    let alive = true;

    (async () => {
      setLiveloClubLoading(true);
      try {
        const out = await api<{ ok: true; items: LiveloClubSub[] }>(
          `/api/clubes?cedenteId=${encodeURIComponent(cedenteSel.id)}&program=LIVELO`
        );
        if (!alive) return;

        const rows = Array.isArray(out?.items) ? out.items : [];
        const active =
          rows.find((r) => r.status === "ACTIVE") ||
          rows.find((r) => r.status === "PAUSED") ||
          rows[0] ||
          null;

        setLiveloClubSub(active);
      } catch {
        if (!alive) return;
        setLiveloClubSub(null);
      } finally {
        if (alive) setLiveloClubLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [cedenteSel?.id]);

  // ===== load cedentes
  useEffect(() => {
    let alive = true;

    const load = async () => {
      setLoadingCed(true);
      try {
        const out = await api<{ ok: true; data: Cedente[] }>(
          `/api/cedentes/approved`
        );
        if (!alive) return;
        setAllCedentes(Array.isArray(out?.data) ? out.data : []);
      } catch (e: any) {
        console.error("Falha ao carregar cedentes aprovados:", e);
        if (!alive) return;
        setAllCedentes([]);
      } finally {
        if (alive) setLoadingCed(false);
      }
    };

    load();
    return () => {
      alive = false;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, []);

  // ===== deep-link do alerta: cedente + e-mail do Clube LATAM → rascunho aberto
  useEffect(() => {
    if (purchaseIdFinal) return;
    if (alertPrefillRan.current) return;
    if (loadingCed || !allCedentes.length) return;

    const cedenteId = (searchParams.get("cedenteId") || "").trim();
    const emailId = (
      searchParams.get("emailId") ||
      searchParams.get("messageId") ||
      ""
    ).trim();
    const fromAlert = searchParams.get("fromAlert") === "1";
    const programRaw = (searchParams.get("program") || "").trim().toUpperCase();
    const program = (
      ["LATAM", "SMILES", "LIVELO", "ESFERA", "IBERIA"].includes(programRaw)
        ? programRaw
        : "LATAM"
    ) as LoyaltyProgram;

    // Só pré-preenche quando veio do botão de ação do alerta.
    if (!fromAlert || (!cedenteId && !emailId)) return;
    alertPrefillRan.current = true;

    let alive = true;

    (async () => {
      setError(null);
      setSaving(true);
      setAlertPrefillNote("Montando compra a partir do alerta…");

      try {
        let cedente =
          (cedenteId && allCedentes.find((c) => c.id === cedenteId)) || null;

        let emailText = "";
        let emailSubject = "";
        let emailCedenteId: string | null = null;

        if (emailId) {
          const res = await fetch(`/api/emails/${encodeURIComponent(emailId)}`, {
            cache: "no-store",
          });
          const json = await res.json().catch(() => null);
          if (res.ok && json?.ok && json.message) {
            emailText = String(json.message.text || "");
            emailSubject = String(json.message.subject || "");
            emailCedenteId = json.message.cedente?.id
              ? String(json.message.cedente.id)
              : null;
            if (!emailText && json.message.document) {
              emailText = String(json.message.document);
            }
          }
        }

        if (!cedente && emailCedenteId) {
          cedente = allCedentes.find((c) => c.id === emailCedenteId) || null;
        }

        if (!cedente) {
          throw new Error(
            "Cedente do alerta não encontrado na lista de aprovados."
          );
        }

        if (!alive) return;
        setCedenteSel(cedente);
        setQuery(cedente.nomeCompleto);

        const created = await api<{ ok: true; compra: any }>(`/api/compras`, {
          method: "POST",
          body: JSON.stringify({ cedenteId: cedente.id, ciaProgram: program }),
        });

        let p = normalizeDraft(created.compra, cedente);
        p = { ...p, ciaProgram: program };

        const clubExtract =
          program === "LATAM"
            ? parseLatamClubEmail(`${emailSubject}\n${emailText}`)
            : null;

        const noteParts: string[] = [];
        if (emailSubject) noteParts.push(`E-mail: ${emailSubject}`);
        if (clubExtract?.planName) noteParts.push(`Plano: ${clubExtract.planName}`);
        if (clubExtract?.cardMasked)
          noteParts.push(`Cartão: ${clubExtract.cardMasked}`);
        if (clubExtract?.discountMonths)
          noteParts.push(`Desconto por ${clubExtract.discountMonths} mês(es)`);
        if (emailId) noteParts.push(`msg:${emailId}`);

        if (clubExtract) {
          const tierK = clubExtract.tierK || 10;
          const priceCents =
            clubExtract.monthlyFeeCents ?? clubExtract.totalCents ?? 0;
          const startDateISO = clubExtract.acquisitionDateISO || isoToday();
          const renewalDay = defaultClubRenewalDay("LATAM");
          const bonusPoints = 0;

          const meta: ClubMeta = {
            program: "LATAM",
            tierK,
            priceCents,
            renewalDay: clampDay(renewalDay),
            startDateISO,
            bonusPoints,
          };

          const clubItem: PurchaseItem = {
            type: "CLUB",
            title: `Clube LATAM ${tierK}k${
              clubExtract.planName ? ` (${clubExtract.planName})` : ""
            }`,
            details: JSON.stringify(meta),
            programFrom: null,
            programTo: "LATAM",
            pointsBase: tierK * 1000,
            bonusMode: "TOTAL",
            bonusValue: bonusPoints,
            pointsFinal: tierK * 1000 + bonusPoints,
            transferMode: null,
            pointsDebitedFromOrigin: 0,
            amountCents: priceCents,
          };

          p = {
            ...p,
            items: [...(p.items || []), clubItem],
            note: noteParts.join(" · ") || p.note,
            expectedLatamPoints: tierK * 1000,
          };
        } else if (noteParts.length) {
          p = { ...p, note: noteParts.join(" · ") || p.note };
        }

        const totals = computeTotals(p);
        const merged = { ...p, ...totals };
        if (!alive) return;
        setDraft(merged);

        await api<{ ok: true }>(`/api/compras/${merged.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ciaProgram: merged.ciaProgram,
            ciaPointsTotal: merged.ciaPointsTotal,
            cedentePayCents: merged.cedentePayCents,
            remainingCostCents: merged.remainingCostCents,
            vendorCommissionBps: merged.vendorCommissionBps,
            targetMarkupCents: merged.targetMarkupCents,
            caixaViasAereasCents: merged.caixaViasAereasCents,
            note: merged.note,
            expectedLatamPoints: merged.expectedLatamPoints,
            expectedSmilesPoints: merged.expectedSmilesPoints,
            expectedLiveloPoints: merged.expectedLiveloPoints,
            expectedEsferaPoints: merged.expectedEsferaPoints,
            items: merged.items,
            subtotalCostCents: merged.subtotalCostCents,
            vendorCommissionCents: merged.vendorCommissionCents,
            totalCostCents: merged.totalCostCents,
            costPerKiloCents: merged.costPerKiloCents,
            targetPerKiloCents: merged.targetPerKiloCents,
          }),
        });

        setAlertPrefillNote(
          clubExtract
            ? `Rascunho aberto com clube LATAM ${clubExtract.tierK}k — revise e edite se precisar.`
            : "Rascunho aberto com o cedente do alerta — revise os itens."
        );
      } catch (e: any) {
        if (!alive) return;
        setAlertPrefillNote(null);
        setError(e?.message || "Falha ao pré-preencher a compra do alerta.");
        alertPrefillRan.current = false;
      } finally {
        if (alive) setSaving(false);
      }
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allCedentes, loadingCed, purchaseIdFinal, searchParams]);

  const cedentes = useMemo(() => {
    const s = norm(query);
    if (s.length < 2) return [];

    const dig = onlyDigits(query);

    return allCedentes
      .filter((c) => {
        const nome = norm(c.nomeCompleto);
        const ident = norm(c.identificador);
        const cpfDig = onlyDigits(c.cpf);

        if (dig.length >= 2) {
          return (
            cpfDig.includes(dig) ||
            onlyDigits(c.identificador).includes(dig) ||
            nome.includes(s) ||
            ident.includes(s)
          );
        }

        return nome.includes(s) || ident.includes(s) || cpfDig.includes(s);
      })
      .slice(0, 30);
  }, [allCedentes, query]);

  async function createDraft() {
    if (!cedenteSel) return;
    setError(null);
    setSaving(true);

    try {
      const out = await api<{ ok: true; compra: any }>(`/api/compras`, {
        method: "POST",
        body: JSON.stringify({ cedenteId: cedenteSel.id }),
      });

      const p = normalizeDraft(out.compra, cedenteSel);
      const totals = computeTotals(p);

      setDraft({ ...p, ...totals });
      setBaselineDeltas(null);
    } catch (e: any) {
      setError(e?.message || "Falha ao criar compra.");
    } finally {
      setSaving(false);
    }
  }

  function scheduleAutosave(next: PurchaseDraft) {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveDraft(next);
    }, 650);
  }

  async function saveDraft(nextDraft?: PurchaseDraft, silent?: boolean) {
    const d0 = nextDraft || draft;
    if (!d0) return;

    const d = normalizeDraft(d0, cedenteSel);
    if (d.status === "CANCELED" || d.finalizedAt) return;

    setError(null);
    if (!silent) setSaving(true);

    try {
      const totals = computeTotals(d);
      const payload = { ...d, ...totals };

      setDraft(payload);

      const saved = await api<{ ok: true; compra?: any; cedente?: Cedente }>(
        `/api/compras/${d.id}`,
        {
        method: "PATCH",
        body: JSON.stringify({
          ciaProgram: payload.ciaProgram,
          ciaPointsTotal: payload.ciaPointsTotal,

          cedentePayCents: payload.cedentePayCents,
          remainingCostCents: payload.remainingCostCents,
          vendorCommissionBps: payload.vendorCommissionBps,
          targetMarkupCents: payload.targetMarkupCents,
          caixaViasAereasCents: payload.caixaViasAereasCents,

          note: payload.note,

          expectedLatamPoints: payload.expectedLatamPoints,
          expectedSmilesPoints: payload.expectedSmilesPoints,
          expectedLiveloPoints: payload.expectedLiveloPoints,
          expectedEsferaPoints: payload.expectedEsferaPoints,

          items: payload.items,

          subtotalCostCents: payload.subtotalCostCents,
          vendorCommissionCents: payload.vendorCommissionCents,
          totalCostCents: payload.totalCostCents,
          costPerKiloCents: payload.costPerKiloCents,
          targetPerKiloCents: payload.targetPerKiloCents,
        }),
      });

      if (saved?.cedente) setCedenteSel(saved.cedente);
      if (payload.status === "CLOSED") {
        setBaselineDeltas(computeProgramDeltas(payload.items ?? []));
      }
    } catch (e: any) {
      setError(e?.message || "Falha ao salvar.");
    } finally {
      if (!silent) setSaving(false);
    }
  }

  async function releasePurchase() {
    if (!draft) return;
    setError(null);
    setSaving(true);

    try {
      await saveDraft(draft, true);

      const deltas = computeProgramDeltas(draft.items ?? []);
      const latam = Math.max(
        clampInt(draft.expectedLatamPoints),
        clampInt(cedenteSel?.pontosLatam) + deltas.LATAM
      );
      const smiles = Math.max(
        clampInt(draft.expectedSmilesPoints),
        clampInt(cedenteSel?.pontosSmiles) + deltas.SMILES
      );
      const livelo = Math.max(
        clampInt(draft.expectedLiveloPoints),
        clampInt(cedenteSel?.pontosLivelo) + deltas.LIVELO
      );
      const esfera = Math.max(
        clampInt(draft.expectedEsferaPoints),
        clampInt(cedenteSel?.pontosEsfera) + deltas.ESFERA
      );
      const iberia = Math.max(
        clampInt(draft.expectedIberiaPoints),
        clampInt(cedenteSel?.pontosIberia) + deltas.IBERIA
      );

      const out = await api<{ ok: true; compra: any }>(
        `/api/compras/${draft.id}/liberar`,
        {
          method: "POST",
          body: JSON.stringify({
            saldosAplicados: { latam, smiles, livelo, esfera, iberia },
          }),
        }
      );

      const p2 = normalizeDraft(out.compra, cedenteSel);
      const totals2 = computeTotals(p2);

      setDraft({ ...p2, ...totals2 });
    } catch (e: any) {
      setError(e?.message || "Falha ao liberar.");
    } finally {
      setSaving(false);
    }
  }

  async function reopenPurchase() {
    if (!draft || draft.status !== "CLOSED") return;
    const okConfirm = window.confirm(
      "Voltar esta compra para OPEN?\n\nOs pontos desta compra saem do saldo do cedente, a comissão pendente é cancelada e os clubes gerados por ela são removidos. Depois é só liberar de novo."
    );
    if (!okConfirm) return;
    setError(null);
    setSaving(true);
    try {
      const out = await api<{ ok: true; compra: any }>(`/api/compras/${draft.id}/reabrir`, {
        method: "POST",
      });
      const ced = out.compra?.cedente || cedenteSel;
      if (out.compra?.cedente) setCedenteSel(out.compra.cedente);
      const p2 = normalizeDraft(out.compra, ced);
      setDraft({ ...p2, ...computeTotals(p2) });
      setBaselineDeltas(null);
    } catch (e: any) {
      setError(e?.message || "Falha ao voltar para OPEN.");
    } finally {
      setSaving(false);
    }
  }

  function updateDraft(patch: Partial<PurchaseDraft>) {
    if (!draft) return;
    const next = normalizeDraft({ ...draft, ...patch }, cedenteSel);
    const t = computeTotals(next);
    const merged = { ...next, ...t };
    setDraft(merged);
    scheduleAutosave(merged);
  }

  const clubItems = useMemo(() => {
    if (!draft) return [];
    const arr = Array.isArray(draft.items) ? draft.items : [];
    return arr.filter((i) => i.type === "CLUB");
  }, [draft]);

  const otherItems = useMemo(() => {
    if (!draft) return [];
    const arr = Array.isArray(draft.items) ? draft.items : [];
    return arr.filter((i) => i.type !== "CLUB" && !isAutoRemainingItem(i));
  }, [draft]);

  function makeKey(it: PurchaseItem, idx: number) {
    return it.id || `idx_${idx}`;
  }

  function addTransferItem() {
    if (!draft) return;

    const nextItem: PurchaseItem = {
      type: "TRANSFER",
      title: "Transferência",
      details: "",
      programFrom: "LIVELO",
      programTo: "SMILES",
      pointsBase: 0,
      bonusMode: "PERCENT",
      bonusValue: 0,
      pointsFinal: 0,
      transferMode: "FULL_POINTS",
      pointsDebitedFromOrigin: 0,
      amountCents: 0,
    };

    updateDraft({ items: [...(draft.items ?? []), nextItem] });
  }

  function liveloMetaDefaults(): Partial<ClubMeta> {
    if (!liveloClubSub) return {};
    return {
      tierK: liveloClubSub.tierK || 10,
      renewalDay: liveloClubSub.renewalDay || new Date().getDate(),
      startDateISO: String(liveloClubSub.subscribedAt || "").slice(0, 10) || isoToday(),
      bonusPoints: Math.max(0, clampInt(liveloClubSub.monthlyBonusPoints || 0)),
      clubSubscriptionId: liveloClubSub.id,
      renewedThisCycle: Boolean(liveloClubSub.renewedThisCycle),
    };
  }

  async function toggleClubRenewed(clubSubscriptionId: string, renewed: boolean) {
    if (!clubSubscriptionId) return;
    setClubRenewSavingId(clubSubscriptionId);
    try {
      const res = await fetch("/api/contas-selecionadas/livelo/bonus-clube", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: clubSubscriptionId, renewedThisCycle: renewed }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Falha ao marcar renovação.");
      }

      setLiveloClubSub((prev) =>
        prev && prev.id === clubSubscriptionId
          ? { ...prev, renewedThisCycle: renewed }
          : prev
      );

      if (!draft) return;
      const items = [...(draft.items ?? [])];
      let changed = false;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.type !== "CLUB") continue;
        const meta = safeJsonParse<ClubMeta>(it.details);
        if (!meta || meta.clubSubscriptionId !== clubSubscriptionId) continue;
        items[i] = {
          ...it,
          details: JSON.stringify({ ...meta, renewedThisCycle: renewed }),
        };
        changed = true;
      }

      if (changed) updateDraft({ items });
    } catch (e: any) {
      setError(e?.message || "Falha ao marcar renovação do clube.");
    } finally {
      setClubRenewSavingId(null);
    }
  }

  function addClub() {
    if (!draft) return;

    const program = (draft.ciaProgram || "LIVELO") as LoyaltyProgram;
    const liveloDefaults = program === "LIVELO" ? liveloMetaDefaults() : {};

    const meta: ClubMeta = {
      program,
      tierK: 10,
      priceCents: 0,
      renewalDay: defaultClubRenewalDay(program),
      startDateISO: isoToday(),
      bonusPoints: 0,
      ...liveloDefaults,
    };

    const bonusPoints = Math.max(0, clampInt(meta.bonusPoints));

    const item: PurchaseItem = {
      type: "CLUB",
      title: `Clube ${PROGRAM_LABEL[meta.program]} ${meta.tierK}k`,
      details: JSON.stringify(meta),
      programFrom: null,
      programTo: meta.program,
      pointsBase: meta.tierK * 1000,
      bonusMode: "TOTAL",
      bonusValue: bonusPoints,
      pointsFinal: meta.tierK * 1000 + bonusPoints,
      transferMode: null,
      pointsDebitedFromOrigin: 0,
      amountCents: meta.priceCents,
    };

    updateDraft({ items: [...(draft.items ?? []), item] });
  }

  function updateItem(realIdx: number, patch: Partial<PurchaseItem>) {
    if (!draft) return;

    const items = [...(draft.items ?? [])];
    const cur = items[realIdx] || normalizeItem({});
    const merged: PurchaseItem = normalizeItem({ ...cur, ...patch });

    const canAuto =
      merged.type === "TRANSFER" ||
      merged.type === "POINTS_BUY" ||
      merged.type === "ADJUSTMENT" ||
      merged.type === "CLUB";

    const key = merged.id || `idx_${realIdx}`;
    const allowManual = !!itemsAllowManualFinal[key];

    if (canAuto && !allowManual) {
      merged.pointsFinal = calcItemPointsFinal(merged);
    }

    if (merged.type === "CLUB") {
      const meta = safeJsonParse<ClubMeta>(merged.details) || null;
      if (meta) {
        const bonusPoints = Math.max(0, clampInt(meta.bonusPoints ?? 0));
        const pointsBase = Math.max(0, clampInt(meta.tierK) * 1000);
        merged.title = `Clube ${PROGRAM_LABEL[meta.program]} ${meta.tierK}k`;
        merged.programTo = meta.program;
        merged.pointsBase = pointsBase;
        merged.bonusMode = "TOTAL";
        merged.bonusValue = bonusPoints;
        merged.pointsFinal = allowManual
          ? merged.pointsFinal
          : calcItemPointsFinal({
              ...merged,
              pointsBase,
              bonusMode: "TOTAL",
              bonusValue: bonusPoints,
            });
        merged.amountCents = meta.priceCents;
      }
    }

    items[realIdx] = merged;
    updateDraft({ items });
  }

  // ===== contexto de ID ativo ao escolher CIA (etapa 5)
  useEffect(() => {
    if (!draft || !cedenteSel?.id || !draft.ciaProgram || isReleased) {
      setActiveContext(null);
      return;
    }

    const program = draft.ciaProgram;
    if (program !== "LATAM" && program !== "SMILES") {
      setActiveContext(null);
      return;
    }

    let alive = true;
    const draftItems = (draft.items ?? []).map((it) => ({
      type: it.type,
      programTo: it.programTo,
      pointsFinal: it.pointsFinal,
      amountCents: it.amountCents,
    }));

    const qs = new URLSearchParams({
      cedenteId: cedenteSel.id,
      program,
      draftItems: JSON.stringify(draftItems),
    });
    if (draft.id) qs.set("excludePurchaseId", draft.id);

    (async () => {
      setActiveContextLoading(true);
      try {
        const out = await api<ActivePurchaseContextResponse>(
          `/api/compras/ativa-context?${qs.toString()}`
        );
        if (!alive) return;
        setActiveContext(out);

        const active = out.activePurchase;
        if (active && !remainingCostTouchedRef.current) {
          setSuggestedRemainingCostCents(clampInt(active.profitGapToZeroCents));
        }
      } catch {
        if (!alive) return;
        setActiveContext(null);
      } finally {
        if (alive) setActiveContextLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [
    cedenteSel?.id,
    draft?.id,
    draft?.ciaProgram,
    draft?.items,
    isReleased,
  ]);

  // Sincroniza custo do remanescente no subtotal (sem item duplicado na etapa 4)
  useEffect(() => {
    if (!draft || isReleased || !cedenteSel) return;

    const cia = draft.ciaProgram;
    if (cia !== "LATAM" && cia !== "SMILES") return;

    const active = activeContext?.activePurchase;
    const pts = cedenteBalanceForProgram(cedenteSel, cia);

    let dismissed = false;
    if (active) dismissed = remainingDismissedIds.has(active.purchaseId);
    else dismissed = remainingDismissedIds.has(balanceRemainingDismissKey(cia));

    const targetCost =
      pts <= 0 || dismissed || !!active
        ? 0
        : clampInt(suggestedRemainingCostCents);

    const stripped = stripAutoRemainingItems(draft.items ?? []);
    const itemsChanged = stripped.items.length !== (draft.items ?? []).length;
    const costChanged = clampInt(draft.remainingCostCents) !== targetCost;

    if (!itemsChanged && !costChanged) return;

    const patch: Partial<PurchaseDraft> = { remainingCostCents: targetCost };
    if (itemsChanged) patch.items = stripped.items;

    lastAutoRemainingKey.current = `${cia}:${targetCost}:${pts}`;
    updateDraft(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeContext,
    cedenteSel?.pontosLatam,
    cedenteSel?.pontosSmiles,
    draft?.ciaProgram,
    draft?.id,
    draft?.items,
    draft?.remainingCostCents,
    isReleased,
    remainingDismissedIds,
    suggestedRemainingCostCents,
    suggestedMilheiroCents,
  ]);

  useEffect(() => {
    setRemainingDismissedIds(new Set());
    lastAutoRemainingKey.current = "";
    remainingCostTouchedRef.current = false;
    milheiroTouchedRef.current = false;
  }, [draft?.ciaProgram]);

  // Milheiro sugerido (saldo atual sem ID ativo) = média dos itens desta compra
  useEffect(() => {
    if (milheiroTouchedRef.current || activeContext?.activePurchase) return;
    const draftMil = clampInt(activeContext?.draftAvgMilheiroCents);
    if (draftMil > 0) setSuggestedMilheiroCents(draftMil);
  }, [activeContext?.draftAvgMilheiroCents, activeContext?.activePurchase]);

  // Custo sugerido: ID ativo → gap lucro zero; saldo atual → pts × milheiro
  useEffect(() => {
    if (remainingCostTouchedRef.current) return;

    const active = activeContext?.activePurchase;
    if (active) {
      setSuggestedRemainingCostCents(clampInt(active.profitGapToZeroCents));
      return;
    }

    const cia = draft?.ciaProgram;
    if (!cedenteSel || (cia !== "LATAM" && cia !== "SMILES")) {
      setSuggestedRemainingCostCents(0);
      return;
    }

    const pts = cedenteBalanceForProgram(cedenteSel, cia);
    const mil =
      clampInt(suggestedMilheiroCents) || clampInt(activeContext?.draftAvgMilheiroCents);
    setSuggestedRemainingCostCents(
      pts > 0 && mil > 0 ? costFromPointsAndMilheiro(pts, mil) : 0
    );
  }, [
    activeContext?.activePurchase?.purchaseId,
    activeContext?.activePurchase?.profitGapToZeroCents,
    activeContext?.draftAvgMilheiroCents,
    cedenteSel?.pontosLatam,
    cedenteSel?.pontosSmiles,
    draft?.ciaProgram,
    suggestedMilheiroCents,
  ]);

  const remanescentePreview = useMemo(() => {
    const active = activeContext?.activePurchase;
    const cia = draft?.ciaProgram;
    const remaining =
      cedenteSel && (cia === "LATAM" || cia === "SMILES")
        ? cedenteBalanceForProgram(cedenteSel, cia)
        : 0;
    const mode = active && remaining > 0 ? "active" : remaining > 0 ? "balance" : "none";
    const mil =
      clampInt(suggestedMilheiroCents) || clampInt(activeContext?.draftAvgMilheiroCents);
    const profitGap = clampInt(active?.profitGapToZeroCents);
    const cost = clampInt(suggestedRemainingCostCents);
    const idRemaining = clampInt(active?.remainingPoints);
    return {
      remaining,
      cost,
      profitGap,
      mil,
      mode,
      activeNumero: active?.numero ?? null,
      idRemaining,
      balanceMismatch:
        !!active && idRemaining > 0 && remaining > 0 && idRemaining !== remaining,
    };
  }, [activeContext, cedenteSel, draft?.ciaProgram, suggestedMilheiroCents, suggestedRemainingCostCents]);

  async function cancelActivePurchaseWithoutImpact(purchaseId: string) {
    const ok = window.confirm(
      "Cancelar sem impacto? O ID anterior será arquivado e não aparecerá mais na fila de vendas."
    );
    if (!ok) return;

    setCancelingActiveId(purchaseId);
    setError(null);
    try {
      await api<{ ok: true }>(`/api/vendas/compras-a-finalizar/${purchaseId}/cancelar`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setActiveContext((prev) =>
        prev ? { ...prev, activePurchase: null } : prev
      );
      if (draft) {
        const items = (draft.items ?? []).filter((it) => {
          const meta = remainingItemMeta(it);
          return meta?.sourcePurchaseId !== purchaseId;
        });
        if (items.length !== (draft.items ?? []).length) {
          updateDraft({ items });
        }
      }
      lastAutoRemainingKey.current = "";
    } catch (e: any) {
      setError(e?.message || "Falha ao cancelar ID anterior.");
    } finally {
      setCancelingActiveId(null);
    }
  }

  function removeItemByIndex(realIdx: number) {
    if (!draft) return;
    const items = [...(draft.items ?? [])];
    items.splice(realIdx, 1);
    updateDraft({ items });
  }

  // Auto: CIA base segue o destino dos itens (LATAM/Smiles/Iberia) — não precisa escolher duas vezes
  useEffect(() => {
    if (!draft || isReleased || itemsLocked) return;
    const airlines: LoyaltyProgram[] = ["LATAM", "SMILES", "IBERIA"] as LoyaltyProgram[];
    const byCia = new Map<LoyaltyProgram, number>();
    for (const it of draft.items ?? []) {
      const to = it.programTo as LoyaltyProgram | null | undefined;
      if (!to || !airlines.includes(to)) continue;
      byCia.set(to, (byCia.get(to) || 0) + Math.max(1, it.pointsFinal || 0));
    }
    if (!byCia.size) return;
    if (draft.ciaProgram && byCia.has(draft.ciaProgram)) return;
    const top = [...byCia.entries()].sort((a, b) => b[1] - a[1])[0][0];
    if (top !== draft.ciaProgram) updateDraft({ ciaProgram: top });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.items, draft?.ciaProgram, isReleased, itemsLocked]);

  // Auto: ciaPointsTotal = soma itens programTo=CIA
  useEffect(() => {
    if (!draft || !draft.ciaProgram || itemsLocked) return;

    const itemsArr = Array.isArray(draft.items) ? draft.items : [];
    const sum = itemsArr
      .filter((it) => it.programTo === draft.ciaProgram)
      .reduce((acc, it) => acc + (it.pointsFinal || 0), 0);

    if (sum !== (draft.ciaPointsTotal || 0)) updateDraft({ ciaPointsTotal: sum });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.ciaProgram, draft?.items, itemsLocked]);

  const computedExpected = useMemo(() => {
    if (!cedenteSel || !draft) return null;

    const deltas = computeProgramDeltas(draft.items ?? []);
    const base = baselineDeltas;
    const extra = base
      ? {
          LATAM: deltas.LATAM - base.LATAM,
          SMILES: deltas.SMILES - base.SMILES,
          LIVELO: deltas.LIVELO - base.LIVELO,
          ESFERA: deltas.ESFERA - base.ESFERA,
          IBERIA: deltas.IBERIA - base.IBERIA,
        }
      : deltas;

    return {
      LATAM: (cedenteSel.pontosLatam || 0) + extra.LATAM,
      SMILES: (cedenteSel.pontosSmiles || 0) + extra.SMILES,
      LIVELO: (cedenteSel.pontosLivelo || 0) + extra.LIVELO,
      ESFERA: (cedenteSel.pontosEsfera || 0) + extra.ESFERA,
      IBERIA: (cedenteSel.pontosIberia || 0) + extra.IBERIA,
      deltas: extra,
    };
  }, [cedenteSel, draft, baselineDeltas]);

  useEffect(() => {
    if (!draft || !cedenteSel || !computedExpected || itemsLocked) return;

    const patch: Partial<PurchaseDraft> = {};

    if (expectedAuto.LATAM) patch.expectedLatamPoints = computedExpected.LATAM;
    if (expectedAuto.SMILES) patch.expectedSmilesPoints = computedExpected.SMILES;
    if (expectedAuto.LIVELO) patch.expectedLiveloPoints = computedExpected.LIVELO;
    if (expectedAuto.ESFERA) patch.expectedEsferaPoints = computedExpected.ESFERA;
    if (expectedAuto.IBERIA) patch.expectedIberiaPoints = computedExpected.IBERIA;

    const changed =
      (expectedAuto.LATAM &&
        draft.expectedLatamPoints !== patch.expectedLatamPoints) ||
      (expectedAuto.SMILES &&
        draft.expectedSmilesPoints !== patch.expectedSmilesPoints) ||
      (expectedAuto.LIVELO &&
        draft.expectedLiveloPoints !== patch.expectedLiveloPoints) ||
      (expectedAuto.ESFERA &&
        draft.expectedEsferaPoints !== patch.expectedEsferaPoints) ||
      (expectedAuto.IBERIA &&
        draft.expectedIberiaPoints !== patch.expectedIberiaPoints);

    if (changed) updateDraft(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computedExpected, expectedAuto, itemsLocked]);

  return (
    <div className="mx-auto max-w-[1800px] space-y-5 p-4 pb-10 sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 shadow-sm">
            <Receipt className="h-3.5 w-3.5 text-slate-400" strokeWidth={2} aria-hidden />
            Gestão de pontos
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {draft ? `Compra ${draft.numero}` : "Nova compra"}
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">
              Crie a compra em rascunho com autosave. Os saldos do cedente só mudam ao{" "}
              <span className="font-semibold text-slate-800">liberar</span>.
            </p>
            {alertPrefillNote ? (
              <div className="mt-3 max-w-2xl rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {alertPrefillNote}
              </div>
            ) : null}
          </div>

          {draft && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-sm">
                <span className="text-slate-500">Compra</span>
                <span className="font-mono text-slate-900">{draft.numero}</span>
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                  draft.status === "CLOSED"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-slate-50 text-slate-700"
                )}
              >
                Status{" "}
                <span className="font-mono">
                  {draft.status === "CLOSED" ? "LIBERADA" : draft.status}
                </span>
                {draft.status === "CLOSED" && !draft.finalizedAt ? (
                  <span className="font-normal">· pode adicionar itens</span>
                ) : null}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-sm">
                {saving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-hidden />
                    Salvando…
                  </>
                ) : (
                  "Autosave ativo"
                )}
              </span>
            </div>
          )}
        </div>

        {draft && (
          <DraftActions
            draft={draft}
            saving={saving}
            isReleased={!!isReleased}
            itemsLocked={itemsLocked}
            onSave={() => void saveDraft(draft)}
            onRelease={releasePurchase}
            onReopen={reopenPurchase}
          />
        )}
      </div>

      {error && (
        <div
          className="flex gap-3 rounded-2xl border border-rose-200/90 bg-rose-50/90 p-4 text-sm text-rose-800 shadow-sm"
          role="alert"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-rose-500" strokeWidth={2} aria-hidden />
          <p className="min-w-0 leading-relaxed">{error}</p>
        </div>
      )}

      {isReleased && !isFinalized ? (
        <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/80 p-4 text-sm text-emerald-950">
          <p className="font-semibold">Esta compra já foi liberada</p>
          <p className="mt-1 text-xs leading-relaxed text-emerald-900/90">
            Adicione transferências, clubes ou compras de pontos neste mesmo ID. O milheiro
            recalcula com todos os itens da compra e o saldo do cedente acompanha os novos
            pontos.
          </p>
        </div>
      ) : null}

      {draft ? (
        <nav
          aria-label="Etapas da compra"
          className="flex gap-2 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm"
        >
          {[
            { n: 1, label: "Cedente", done: true },
            { n: 2, label: "Configuração", done: true },
            { n: 3, label: `Clubes${clubItems.length ? ` (${clubItems.length})` : ""}`, done: clubItems.length > 0 },
            { n: 4, label: `Itens${otherItems.length ? ` (${otherItems.length})` : ""}`, done: otherItems.length > 0 },
            { n: 5, label: draft.ciaProgram ? `Saldo · ${draft.ciaProgram}` : "Saldo e CIA", done: Boolean(draft.ciaProgram) },
          ].map((st) => (
            <a
              key={st.n}
              href={`#etapa-${st.n}`}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              {st.done ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
              ) : (
                <span className="flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-[10px] font-bold text-slate-500">
                  {st.n}
                </span>
              )}
              {st.label}
            </a>
          ))}
        </nav>
      ) : null}

      <div className={cn("grid gap-5", draft && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
      <div className="min-w-0 space-y-5">
      <StepSection
        step={1}
        title="Cedente"
        hint={draft ? undefined : "Busque por nome, CPF ou identificador. Depois gere o rascunho com ID único."}
      >
        {draft && cedenteSel ? (
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <UserRound className="h-4 w-4 text-slate-400" aria-hidden />
                <span className="font-semibold text-slate-900">{cedenteSel.nomeCompleto}</span>
                <span
                  className={cn(
                    "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium",
                    scoreBadgeClass(cedenteSel.scoreMedia)
                  )}
                >
                  Score {fmtScore(cedenteSel.scoreMedia)}/10
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                CPF {cedenteSel.cpf} · {cedenteSel.identificador}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["LATAM", cedenteSel.pontosLatam],
                  ["Smiles", cedenteSel.pontosSmiles],
                  ["Livelo", cedenteSel.pontosLivelo],
                  ["Esfera", cedenteSel.pontosEsfera],
                  ["Iberia", cedenteSel.pontosIberia],
                ] as const
              ).map(([label, pts]) => (
                <span
                  key={label}
                  className={cn(
                    "rounded-lg border px-2 py-1 text-xs tabular-nums",
                    pts > 0 ? "border-slate-200 bg-slate-50 text-slate-800" : "border-slate-100 text-slate-400"
                  )}
                >
                  <span className="font-medium">{label}</span> {pts.toLocaleString("pt-BR")}
                </span>
              ))}
            </div>
          </div>
        ) : (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <label className={FIELD_LABEL}>Buscar cedente</label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                strokeWidth={2}
                aria-hidden
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={cn(CONTROL_INPUT, "pl-10")}
                placeholder="Nome, CPF, identificador…"
                disabled={!!draft}
              />
            </div>

            {loadingCed && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                Carregando cedentes aprovados…
              </div>
            )}

            {!draft &&
              query.trim().length >= 2 &&
              cedentes.length === 0 &&
              !loadingCed && (
                <p className="text-xs text-slate-500">Nenhum cedente encontrado para esta busca.</p>
              )}

            {!draft && cedentes.length > 0 && (
              <div className="mt-1 max-h-60 overflow-auto rounded-xl border border-slate-200/90 bg-white shadow-inner shadow-slate-100/80">
                {cedentes.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCedenteSel(c)}
                    className={cn(
                      "flex w-full items-start justify-between gap-3 border-b border-slate-100 px-3 py-3 text-left text-sm transition last:border-b-0 hover:bg-slate-50/90",
                      cedenteSel?.id === c.id && "bg-sky-50/80 hover:bg-sky-50/80"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{c.nomeCompleto}</div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        CPF {c.cpf} · ID {c.identificador}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-xs text-slate-500">
                      <div
                        className={cn(
                          "mb-1 inline-flex rounded-full border px-2 py-0.5 font-medium",
                          scoreBadgeClass(c.scoreMedia)
                        )}
                      >
                        Score {fmtScore(c.scoreMedia)}
                      </div>
                      <div className="tabular-nums">LATAM {c.pontosLatam}</div>
                      <div className="tabular-nums">Smiles {c.pontosSmiles}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <UserRound className="h-4 w-4 text-slate-400" strokeWidth={2} aria-hidden />
              Selecionado
            </div>

            {!cedenteSel && (
              <p className="mt-3 text-sm text-slate-500">Nenhum cedente selecionado ainda.</p>
            )}

            {cedenteSel && (
              <div className="mt-3 space-y-2 text-sm text-slate-700">
                <div className="font-semibold text-slate-900">{cedenteSel.nomeCompleto}</div>
                <div className="text-xs text-slate-500">
                  CPF {cedenteSel.cpf} · {cedenteSel.identificador}
                </div>
                <div>
                  <span
                    className={cn(
                      "inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium",
                      scoreBadgeClass(cedenteSel.scoreMedia)
                    )}
                  >
                    Score médio {fmtScore(cedenteSel.scoreMedia)}/10
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-500">
                  Saldos atuais: LATAM {cedenteSel.pontosLatam.toLocaleString("pt-BR")} · Smiles{" "}
                  {cedenteSel.pontosSmiles.toLocaleString("pt-BR")} · Livelo{" "}
                  {cedenteSel.pontosLivelo.toLocaleString("pt-BR")} · Esfera{" "}
                  {cedenteSel.pontosEsfera.toLocaleString("pt-BR")} · Iberia{" "}
                  {cedenteSel.pontosIberia.toLocaleString("pt-BR")}
                </p>
              </div>
            )}

            <div className="mt-5">
              <button
                type="button"
                onClick={createDraft}
                disabled={!cedenteSel || saving || !!draft}
                className={BTN_PRIMARY}
              >
                {saving && !draft ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Sparkles className="h-4 w-4" strokeWidth={2} aria-hidden />
                )}
                {draft ? "Rascunho criado" : "Gerar compra (ID único)"}
              </button>
            </div>
          </div>
        </div>
        )}
      </StepSection>

      {draft && (
        <StepSection
          step={2}
          title="Configuração"
          hint="Taxa do cedente, markup e caixa Vias Aéreas. A CIA do milheiro fica na etapa 5."
        >
          <div className="space-y-4">
              <div className="grid gap-3">
                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Observação</label>
                  <input
                    value={draft.note || ""}
                    disabled={itemsLocked}
                    onChange={(e) => updateDraft({ note: e.target.value })}
                    className={CONTROL_INPUT}
                    placeholder="Opcional"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Taxa cedente (R$)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={draft.cedentePayCents / 100}
                    disabled={itemsLocked}
                    onChange={(e) =>
                      updateDraft({
                        cedentePayCents: Math.max(
                          0,
                          roundCents(Number(e.target.value || 0) * 100)
                        ),
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "-" || e.key === "e" || e.key === "E") e.preventDefault();
                    }}
                    className={CONTROL_INPUT_MONO}
                  />
                  <p className="text-[11px] text-slate-500">
                    Padrão R$ {(DEFAULT_CEDENTE_PAY_CENTS / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}. Pode editar; não fica negativo.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Markup meta (R$/milheiro)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={draft.targetMarkupCents / 100}
                    disabled={itemsLocked}
                    onChange={(e) =>
                      updateDraft({
                        targetMarkupCents: Math.max(
                          0,
                          roundCents(Number(e.target.value || 0) * 100)
                        ),
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "-" || e.key === "e" || e.key === "E") e.preventDefault();
                    }}
                    className={CONTROL_INPUT_MONO}
                    placeholder="2,00"
                  />
                  <p className="text-[11px] text-slate-500">
                    Padrão R$ {(DEFAULT_TARGET_MARKUP_CENTS / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })} a mais no milheiro. Pode editar; não fica negativo.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Caixa Vias Aéreas (R$)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={draft.caixaViasAereasCents / 100}
                    disabled={itemsLocked}
                    onChange={(e) =>
                      updateDraft({
                        caixaViasAereasCents: Math.max(
                          0,
                          roundCents(Number(e.target.value || 0) * 100)
                        ),
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "-" || e.key === "e" || e.key === "E") e.preventDefault();
                    }}
                    className={CONTROL_INPUT_MONO}
                    placeholder="100,00"
                  />
                  <p className="text-[11px] text-slate-500">
                    Padrão R$ {(DEFAULT_CAIXA_VIAS_AEREAS_CENTS / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}. Soma no custo total e no milheiro. Pode editar; não fica negativo.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Comissão vendedor</label>
                  <div className="flex h-[42px] items-center rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {(draft.vendorCommissionBps / 100).toLocaleString("pt-BR", {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 2,
                    })}
                    %
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Padrão global, em{" "}
                    <a href="/dashboard/configuracoes" className="font-medium text-indigo-700 hover:underline">
                      Configurações
                    </a>
                    .
                  </p>
                </div>
              </div>
          </div>
        </StepSection>
      )}

      {draft && (
        <StepSection
          step={3}
          title="Clubes (assinaturas)"
          hint="Itens CLUB entram no custo; bônus em milhas soma ao total do item. Para Livelo, o bônus mensal é puxado do cadastro do clube do cedente."
          action={
            <button type="button" onClick={addClub} disabled={itemsLocked} className={BTN_PRIMARY}>
              <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
              Adicionar clube
            </button>
          }
        >
          {clubItems.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center text-sm text-slate-600">
              Nenhum clube nesta compra.
            </div>
          )}

          {clubItems.length > 0 && (
            <div className="overflow-auto rounded-xl border border-slate-200/80 bg-white shadow-sm">
              {liveloClubLoading ? (
                <p className="mb-3 text-xs text-slate-500">Carregando dados do clube Livelo do cedente…</p>
              ) : liveloClubSub ? (
                <p className="mb-3 text-xs text-slate-500">
                  Clube Livelo cadastrado: bônus mensal de{" "}
                  <span className="font-mono font-medium text-slate-700">
                    {Math.max(0, clampInt(liveloClubSub.monthlyBonusPoints)).toLocaleString("pt-BR")} pts
                  </span>{" "}
                  será sugerido ao adicionar ou selecionar Livelo.
                </p>
              ) : null}

              <table className="min-w-[1100px] w-full text-sm">
                <thead className={TABLE_HEAD}>
                  <tr>
                    <th className="p-3">Programa</th>
                    <th className="p-3">Tipo</th>
                    <th className="p-3">Valor (R$)</th>
                    <th className="p-3">Renova (dia)</th>
                    <th className="p-3">Data assinatura</th>
                    <th className="p-3">Ciclo</th>
                    <th className="p-3">Base pts/mês</th>
                    <th className="p-3">Bônus (milhas)</th>
                    <th className="p-3">Total pts/mês</th>
                    <th className="p-3">Renovado</th>
                    <th className="p-3 w-24" />
                  </tr>
                </thead>
                <tbody>
                  {(draft.items ?? []).map((it, realIdx) => {
                    if (it.type !== "CLUB") return null;

                    const bonusFromItem =
                      (it.bonusMode === "TOTAL" ? clampInt(it.bonusValue || 0) : 0) || 0;

                    const parsedMeta = safeJsonParse<ClubMeta>(it.details);
                    const meta = parsedMeta
                      ? {
                          ...parsedMeta,
                          bonusPoints: Math.max(
                            0,
                            clampInt(parsedMeta.bonusPoints ?? bonusFromItem)
                          ),
                        }
                      : {
                          program: (it.programTo || "LIVELO") as LoyaltyProgram,
                          tierK:
                            Math.max(
                              1,
                              Math.round((it.pointsFinal || 0) / 1000) || 10
                            ) || 10,
                          priceCents: it.amountCents || 0,
                          renewalDay: defaultClubRenewalDay(
                            (it.programTo || "LIVELO") as LoyaltyProgram
                          ),
                          startDateISO: isoToday(),
                          bonusPoints: Math.max(0, bonusFromItem),
                        };

                    return (
                      <tr
                        key={realIdx}
                        className="border-t border-slate-100 bg-white/60 transition hover:bg-slate-50/80"
                      >
                        <td className="p-3 align-middle">
                          <select
                            value={meta.program}
                            disabled={itemsLocked}
                            onChange={(e) => {
                              const program = e.target.value as LoyaltyProgram;
                              const liveloPatch =
                                program === "LIVELO" ? liveloMetaDefaults() : {};
                              const next: ClubMeta = {
                                ...meta,
                                program,
                                renewalDay: defaultClubRenewalDay(program),
                                ...liveloPatch,
                              };
                              updateItem(realIdx, {
                                details: JSON.stringify(next),
                                programTo: next.program,
                                ...(program === "LIVELO" && liveloClubSub
                                  ? {
                                      bonusMode: "TOTAL" as const,
                                      bonusValue: Math.max(
                                        0,
                                        clampInt(next.bonusPoints || 0)
                                      ),
                                      pointsBase: (next.tierK || 10) * 1000,
                                    }
                                  : {}),
                              });
                            }}
                            className={CONTROL_SELECT_SM}
                          >
                            <option value="LIVELO">Livelo</option>
                            <option value="SMILES">Smiles</option>
                            <option value="LATAM">LATAM</option>
                            <option value="ESFERA">Esfera</option>
                            <option value="IBERIA">Iberia</option>
                          </select>
                        </td>

                        <td className="p-3 align-middle">
                          <select
                            value={meta.tierK}
                            disabled={itemsLocked}
                            onChange={(e) => {
                              const next: ClubMeta = {
                                ...meta,
                                tierK: clampInt(e.target.value),
                              };
                              updateItem(realIdx, {
                                details: JSON.stringify(next),
                                pointsBase: next.tierK * 1000,
                                pointsFinal: next.tierK * 1000,
                              });
                            }}
                            className={CONTROL_SELECT_SM}
                          >
                            {CLUB_TIERS.map((k) => (
                              <option key={k} value={k}>
                                {k}k
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="p-3 align-middle">
                          <input
                            type="number"
                            value={(meta.priceCents || 0) / 100}
                            disabled={itemsLocked}
                            onChange={(e) => {
                              const cents = roundCents(
                                Number(e.target.value || 0) * 100
                              );
                              const next: ClubMeta = {
                                ...meta,
                                priceCents: cents,
                              };
                              updateItem(realIdx, {
                                details: JSON.stringify(next),
                                amountCents: cents,
                              });
                            }}
                            className={CONTROL_INPUT_MONO}
                          />
                        </td>

                        <td className="p-3 align-middle">
                          <input
                            type="number"
                            value={meta.renewalDay}
                            disabled={itemsLocked}
                            onChange={(e) => {
                              const next: ClubMeta = {
                                ...meta,
                                renewalDay: clampDay(e.target.value),
                              };
                              updateItem(realIdx, {
                                details: JSON.stringify(next),
                              });
                            }}
                            className={CONTROL_INPUT_MONO}
                          />
                        </td>

                        <td className="p-3 align-middle">
                          <input
                            type="date"
                            value={meta.startDateISO}
                            disabled={itemsLocked}
                            onChange={(e) => {
                              const next: ClubMeta = {
                                ...meta,
                                startDateISO: e.target.value || isoToday(),
                              };
                              updateItem(realIdx, {
                                details: JSON.stringify(next),
                              });
                            }}
                            className={cn(CONTROL_INPUT, "py-2 text-[13px]")}
                          />
                        </td>

                        <td className="p-3 align-middle">
                          {meta.program === "LIVELO" ? (
                            (() => {
                              const cycle = computeLiveloCycleMonth(meta.startDateISO);
                              return (
                                <span
                                  className={cn(
                                    "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
                                    liveloCycleBadgeClass(cycle.month)
                                  )}
                                  title={cycle.label}
                                >
                                  {cycle.label}
                                </span>
                              );
                            })()
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="p-3 font-mono text-sm tabular-nums text-slate-800">
                          {meta.tierK * 1000}
                        </td>

                        <td className="p-3 align-middle">
                          <input
                            type="number"
                            min={0}
                            value={Math.max(0, clampInt(meta.bonusPoints || 0))}
                            disabled={itemsLocked}
                            onChange={(e) => {
                              const bonusPoints = Math.max(
                                0,
                                clampInt(e.target.value || 0)
                              );
                              const next: ClubMeta = {
                                ...meta,
                                bonusPoints,
                              };
                              updateItem(realIdx, {
                                details: JSON.stringify(next),
                                bonusMode: "TOTAL",
                                bonusValue: bonusPoints,
                                pointsFinal: calcItemPointsFinal({
                                  ...it,
                                  pointsBase: next.tierK * 1000,
                                  bonusMode: "TOTAL",
                                  bonusValue: bonusPoints,
                                }),
                              });
                            }}
                            className={CONTROL_INPUT_MONO}
                          />
                        </td>

                        <td className="p-3 font-mono text-sm tabular-nums text-slate-900">
                          {Math.max(0, clampInt(it.pointsFinal || 0)).toLocaleString("pt-BR")}
                        </td>

                        <td className="p-3 align-middle">
                          {meta.program === "LIVELO" && meta.clubSubscriptionId ? (
                            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                              <input
                                type="checkbox"
                                checked={Boolean(meta.renewedThisCycle)}
                                disabled={
                                  itemsLocked ||
                                  clubRenewSavingId === meta.clubSubscriptionId
                                }
                                onChange={(e) =>
                                  void toggleClubRenewed(
                                    meta.clubSubscriptionId!,
                                    e.target.checked
                                  )
                                }
                                className="h-4 w-4 rounded border-slate-300"
                              />
                              {meta.renewedThisCycle ? "Sim" : "Não"}
                            </label>
                          ) : meta.program === "LIVELO" ? (
                            <span
                              className="text-xs text-amber-700"
                              title="Libere a compra para cadastrar o clube e habilitar o controle de renovação."
                            >
                              Após liberar
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="p-3 align-middle">
                          <button
                            type="button"
                            onClick={() => removeItemByIndex(realIdx)}
                            disabled={itemsLocked}
                            className={cn(
                              BTN_GHOST,
                              "h-8 text-rose-700 border-rose-200 hover:bg-rose-50"
                            )}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            Remover
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="mt-4 text-xs leading-relaxed text-slate-600">
            Clubes são itens <span className="font-semibold text-slate-800">CLUB</span>: entram no
            custo total e o bônus em milhas soma aos pontos do item.
          </p>
        </StepSection>
      )}

      {draft && (
        <StepSection
          step={4}
          title="Itens (pontos e custos)"
          hint="Transferências, compras de pontos, ajustes e custos extras. Em compra já liberada, os novos itens entram neste mesmo ID e o milheiro recalcula."
          action={
            <button
              type="button"
              onClick={addTransferItem}
              disabled={itemsLocked}
              className={BTN_PRIMARY}
            >
              <Package className="h-4 w-4" strokeWidth={2} aria-hidden />
              Adicionar item
            </button>
          }
        >
          {otherItems.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center text-sm text-slate-600">
              Sem itens além de clubes. Adicione transferências ou custos quando precisar.
            </div>
          )}

          {otherItems.length > 0 && (
            <div className="space-y-4">
              {(draft.items ?? []).map((it, realIdx) => {
                if (it.type === "CLUB" || isAutoRemainingItem(it)) return null;

                const key = makeKey(it, realIdx);
                const allowManual = !!itemsAllowManualFinal[key];

                return (
                  <ItemCard
                    key={key}
                    it={it}
                    realIdx={realIdx}
                    allowManual={allowManual}
                    locked={itemsLocked}
                    onUpdateItem={updateItem}
                    onRemoveItem={removeItemByIndex}
                    onToggleAllowManual={(v) =>
                      setItemsAllowManualFinal((s) => ({ ...s, [key]: v }))
                    }
                  />
                );
              })}
            </div>
          )}

          <p className="mt-4 text-xs leading-relaxed text-slate-600">
            O milheiro usa os pontos dos itens desta compra na CIA, não o saldo antigo da conta.
          </p>
        </StepSection>
      )}

      {draft && cedenteSel && (
        <StepSection
          step={5}
          title="Saldo esperado e CIA (milheiro)"
          hint="Marque Auto para recalcular a partir do saldo atual + itens. Ao liberar, o cedente passa a ter exatamente estes saldos."
        >
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <label className={FIELD_LABEL}>CIA base (milheiro)</label>
              <select
                value={draft.ciaProgram || ""}
                disabled={!!isReleased}
                onChange={(e) =>
                  updateDraft({
                    ciaProgram: (e.target.value || null) as LoyaltyProgram | null,
                  })
                }
                className={CONTROL_SELECT}
              >
                <option value="">Selecione…</option>
                <option value="LATAM">LATAM</option>
                <option value="SMILES">Smiles</option>
                <option value="IBERIA">Iberia</option>
              </select>
              <p className="text-[11px] text-slate-500">
                O milheiro usa os pontos dos itens desta compra na CIA escolhida.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4">
              <div className={FIELD_LABEL}>Pontos no milheiro</div>
              <div className="mt-1 text-lg font-bold tabular-nums tracking-tight text-slate-900">
                {Math.max(0, pointsForMilheiro(draft)).toLocaleString("pt-BR")}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Fonte: itens {draft.ciaProgram || "da CIA"} nesta compra
                {clampInt(draft.remainingCostCents) > 0 ? " + remanescente com custo" : ""}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-4">
              <div className={FIELD_LABEL}>Milheiro (CIA)</div>
              <div className="mt-1 text-lg font-bold tabular-nums tracking-tight text-slate-900">
                {fmtMoneyBR(totals?.costPerKiloCents || 0)}
              </div>
              <p className="mt-1 text-xs text-slate-500">Baseado nos itens desta compra na CIA.</p>
            </div>
          </div>

          {activeContextLoading && draft.ciaProgram && (
            <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Verificando ID de compra ativo…
            </div>
          )}

          {!activeContextLoading && activeContext?.activePurchase && !isReleased ? (
            <div className="mt-5 rounded-2xl border border-indigo-200/90 bg-indigo-50/80 p-4">
              <p className="text-sm font-semibold text-indigo-950">
                Já existe a compra {activeContext.activePurchase.numero} liberada nesta CIA
              </p>
              <p className="mt-1 text-xs leading-relaxed text-indigo-900/90">
                Para não distorcer o milheiro, adicione as novas transferências e clubes
                dentro daquele ID — não misture o remanescente numa compra nova.
              </p>
              <button
                type="button"
                onClick={() =>
                  router.push(`/dashboard/compras/${activeContext.activePurchase!.purchaseId}`)
                }
                className={cn(BTN_PRIMARY, "mt-3")}
              >
                Abrir compra {activeContext.activePurchase.numero} e adicionar itens
              </button>
            </div>
          ) : null}

          {!activeContextLoading &&
            draft.ciaProgram &&
            (draft.ciaProgram === "LATAM" || draft.ciaProgram === "SMILES") && (
              <div
                className={cn(
                  "mt-5 rounded-2xl border p-4 shadow-sm",
                  remanescentePreview.remaining > 0
                    ? "border-amber-200/90 bg-amber-50/80"
                    : "border-slate-200/90 bg-slate-50/80"
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p
                      className={cn(
                        "text-sm font-semibold",
                        remanescentePreview.remaining > 0 ? "text-amber-950" : "text-slate-900"
                      )}
                    >
                      Remanescente para venda
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      {remanescentePreview.remaining > 0 ? (
                        remanescentePreview.mode === "active" ? (
                          <>
                            O saldo atual de{" "}
                            <span className="font-medium">
                              {remanescentePreview.remaining.toLocaleString("pt-BR")} pts
                            </span>{" "}
                            é o remanescente do ID anterior ({remanescentePreview.activeNumero})
                            disponível para venda nesta compra. O custo sugerido é o{" "}
                            <span className="font-medium">
                              valor que falta para zerar o lucro projetado
                            </span>{" "}
                            daquela compra — você pode ajustar antes de incluir nos itens.
                          </>
                        ) : (
                          <>
                            O cedente já tem{" "}
                            <span className="font-medium">
                              {remanescentePreview.remaining.toLocaleString("pt-BR")} pts
                            </span>{" "}
                            em {draft.ciaProgram === "LATAM" ? "LATAM" : "Smiles"} (saldo atual).
                            Esses pontos entram nesta compra para venda. O custo sugerido é{" "}
                            <span className="font-medium">saldo × milheiro desta compra</span>.
                          </>
                        )
                      ) : (
                        <>
                          Sem saldo remanescente nesta CIA (nem ID anterior nem saldo atual). Os
                          custos vêm apenas dos itens da etapa 4.
                        </>
                      )}
                    </p>
                  </div>
                  {activeContext?.activePurchase ? (
                    <button
                      type="button"
                      disabled={
                        !!isReleased ||
                        cancelingActiveId === activeContext.activePurchase.purchaseId
                      }
                      onClick={() =>
                        void cancelActivePurchaseWithoutImpact(
                          activeContext.activePurchase!.purchaseId
                        )
                      }
                      className={cn(
                        BTN_GHOST,
                        remanescentePreview.remaining > 0
                          ? "border-amber-300 text-amber-900 hover:bg-amber-100/80"
                          : "border-slate-300 text-slate-700 hover:bg-slate-100"
                      )}
                    >
                      {cancelingActiveId === activeContext.activePurchase.purchaseId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : null}
                      Cancelar ID anterior sem impacto
                    </button>
                  ) : null}
                </div>

                {remanescentePreview.remaining > 0 ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-amber-300/80 bg-white px-3 py-2.5">
                      <div className={FIELD_LABEL}>Pts remanescentes (saldo atual)</div>
                      <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-950">
                        {remanescentePreview.remaining.toLocaleString("pt-BR")}
                      </div>
                      {remanescentePreview.balanceMismatch ? (
                        <p className="mt-1 text-[11px] text-amber-900/80">
                          ID registra{" "}
                          {remanescentePreview.idRemaining.toLocaleString("pt-BR")} pts — usando
                          saldo atual da conta.
                        </p>
                      ) : null}
                    </div>

                    {remanescentePreview.mode === "active" ? (
                      <div className="rounded-xl border border-amber-200/60 bg-white/80 px-3 py-2.5">
                        <div className={FIELD_LABEL}>Falta p/ lucro zero (sugerido)</div>
                        <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
                          {fmtMoneyBR(remanescentePreview.profitGap)}
                        </div>
                        <p className="mt-1 text-[11px] text-amber-900/80">
                          Lucro projetado do ID anterior ao vender o saldo restante
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label className={FIELD_LABEL}>Milheiro desta compra (R$/mil)</label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={remanescentePreview.mil > 0 ? remanescentePreview.mil / 100 : ""}
                          disabled={!!isReleased}
                          onChange={(e) => {
                            milheiroTouchedRef.current = true;
                            remainingCostTouchedRef.current = false;
                            lastAutoRemainingKey.current = "";
                            setSuggestedMilheiroCents(
                              roundCents(Number(e.target.value || 0) * 100)
                            );
                          }}
                          className={CONTROL_INPUT_MONO}
                          placeholder="Ex.: 25,24"
                        />
                        {activeContext?.draftAvgMilheiroCents ? (
                          <p className="text-[11px] text-amber-900/80">
                            Média dos itens com custo:{" "}
                            {fmtMoneyBR(activeContext.draftAvgMilheiroCents)}
                          </p>
                        ) : null}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className={FIELD_LABEL}>Custo remanescente (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={
                          remanescentePreview.cost > 0 ? remanescentePreview.cost / 100 : ""
                        }
                        disabled={!!isReleased}
                        onChange={(e) => {
                          remainingCostTouchedRef.current = true;
                          lastAutoRemainingKey.current = "";
                          setSuggestedRemainingCostCents(
                            roundCents(Number(e.target.value || 0) * 100)
                          );
                        }}
                        className={CONTROL_INPUT_MONO}
                        placeholder={
                          remanescentePreview.mode === "active"
                            ? fmtMoneyBR(remanescentePreview.profitGap)
                            : fmtMoneyBR(
                                costFromPointsAndMilheiro(
                                  remanescentePreview.remaining,
                                  remanescentePreview.mil
                                )
                              )
                        }
                      />
                      <p className="text-[11px] text-emerald-800/90">
                        {remanescentePreview.cost > 0 ||
                        remanescentePreview.profitGap > 0 ||
                        (remanescentePreview.mode === "balance" && remanescentePreview.mil > 0)
                          ? "Incluído no subtotal — resumo atualiza abaixo"
                          : "Sem custo sugerido — informe manualmente se necessário"}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            )}

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <ExpectedBalance
              label="LATAM"
              program="LATAM"
              current={cedenteSel.pontosLatam}
              delta={computedExpected?.deltas.LATAM || 0}
              value={draft.expectedLatamPoints}
              auto={expectedAuto.LATAM}
              disabled={itemsLocked}
              onToggleAuto={(v) => setExpectedAuto((s) => ({ ...s, LATAM: v }))}
              onChange={(v) => updateDraft({ expectedLatamPoints: v })}
            />
            <ExpectedBalance
              label="Smiles"
              program="SMILES"
              current={cedenteSel.pontosSmiles}
              delta={computedExpected?.deltas.SMILES || 0}
              value={draft.expectedSmilesPoints}
              auto={expectedAuto.SMILES}
              disabled={itemsLocked}
              onToggleAuto={(v) => setExpectedAuto((s) => ({ ...s, SMILES: v }))}
              onChange={(v) => updateDraft({ expectedSmilesPoints: v })}
            />
            <ExpectedBalance
              label="Livelo"
              program="LIVELO"
              current={cedenteSel.pontosLivelo}
              delta={computedExpected?.deltas.LIVELO || 0}
              value={draft.expectedLiveloPoints}
              auto={expectedAuto.LIVELO}
              disabled={itemsLocked}
              onToggleAuto={(v) => setExpectedAuto((s) => ({ ...s, LIVELO: v }))}
              onChange={(v) => updateDraft({ expectedLiveloPoints: v })}
            />
            <ExpectedBalance
              label="Esfera"
              program="ESFERA"
              current={cedenteSel.pontosEsfera}
              delta={computedExpected?.deltas.ESFERA || 0}
              value={draft.expectedEsferaPoints}
              auto={expectedAuto.ESFERA}
              disabled={itemsLocked}
              onToggleAuto={(v) => setExpectedAuto((s) => ({ ...s, ESFERA: v }))}
              onChange={(v) => updateDraft({ expectedEsferaPoints: v })}
            />
            <ExpectedBalance
              label="Iberia"
              program="IBERIA"
              current={cedenteSel.pontosIberia}
              delta={computedExpected?.deltas.IBERIA || 0}
              value={draft.expectedIberiaPoints}
              auto={expectedAuto.IBERIA}
              disabled={itemsLocked}
              onToggleAuto={(v) => setExpectedAuto((s) => ({ ...s, IBERIA: v }))}
              onChange={(v) => updateDraft({ expectedIberiaPoints: v })}
            />
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-600">
            Ao <span className="font-semibold text-slate-800">liberar</span>, os pontos do cedente
            serão atualizados para os valores em <span className="font-medium">Esperado</span>.
          </p>
        </StepSection>
      )}

      </div>

      {draft && (
        <aside className="space-y-3 xl:sticky xl:top-4 xl:self-start">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
              <Wallet className="h-4 w-4 text-slate-400" strokeWidth={2} aria-hidden />
              Resumo de custos
              {draft.ciaProgram ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  CIA {draft.ciaProgram}
                </span>
              ) : (
                <a href="#etapa-5" className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  escolha a CIA
                </a>
              )}
            </div>

            <div className="mt-3 rounded-xl bg-slate-900 px-4 py-3 text-white">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-300">Custo total</div>
              <div className="mt-0.5 text-2xl font-bold tabular-nums">{fmtMoneyBR(totals?.totalCostCents || 0)}</div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Milheiro</div>
                <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                  {fmtMoneyBR(totals?.costPerKiloCents || 0)}
                </div>
              </div>
              <div
                className={cn(
                  "rounded-xl border px-3 py-2",
                  (totals?.targetPerKiloCents || 0) < (totals?.costPerKiloCents || 0)
                    ? "border-rose-200 bg-rose-50/80"
                    : "border-emerald-100 bg-emerald-50/70"
                )}
              >
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Meta</div>
                <div
                  className={cn(
                    "mt-0.5 text-lg font-bold tabular-nums",
                    (totals?.targetPerKiloCents || 0) < (totals?.costPerKiloCents || 0)
                      ? "text-rose-800"
                      : "text-emerald-900"
                  )}
                >
                  {fmtMoneyBR(totals?.targetPerKiloCents || 0)}
                </div>
              </div>
            </div>

            <div className="mt-3 space-y-1.5 text-sm">
              <Row label="Subtotal" value={fmtMoneyBR(totals?.subtotalCostCents || 0)} />
              <Row label="Comissão" value={fmtMoneyBR(totals?.vendorCommissionCents || 0)} />
              <Row label="Caixa Vias Aéreas" value={fmtMoneyBR(draft.caixaViasAereasCents || 0)} />
              <Row
                label="Pts no milheiro"
                value={Math.max(0, pointsForMilheiro(draft)).toLocaleString("pt-BR")}
                bold
              />
            </div>

            {remanescentePreview.remaining > 0 && remanescentePreview.cost > 0 ? (
              <p className="mt-3 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                Remanescente
                {remanescentePreview.activeNumero ? ` (${remanescentePreview.activeNumero})` : " (saldo atual)"}:{" "}
                {fmtMoneyBR(remanescentePreview.cost)} já no subtotal.
              </p>
            ) : null}
            {(totals?.targetPerKiloCents || 0) < (totals?.costPerKiloCents || 0) ? (
              <p className="mt-2 flex items-start gap-1.5 text-[12px] font-medium text-rose-700">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
                A meta não pode ficar abaixo do milheiro ({fmtMoneyBR(totals?.costPerKiloCents || 0)}). Ajuste o
                markup.
              </p>
            ) : null}
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              Milheiro e meta usam os pontos dos itens desta compra na CIA. Meta = milheiro + markup. A caixa Vias
              Aéreas entra no custo e no milheiro.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs text-slate-500 shadow-sm">
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-slate-400" aria-hidden />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
            )}
            <span>
              {saving ? "Salvando alterações…" : "Salva sozinho ao editar."}
              {draft.status === "CLOSED" && !draft.finalizedAt
                ? " Liberada: novos itens entram neste ID."
                : draft.finalizedAt
                  ? " Finalizada (só leitura)."
                  : ""}
            </span>
          </div>
        </aside>
      )}
      </div>

      {draft ? (
        <div className="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-2.5 text-sm shadow-lg backdrop-blur xl:hidden">
          <span className="text-slate-600">
            Total <b className="tabular-nums text-slate-900">{fmtMoneyBR(totals?.totalCostCents || 0)}</b>
          </span>
          <span className="text-slate-600">
            Milheiro <b className="tabular-nums text-slate-900">{fmtMoneyBR(totals?.costPerKiloCents || 0)}</b>
          </span>
          <span className="text-slate-600">
            Meta <b className="tabular-nums text-slate-900">{fmtMoneyBR(totals?.targetPerKiloCents || 0)}</b>
          </span>
        </div>
      ) : null}
    </div>
  );
}

function DraftActions(props: {
  draft: PurchaseDraft;
  saving: boolean;
  isReleased: boolean;
  itemsLocked: boolean;
  onSave: () => void;
  onRelease: () => void;
  onReopen: () => void;
}) {
  const { draft, saving, isReleased, itemsLocked, onSave, onRelease, onReopen } = props;

  const ptsMilheiro = pointsForMilheiro(draft);
  const releaseDisabled =
    isReleased || saving || !draft.ciaProgram || !ptsMilheiro || ptsMilheiro <= 0;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onClick={onSave}
        disabled={saving || itemsLocked}
        className={BTN_SECONDARY}
      >
        {saving ? (
          <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-hidden />
        ) : (
          <Save className="h-4 w-4 text-slate-500" strokeWidth={2} aria-hidden />
        )}
        Salvar agora
      </button>

      {isReleased && !draft.finalizedAt ? (
        <button type="button" onClick={onReopen} disabled={saving} className={BTN_SECONDARY}>
          <RotateCcw className="h-4 w-4 text-slate-500" strokeWidth={2} aria-hidden />
          Voltar para OPEN
        </button>
      ) : null}

      <button type="button" onClick={onRelease} disabled={releaseDisabled} className={BTN_EMERALD}>
        <Unlock className="h-4 w-4" strokeWidth={2} aria-hidden />
        Liberar (aplicar saldo)
      </button>
    </div>
  );
}

function Row(props: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-slate-600">{props.label}</span>
      <span
        className={cn(
          "tabular-nums text-slate-900",
          props.bold && "font-semibold tracking-tight"
        )}
      >
        {props.value}
      </span>
    </div>
  );
}

function ExpectedBalance(props: {
  label: string;
  program: LoyaltyProgram;
  current: number;
  delta: number;
  value: number | null;
  auto: boolean;
  disabled?: boolean;
  onToggleAuto: (v: boolean) => void;
  onChange: (v: number | null) => void;
}) {
  const { label, current, delta, value, auto, disabled, onToggleAuto, onChange } =
    props;

  const signedDelta =
    delta === 0
      ? "0"
      : delta > 0
      ? `+${delta.toLocaleString("pt-BR")}`
      : `${delta.toLocaleString("pt-BR")}`;

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-900">{label}</div>
        <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-600">
          <input
            type="checkbox"
            checked={auto}
            disabled={disabled}
            onChange={(e) => onToggleAuto(e.target.checked)}
            className="rounded border-slate-300 text-slate-900 focus:ring-slate-900/20"
          />
          Auto
        </label>
      </div>

      <div className="mt-2 text-xs text-slate-600">
        Atual:{" "}
        <span className="font-semibold tabular-nums text-slate-900">
          {current.toLocaleString("pt-BR")}
        </span>
      </div>

      <div className="text-xs text-slate-600">
        Delta:{" "}
        <span
          className={cn(
            "font-semibold tabular-nums",
            delta >= 0 ? "text-emerald-700" : "text-rose-700"
          )}
        >
          {signedDelta}
        </span>
      </div>

      <label className={cn(FIELD_LABEL, "mt-3 block")}>Esperado</label>
      <input
        type="number"
        value={value ?? ""}
        disabled={disabled || auto}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === "") return onChange(null);
          const n = Number(raw);
          onChange(Number.isFinite(n) ? Math.trunc(n) : 0);
        }}
        className={cn(CONTROL_INPUT_MONO, "mt-1.5 disabled:opacity-50")}
        placeholder="Ex.: 150000"
      />
      {auto && <p className="mt-1.5 text-[11px] text-slate-500">Calculado automaticamente.</p>}
    </div>
  );
}

/* =========================
   NOVO: ItemCard (Etapa 4)
   ========================= */
function ItemCard(props: {
  it: PurchaseItem;
  realIdx: number;
  allowManual: boolean;
  locked: boolean;
  onUpdateItem: (realIdx: number, patch: Partial<PurchaseItem>) => void;
  onRemoveItem: (realIdx: number) => void;
  onToggleAllowManual: (v: boolean) => void;
}) {
  const { it, realIdx, allowManual, locked, onUpdateItem, onRemoveItem, onToggleAllowManual } =
    props;

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/30">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[220px] space-y-1">
          <label className={FIELD_LABEL}>Tipo</label>
          <select
            value={it.type}
            disabled={locked}
            onChange={(e) =>
              onUpdateItem(realIdx, { type: e.target.value as PurchaseItemType })
            }
            className={CONTROL_SELECT}
          >
            <option value="TRANSFER">Transferência</option>
            <option value="POINTS_BUY">Compra pontos</option>
            <option value="ADJUSTMENT">Ajuste</option>
            <option value="EXTRA_COST">Extra</option>
          </select>
        </div>

        <div className="min-w-[280px] flex-1 space-y-2">
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Título</label>
            <input
              value={it.title}
              disabled={locked}
              onChange={(e) => onUpdateItem(realIdx, { title: e.target.value })}
              className={CONTROL_INPUT}
              placeholder="Ex.: Transferência Livelo → Smiles"
            />
          </div>
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Detalhes (opcional)</label>
            <input
              value={it.details || ""}
              disabled={locked}
              onChange={(e) => onUpdateItem(realIdx, { details: e.target.value })}
              className={CONTROL_INPUT}
              placeholder="Campanha, ID do pedido, observações…"
            />
          </div>
        </div>

        <div className="min-w-[200px] space-y-2">
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Custo (R$)</label>
            <input
              type="number"
              value={(it.amountCents || 0) / 100}
              disabled={locked}
              onChange={(e) =>
                onUpdateItem(realIdx, {
                  amountCents: roundCents(Number(e.target.value || 0) * 100),
                })
              }
              className={CONTROL_INPUT_MONO}
            />
          </div>
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => onRemoveItem(realIdx)}
              disabled={locked}
              className={cn(BTN_GHOST, "text-rose-700 border-rose-200 hover:bg-rose-50")}
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              Remover
            </button>
          </div>
        </div>
      </div>

      <div className="my-5 h-px bg-slate-100" />

      {/* Body grid */}
      <div className="grid gap-3 md:grid-cols-12">
        {/* De */}
        <div className="md:col-span-3 space-y-1">
          <label className={FIELD_LABEL}>De (origem)</label>
          <select
            value={it.programFrom || ""}
            disabled={locked}
            onChange={(e) =>
              onUpdateItem(realIdx, {
                programFrom: (e.target.value || null) as any,
              })
            }
            className={CONTROL_SELECT}
          >
            <option value="">—</option>
            <option value="LATAM">LATAM</option>
            <option value="SMILES">SMILES</option>
            <option value="LIVELO">LIVELO</option>
            <option value="ESFERA">ESFERA</option>
            <option value="IBERIA">IBERIA</option>
            <option value="IBERIA">IBERIA</option>
          </select>
        </div>

        {/* Para */}
        <div className="md:col-span-3 space-y-1">
          <label className={FIELD_LABEL}>Para (destino)</label>
          <select
            value={it.programTo || ""}
            disabled={locked}
            onChange={(e) =>
              onUpdateItem(realIdx, { programTo: (e.target.value || null) as any })
            }
            className={CONTROL_SELECT}
          >
            <option value="">—</option>
            <option value="LATAM">LATAM</option>
            <option value="SMILES">SMILES</option>
            <option value="LIVELO">LIVELO</option>
            <option value="ESFERA">ESFERA</option>
            <option value="IBERIA">IBERIA</option>
          </select>
        </div>

        {/* Base */}
        <div className="md:col-span-2 space-y-1">
          <label className={FIELD_LABEL}>Pontos base</label>
          <input
            type="number"
            value={it.pointsBase}
            disabled={locked}
            onChange={(e) =>
              onUpdateItem(realIdx, { pointsBase: clampInt(e.target.value) })
            }
            className={CONTROL_INPUT_MONO}
          />
        </div>

        <div className="md:col-span-4 space-y-1">
          <label className={FIELD_LABEL}>Bônus</label>
          <div className="flex items-stretch gap-2">
            <input
              type="number"
              value={it.bonusValue ?? 0}
              disabled={locked || !it.bonusMode}
              onChange={(e) =>
                onUpdateItem(realIdx, { bonusValue: clampInt(e.target.value) })
              }
              className={cn(CONTROL_INPUT_MONO_FLEX, "disabled:opacity-50")}
              placeholder="0"
            />

            <select
              value={it.bonusMode || ""}
              disabled={locked}
              onChange={(e) =>
                onUpdateItem(realIdx, { bonusMode: e.target.value as any })
              }
              className={BONUS_MODE_SELECT_CLASS}
              title="Tipo de bônus"
            >
              <option value="">—</option>
              <option value="PERCENT">%</option>
              <option value="TOTAL">+Pts</option>
            </select>
          </div>
          <p className="text-[11px] text-slate-500">
            % sobre a base · +Pts soma valor fixo
          </p>
        </div>

        <div className="md:col-span-4 space-y-1">
          <label className={FIELD_LABEL}>Pontos final</label>
          <input
            type="number"
            value={it.pointsFinal}
            disabled={locked || !allowManual}
            onChange={(e) =>
              onUpdateItem(realIdx, { pointsFinal: clampInt(e.target.value) })
            }
            className={cn(CONTROL_INPUT_MONO, "disabled:opacity-50")}
          />

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700">
              <input
                type="checkbox"
                checked={allowManual}
                disabled={locked}
                onChange={(e) => onToggleAllowManual(e.target.checked)}
                className="rounded border-slate-300 text-slate-900"
              />
              Editar final manualmente
            </label>

            {!allowManual && (
              <span className="text-[11px] text-slate-500">Automático (base + bônus)</span>
            )}
          </div>
        </div>

        <div className="md:col-span-4 space-y-1">
          <label className={FIELD_LABEL}>Debitado na origem</label>
          <input
            type="number"
            value={it.pointsDebitedFromOrigin}
            disabled={locked}
            onChange={(e) =>
              onUpdateItem(realIdx, {
                pointsDebitedFromOrigin: clampInt(e.target.value),
              })
            }
            className={CONTROL_INPUT_MONO}
            placeholder="0"
          />
          <p className="text-[11px] text-slate-500">
            Quando o destino ganha e a origem perde pontos.
          </p>
        </div>

        <div className="md:col-span-4 space-y-1">
          <label className={FIELD_LABEL}>Modo</label>
          <select
            value={it.transferMode || ""}
            disabled={locked}
            onChange={(e) =>
              onUpdateItem(realIdx, {
                transferMode: (e.target.value || null) as any,
              })
            }
            className={CONTROL_SELECT}
          >
            <option value="">—</option>
            <option value="FULL_POINTS">Só pontos</option>
            <option value="POINTS_PLUS_CASH">Pontos + dinheiro</option>
          </select>
          <p className="text-[11px] text-slate-500">Forma do resgate ou transferência.</p>
        </div>

        <div className="md:col-span-4 space-y-1">
          <label className={FIELD_LABEL}>Resumo</label>
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Final</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {clampInt(it.pointsFinal).toLocaleString("pt-BR")}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-slate-600">Custo</span>
              <span className="font-semibold tabular-nums text-slate-900">
                {fmtMoneyBR(it.amountCents || 0)}
              </span>
            </div>
            <div className="mt-2 text-[11px] font-medium text-slate-500">
              {it.programFrom ? PROGRAM_LABEL[it.programFrom] : "—"} →{" "}
              {it.programTo ? PROGRAM_LABEL[it.programTo] : "—"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
