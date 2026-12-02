"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Banknote,
  Calculator,
  Eye,
  FileDown,
  Info,
  RefreshCw,
  RotateCcw,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { qualifiesC1BonusDate, qualifiesWeekendC1Bonus } from "@/lib/payouts/employeeCommissionRates";
import PixDestinoConfirmModal, { type PixDestinoView } from "@/components/PixDestinoConfirmModal";

type Basis = "SALE_DATE" | "PURCHASE_FINALIZED";

/** Base fixa na API de comissões (UI não expõe alternativa). */
const PAYOUT_BASIS: Basis = "SALE_DATE";

type UserLite = { id: string; name: string; login: string; role?: string };
type PaidByLite = { id: string; name: string } | null;

type MonthlyBonusPart = {
  kind: "meta" | "card" | "individual" | "recruit" | "attendance";
  title: string;
  detail: string;
  grossCents: number;
  taxCents: number;
  netCents: number;
};

type Breakdown = {
  commission1Cents: number; // 1%
  commission2Cents?: number; // bônus
  commission3RateioCents?: number; // rateio
  salesCount: number;
  taxPercent: number; // 8
  basis?: Basis;
};

type PayoutRow = {
  id: string;
  team: string;
  date: string; // YYYY-MM-DD
  userId: string;

  grossProfitCents: number; // C1+C2+C3 (bruto)
  tax7Cents: number; // 8% (nome legado)
  feeCents: number; // reembolso taxa
  netPayCents: number;
  discountCents?: number;
  balcaoCommissionCents?: number;
  monthlyBonusGrossCents?: number;
  monthlyBonusTaxCents?: number;
  monthlyBonusNetCents?: number;
  monthlyBonusParts?: MonthlyBonusPart[];

  breakdown: Breakdown | null;

  paidAt: string | null;
  paidById: string | null;
  interPix?: {
    status: string;
    interStatus?: string | null;
    codigoSolicitacao?: string | null;
    errorMessage?: string | null;
  } | null;

  user: UserLite;
  paidBy: PaidByLite;
};

type DayTotals = {
  gross: number;
  tax: number;
  fee: number;
  net: number;
  balcaoCommission?: number;
  paid: number;
  pending: number;
};

type OverdueByDay = {
  date: string;
  rowsCount: number;
  totalNetCents: number;
  maxHoursLate: number;
};

type OverdueAlert = {
  hasOverdue: boolean;
  rowsCount: number;
  daysCount: number;
  totalNetCents: number;
  oldestDate: string | null;
  byDay: OverdueByDay[];
};

type DayResponse = {
  ok: true;
  date: string;
  rows: PayoutRow[];
  totals: DayTotals;
  overdue?: OverdueAlert;
  monthlyBonusMonth?: string | null;
  viewer?: { isAdmin: boolean; meId: string; asUserId: string | null };
  teamUsers?: UserLite[];
};

type DetailSaleLine = {
  ref: { type: "sale"; id: string };
  numero: string;
  locator: string | null;
  date: string;
  sellerId: string | null;
  seller: UserLite | null;
  cliente: { id: string; identificador: string; nome: string } | null;
  cedente: { id: string; identificador: string; nomeCompleto: string } | null;
  purchase: { id: string; numero: string } | null;
  feeCardLabel: string | null;
  role: { seller: boolean; feePayer: boolean };
  feePayer: {
    resolvedUserId: string | null;
    source: "card" | "fallback" | "company" | "none";
    ignoredCompanyCard: boolean;
  };
  points: number;
  pointsValueCents: number;
  milheiroNoFeeCents?: number;
  metaMilheiroCents?: number;
  c1Cents: number;
  c2Cents: number;
  c3Cents: number;
  feeCents: number;
  saleFeeCents: number;
};

type DetailRateioLine = {
  ref: { type: "rateio"; purchaseId: string };
  purchase: { id: string; numero: string };
  cedente: { id: string; identificador: string; nomeCompleto: string } | null;
  owner: { id: string; name: string; login: string } | null;
  profitLiquidoCents: number;
  shareBps: number;
  c3Cents: number;
  mode: "snapshot" | "computed";
  salesCount: number;
  soldPoints: number;
  salesTotalCents: number;
  finalizedAt: string | null;
};

type DetailsResponse = {
  ok: true;
  scope: "day" | "month";
  date: string;
  month: string;
  user: UserLite | null;
  payout: {
    id: string;
    team: string;
    date: string;
    userId: string;
    grossProfitCents: number;
    tax7Cents: number;
    feeCents: number;
    netPayCents: number;
    paidAt: string | null;
    paidById: string | null;
    paidBy: PaidByLite;
  } | null;
  breakdown: Breakdown | null;
  explain: unknown;
  lines?: { sales?: DetailSaleLine[]; rateio?: DetailRateioLine[] };
  audit?: {
    linesGrossCents: number;
    payoutGrossCents: number;
    diffGrossCents: number;
    linesC1Cents?: number;
    payoutC1Cents?: number;
    diffC1Cents?: number;
    linesC2Cents?: number;
    payoutC2Cents?: number;
    diffC2Cents?: number;
    linesFeeCents: number;
    payoutFeeCents: number;
    diffFeeCents: number;
    linesC3Cents?: number;
    payoutC3Cents?: number;
    diffC3Cents?: number;
  } | null;
  note?: string;
};

function fmtMoneyBR(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}
function fmtInt(n: number) {
  return new Intl.NumberFormat("pt-BR").format(n || 0);
}

function centsToInput(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function toCentsFromInput(s: string) {
  const cleaned = (s || "").trim();
  if (!cleaned) return 0;
  const normalized = cleaned.replace(/\./g, "").replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100)) : 0;
}

function firstName(full?: string, fallback?: string) {
  const s = String(full || "").trim();
  if (!s) return fallback || "-";
  const p = s.split(/\s+/)[0];
  return p || fallback || "-";
}

function todayISORecife() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Recife",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(d)
    .reduce<Record<string, string>>((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function monthFromISODate(dateISO: string) {
  return String(dateISO || "").slice(0, 7);
}

function fmtDateTimeBR(iso?: string | null) {
  if (!iso) return "-";
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("pt-BR");
}

function fmtDateBR(isoDate?: string | null) {
  if (!isoDate) return "-";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate));
  if (!m) return String(isoDate);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function feeSourceLabel(line: DetailSaleLine) {
  if (!line.feeCents) return "-";
  if (line.feePayer.source === "card") return "cartão identificado";
  if (line.feePayer.source === "fallback") return "fallback vendedor";
  return "cartão";
}

async function apiGet<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store", credentials: "include" });

  let json: { ok?: boolean; error?: string } | null = null;
  try {
    json = (await res.json()) as { ok?: boolean; error?: string };
  } catch {}

  if (!res.ok || !json?.ok) {
    const msg =
      json?.error ||
      (res.status === 401 || res.status === 403
        ? "Não autenticado/sem permissão (cookie tm.session não chegou)"
        : `Erro (${res.status})`);
    throw new Error(msg);
  }

  return json as T;
}

async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    cache: "no-store",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : "{}",
  });

  let json: { ok?: boolean; error?: string } | null = null;
  try {
    json = (await res.json()) as { ok?: boolean; error?: string };
  } catch {}

  if (!res.ok || !json?.ok) {
    const msg =
      json?.error ||
      (res.status === 401 || res.status === 403
        ? "Não autenticado/sem permissão (cookie tm.session não chegou)"
        : `Erro (${res.status})`);
    throw new Error(msg);
  }

  return json as T;
}

async function readApiError(res: Response) {
  const payload = (await res.json().catch(() => null)) as { error?: string } | null;
  return payload?.error || `Erro (${res.status})`;
}

function getErrorMessage(e: unknown, fallback: string) {
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

const FIELD_LABEL = "text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const CONTROL_INPUT =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const CONTROL_SELECT =
  "h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10 sm:min-w-[12rem]";

function KPI({
  label,
  value,
  emphasis = "default",
}: {
  label: string;
  value: string;
  emphasis?: "default" | "net" | "profit";
}) {
  const bar =
    emphasis === "net"
      ? "bg-emerald-500"
      : emphasis === "profit"
        ? "bg-sky-500"
        : "bg-slate-300";

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50/70 p-3.5 shadow-sm shadow-slate-200/35">
      <div className={cn("absolute left-0 top-0 h-full w-1 rounded-r", bar)} aria-hidden />
      <div className="pl-2.5">
        <div className="text-[10px] font-semibold uppercase leading-snug tracking-wide text-slate-500">
          {label}
        </div>
        <div className="mt-1.5 text-sm font-bold tabular-nums tracking-tight text-slate-900">{value}</div>
      </div>
    </div>
  );
}

