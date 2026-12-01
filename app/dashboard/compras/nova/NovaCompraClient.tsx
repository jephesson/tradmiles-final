"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  Coins,
  Pencil,
  Repeat,
  ShoppingCart,
  Loader2,
  Plus,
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
const CONTROL_SELECT =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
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

  function makeKey(it: PurchaseItem, idx: number) {
    return it.id || `idx_${idx}`;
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

  // ===== UI: estados só de tela
  const [fixosOpen, setFixosOpen] = useState(false);
  const [showAllBalances, setShowAllBalances] = useState(false);

  function addItem(type: PurchaseItemType) {
    if (!draft) return;
    if (type === "CLUB") return addClub();
    const cia = (draft.ciaProgram || "LATAM") as LoyaltyProgram;
    const base: PurchaseItem = {
      type,
      title:
        type === "TRANSFER"
          ? "Transferência"
          : type === "POINTS_BUY"
            ? "Compra de pontos"
            : type === "ADJUSTMENT"
              ? "Ajuste"
              : "Custo extra",
      details: "",
      programFrom: type === "TRANSFER" ? "LIVELO" : null,
      programTo: type === "EXTRA_COST" ? null : cia,
      pointsBase: 0,
      bonusMode: type === "TRANSFER" || type === "POINTS_BUY" ? "PERCENT" : "",
      bonusValue: 0,
      pointsFinal: 0,
      transferMode: type === "TRANSFER" ? "FULL_POINTS" : null,
      pointsDebitedFromOrigin: 0,
      amountCents: 0,
    };
    updateDraft({ items: [...(draft.items ?? []), base] });
  }

  const balanceRows = cedenteSel
    ? ([
        ["LATAM", "LATAM", cedenteSel.pontosLatam, draft?.expectedLatamPoints ?? null],
        ["SMILES", "Smiles", cedenteSel.pontosSmiles, draft?.expectedSmilesPoints ?? null],
        ["LIVELO", "Livelo", cedenteSel.pontosLivelo, draft?.expectedLiveloPoints ?? null],
        ["ESFERA", "Esfera", cedenteSel.pontosEsfera, draft?.expectedEsferaPoints ?? null],
        ["IBERIA", "Iberia", cedenteSel.pontosIberia, draft?.expectedIberiaPoints ?? null],
      ] as Array<[LoyaltyProgram, string, number, number | null]>)
    : [];
  const expectedKey: Record<LoyaltyProgram, keyof PurchaseDraft> = {
    LATAM: "expectedLatamPoints",
    SMILES: "expectedSmilesPoints",
    LIVELO: "expectedLiveloPoints",
    ESFERA: "expectedEsferaPoints",
    IBERIA: "expectedIberiaPoints",
  };

  const allItems = draft?.items ?? [];
  const visibleItemCount = allItems.filter((it) => !isAutoRemainingItem(it)).length;
  const ptsMil = draft ? Math.max(0, pointsForMilheiro(draft)) : 0;
  const metaBelow = (totals?.targetPerKiloCents || 0) < (totals?.costPerKiloCents || 0);
  const checklist = draft
    ? [
        { ok: Boolean(cedenteSel), label: "Cedente escolhido" },
        { ok: visibleItemCount > 0, label: "Pelo menos um item" },
        { ok: Boolean(draft.ciaProgram), label: "Companhia do milheiro" },
        { ok: ptsMil > 0, label: "Pontos na companhia" },
        { ok: !metaBelow, label: "Meta acima do milheiro" },
        {
          ok: balanceRows.every(([, , , v]) => (v ?? 0) >= 0),
          label: "Nenhum saldo negativo",
        },
      ]
    : [];

  function renderClub(it: PurchaseItem, realIdx: number) {
    const bonusFromItem = (it.bonusMode === "TOTAL" ? clampInt(it.bonusValue || 0) : 0) || 0;
    const parsedMeta = safeJsonParse<ClubMeta>(it.details);
    const meta: ClubMeta = parsedMeta
      ? { ...parsedMeta, bonusPoints: Math.max(0, clampInt(parsedMeta.bonusPoints ?? bonusFromItem)) }
      : {
          program: (it.programTo || "LIVELO") as LoyaltyProgram,
          tierK: Math.max(1, Math.round((it.pointsFinal || 0) / 1000) || 10) || 10,
          priceCents: it.amountCents || 0,
          renewalDay: defaultClubRenewalDay((it.programTo || "LIVELO") as LoyaltyProgram),
          startDateISO: isoToday(),
          bonusPoints: Math.max(0, bonusFromItem),
        };
    const set = (next: ClubMeta, extra: Partial<PurchaseItem> = {}) =>
      updateItem(realIdx, { details: JSON.stringify(next), ...extra });

    return (
      <div key={makeKey(it, realIdx)} className="rounded-2xl border border-violet-200/80 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
              <Repeat className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Clube {PROGRAM_LABEL[meta.program]} {meta.tierK}k
              </div>
              <div className="text-xs text-slate-500">
                {fmtMoneyBR(meta.priceCents || 0)} ·{" "}
                <b className="text-slate-700">{Math.max(0, clampInt(it.pointsFinal || 0)).toLocaleString("pt-BR")} pts</b>{" "}
                na {PROGRAM_LABEL[meta.program]}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => removeItemByIndex(realIdx)}
            disabled={itemsLocked}
            className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
            title="Remover"
            aria-label="Remover clube"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Programa</label>
            <select
              value={meta.program}
              disabled={itemsLocked}
              onChange={(e) => {
                const program = e.target.value as LoyaltyProgram;
                const liveloPatch = program === "LIVELO" ? liveloMetaDefaults() : {};
                const next: ClubMeta = { ...meta, program, renewalDay: defaultClubRenewalDay(program), ...liveloPatch };
                set(next, {
                  programTo: next.program,
                  ...(program === "LIVELO" && liveloClubSub
                    ? {
                        bonusMode: "TOTAL" as const,
                        bonusValue: Math.max(0, clampInt(next.bonusPoints || 0)),
                        pointsBase: (next.tierK || 10) * 1000,
                      }
                    : {}),
                });
              }}
              className={CONTROL_SELECT}
            >
              <option value="LIVELO">Livelo</option>
              <option value="SMILES">Smiles</option>
              <option value="LATAM">LATAM</option>
              <option value="ESFERA">Esfera</option>
              <option value="IBERIA">Iberia</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Plano</label>
            <select
              value={meta.tierK}
              disabled={itemsLocked}
              onChange={(e) => {
                const next: ClubMeta = { ...meta, tierK: clampInt(e.target.value) };
                set(next, { pointsBase: next.tierK * 1000, pointsFinal: next.tierK * 1000 });
              }}
              className={CONTROL_SELECT}
            >
              {CLUB_TIERS.map((k) => (
                <option key={k} value={k}>
                  {k} mil pts/mês
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Valor pago (R$)</label>
            <input
              type="number"
              value={(meta.priceCents || 0) / 100}
              disabled={itemsLocked}
              onChange={(e) => {
                const cents = roundCents(Number(e.target.value || 0) * 100);
                set({ ...meta, priceCents: cents }, { amountCents: cents });
              }}
              className={CONTROL_INPUT_MONO}
            />
          </div>
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Bônus do clube (pts)</label>
            <input
              type="number"
              min={0}
              value={Math.max(0, clampInt(meta.bonusPoints || 0))}
              disabled={itemsLocked}
              onChange={(e) => {
                const bonusPoints = Math.max(0, clampInt(e.target.value || 0));
                const next: ClubMeta = { ...meta, bonusPoints };
                set(next, {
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
          </div>
        </div>

        <details className="mt-3 group">
          <summary className="cursor-pointer select-none text-xs font-medium text-slate-500 hover:text-slate-800">
            Renovação e assinatura
          </summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label className={FIELD_LABEL}>Renova no dia</label>
              <input
                type="number"
                value={meta.renewalDay}
                disabled={itemsLocked}
                onChange={(e) => set({ ...meta, renewalDay: clampDay(e.target.value) })}
                className={CONTROL_INPUT_MONO}
              />
            </div>
            <div className="space-y-1">
              <label className={FIELD_LABEL}>Assinado em</label>
              <input
                type="date"
                value={meta.startDateISO}
                disabled={itemsLocked}
                onChange={(e) => set({ ...meta, startDateISO: e.target.value || isoToday() })}
                className={CONTROL_INPUT}
              />
            </div>
            {meta.program === "LIVELO" ? (
              <div className="space-y-1">
                <label className={FIELD_LABEL}>Ciclo Livelo</label>
                {(() => {
                  const cycle = computeLiveloCycleMonth(meta.startDateISO);
                  return (
                    <span
                      className={cn(
                        "inline-flex rounded-full border px-2 py-1 text-xs font-medium",
                        liveloCycleBadgeClass(cycle.month)
                      )}
                    >
                      {cycle.label}
                    </span>
                  );
                })()}
              </div>
            ) : null}
            {meta.program === "LIVELO" ? (
              <div className="space-y-1">
                <label className={FIELD_LABEL}>Renovado neste ciclo</label>
                {meta.clubSubscriptionId ? (
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(meta.renewedThisCycle)}
                      disabled={itemsLocked || clubRenewSavingId === meta.clubSubscriptionId}
                      onChange={(e) => void toggleClubRenewed(meta.clubSubscriptionId!, e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    {meta.renewedThisCycle ? "Sim" : "Não"}
                  </label>
                ) : (
                  <span className="text-xs text-amber-700">Disponível depois de liberar</span>
                )}
              </div>
            ) : null}
          </div>
        </details>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 p-4 pb-24 sm:p-6 xl:pb-10">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Gestão de pontos · Compra</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {draft ? `Compra ${draft.numero}` : "Nova compra"}
            </h1>
            {draft ? (
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-semibold",
                  draft.finalizedAt
                    ? "bg-slate-200 text-slate-700"
                    : draft.status === "CLOSED"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                )}
              >
                {draft.finalizedAt ? "Finalizada" : draft.status === "CLOSED" ? "Liberada" : "Rascunho"}
              </span>
            ) : null}
            {draft ? (
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                {saving ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <CheckCircle2 className="h-3 w-3 text-emerald-600" aria-hidden />}
                {saving ? "Salvando…" : "Salvo"}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {draft
              ? "Lance o que entrou na conta do cedente. Os saldos só mudam quando você libera."
              : "Escolha o cedente para abrir a compra."}
          </p>
          {alertPrefillNote ? (
            <div className="mt-2 max-w-2xl rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {alertPrefillNote}
            </div>
          ) : null}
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
        <div className="flex gap-3 rounded-2xl border border-rose-200/90 bg-rose-50/90 p-4 text-sm text-rose-800 shadow-sm" role="alert">
          <AlertCircle className="h-5 w-5 shrink-0 text-rose-500" strokeWidth={2} aria-hidden />
          <p className="min-w-0 leading-relaxed">{error}</p>
        </div>
      )}

      {isReleased && !isFinalized ? (
        <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/80 px-4 py-3 text-sm text-emerald-950">
          <b>Compra liberada.</b> Novos itens entram neste mesmo ID; o milheiro recalcula com tudo e o saldo do cedente
          acompanha.
        </div>
      ) : null}

      {!draft ? (
        <StepSection step={1} title="Cedente" hint="Busque por nome, CPF ou identificador e gere a compra.">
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

        </StepSection>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            {/* Cedente */}
            {cedenteSel ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                    <UserRound className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-semibold text-slate-900">{cedenteSel.nomeCompleto}</span>
                      <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", scoreBadgeClass(cedenteSel.scoreMedia))}>
                        Score {fmtScore(cedenteSel.scoreMedia)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {cedenteSel.identificador} · CPF {cedenteSel.cpf}
                    </div>
                  </div>
                </div>
                <div className="text-xs text-slate-500">
                  Saldos hoje:{" "}
                  {balanceRows
                    .filter(([, , cur]) => cur > 0)
                    .map(([, label, cur]) => `${label} ${cur.toLocaleString("pt-BR")}`)
                    .join(" · ") || "zerados"}
                </div>
              </div>
            ) : null}

            {/* 1. O que entrou na conta */}
            <StepSection
              step={1}
              title="O que entrou na conta"
              hint="Cada transferência, compra de pontos, clube ou custo desta compra."
            >
              <div className="space-y-3">
                {allItems.map((it, realIdx) => {
                  if (isAutoRemainingItem(it)) return null;
                  if (it.type === "CLUB") return renderClub(it, realIdx);
                  const key = makeKey(it, realIdx);
                  return (
                    <ItemCard
                      key={key}
                      it={it}
                      realIdx={realIdx}
                      allowManual={!!itemsAllowManualFinal[key]}
                      locked={itemsLocked}
                      onUpdateItem={updateItem}
                      onRemoveItem={removeItemByIndex}
                      onToggleAllowManual={(v) => setItemsAllowManualFinal((s) => ({ ...s, [key]: v }))}
                    />
                  );
                })}

                {visibleItemCount === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center text-sm text-slate-600">
                    Nada lançado ainda. Comece pelo que entrou na conta:
                  </div>
                ) : null}

                {!itemsLocked ? (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {(
                      [
                        ["TRANSFER", "Transferência", "Livelo/Esfera → cia", ArrowRightLeft],
                        ["POINTS_BUY", "Compra de pontos", "Pontos comprados", ShoppingCart],
                        ["CLUB", "Clube", "Assinatura mensal", Repeat],
                        ["EXTRA_COST", "Custo extra", "Taxa, frete…", Coins],
                      ] as const
                    ).map(([type, label, hint, Icon]) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => addItem(type)}
                        className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                          <Icon className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 text-sm font-semibold text-slate-900">
                            <Plus className="h-3.5 w-3.5" aria-hidden /> {label}
                          </span>
                          <span className="block text-[11px] text-slate-500">{hint}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {liveloClubSub && !itemsLocked ? (
                  <p className="text-xs text-slate-500">
                    Clube Livelo do cedente: bônus de{" "}
                    {Math.max(0, clampInt(liveloClubSub.monthlyBonusPoints)).toLocaleString("pt-BR")} pts/mês, sugerido ao
                    adicionar um clube Livelo.
                  </p>
                ) : liveloClubLoading ? (
                  <p className="text-xs text-slate-500">Carregando clube Livelo do cedente…</p>
                ) : null}
              </div>
            </StepSection>

            {/* 2. Companhia e milheiro */}
            <StepSection
              step={2}
              title="Companhia e milheiro"
              hint="Em qual companhia as milhas serão vendidas. O milheiro é o custo total dividido pelos pontos dela."
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label className={FIELD_LABEL}>Companhia</label>
                  <select
                    value={draft.ciaProgram || ""}
                    disabled={!!isReleased}
                    onChange={(e) => updateDraft({ ciaProgram: (e.target.value || null) as LoyaltyProgram | null })}
                    className={CONTROL_SELECT}
                  >
                    <option value="">Selecione…</option>
                    <option value="LATAM">LATAM</option>
                    <option value="SMILES">Smiles</option>
                    <option value="IBERIA">Iberia</option>
                  </select>
                  <p className="text-[11px] text-slate-500">Escolhida sozinha pelo destino dos itens.</p>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                  <div className={FIELD_LABEL}>Pontos para vender</div>
                  <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">{ptsMil.toLocaleString("pt-BR")}</div>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5">
                  <div className={FIELD_LABEL}>Milheiro de compra</div>
                  <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                    {fmtMoneyBR(totals?.costPerKiloCents || 0)}
                  </div>
                </div>
              </div>

              {activeContextLoading && draft.ciaProgram ? (
                <div className="mt-3 flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Verificando compra ativa…
                </div>
              ) : null}

              {!activeContextLoading && activeContext?.activePurchase && !isReleased ? (
                <div className="mt-4 rounded-2xl border border-indigo-200/90 bg-indigo-50/80 p-4">
                  <p className="text-sm font-semibold text-indigo-950">
                    A compra {activeContext.activePurchase.numero} já está liberada nesta companhia
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-indigo-900/90">
                    Para não distorcer o milheiro, lance as novas transferências e clubes naquela compra.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => router.push(`/dashboard/compras/${activeContext.activePurchase!.purchaseId}`)}
                      className={BTN_PRIMARY}
                    >
                      Abrir {activeContext.activePurchase.numero}
                    </button>
                    <button
                      type="button"
                      disabled={!!isReleased || cancelingActiveId === activeContext.activePurchase.purchaseId}
                      onClick={() => void cancelActivePurchaseWithoutImpact(activeContext.activePurchase!.purchaseId)}
                      className={BTN_SECONDARY}
                    >
                      {cancelingActiveId === activeContext.activePurchase.purchaseId ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : null}
                      Cancelar {activeContext.activePurchase.numero} sem impacto
                    </button>
                  </div>
                </div>
              ) : null}

              {!activeContextLoading &&
              remanescentePreview.remaining > 0 &&
              (draft.ciaProgram === "LATAM" || draft.ciaProgram === "SMILES") ? (
                <div className="mt-4 rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4">
                  <p className="text-sm text-amber-950">
                    A conta já tinha{" "}
                    <b className="tabular-nums">{remanescentePreview.remaining.toLocaleString("pt-BR")} pts</b>{" "}
                    {PROGRAM_LABEL[draft.ciaProgram]}
                    {remanescentePreview.mode === "active" ? ` (sobra da compra ${remanescentePreview.activeNumero})` : ""}.
                    Eles entram nesta compra para venda com o custo abaixo.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {remanescentePreview.mode === "active" ? (
                      <div className="rounded-xl border border-amber-200 bg-white px-3 py-2">
                        <div className={FIELD_LABEL}>Falta para lucro zero da compra anterior</div>
                        <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900">
                          {fmtMoneyBR(remanescentePreview.profitGap)}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label className={FIELD_LABEL}>Milheiro para esses pontos (R$)</label>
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
                            setSuggestedMilheiroCents(roundCents(Number(e.target.value || 0) * 100));
                          }}
                          className={CONTROL_INPUT_MONO}
                          placeholder="Ex.: 25,24"
                        />
                        {activeContext?.draftAvgMilheiroCents ? (
                          <p className="text-[11px] text-amber-900/80">
                            Média dos itens: {fmtMoneyBR(activeContext.draftAvgMilheiroCents)}
                          </p>
                        ) : null}
                      </div>
                    )}
                    <div className="space-y-1">
                      <label className={FIELD_LABEL}>Custo desses pontos (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={remanescentePreview.cost > 0 ? remanescentePreview.cost / 100 : ""}
                        disabled={!!isReleased}
                        onChange={(e) => {
                          remainingCostTouchedRef.current = true;
                          lastAutoRemainingKey.current = "";
                          setSuggestedRemainingCostCents(roundCents(Number(e.target.value || 0) * 100));
                        }}
                        className={CONTROL_INPUT_MONO}
                        placeholder={
                          remanescentePreview.mode === "active"
                            ? fmtMoneyBR(remanescentePreview.profitGap)
                            : fmtMoneyBR(costFromPointsAndMilheiro(remanescentePreview.remaining, remanescentePreview.mil))
                        }
                      />
                      {remanescentePreview.balanceMismatch ? (
                        <p className="text-[11px] text-amber-900/80">
                          A compra anterior registra {remanescentePreview.idRemaining.toLocaleString("pt-BR")} pts; vale o
                          saldo atual da conta.
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
            </StepSection>

            {/* 3. Saldos depois de liberar */}
            {cedenteSel ? (
              <StepSection
                step={3}
                title="Saldos depois de liberar"
                hint="Calculados sozinhos: saldo de hoje + o que entrou − o que saiu. Ajuste só se a conta mostrar outro número."
                action={
                  <button type="button" onClick={() => setShowAllBalances((v) => !v)} className={BTN_GHOST}>
                    {showAllBalances ? "Só os que mudam" : "Ver todos os programas"}
                  </button>
                }
              >
                <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full text-sm">
                    <thead className={TABLE_HEAD}>
                      <tr>
                        <th className="px-3 py-2">Programa</th>
                        <th className="px-3 py-2 text-right">Hoje</th>
                        <th className="px-3 py-2 text-right">Entra / sai</th>
                        <th className="px-3 py-2 text-right">Fica</th>
                        <th className="px-3 py-2 text-right">Ajustar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {balanceRows
                        .filter(([prog, , cur]) => {
                          const delta = computedExpected?.deltas[prog] || 0;
                          return showAllBalances || cur > 0 || delta !== 0 || !expectedAuto[prog];
                        })
                        .map(([prog, label, cur, value]) => {
                          const delta = computedExpected?.deltas[prog] || 0;
                          const auto = expectedAuto[prog];
                          return (
                            <tr key={prog}>
                              <td className="px-3 py-2 font-medium text-slate-900">{label}</td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-600">{cur.toLocaleString("pt-BR")}</td>
                              <td
                                className={cn(
                                  "px-3 py-2 text-right font-semibold tabular-nums",
                                  delta > 0 ? "text-emerald-700" : delta < 0 ? "text-rose-700" : "text-slate-400"
                                )}
                              >
                                {delta > 0 ? "+" : ""}
                                {delta.toLocaleString("pt-BR")}
                              </td>
                              <td className="px-3 py-2 text-right">
                                {auto ? (
                                  <span
                                    className={cn("font-bold tabular-nums", (value ?? 0) < 0 ? "text-rose-700" : "text-slate-900")}
                                    title={(value ?? 0) < 0 ? "Saldo negativo: confira os pontos que saíram" : undefined}
                                  >
                                    {(value ?? 0).toLocaleString("pt-BR")}
                                  </span>
                                ) : (
                                  <input
                                    type="number"
                                    value={value ?? ""}
                                    disabled={itemsLocked}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      const n = raw === "" ? null : Math.trunc(Number(raw) || 0);
                                      updateDraft({ [expectedKey[prog]]: n } as Partial<PurchaseDraft>);
                                    }}
                                    className="w-32 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-right font-mono text-sm tabular-nums"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-500">
                                  <input
                                    type="checkbox"
                                    checked={!auto}
                                    disabled={itemsLocked}
                                    onChange={(e) => setExpectedAuto((s) => ({ ...s, [prog]: !e.target.checked }))}
                                    className="rounded border-slate-300"
                                  />
                                  à mão
                                </label>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </StepSection>
            ) : null}

            {/* Custos fixos */}
            <div className={cn(SECTION, "p-4")}>
              <button
                type="button"
                onClick={() => setFixosOpen((v) => !v)}
                className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-left text-sm"
              >
                <span className="font-semibold text-slate-900">Custos fixos e observação</span>
                <span className="text-slate-600">
                  Taxa cedente <b className="tabular-nums">{fmtMoneyBR(draft.cedentePayCents)}</b> · Caixa Vias{" "}
                  <b className="tabular-nums">{fmtMoneyBR(draft.caixaViasAereasCents)}</b> · Comissão{" "}
                  <b className="tabular-nums">
                    {(draft.vendorCommissionBps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%
                  </b>{" "}
                  · Meta = milheiro + <b className="tabular-nums">{fmtMoneyBR(draft.targetMarkupCents)}</b>
                </span>
                <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-indigo-700">
                  {fixosOpen ? "Fechar" : "Editar"}
                  <ChevronDown className={cn("h-3.5 w-3.5 transition", fixosOpen && "rotate-180")} aria-hidden />
                </span>
              </button>
              {fixosOpen ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(
                    [
                      ["cedentePayCents", "Taxa do cedente (R$)", DEFAULT_CEDENTE_PAY_CENTS, "Paga ao dono da conta."],
                      ["targetMarkupCents", "Markup da meta (R$/milheiro)", DEFAULT_TARGET_MARKUP_CENTS, "Meta de venda = milheiro + isto."],
                      ["caixaViasAereasCents", "Caixa Vias Aéreas (R$)", DEFAULT_CAIXA_VIAS_AEREAS_CENTS, "Entra no custo e no milheiro."],
                    ] as const
                  ).map(([field, label, def, hint]) => (
                    <div key={field} className="space-y-1">
                      <label className={FIELD_LABEL}>{label}</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={(draft[field] as number) / 100}
                        disabled={itemsLocked}
                        onChange={(e) =>
                          updateDraft({ [field]: Math.max(0, roundCents(Number(e.target.value || 0) * 100)) } as Partial<PurchaseDraft>)
                        }
                        onKeyDown={(e) => {
                          if (e.key === "-" || e.key === "e" || e.key === "E") e.preventDefault();
                        }}
                        className={CONTROL_INPUT_MONO}
                      />
                      <p className="text-[11px] text-slate-500">
                        {hint} Padrão {fmtMoneyBR(def)}.
                      </p>
                    </div>
                  ))}
                  <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                    <label className={FIELD_LABEL}>Observação</label>
                    <input
                      value={draft.note || ""}
                      disabled={itemsLocked}
                      onChange={(e) => updateDraft({ note: e.target.value })}
                      className={CONTROL_INPUT}
                      placeholder="Opcional"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 sm:col-span-2 lg:col-span-3">
                    A comissão do vendedor vem das{" "}
                    <a href="/dashboard/configuracoes" className="font-medium text-indigo-700 hover:underline">
                      Configurações
                    </a>
                    .
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {/* Lateral: resumo + liberar */}
          <aside className="space-y-3 xl:sticky xl:top-4 xl:self-start">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Wallet className="h-4 w-4 text-slate-400" strokeWidth={2} aria-hidden />
                Resumo
                {draft.ciaProgram ? (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {PROGRAM_LABEL[draft.ciaProgram]}
                  </span>
                ) : null}
              </div>

              <div className="mt-3 rounded-xl bg-slate-900 px-4 py-3 text-white">
                <div className="text-[11px] font-medium text-slate-300">Custo total</div>
                <div className="text-2xl font-bold tabular-nums">{fmtMoneyBR(totals?.totalCostCents || 0)}</div>
                <div className="mt-1 text-xs text-slate-300">
                  {ptsMil.toLocaleString("pt-BR")} pts para vender
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="text-[11px] text-slate-500">Milheiro</div>
                  <div className="text-lg font-bold tabular-nums text-slate-900">{fmtMoneyBR(totals?.costPerKiloCents || 0)}</div>
                </div>
                <div className={cn("rounded-xl border px-3 py-2", metaBelow ? "border-rose-200 bg-rose-50" : "border-emerald-100 bg-emerald-50")}>
                  <div className="text-[11px] text-slate-500">Vender acima de</div>
                  <div className={cn("text-lg font-bold tabular-nums", metaBelow ? "text-rose-800" : "text-emerald-900")}>
                    {fmtMoneyBR(totals?.targetPerKiloCents || 0)}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-1.5 text-sm">
                <Row label="Itens" value={fmtMoneyBR(Math.max(0, (totals?.subtotalCostCents || 0) - (draft.cedentePayCents || 0) - (draft.remainingCostCents || 0)))} />
                {draft.remainingCostCents > 0 ? <Row label="Pontos que já estavam" value={fmtMoneyBR(draft.remainingCostCents)} /> : null}
                <Row label="Taxa do cedente" value={fmtMoneyBR(draft.cedentePayCents || 0)} />
                <Row label="Comissão" value={fmtMoneyBR(totals?.vendorCommissionCents || 0)} />
                <Row label="Caixa Vias Aéreas" value={fmtMoneyBR(draft.caixaViasAereasCents || 0)} />
              </div>
            </div>

            {!isReleased ? (
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
                <div className="text-sm font-semibold text-slate-900">Antes de liberar</div>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {checklist.map((c) => (
                    <li key={c.label} className={cn("flex items-center gap-2", c.ok ? "text-slate-700" : "text-slate-400")}>
                      {c.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
                      ) : (
                        <span className="h-4 w-4 rounded-full border-2 border-slate-300" aria-hidden />
                      )}
                      {c.label}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[11px] text-slate-500">
                  Ao liberar, os saldos do cedente passam a ser os da coluna “Fica”.
                </p>
              </div>
            ) : null}
          </aside>
        </div>
      )}

      {draft ? (
        <div className="fixed inset-x-3 bottom-3 z-20 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-2.5 text-sm shadow-lg backdrop-blur xl:hidden">
          <span className="text-slate-600">
            Total <b className="tabular-nums text-slate-900">{fmtMoneyBR(totals?.totalCostCents || 0)}</b>
          </span>
          <span className="text-slate-600">
            Milheiro <b className="tabular-nums text-slate-900">{fmtMoneyBR(totals?.costPerKiloCents || 0)}</b>
          </span>
          <span className="hidden text-slate-600 sm:inline">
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

const ITEM_TYPE_META: Record<Exclude<PurchaseItemType, "CLUB">, { label: string; tone: string }> = {
  TRANSFER: { label: "Transferência", tone: "bg-sky-100 text-sky-700" },
  POINTS_BUY: { label: "Compra de pontos", tone: "bg-emerald-100 text-emerald-700" },
  ADJUSTMENT: { label: "Ajuste", tone: "bg-slate-100 text-slate-600" },
  EXTRA_COST: { label: "Custo extra", tone: "bg-amber-100 text-amber-700" },
};

function ProgramSelect(props: {
  value: LoyaltyProgram | null | undefined;
  disabled: boolean;
  onChange: (v: LoyaltyProgram | null) => void;
}) {
  return (
    <select
      value={props.value || ""}
      disabled={props.disabled}
      onChange={(e) => props.onChange((e.target.value || null) as LoyaltyProgram | null)}
      className={CONTROL_SELECT}
    >
      <option value="">—</option>
      <option value="LIVELO">Livelo</option>
      <option value="ESFERA">Esfera</option>
      <option value="LATAM">LATAM</option>
      <option value="SMILES">Smiles</option>
      <option value="IBERIA">Iberia</option>
    </select>
  );
}

/* Item da compra (transferência, compra de pontos, ajuste, custo extra) */
function ItemCard(props: {
  it: PurchaseItem;
  realIdx: number;
  allowManual: boolean;
  locked: boolean;
  onUpdateItem: (realIdx: number, patch: Partial<PurchaseItem>) => void;
  onRemoveItem: (realIdx: number) => void;
  onToggleAllowManual: (v: boolean) => void;
}) {
  const { it, realIdx, allowManual, locked, onUpdateItem, onRemoveItem, onToggleAllowManual } = props;
  const up = (patch: Partial<PurchaseItem>) => onUpdateItem(realIdx, patch);
  const type = (it.type === "CLUB" ? "TRANSFER" : it.type) as Exclude<PurchaseItemType, "CLUB">;
  const meta = ITEM_TYPE_META[type];
  const hasPoints = type !== "EXTRA_COST";
  const hasBonus = type === "TRANSFER" || type === "POINTS_BUY";
  const final = clampInt(it.pointsFinal);
  const TypeIcon = type === "TRANSFER" ? ArrowRightLeft : type === "POINTS_BUY" ? ShoppingCart : type === "EXTRA_COST" ? Coins : Pencil;

  const summary =
    type === "TRANSFER"
      ? `${it.programFrom ? PROGRAM_LABEL[it.programFrom] : "?"} → ${it.programTo ? PROGRAM_LABEL[it.programTo] : "?"}`
      : type === "EXTRA_COST"
        ? it.title || "Custo extra"
        : `${meta.label}${it.programTo ? ` · ${PROGRAM_LABEL[it.programTo]}` : ""}`;

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", meta.tone)}>
            <TypeIcon className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900">{summary}</div>
            <div className="text-xs text-slate-500">
              {hasPoints ? (
                <>
                  <b className={cn("tabular-nums", final < 0 ? "text-rose-700" : "text-slate-700")}>
                    {final.toLocaleString("pt-BR")} pts
                  </b>
                  {it.programTo ? ` na ${PROGRAM_LABEL[it.programTo]}` : ""} ·{" "}
                </>
              ) : null}
              custo {fmtMoneyBR(it.amountCents || 0)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <select
            value={type}
            disabled={locked}
            onChange={(e) => up({ type: e.target.value as PurchaseItemType })}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600"
            aria-label="Tipo do item"
          >
            {(Object.keys(ITEM_TYPE_META) as Array<keyof typeof ITEM_TYPE_META>).map((k) => (
              <option key={k} value={k}>
                {ITEM_TYPE_META[k].label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onRemoveItem(realIdx)}
            disabled={locked}
            className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
            title="Remover"
            aria-label="Remover item"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {type === "TRANSFER" ? (
          <div className="space-y-1">
            <label className={FIELD_LABEL}>De</label>
            <ProgramSelect value={it.programFrom} disabled={locked} onChange={(v) => up({ programFrom: v })} />
          </div>
        ) : null}
        {hasPoints ? (
          <div className="space-y-1">
            <label className={FIELD_LABEL}>{type === "TRANSFER" ? "Para" : "Programa"}</label>
            <ProgramSelect value={it.programTo} disabled={locked} onChange={(v) => up({ programTo: v })} />
          </div>
        ) : (
          <div className="space-y-1 sm:col-span-2 lg:col-span-3">
            <label className={FIELD_LABEL}>Descrição</label>
            <input
              value={it.title}
              disabled={locked}
              onChange={(e) => up({ title: e.target.value })}
              className={CONTROL_INPUT}
              placeholder="Ex.: taxa de transferência"
            />
          </div>
        )}
        {hasPoints ? (
          <div className="space-y-1">
            <label className={FIELD_LABEL}>
              {type === "TRANSFER" ? "Pontos enviados" : type === "POINTS_BUY" ? "Pontos comprados" : "Pontos (+/−)"}
            </label>
            <input
              type="number"
              value={it.pointsBase}
              disabled={locked}
              onChange={(e) => up({ pointsBase: clampInt(e.target.value) })}
              className={CONTROL_INPUT_MONO}
            />
          </div>
        ) : null}
        {hasBonus ? (
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Bônus</label>
            <div className="flex gap-1.5">
              <input
                type="number"
                value={it.bonusValue ?? 0}
                disabled={locked || !it.bonusMode}
                onChange={(e) => up({ bonusValue: clampInt(e.target.value) })}
                className={cn(CONTROL_INPUT_MONO_FLEX, "min-w-0 disabled:opacity-50")}
              />
              <select
                value={it.bonusMode || ""}
                disabled={locked}
                onChange={(e) => up({ bonusMode: e.target.value as PurchaseItem["bonusMode"] })}
                className="w-[4.5rem] shrink-0 rounded-xl border border-slate-200 bg-white px-1.5 text-sm"
                title="% sobre os pontos ou pontos fixos"
              >
                <option value="">sem</option>
                <option value="PERCENT">%</option>
                <option value="TOTAL">+pts</option>
              </select>
            </div>
          </div>
        ) : null}
        <div className="space-y-1">
          <label className={FIELD_LABEL}>Custo (R$)</label>
          <input
            type="number"
            value={(it.amountCents || 0) / 100}
            disabled={locked}
            onChange={(e) => up({ amountCents: roundCents(Number(e.target.value || 0) * 100) })}
            className={CONTROL_INPUT_MONO}
          />
        </div>
      </div>

      {hasPoints ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden />
          {type === "ADJUSTMENT" ? "Ajuste de" : "Chegam"}{" "}
          <b className="tabular-nums text-slate-900">{final.toLocaleString("pt-BR")} pts</b>
          {it.programTo ? <> na {PROGRAM_LABEL[it.programTo]}</> : null}
          {type === "TRANSFER" && it.pointsDebitedFromOrigin > 0 && it.programFrom ? (
            <span className="text-slate-500">
              · saem {clampInt(it.pointsDebitedFromOrigin).toLocaleString("pt-BR")} da {PROGRAM_LABEL[it.programFrom]}
            </span>
          ) : null}
        </div>
      ) : null}

      <details className="mt-2">
        <summary className="cursor-pointer select-none text-xs font-medium text-slate-500 hover:text-slate-800">
          Mais opções
        </summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {hasPoints ? (
            <div className="space-y-1">
              <label className={FIELD_LABEL}>Nome do item</label>
              <input value={it.title} disabled={locked} onChange={(e) => up({ title: e.target.value })} className={CONTROL_INPUT} />
            </div>
          ) : null}
          <div className="space-y-1">
            <label className={FIELD_LABEL}>Observação</label>
            <input
              value={it.details || ""}
              disabled={locked}
              onChange={(e) => up({ details: e.target.value })}
              className={CONTROL_INPUT}
              placeholder="Campanha, nº do pedido…"
            />
          </div>
          {type === "TRANSFER" ? (
            <>
              <div className="space-y-1">
                <label className={FIELD_LABEL}>Saem da origem (pts)</label>
                <input
                  type="number"
                  value={it.pointsDebitedFromOrigin}
                  disabled={locked}
                  onChange={(e) => up({ pointsDebitedFromOrigin: clampInt(e.target.value) })}
                  className={CONTROL_INPUT_MONO}
                />
              </div>
              <div className="space-y-1">
                <label className={FIELD_LABEL}>Forma</label>
                <select
                  value={it.transferMode || ""}
                  disabled={locked}
                  onChange={(e) => up({ transferMode: (e.target.value || null) as TransferMode | null })}
                  className={CONTROL_SELECT}
                >
                  <option value="">—</option>
                  <option value="FULL_POINTS">Só pontos</option>
                  <option value="POINTS_PLUS_CASH">Pontos + dinheiro</option>
                </select>
              </div>
            </>
          ) : null}
          {hasPoints ? (
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <input
                  type="checkbox"
                  checked={allowManual}
                  disabled={locked}
                  onChange={(e) => onToggleAllowManual(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Total à mão
              </label>
              <input
                type="number"
                value={it.pointsFinal}
                disabled={locked || !allowManual}
                onChange={(e) => up({ pointsFinal: clampInt(e.target.value) })}
                className={cn(CONTROL_INPUT_MONO, "disabled:opacity-50")}
              />
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}
