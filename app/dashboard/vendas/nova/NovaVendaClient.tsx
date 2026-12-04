"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  Plane,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Users,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { getSession } from "@/lib/auth";
import { buildWhatsAppLink } from "@/lib/whatsapp";
import {
  affiliateCommissionCents as calcAffiliateCommissionCents,
  affiliateNetProfitAfterCommissionCents,
  affiliateProfitBaseCents,
} from "@/lib/affiliates/commission";
import {
  bonusAboveMetaFromSale,
  commission1FromPvCents,
  qualifiesC1BonusDate,
  qualifiesWeekendC1Bonus,
  weekendC1ExtraCents,
} from "@/lib/payouts/employeeCommissionRates";
import BiometriaWizardModal from "@/components/vendas/BiometriaWizardModal";
import TelegramPassengerPicker, { type TelegramFlightApply } from "@/components/vendas/TelegramPassengerPicker";
import type { TelegramSaleData } from "@/lib/telegram/parseSaleFromEmission";
import { parsePassengerText } from "@/lib/latam/parsePassengerText";
import VoarFacilOrderPicker from "@/components/vendas/VoarFacilOrderPicker";
import { type VoarFacilOrderLite, voarFacilLegTotals } from "@/lib/voarfacil/order";
import { prefetchTelegram } from "@/lib/telegram/clientCache";
import { EmailNaoSincronizadoAviso } from "@/components/cedentes/EmailNaoSincronizadoAviso";
import {
  isProcessableLatamReceiptInput,
  purchaseCodeFromLatamPdfUrl,
  toShortLatamDocumentPdfUrl,
} from "@/lib/latam/parseReceiptPdf";
import { DEFAULT_TARGET_MARKUP_CENTS } from "@/lib/purchases/purchaseDefaults";
import { buildClientChargeMessage } from "@/lib/vendas/buildClientChargeMessage";
import { MAX_LEFTOVER_POINTS, isMaxLeftover, saleMeetsCedenteMinPts } from "@/lib/vendas/cedenteMinPts";
import { formatDateBR } from "@/lib/dates/brazilCalendar";

type Program = "LATAM" | "SMILES" | "LIVELO" | "ESFERA" | "IBERIA";
type PointsMode = "TOTAL" | "POR_PAX";
type ProgramKey = "latam" | "smiles" | "livelo" | "esfera" | "iberia";
type TripKind = "IDA" | "IDA_VOLTA";

type Owner = { id: string; name: string; login: string };

type Suggestion = {
  cedente: {
    id: string;
    identificador: string;
    nomeCompleto: string;
    cpf: string;
    scoreMedia?: number;
    biometriaHorario: {
      turnoManha: boolean;
      turnoTarde: boolean;
      turnoNoite: boolean;
    } | null;
    owner: Owner;
    impedirBloqueioPax?: boolean;
    minSellPtsPerPax?: number | null;
    /** Já teve bloqueio nesse programa (aberto ou resolvido). */
    historicoBloqueio?: boolean;
  };
  program: Program;
  pointsNeeded: number;
  passengersNeeded: number;
  pts: number;
  paxLimit: number;
  usedPassengersYear: number;
  availablePassengersYear: number;
  leftoverPoints: number;
  /** Média sugerida pts/CPF = pts / max(1, paxLivre - 1). Não altera ranking. */
  suggestedPtsPerPax?: number;
  compraMilheiroCents?: number | null;
  compraNumero?: string | null;
  comprasAbertas?: number;
  /** (custo das compras liberadas − já vendido) ÷ pontos que restam. Sem venda = milheiro original. */
  residualMilheiroCents?: number | null;
  residualCostCents?: number | null;
  soldPointsFromCompra?: number;
  soldValueFromCompraCents?: number;
  eligible: boolean;
  priorityLabel: "MAX" | "OK" | "MEIO" | "BAIXA" | "INELIGIVEL";
  alerts: string[];
};

type ClienteLite = {
  id: string;
  identificador: string;
  nome: string;
  cpfCnpj: string | null;
  telefone: string | null;
  affiliateId?: string | null;
  affiliate?: {
    id: string;
    name: string;
    commissionBps: number;
    isActive: boolean;
  } | null;
};

type CompraLiberada = {
  id: string;
  numero: string; // ID00018
  status: "CLOSED";
  ciaAerea: Program | null;
  metaMilheiroCents: number;
  custoMilheiroCents: number;
  metaMarkupCents: number;
};

type UserLite = { id: string; name: string; login: string };

type ClienteTipo = "PESSOA" | "EMPRESA";
type ClienteOrigem = "BALCAO_MILHAS" | "PARTICULAR" | "SITE" | "OUTROS";

function clampInt(v: any) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}
function fmtInt(n: number) {
  return (n || 0).toLocaleString("pt-BR");
}
function fmtMoneyBR(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}
function fmtPercent(bps: number) {
  return `${(Number(bps || 0) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}%`;
}
function moneyToCentsBR(input: string) {
  const s = (input || "").trim().replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}