type CommissionKind = "all" | "c1" | "c2" | "c3" | "fee" | "bonus";

const COMMISSION_KIND_LABEL: Record<CommissionKind, string> = {
  all: "Detalhes do dia",
  c1: "C1",
  c2: "C2",
  c3: "C3",
  fee: "Taxa embarque",
  bonus: "Bônus extra",
};

function c1KindShort(dateISO: string) {
  if (qualifiesWeekendC1Bonus(dateISO)) return "1,5% no sábado/domingo (C1 +50%)";
  if (qualifiesC1BonusDate(dateISO)) return "1,5% no feriado validado (C1 +50%)";
  return "1% sobre valor dos pontos";
}

const COMMISSION_KIND_SHORT: Record<CommissionKind, string> = {
  all: "Todas as vendas (C1, C2, taxa de embarque e cartão usado) e rateios de compras",
  c1: "1% sobre valor dos pontos",
  c2: "Bônus acima da meta",
  c3: "Rateio de compra finalizada",
  fee: "Reembolso do cartão",
  bonus: "Meta do mês anterior e cashback do cartão",
};

function filterSalesByKind(sales: DetailSaleLine[], kind: CommissionKind) {
  if (kind === "bonus") return [];
  if (kind === "all")
    return sales.filter((s) => (s.c1Cents || 0) + (s.c2Cents || 0) + (s.feeCents || 0) > 0 || s.role.seller);
  if (kind === "c1") return sales.filter((s) => (s.c1Cents || 0) > 0);
  if (kind === "c2") return sales.filter((s) => (s.c2Cents || 0) > 0);
  if (kind === "fee") return sales.filter((s) => (s.feeCents || 0) > 0);
  return sales;
}

function saleKindAmount(line: DetailSaleLine, kind: CommissionKind) {
  if (kind === "all") return (line.c1Cents || 0) + (line.c2Cents || 0) + (line.feeCents || 0);
  if (kind === "c1") return line.c1Cents || 0;
  if (kind === "c2") return line.c2Cents || 0;
  if (kind === "fee") return line.feeCents || 0;
  return 0;
}

function fmtMilheiro(cents: number) {
  if (!cents) return "-";
  return fmtMoneyBR(cents);
}

function accountLabel(line: DetailSaleLine) {
  const id = line.cedente?.identificador || line.cliente?.identificador;
  const name = line.cedente?.nomeCompleto || line.cliente?.nome;
  if (id && name) return { primary: id, secondary: name };
  if (id) return { primary: id, secondary: line.purchase?.numero ? `Compra ${line.purchase.numero}` : "" };
  return { primary: "-", secondary: line.purchase?.numero ? `Compra ${line.purchase.numero}` : "" };
}

function shareBpsLabel(bps: number) {
  const pct = (bps || 0) / 100;
  return `${pct.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
}

function ClickableMoney({
  cents,
  onClick,
  className,
}: {
  cents: number;
  onClick?: () => void;
  className?: string;
}) {
  const clickable = (cents || 0) > 0 && !!onClick;
  if (!clickable) {
    return <span className={cn("tabular-nums text-slate-800", className)}>{fmtMoneyBR(cents)}</span>;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg px-1 py-0.5 font-medium tabular-nums text-slate-900 underline decoration-slate-300 decoration-dotted underline-offset-2 transition hover:bg-slate-100 hover:decoration-slate-500",
        className
      )}
      title="Ver vendas que compõem este valor"
    >
      {fmtMoneyBR(cents)}
    </button>
  );
}

function ClickableMoneyCell({
  cents,
  onClick,
  className,
}: {
  cents: number;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <td className={cn("px-4 py-3 tabular-nums", className)}>
      <ClickableMoney cents={cents} onClick={onClick} />
    </td>
  );
}

function Pill({ kind, text }: { kind: "ok" | "warn" | "muted"; text: string }) {
  const cls =
    kind === "ok"
      ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80"
      : kind === "warn"
        ? "bg-amber-50 text-amber-900 ring-1 ring-amber-200/80"
        : "bg-slate-100 text-slate-700 ring-1 ring-slate-200/80";

  return (
    <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold", cls)}>{text}</span>
  );
}

function MobileStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-sm font-medium text-slate-900">{value}</div>
    </div>
  );
}

function impostoTotalCents(r: PayoutRow) {
  return (r.tax7Cents || 0) + (r.monthlyBonusTaxCents || 0);
}

/**
 * ✅ REGRA FINAL (sem duplicar):
 * - "Lucro s/ taxa" = bruto - imposto + comissão balcão + bônus líquido
 * - "A pagar (líquido)" = netPay + comissão balcão + bônus líquido − descontos
 */
function lucroSemTaxaEmbarqueCents(r: PayoutRow) {
  return (
    (r.grossProfitCents || 0) -
    (r.tax7Cents || 0) +
    (r.balcaoCommissionCents || 0) +
    (r.monthlyBonusNetCents || 0)
  );
}

function liquidoComBalcaoCents(r: PayoutRow) {
  const brutoLiquido =
    (r.netPayCents || 0) +
    (r.balcaoCommissionCents || 0) +
    (r.monthlyBonusNetCents || 0);
  return Math.max(0, brutoLiquido - (r.discountCents || 0));
}

function c123FromBreakdown(b: Breakdown | null | undefined) {
  return {
    c1: b?.commission1Cents ?? 0,
    c2: b?.commission2Cents ?? 0,
    c3: b?.commission3RateioCents ?? 0,
  };
}

export default function ComissoesFuncionariosClient() {
  const AUTO_COMPUTE_MS = 2 * 60 * 1000; // 2 min

  const [date, setDate] = useState<string>(() => todayISORecife());

  const [day, setDay] = useState<DayResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [computing, setComputing] = useState(false);

  const [payingKey, setPayingKey] = useState<string | null>(null);
  const [discountDrafts, setDiscountDrafts] = useState<Record<string, string>>({});

  const [toast, setToast] = useState<{ title: string; desc?: string } | null>(null);

  // ===== Modal origem (valor clicado) =====
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailUser, setDetailUser] = useState<UserLite | null>(null);
  const [detailKind, setDetailKind] = useState<CommissionKind>("c1");
  const [detailDate, setDetailDate] = useState<string>(() => todayISORecife());
  const [details, setDetails] = useState<DetailsResponse | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailBonusParts, setDetailBonusParts] = useState<MonthlyBonusPart[]>([]);

  const [reportMonth, setReportMonth] = useState<string>(() =>
    monthFromISODate(todayISORecife())
  );
  const [reportUserId, setReportUserId] = useState<string>("");
  const [downloadingPdfKey, setDownloadingPdfKey] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [asUserId, setAsUserId] = useState("");
  const [teamUsers, setTeamUsers] = useState<UserLite[]>([]);
  const [pixModal, setPixModal] = useState<{
    date: string;
    userId: string;
    amountCents: number;
    destino: PixDestinoView;
  } | null>(null);

  const today = useMemo(() => todayISORecife(), []);
  const isFutureOrToday = useMemo(() => date >= today, [date, today]);
  const isClosedDay = useMemo(() => date < today, [date, today]);
  const canCompute = useMemo(() => date <= today, [date, today]);
  const isToday = useMemo(() => date === today, [date, today]);

  const computeTitle = useMemo(() => {
    if (date > today) return "Não computa datas futuras";
    if (date === today) return "Hoje: recalcula durante o dia (pode mudar)";
    return "Dia fechado: recalcular é seguro";
  }, [date, today]);

  const canManage = isAdmin && !asUserId;

  async function loadDay(d = date) {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ date: d });
      if (asUserId) qs.set("asUserId", asUserId);
      const data = await apiGet<DayResponse>(
        `/api/payouts/funcionarios/day?${qs.toString()}`
      );
      setDay(data);
      if (data.viewer) setIsAdmin(Boolean(data.viewer.isAdmin));
      if (Array.isArray(data.teamUsers) && data.teamUsers.length) setTeamUsers(data.teamUsers);
      const drafts: Record<string, string> = {};
      for (const r of data.rows || []) {
        drafts[r.userId] = centsToInput(r.discountCents || 0);
      }
      setDiscountDrafts(drafts);
    } catch (e: unknown) {
      setDay({
        ok: true,
        date: d,
        rows: [],
        totals: { gross: 0, tax: 0, fee: 0, net: 0, paid: 0, pending: 0 },
      });
      setToast({
        title: "Não foi possível carregar o dia",
        desc: getErrorMessage(e, "Falha ao carregar o dia."),
      });
    } finally {
      setLoading(false);
    }
  }

  async function computeDay(d = date, opts?: { force?: boolean }) {
    setComputing(true);
    const force = opts?.force ?? true;

    try {
      await apiPost<{ ok: boolean }>(`/api/payouts/funcionarios/compute`, {
        date: d,
        basis: PAYOUT_BASIS,
        force,
      });

      await loadDay(d);

      setToast({
        title: force ? "Dia recalculado!" : "Dia computado!",
        desc: d,
      });
    } catch (e: unknown) {
      setToast({ title: "Falha ao computar o dia", desc: getErrorMessage(e, "Falha ao computar.") });
    } finally {
      setComputing(false);
    }
  }

  async function computeDaySilent(d: string) {
    try {
      await apiPost<{ ok: boolean }>(`/api/payouts/funcionarios/compute`, {
        date: d,
        basis: PAYOUT_BASIS,
        force: false,
      });
    } catch {}
  }

  async function payRow(d: string, userId: string, via: "local" | "inter") {
    if (via === "inter") {
      setPayingKey(`${d}|${userId}`);
      try {
        const res = await fetch(
          `/api/payouts/funcionarios/pix-destino?date=${encodeURIComponent(d)}&userId=${encodeURIComponent(userId)}`,
          { cache: "no-store", credentials: "include" }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          throw new Error(json?.error || "Não deu para conferir o PIX.");
        }
        setPixModal({ date: d, userId, amountCents: json.amountCents, destino: json.destino });
      } catch (e: unknown) {
        setToast({ title: "Falha ao conferir PIX", desc: getErrorMessage(e, "Falha ao conferir PIX.") });
      } finally {
        setPayingKey(null);
      }
      return;
    }
    await sendPay(d, userId, "local");
  }

  async function sendPay(d: string, userId: string, via: "local" | "inter") {
    const key = `${d}|${userId}`;
    setPayingKey(key);
    try {
      const out = await apiPost<{
        ok: true;
        via?: string;
        paid?: boolean;
        awaitingApproval?: boolean;
      }>(`/api/payouts/funcionarios/pay`, { date: d, userId, via });
      await loadDay(d);

      if (detailOpen && detailUser?.id === userId) {
        await loadDetails(d, userId);
      }

      setPixModal(null);
      setToast(
        via === "inter" && out.awaitingApproval
          ? {
              title: "PIX enviado",
              desc: "Aguardando aprovação no Internet Banking do Inter (Aprovar). Confira o nome do recebedor lá.",
            }
          : via === "inter"
            ? { title: "PIX pago", desc: `Comissão enviada pelo Inter em ${d}.` }
            : { title: "Pago!", desc: `Pagamento marcado para ${d}.` }
      );
    } catch (e: unknown) {
      setToast({ title: "Falha ao pagar", desc: getErrorMessage(e, "Falha ao pagar.") });
    } finally {
      setPayingKey(null);
    }
  }

  async function payAllPending(d: string, via: "local" | "inter") {
    const pending = (day?.rows || []).filter((r) => {
      const isMissing = String(r.id || "").startsWith("missing:");
      const isPaid = !!r.paidById;
      const awaitingInter =
        r.interPix?.status === "AWAITING_APPROVAL" ||
        r.interPix?.status === "PROCESSING" ||
        r.interPix?.status === "CREATED";
      return !isMissing && !isPaid && !awaitingInter;
    });

    if (d >= todayISORecife()) {
      setToast({
        title: "Dia ainda aberto",
        desc: "Só paga dia fechado (anterior a hoje).",
      });
      return;
    }

    if (!pending.length) {
      setToast({ title: "Nada para pagar", desc: "Não há pendências neste dia." });
      return;
    }

    if (
      !confirm(
        via === "inter"
          ? `Enviar PIX pelo Inter para ${pending.length} funcionário(s) do dia ${fmtDateBR(d)}?`
          : `Marcar como pago ${pending.length} funcionário(s) do dia ${fmtDateBR(d)}?`
      )
    ) {
      return;
    }

    setPayingKey("__all__");
    try {
      const out = await apiPost<{
        ok: true;
        paidCount?: number;
        awaitingCount?: number;
        via?: string;
      }>(`/api/payouts/funcionarios/pay`, {
        date: d,
        payAll: true,
        via,
      });
      await loadDay(d);
      setToast({
        title: out.via === "inter" ? "PIX enviado" : "Pagamentos marcados!",
        desc: `${out.paidCount ?? pending.length} pago(s)${
          out.awaitingCount ? ` · ${out.awaitingCount} aguardando Inter` : ""
        } em ${d}.`,
      });
    } catch (e: unknown) {
      setToast({ title: "Falha ao pagar todos", desc: getErrorMessage(e, "Falha ao pagar.") });
    } finally {
      setPayingKey(null);
    }
  }

  async function saveDiscount(d: string, userId: string, isMissing: boolean, isPaid: boolean) {
    if (isMissing) {
      setToast({
        title: "Compute o dia antes",
        desc: "Só é possível lançar desconto depois de existir o payout do funcionário.",
      });
      return;
    }
    if (isPaid) return;

    const discountCents = toCentsFromInput(discountDrafts[userId] || "0");
    const current = day?.rows?.find((r) => r.userId === userId);
    const maxCents = current
      ? (current.netPayCents || 0) +
        (current.balcaoCommissionCents || 0) +
        (current.monthlyBonusNetCents || 0)
      : discountCents;
    const capped = Math.min(discountCents, Math.max(0, maxCents));

    try {
      await apiPost<{ ok: true }>(`/api/payouts/funcionarios/discount`, {
        date: d,
        userId,
        discountCents: capped,
      });
      await loadDay(d);
    } catch (e: unknown) {
      setToast({ title: "Falha ao salvar desconto", desc: getErrorMessage(e, "Falha ao salvar.") });
    }
  }

  async function downloadMonthlyPdf(user: UserLite, targetMonth = reportMonth) {
    const m = String(targetMonth || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) {
      setToast({
        title: "Mês inválido para PDF",
        desc: "Use o formato YYYY-MM.",
      });
      return;
    }

    const key = `${user.id}|${m}`;
    setDownloadingPdfKey(key);
    try {
      const res = await fetch(
        `/api/payouts/funcionarios/report-pdf?userId=${encodeURIComponent(
          user.id
        )}&month=${encodeURIComponent(m)}`,
        {
          method: "GET",
          cache: "no-store",
          credentials: "include",
        }
      );

      if (!res.ok) {
        const msg = await readApiError(res);
        throw new Error(msg);
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeLogin = String(user.login || "funcionario").replace(
        /[^a-zA-Z0-9._-]/g,
        "_"
      );
      a.href = url;
      a.download = `comissoes-${safeLogin}-${m}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setToast({ title: "Falha ao baixar PDF", desc: msg });
    } finally {
      setDownloadingPdfKey(null);
    }
  }

  async function loadDetails(d: string, userId: string) {
    setDetailsLoading(true);
    try {
      const data = await apiGet<DetailsResponse>(
        `/api/payouts/funcionarios/details?date=${encodeURIComponent(
          d
        )}&userId=${encodeURIComponent(userId)}&includeLines=1`
      );
      setDetails(data);
    } catch (e: unknown) {
      setDetails(null);
      setToast({
        title: "Falha ao carregar detalhes",
        desc: getErrorMessage(e, "Falha ao carregar detalhes."),
      });
    } finally {
      setDetailsLoading(false);
    }
  }

  async function openDetailModal(
    u: UserLite,
    kind: CommissionKind,
    d = date,
    row?: PayoutRow
  ) {
    setDetailUser(u);
    setDetailKind(kind);
    setDetailDate(d);
    setDetailOpen(true);
    if (kind === "bonus") {
      setDetailBonusParts(row?.monthlyBonusParts || []);
      setDetails(null);
      setDetailsLoading(false);
      return;
    }
    setDetailBonusParts([]);
    await loadDetails(d, u.id);
  }

  function closeDetailModal() {
    setDetailOpen(false);
    setDetails(null);
  }

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (isAdmin && !asUserId) {
        await computeDaySilent(date);
      }
      if (!cancelled) {
        await loadDay(date);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, asUserId, isAdmin]);

  useEffect(() => {
    if (!isToday || !isAdmin || asUserId) return;

    const t = setInterval(async () => {
      await computeDaySilent(date);
      await loadDay(date);
    }, AUTO_COMPUTE_MS);

    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isToday, date, asUserId, isAdmin]);

  const dayExtra = useMemo(() => {
    const rows = day?.rows || [];
    const lucroSemTaxa = rows.reduce((acc, r) => acc + lucroSemTaxaEmbarqueCents(r), 0);
    const imposto = rows.reduce((acc, r) => acc + impostoTotalCents(r), 0);
    const balcaoCommission = rows.reduce((acc, r) => acc + (r.balcaoCommissionCents || 0), 0);
    const liquidoTotal = rows.reduce((acc, r) => acc + liquidoComBalcaoCents(r), 0);
    const descontos = rows.reduce((acc, r) => acc + (r.discountCents || 0), 0);
    const pago = rows.reduce(
      (acc, r) => acc + (r.paidById || r.paidAt ? liquidoComBalcaoCents(r) : 0),
      0
    );
    const pendente = liquidoTotal - pago;
    return { lucroSemTaxa, imposto, balcaoCommission, liquidoTotal, pago, pendente, descontos };
  }, [day]);

  const dayTaxPercent = useMemo(() => {
    const list = (day?.rows || [])
      .map((r) => r.breakdown?.taxPercent)
      .filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0) as number[];
    const uniq = Array.from(new Set(list.map((v) => Number(v))));
    return uniq.length === 1 ? uniq[0] : null;
  }, [day]);

  const showMonthlyBonus = useMemo(() => {
    if (!day?.monthlyBonusMonth) return false;
    return (day.rows || []).some(
      (r) => (r.monthlyBonusGrossCents || 0) > 0 || (r.monthlyBonusNetCents || 0) > 0
    );
  }, [day]);

  // ✅ classes de destaque (azul / verde)
  const lucroCellCls = "bg-sky-50/90 text-sky-950 ring-1 ring-inset ring-sky-200/90";
  const liquidoCellCls = "bg-emerald-50/90 text-emerald-950 ring-1 ring-inset ring-emerald-200/90";

  const detailsSales = useMemo(() => details?.lines?.sales || [], [details]);
  const detailsRateio = useMemo(() => details?.lines?.rateio || [], [details]);
  const filteredSales = useMemo(
    () => filterSalesByKind(detailsSales, detailKind),
    [detailsSales, detailKind]
  );
  const salesSum = useMemo(() => {
    return filteredSales.reduce(
      (acc, s) => {
        acc.amount += saleKindAmount(s, detailKind);
        acc.points += s.points || 0;
        return acc;
      },
      { amount: 0, points: 0 }
    );
  }, [filteredSales, detailKind]);
  const rateioTotal = useMemo(
    () => detailsRateio.reduce((acc, r) => acc + (r.c3Cents || 0), 0),
    [detailsRateio]
  );
  const detailTotalCents =
    detailKind === "bonus"
      ? detailBonusParts.reduce((acc, p) => acc + (p.netCents || 0), 0)
      : detailKind === "c3"
        ? rateioTotal
        : detailKind === "all"
          ? salesSum.amount + rateioTotal
          : salesSum.amount;
  const payoutExpectedCents = useMemo(() => {
    if (detailKind === "bonus") {
      return detailBonusParts.reduce((acc, p) => acc + (p.netCents || 0), 0);
    }
    const b = details?.breakdown;
    if (!b) return null;
    if (detailKind === "c1") return b.commission1Cents ?? 0;
    if (detailKind === "c2") return b.commission2Cents ?? 0;
    if (detailKind === "c3") return b.commission3RateioCents ?? 0;
    if (detailKind === "fee") return details?.payout?.feeCents ?? 0;
    if (detailKind === "all")
      return (
        (b.commission1Cents ?? 0) +
        (b.commission2Cents ?? 0) +
        (b.commission3RateioCents ?? 0) +
        (details?.payout?.feeCents ?? 0)
      );
    return null;
  }, [details, detailKind, detailBonusParts]);
  const detailMismatch =
    payoutExpectedCents != null &&
    !detailsLoading &&
    payoutExpectedCents !== detailTotalCents;

  const reportUsers = useMemo(() => {
    if (isAdmin && teamUsers.length) return teamUsers;
    return (day?.rows || []).map((r) => r.user);
  }, [day, isAdmin, teamUsers]);

  useEffect(() => {
    if (!reportUsers.length) {
      setReportUserId("");
      return;
    }
    if (!reportUserId || !reportUsers.some((u) => u.id === reportUserId)) {
      setReportUserId(reportUsers[0].id);
    }
  }, [reportUsers, reportUserId]);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 pb-8 sm:space-y-6 sm:p-4 sm:pb-10">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 shadow-sm">
            <Users className="h-3.5 w-3.5 text-slate-400" strokeWidth={2} aria-hidden />
            Comissões
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Comissões — Funcionários
            </h1>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-end">
          {isAdmin ? (
            <div className="flex w-full flex-col gap-1 sm:w-auto">
              <label className={cn(FIELD_LABEL, "inline-flex items-center gap-1")}>
                <Eye className="h-3 w-3" />
                Ver como
              </label>
              <select
                value={asUserId}
                onChange={(e) => setAsUserId(e.target.value)}
                className={CONTROL_SELECT}
              >
                <option value="">Todos (visão admin)</option>
                {teamUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {firstName(u.name, u.login)} ({u.login})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="flex w-full flex-col gap-1 sm:w-auto">
            <label className={FIELD_LABEL}>Dia</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={CONTROL_INPUT} />
          </div>

          <button
            type="button"
            onClick={() => loadDay(date)}
            disabled={loading}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50 sm:w-auto"
          >
            <RefreshCw className={cn("h-4 w-4 text-slate-500", loading && "animate-spin")} strokeWidth={2} aria-hidden />
            {loading ? "Carregando..." : "Atualizar"}
          </button>

          {canManage ? (
            <>
          <button
            type="button"
            onClick={() => computeDay(date, { force: false })}
            disabled={!canCompute || computing}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50 sm:w-auto"
            title={`Computa sem apagar pendentes • ${computeTitle}`}
          >
            <Calculator className="h-4 w-4 text-slate-500" strokeWidth={2} aria-hidden />
            {computing ? "Computando..." : "Computar"}
          </button>

          <button
            type="button"
            onClick={() => computeDay(date, { force: true })}
            disabled={!canCompute || computing}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:pointer-events-none disabled:opacity-50 sm:w-auto"
            title={`Apaga payouts não pagos do dia e refaz o cálculo. ${computeTitle}`}
          >
            <RotateCcw className="h-4 w-4 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
            {computing ? "Recalculando..." : "Recalcular"}
          </button>

          <button
            type="button"
            onClick={() => payAllPending(date, "local")}
            disabled={!isClosedDay || payingKey === "__all__" || loading}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50 sm:w-auto"
            title={
              isClosedDay
                ? "Marcar todos os pendentes deste dia como pagos (sem PIX)"
                : "Só paga dia fechado (anterior a hoje)"
            }
          >
            {payingKey === "__all__" ? "Pagando..." : "Marcar todos"}
          </button>
          <button
            type="button"
            onClick={() => payAllPending(date, "inter")}
            disabled={!isClosedDay || payingKey === "__all__" || loading}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:pointer-events-none disabled:opacity-50 sm:w-auto"
            title={
              isClosedDay
                ? "Enviar PIX pelo Inter para todos os pendentes"
                : "Só paga dia fechado (anterior a hoje)"
            }
          >
            <Banknote className="h-4 w-4 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
            {payingKey === "__all__" ? "Enviando..." : "Enviar PIX todos"}
          </button>
            </>
          ) : null}
        </div>
      </div>

      {isAdmin && asUserId ? (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-sm text-sky-950">
          Você está vendo exatamente o que esse funcionário vê: só a linha dele, sem botões de pagar ou
          recalcular.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-9">
        <KPI label="Bruto (C1+C2+C3)" value={fmtMoneyBR(day?.totals.gross || 0)} />
        <KPI
          label={`Imposto${dayTaxPercent ? ` (${dayTaxPercent}%)` : ""}`}
          value={fmtMoneyBR(dayExtra.imposto)}
        />
        <KPI label="Taxas (reembolso)" value={fmtMoneyBR(day?.totals.fee || 0)} />
        <KPI label="Comissão balcão (60%)" value={fmtMoneyBR(dayExtra.balcaoCommission)} />
        <KPI label="Descontos" value={fmtMoneyBR(dayExtra.descontos)} />
        <KPI label="Líquido total (a pagar)" value={fmtMoneyBR(dayExtra.liquidoTotal)} emphasis="net" />
        <KPI label="Lucro (sem taxa embarque)" value={fmtMoneyBR(dayExtra.lucroSemTaxa)} emphasis="profit" />
        <KPI label="Pago" value={fmtMoneyBR(dayExtra.pago)} />
        <KPI label="Pendente" value={fmtMoneyBR(dayExtra.pendente)} />
      </div>

      {isFutureOrToday ? (
        <div className="flex gap-3 rounded-2xl border border-amber-200/90 bg-gradient-to-r from-amber-50 to-amber-50/40 p-4 shadow-sm">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 ring-1 ring-amber-200/80">
            <Info className="h-5 w-5" strokeWidth={2} aria-hidden />
          </div>
          <p className="text-sm leading-relaxed text-amber-950">
            <span className="font-semibold">Dia em aberto:</span> esta data ainda não fechou. Vendas e
            comissões de hoje podem subir ou mudar até virar o dia.
          </p>
        </div>
      ) : null}

      {showMonthlyBonus ? (
        <div className="flex gap-3 rounded-2xl border border-violet-200/90 bg-gradient-to-r from-violet-50 to-violet-50/40 p-4 shadow-sm">
          <div className="text-sm leading-relaxed text-violet-950">
            <span className="font-semibold">Bônus extra:</span> pagamento referente a{" "}
            <b>{day?.monthlyBonusMonth}</b> (meta e/ou cashback do cartão) incluído no líquido.
            O imposto entra na coluna de imposto e o líquido no lucro s/ taxa. Clique no bônus bruto para ver o que entra.
          </div>
        </div>
      ) : null}

      {day?.overdue?.hasOverdue ? (
        <div className="flex gap-3 rounded-2xl border border-red-200/90 bg-red-50/90 p-4 shadow-sm">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700 ring-1 ring-red-200/80">
            <AlertTriangle className="h-5 w-5" strokeWidth={2} aria-hidden />
          </div>
          <div className="min-w-0 text-sm text-red-950">
          <div className="font-semibold">
            Alerta de atraso: existem pagamentos pendentes há mais de 48h.
          </div>
          <div className="mt-1">
            {day.overdue.rowsCount} pendências em {day.overdue.daysCount} dias • total{" "}
            <b>{fmtMoneyBR(day.overdue.totalNetCents)}</b>
            {day.overdue.oldestDate ? (
              <>
                {" "}
                • mais antigo: <b>{fmtDateBR(day.overdue.oldestDate)}</b>
              </>
            ) : null}
          </div>
          {day.overdue.byDay?.length ? (
            <div className="mt-2 text-xs text-red-800/90">
              {day.overdue.byDay.slice(0, 5).map((d) => (
                <div key={d.date}>
                  {fmtDateBR(d.date)}: {d.rowsCount} pendência(s) • {fmtMoneyBR(d.totalNetCents)}
                </div>
              ))}
            </div>
          ) : null}
          </div>
        </div>
      ) : null}

      <div className="hidden overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/40 lg:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Funcionário</th>
                <th className="px-4 py-3 text-right">Vendas</th>
                <th className="px-4 py-3">
                  C1 ({qualifiesC1BonusDate(date) ? "1,5%" : "1%"})
                </th>
                <th className="px-4 py-3">C2 (bônus)</th>
                <th className="px-4 py-3">C3 (rateio)</th>

                <th className="px-4 py-3">
                  Imposto{dayTaxPercent ? ` (${dayTaxPercent}%)` : ""}
                </th>
                <th className="px-4 py-3">Taxa embarque</th>
                <th className="px-4 py-3">Comissão balcão</th>

                {showMonthlyBonus ? <th className="px-4 py-3">Bônus bruto</th> : null}

                <th className={`px-4 py-3 ${lucroCellCls}`}>Lucro s/ taxa</th>
                <th className="px-4 py-3">Descontos</th>
                <th className={`px-4 py-3 ${liquidoCellCls}`}>Líquido (a pagar)</th>

                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {/* Sócios primeiro, emissores depois (cada grupo com um título). */}
              {[...(day?.rows || [])]
                .sort((x, y) => Number(x.user.role === "emissor") - Number(y.user.role === "emissor"))
                .map((r, idx, arr) => {
                const b = r.breakdown;
                const group = r.user.role === "emissor" ? "Emissores" : "Sócios";
                const prevGroup = idx > 0 ? (arr[idx - 1].user.role === "emissor" ? "Emissores" : "Sócios") : "";
                const groupHeader =
                  group !== prevGroup ? (
                    <tr key={`grp-${group}`} className="bg-slate-50/90">
                      <td
                        colSpan={showMonthlyBonus ? 14 : 13}
                        className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500"
                      >
                        {group}
                        {group === "Emissores" ? (
                          <span className="ml-2 font-medium normal-case tracking-normal text-slate-400">
                            só C1 e C2 · vendas contam no bônus do sócio
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ) : null;
                const { c1, c2, c3 } = c123FromBreakdown(b);

                const isMissing = String(r.id || "").startsWith("missing:");
                const isPaid = !!r.paidById;
                const awaitingInter =
                  !isPaid &&
                  (r.interPix?.status === "AWAITING_APPROVAL" ||
                    r.interPix?.status === "PROCESSING" ||
                    r.interPix?.status === "CREATED");
                const canPay = !isMissing && !isPaid && !awaitingInter && isClosedDay;
                const paying = payingKey === `${date}|${r.userId}`;

                const displayName = firstName(r.user.name, r.user.login);
                const lucroSemTaxa = lucroSemTaxaEmbarqueCents(r);

                return [
                  groupHeader,
                  <tr key={r.id} className="transition hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openDetailModal(r.user, "all")}
                        className="group -mx-1 rounded-lg px-1 py-0.5 text-left transition hover:bg-slate-100"
                        title="Ver todos os detalhes do dia"
                      >
                        <div className="font-semibold text-slate-900 underline decoration-slate-300 decoration-dotted underline-offset-2 group-hover:decoration-slate-500">
                          {displayName}
                        </div>
                        <div className="text-xs text-slate-500">{r.user.login} · ver detalhes</div>
                      </button>
                    </td>

                    <td className="px-4 py-3 text-right tabular-nums text-slate-800">{b?.salesCount ?? 0}</td>

                    <ClickableMoneyCell
                      cents={c1}
                      onClick={() => openDetailModal(r.user, "c1")}
                    />
                    <ClickableMoneyCell
                      cents={c2}
                      onClick={() => openDetailModal(r.user, "c2")}
                    />
                    <ClickableMoneyCell
                      cents={c3}
                      onClick={() => openDetailModal(r.user, "c3")}
                    />

                    <ClickableMoneyCell
                      cents={impostoTotalCents(r)}
                      onClick={
                        (r.monthlyBonusTaxCents || 0) > 0
                          ? () => openDetailModal(r.user, "bonus", date, r)
                          : undefined
                      }
                    />
                    <ClickableMoneyCell
                      cents={r.feeCents || 0}
                      onClick={() => openDetailModal(r.user, "fee")}
                    />
                    <td className="px-4 py-3 tabular-nums text-slate-800">{fmtMoneyBR(r.balcaoCommissionCents || 0)}</td>

                    {showMonthlyBonus ? (
                      <ClickableMoneyCell
                        cents={r.monthlyBonusGrossCents || 0}
                        className="text-violet-800"
                        onClick={() => openDetailModal(r.user, "bonus", date, r)}
                      />
                    ) : null}

                    <td className={cn("px-4 py-3 font-semibold tabular-nums", lucroCellCls)}>
                      {fmtMoneyBR(lucroSemTaxa)}
                    </td>

                    <td className="px-4 py-3">
                      {isPaid || !canManage ? (
                        <span className="tabular-nums text-rose-800">
                          {fmtMoneyBR(r.discountCents || 0)}
                        </span>
                      ) : (
                        <input
                          className="h-9 w-[7.5rem] rounded-lg border border-slate-200 bg-white px-2 text-right text-sm tabular-nums text-slate-900 shadow-sm outline-none focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10 disabled:bg-slate-50"
                          value={discountDrafts[r.userId] ?? centsToInput(r.discountCents || 0)}
                          onChange={(e) =>
                            setDiscountDrafts((prev) => ({ ...prev, [r.userId]: e.target.value }))
                          }
                          onBlur={() => saveDiscount(date, r.userId, isMissing, isPaid)}
                          disabled={isMissing}
                          inputMode="decimal"
                          title={isMissing ? "Compute o dia para lançar desconto" : "Abate do líquido a pagar"}
                        />
                      )}
                    </td>

                    <td className={cn("px-4 py-3 font-bold tabular-nums", liquidoCellCls)}>
                      {fmtMoneyBR(liquidoComBalcaoCents(r))}
                    </td>

                    <td className="px-4 py-3">
                      {isPaid ? (
                        <div className="space-y-1">
                          <Pill kind="ok" text="PAGO" />
                          <div className="text-xs text-slate-500">
                            {r.paidBy?.name ? `por ${r.paidBy.name}` : ""}
                            {r.paidAt ? ` • ${fmtDateTimeBR(r.paidAt)}` : ""}
                          </div>
                        </div>
                      ) : r.interPix &&
                        (r.interPix.status === "AWAITING_APPROVAL" ||
                          r.interPix.status === "PROCESSING" ||
                          r.interPix.status === "CREATED") ? (
                        <div className="space-y-1">
                          <Pill kind="warn" text="AGUARDANDO INTER" />
                          <div className="text-xs text-slate-500">
                            Aprove no Internet Banking · Aprovar
                          </div>
                        </div>
                      ) : r.interPix?.status === "FAILED" ? (
                        <div className="space-y-1">
                          <Pill kind="warn" text="PIX FALHOU" />
                          <div className="text-xs text-rose-600">
                            {r.interPix.errorMessage || "Tente pagar de novo."}
                          </div>
                        </div>
                      ) : (
                        <Pill kind={isClosedDay ? "warn" : "muted"} text="PENDENTE" />
                      )}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {canManage ? (
                      <div className="flex flex-col items-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => payRow(date, r.userId, "local")}
                          disabled={!canPay || paying || payingKey === "__all__"}
                          className="h-8 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50"
                          title={canPay ? "Marcar como pago sem enviar PIX" : undefined}
                        >
                          {paying ? "..." : "Marcar pago"}
                        </button>
                        <button
                          type="button"
                          onClick={() => payRow(date, r.userId, "inter")}
                          disabled={!canPay || paying || payingKey === "__all__"}
                          className="h-8 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:pointer-events-none disabled:opacity-50"
                          title={canPay ? "Enviar PIX pelo Banco Inter" : undefined}
                        >
                          {paying ? "..." : "Enviar PIX"}
                        </button>
                      </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>,
                ];
              })}

              {!day?.rows?.length && (
                <tr>
                  <td className="px-4 py-0" colSpan={showMonthlyBonus ? 14 : 13}>
                    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 ring-1 ring-slate-200/80">
                        <Users className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                      </div>
                      <p className="text-sm font-semibold text-slate-700">Sem dados para este dia</p>
                      <p className="max-w-md text-xs leading-relaxed text-slate-500">
                        Não há comissões computadas para a data selecionada ou você ainda não está autenticado.
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3 lg:hidden">
        {(day?.rows || []).map((r) => {
          const b = r.breakdown;
          const { c1, c2, c3 } = c123FromBreakdown(b);
          const isMissing = String(r.id || "").startsWith("missing:");
          const isPaid = !!r.paidById;
          const awaitingInter =
            !isPaid &&
            (r.interPix?.status === "AWAITING_APPROVAL" ||
              r.interPix?.status === "PROCESSING" ||
              r.interPix?.status === "CREATED");
          const canPay = !isMissing && !isPaid && !awaitingInter && isClosedDay;
          const paying = payingKey === `${date}|${r.userId}`;
          const displayName = firstName(r.user.name, r.user.login);
          const lucroSemTaxa = lucroSemTaxaEmbarqueCents(r);
          return (
            <article
              key={r.id}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-200/40"
            >
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => openDetailModal(r.user, "all")}
                  className="min-w-0 text-left"
                >
                  <div className="font-semibold text-slate-900 underline decoration-slate-300 decoration-dotted underline-offset-2">
                    {displayName}
                  </div>
                  <div className="text-xs text-slate-500">{r.user.login} · ver detalhes</div>
                </button>
                {isPaid ? (
                  <Pill kind="ok" text="PAGO" />
                ) : awaitingInter ? (
                  <Pill kind="warn" text="AGUARDANDO INTER" />
                ) : r.interPix?.status === "FAILED" ? (
                  <Pill kind="warn" text="PIX FALHOU" />
                ) : (
                  <Pill kind={isClosedDay ? "warn" : "muted"} text="PENDENTE" />
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                <MobileStat label="Vendas" value={String(b?.salesCount ?? 0)} />
                <MobileStat
                  label={`C1 (${qualifiesC1BonusDate(date) ? "1,5%" : "1%"})`}
                  value={
                    <ClickableMoney cents={c1} onClick={() => openDetailModal(r.user, "c1")} />
                  }
                />
                <MobileStat
                  label="C2"
                  value={<ClickableMoney cents={c2} onClick={() => openDetailModal(r.user, "c2")} />}
                />
                <MobileStat
                  label="C3"
                  value={<ClickableMoney cents={c3} onClick={() => openDetailModal(r.user, "c3")} />}
                />
                <MobileStat
                  label="Imposto"
                  value={
                    <ClickableMoney
                      cents={impostoTotalCents(r)}
                      onClick={
                        (r.monthlyBonusTaxCents || 0) > 0
                          ? () => openDetailModal(r.user, "bonus", date, r)
                          : undefined
                      }
                    />
                  }
                />
                <MobileStat
                  label="Taxa embarque"
                  value={
                    <ClickableMoney cents={r.feeCents || 0} onClick={() => openDetailModal(r.user, "fee")} />
                  }
                />
                <MobileStat
                  label="Balcão"
                  value={fmtMoneyBR(r.balcaoCommissionCents || 0)}
                />
                {showMonthlyBonus ? (
                  <MobileStat
                    label="Bônus bruto"
                    value={
                      <ClickableMoney
                        cents={r.monthlyBonusGrossCents || 0}
                        className="text-violet-800"
                        onClick={() => openDetailModal(r.user, "bonus", date, r)}
                      />
                    }
                  />
                ) : null}
                <MobileStat
                  label="Lucro s/ taxa"
                  value={
                    <span className={cn("font-semibold", lucroCellCls)}>{fmtMoneyBR(lucroSemTaxa)}</span>
                  }
                />
                <MobileStat
                  label="Descontos"
                  value={
                    isPaid || !canManage ? (
                      <span className="tabular-nums text-rose-800">
                        {fmtMoneyBR(r.discountCents || 0)}
                      </span>
                    ) : (
                      <input
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-right text-sm tabular-nums text-slate-900 shadow-sm outline-none focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10 disabled:bg-slate-50"
                        value={discountDrafts[r.userId] ?? centsToInput(r.discountCents || 0)}
                        onChange={(e) =>
                          setDiscountDrafts((prev) => ({ ...prev, [r.userId]: e.target.value }))
                        }
                        onBlur={() => saveDiscount(date, r.userId, isMissing, isPaid)}
                        disabled={isMissing}
                        inputMode="decimal"
                      />
                    )
                  }
                />
              </div>

              <div className="mt-3 flex items-end justify-between gap-3 border-t border-slate-100 pt-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Líquido
                  </div>
                  <div className={cn("text-lg font-bold tabular-nums", liquidoCellCls)}>
                    {fmtMoneyBR(liquidoComBalcaoCents(r))}
                  </div>
                </div>
                {canManage ? (
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => payRow(date, r.userId, "local")}
                      disabled={!canPay || paying || payingKey === "__all__"}
                      className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 shadow-sm disabled:opacity-50"
                    >
                      {paying ? "..." : "Marcar pago"}
                    </button>
                    <button
                      type="button"
                      onClick={() => payRow(date, r.userId, "inter")}
                      disabled={!canPay || paying || payingKey === "__all__"}
                      className="h-9 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {paying ? "..." : "Enviar PIX"}
                    </button>
                  </div>
                ) : null}
              </div>
            </article>
          );
        })}
        {!day?.rows?.length ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-10 text-center text-sm text-slate-500">
            Sem dados para este dia.
          </div>
        ) : null}
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
        <div className="mb-4 border-b border-slate-100 pb-3 text-sm font-semibold tracking-tight text-slate-900">
          Gerar relatório
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label className={FIELD_LABEL}>Mês</label>
            <input
              type="month"
              value={reportMonth}
              onChange={(e) => setReportMonth(e.target.value.slice(0, 7))}
              className={cn(CONTROL_INPUT, "w-auto min-w-[11rem]")}
            />
          </div>

          <div className="flex min-w-[280px] flex-col gap-1">
            <label className={FIELD_LABEL}>Funcionário</label>
            <select
              value={reportUserId}
              onChange={(e) => setReportUserId(e.target.value)}
              className={CONTROL_SELECT}
            >
              {reportUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {firstName(u.name, u.login)} ({u.login})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              const user = reportUsers.find((u) => u.id === reportUserId);
              if (!user) return;
              downloadMonthlyPdf(user, reportMonth);
            }}
            disabled={
              !reportUserId ||
              downloadingPdfKey === `${reportUserId}|${reportMonth}`
            }
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50"
          >
            <FileDown className="h-4 w-4 text-slate-500" strokeWidth={2} aria-hidden />
            {downloadingPdfKey === `${reportUserId}|${reportMonth}`
              ? "Baixando PDF..."
              : "Baixar PDF"}
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/70 bg-slate-50/80 px-4 py-3 text-xs leading-relaxed text-slate-600">
        <span className="font-semibold text-slate-700">Nota:</span> Bruto = C1+C2+C3. Clique em{" "}
        <span className="font-medium text-slate-800">C1, C2, C3, taxa embarque ou bônus extra</span> para ver
        de onde vem cada valor. <b>Comissão balcão</b> = 60% do lucro líquido do balcão (já com imposto do
        balcão). <b>Imposto</b> inclui o imposto do bônus extra. <b>Lucro s/ taxa</b> = bruto − imposto +
        comissão balcão + bônus líquido. <b>Descontos</b> abatem o líquido.{" "}
        <b>Líquido</b> = netPay + comissão balcão + bônus líquido − descontos (netPay já inclui reembolso da
        taxa de vendas).
      </div>

      {/* ===== Modal origem do valor clicado ===== */}
      {detailOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={closeDetailModal} />
          <div
            role="dialog"
            aria-modal="true"
            className="relative z-10 flex max-h-[min(88vh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-base font-bold text-slate-900">
                    {COMMISSION_KIND_LABEL[detailKind]}
                  </span>
                  <span className="text-sm text-slate-500">·</span>
                  <span className="text-sm font-semibold text-slate-800">
                    {detailUser ? firstName(detailUser.name, detailUser.login) : "-"}
                  </span>
                  <span className="text-sm text-slate-500">·</span>
                  <span className="text-sm text-slate-600">{fmtDateBR(detailDate)}</span>
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {detailKind === "c1" ? c1KindShort(detailDate) : COMMISSION_KIND_SHORT[detailKind]}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Total</div>
                  <div className="text-xl font-bold tabular-nums text-slate-900">
                    {detailsLoading ? "…" : fmtMoneyBR(detailTotalCents)}
                  </div>
                  {detailMismatch ? (
                    <div className="text-[10px] text-amber-700">
                      payout: {fmtMoneyBR(payoutExpectedCents ?? 0)}
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={closeDetailModal}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50"
                  aria-label="Fechar"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto">
              {detailsLoading ? (
                <div className="flex items-center justify-center py-20 text-sm text-slate-500">
                  Carregando…
                </div>
              ) : detailKind === "bonus" ? (
                <div className="space-y-3 p-5">
                  {detailBonusParts.length ? (
                    detailBonusParts.map((p, idx) => (
                      <div
                        key={`${p.kind}-${idx}`}
                        className="rounded-2xl border border-violet-100 bg-violet-50/50 p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{p.title}</div>
                            <p className="mt-1 text-sm leading-relaxed text-slate-600">{p.detail}</p>
                          </div>
                          <div className="text-right">
                            <div className="text-base font-bold tabular-nums text-violet-950">
                              {fmtMoneyBR(p.netCents)}
                            </div>
                            {p.taxCents > 0 ? (
                              <div className="text-[11px] text-slate-500">
                                bruto {fmtMoneyBR(p.grossCents)} · imposto {fmtMoneyBR(p.taxCents)}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="py-10 text-center text-sm text-slate-500">
                      Nenhum bônus extra neste dia.
                    </p>
                  )}
                </div>
              ) : detailKind === "all" ? (
                <div className="space-y-5 p-5">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      { label: "C1", v: filteredSales.reduce((a, x) => a + (x.c1Cents || 0), 0) },
                      { label: "C2", v: filteredSales.reduce((a, x) => a + (x.c2Cents || 0), 0) },
                      { label: "C3 (rateio)", v: rateioTotal },
                      { label: "Taxa embarque", v: filteredSales.reduce((a, x) => a + (x.feeCents || 0), 0) },
                    ].map((k) => (
                      <div key={k.label} className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{k.label}</div>
                        <div className="text-sm font-bold tabular-nums text-slate-900">{fmtMoneyBR(k.v)}</div>
                      </div>
                    ))}
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full min-w-[820px] text-left text-sm">
                      <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Venda</th>
                          <th className="px-4 py-2.5">Conta</th>
                          <th className="px-4 py-2.5 text-right">Pontos</th>
                          <th className="px-4 py-2.5 text-right">C1</th>
                          <th className="px-4 py-2.5 text-right">C2</th>
                          <th className="px-4 py-2.5 text-right">Taxa</th>
                          <th className="px-4 py-2.5">Cartão da taxa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSales.map((s) => {
                          const acc = accountLabel(s);
                          const saleFee = s.saleFeeCents || 0;
                          const feeNote = !saleFee
                            ? null
                            : s.feePayer.ignoredCompanyCard
                              ? "cartão da empresa · não reembolsa"
                              : s.feeCents > 0
                                ? s.feePayer.source === "fallback"
                                  ? "reembolso a quem vendeu (cartão não identificado)"
                                  : "reembolso para este funcionário"
                                : "reembolso para outra pessoa";
                          return (
                            <tr key={s.ref.id} className="align-top hover:bg-slate-50/70">
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-slate-900">{s.numero}</div>
                                <div className="text-xs text-slate-500">
                                  {s.locator ? `Loc. ${s.locator}` : fmtDateBR(s.date)}
                                  {!s.role.seller ? " · só taxa" : ""}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="font-medium">{acc.primary}</div>
                                {acc.secondary ? <div className="text-xs text-slate-500">{acc.secondary}</div> : null}
                              </td>
                              <td className="px-4 py-2.5 text-right tabular-nums">{fmtInt(s.points || 0)}</td>
                              <td className="px-4 py-2.5 text-right tabular-nums">{fmtMoneyBR(s.c1Cents || 0)}</td>
                              <td className="px-4 py-2.5 text-right tabular-nums">{fmtMoneyBR(s.c2Cents || 0)}</td>
                              <td className="px-4 py-2.5 text-right tabular-nums">
                                {saleFee ? (
                                  <span className={s.feeCents > 0 ? "font-semibold text-slate-900" : "text-slate-400"}>
                                    {fmtMoneyBR(saleFee)}
                                  </span>
                                ) : (
                                  "-"
                                )}
                              </td>
                              <td className="px-4 py-2.5">
                                {saleFee ? (
                                  <>
                                    <div className="text-xs font-medium text-slate-800">
                                      {s.feeCardLabel || "Cartão não informado"}
                                    </div>
                                    {feeNote ? <div className="text-[11px] text-slate-500">{feeNote}</div> : null}
                                  </>
                                ) : (
                                  <span className="text-xs text-slate-400">sem taxa</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {!filteredSales.length ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                              Nenhuma venda neste dia.
                            </td>
                          </tr>
                        ) : (
                          <tr className="bg-slate-50 font-semibold">
                            <td className="px-4 py-2.5" colSpan={2}>
                              {filteredSales.length} venda{filteredSales.length === 1 ? "" : "s"}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{fmtInt(salesSum.points)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {fmtMoneyBR(filteredSales.reduce((a, x) => a + (x.c1Cents || 0), 0))}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {fmtMoneyBR(filteredSales.reduce((a, x) => a + (x.c2Cents || 0), 0))}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {fmtMoneyBR(filteredSales.reduce((a, x) => a + (x.feeCents || 0), 0))}
                            </td>
                            <td className="px-4 py-2.5 text-xs font-normal text-slate-500">taxa reembolsada</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {detailsRateio.length ? (
                    <div>
                      <div className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                        Rateio de compras finalizadas (C3)
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[560px] text-left text-sm">
                          <tbody className="divide-y divide-slate-100">
                            {detailsRateio.map((r) => (
                              <tr key={r.ref.purchaseId}>
                                <td className="px-4 py-2.5 font-medium text-slate-900">{r.purchase.numero || "-"}</td>
                                <td className="px-4 py-2.5">
                                  <div className="font-medium">{r.cedente?.identificador || "-"}</div>
                                  <div className="text-xs text-slate-500">{r.cedente?.nomeCompleto || ""}</div>
                                </td>
                                <td className="px-4 py-2.5 tabular-nums text-slate-600">
                                  {shareBpsLabel(r.shareBps)} de {fmtMoneyBR(r.profitLiquidoCents)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                                  {fmtMoneyBR(r.c3Cents)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : detailKind === "c3" ? (
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5">Compra</th>
                      <th className="px-5 py-2.5">Conta</th>
                      <th className="px-5 py-2.5">Responsável</th>
                      <th className="px-5 py-2.5 text-right">Pts vendidos</th>
                      <th className="px-5 py-2.5">Lucro pool</th>
                      <th className="px-5 py-2.5">%</th>
                      <th className="px-5 py-2.5 text-right">Valor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailsRateio.map((r) => (
                      <tr key={r.ref.purchaseId} className="hover:bg-slate-50/70">
                        <td className="px-5 py-2.5 font-medium text-slate-900">
                          {r.purchase.numero || "-"}
                        </td>
                        <td className="px-5 py-2.5">
                          <div className="font-medium">{r.cedente?.identificador || "-"}</div>
                          <div className="text-xs text-slate-500">{r.cedente?.nomeCompleto || ""}</div>
                        </td>
                        <td className="px-5 py-2.5 text-slate-700">
                          {firstName(r.owner?.name, r.owner?.login || "-")}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{fmtInt(r.soldPoints)}</td>
                        <td className="px-5 py-2.5 tabular-nums">{fmtMoneyBR(r.profitLiquidoCents)}</td>
                        <td className="px-5 py-2.5 tabular-nums">{shareBpsLabel(r.shareBps)}</td>
                        <td className="px-5 py-2.5 text-right font-semibold tabular-nums">
                          {fmtMoneyBR(r.c3Cents)}
                        </td>
                      </tr>
                    ))}
                    {!detailsRateio.length ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-16 text-center text-sm text-slate-500">
                          Nenhuma compra finalizada gerou rateio neste dia.
                        </td>
                      </tr>
                    ) : (
                      <tr className="bg-slate-50 font-semibold">
                        <td className="px-5 py-2.5" colSpan={6}>
                          {detailsRateio.length} compra{detailsRateio.length === 1 ? "" : "s"}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{fmtMoneyBR(rateioTotal)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5">Venda</th>
                      <th className="px-5 py-2.5">Conta</th>
                      {detailKind === "fee" ? (
                        <>
                          <th className="px-5 py-2.5">Cartão</th>
                          <th className="px-5 py-2.5 text-right">Valor</th>
                        </>
                      ) : detailKind === "c1" ? (
                        <>
                          <th className="px-5 py-2.5 text-right">Pontos</th>
                          <th className="px-5 py-2.5">Valor pts</th>
                          <th className="px-5 py-2.5 text-right">C1</th>
                        </>
                      ) : (
                        <>
                          <th className="px-5 py-2.5 text-right">Pontos</th>
                          <th className="px-5 py-2.5">Milheiro</th>
                          <th className="px-5 py-2.5">Meta</th>
                          <th className="px-5 py-2.5 text-right">C2</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSales.map((s) => {
                      const acc = accountLabel(s);
                      return (
                        <tr key={s.ref.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-2.5">
                            <div className="font-medium text-slate-900">{s.numero}</div>
                            <div className="text-xs text-slate-500">
                              {s.locator ? `Loc. ${s.locator}` : fmtDateBR(s.date)}
                            </div>
                          </td>
                          <td className="px-5 py-2.5">
                            <div className="font-medium">{acc.primary}</div>
                            {acc.secondary ? (
                              <div className="text-xs text-slate-500">{acc.secondary}</div>
                            ) : null}
                          </td>
                          {detailKind === "fee" ? (
                            <>
                              <td className="px-5 py-2.5 text-xs text-slate-600">
                                {s.feeCardLabel || feeSourceLabel(s)}
                              </td>
                              <td className="px-5 py-2.5 text-right font-semibold tabular-nums">
                                {fmtMoneyBR(s.feeCents || 0)}
                              </td>
                            </>
                          ) : detailKind === "c1" ? (
                            <>
                              <td className="px-5 py-2.5 text-right tabular-nums">{fmtInt(s.points || 0)}</td>
                              <td className="px-5 py-2.5 tabular-nums">{fmtMoneyBR(s.pointsValueCents || 0)}</td>
                              <td className="px-5 py-2.5 text-right font-semibold tabular-nums">
                                {fmtMoneyBR(s.c1Cents || 0)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-5 py-2.5 text-right tabular-nums">{fmtInt(s.points || 0)}</td>
                              <td className="px-5 py-2.5 tabular-nums">
                                {fmtMilheiro(s.milheiroNoFeeCents || 0)}
                              </td>
                              <td className="px-5 py-2.5 tabular-nums">
                                {fmtMilheiro(s.metaMilheiroCents || 0)}
                              </td>
                              <td className="px-5 py-2.5 text-right font-semibold tabular-nums">
                                {fmtMoneyBR(s.c2Cents || 0)}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                    {!filteredSales.length ? (
                      <tr>
                        <td
                          colSpan={detailKind === "c2" ? 6 : detailKind === "c1" ? 5 : 4}
                          className="px-5 py-16 text-center text-sm text-slate-500"
                        >
                          Nenhuma linha compõe este valor neste dia.
                        </td>
                      </tr>
                    ) : (
                      <tr className="bg-slate-50 font-semibold">
                        <td className="px-5 py-2.5" colSpan={detailKind === "c2" ? 5 : detailKind === "c1" ? 4 : 3}>
                          {filteredSales.length} venda{filteredSales.length === 1 ? "" : "s"}
                        </td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{fmtMoneyBR(salesSum.amount)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {pixModal ? (
        <PixDestinoConfirmModal
          title="Enviar PIX ao funcionário"
          amountCents={pixModal.amountCents}
          destino={pixModal.destino}
          busy={payingKey != null}
          onCancel={() => setPixModal(null)}
          onConfirm={() => void sendPay(pixModal.date, pixModal.userId, "inter")}
        />
      ) : null}

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xl shadow-slate-900/10">
          <div className="text-sm font-semibold text-slate-900">{toast.title}</div>
          {toast.desc ? <div className="mt-1 text-xs leading-relaxed text-slate-600">{toast.desc}</div> : null}
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => setToast(null)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