function centsToMoneyInputBR(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
function isoToday() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function buildLatamPagamentoLink(orderId: string) {
  return `https://www.latamairlines.com/br/pt/v2/pagamentos/?orderId=${encodeURIComponent(
    orderId
  )}&flow=BOOKING-REDEMPTION`;
}

function buildWhatsAppUrlFromContact(
  contact: {
    whatsappE164: string | null;
    whatsappUrl: string | null;
  } | null,
  message: string
): string | null {
  if (!contact || !message.trim()) return null;
  if (contact.whatsappE164) {
    return buildWhatsAppLink(contact.whatsappE164, message);
  }
  const base = contact.whatsappUrl;
  if (!base) return null;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}text=${encodeURIComponent(message)}`;
}

function paxLabel(adt: number, chd: number, inf: number) {
  const parts = [`${adt} ad`];
  if (chd > 0) parts.push(`${chd} chd`);
  if (inf > 0) parts.push(`${inf} bb`);
  return parts.join(" + ");
}

/** Mensagem padrão ao perguntar disponibilidade de biometria na lista de cedentes. */
/** Primeiro nome com inicial maiúscula ("jephesson" → "Jephesson"). */
function firstName(nome?: string | null) {
  const first = String(nome || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)[0];
  if (!first) return first;
  return first.charAt(0).toLocaleUpperCase("pt-BR") + first.slice(1).toLocaleLowerCase("pt-BR");
}

function biometriaDisponivelWaMsg(
  nomeCompleto?: string | null,
  emissorNome?: string | null
) {
  const first = firstName(nomeCompleto);
  const emissor = firstName(emissorNome);
  const saudacao = first ? `Olá, ${first}` : "Olá";
  const apresentacao = emissor
    ? `, aqui é o ${emissor} do Vias Aéreas`
    : ", aqui é do Vias Aéreas";
  return `${saudacao}${apresentacao}. Está disponível para a facial? Estou fazendo o link e mando em instantes, lembrando que o LINK tem duração de apenas 3 minutos. Consegue fazer?`;
}

function normStr(v?: string) {
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
function onlyDigits(v: any) {
  return String(v ?? "").replace(/\D+/g, "");
}
function withTs(url: string) {
  const ts = Date.now();
  return url.includes("?") ? `${url}&ts=${ts}` : `${url}?ts=${ts}`;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(withTs(url), {
    ...init,
    cache: "no-store",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || (j as any)?.ok === false) {
    throw new Error((j as any)?.error || `Erro ${res.status}`);
  }
  return j as T;
}

type FuncItem = {
  id: string;
  name: string;
  login: string;
  cpf?: string | null;
  team?: string;
  role?: string;
  inviteCode?: string | null;
  createdAt?: string;
  _count?: { cedentes: number };
};

// ✅ credenciais do cedente (API) — compatível com 2 formatos
type CedenteCreds = {
  cpf: string;

  program?: Program;

  programEmail?: string | null;
  programPassword?: string | null;
  emailPassword?: string | null;

  email?: string | null;
  senhaPrograma?: string | null;
  senhaEmail?: string | null;
  emailRedirecionado?: boolean | null;
};

// ✅ resposta do painel (usada pra janela LATAM 365d ~ 13 meses)
type EmissionsPanelResp = {
  ok: true;
  program: string;
  months: Array<{ key: string; label: string }>;
  currentMonthKey: string;
  renewMonthKey: string;
  rows: Array<{
    cedenteId: string;
    total: number;
    manual: number;
    renewEndOfMonth: number;
    perMonth: Record<string, number>;
  }>;
  totals: { total: number; manual: number; renewEndOfMonth: number };
};

const PASSENGER_ALERT_MESSAGE =
  "Alerta: esta venda excede o PAX disponível e pode gerar bloqueio nas próximas 12h.";

/** Deixa 1 CPF de folga: pts ÷ (pax livres − 1). */
function suggestedPtsPerPaxFrom(pts: number, availablePax: number) {
  const free = Math.max(0, Math.trunc(availablePax || 0));
  if (free <= 0) return 0;
  return Math.floor(Math.max(0, pts) / Math.max(1, free - 1));
}

function salePtsPerPax(pointsNeeded: number, passengersNeeded: number) {
  return Math.floor(
    Math.max(0, pointsNeeded) / Math.max(1, Math.trunc(passengersNeeded || 1))
  );
}

function isBelowSuggestedAvg(s: {
  pts: number;
  pointsNeeded: number;
  passengersNeeded: number;
  availablePassengersYear: number;
  suggestedPtsPerPax?: number;
}) {
  const suggested =
    s.suggestedPtsPerPax != null
      ? s.suggestedPtsPerPax
      : suggestedPtsPerPaxFrom(s.pts, s.availablePassengersYear);
  if (suggested <= 0) return false;
  return salePtsPerPax(s.pointsNeeded, s.passengersNeeded) < suggested;
}

const FIELD_LABEL =
  "text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const CONTROL_INPUT =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const CONTROL_INPUT_MONO = cn(CONTROL_INPUT, "font-mono tabular-nums");
const CONTROL_SELECT =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const BTN_PRIMARY =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:pointer-events-none disabled:opacity-50";
const BTN_SECONDARY =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50";
const BTN_GHOST =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-50";
const SECTION =
  "relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-slate-50/60 shadow-sm shadow-slate-200/35";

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
    <section className={SECTION}>
      <div className="p-5 sm:p-6">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-sm font-bold text-white shadow-md shadow-slate-900/15"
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
          {action ? <div className="flex shrink-0 flex-wrap gap-2">{action}</div> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

function programToKey(p: Program): ProgramKey {
  if (p === "LATAM") return "latam";
  if (p === "SMILES") return "smiles";
  if (p === "LIVELO") return "livelo";
  if (p === "IBERIA") return "iberia";
  return "esfera";
}

/**
 * Prioridade máxima: a conta fica quase zerada. Pode estourar CPFs (aparece com aviso);
 * contas que já tiveram bloqueio ou estão em "Impedir bloqueio" e estourariam nem entram na lista.
 */
function isMaxSuggestion(s: Suggestion) {
  return s.priorityLabel === "MAX";
}

function paxOverflowOf(s: Suggestion) {
  return Math.max(0, s.passengersNeeded - s.availablePassengersYear);
}

function priorityBucket(leftover: number) {
  if (isMaxLeftover(leftover)) return { bucket: 0, label: "MAX" as const };
  if (leftover > MAX_LEFTOVER_POINTS && leftover <= 10000) return { bucket: 3, label: "BAIXA" as const };
  if (leftover > 10000) return { bucket: 1, label: "OK" as const };
  return { bucket: 2, label: "MEIO" as const };
}

// ✅ aplica janela LATAM (painel) numa sugestão
function applyLatamWindow(s: Suggestion, usedRaw: number): Suggestion {
  const paxLimit = Number(s.paxLimit || 25);
  const used = Math.max(0, Math.trunc(Number(usedRaw || 0)));
  const available = Math.max(0, paxLimit - used);

  const paxNeed = Math.max(0, Math.trunc(Number(s.passengersNeeded || 0)));
  const paxOk = available >= paxNeed;
  const hasPts = Number(s.pts || 0) >= Number(s.pointsNeeded || 0);
  const alertPassengerOverflow = !paxOk;
  const eligible = hasPts;
  const pri = priorityBucket(Number(s.leftoverPoints || 0));
  const suggestedPtsPerPax = suggestedPtsPerPaxFrom(Number(s.pts || 0), available);

  let alerts = Array.isArray(s.alerts) ? [...s.alerts] : [];
  alerts = alerts.filter((a) => a !== "PASSAGEIROS_ESTOURADOS_COM_PONTOS");
  if (alertPassengerOverflow) {
    alerts.push("PASSAGEIROS_ESTOURADOS_COM_PONTOS");
  }

  return {
    ...s,
    usedPassengersYear: used,
    availablePassengersYear: available,
    suggestedPtsPerPax,
    eligible,
    priorityLabel: hasPts ? pri.label : "INELIGIVEL",
    alerts,
  };
}

export default function NovaVendaClient({
  initialMe,
  initialEmployeeCommission,
  isEmissor = false,
  previewEmissorId = null,
}: {
  isEmissor?: boolean;
  /** Admin em "Ver como emissor": cartão padrão desse emissor. */
  previewEmissorId?: string | null;
  initialMe: UserLite;
  initialEmployeeCommission: {
    employeeC1Bps: number;
    employeeBonusAboveMetaBps: number;
  };
}) {
  const detailsRef = useRef<HTMLDivElement | null>(null);
  const clientComboboxRef = useRef<HTMLDivElement | null>(null);

  // ✅ agora vem do SERVER (cookie tm.session)
  const [me, setMe] = useState<UserLite | null>(initialMe);

  // Telegram da venda já vai carregando enquanto preenche o resto.
  useEffect(() => {
    prefetchTelegram();
  }, []);

  // ✅ fallback opcional (só tenta se por algum motivo initialMe não veio)
  useEffect(() => {
    if (me?.id) return;

    // 1) localStorage (se existir)
    try {
      const raw = localStorage.getItem("auth_session");
      if (raw) {
        const s = JSON.parse(raw);
        const id = s?.id;
        const login = s?.login;
        const name = s?.name;
        if (id && login) {
          setMe({ id, login, name: name || login });
          return;
        }
      }
    } catch {}

    // 2) tenta getSession()
    try {
      const s = getSession();
      if ((s as any)?.id && (s as any)?.login) {
        setMe({
          id: (s as any).id,
          login: (s as any).login,
          name: (s as any).name || (s as any).login,
        });
        return;
      }
    } catch {}

    // 3) fallback: /api/auth (se existir)
    (async () => {
      try {
        const out = await api<any>("/api/auth");
        const sess =
          out?.data?.session ||
          out?.session ||
          out?.data?.user ||
          out?.user ||
          null;
        if (sess?.id && sess?.login) {
          setMe({
            id: sess.id,
            login: sess.login,
            name: sess.name || sess.login,
          });
        }
      } catch {
        // ignora
      }
    })();
  }, [me?.id]);

  // =========================
  // 1) input principal
  // =========================
  const [program, setProgram] = useState<Program>("LATAM");

  // ✅ Ida / Ida+Volta
  const [tripKind, setTripKind] = useState<TripKind>("IDA");

  // ✅ pontos por trecho (modo Total / Por passageiro vale para ida e volta)
  const [pointsMode, setPointsMode] = useState<PointsMode>("TOTAL");
  const [idaStr, setIdaStr] = useState("");
  const idaInput = useMemo(
    () => clampInt((idaStr || "").replace(/\D+/g, "")),
    [idaStr]
  );

  const [voltaStr, setVoltaStr] = useState("");
  const voltaInput = useMemo(
    () => clampInt((voltaStr || "").replace(/\D+/g, "")),
    [voltaStr]
  );

  // Adultos + crianças consomem CPF/vaga do cedente. Bebê NÃO conta.
  const [adultPassengers, setAdultPassengers] = useState(1);
  const [childPassengers, setChildPassengers] = useState(0);
  const [infantPassengers, setInfantPassengers] = useState(0);
  const passengers = Math.max(1, adultPassengers + childPassengers);
  /** PAX do link de pesquisa (biometria). Quando existe, é o que vale para a venda. */
  const [searchPax, setSearchPax] = useState<
    { adt: number; chd: number; inf: number } | null
  >(null);
  /** Aviso quando a pesquisa alterou o PAX da venda. */
  const [searchPaxNotice, setSearchPaxNotice] = useState<string | null>(null);
  const [editPaxOpen, setEditPaxOpen] = useState(false);
  const paxDiffersFromSearch =
    !!searchPax &&
    (searchPax.adt !== adultPassengers ||
      searchPax.chd !== childPassengers ||
      searchPax.inf !== infantPassengers);

  // ✅ total efetivo por trecho
  const idaTotalPoints = useMemo(() => {
    const p = Math.max(0, idaInput);
    const pax = Math.max(1, passengers);
    return pointsMode === "POR_PAX" ? p * pax : p;
  }, [pointsMode, idaInput, passengers]);

  const voltaTotalPoints = useMemo(() => {
    if (tripKind !== "IDA_VOLTA") return 0;
    const p = Math.max(0, voltaInput);
    const pax = Math.max(1, passengers);
    return pointsMode === "POR_PAX" ? p * pax : p;
  }, [tripKind, pointsMode, voltaInput, passengers]);

  // ✅ pontos totais (ida + volta)
  const pointsTotal = useMemo(
    () => idaTotalPoints + voltaTotalPoints,
    [idaTotalPoints, voltaTotalPoints]
  );

  // sugestões
  const [loadingSug, setLoadingSug] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [sel, setSel] = useState<Suggestion | null>(null);
  const [sugError, setSugError] = useState<string>("");
  /** 1 = dados · 2 = cedentes · 3 = emissão (só uma seção visível) */
  const [flowStep, setFlowStep] = useState<1 | 2 | 3>(1);

  // ✅ fix LATAM: ajustar PAX pela janela 365d (painel)
  const [latamPaxLoading, setLatamPaxLoading] = useState(false);
  const [latamPaxError, setLatamPaxError] = useState("");

  // busca cedente
  const [cedenteQ, setCedenteQ] = useState("");

  // cliente
  const [clienteQ, setClienteQ] = useState("");
  const [clientes, setClientes] = useState<ClienteLite[]>([]);
  const [clienteId, setClienteId] = useState("");
  const [loadingClientes, setLoadingClientes] = useState(false);
  const [clientesError, setClientesError] = useState<string>("");
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);

  // ✅ âncora: sempre manter o selecionado no dropdown
  const [selectedCliente, setSelectedCliente] = useState<ClienteLite | null>(
    null
  );

  // ✅ modal "cadastro rápido"
  const [clienteModalOpen, setClienteModalOpen] = useState(false);
  const [creatingCliente, setCreatingCliente] = useState(false);
  const [createClienteError, setCreateClienteError] = useState<string>("");

  const [novoCliente, setNovoCliente] = useState<{
    tipo: ClienteTipo;
    nome: string;
    cpfCnpj: string;
    telefone: string;
    origem: ClienteOrigem;
    origemDescricao: string;
  }>({
    tipo: "PESSOA",
    nome: "",
    cpfCnpj: "",
    telefone: "",
    origem: "BALCAO_MILHAS",
    origemDescricao: "",
  });

  // ✅ compras LIBERADAS (CLOSED) do cedente selecionado
  const [compras, setCompras] = useState<CompraLiberada[]>([]);
  const [purchaseNumero, setPurchaseNumero] = useState(""); // guarda ID00018
  const [loadingCompras, setLoadingCompras] = useState(false);
  const [acquisitionMilheiroStr, setAcquisitionMilheiroStr] = useState("");

  // funcionários (para cartão)
  const [users, setUsers] = useState<UserLite[]>([]);
  /** Emissores ativos: só para atribuir a venda (não entram como dono de cartão da taxa). */
  const [emissores, setEmissores] = useState<UserLite[]>([]);

  // vendedor da venda (por padrão: usuário logado)
  const [assignSellerOpen, setAssignSellerOpen] = useState(false);
  const [assignedSellerId, setAssignedSellerId] = useState("");

  // cartão da taxa (dropdown único)
  // SELF | VIAS | USER:<id> | MANUAL
  const [feeCardPreset, setFeeCardPreset] = useState<string>("SELF");
  /** Cartão já escolhido no fluxo de biometria — o padrão do emissor não sobrescreve. */
  const feeCardFromWizardRef = useRef(false);
  const [feeCardManual, setFeeCardManual] = useState<string>("");

  const employeeC1Bps = initialEmployeeCommission.employeeC1Bps;
  const employeeBonusAboveMetaBps = initialEmployeeCommission.employeeBonusAboveMetaBps;

  // campos venda
  const [dateISO, setDateISO] = useState(isoToday());
  const [validatedHolidayISOs, setValidatedHolidayISOs] = useState<string[]>([]);
  const holidayISOs = useMemo(() => new Set(validatedHolidayISOs), [validatedHolidayISOs]);
  useEffect(() => {
    fetch("/api/agenda/holidays", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok && Array.isArray(j.data?.validated)) setValidatedHolidayISOs(j.data.validated);
      })
      .catch(() => {});
  }, []);
  const [milheiroStr, setMilheiroStr] = useState("0,00");
  const [embarqueStr, setEmbarqueStr] = useState("0,00");
  const [locator, setLocator] = useState("");
  const [purchaseCode, setPurchaseCode] = useState("");
  const [firstPassengerLastName, setFirstPassengerLastName] = useState("");
  const [departureAirportIata, setDepartureAirportIata] = useState("");
  const [departureDate, setDepartureDate] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const [tgPrefillKey, setTgPrefillKey] = useState("");
  /** Ordem lida do Telegram na etapa 1 (os passageiros seguem para a extensão). */
  const [tgPickerOpen, setTgPickerOpen] = useState(false);
  const [tgPrefill, setTgPrefill] = useState<{
    passengerText: string;
    flight: TelegramFlightApply | null;
    filled: string[];
    missing: string[];
    note: string | null;
  } | null>(null);

  // Popup biometria / acesso (LATAM e Smiles, após selecionar cedente)
  const [biometriaModalOpen, setBiometriaModalOpen] = useState(false);
  /** Conta com histórico de bloqueio esperando confirmação antes de ser usada. */
  const [blockWarn, setBlockWarn] = useState<Suggestion | null>(null);
  const [latamEmissionUnlocked, setLatamEmissionUnlocked] = useState(false);
  /** Link de pagamento gerado no wizard — permanece na tela de emissão. */
  const [pagamentoLinkReady, setPagamentoLinkReady] = useState<string | null>(null);
  /** Link de pesquisa LATAM (milhas) gerado no wizard. */
  const [searchLinkReady, setSearchLinkReady] = useState<string | null>(null);

  /** Comprovante PDF LATAM (opcional) → preenchimento automático pelo link. */
  const [latamPdfUrl, setLatamPdfUrl] = useState("");
  const [latamPdfLoading, setLatamPdfLoading] = useState(false);
  const lastLatamPdfExtractUrl = useRef("");
  const [latamPdfError, setLatamPdfError] = useState("");
  const [latamPdfNote, setLatamPdfNote] = useState("");
  /** Aviso de milhas divergentes (PDF vs venda). */
  const [latamMilesDiverge, setLatamMilesDiverge] = useState("");

  const milheiroCents = useMemo(() => moneyToCentsBR(milheiroStr), [milheiroStr]);
  const embarqueFeeCents = useMemo(
    () => moneyToCentsBR(embarqueStr),
    [embarqueStr]
  );

  const pointsValueCents = useMemo(() => {
    const denom = pointsTotal / 1000;
    if (denom <= 0) return 0;
    return Math.round(denom * milheiroCents);
  }, [pointsTotal, milheiroCents]);

  const totalCents = useMemo(
    () => pointsValueCents + embarqueFeeCents,
    [pointsValueCents, embarqueFeeCents]
  );
  const commissionCents = useMemo(
    () => commission1FromPvCents(pointsValueCents, employeeC1Bps, dateISO, holidayISOs),
    [pointsValueCents, employeeC1Bps, dateISO, holidayISOs]
  );
  const weekendC1Extra = useMemo(
    () => weekendC1ExtraCents(pointsValueCents, employeeC1Bps, dateISO, holidayISOs),
    [pointsValueCents, employeeC1Bps, dateISO, holidayISOs]
  );

  // encontra pela compra.numero (ID00018)
  const compraSel = useMemo(
    () => compras.find((c) => c.numero === purchaseNumero) || null,
    [compras, purchaseNumero]
  );
  const acquisitionMilheiroCents = useMemo(
    () => moneyToCentsBR(acquisitionMilheiroStr),
    [acquisitionMilheiroStr]
  );
  const iberiaInlineCost = program === "IBERIA";

  const metaMilheiroCents = iberiaInlineCost
    ? Math.max(0, acquisitionMilheiroCents) + DEFAULT_TARGET_MARKUP_CENTS
    : compraSel?.metaMilheiroCents || 0;
  const compraMilheiroCents = iberiaInlineCost
    ? acquisitionMilheiroCents
    : compraSel?.custoMilheiroCents || 0;
  const acquisitionCostCents = useMemo(() => {
    const denom = pointsTotal / 1000;
    if (denom <= 0 || compraMilheiroCents <= 0) return 0;
    return Math.round(denom * compraMilheiroCents);
  }, [pointsTotal, compraMilheiroCents]);
  const bonusCents = useMemo(
    () =>
      bonusAboveMetaFromSale(
        {
          points: pointsTotal,
          milheiroNoFeeCents: milheiroCents,
          metaMilheiroCents: metaMilheiroCents,
        },
        employeeBonusAboveMetaBps
      ),
    [milheiroCents, metaMilheiroCents, pointsTotal, employeeBonusAboveMetaBps]
  );
  const selectedAffiliate =
    selectedCliente?.affiliate && selectedCliente.affiliate.isActive
      ? selectedCliente.affiliate
      : null;
  const affiliateProfitPreview = useMemo(
    () =>
      affiliateProfitBaseCents({
        pointsValueCents,
        points: pointsTotal,
        costPerKiloCents: compraMilheiroCents,
        bonusCents: bonusCents + weekendC1Extra,
      }),
    [pointsValueCents, pointsTotal, compraMilheiroCents, bonusCents, weekendC1Extra]
  );
  const affiliateCommissionPreviewCents = useMemo(() => {
    if (!selectedAffiliate) return 0;
    return calcAffiliateCommissionCents({
      profitCents: affiliateProfitPreview.profitCents,
      commissionBps: selectedAffiliate.commissionBps,
    });
  }, [selectedAffiliate, affiliateProfitPreview.profitCents]);
  const realProfitAfterAffiliateCents = useMemo(
    () =>
      affiliateNetProfitAfterCommissionCents({
        profitCents: affiliateProfitPreview.profitCents,
        affiliateCommissionCents: affiliateCommissionPreviewCents,
      }),
    [affiliateProfitPreview.profitCents, affiliateCommissionPreviewCents]
  );


  function badgeClass(priorityLabel: Suggestion["priorityLabel"]) {
    return priorityLabel === "MAX"
      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
      : priorityLabel === "BAIXA"
      ? "bg-slate-100 border-slate-200 text-slate-600"
      : priorityLabel === "INELIGIVEL"
      ? "bg-rose-50 border-rose-200 text-rose-700"
      : "bg-amber-50 border-amber-200 text-amber-700";
  }

  function requestSuggestion(s: Suggestion) {
    if (s.cedente.historicoBloqueio) {
      setBlockWarn(s);
      return;
    }
    selectSuggestion(s);
  }

  function selectSuggestion(s: Suggestion) {
    setSel(s);
    if (program === "LATAM" || program === "SMILES") {
      setBiometriaModalOpen(true);
      setPagamentoLinkReady(null);
      setSearchLinkReady(null);
      setLatamEmissionUnlocked(false);
    } else {
      setBiometriaModalOpen(false);
      setPagamentoLinkReady(null);
      setSearchLinkReady(null);
      setLatamEmissionUnlocked(true);
      if (program === "IBERIA") {
        setRevealCreds(true);
        setShowProgramPass(false);
        setShowEmailPass(false);
        loadCreds(s.cedente.id, program);
      }
    }
    setFlowStep(3);
  }

  // =========================
  // ✅ CREDENCIAIS (REVELAR)
  // =========================
  const [revealCreds, setRevealCreds] = useState(false);
  const [creds, setCreds] = useState<CedenteCreds | null>(null);
  const [loadingCreds, setLoadingCreds] = useState(false);
  const [credsError, setCredsError] = useState("");

  const [showProgramPass, setShowProgramPass] = useState(false);
  const [showEmailPass, setShowEmailPass] = useState(false);

  const credCpf = creds?.cpf || sel?.cedente?.cpf || "";
  const credEmail = (creds?.programEmail ?? creds?.email ?? "") || "";
  const credProgramPass =
    (creds?.programPassword ?? creds?.senhaPrograma ?? "") || "";
  const credEmailPass = (creds?.emailPassword ?? creds?.senhaEmail ?? "") || "";

  async function copyText(label: string, value: string) {
    if (!value) return alert(`Nada para copiar em: ${label}`);
    try {
      await navigator.clipboard.writeText(value);
      alert(`Copiado: ${label}`);
    } catch {
      const ok = prompt(`Copie manualmente (${label}):`, value);
      void ok;
    }
  }

  async function copySilent(value: string) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      prompt("Copie:", value);
    }
  }

  async function loadCreds(cedenteId: string, p: Program, signal?: AbortSignal) {
    setLoadingCreds(true);
    setCredsError("");
    try {
      const url = `/api/cedentes/credentials?cedenteId=${encodeURIComponent(
        cedenteId
      )}&program=${encodeURIComponent(p)}`;
      const out = await api<any>(url, { signal } as any);

      const data = out?.data ?? out?.creds ?? out ?? null;
      if (!data?.cpf) throw new Error("Resposta de credenciais inválida.");

      setCreds(data as CedenteCreds);
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        setCreds(null);
        setCredsError(e?.message || "Erro ao carregar credenciais.");
      }
    } finally {
      if (!signal?.aborted) setLoadingCreds(false);
    }
  }

  // quando troca cedente: reseta credenciais
  useEffect(() => {
    setRevealCreds(false);
    setCreds(null);
    setCredsError("");
    setShowProgramPass(false);
    setShowEmailPass(false);
  }, [sel?.cedente?.id]);

  // quando muda o programa e está revelado: recarrega
  useEffect(() => {
    if (!revealCreds) return;
    if (!sel?.cedente?.id) return;

    const ac = new AbortController();
    loadCreds(sel.cedente.id, program, ac.signal);
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program, revealCreds, sel?.cedente?.id]);

  // Carrega credenciais ao abrir o wizard (LATAM / Smiles).
  useEffect(() => {
    if (!biometriaModalOpen || !sel?.cedente?.id) return;
    if (program !== "LATAM" && program !== "SMILES") return;
    const ac = new AbortController();
    loadCreds(sel.cedente.id, program, ac.signal);
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [biometriaModalOpen, program, sel?.cedente?.id]);

  function resetCedenteBoundState() {
    setSel(null);
    setCompras([]);
    setPurchaseNumero("");
    setRevealCreds(false);
    setCreds(null);
    setCredsError("");
    setShowProgramPass(false);
    setShowEmailPass(false);
    setBiometriaModalOpen(false);
    setPagamentoLinkReady(null);
    setSearchLinkReady(null);
    setLatamEmissionUnlocked(false);
  }

  function changeCedente() {
    resetCedenteBoundState();
    setFlowStep(2);
  }

  function ptsFromCedenteRecord(c: any, p: Program) {
    const n =
      p === "LATAM"
        ? c?.pontosLatam
        : p === "SMILES"
        ? c?.pontosSmiles
        : p === "LIVELO"
        ? c?.pontosLivelo
        : p === "ESFERA"
        ? c?.pontosEsfera
        : c?.pontosIberia;
    return clampInt(n);
  }

  function suggestionFromCedenteRecord(c: any, pts: number): Suggestion {
    const leftover = pts - pointsTotal;
    return {
      cedente: {
        id: String(c.id),
        identificador: String(c.identificador || ""),
        nomeCompleto: String(c.nomeCompleto || ""),
        cpf: String(c.cpf || ""),
        biometriaHorario: c.biometriaHorario || null,
        owner: c.owner
          ? {
              id: String(c.owner.id || ""),
              name: String(c.owner.name || c.owner.login || "—"),
              login: String(c.owner.login || ""),
            }
          : { id: "", name: "—", login: "" },
        impedirBloqueioPax: Boolean(c.impedirBloqueioPax),
        minSellPtsPerPax: typeof c.minSellPtsPerPax === "number" ? c.minSellPtsPerPax : null,
      },
      program,
      pointsNeeded: pointsTotal,
      passengersNeeded: passengers,
      pts,
      paxLimit: sel?.paxLimit || 5,
      usedPassengersYear: 0,
      availablePassengersYear: sel?.paxLimit || 5,
      leftoverPoints: leftover,
      eligible: leftover >= 0,
      priorityLabel:
        leftover < 0
          ? "INELIGIVEL"
          : isMaxLeftover(leftover)
          ? "MAX"
          : leftover > 10000
          ? "OK"
          : "BAIXA",
      alerts: leftover < 0 ? ["PONTOS_INSUFICIENTES"] : [],
    };
  }

  async function switchCedenteKeepWizard(id: string) {
    if (!id || id === sel?.cedente?.id) return;
    const fromList = suggestions.find((s) => s.cedente.id === id);
    if (fromList) {
      setSel(fromList);
      return;
    }
    const out = await api<{ ok: true; data: any }>(
      `/api/cedentes/${encodeURIComponent(id)}`
    );
    const c = out?.data;
    if (!c?.id) throw new Error("Cedente não encontrado.");
    setSel(suggestionFromCedenteRecord(c, ptsFromCedenteRecord(c, program)));
  }

  // Emissor: o cartão da taxa abre no padrão definido pelo admin (sócio ou Vias Aéreas).
  useEffect(() => {
    if (!isEmissor) return;
    (async () => {
      try {
        const qs = previewEmissorId ? `?emissorId=${encodeURIComponent(previewEmissorId)}` : "";
        const res = await fetch(`/api/funcionarios/payment-cards/default${qs}`, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        const def = json?.ok ? json.data : null;
        if (feeCardFromWizardRef.current) return;
        if (def?.isCompany) setFeeCardPreset("VIAS");
        else if (def?.userId) setFeeCardPreset(`USER:${def.userId}`);
        else setFeeCardPreset("VIAS");
      } catch {
        if (!feeCardFromWizardRef.current) setFeeCardPreset("VIAS");
      }
    })();
  }, [isEmissor, previewEmissorId]);

  // carrega funcionários (preferência: /api/funcionarios)
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(withTs("/api/funcionarios?comEmissores=1"), {
          cache: "no-store",
          credentials: "include",
        });
        const json = await res.json().catch(() => ({}));
        if (json?.ok) {
          const data: FuncItem[] = json?.data || [];
          setEmissores(
            ((json?.emissores || []) as UserLite[]).filter((x) => x?.id && x?.name && x?.login)
          );
          setUsers(
            (data || [])
              .filter((x) => x?.id && x?.name && x?.login)
              .map((x) => ({ id: x.id, name: x.name, login: x.login }))
          );
          return;
        }
      } catch {}

      try {
        const out = await api<{ ok: true; users: UserLite[] }>(
          "/api/users/simple"
        );
        setUsers(out.users || []);
      } catch {
        setUsers([]);
      }
    })();
  }, []);

  // label final do cartão (vai no payload)
  const feeCardLabel = useMemo(() => {
    if (feeCardPreset === "VIAS") return "Cartão Vias Aéreas";
    // Emissor não usa o próprio cartão: sem escolha válida, o servidor aplica o padrão.
    if (isEmissor && (feeCardPreset === "SELF" || feeCardPreset === "MANUAL")) return "";
    if (feeCardPreset === "MANUAL") return (feeCardManual || "").trim() || "";
    if (feeCardPreset.startsWith("USER:")) {
      const id = feeCardPreset.slice("USER:".length);
      const u = users.find((x) => x.id === id);
      if (!u) return "";
      return u.login ? `Cartão ${u.name} (@${u.login})` : `Cartão ${u.name}`;
    }
    if (me?.name) {
      return me.login ? `Cartão ${me.name} (@${me.login})` : `Cartão ${me.name}`;
    }
    return "Cartão do vendedor";
  }, [feeCardPreset, feeCardManual, users, me?.name, me?.login, isEmissor]);

  const effectiveSeller = useMemo(() => {
    if (!assignedSellerId) return me;
    return (
      users.find((x) => x.id === assignedSellerId) ||
      emissores.find((x) => x.id === assignedSellerId) ||
      me
    );
  }, [assignedSellerId, users, emissores, me]);

  const effectiveSellerLabel = useMemo(() => {
    if (!effectiveSeller?.id) return "Usuário logado";
    return `${effectiveSeller.name} (@${effectiveSeller.login})`;
  }, [effectiveSeller]);

  // sugestões (debounce + abort)
  useEffect(() => {
    const ac = new AbortController();

    const t = setTimeout(async () => {
      setSugError("");

      if (pointsTotal <= 0 || passengers <= 0) {
        setSuggestions([]);
        setSel(null);
        setLatamPaxLoading(false);
        setLatamPaxError("");
        return;
      }

      setLoadingSug(true);
      try {
        const url = `/api/vendas/sugestoes?program=${encodeURIComponent(
          program
        )}&points=${encodeURIComponent(
          String(pointsTotal)
        )}&passengers=${encodeURIComponent(String(passengers))}`;

        const out = await api<{ ok: true; suggestions: Suggestion[] }>(url, {
          signal: ac.signal,
        } as any);

        let nextList = out.suggestions || [];

        // Mantém o cálculo de PAX LATAM sempre alinhado ao painel (janela 365d).
        if (program === "LATAM" && nextList.length) {
          setLatamPaxLoading(true);
          setLatamPaxError("");
          try {
            const ids = nextList.map((s) => s.cedente.id);

            const panel = await api<EmissionsPanelResp>("/api/emissions/panel", {
              method: "POST",
              body: JSON.stringify({
                programa: programToKey(program),
                months: 13,
                cedenteIds: ids,
              }),
              signal: ac.signal,
            } as any);

            const map = new Map<string, number>();
            for (const r of panel?.rows || []) {
              map.set(String(r.cedenteId), Number(r.total || 0));
            }

            nextList = nextList.map((s) => {
              const used = map.get(s.cedente.id);
              if (used == null) return s;
              return applyLatamWindow(s, used);
            });
            // Após janela 365d: tira contas “impedir bloqueio” que estourariam PAX
            nextList = nextList.filter(
              (s) =>
                !(
                  (s.cedente.impedirBloqueioPax || s.cedente.historicoBloqueio) &&
                  s.alerts.includes("PASSAGEIROS_ESTOURADOS_COM_PONTOS")
                )
            );
          } catch (e: any) {
            if (e?.name !== "AbortError") {
              setLatamPaxError(
                e?.message || "Falha ao ajustar PAX (janela 365 dias)."
              );
            }
          } finally {
            if (!ac.signal.aborted) setLatamPaxLoading(false);
          }
        } else {
          setLatamPaxLoading(false);
          setLatamPaxError("");
        }

        nextList = nextList.filter((s) =>
          saleMeetsCedenteMinPts({
            minSellPtsPerPax: s.cedente.minSellPtsPerPax,
            pointsNeeded: pointsTotal,
            passengersNeeded: passengers,
            leftoverPoints: s.leftoverPoints,
          })
        );

        setSuggestions(nextList);

        if (sel?.cedente?.id) {
          const selected = nextList.find((x) => x.cedente.id === sel.cedente.id);
          if (!selected) setSel(null);
          else setSel(selected);
        }
      } catch (e: any) {
        if (e?.name !== "AbortError") {
          setSuggestions([]);
          setSel(null);
          setSugError(e?.message || "Erro ao carregar sugestões");
        }
      } finally {
        if (!ac.signal.aborted) setLoadingSug(false);
      }
    }, 250);

    return () => {
      ac.abort();
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program, pointsTotal, passengers]);

  // ✅ mantém selectedCliente em sync quando escolhe no select
  useEffect(() => {
    if (!clienteId) {
      setSelectedCliente(null);
      return;
    }
    const found = clientes.find((c) => c.id === clienteId);
    if (found) setSelectedCliente(found);
  }, [clienteId, clientes]);

  // ✅ cliente search (com âncora do selecionado)
  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(async () => {
      if (!sel?.cedente?.id) return;

      const q = clienteQ.trim();
      setClientesError("");

      const isRecent = q.length < 2;

      setLoadingClientes(true);
      try {
        const url = isRecent
          ? `/api/clientes/search?recent=1`
          : `/api/clientes/search?q=${encodeURIComponent(q)}`;
        const out = await api<any>(url, { signal: ac.signal } as any);

        let list: ClienteLite[] =
          out?.clientes ||
          out?.data?.clientes ||
          out?.data?.data?.clientes ||
          [];
        if (!Array.isArray(list)) list = [];

        if (
          selectedCliente?.id &&
          !list.some((x) => x.id === selectedCliente.id)
        ) {
          list = [selectedCliente, ...list];
        }

        setClientes(list);
      } catch (e: any) {
        if (e?.name !== "AbortError") {
          const fallback = selectedCliente ? [selectedCliente] : [];
          setClientes(fallback);

          if (!isRecent)
            setClientesError(e?.message || "Erro ao buscar clientes.");
        }
      } finally {
        if (!ac.signal.aborted) setLoadingClientes(false);
      }
    }, 250);

    return () => {
      ac.abort();
      clearTimeout(t);
    };
  }, [clienteQ, sel?.cedente?.id, selectedCliente?.id]);

  useEffect(() => {
    function handleOutsideClick(ev: MouseEvent) {
      if (!clientComboboxRef.current) return;
      if (!clientComboboxRef.current.contains(ev.target as Node)) {
        setClientDropdownOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  function handleSelectCliente(cliente: ClienteLite) {
    setClienteId(cliente.id);
    setSelectedCliente(cliente);
    setClienteQ(cliente.nome);
    setClientes((prev) => [cliente, ...prev.filter((x) => x.id !== cliente.id)]);
    setClientDropdownOpen(false);
    setClientesError("");
  }

  async function criarClienteRapido() {
    setCreateClienteError("");

    const nome = (novoCliente.nome || "").trim();
    if (!nome) return setCreateClienteError("Informe o nome do cliente.");

    if (novoCliente.origem === "OUTROS" && !novoCliente.origemDescricao.trim()) {
      return setCreateClienteError("Em 'Outros', descreva a origem.");
    }

    setCreatingCliente(true);
    try {
      const payload = {
        tipo: novoCliente.tipo,
        nome,
        cpfCnpj: novoCliente.cpfCnpj ? onlyDigits(novoCliente.cpfCnpj) : null,
        telefone: novoCliente.telefone ? onlyDigits(novoCliente.telefone) : null,
        origem: novoCliente.origem,
        origemDescricao:
          novoCliente.origem === "OUTROS"
            ? novoCliente.origemDescricao.trim()
            : null,
      };

      const out = await api<any>("/api/clientes", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const raw = out?.data?.cliente || out?.cliente || null;
      if (!raw?.id) throw new Error("Cliente criado, mas resposta inválida.");

      const created: ClienteLite = {
        id: String(raw.id),
        identificador: String(raw.identificador || raw.code || raw.ident || "—"),
        nome: String(raw.nome || raw.name || nome),
        cpfCnpj: raw.cpfCnpj ?? null,
        telefone: raw.telefone ?? null,
      };

      setClienteId(created.id);
      setSelectedCliente(created);
      setClienteQ(created.nome);
      setClientDropdownOpen(false);

      setClientes((prev) => {
        const exists = prev.some((x) => x.id === created.id);
        const next = exists ? prev : [created, ...prev];
        return [created, ...next.filter((x) => x.id !== created.id)].slice(
          0,
          20
        );
      });

      setClienteModalOpen(false);
      setNovoCliente({
        tipo: "PESSOA",
        nome: "",
        cpfCnpj: "",
        telefone: "",
        origem: "BALCAO_MILHAS",
        origemDescricao: "",
      });
    } catch (e: any) {
      setCreateClienteError(e?.message || "Falha ao criar cliente.");
    } finally {
      setCreatingCliente(false);
    }
  }

  // ✅ quando escolhe cedente -> carrega compras LIBERADAS (CLOSED) daquele cedente
  useEffect(() => {
    const ac = new AbortController();

    (async () => {
      if (!sel?.cedente?.id) {
        setCompras([]);
        setPurchaseNumero("");
        setLoadingCompras(false);
        return;
      }

      setLoadingCompras(true);
      try {
        const url = `/api/compras/liberadas?cedenteId=${encodeURIComponent(
          sel.cedente.id
        )}&program=${encodeURIComponent(program)}`;

        const out = await api<{ ok: true; compras: CompraLiberada[] }>(url, {
          signal: ac.signal,
        } as any);

        const list = Array.isArray(out.compras) ? out.compras : [];
        setCompras(list);

        setPurchaseNumero((prev) => {
          if (prev && list.some((c) => c.numero === prev)) return prev;
          if (list.length === 1) return list[0].numero;
          return "";
        });
      } catch (e: any) {
        if (e?.name !== "AbortError") {
          setCompras([]);
          setPurchaseNumero("");
        }
      } finally {
        if (!ac.signal.aborted) setLoadingCompras(false);
      }
    })();

    return () => ac.abort();
  }, [sel?.cedente?.id, program]);

  useEffect(() => {
    if (program !== "IBERIA") return;
    const ac = new AbortController();
    (async () => {
      try {
        const out = await api<{
          ok: true;
          data?: { ratesCents?: { iberiaRateCents?: number } };
        }>("/api/resumo", { signal: ac.signal } as any);
        const cents = Number(out?.data?.ratesCents?.iberiaRateCents || 0);
        if (cents > 0) {
          setAcquisitionMilheiroStr((prev) =>
            prev.trim() ? prev : centsToMoneyInputBR(cents)
          );
        }
      } catch (e: any) {
        if (e?.name === "AbortError") return;
      }
    })();
    return () => ac.abort();
  }, [program]);

  // ✅ helper: formata input de pontos e manda pro setter certo
  function onChangePoints(setter: (v: string) => void, v: string) {
    const digits = (v || "").replace(/\D+/g, "");
    if (!digits) return setter("");
    const n = clampInt(digits);
    setter(n.toLocaleString("pt-BR"));
  }

  const canSave = useMemo(() => {
    if (!sel?.eligible) return false;
    if ((program === "LATAM" || program === "SMILES") && !latamEmissionUnlocked)
      return false;
    if (!clienteId) return false;
    if (program === "IBERIA") {
      if (acquisitionMilheiroCents <= 0) return false;
    } else {
      if (!purchaseNumero) return false;
      if (!compraSel) return false;
    }
    if (pointsTotal <= 0 || passengers <= 0) return false;
    if (milheiroCents <= 0) return false;
    if (!locator?.trim()) return false; // ✅ obrigatório
    if (
      (program === "SMILES" || program === "LATAM") &&
      !firstPassengerLastName.trim()
    )
      return false;
    if ((program === "SMILES" || program === "LATAM") && !departureDate) return false;
    if (program === "LATAM") {
      const pc = (purchaseCode || "").trim().toUpperCase();
      // Opcional se pulou o Order ID; se preencher, precisa ser LA…
      if (pc && !/^LA[A-Z0-9]+$/i.test(pc)) return false;
    }
    if (
      program === "SMILES" &&
      !/^[A-Z]{3}$/.test((departureAirportIata || "").trim().toUpperCase())
    )
      return false;
    if (feeCardPreset === "MANUAL" && !feeCardLabel) return false;
    return true;
  }, [
    sel?.eligible,
    latamEmissionUnlocked,
    clienteId,
    purchaseNumero,
    compraSel,
    acquisitionMilheiroCents,
    pointsTotal,
    passengers,
    milheiroCents,
    locator,
    purchaseCode,
    program,
    firstPassengerLastName,
    departureAirportIata,
    departureDate,
    feeCardPreset,
    feeCardLabel,
  ]);

  const [postSaveOpen, setPostSaveOpen] = useState(false);
  /** Parceiro Voar Fácil: pedido lido pela extensão + venda salva para preencher a emissão. */
  const [voarFacilOrder, setVoarFacilOrder] = useState<VoarFacilOrderLite | null>(null);
  const [showVoarFacilPicker, setShowVoarFacilPicker] = useState(false);
  const [savedSaleId, setSavedSaleId] = useState<string | null>(null);
  const [voarFacilFilling, setVoarFacilFilling] = useState(false);
  const [voarFacilMsg, setVoarFacilMsg] = useState("");
  /** Fluxo escolhido ao abrir a venda: normal (como sempre) ou parceiro (Voar Fácil). */
  const [saleFlow, setSaleFlow] = useState<"NORMAL" | "PARCEIRO" | null>(null);
  const [vfLink, setVfLink] = useState("");
  const [vfReading, setVfReading] = useState(false);
  const [vfReadError, setVfReadError] = useState("");

  function readVoarFacilLink() {
    return readVoarFacilLinkFrom(vfLink);
  }

  async function readVoarFacilLinkFrom(raw: string) {
    const url = raw.trim();
    if (!url || vfReading) return;
    setVfReading(true);
    setVfReadError("");
    try {
      const res = await fetch("/api/voarfacil/orders/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Não consegui ler o pedido.");
      applyVoarFacilToSale(json.data);
    } catch (e) {
      setVfReadError(e instanceof Error ? e.message : "Não consegui ler o pedido.");
    } finally {
      setVfReading(false);
    }
  }

  /** Preenche a etapa 1 com o que a OpenAI leu da ordem do Telegram; o que não achou fica em branco. */
  function applyTelegramToSale(p: {
    passengerText: string;
    flight: TelegramFlightApply | null;
    sale?: TelegramSaleData | null;
  }) {
    const s = p.sale || null;
    const f = p.flight;
    const filled: string[] = [];
    const missing: string[] = [];

    if (s?.program) {
      setProgram(s.program);
      filled.push(s.program);
    }
    const trip = s?.trip || f?.trip || null;
    if (trip) {
      setTripKind(trip === "IDA_VOLTA" ? "IDA_VOLTA" : "IDA");
      filled.push(trip === "IDA_VOLTA" ? "ida e volta" : "só ida");
    }

    const adt = s?.adt ?? f?.adt ?? null;
    const chd = s?.chd ?? f?.chd ?? null;
    const inf = s?.inf ?? f?.inf ?? null;
    if (adt !== null || chd !== null || inf !== null) {
      setAdultPassengers(Math.max(1, Math.min(9, adt ?? 1)));
      setChildPassengers(Math.max(0, Math.min(9, chd ?? 0)));
      setInfantPassengers(Math.max(0, Math.min(9, inf ?? 0)));
      filled.push(paxLabel(Math.max(1, adt ?? 1), chd ?? 0, inf ?? 0));
    } else {
      missing.push("passageiros");
    }

    if (s?.idaMiles) {
      setPointsMode(s.milesKind === "POR_PAX" ? "POR_PAX" : "TOTAL");
      setIdaStr(s.idaMiles.toLocaleString("pt-BR"));
      setVoltaStr(s.voltaMiles ? s.voltaMiles.toLocaleString("pt-BR") : "");
      filled.push(`milhas ${s.milesKind === "POR_PAX" ? "por passageiro" : "total"}`);
    } else {
      setIdaStr("");
      setVoltaStr("");
      missing.push("milhas");
    }

    if (s?.milheiroCents) {
      setMilheiroStr(centsToMoneyInputBR(s.milheiroCents));
      filled.push("milheiro");
    } else {
      missing.push("milheiro");
    }

    if (f?.outbound) setDepartureDate(f.outbound);
    if (f?.inbound) setReturnDate(f.inbound);
    if (f?.outbound) filled.push("data do voo");

    const first = p.passengerText ? parsePassengerText(p.passengerText)[0] : null;
    if (first?.lastName) setFirstPassengerLastName(first.lastName.toUpperCase());

    setTgPrefill({ passengerText: p.passengerText, flight: f, filled, missing, note: s?.note || null });
    setTgPrefillKey(String(Date.now()));
  }

  function applyVoarFacilToSale(o: VoarFacilOrderLite) {
    const d = o.data;
    const totals = voarFacilLegTotals(d);
    setProgram("LATAM");
    setTripKind(d.trip === "IDA_VOLTA" ? "IDA_VOLTA" : "IDA");
    setPointsMode("TOTAL");
    setIdaStr(totals.ida ? totals.ida.toLocaleString("pt-BR") : "");
    setVoltaStr(totals.volta ? totals.volta.toLocaleString("pt-BR") : "");
    setAdultPassengers(Math.max(1, Math.min(9, d.counts.adt || 1)));
    setChildPassengers(Math.max(0, Math.min(9, d.counts.chd || 0)));
    setInfantPassengers(Math.max(0, Math.min(9, d.counts.inf || 0)));
    const ida = d.legs.find((l) => l.direction === "IDA");
    const volta = d.legs.find((l) => l.direction === "VOLTA");
    if (ida?.date) setDepartureDate(ida.date);
    if (volta?.date) setReturnDate(volta.date);
    const first = d.passengers[0];
    if (first?.lastName) setFirstPassengerLastName(first.lastName.toUpperCase());
    setVoarFacilOrder(o);
  }

  async function fillVoarFacil() {
    if (!voarFacilOrder || !savedSaleId || voarFacilFilling) return;
    setVoarFacilFilling(true);
    setVoarFacilMsg("");
    try {
      const res = await fetch(`/api/voarfacil/orders/${voarFacilOrder.id}/fill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saleId: savedSaleId, pdfUrl: latamPdfUrl.trim() || null }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Falha ao preparar o Voar Fácil.");
      setVoarFacilMsg(
        [
          json.data.overLimit ? "Atenção: a taxa da venda passa do limite do pedido." : "",
          json.data.eticketNote || (latamPdfUrl.trim() ? "" : "Sem link do comprovante: e-tickets ficam para preencher."),
          "Abri o Voar Fácil — clique em Preencher no painel da extensão, confira e Envie.",
        ]
          .filter(Boolean)
          .join(" ")
      );
      window.open(json.data.url, "_blank");
    } catch (e) {
      setVoarFacilMsg(e instanceof Error ? e.message : "Falha ao preparar o Voar Fácil.");
    } finally {
      setVoarFacilFilling(false);
    }
  }
  const [postSaveMsg, setPostSaveMsg] = useState("");
  const [finalizeSuggest, setFinalizeSuggest] = useState<{
    purchaseId: string;
    purchaseNumero: string;
    remainingPoints: number;
    /** Ausente para o emissor (não vê o lucro). */
    profitCents?: number;
    profitHidden?: boolean;
    negativeProfit?: boolean;
    threshold: number;
  } | null>(null);
  const [finalizeSuggestOpen, setFinalizeSuggestOpen] = useState(false);
  const [finalizeBusy, setFinalizeBusy] = useState(false);

  // ✅ confirmação + overlay saving
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmZeroFee, setConfirmZeroFee] = useState(false);
  const [confirmPassengerRisk, setConfirmPassengerRisk] = useState(false);
  const [confirmCloseSale, setConfirmCloseSale] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const feeIsZero = embarqueFeeCents <= 0;
  const passengerRisk = Boolean(sel?.alerts?.includes("PASSAGEIROS_ESTOURADOS_COM_PONTOS"));

  function openConfirmModal() {
    setConfirmZeroFee(false);
    setConfirmPassengerRisk(false);
    setConfirmCloseSale(false);
    setConfirmOpen(true);
  }

  function closeConfirmModal() {
    setConfirmZeroFee(false);
    setConfirmPassengerRisk(false);
    setConfirmCloseSale(false);
    setConfirmOpen(false);
  }

  async function doSave() {
    if (isSaving) return; // ✅ trava duplo clique

    if (!sel?.eligible) return alert("Selecione um cedente elegível.");
    if ((program === "LATAM" || program === "SMILES") && !latamEmissionUnlocked) {
      setBiometriaModalOpen(true);
      return alert(
        "Conclua o fluxo de acesso/biometria antes de salvar a emissão."
      );
    }
    if (!clienteId) return alert("Selecione um cliente.");
    if (program === "IBERIA") {
      if (acquisitionMilheiroCents <= 0) {
        return alert("Informe o milheiro de aquisição Iberia.");
      }
    } else {
      if (!purchaseNumero)
        return alert("Selecione a compra LIBERADA (ID00018).");
      if (!compraSel) return alert("Compra selecionada inválida.");
    }
    if (pointsTotal <= 0 || passengers <= 0)
      return alert("Pontos/Passageiros inválidos.");
    if (milheiroCents <= 0) return alert("Milheiro inválido.");
    if (!locator?.trim())
      return alert("Informe o localizador (obrigatório).");
    if (
      (program === "SMILES" || program === "LATAM") &&
      !firstPassengerLastName.trim()
    )
      return alert(
        "Informe o sobrenome do primeiro passageiro (obrigatório para Smiles e Latam)."
      );
    if ((program === "SMILES" || program === "LATAM") && !departureDate)
      return alert("Informe a data de ida (obrigatória para Smiles e Latam).");
    if (program === "LATAM") {
      const pc = (purchaseCode || "").trim().toUpperCase();
      if (pc && !/^LA[A-Z0-9]+$/i.test(pc))
        return alert("Código de compra LATAM inválido (deve começar com LA).");
    }
    if (
      program === "SMILES" &&
      !/^[A-Z]{3}$/.test((departureAirportIata || "").trim().toUpperCase())
    )
      return alert(
        "Informe o aeroporto de ida com 3 letras (IATA), ex.: GRU."
      );
    if (feeCardPreset === "MANUAL" && !feeCardLabel)
      return alert("Informe o nome do cartão (manual).");

    const payload = {
      program,
      points: pointsTotal,
      passengers,
      cedenteId: sel.cedente.id,
      clienteId,
      purchaseNumero:
        program === "IBERIA" ? null : compraSel?.numero || purchaseNumero || null,
      acquisitionMilheiroCents:
        program === "IBERIA" ? acquisitionMilheiroCents : undefined,
      date: dateISO,
      milheiroCents,
      embarqueFeeCents,
      feeCardLabel: feeCardLabel || null,
      locator: locator?.trim() || null,
      sellerId: effectiveSeller?.id || null,
      purchaseCode: (purchaseCode || "").trim().toUpperCase() || null,
      firstPassengerLastName: firstPassengerLastName.trim() || null,
      departureAirportIata: (departureAirportIata || "").trim().toUpperCase() || null,
      departureDate: departureDate || null,
      returnDate: returnDate || null,
    };

    setIsSaving(true);
    try {
      const created = await api<{
        ok: true;
        sale: { id: string; numero: string };
        finalizeSuggest: {
          purchaseId: string;
          purchaseNumero: string;
          remainingPoints: number;
          profitCents?: number;
          profitHidden?: boolean;
          negativeProfit?: boolean;
          threshold: number;
        } | null;
      }>("/api/vendas", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const msg = buildClientChargeMessage({
        dateISO,
        vendedorNome: effectiveSeller?.name || me?.name || null,
        clienteNome: selectedCliente?.nome || null,
        program,
        pointsTotal,
        passengers,
        milheiroCents,
        pointsValueCents,
        embarqueFeeCents,
        totalCents,
        feeCardLabel: feeCardLabel || "—",
        locator,
        pdfUrl: toShortLatamDocumentPdfUrl(latamPdfUrl),
      });

      setSavedSaleId(created.sale.id);
      setFinalizeSuggest(created.finalizeSuggest ?? null);
      setFinalizeSuggestOpen(false);
      setPostSaveMsg(msg);
      setPostSaveOpen(true);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setIsSaving(false);
    }
  }

  function dismissChargeMessage(opts?: { copy?: boolean; goVendasIfNoSuggest?: boolean }) {
    void (async () => {
      if (opts?.copy) {
        try {
          await navigator.clipboard.writeText(postSaveMsg);
        } catch {}
      }
      setPostSaveOpen(false);
      if (finalizeSuggest) {
        setFinalizeSuggestOpen(true);
        return;
      }
      if (opts?.goVendasIfNoSuggest !== false) {
        window.location.href = isEmissor ? "/dashboard/vendas/nova" : "/dashboard/vendas";
      }
    })();
  }

  async function acceptFinalizeSuggest() {
    if (!finalizeSuggest || finalizeBusy) return;
    setFinalizeBusy(true);
    try {
      await api<{ ok: true }>("/api/vendas/compras-finalizar", {
        method: "PATCH",
        body: JSON.stringify({ purchaseId: finalizeSuggest.purchaseId }),
      });
      setFinalizeSuggestOpen(false);
      setFinalizeSuggest(null);
      window.location.href = isEmissor ? "/dashboard/vendas/nova" : "/dashboard/vendas";
    } catch (e: any) {
      alert(e?.message || "Falha ao finalizar a compra.");
    } finally {
      setFinalizeBusy(false);
    }
  }

  function declineFinalizeSuggest() {
    setFinalizeSuggestOpen(false);
    setFinalizeSuggest(null);
    window.location.href = isEmissor ? "/dashboard/vendas/nova" : "/dashboard/vendas";
  }

  const eligibleSuggestions = useMemo(
    () =>
      suggestions.filter(
        (s) => s.eligible !== false && s.priorityLabel !== "INELIGIVEL"
      ),
    [suggestions]
  );

  const filteredSuggestions = useMemo(() => {
    const q = normStr(cedenteQ);
    if (!q) return eligibleSuggestions;

    return eligibleSuggestions.filter((s) => {
      const hay = [
        s.cedente.nomeCompleto,
        s.cedente.identificador,
        s.cedente.cpf,
        s.cedente.owner?.name,
        s.cedente.owner?.login,
      ]
        .map(normStr)
        .join(" | ");
      return hay.includes(q);
    });
  }, [eligibleSuggestions, cedenteQ]);

  const visibleSuggestions = filteredSuggestions;
  /** Muda a cada nova lista/busca para reanimar a entrada das linhas. */
  const sugAnimKey = useMemo(
    () => `${normStr(cedenteQ)}|${filteredSuggestions.map((s) => s.cedente.id).join(",")}`,
    [cedenteQ, filteredSuggestions]
  );

  // Prioridade máxima: conta que fica quase zerada (se estourar CPFs, mostra o aviso).
  const maxSuggestions = useMemo(
    () => visibleSuggestions.filter(isMaxSuggestion),
    [visibleSuggestions]
  );
  const maxKey = `${program}|${pointsTotal}|${passengers}|${maxSuggestions.map((s) => s.cedente.id).join(",")}`;
  /** Lista em que o usuário pediu para ver as outras contas (ninguém da prioridade máxima respondeu). */
  const [showOthersKey, setShowOthersKey] = useState<string | null>(null);
  /** Lista cujo pop-up de prioridade máxima já foi visto. */
  const [maxPopupSeenKey, setMaxPopupSeenKey] = useState<string | null>(null);
  const searchingCedente = normStr(cedenteQ).length > 0;
  const onlyMax = maxSuggestions.length > 0 && !searchingCedente && showOthersKey !== maxKey;
  const listSuggestions = onlyMax
    ? maxSuggestions
    : [...maxSuggestions, ...visibleSuggestions.filter((s) => !isMaxSuggestion(s))];
  const otherSuggestionsCount = visibleSuggestions.length - maxSuggestions.length;
  const maxPopupOpen =
    flowStep === 2 &&
    !sel &&
    !loadingSug &&
    !searchingCedente &&
    maxSuggestions.length > 0 &&
    maxPopupSeenKey !== maxKey;

  const countLabel = useMemo(() => {
    if (loadingSug) return "Calculando...";
    if (sel) return "Selecionado";
    const q = normStr(cedenteQ);
    if (!eligibleSuggestions.length) return "0 resultados";
    if (q)
      return `${filteredSuggestions.length} de ${eligibleSuggestions.length} (busca)`;
    return `${eligibleSuggestions.length} elegíveis`;
  }, [loadingSug, sel, cedenteQ, eligibleSuggestions.length, filteredSuggestions.length]);

  const selfLabel = useMemo(
    () => (me?.name ? `Meu cartão (${me.name})` : "Meu cartão"),
    [me?.name]
  );

  const selfSellerLabel = useMemo(() => {
    if (!me?.id) return "Usuário logado";
    return `${me.name} (@${me.login})`;
  }, [me]);

  // ======================================================
  // ✅ WhatsApp do cedente (somente LATAM)
  // ======================================================
  const [waMap, setWaMap] = useState<
    Record<
      string,
      { telefone: string | null; whatsappE164: string | null; whatsappUrl: string | null }
    >
  >({});
  const [waLoading, setWaLoading] = useState(false);
  const [waError, setWaError] = useState("");

  const selWhatsApp = useMemo(() => {
    const id = sel?.cedente?.id;
    return id ? waMap[id] || null : null;
  }, [sel?.cedente?.id, waMap]);

  const selWhatsAppMessage = useMemo(() => {
    const nome = sel?.cedente?.nomeCompleto?.trim();
    if (!nome) return "";
    return biometriaDisponivelWaMsg(nome, me?.name);
  }, [sel?.cedente?.nomeCompleto, me?.name]);

  const selWhatsAppOpenUrl = useMemo(
    () => buildWhatsAppUrlFromContact(selWhatsApp, selWhatsAppMessage),
    [selWhatsApp, selWhatsAppMessage]
  );

  const selWhatsAppPhoneLabel = useMemo(() => {
    if (!selWhatsApp) return "";
    const raw = String(selWhatsApp.telefone || selWhatsApp.whatsappE164 || "").trim();
    if (!raw) return "";
    const digits = raw.replace(/\D/g, "");
    if (digits.length >= 10) {
      const d = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
      if (d.length === 11) {
        return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
      }
      if (d.length === 10) {
        return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
      }
    }
    return raw;
  }, [selWhatsApp]);

  function completeBiometriaWizard(result: {
    purchaseCode: string | null;
    pagamentoLink: string | null;
    searchLink: string | null;
    departureDate: string | null;
    returnDate: string | null;
    skippedOrder: boolean;
    feeCardPreset?: string | null;
    searchPax?: { adt: number; chd: number; inf: number } | null;
  }) {
    if (result.searchPax) {
      const sp = {
        adt: Math.max(1, Math.min(9, Math.floor(result.searchPax.adt) || 1)),
        chd: Math.max(0, Math.min(9, Math.floor(result.searchPax.chd) || 0)),
        inf: Math.max(0, Math.min(9, Math.floor(result.searchPax.inf) || 0)),
      };
      const changed =
        sp.adt !== adultPassengers ||
        sp.chd !== childPassengers ||
        sp.inf !== infantPassengers;
      setSearchPax(sp);
      setAdultPassengers(sp.adt);
      setChildPassengers(sp.chd);
      setInfantPassengers(sp.inf);
      setSearchPaxNotice(
        changed
          ? `PAX ajustado pela pesquisa: era ${paxLabel(
              adultPassengers,
              childPassengers,
              infantPassengers
            )}, agora ${paxLabel(sp.adt, sp.chd, sp.inf)}.`
          : null
      );
    }
    if (result.purchaseCode) {
      setPurchaseCode(result.purchaseCode);
    }
    setPagamentoLinkReady(result.pagamentoLink);
    setSearchLinkReady(result.searchLink);
    if (result.departureDate) setDepartureDate(result.departureDate);
    if (result.returnDate) setReturnDate(result.returnDate);
    if (
      result.feeCardPreset &&
      !(isEmissor && result.feeCardPreset === "SELF")
    ) {
      feeCardFromWizardRef.current = true;
      setFeeCardPreset(result.feeCardPreset);
    }
    setLatamEmissionUnlocked(true);
    setBiometriaModalOpen(false);
    setFlowStep(3);
  }

  type LatamReceiptData = {
    purchaseCode: string | null;
    locator: string | null;
    passengerFullName: string | null;
    firstPassengerLastName: string | null;
    departureDate: string | null;
    returnDate: string | null;
    miles: number | null;
    taxReaisCents: number | null;
    ticketNumber: string | null;
    originIata: string | null;
    destinationIata: string | null;
  };

  function applyLatamReceipt(data: LatamReceiptData, opts?: { partial?: boolean }) {
    const filled: string[] = [];
    setLatamMilesDiverge("");

    if (data.purchaseCode) {
      const code = data.purchaseCode.toUpperCase();
      setPurchaseCode(code);
      if (/^LA[A-Z0-9]+$/i.test(code)) {
        setPagamentoLinkReady(buildLatamPagamentoLink(code));
      }
      filled.push("Order ID");
    }
    if (data.locator) {
      setLocator(data.locator.toUpperCase());
      filled.push("localizador");
    }
    if (data.firstPassengerLastName) {
      setFirstPassengerLastName(data.firstPassengerLastName.toUpperCase());
      filled.push("sobrenome");
    }
    if (data.departureDate) {
      setDepartureDate(data.departureDate);
      filled.push("data ida");
    }
    if (data.returnDate) {
      setReturnDate(data.returnDate);
      filled.push("data volta");
    }
    if (data.taxReaisCents != null && data.taxReaisCents >= 0) {
      setEmbarqueStr(centsToMoneyInputBR(data.taxReaisCents));
      filled.push("taxa");
    }

    // Milhas do PDF prevalecem se divergirem do que está na venda.
    if (data.miles != null && data.miles > 0) {
      const prevPoints = pointsTotal;
      if (prevPoints !== data.miles) {
        setPointsMode("TOTAL");
        setIdaStr(data.miles.toLocaleString("pt-BR"));
        setVoltaStr("");
        filled.push("milhas");
        setLatamMilesDiverge(
          `Divergência de milhas: a venda tinha ${fmtInt(prevPoints)} e o PDF tem ${fmtInt(
            data.miles
          )}. Atualizei para o valor do comprovante — confira se o cedente/compra ainda batem.`
        );
      } else {
        filled.push("milhas");
      }
    }

    if (opts?.partial) {
      setLatamPdfNote(
        data.purchaseCode
          ? `Só consegui o Order ID pela URL (${data.purchaseCode}). Complete localizador/taxa/datas na mão.`
          : "Não consegui ler o comprovante por este link. Preencha manualmente."
      );
    } else if (filled.length) {
      setLatamPdfNote(`Preenchido: ${filled.join(", ")}. Confira antes de salvar.`);
    } else {
      setLatamPdfNote("Link lido, mas não achei campos reconhecíveis. Preencha manualmente.");
    }
  }

  async function extractLatamReceipt(rawUrl?: string) {
    if (program !== "LATAM") return;
    const url = String(rawUrl ?? latamPdfUrl).trim();
    if (!url) {
      setLatamPdfError("Cole o link do comprovante ou o Order ID (LA…).");
      return;
    }

    const shortPdf = toShortLatamDocumentPdfUrl(url);
    if (shortPdf && shortPdf !== url) {
      lastLatamPdfExtractUrl.current = shortPdf;
      setLatamPdfUrl(shortPdf);
    }

    // Feedback imediato: Order ID já vem na URL.
    const instantCode = purchaseCodeFromLatamPdfUrl(url);
    if (instantCode) {
      setPurchaseCode(instantCode);
      setPagamentoLinkReady(buildLatamPagamentoLink(instantCode));
      setLatamPdfNote(`Order ID detectado: ${instantCode}. Lendo o restante…`);
    }

    setLatamPdfLoading(true);
    setLatamPdfError("");
    setLatamMilesDiverge("");
    const ac = new AbortController();
    const timer = window.setTimeout(() => ac.abort(), 18_000);
    try {
      const res = await fetch("/api/vendas/latam-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        cache: "no-store",
        signal: ac.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Falha ao ler o comprovante.");
      }
      if (!json.data) throw new Error("Resposta sem dados.");
      applyLatamReceipt(json.data as LatamReceiptData, {
        partial: Boolean(json.partial || json.fetchFailed),
      });
      if (json.fetchFailed && json.error) setLatamPdfError(String(json.error));
    } catch (e: any) {
      // Permite tentar de novo (apagar e colar o link).
      if (lastLatamPdfExtractUrl.current === url) lastLatamPdfExtractUrl.current = "";
      if (e?.name === "AbortError") {
        setLatamPdfError(
          "Demorou demais para responder. Order ID (se houver na URL) já foi preenchido — complete o resto na mão."
        );
      } else {
        setLatamPdfError(e?.message || "Falha ao ler o comprovante.");
      }
      if (instantCode) {
        applyLatamReceipt(
          {
            purchaseCode: instantCode,
            locator: null,
            passengerFullName: null,
            firstPassengerLastName: null,
            departureDate: null,
            returnDate: null,
            miles: null,
            taxReaisCents: null,
            ticketNumber: null,
            originIata: null,
            destinationIata: null,
          },
          { partial: true }
        );
      }
    } finally {
      window.clearTimeout(timer);
      setLatamPdfLoading(false);
    }
  }

  // Extrai sozinho ao colar/digitar um link de comprovante LATAM.
  useEffect(() => {
    if (program !== "LATAM") return;
    const url = latamPdfUrl.trim();
    if (!url) {
      lastLatamPdfExtractUrl.current = "";
      return;
    }
    const looksLikeLatamPdf = isProcessableLatamReceiptInput(url);
    if (!looksLikeLatamPdf) return;
    if (url === lastLatamPdfExtractUrl.current) return;

    const t = window.setTimeout(() => {
      if (latamPdfUrl.trim() !== url) return;
      if (url === lastLatamPdfExtractUrl.current) return;
      lastLatamPdfExtractUrl.current = url;
      void extractLatamReceipt(url);
    }, 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latamPdfUrl, program]);

  async function loadCedentesWhatsapp(signal?: AbortSignal) {
    setWaLoading(true);
    setWaError("");
    try {
      const out = await api<any>("/api/cedentes/whatsapp", { signal } as any);
      const rows = Array.isArray(out?.rows)
        ? out.rows
        : Array.isArray(out?.data?.rows)
        ? out.data.rows
        : Array.isArray(out?.data)
        ? out.data
        : [];

      const next: Record<
        string,
        { telefone: string | null; whatsappE164: string | null; whatsappUrl: string | null }
      > = {};

      for (const r of rows) {
        if (!r?.id) continue;
        next[String(r.id)] = {
          telefone: r.telefone ?? null,
          whatsappE164: r.whatsappE164 ?? null,
          whatsappUrl: r.whatsappUrl ?? null,
        };
      }

      setWaMap(next);
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        setWaError(e?.message || "Erro ao carregar WhatsApp dos cedentes.");
      }
    } finally {
      if (!signal?.aborted) setWaLoading(false);
    }
  }

  // ✅ carrega WhatsApp ao entrar na lista de cedentes (LATAM / Smiles)
  useEffect(() => {
    if (flowStep !== 2) return;
    if (program !== "LATAM" && program !== "SMILES") return;
    if (Object.keys(waMap).length > 0) return;

    const ac = new AbortController();
    loadCedentesWhatsapp(ac.signal);
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowStep, program]);

  const canGoToCedentes = pointsTotal > 0 && passengers > 0;

  const flowSteps = [
    { id: 1 as const, label: "Dados da venda" },
    { id: 2 as const, label: "Cedentes" },
    { id: 3 as const, label: "Emissão" },
  ];

  if (saleFlow === null) {
    const bullets = (items: string[], dot: string) => (
      <ul className="mt-5 space-y-2">
        {items.map((t) => (
          <li key={t} className="flex items-start gap-2 text-sm">
            <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
            {t}
          </li>
        ))}
      </ul>
    );
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-5xl flex-col justify-center gap-8 p-4 sm:p-6">
        <div className="text-center">
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Nova venda</div>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Para quem é esta emissão?
          </h1>
          <p className="mt-2 text-sm text-slate-500">Escolha certo: cada fluxo cobra e registra de um jeito.</p>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <button
            type="button"
            onClick={() => setSaleFlow("NORMAL")}
            className="tm-row-in group relative flex flex-col overflow-hidden rounded-3xl border-2 border-emerald-500/30 bg-gradient-to-br from-emerald-50 via-white to-white p-7 text-left shadow-lg shadow-emerald-900/5 transition duration-200 hover:-translate-y-1 hover:border-emerald-500 hover:shadow-xl hover:shadow-emerald-900/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
          >
            <span className="absolute right-5 top-5 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
              Padrão
            </span>
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-600/30">
              <MessageCircle className="h-7 w-7" />
            </span>
            <div className="mt-5 text-2xl font-bold tracking-tight text-slate-900">Venda final</div>
            <div className="mt-1 text-sm font-semibold text-emerald-700">Cliente pelo Telegram</div>
            <div className="text-slate-600">
              {bullets(
                [
                  "Demanda chega no Telegram",
                  "Cedente, biometria e extensão LATAM",
                  "Cobrança enviada ao cliente",
                ],
                "bg-emerald-500"
              )}
            </div>
            <span className="mt-7 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition group-hover:bg-emerald-700">
              Fazer venda normal <ChevronRight className="h-4 w-4" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSaleFlow("PARCEIRO")}
            style={{ animationDelay: "80ms" }}
            className="tm-row-in group relative flex flex-col overflow-hidden rounded-3xl border-2 border-sky-500/30 bg-gradient-to-br from-sky-50 via-white to-white p-7 text-left shadow-lg shadow-sky-900/5 transition duration-200 hover:-translate-y-1 hover:border-sky-500 hover:shadow-xl hover:shadow-sky-900/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-300"
          >
            <span className="absolute right-5 top-5 rounded-full bg-sky-600 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
              Parceiro
            </span>
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-600 text-white shadow-md shadow-sky-600/30">
              <Plane className="h-7 w-7" />
            </span>
            <div className="mt-5 text-2xl font-bold tracking-tight text-slate-900">Voar Fácil</div>
            <div className="mt-1 text-sm font-semibold text-sky-700">Pedido do parceiro pelo link</div>
            <div className="text-slate-600">
              {bullets(
                [
                  "Só quando o pedido veio do Voar Fácil",
                  "Cole o link: voos e passageiros entram sozinhos",
                  "No fim, preenche o formulário do parceiro",
                ],
                "bg-sky-500"
              )}
            </div>
            <span className="mt-7 inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 text-sm font-bold text-white transition group-hover:bg-sky-700">
              Fazer venda Voar Fácil <ChevronRight className="h-4 w-4" />
            </span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1800px] space-y-5 pb-8 sm:p-6 sm:pb-10">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Nova venda</h1>
            <button
              type="button"
              onClick={() => {
                if (saleFlow === "PARCEIRO") setVoarFacilOrder(null);
                setSaleFlow(null);
              }}
              title="Trocar fluxo"
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                saleFlow === "PARCEIRO"
                  ? "border-sky-300 bg-sky-600 text-white"
                  : "border-emerald-300 bg-emerald-600 text-white"
              )}
            >
              {saleFlow === "PARCEIRO" ? "✈ Parceiro Voar Fácil" : "Venda final · Telegram"} · trocar
            </button>
            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
              {program} · {fmtInt(pointsTotal)} pts · {fmtInt(passengers)} PAX
            </span>
          </div>
          {sugError ? (
            <div
              className="mt-2 flex gap-2 rounded-xl border border-rose-200 bg-rose-50/90 px-3 py-2 text-xs text-rose-800"
              role="alert"
            >
              {sugError}
            </div>
          ) : null}
        </div>

        {isEmissor ? null : (
          <Link href="/dashboard/vendas" className={cn(BTN_SECONDARY, "shrink-0 self-start")}>
            <ArrowLeft className="h-4 w-4 text-slate-500" strokeWidth={2} aria-hidden />
            Voltar às vendas
          </Link>
        )}
      </div>

      <nav
        aria-label="Etapas da venda"
        className="flex flex-wrap gap-2 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm"
      >
        {flowSteps.map((s) => {
          const active = flowStep === s.id;
          const done = flowStep > s.id;
          const locked = s.id === 3 && !sel;
          const blockedCedentes = s.id === 2 && !canGoToCedentes && flowStep < 2;
          const disabled = locked || blockedCedentes;
          return (
            <button
              key={s.id}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (disabled) return;
                if (s.id === 3 && !sel) return;
                setFlowStep(s.id);
              }}
              className={cn(
                "inline-flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition sm:flex-none sm:min-w-[160px]",
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : done
                    ? "bg-slate-100 text-slate-800 hover:bg-slate-200"
                    : "bg-transparent text-slate-500 hover:bg-slate-50",
                disabled && "cursor-not-allowed opacity-40 hover:bg-transparent"
              )}
            >
              <span
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold",
                  active ? "bg-white/15 text-white" : "bg-white text-slate-700 border border-slate-200"
                )}
              >
                {s.id}
              </span>
              <span className="truncate">{s.label}</span>
            </button>
          );
        })}
      </nav>

      {flowStep === 1 ? (
      <StepSection
        step={1}
        title="Dados da venda"
        hint="Defina programa, trecho, pontos e passageiros para buscar cedentes."
        action={
          <div className="rounded-2xl border border-slate-900/10 bg-slate-900 px-4 py-2.5 text-right text-white shadow-sm">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
              Total da emissão
            </div>
            <div className="mt-0.5 text-xl font-bold tabular-nums tracking-tight">
              {fmtInt(pointsTotal)}
              <span className="ml-1 text-sm font-semibold text-slate-300">pts</span>
            </div>
          </div>
        }
      >
        <div className="space-y-6">
          {saleFlow === "NORMAL" ? (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-sky-950">Ler a ordem do Telegram</div>
                  <p className="mt-0.5 text-xs text-sky-900/70">
                    Marque as mensagens da emissão (texto e prints): a IA preenche programa, trecho, milhas, milheiro e
                    passageiros. O que não achar fica em branco para você completar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTgPickerOpen(true)}
                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-sky-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  {tgPrefill ? "Ler de novo" : "Ler do Telegram"}
                </button>
              </div>
              {tgPrefill ? (
                <div className="mt-3 space-y-1.5 text-xs">
                  {tgPrefill.filled.length ? (
                    <div className="text-emerald-800">
                      <b>Preenchido:</b> {tgPrefill.filled.join(" · ")}
                    </div>
                  ) : null}
                  {tgPrefill.missing.length ? (
                    <div className="text-amber-800">
                      <b>Não achei, complete:</b> {tgPrefill.missing.join(" · ")}
                    </div>
                  ) : null}
                  {tgPrefill.note ? <div className="text-slate-600">{tgPrefill.note}</div> : null}
                  {tgPrefill.passengerText ? (
                    <div className="text-slate-600">
                      Os passageiros lidos já vão para a extensão LATAM.
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {saleFlow === "PARCEIRO" ? (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-sky-950">✈ Pedido do parceiro · Voar Fácil</div>
                  <p className="mt-0.5 text-xs text-sky-900/70">
                    Cole o link do pedido: lê voos, milhas e passageiros (adulto, criança, bebê). No fim, a extensão
                    preenche o formulário com a venda e o titular do cedente que emitiu.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVoarFacilPicker(true)}
                  className="text-[11px] font-semibold text-sky-800 underline"
                >
                  Pedidos recentes
                </button>
              </div>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  className={cn(CONTROL_INPUT, "flex-1")}
                  value={vfLink}
                  onChange={(e) => setVfLink(e.target.value)}
                  onPaste={(e) => {
                    const t = e.clipboardData.getData("text").trim();
                    if (/^https:\/\/emissao-externa\.voarfacil\.net\//.test(t)) {
                      e.preventDefault();
                      setVfLink(t);
                      setTimeout(() => void readVoarFacilLinkFrom(t), 0);
                    }
                  }}
                  placeholder="https://emissao-externa.voarfacil.net/…"
                />
                <button
                  type="button"
                  disabled={vfReading || !vfLink.trim()}
                  onClick={() => void readVoarFacilLink()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {vfReading ? "Lendo…" : "Ler pedido"}
                </button>
              </div>
              {vfReadError ? <p className="mt-2 text-xs font-medium text-rose-700">{vfReadError}</p> : null}
              {voarFacilOrder ? (
                (() => {
                  const d = voarFacilOrder.data;
                  const ida = d.legs.find((l) => l.direction === "IDA");
                  const volta = d.legs.find((l) => l.direction === "VOLTA");
                  const br = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "—");
                  return (
                    <div className="mt-3 grid gap-3 rounded-xl border border-sky-200 bg-white p-3 text-xs text-slate-700 sm:grid-cols-[1fr_1fr]">
                      <div>
                        <div className="font-semibold text-slate-900">
                          Pedido {voarFacilOrder.pedido || ""} · {ida ? `${ida.from} → ${ida.to}` : "—"}
                        </div>
                        <div className="mt-1">
                          Ida {br(ida?.date)} ({ida?.segments.map((g) => g.flight).join(" + ")})
                          {volta ? ` · Volta ${br(volta.date)} (${volta.segments.map((g) => g.flight).join(" + ")})` : ""}
                        </div>
                        <div className="mt-1">
                          {d.counts.adt} adulto(s) · {d.counts.chd} criança(s) · {d.counts.inf} bebê(s)
                        </div>
                        <div className="mt-1 text-slate-500">
                          Até {fmtInt(d.limitMiles)} milhas · taxas até{" "}
                          {(d.limitTaxCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                        </div>
                      </div>
                      <ul className="space-y-0.5">
                        {d.passengers.map((p, i) => (
                          <li key={i} className="truncate">
                            <span className="font-medium text-slate-900">
                              {p.firstName} {p.lastName}
                            </span>{" "}
                            · {p.faixa} · {p.birth}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()
              ) : null}
            </div>
          ) : null}

          {/* Programa + trecho */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,220px)_1fr]">
            <div className="space-y-1.5">
              <label className={FIELD_LABEL}>CIA / programa</label>
              <div className="relative">
                <Plane
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  strokeWidth={2}
                  aria-hidden
                />
                <select
                  className={cn(CONTROL_SELECT, "pl-10")}
                  value={program}
                  onChange={(e) => {
                    const next = e.target.value as Program;
                    setProgram(next);
                    setBiometriaModalOpen(false);
                    setPagamentoLinkReady(null);
                    setSearchLinkReady(null);
                    setLatamEmissionUnlocked(next !== "LATAM" && next !== "SMILES");
                  }}
                >
                  <option value="LATAM">LATAM</option>
                  <option value="SMILES">SMILES</option>
                  <option value="LIVELO">LIVELO</option>
                  <option value="ESFERA">ESFERA</option>
                  <option value="IBERIA">IBERIA</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className={FIELD_LABEL}>Trecho</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTripKind("IDA")}
                  className={cn(
                    "rounded-xl border px-4 py-3 text-sm font-semibold transition",
                    tripKind === "IDA"
                      ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  )}
                >
                  Só ida
                </button>
                <button
                  type="button"
                  onClick={() => setTripKind("IDA_VOLTA")}
                  className={cn(
                    "rounded-xl border px-4 py-3 text-sm font-semibold transition",
                    tripKind === "IDA_VOLTA"
                      ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                  )}
                >
                  Ida + volta
                </button>
              </div>
            </div>
          </div>

          {/* Pontos */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">Pontos</div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Um modo para ida e volta — total do trecho ou por passageiro.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setPointsMode("TOTAL")}
                  className={cn(
                    "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
                    pointsMode === "TOTAL"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  Total
                </button>
                <button
                  type="button"
                  onClick={() => setPointsMode("POR_PAX")}
                  className={cn(
                    "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
                    pointsMode === "POR_PAX"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  Por passageiro
                </button>
              </div>
            </div>

            <div
              className={cn(
                "mt-4 grid gap-3",
                tripKind === "IDA_VOLTA" ? "sm:grid-cols-2" : "sm:grid-cols-1 sm:max-w-md"
              )}
            >
              <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700">Ida</label>
                  {pointsMode === "POR_PAX" && idaInput > 0 ? (
                    <span className="text-[11px] text-slate-500">
                      Total <b className="tabular-nums text-slate-800">{fmtInt(idaTotalPoints)}</b>
                    </span>
                  ) : null}
                </div>
                <input
                  className={cn(CONTROL_INPUT_MONO, "bg-white text-base")}
                  value={idaStr}
                  onChange={(e) => onChangePoints(setIdaStr, e.target.value)}
                  placeholder={
                    pointsMode === "POR_PAX" ? "Ex.: 5.620 por pax" : "Ex.: 11.240 total"
                  }
                  inputMode="numeric"
                />
              </div>

              {tripKind === "IDA_VOLTA" ? (
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700">Volta</label>
                    {pointsMode === "POR_PAX" && voltaInput > 0 ? (
                      <span className="text-[11px] text-slate-500">
                        Total <b className="tabular-nums text-slate-800">{fmtInt(voltaTotalPoints)}</b>
                      </span>
                    ) : null}
                  </div>
                  <input
                    className={cn(CONTROL_INPUT_MONO, "bg-white text-base")}
                    value={voltaStr}
                    onChange={(e) => onChangePoints(setVoltaStr, e.target.value)}
                    placeholder={
                      pointsMode === "POR_PAX" ? "Ex.: 7.519 por pax" : "Ex.: 15.038 total"
                    }
                    inputMode="numeric"
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* Milheiro de venda (destaque) */}
          <div
            className={cn(
              "relative overflow-hidden rounded-2xl p-4 sm:p-5 ring-1 transition",
              milheiroCents > 0
                ? "bg-gradient-to-br from-emerald-600 to-teal-700 text-white ring-emerald-500 shadow-lg shadow-emerald-600/20"
                : "bg-gradient-to-br from-amber-50 to-orange-50 ring-amber-300"
            )}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div
                  className={cn(
                    "text-[11px] font-bold uppercase tracking-[0.14em]",
                    milheiroCents > 0 ? "text-emerald-100" : "text-amber-700"
                  )}
                >
                  Milheiro de venda
                </div>
                <div className={cn("mt-1 text-sm", milheiroCents > 0 ? "text-emerald-50" : "text-amber-900")}>
                  {milheiroCents > 0 ? (
                    <>
                      {fmtInt(pointsTotal)} pts × {fmtMoneyBR(milheiroCents)} ={" "}
                      <b className="text-base text-white">{fmtMoneyBR(pointsValueCents)}</b> sem taxa
                    </>
                  ) : (
                    "Preço por mil pontos, sem taxa. Já vai preenchido na emissão e marca os cedentes que dariam prejuízo."
                  )}
                </div>
              </div>
              <div className="relative w-full shrink-0 sm:w-56">
                <span
                  className={cn(
                    "pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold",
                    milheiroCents > 0 ? "text-emerald-600" : "text-amber-500"
                  )}
                >
                  R$
                </span>
                <input
                  className="h-14 w-full rounded-xl border-0 bg-white pl-12 pr-4 font-mono text-2xl font-bold tabular-nums text-slate-900 shadow-sm outline-none ring-2 ring-transparent placeholder:text-slate-300 focus:ring-emerald-300"
                  value={milheiroStr === "0,00" ? "" : milheiroStr}
                  onChange={(e) => setMilheiroStr(e.target.value)}
                  onBlur={() => {
                    const c = moneyToCentsBR(milheiroStr);
                    if (c > 0) setMilheiroStr(centsToMoneyInputBR(c));
                  }}
                  placeholder="25,50"
                  inputMode="decimal"
                />
              </div>
            </div>
          </div>

          {/* Passageiros */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">Passageiros</div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Adultos e crianças consomem CPF/vaga do cedente. Bebê não conta.
                </p>
              </div>
              <div className="text-xs text-slate-500">
                Vagas:{" "}
                <b className="tabular-nums text-slate-900">{fmtInt(passengers)}</b>
                {infantPassengers > 0 ? (
                  <span className="text-slate-400">
                    {" "}
                    · bebê no link (<span className="font-mono">inf={infantPassengers}</span>)
                  </span>
                ) : null}
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {(
                [
                  {
                    key: "adult",
                    label: "Adultos",
                    sub: "12 anos ou mais",
                    value: adultPassengers,
                    min: 1,
                    set: (n: number) => setAdultPassengers(Math.max(1, Math.min(9, n))),
                    icon: true,
                  },
                  {
                    key: "child",
                    label: "Crianças",
                    sub: "2 a 11 anos",
                    value: childPassengers,
                    min: 0,
                    set: (n: number) => setChildPassengers(Math.max(0, Math.min(9, n))),
                    icon: false,
                  },
                  {
                    key: "infant",
                    label: "Bebês",
                    sub: "Menos de 2 · sem CPF",
                    value: infantPassengers,
                    min: 0,
                    set: (n: number) => setInfantPassengers(Math.max(0, Math.min(9, n))),
                    icon: false,
                  },
                ] as const
              ).map((row) => (
                <div
                  key={row.key}
                  className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5"
                >
                  <div className="text-xs font-semibold text-slate-800">{row.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{row.sub}</div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Diminuir ${row.label}`}
                      disabled={row.value <= row.min}
                      onClick={() => row.set(row.value - 1)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-lg font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
                    >
                      −
                    </button>
                    <div className="relative min-w-0 flex-1">
                      {row.icon ? (
                        <Users
                          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                          strokeWidth={2}
                          aria-hidden
                        />
                      ) : null}
                      <input
                        type="number"
                        min={row.min}
                        max={9}
                        className={cn(
                          CONTROL_INPUT_MONO,
                          "bg-white text-center",
                          row.icon && "pl-10"
                        )}
                        value={row.value}
                        onChange={(e) => row.set(clampInt(e.target.value))}
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={`Aumentar ${row.label}`}
                      disabled={row.value >= 9}
                      onClick={() => row.set(row.value + 1)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-lg font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-xl text-xs leading-relaxed text-slate-500">
              As sugestões usam pontos, limite de passageiros e contas bloqueadas / impedir
              bloqueio.
            </p>
            <button
              type="button"
              disabled={!canGoToCedentes}
              onClick={() => setFlowStep(2)}
              className={cn(BTN_PRIMARY, "min-w-[200px] shrink-0")}
            >
              Continuar
              <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden />
            </button>
          </div>
        </div>
      </StepSection>
      ) : null}

      {flowStep === 2 ? (
      <section
        className={cn(SECTION, "overflow-hidden p-0 shadow-md shadow-slate-200/40")}
      >
        <div className="flex flex-col gap-4 border-b border-slate-200/80 bg-white/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-sm font-bold text-white shadow-md shadow-slate-900/15"
              aria-hidden
            >
              2
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Cedentes sugeridos
              </h2>
              {program === "LATAM" && (latamPaxLoading || latamPaxError) ? (
                <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                  {latamPaxLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      Ajustando PAX…
                    </>
                  ) : (
                    <span className="text-rose-600">{latamPaxError}</span>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <div className="inline-flex items-stretch overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Pontos gastos
                </div>
                <div className="mt-0.5 text-lg font-bold tabular-nums tracking-tight text-slate-900">
                  {fmtInt(pointsTotal)}
                  <span className="ml-1 text-xs font-semibold text-slate-500">pts</span>
                </div>
              </div>
              <div className="w-px bg-slate-200" aria-hidden />
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Passageiros
                </div>
                <div className="mt-0.5 text-lg font-bold tabular-nums tracking-tight text-slate-900">
                  {fmtInt(passengers)}
                  <span className="ml-1 text-xs font-semibold text-slate-500">PAX</span>
                </div>
              </div>
            </div>
            <div className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-sm">
              {countLabel}
            </div>
          </div>
        </div>

        {sel ? (
          <div className="border-b border-slate-100 bg-slate-50/30 p-5 sm:p-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div className="space-y-1">
                <div className="text-xs text-slate-500">Cedente selecionado</div>
                <div className="text-base font-semibold">
                  {sel.cedente.nomeCompleto}
                </div>
                <div className="text-xs text-slate-500">
                  {sel.cedente.identificador} • Resp.:{" "}
                  <b>{sel.cedente.owner.name}</b> (@{sel.cedente.owner.login})
                </div>

                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full border bg-white px-2 py-1">
                    PTS: <b className="tabular-nums">{fmtInt(sel.pts)}</b>
                  </span>

                  {(() => {
                    const sug =
                      sel.suggestedPtsPerPax ??
                      suggestedPtsPerPaxFrom(sel.pts, sel.availablePassengersYear);
                    const used = salePtsPerPax(sel.pointsNeeded, sel.passengersNeeded);
                    const below = isBelowSuggestedAvg(sel);
                    if (used <= 0) return null;
                    return (
                      <span
                        className={cn(
                          "rounded-full border px-2 py-1",
                          below
                            ? "border-amber-300 bg-amber-50 text-amber-900"
                            : "bg-white"
                        )}
                      >
                        Usado: <b className="tabular-nums">{fmtInt(used)}</b>
                        <span className="font-medium text-slate-600">/Por pax</span>
                        {below && sug > 0 ? (
                          <span className="ml-1 font-semibold">· abaixo de {fmtInt(sug)}</span>
                        ) : null}
                      </span>
                    );
                  })()}

                  <span className="rounded-full border bg-white px-2 py-1">
                    Sobra:{" "}
                    <b className="tabular-nums">{fmtInt(sel.leftoverPoints)}</b> pts
                  </span>

                  <span
                    className={cn(
                      "rounded-full border px-2 py-1",
                      badgeClass(sel.priorityLabel)
                    )}
                  >
                    {sel.priorityLabel}
                  </span>
                </div>

                <div className="mt-3 max-w-md rounded-xl border border-slate-200 bg-white p-3">
                  <CpfMeter
                    used={sel.usedPassengersYear}
                    need={sel.passengersNeeded}
                    limit={sel.paxLimit}
                    overflow={sel.alerts.includes("PASSAGEIROS_ESTOURADOS_COM_PONTOS")}
                  />
                </div>
                {sel.cedente.historicoBloqueio ? (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
                    Conta já teve bloqueio · máx {sel.paxLimit} CPFs
                  </div>
                ) : null}

                {sel.alerts.includes("PASSAGEIROS_ESTOURADOS_COM_PONTOS") ? (
                  <div className="mt-2 text-[11px] text-rose-600">
                    {PASSENGER_ALERT_MESSAGE}
                  </div>
                ) : null}
                {isBelowSuggestedAvg(sel) ? (
                  <div className="mt-2 text-[11px] text-amber-800">
                    Esta venda está abaixo da média sugerida (
                    {fmtInt(
                      sel.suggestedPtsPerPax ??
                        suggestedPtsPerPaxFrom(sel.pts, sel.availablePassengersYear)
                    )}{" "}
                    pts/CPF com 1 vaga de folga). Ranking não muda — só um aviso de uso
                    do CPF.
                  </div>
                ) : null}

                {/* ✅ Credenciais (revelar) */}
                <div className="mt-3 rounded-2xl border border-slate-200/80 bg-slate-50/90 p-4 shadow-inner">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-800">
                      Credenciais ({program})
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!sel?.cedente?.id) return;

                          if (!revealCreds) {
                            setRevealCreds(true);
                            setShowProgramPass(false);
                            setShowEmailPass(false);

                            const ac = new AbortController();
                            loadCreds(sel.cedente.id, program, ac.signal);
                          } else {
                            setRevealCreds(false);
                            setShowProgramPass(false);
                            setShowEmailPass(false);
                          }
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50"
                      >
                        {revealCreds ? "Ocultar" : "Revelar"}
                      </button>

                      {loadingCreds ? (
                        <div className="text-[11px] text-slate-500">
                          Carregando…
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {credsError ? (
                    <div className="mt-1 text-[11px] text-rose-600">
                      {credsError}
                    </div>
                  ) : null}

                  {revealCreds && sel?.cedente?.id ? (
                    <EmailNaoSincronizadoAviso
                      className="mt-2"
                      cedenteId={sel.cedente.id}
                      emailRedirecionado={creds?.emailRedirecionado}
                      onMarked={() =>
                        setCreds((prev) =>
                          prev ? { ...prev, emailRedirecionado: true } : prev
                        )
                      }
                    />
                  ) : null}

                  {revealCreds ? (
                    <div className="mt-2 grid gap-2 md:grid-cols-2">
                      <CopyField
                        label="CPF"
                        value={credCpf}
                        onCopy={(v) => copyText("CPF", v)}
                      />
                      <CopyField
                        label="Email"
                        value={credEmail}
                        onCopy={(v) => copyText("Email", v)}
                      />

                      <CopyField
                        label={program === "IBERIA" ? "Senha Iberia" : "Senha do programa"}
                        value={credProgramPass}
                        masked={!showProgramPass}
                        onToggleMask={() => setShowProgramPass((s) => !s)}
                        onCopy={(v) =>
                          copyText(
                            program === "IBERIA" ? "Senha Iberia" : "Senha do programa",
                            v
                          )
                        }
                      />

                      <CopyField
                        label="Senha do email"
                        value={credEmailPass}
                        masked={!showEmailPass}
                        onToggleMask={() => setShowEmailPass((s) => !s)}
                        onCopy={(v) => copyText("Senha do email", v)}
                      />
                    </div>
                  ) : (
                    <div className="mt-2 text-[11px] text-slate-500">
                      Clique em <b>Revelar</b> para mostrar e copiar.
                    </div>
                  )}
                </div>

                {/* ✅ WhatsApp do cedente (apenas LATAM) */}
                {program === "LATAM" ? (
                  <div className="mt-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-800">WhatsApp do cedente</div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!selWhatsAppOpenUrl}
                          onClick={() => {
                            const url = selWhatsAppOpenUrl;
                            if (!url) return;
                            window.open(url, "_blank", "noopener,noreferrer");
                          }}
                          className={cn(
                            "rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium",
                            selWhatsAppOpenUrl
                              ? "hover:bg-slate-50"
                              : "cursor-not-allowed opacity-40"
                          )}
                        >
                          Abrir WhatsApp
                        </button>

                        <button
                          type="button"
                          disabled={!selWhatsAppOpenUrl}
                          onClick={async () => {
                            const url = selWhatsAppOpenUrl;
                            if (!url) return;
                            await copySilent(url);
                          }}
                          className={cn(
                            "rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium",
                            selWhatsAppOpenUrl
                              ? "hover:bg-slate-50"
                              : "cursor-not-allowed opacity-40"
                          )}
                        >
                          Copiar link
                        </button>
                      </div>
                    </div>

                    {waLoading ? (
                      <div className="mt-2 text-[11px] text-slate-500">
                        Carregando WhatsApp...
                      </div>
                    ) : waError ? (
                      <div className="mt-2 text-[11px] text-rose-600">
                        {waError}
                      </div>
                    ) : selWhatsAppOpenUrl ? (
                      <div className="mt-2 space-y-2">
                        {selWhatsAppPhoneLabel ? (
                          <div className="text-[11px] text-slate-600">
                            Telefone:{" "}
                            <span className="font-medium tabular-nums text-slate-800">
                              {selWhatsAppPhoneLabel}
                            </span>
                          </div>
                        ) : null}
                        <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-[11px] leading-relaxed text-slate-700 whitespace-pre-wrap">
                          {selWhatsAppMessage}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 text-[11px] text-slate-500">
                        Sem telefone/WhatsApp cadastrado para este cedente.
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFlowStep(3)}
                  className={BTN_PRIMARY}
                >
                  Continuar para emissão
                  <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={changeCedente}
                  title="Escolhe outro cedente sem apagar cliente, localizador e valores"
                  className={BTN_GHOST}
                >
                  Trocar cedente
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="border-b border-slate-200/80 bg-white/50 px-5 py-4 sm:px-6">
              <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>
                    Pesquisar cedente (nome, ID, CPF, responsável)
                  </label>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      strokeWidth={2}
                      aria-hidden
                    />
                    <input
                      className={cn(CONTROL_INPUT, "pl-10")}
                      value={cedenteQ}
                      onChange={(e) => setCedenteQ(e.target.value)}
                      placeholder="Ex.: Rayssa / RAY-212 / Lucas / 123…"
                    />
                  </div>
                </div>
                <button type="button" onClick={() => setCedenteQ("")} className={BTN_GHOST}>
                  Limpar busca
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Mostrando <span className="font-semibold text-slate-700">todos os elegíveis</span>. Use a
                busca para filtrar.
              </p>
              {(() => {
                const maxCount = maxSuggestions.length;
                return maxCount ? (
                  <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900 ring-1 ring-emerald-200">
                    <Sparkles className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                    <span>
                      <b>
                        {maxCount} conta{maxCount === 1 ? "" : "s"} com prioridade máxima
                      </b>{" "}
                      — sobra{maxCount === 1 ? "" : "m"} até {fmtInt(MAX_LEFTOVER_POINTS)} pts depois desta venda.{" "}
                      {onlyMax ? "Use uma delas primeiro." : "Estão no topo, em verde."}
                    </span>
                  </div>
                ) : null;
              })()}
              {milheiroCents > 0 ? (
                (() => {
                  const loss = visibleSuggestions.filter(
                    (x) => x.residualMilheiroCents != null && milheiroCents < x.residualMilheiroCents
                  ).length;
                  return (
                    <div
                      className={cn(
                        "mt-3 rounded-xl px-3 py-2 text-xs",
                        loss
                          ? "bg-rose-50 text-rose-800 ring-1 ring-rose-200"
                          : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                      )}
                    >
                      Vendendo a <b>{fmtMoneyBR(milheiroCents)}</b>/mil:{" "}
                      {loss
                        ? `${loss} conta${loss === 1 ? "" : "s"} ficaria${loss === 1 ? "" : "m"} abaixo do milheiro residual (prejuízo).`
                        : "nenhuma conta fica abaixo do milheiro residual."}
                    </div>
                  );
                })()
              ) : (
                <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
                  Informe o <b>milheiro de venda</b> em Dados da venda para marcar as contas que dariam prejuízo.
                </div>
              )}
            </div>

            <div className="bg-white">
              <div className="hidden border-b border-slate-200/80 bg-slate-50/70 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.75fr)_auto] lg:gap-5 sm:px-6">
                <div>Conta</div>
                <div>CPFs livres após a venda{program === "LATAM" ? " (365 dias)" : " (no ano)"}</div>
                <div>Pontos que sobram</div>
                <div className="text-right">Custo do milheiro · lucro</div>
                <div className="w-[92px]" />
              </div>

              {!loadingSug && suggestions.length === 0 ? (
                <div className="px-4 py-12 text-center text-sm text-slate-500">
                  Informe pontos e passageiros para ver sugestões.
                </div>
              ) : null}

              {!loadingSug && suggestions.length > 0 && visibleSuggestions.length === 0 ? (
                <div className="px-4 py-12 text-center text-sm text-slate-500">
                  Nenhum cedente encontrado para essa busca.
                </div>
              ) : null}

              <div className="divide-y divide-slate-100">
                {listSuggestions.map((s, idx) => {
                  const waContact = waMap[s.cedente.id] || null;
                  const waHref = buildWhatsAppUrlFromContact(
                    waContact,
                    biometriaDisponivelWaMsg(s.cedente.nomeCompleto, me?.name)
                  );
                  const sugPts =
                    s.suggestedPtsPerPax ?? suggestedPtsPerPaxFrom(s.pts, s.availablePassengersYear);
                  const usedPerPax = salePtsPerPax(s.pointsNeeded, s.passengersNeeded);
                  const belowAvg = isBelowSuggestedAvg(s);
                  const rowLoss =
                    milheiroCents > 0 &&
                    s.residualMilheiroCents != null &&
                    milheiroCents < s.residualMilheiroCents;
                  const blocked = Boolean(s.cedente.historicoBloqueio);
                  const isMax = isMaxSuggestion(s);

                  return (
                    <div
                      key={`${sugAnimKey}:${s.cedente.id}`}
                      className={cn(
                        "tm-row-in grid gap-4 px-5 py-4 transition sm:px-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.75fr)_auto] lg:items-center lg:gap-5",
                        rowLoss
                          ? "bg-red-50/60 shadow-[inset_4px_0_0_0_#dc2626]"
                          : isMax
                            ? "bg-emerald-50/70 shadow-[inset_5px_0_0_0_#059669] hover:bg-emerald-50"
                            : "hover:bg-slate-50/70"
                      )}
                      title={rowLoss ? "Vendendo abaixo do milheiro residual: dá prejuízo nesta conta" : undefined}
                      style={{ animationDelay: `${Math.min(idx, 40) * 35}ms` }}
                    >
                      {/* Conta */}
                      <div className="flex min-w-0 items-start gap-3">
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/90 transition hover:bg-emerald-100"
                            title="WhatsApp: perguntar disponibilidade para biometria"
                            aria-label={`WhatsApp — ${s.cedente.nomeCompleto}`}
                          >
                            <MessageCircle className="h-4 w-4" strokeWidth={2.25} />
                          </a>
                        ) : (
                          <span
                            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400 ring-1 ring-slate-200/90"
                            title="Sem WhatsApp cadastrado"
                            aria-hidden
                          >
                            <MessageCircle className="h-4 w-4" strokeWidth={2.25} />
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold leading-snug text-slate-900">{s.cedente.nomeCompleto}</div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {s.cedente.identificador} · {s.cedente.owner.name.split(" ")[0]} (@{s.cedente.owner.login})
                          </div>
                          {isMax ? (
                            <div className="mt-1.5">
                              <span
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm"
                                title={`Prioridade máxima: a conta fica com até ${fmtInt(MAX_LEFTOVER_POINTS)} pts depois desta venda`}
                              >
                                <Sparkles className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                                Prioridade máxima · zera a conta
                              </span>
                              {paxOverflowOf(s) > 0 ? (
                                <span
                                  className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white"
                                  title="Esta venda passa do limite de CPFs da conta: pode gerar bloqueio nas próximas 12h"
                                >
                                  <ShieldAlert className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                                  Estoura {paxOverflowOf(s)} CPF{paxOverflowOf(s) === 1 ? "" : "s"}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          {blocked ? (
                            <div className="mt-1.5">
                              <span
                                className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white"
                                title={`Esta conta já foi bloqueada na ${s.program}. Limite de ${s.paxLimit} passageiros.`}
                              >
                                <ShieldAlert className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                                Já teve bloqueio · máx {s.paxLimit} CPFs
                              </span>
                            </div>
                          ) : null}
                        </div>
                      </div>

                      {/* CPFs */}
                      <CpfMeter
                        used={s.usedPassengersYear}
                        need={s.passengersNeeded}
                        limit={s.paxLimit}
                        overflow={s.alerts.includes("PASSAGEIROS_ESTOURADOS_COM_PONTOS")}
                      />

                      {/* Pontos */}
                      <PointsMeter
                        have={s.pts}
                        need={s.pointsNeeded}
                        perPax={usedPerPax}
                        suggestedPerPax={belowAvg ? sugPts : 0}
                      />

                      {/* Milheiro residual */}
                      <div className="lg:text-right">
                        {s.residualMilheiroCents != null ? (
                          (() => {
                            const resid = s.residualMilheiroCents;
                            const orig = s.compraMilheiroCents || 0;
                            const hasSale = milheiroCents > 0;
                            const loss = hasSale && milheiroCents < resid;
                            const marginCents = hasSale ? milheiroCents - resid : 0;
                            return (
                              <div
                                className="leading-tight"
                                title={[
                                  `Compra ${s.compraNumero || ""}${
                                    (s.comprasAbertas || 0) > 1 ? ` (+${(s.comprasAbertas || 0) - 1} liberada)` : ""
                                  }: milheiro original ${fmtMoneyBR(orig)}.`,
                                  (s.soldPointsFromCompra || 0) > 0
                                    ? `Já vendido: ${fmtInt(s.soldPointsFromCompra || 0)} pts por ${fmtMoneyBR(
                                        s.soldValueFromCompraCents || 0
                                      )}. Falta cobrir ${fmtMoneyBR(s.residualCostCents || 0)} com ${fmtInt(
                                        s.pts
                                      )} pts → residual ${fmtMoneyBR(resid)}/mil.`
                                    : "Nada vendido ainda desta compra: residual = milheiro original.",
                                ].join(" ")}
                              >
                                <div className="text-xs text-slate-500 lg:hidden">Custo do milheiro</div>
                                <div className="text-base font-semibold tabular-nums text-slate-900">
                                  {fmtMoneyBR(resid)}
                                  <span className="text-xs font-normal text-slate-500">/mil</span>
                                </div>
                                {hasSale ? (
                                  <div
                                    className={cn(
                                      "mt-0.5 text-sm font-semibold tabular-nums",
                                      loss ? "text-red-600" : "text-emerald-700"
                                    )}
                                  >
                                    {loss
                                      ? `Prejuízo ${fmtMoneyBR(-marginCents)}/mil`
                                      : `Lucro ${fmtMoneyBR(marginCents)}/mil`}
                                  </div>
                                ) : (
                                  <div className="mt-0.5 text-xs text-slate-400">informe o milheiro de venda</div>
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          <span className="text-xs text-slate-400" title="Sem compra liberada para este programa">
                            sem compra
                          </span>
                        )}
                      </div>

                      <div className="flex lg:justify-end">
                        <button
                          type="button"
                          disabled={!s.eligible}
                          onClick={() => requestSuggestion(s)}
                          className={cn(
                            BTN_PRIMARY,
                            "h-10 w-full px-5 text-sm lg:w-[92px]",
                            !s.eligible && "pointer-events-none opacity-40"
                          )}
                        >
                          Usar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {!loadingSug && maxSuggestions.length > 0 && !searchingCedente && otherSuggestionsCount > 0 ? (
                onlyMax ? (
                  <div className="flex flex-col items-center gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-5 text-center">
                    <div className="text-sm text-slate-600">
                      Mostrando só as contas de <b className="text-emerald-700">prioridade máxima</b>. Chame uma delas
                      primeiro.
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowOthersKey(maxKey)}
                      className={cn(BTN_GHOST, "border border-slate-300 bg-white")}
                    >
                      Ninguém respondeu? Ver as outras {otherSuggestionsCount} conta
                      {otherSuggestionsCount === 1 ? "" : "s"}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-center border-t border-slate-200 bg-slate-50/70 px-5 py-3">
                    <button
                      type="button"
                      onClick={() => setShowOthersKey(null)}
                      className="text-xs font-medium text-emerald-700 hover:underline"
                    >
                      Voltar a mostrar só a prioridade máxima
                    </button>
                  </div>
                )
              ) : null}

              {loadingSug ? (
                <div className="px-4 py-12 text-center text-sm text-slate-500">
                  <span className="inline-flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    Carregando sugestões…
                  </span>
                </div>
              ) : null}
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-white/70 px-5 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setFlowStep(1)}
            className={BTN_GHOST}
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} aria-hidden />
            Voltar
          </button>
          {sel ? (
            <button
              type="button"
              onClick={() => setFlowStep(3)}
              className={BTN_PRIMARY}
            >
              Continuar para emissão
              <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden />
            </button>
          ) : (
            <span className="text-xs text-slate-500">Selecione um cedente para seguir</span>
          )}
        </div>
      </section>
      ) : null}

      {flowStep === 3 && sel ? (
        <div ref={detailsRef} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setFlowStep(2)}
              className={BTN_GHOST}
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={2} aria-hidden />
              Voltar aos cedentes
            </button>
            <button
              type="button"
              onClick={changeCedente}
              title="Escolhe outro cedente sem apagar cliente, localizador e valores"
              className={BTN_SECONDARY}
            >
              Trocar cedente
            </button>
          </div>
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-4">
            {(program === "LATAM" || program === "SMILES") &&
            !latamEmissionUnlocked ? (
              <section className={SECTION}>
                <div className="p-5 sm:p-6">
                  <div className="mb-4 flex items-start gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-sm font-bold text-white shadow-md shadow-slate-900/15"
                      aria-hidden
                    >
                      3
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <h2 className="text-base font-semibold tracking-tight text-slate-900">
                        {program === "LATAM"
                          ? "Acesso, biometria e Order ID"
                          : "Acesso e código Smiles"}
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        Conclua o popup com credenciais e código de verificação antes de
                        preencher a emissão.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
                    <p>
                      O fluxo foi interrompido. Reabra o popup para continuar (ou pular
                      etapas, se precisar).
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setBiometriaModalOpen(true)}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
                      >
                        Abrir fluxo
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            ) : (
            <StepSection
              step={3}
              title="Cliente, compra liberada e dados da emissão"
              hint={
                program === "IBERIA"
                  ? "Informe o milheiro de aquisição (configurações). O custo e o rateio do lucro são desta venda, com os pontos negociados."
                  : "Amarre ao cliente, escolha a compra CLOSED do cedente e preencha milheiro, taxas e localizador."
              }
            >

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Data</label>
                  <input
                    type="date"
                    className={CONTROL_INPUT}
                    value={dateISO}
                    onChange={(e) => setDateISO(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <span className={FIELD_LABEL}>Vendedor</span>
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 shadow-inner">
                    <div className="flex min-h-[32px] items-center justify-between gap-3">
                      <div className="truncate text-sm font-medium text-slate-900">
                        {effectiveSellerLabel}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={cn(
                            "rounded-full border px-2 py-1 text-[11px]",
                            assignedSellerId
                              ? "border-amber-200 bg-amber-50 text-amber-700"
                              : "border-slate-200 bg-white text-slate-600"
                          )}
                        >
                          {assignedSellerId ? "Atribuída" : "Logado"}
                        </span>
                        {isEmissor ? null : (
                        <button
                          type="button"
                          onClick={() => setAssignSellerOpen((v) => !v)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                        >
                          Trocar
                        </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {assignSellerOpen ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-white/60 p-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          className={cn(CONTROL_SELECT, "min-w-[260px] flex-1")}
                          value={assignedSellerId || "SELF"}
                          onChange={(e) =>
                            setAssignedSellerId(
                              e.target.value === "SELF" ? "" : e.target.value
                            )
                          }
                        >
                          <option value="SELF">{selfSellerLabel}</option>
                          {users.length ? <option disabled>────────────</option> : null}
                          {users
                            .filter((u) => u.id !== me?.id)
                            .map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} (@{u.login})
                              </option>
                            ))}
                          {emissores.length ? (
                            <optgroup label="Emissores">
                              {emissores.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.name} (@{u.login})
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                        </select>
                        {assignedSellerId ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAssignedSellerId("");
                              setAssignSellerOpen(false);
                            }}
                            className={BTN_GHOST}
                          >
                            Voltar ao logado
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div ref={clientComboboxRef} className="md:col-span-2 space-y-1.5">
                  <span className={FIELD_LABEL}>Cliente</span>
                  <div className="relative">
                    <div className="flex gap-2">
                      <div className="relative min-w-0 flex-1">
                        <Search
                          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                          strokeWidth={2}
                          aria-hidden
                        />
                        <input
                          className={cn(CONTROL_INPUT, "pl-10")}
                          value={clienteQ}
                          onFocus={() => setClientDropdownOpen(true)}
                          onChange={(e) => {
                            const next = e.target.value;
                            setClienteQ(next);
                            setClientDropdownOpen(true);
                            if (selectedCliente && normStr(next) !== normStr(selectedCliente.nome)) {
                              setClienteId("");
                              setSelectedCliente(null);
                            }
                          }}
                          placeholder="Nome, CPF/CNPJ ou telefone…"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setCreateClienteError("");
                          setNovoCliente((p) => ({ ...p, nome: clienteQ.trim() }));
                          setClienteModalOpen(true);
                        }}
                        className={cn(BTN_SECONDARY, "aspect-square w-10 shrink-0 px-0")}
                        title="Cadastrar cliente"
                        aria-label="Cadastrar cliente"
                      >
                        <Plus className="h-5 w-5" strokeWidth={2} aria-hidden />
                      </button>
                    </div>

                    {clientDropdownOpen ? (
                      <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl shadow-slate-200/50">
                        <div className="max-h-72 overflow-auto py-1">
                          {loadingClientes ? (
                            <div className="flex items-center gap-2 px-3 py-2 text-sm text-slate-500">
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                              Buscando…
                            </div>
                          ) : null}

                          {clientes.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => handleSelectCliente(c)}
                              className={cn(
                                "flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-slate-50",
                                selectedCliente?.id === c.id ? "bg-sky-50/80" : ""
                              )}
                            >
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-slate-900">
                                  {c.nome}
                                </div>
                                <div className="text-xs text-slate-500">
                                  {c.identificador || "—"}
                                  {c.cpfCnpj ? ` • ${c.cpfCnpj}` : ""}
                                  {c.telefone ? ` • ${c.telefone}` : ""}
                                </div>
                              </div>
                              {selectedCliente?.id === c.id ? (
                                <span className="text-xs font-medium text-emerald-700">
                                  Selecionado
                                </span>
                              ) : null}
                            </button>
                          ))}

                          {!loadingClientes &&
                          clienteQ.trim().length >= 2 &&
                          clientes.length === 0 ? (
                            <div className="px-3 py-2 text-sm text-slate-600">
                              Nenhum cliente encontrado.{" "}
                              <button
                                type="button"
                                onClick={() => {
                                  setCreateClienteError("");
                                  setNovoCliente((p) => ({
                                    ...p,
                                    nome: clienteQ.trim(),
                                  }));
                                  setClienteModalOpen(true);
                                }}
                                className="underline"
                              >
                                Cadastrar agora
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {clientesError ? (
                    <div className="text-[11px] text-rose-600">{clientesError}</div>
                  ) : null}

                  {selectedCliente?.id ? (
                    <div className="text-[11px] text-slate-500">
                      Selecionado: <b>{selectedCliente.nome}</b> ({selectedCliente.identificador || "—"})
                    </div>
                  ) : null}
                  {selectedAffiliate ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
                      <div>
                        <b>Cliente indicado por:</b> {selectedAffiliate.name} (
                        {fmtPercent(selectedAffiliate.commissionBps)})
                      </div>
                      <div className="mt-1">
                        <b>Comissão prevista do afiliado:</b>{" "}
                        {compraSel || iberiaInlineCost
                          ? fmtMoneyBR(affiliateCommissionPreviewCents)
                          : "Selecione a compra"}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>
                    {program === "IBERIA" ? "Custo de aquisição" : "Compra liberada"}
                  </label>
                  {program === "IBERIA" ? (
                    <div className="space-y-2">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-[12px] text-slate-700">
                        <div className={FIELD_LABEL}>Milheiro de aquisição</div>
                        <input
                          className={cn(CONTROL_INPUT, "mt-1")}
                          value={acquisitionMilheiroStr}
                          onChange={(e) => setAcquisitionMilheiroStr(e.target.value)}
                          inputMode="decimal"
                          placeholder="20,00"
                        />
                        <div className="mt-1 text-[11px] text-slate-500">
                          Pré-preenchido com o milheiro Iberia das configurações. O custo
                          usa só os pontos desta venda, e o lucro entra no rateio do dia
                          (não espera finalizar compra).
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                          <span>
                            <b>Custo desta venda:</b>{" "}
                            {acquisitionCostCents > 0 ? fmtMoneyBR(acquisitionCostCents) : "—"}
                          </span>
                          <span>
                            <b>Lucro desta venda:</b>{" "}
                            {acquisitionCostCents > 0
                              ? fmtMoneyBR(pointsValueCents - acquisitionCostCents)
                              : "—"}
                          </span>
                          <span>
                            <b>Meta (bônus):</b>{" "}
                            {metaMilheiroCents > 0 ? fmtMoneyBR(metaMilheiroCents) : "—"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <select
                        className={CONTROL_SELECT}
                        value={purchaseNumero}
                        onChange={(e) => setPurchaseNumero(e.target.value)}
                        disabled={loadingCompras}
                      >
                        <option value="">
                          {loadingCompras
                            ? "Carregando compras liberadas..."
                            : compras.length
                            ? "Selecione..."
                            : "Nenhuma compra liberada"}
                        </option>
                        {compras.map((c) => (
                          <option key={c.id} value={c.numero}>
                            {c.numero} • meta{" "}
                            {((c.metaMilheiroCents || 0) / 100)
                              .toFixed(2)
                              .replace(".", ",")}
                          </option>
                        ))}
                      </select>
                      <div className="text-[11px] text-slate-500">
                        Precisa estar LIBERADA e ser do mesmo cedente.
                      </div>
                    </>
                  )}
                  {compraSel && program !== "IBERIA" ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          <b>Milheiro de compra:</b> {fmtMoneyBR(compraMilheiroCents)}
                        </span>
                        <span>
                          <b>Meta da compra:</b> {fmtMoneyBR(metaMilheiroCents)}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Cartão da taxa</label>
                  <select
                    className={CONTROL_SELECT}
                    value={feeCardPreset}
                    onChange={(e) => setFeeCardPreset(e.target.value)}
                  >
                    {isEmissor ? null : <option value="SELF">{selfLabel}</option>}
                    <option value="VIAS">Vias Aéreas</option>
                    {users.length ? <option disabled>────────────</option> : null}
                    {users.map((u) => (
                      <option key={u.id} value={`USER:${u.id}`}>
                        {u.name} (@{u.login})
                      </option>
                    ))}
                    {isEmissor ? null : <option value="MANUAL">Manual</option>}
                  </select>

                  {feeCardPreset === "MANUAL" ? (
                    <input
                      className={CONTROL_INPUT}
                      value={feeCardManual}
                      onChange={(e) => setFeeCardManual(e.target.value)}
                      placeholder="Ex.: Cartão Inter PJ"
                    />
                  ) : (
                    <div className="text-[11px] text-slate-500">{feeCardLabel || "—"}</div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>
                    Milheiro (R$){" "}
                    {milheiroCents > 0 ? (
                      <span className="font-normal normal-case tracking-normal text-emerald-700">· de Dados da venda</span>
                    ) : null}
                  </label>
                  <input
                    className={cn(
                      CONTROL_INPUT_MONO,
                      milheiroCents > 0 && "border-emerald-300 bg-emerald-50/60 font-bold text-emerald-900"
                    )}
                    value={milheiroStr}
                    onChange={(e) => setMilheiroStr(e.target.value)}
                    onBlur={() => {
                      const c = moneyToCentsBR(milheiroStr);
                      if (c > 0) setMilheiroStr(centsToMoneyInputBR(c));
                    }}
                    placeholder="Ex.: 25,50"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>Taxa de embarque (R$)</label>
                  <input
                    className={CONTROL_INPUT_MONO}
                    value={embarqueStr}
                    onChange={(e) => setEmbarqueStr(e.target.value)}
                    placeholder="Ex.: 78,34"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className={FIELD_LABEL}>
                    Localizador <span className="text-rose-600">*</span>
                  </label>
                  <input
                    required
                    className={CONTROL_INPUT_MONO}
                    value={locator}
                    onChange={(e) => setLocator(e.target.value)}
                    placeholder="Obrigatório"
                  />
                </div>

                {program === "LATAM" || program === "SMILES" ? (
                  <>
                    {program === "LATAM" ? (
                      <div className="space-y-2 md:col-span-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                        <div className="text-sm font-semibold text-slate-900">
                          Comprovante LATAM (opcional)
                        </div>
                        <p className="text-xs text-slate-500">
                          Cole o link do PDF — extrai sozinho Order ID, localizador,
                          sobrenome, data e taxa.
                        </p>
                        <div className="relative">
                          <input
                            className={cn(CONTROL_INPUT, "font-mono text-[12px] pr-10")}
                            value={latamPdfUrl}
                            onChange={(e) => setLatamPdfUrl(e.target.value)}
                            placeholder="Link do PDF (LATAM, Google Storage…) ou Order ID LA…"
                          />
                          {latamPdfLoading ? (
                            <Loader2
                              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-500"
                              aria-hidden
                            />
                          ) : null}
                        </div>
                        {latamPdfLoading ? (
                          <div className="text-xs text-slate-500">Lendo comprovante…</div>
                        ) : null}
                        {latamPdfError ? (
                          <div className="text-xs text-rose-600">{latamPdfError}</div>
                        ) : null}
                        {latamPdfNote ? (
                          <div className="text-xs text-emerald-800">{latamPdfNote}</div>
                        ) : null}
                        {latamMilesDiverge ? (
                          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                            {latamMilesDiverge}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <label className={FIELD_LABEL}>
                        Data de ida <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        className={CONTROL_INPUT}
                        value={departureDate}
                        onChange={(e) => setDepartureDate(e.target.value)}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className={FIELD_LABEL}>Data de volta</label>
                      <input
                        type="date"
                        className={CONTROL_INPUT}
                        value={returnDate}
                        onChange={(e) => setReturnDate(e.target.value)}
                      />
                    </div>

                    {program === "LATAM" ? (
                      <div className="space-y-1.5 md:col-span-2">
                        <label className={FIELD_LABEL}>
                          Código de compra{" "}
                          <span className="font-normal text-slate-400">(opcional)</span>
                        </label>
                        <input
                          className={cn(CONTROL_INPUT_MONO, "uppercase")}
                          value={purchaseCode}
                          onChange={(e) => {
                            const next = e.target.value
                              .replace(/[^a-zA-Z0-9]/g, "")
                              .toUpperCase();
                            setPurchaseCode(next);
                            if (/^LA[A-Z0-9]+$/i.test(next)) {
                              setPagamentoLinkReady(buildLatamPagamentoLink(next));
                            } else if (!next) {
                              setPagamentoLinkReady(null);
                            }
                          }}
                          placeholder="Ex.: LA123456"
                        />
                        {pagamentoLinkReady ? (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                              Link de pagamento
                            </div>
                            <div className="mt-1 break-all font-mono text-[11px] text-slate-800">
                              {pagamentoLinkReady}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  copyText("Link de pagamento", pagamentoLinkReady)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                              >
                                <Copy className="h-3.5 w-3.5" aria-hidden />
                                Copiar link
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  window.open(
                                    pagamentoLinkReady,
                                    "_blank",
                                    "noopener,noreferrer"
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                                Abrir pagamento
                              </button>
                            </div>
                          </div>
                        ) : null}
                        {searchLinkReady ? (
                          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3">
                            <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">
                              Link de pesquisa (milhas)
                            </div>
                            <div className="mt-1 break-all font-mono text-[11px] text-slate-800">
                              {searchLinkReady}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  copyText("Link de pesquisa", searchLinkReady)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                              >
                                <Copy className="h-3.5 w-3.5" aria-hidden />
                                Copiar link
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  window.open(
                                    searchLinkReady,
                                    "_blank",
                                    "noopener,noreferrer"
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                                Abrir pesquisa
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <label className={FIELD_LABEL}>
                        Sobrenome do 1º passageiro <span className="text-rose-600">*</span>
                      </label>
                      <input
                        required
                        className={CONTROL_INPUT}
                        value={firstPassengerLastName}
                        onChange={(e) => setFirstPassengerLastName(e.target.value)}
                        placeholder="Ex.: SILVA"
                      />
                    </div>

                    {program === "SMILES" ? (
                      <div className="space-y-1.5">
                        <label className={FIELD_LABEL}>
                          Aeroporto de ida (IATA) <span className="text-rose-600">*</span>
                        </label>
                        <input
                          required
                          maxLength={3}
                          className={cn(CONTROL_INPUT_MONO, "uppercase")}
                          value={departureAirportIata}
                          onChange={(e) =>
                            setDepartureAirportIata(
                              e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase()
                            )
                          }
                          placeholder="Ex.: GRU"
                        />
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>
            </StepSection>
            )}
          </div>

          <div className={cn(SECTION, "h-fit space-y-3 p-5 sm:p-6 lg:sticky lg:top-4")}>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sparkles className="h-4 w-4 text-slate-400" strokeWidth={2} aria-hidden />
              Resumo
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-4 text-sm space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-600">Trecho</span>
                <b>{tripKind === "IDA_VOLTA" ? "Ida + Volta" : "Só ida"}</b>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-600">Pontos (ida)</span>
                <b>{fmtInt(idaTotalPoints)}</b>
              </div>
              {pointsMode === "POR_PAX" ? (
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Ida por passageiro</span>
                  <b className="tabular-nums">{fmtInt(idaInput)}</b>
                </div>
              ) : null}

              {tripKind === "IDA_VOLTA" ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Pontos (volta)</span>
                    <b>{fmtInt(voltaTotalPoints)}</b>
                  </div>
                  {pointsMode === "POR_PAX" ? (
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>Volta por passageiro</span>
                      <b className="tabular-nums">{fmtInt(voltaInput)}</b>
                    </div>
                  ) : null}
                </>
              ) : null}

              <div className="flex justify-between">
                <span className="text-slate-600">Pontos (total)</span>
                <b>{fmtInt(pointsTotal)}</b>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-600">PAX (CPF)</span>
                <b>
                  {fmtInt(passengers)}
                  <span className="ml-1 text-xs font-normal text-slate-500">
                    ({fmtInt(adultPassengers)} ad
                    {childPassengers > 0 ? ` + ${fmtInt(childPassengers)} chd` : ""}
                    {infantPassengers > 0
                      ? ` · ${fmtInt(infantPassengers)} bb sem CPF`
                      : ""}
                    )
                  </span>
                </b>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setEditPaxOpen((v) => !v)}
                  className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline"
                >
                  {editPaxOpen ? "Fechar edição de PAX" : "Editar PAX"}
                </button>
              </div>
              {editPaxOpen ? (
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        key: "adt",
                        label: "Adultos",
                        value: adultPassengers,
                        min: 1,
                        set: setAdultPassengers,
                      },
                      {
                        key: "chd",
                        label: "Crianças",
                        value: childPassengers,
                        min: 0,
                        set: setChildPassengers,
                      },
                      {
                        key: "inf",
                        label: "Bebês",
                        value: infantPassengers,
                        min: 0,
                        set: setInfantPassengers,
                      },
                    ] as const
                  ).map((row) => (
                    <label key={row.key} className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        {row.label}
                      </span>
                      <input
                        type="number"
                        min={row.min}
                        max={9}
                        className={cn(CONTROL_INPUT_MONO, "mt-1 bg-white text-center")}
                        value={row.value}
                        onChange={(e) =>
                          row.set(
                            Math.max(row.min, Math.min(9, clampInt(e.target.value)))
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
              ) : null}
              {searchPaxNotice && !paxDiffersFromSearch ? (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                  {searchPaxNotice}
                </div>
              ) : null}
              {paxDiffersFromSearch && searchPax ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  PAX editado manualmente: a pesquisa foi feita com{" "}
                  <b>{paxLabel(searchPax.adt, searchPax.chd, searchPax.inf)}</b>, a venda está com{" "}
                  <b>{paxLabel(adultPassengers, childPassengers, infantPassengers)}</b>. Confira
                  pontos e passageiros da emissão antes de salvar.
                </div>
              ) : null}

              <div className="h-px bg-slate-200 my-2" />

              <div className="flex justify-between">
                <span className="text-slate-600">Valor pontos</span>
                <b>{fmtMoneyBR(pointsValueCents)}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Taxa embarque</span>
                <b>{fmtMoneyBR(embarqueFeeCents)}</b>
              </div>
              <div className="h-px bg-slate-200 my-2" />
              <div className="flex justify-between">
                <span className="text-slate-600">Total</span>
                <b>{fmtMoneyBR(totalCents)}</b>
              </div>

              <div className="h-px bg-slate-200 my-2" />
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Comissão C1
                  {qualifiesWeekendC1Bonus(dateISO)
                    ? " (+50% sábado/domingo)"
                    : qualifiesC1BonusDate(dateISO, holidayISOs)
                    ? " (+50% feriado)"
                    : ""}
                </span>
                <b>{fmtMoneyBR(commissionCents)}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Milheiro de compra</span>
                <b>{compraSel || iberiaInlineCost ? fmtMoneyBR(compraMilheiroCents) : "—"}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Meta (compra)</span>
                <b>{metaMilheiroCents ? fmtMoneyBR(metaMilheiroCents) : "—"}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Lucro base afiliado</span>
                <b>{compraSel || iberiaInlineCost ? fmtMoneyBR(affiliateProfitPreview.profitCents) : "—"}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Comissão afiliado</span>
                <b className={selectedAffiliate ? "text-emerald-700" : ""}>
                  {selectedAffiliate && (compraSel || iberiaInlineCost)
                    ? fmtMoneyBR(affiliateCommissionPreviewCents)
                    : "—"}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Lucro real após afiliado</span>
                <b>
                  {selectedAffiliate && (compraSel || iberiaInlineCost)
                    ? fmtMoneyBR(realProfitAfterAffiliateCents)
                    : "—"}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Bônus (30%)</span>
                <b>{fmtMoneyBR(bonusCents)}</b>
              </div>
            </div>

            <button
              type="button"
              onClick={openConfirmModal}
              disabled={!canSave || isSaving}
              className={cn(BTN_PRIMARY, "mt-3 w-full")}
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <ShoppingBag className="h-4 w-4" strokeWidth={2} aria-hidden />
              )}
              {isSaving ? "Salvando…" : "Salvar venda"}
            </button>

            <p className="text-xs leading-relaxed text-slate-500">
              Comissão ignora taxa. Bônus = 30% do excedente acima da meta.
            </p>
          </div>
        </div>
        </div>
      ) : null}

      {(program === "LATAM" || program === "SMILES") && sel?.cedente?.id ? (
        <BiometriaWizardModal
          open={biometriaModalOpen}
          program={program}
          cedenteId={sel.cedente.id}
          cedenteNome={sel.cedente.nomeCompleto || ""}
          clienteNome={selectedCliente?.nome || ""}
          accountPoints={sel.pts}
          salePoints={pointsTotal}
          creds={creds}
          loadingCreds={loadingCreds}
          credsError={credsError}
          whatsapp={selWhatsApp}
          whatsappPhoneLabel={selWhatsAppPhoneLabel}
          initialTripKind={tripKind}
          initialAdults={adultPassengers}
          initialChildren={childPassengers}
          initialInfants={infantPassengers}
          cedenteOptions={suggestions.map((s) => ({
            id: s.cedente.id,
            nomeCompleto: s.cedente.nomeCompleto,
            identificador: s.cedente.identificador,
            pts: s.pts,
            leftoverPoints: s.leftoverPoints,
            ownerName: s.cedente.owner?.name || s.cedente.owner?.login || "—",
          }))}
          onSwitchCedente={async (id) => {
            try {
              await switchCedenteKeepWizard(id);
            } catch (e: any) {
              alert(e?.message || "Não foi possível trocar o cedente.");
            }
          }}
          voarFacilOrder={saleFlow === "PARCEIRO" ? voarFacilOrder : null}
          onVoarFacilOrder={saleFlow === "PARCEIRO" ? (o) => applyVoarFacilToSale(o) : undefined}
          telegramPrefill={
            saleFlow === "NORMAL" && tgPrefill && (tgPrefill.passengerText || tgPrefill.flight)
              ? { key: tgPrefillKey, passengerText: tgPrefill.passengerText, flight: tgPrefill.flight }
              : null
          }
          onClose={() => setBiometriaModalOpen(false)}
          onComplete={completeBiometriaWizard}
        />
      ) : null}

      {tgPickerOpen ? (
        <TelegramPassengerPicker
          title="Qual conversa tem a ordem?"
          existingText=""
          expectedCount={0}
          wantSale
          emission={{
            origin: "",
            destination: "",
            outbound: "",
            inbound: "",
            trip: tripKind,
            adt: adultPassengers,
            chd: childPassengers,
            inf: infantPassengers,
            expectedCount: 0,
          }}
          onClose={() => setTgPickerOpen(false)}
          onApply={(payload) => {
            applyTelegramToSale(payload);
            setTgPickerOpen(false);
          }}
        />
      ) : null}

      {/* Prioridade máxima: aparece sozinho quando a lista tem contas que ficam quase zeradas */}
      {maxPopupOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/25">
            <div className="border-b border-emerald-100 bg-emerald-50 px-5 py-4 sm:px-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-lg font-bold tracking-tight text-slate-900">
                    {maxSuggestions.length === 1
                      ? "Use esta conta primeiro"
                      : `Use uma destas ${maxSuggestions.length} contas primeiro`}
                  </div>
                  <div className="mt-0.5 text-sm text-slate-600">
                    Com esta venda ({fmtInt(pointsTotal)} pts, {passengers} CPF{passengers === 1 ? "" : "s"}) a conta fica
                    praticamente zerada: sobram até {fmtInt(MAX_LEFTOVER_POINTS)} pts. Chame o cedente no WhatsApp; se
                    ninguém responder, aí sim use outra conta.
                  </div>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
              {maxSuggestions.map((s) => {
                const waHref = buildWhatsAppUrlFromContact(
                  waMap[s.cedente.id] || null,
                  biometriaDisponivelWaMsg(s.cedente.nomeCompleto, me?.name)
                );
                const freeAfter = Math.max(0, s.availablePassengersYear - s.passengersNeeded);
                const resid = s.residualMilheiroCents;
                const margin = resid != null && milheiroCents > 0 ? milheiroCents - resid : null;
                return (
                  <div key={s.cedente.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">{s.cedente.nomeCompleto}</div>
                      <div className="text-xs text-slate-500">
                        {s.cedente.identificador} · {s.cedente.owner.name.split(" ")[0]} (@{s.cedente.owner.login})
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                        <span>
                          <b className="tabular-nums text-emerald-700">{fmtInt(s.leftoverPoints)}</b>{" "}
                          <span className="text-slate-500">pts sobram</span>
                        </span>
                        {paxOverflowOf(s) > 0 ? null : (
                          <span>
                            <b className="tabular-nums text-slate-900">{freeAfter}</b>{" "}
                            <span className="text-slate-500">CPF{freeAfter === 1 ? "" : "s"} livre{freeAfter === 1 ? "" : "s"} depois</span>
                          </span>
                        )}
                        {margin != null ? (
                          <span className={cn("font-semibold", margin < 0 ? "text-red-600" : "text-emerald-700")}>
                            {margin < 0 ? `Prejuízo ${fmtMoneyBR(-margin)}/mil` : `Lucro ${fmtMoneyBR(margin)}/mil`}
                          </span>
                        ) : null}
                      </div>
                      {paxOverflowOf(s) > 0 ? (
                        <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-800 ring-1 ring-red-200">
                          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden />
                          <span>
                            <b>Estoura o limite de CPFs em {paxOverflowOf(s)}</b> ({s.usedPassengersYear + s.passengersNeeded} de{" "}
                            {s.paxLimit}). Pode gerar bloqueio nas próximas 12h.
                          </span>
                        </div>
                      ) : null}
                      {s.cedente.historicoBloqueio ? (
                        <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                          <ShieldAlert className="h-3 w-3" aria-hidden />
                          Já teve bloqueio · máx {s.paxLimit} CPFs
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {waHref ? (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          <MessageCircle className="h-4 w-4" />
                          Chamar
                        </a>
                      ) : (
                        <span className="inline-flex h-10 items-center px-2 text-xs text-slate-400">sem WhatsApp</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMaxPopupSeenKey(maxKey);
                          requestSuggestion(s);
                        }}
                        className={cn(BTN_PRIMARY, "h-10 px-5")}
                      >
                        Usar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <button
                type="button"
                onClick={() => {
                  setMaxPopupSeenKey(maxKey);
                  setShowOthersKey(maxKey);
                }}
                className="text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline"
              >
                Ninguém respondeu? Ver todas as contas
              </button>
              <button type="button" onClick={() => setMaxPopupSeenKey(maxKey)} className={BTN_SECONDARY}>
                Ver na lista
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Conta que já teve bloqueio: confirmar antes de usar */}
      {blockWarn ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-lg font-bold tracking-tight text-slate-900">Esta conta já teve bloqueio</div>
                <div className="mt-1 text-sm text-slate-600">
                  <b>{blockWarn.cedente.nomeCompleto}</b> já foi bloqueada na {blockWarn.program}. Para não arriscar de
                  novo, ela fica limitada a <b>{blockWarn.paxLimit} passageiros</b>
                  {blockWarn.program === "LATAM" ? " em 365 dias" : " no ano"}.
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-xl bg-slate-50 p-2">
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Já usados</div>
                <div className="text-lg font-bold text-slate-900">{fmtInt(blockWarn.usedPassengersYear)}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-2">
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Esta venda</div>
                <div className="text-lg font-bold text-slate-900">+{fmtInt(blockWarn.passengersNeeded)}</div>
              </div>
              <div className="rounded-xl bg-red-50 p-2">
                <div className="text-[11px] uppercase tracking-wide text-red-600">Fica com</div>
                <div className="text-lg font-bold text-red-700">
                  {fmtInt(blockWarn.usedPassengersYear + blockWarn.passengersNeeded)}/{fmtInt(blockWarn.paxLimit)}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setBlockWarn(null)} className={BTN_SECONDARY}>
                Escolher outra conta
              </button>
              <button
                type="button"
                onClick={() => {
                  const s = blockWarn;
                  setBlockWarn(null);
                  selectSuggestion(s);
                }}
                className={BTN_PRIMARY}
              >
                Usar mesmo assim
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ✅ MODAL CADASTRO RÁPIDO */}
      {clienteModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">Cadastrar cliente</div>
                <div className="mt-1 text-xs text-slate-500">
                  Cadastro rápido sem sair da venda.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClienteModalOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className={FIELD_LABEL}>Tipo</label>
                <select
                  className={CONTROL_SELECT}
                  value={novoCliente.tipo}
                  onChange={(e) =>
                    setNovoCliente((p) => ({
                      ...p,
                      tipo: e.target.value as ClienteTipo,
                    }))
                  }
                >
                  <option value="PESSOA">Pessoa</option>
                  <option value="EMPRESA">Empresa</option>
                </select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className={FIELD_LABEL}>Nome</label>
                <input
                  className={CONTROL_INPUT}
                  value={novoCliente.nome}
                  onChange={(e) =>
                    setNovoCliente((p) => ({ ...p, nome: e.target.value }))
                  }
                  placeholder="Nome do cliente / empresa"
                />
              </div>

              <div className="space-y-1.5">
                <label className={FIELD_LABEL}>CPF/CNPJ (opcional)</label>
                <input
                  className={CONTROL_INPUT}
                  value={novoCliente.cpfCnpj}
                  onChange={(e) =>
                    setNovoCliente((p) => ({ ...p, cpfCnpj: e.target.value }))
                  }
                  placeholder="Somente números ou com máscara"
                />
              </div>

              <div className="space-y-1.5">
                <label className={FIELD_LABEL}>Telefone (opcional)</label>
                <input
                  className={CONTROL_INPUT}
                  value={novoCliente.telefone}
                  onChange={(e) =>
                    setNovoCliente((p) => ({ ...p, telefone: e.target.value }))
                  }
                  placeholder="Somente números ou com máscara"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className={FIELD_LABEL}>Origem</label>
                <select
                  className={CONTROL_SELECT}
                  value={novoCliente.origem}
                  onChange={(e) =>
                    setNovoCliente((p) => ({
                      ...p,
                      origem: e.target.value as ClienteOrigem,
                    }))
                  }
                >
                  <option value="BALCAO_MILHAS">Balcão Milhas</option>
                  <option value="PARTICULAR">Particular</option>
                  <option value="SITE">Site</option>
                  <option value="OUTROS">Outros</option>
                </select>
              </div>

              {novoCliente.origem === "OUTROS" ? (
                <div className="space-y-1.5 md:col-span-2">
                  <label className={FIELD_LABEL}>Descreva a origem</label>
                  <input
                    className={CONTROL_INPUT}
                    value={novoCliente.origemDescricao}
                    onChange={(e) =>
                      setNovoCliente((p) => ({
                        ...p,
                        origemDescricao: e.target.value,
                      }))
                    }
                    placeholder="Ex: Indicação, Instagram, etc."
                  />
                </div>
              ) : null}
            </div>

            {createClienteError ? (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                {createClienteError}
              </div>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClienteModalOpen(false)}
                className={BTN_SECONDARY}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={creatingCliente}
                onClick={criarClienteRapido}
                className={cn(BTN_PRIMARY, creatingCliente && "opacity-60")}
              >
                {creatingCliente ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : null}
                {creatingCliente ? "Cadastrando…" : "Cadastrar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ✅ MODAL revisão (antes de salvar) */}
      {confirmOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
          <div className="max-h-[min(92dvh,880px)] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  Revisão da venda
                </div>
                <div className="mt-1 text-sm leading-snug text-slate-600">
                  Confira <strong>vendedor</strong>, <strong>cartão</strong>, <strong>cliente</strong> e{" "}
                  <strong>milheiro</strong> antes de registrar. Os dados abaixo entram na venda.
                </div>
              </div>
              <button
                type="button"
                onClick={closeConfirmModal}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                disabled={isSaving}
              >
                ✕
              </button>
            </div>

            <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-3">
              <span className="text-sm font-medium text-slate-600">Vendedor da venda</span>
              <span className="text-right text-sm font-semibold text-slate-900">{effectiveSellerLabel}</span>
            </div>

            <div className="mt-4 rounded-2xl border-2 border-indigo-300/70 bg-gradient-to-br from-indigo-50/90 via-white to-sky-50/60 p-4 shadow-sm sm:p-5">
              <div className="text-xs font-semibold uppercase tracking-wide text-indigo-800/90">
                Conferência rápida
              </div>

              <div className="mt-3 space-y-4 sm:space-y-5">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cliente</div>
                  <div className="mt-1 break-words text-xl font-bold leading-tight text-slate-950 sm:text-2xl">
                    {selectedCliente?.nome?.trim() || "—"}
                  </div>
                  {selectedCliente?.identificador ? (
                    <div className="mt-1 text-sm text-slate-600">{selectedCliente.identificador}</div>
                  ) : null}
                </div>

                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cedente</div>
                  <div className="mt-1 break-words text-xl font-bold leading-tight text-slate-950 sm:text-2xl">
                    {sel?.cedente?.nomeCompleto?.trim() || "—"}
                  </div>
                  {sel?.cedente?.identificador ? (
                    <div className="mt-1 text-sm text-slate-600">{sel.cedente.identificador}</div>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-indigo-200/80 bg-white/80 px-3 py-3 shadow-sm">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pontos</div>
                    <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-indigo-950 sm:text-3xl">
                      {fmtInt(pointsTotal)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-indigo-200/80 bg-white/80 px-3 py-3 shadow-sm">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Milheiro</div>
                    <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-indigo-950 sm:text-3xl">
                      {fmtMoneyBR(milheiroCents)}
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-indigo-200/80 bg-white/80 px-3 py-3 shadow-sm">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Taxa de embarque
                    </div>
                    <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-indigo-950 sm:text-3xl">
                      {fmtMoneyBR(embarqueFeeCents)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-indigo-200/80 bg-white/90 px-3 py-3 shadow-sm">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Cartão da taxa de embarque
                    </div>
                    <div className="mt-1 break-words text-lg font-semibold leading-snug text-slate-900 sm:text-xl">
                      {feeCardLabel || "—"}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
              <p className="text-sm font-semibold text-slate-900">
                Tem certeza de que deseja fechar e registrar esta venda?
              </p>
              <label className="mt-3 flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={confirmCloseSale}
                  onChange={(e) => setConfirmCloseSale(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/30"
                />
                <span className="text-sm leading-snug text-slate-700">
                  Sim — conferi vendedor, cartão, cliente e milheiro e quero{" "}
                  <span className="font-semibold">fechar a venda</span>.
                </span>
              </label>
            </div>

            <div className="mt-5 border-t border-slate-200 pt-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Demais dados</div>
              <div className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-600">Total</span>
                  <b className="tabular-nums text-slate-900">{fmtMoneyBR(totalCents)}</b>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-600">Programa</span>
                  <b>{program}</b>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-600">Localizador</span>
                  <b className="font-mono">{locator?.trim() || "—"}</b>
                </div>
                {program === "LATAM" || program === "SMILES" ? (
                  <>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-600">Data ida</span>
                      <b>{departureDate ? formatDateBR(departureDate) : "—"}</b>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-600">Data volta</span>
                      <b>{returnDate ? formatDateBR(returnDate) : "—"}</b>
                    </div>
                    {program === "LATAM" ? (
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-600">Código compra</span>
                        <b className="font-mono">
                          {(purchaseCode || "").trim().toUpperCase() || "—"}
                        </b>
                      </div>
                    ) : null}
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-600">Sobrenome (1º pax)</span>
                      <b>{firstPassengerLastName.trim() || "—"}</b>
                    </div>
                    {program === "SMILES" ? (
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-600">Aeroporto ida</span>
                        <b className="font-mono">
                          {(departureAirportIata || "").trim().toUpperCase() || "—"}
                        </b>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>

            {feeIsZero ? (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <div className="font-medium">Taxa de embarque zerada</div>
                <div className="mt-1">
                  Confirme abaixo se esta venda realmente nao tera cobranca de taxa de embarque.
                </div>
                <label className="mt-3 flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={confirmZeroFee}
                    onChange={(e) => setConfirmZeroFee(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    Confirmo que nao vou cobrar taxa de embarque nesta venda.
                  </span>
                </label>
              </div>
            ) : null}
            {passengerRisk ? (
              <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900">
                <div className="font-medium">Risco por PAX indisponivel</div>
                <div className="mt-1">
                  Esta venda excede o PAX disponivel e pode gerar bloqueio nas proximas 12h.
                </div>
                <label className="mt-3 flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={confirmPassengerRisk}
                    onChange={(e) => setConfirmPassengerRisk(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    Estou ciente do risco de bloqueio nas proximas 12h e quero continuar com a venda.
                  </span>
                </label>
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeConfirmModal}
                className={BTN_SECONDARY}
                disabled={isSaving}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  closeConfirmModal();
                  await doSave();
                }}
                disabled={
                  !canSave ||
                  isSaving ||
                  !confirmCloseSale ||
                  (feeIsZero && !confirmZeroFee) ||
                  (passengerRisk && !confirmPassengerRisk)
                }
                className={cn(
                  BTN_PRIMARY,
                  (!canSave ||
                    isSaving ||
                    !confirmCloseSale ||
                    (feeIsZero && !confirmZeroFee) ||
                    (passengerRisk && !confirmPassengerRisk)) &&
                    "pointer-events-none opacity-50"
                )}
              >
                {isSaving
                  ? "Salvando…"
                  : feeIsZero
                    ? "Fechar venda sem taxa"
                    : passengerRisk
                      ? "Fechar venda (assumo o risco)"
                      : "Sim, fechar a venda"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {isSaving ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 backdrop-blur-[1px]">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200/90 bg-white px-5 py-4 shadow-xl">
            <Loader2 className="h-5 w-5 animate-spin text-slate-700" aria-hidden />
            <div className="text-sm font-semibold text-slate-900">Salvando venda…</div>
          </div>
        </div>
      ) : null}

      {showVoarFacilPicker ? (
        <VoarFacilOrderPicker
          onClose={() => setShowVoarFacilPicker(false)}
          onPick={(o) => {
            applyVoarFacilToSale(o);
            setShowVoarFacilPicker(false);
          }}
        />
      ) : null}

      {postSaveOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">
                  Passagem emitida com sucesso
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Copie a mensagem abaixo e cole no Telegram.
                </div>
              </div>

              <button
                type="button"
                onClick={() => dismissChargeMessage({ goVendasIfNoSuggest: false })}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50"
              >
                ✕
              </button>
            </div>

            <div className="mt-4">
              <div className={cn(FIELD_LABEL, "mb-1.5")}>Mensagem</div>
              <textarea
                className={cn(
                  CONTROL_INPUT,
                  "min-h-[220px] resize-y font-mono text-[13px] leading-relaxed"
                )}
                value={postSaveMsg}
                onChange={(e) => setPostSaveMsg(e.target.value)}
              />
              <div className="mt-2 text-[11px] text-slate-500">
                Obs: está em Markdown (asteriscos). Se teu Telegram não formatar,
                ainda fica legível.
              </div>
            </div>

            {saleFlow === "PARCEIRO" && voarFacilOrder && savedSaleId ? (
              <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-sky-900">
                    Parceiro Voar Fácil · pedido {voarFacilOrder.pedido || ""}
                  </div>
                  <button
                    type="button"
                    disabled={voarFacilFilling}
                    onClick={() => void fillVoarFacil()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
                  >
                    ✈ {voarFacilFilling ? "Preparando…" : "Preencher Voar Fácil"}
                  </button>
                </div>
                {voarFacilMsg ? <div className="mt-1.5 text-[11px] text-sky-800">{voarFacilMsg}</div> : null}
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => copyText("Mensagem Telegram", postSaveMsg)}
                className={BTN_SECONDARY}
              >
                Copiar mensagem
              </button>

              <button
                type="button"
                onClick={() => dismissChargeMessage({ copy: true })}
                className={BTN_PRIMARY}
              >
                Copiar e ir para vendas
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {finalizeSuggestOpen && finalizeSuggest ? (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6">
            <div className="text-lg font-bold tracking-tight text-slate-900">
              Finalizar esta compra?
            </div>
            <p className="mt-2 text-sm text-slate-600">
              O estoque total da conta ficou com menos de{" "}
              {fmtInt(finalizeSuggest.threshold)} pontos. Quer finalizar a compra{" "}
              <span className="font-semibold text-slate-900">{finalizeSuggest.purchaseNumero}</span>{" "}
              agora?
            </p>

            <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-600">Estoque da conta (após a venda)</span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {fmtInt(finalizeSuggest.remainingPoints)} pts
                </span>
              </div>
              {finalizeSuggest.profitHidden ? null : (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-600">Lucro da conta</span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      (finalizeSuggest.profitCents ?? 0) >= 0 ? "text-emerald-700" : "text-rose-700"
                    )}
                  >
                    {fmtMoneyBR(finalizeSuggest.profitCents ?? 0)}
                  </span>
                </div>
              )}
            </div>

            {finalizeSuggest.profitHidden && finalizeSuggest.negativeProfit ? (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <b>Atenção:</b> esta conta está dando prejuízo. Antes de finalizar, avise o seu sócio.
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={declineFinalizeSuggest}
                disabled={finalizeBusy}
                className={BTN_SECONDARY}
              >
                Não
              </button>
              <button
                type="button"
                onClick={() => void acceptFinalizeSuggest()}
                disabled={finalizeBusy}
                className={cn(BTN_PRIMARY, finalizeBusy && "pointer-events-none opacity-60")}
              >
                {finalizeBusy ? "Finalizando…" : "Sim, finalizar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

    </div>
  );
}

function CopyField({
  label,
  value,
  masked,
  onToggleMask,
  onCopy,
}: {
  label: string;
  value: string;
  masked?: boolean;
  onToggleMask?: () => void;
  onCopy: (value: string) => void;
}) {
  const showValue = masked ? (value ? "••••••••••" : "") : value;

  return (
    <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
        <div className="flex items-center gap-2">
          {typeof masked === "boolean" ? (
            <button
              type="button"
              onClick={onToggleMask}
              className="text-[11px] underline text-slate-600 hover:text-slate-800"
            >
              {masked ? "Mostrar" : "Ocultar"}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => onCopy(value || "")}
            className="rounded-md border px-2 py-1 text-[11px] hover:bg-slate-50"
            title="Copiar"
          >
            Copiar
          </button>
        </div>
      </div>

      <div className="mt-1 font-mono text-sm text-slate-800 break-all">
        {showValue || <span className="text-slate-400">—</span>}
      </div>
    </div>
  );
}

/* ---------- Colunas da escolha de cedente ---------- */
/* Cores: cinza = informação · amarelo = atenção · vermelho = problema · verde = lucro. */

/** CPFs que ficam livres depois desta venda. */
function CpfMeter({
  used,
  need,
  limit,
  overflow,
}: {
  used: number;
  need: number;
  limit: number;
  overflow?: boolean;
  compact?: boolean;
}) {
  const u = Math.max(0, Math.trunc(used || 0));
  const n = Math.max(0, Math.trunc(need || 0));
  const lim = Math.max(1, Math.trunc(limit || 25));
  const after = lim - u - n;
  const over = overflow || after < 0;
  const free = Math.max(0, after);
  const tone = over || free === 0 ? "red" : free <= 2 ? "amber" : "slate";
  const pct = Math.min(100, ((u + n) / lim) * 100);

  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "text-xl font-bold tabular-nums",
            tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : "text-slate-900"
          )}
        >
          {over ? `+${-after}` : free}
        </span>
        <span className="text-sm text-slate-600">
          {over ? "acima do limite" : free === 1 ? "CPF livre depois" : "CPFs livres depois"}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={cn(
            "h-full rounded-full",
            tone === "red" ? "bg-red-500" : tone === "amber" ? "bg-amber-400" : "bg-slate-400"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1 text-xs text-slate-500">
        {u + n} de {lim} usados · esta venda usa {n}
      </div>
    </div>
  );
}

/** Pontos que sobram na conta depois desta venda. */
function PointsMeter({
  have,
  need,
  perPax,
  suggestedPerPax,
}: {
  have: number;
  need: number;
  perPax: number;
  suggestedPerPax: number;
}) {
  const h = Math.max(0, have || 0);
  const left = h - Math.max(0, need || 0);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "text-xl font-bold tabular-nums",
            left < 0 ? "text-red-600" : isMaxLeftover(left) ? "text-emerald-700" : "text-slate-900"
          )}
        >
          {fmtInt(left)}
        </span>
        <span className="text-sm text-slate-600">pts sobram</span>
      </div>
      <div className="mt-1 text-xs text-slate-500">
        tem {fmtInt(h)}
        {perPax > 0 ? ` · ${fmtInt(perPax)} por CPF` : ""}
      </div>
      {suggestedPerPax > 0 ? (
        <div className="mt-0.5 text-xs text-amber-700">Média por CPF abaixo do ideal ({fmtInt(suggestedPerPax)})</div>
      ) : null}
    </div>
  );
}
