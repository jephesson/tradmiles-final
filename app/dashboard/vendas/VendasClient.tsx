"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  FilterX,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  CircleCheck,
  Ban,
  Undo2,
  Receipt,
  Landmark,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDateBR, formatDateTimeBR } from "@/lib/dates/brazilCalendar";
import {
  buildClientChargeMessageFromSale,
  buildPendingTelegramChargeMessage,
} from "@/lib/vendas/buildClientChargeMessage";
import {
  cancelFinePaxCount,
  computeCancelFineTotalCents,
  defaultCancelFinePerPaxCents,
  saleHasUnpaidCancelFine,
} from "@/lib/vendas/cancelFine";

const ACTION_BTN =
  "inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] font-semibold tracking-tight transition disabled:pointer-events-none disabled:opacity-50";
const ACTION_BTN_MSG =
  "border border-sky-200/90 bg-sky-50 text-sky-900 shadow-sm shadow-sky-100/50 hover:border-sky-300 hover:bg-sky-100";
const ACTION_BTN_PAY =
  "border border-emerald-600/20 bg-emerald-600 text-white shadow-sm shadow-emerald-700/20 hover:bg-emerald-700";
const ACTION_BTN_UNPAY =
  "border border-amber-200 bg-amber-50 text-amber-950 shadow-sm shadow-amber-100/60 hover:border-amber-300 hover:bg-amber-100";
const ACTION_BTN_CANCEL =
  "border border-rose-200/90 bg-white text-rose-700 shadow-sm hover:border-rose-300 hover:bg-rose-50";
const ACTION_BTN_REVERT =
  "border border-violet-200/90 bg-violet-50 text-violet-900 shadow-sm hover:border-violet-300 hover:bg-violet-100";
const ACTION_STACK = "flex w-[108px] flex-col gap-1";
const CONTROL_PLAIN =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition focus:border-slate-400";
function fmtMoneyBR(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}
function fmtInt(n: number) {
  return (n || 0).toLocaleString("pt-BR");
}

function intInputBR(n: number) {
  return Math.max(0, n || 0).toLocaleString("pt-BR");
}

function moneyInputBR(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function moneyToCentsBR(input: string) {
  const raw = String(input || "").trim();
  if (!raw) return 0;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const n = Number(normalized);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

function intFromBR(input: string) {
  const digits = String(input || "").replace(/\D+/g, "");
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function fmtDateBR(v: string) {
  return formatDateBR(v);
}

function fmtDateTimeBR(v: string) {
  return formatDateTimeBR(v);
}

function ymdSaoPaulo(v: string | Date) {
  const dt = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(dt.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(dt);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  return `${map.year}-${map.month}-${map.day}`;
}

function isTodaySaoPaulo(v: string) {
  return Boolean(v) && ymdSaoPaulo(v) === ymdSaoPaulo(new Date());
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return fallback;
}

const FIELD_LABEL = "text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const CONTROL_SELECT =
  "min-w-[280px] rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-900 shadow-sm outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";
const CONTROL_INPUT =
  "w-full min-w-[240px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 pl-10 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10";

const SUMMARY_BAR: Record<"slate" | "sky" | "amber" | "emerald", string> = {
  slate: "bg-slate-400",
  sky: "bg-sky-500",
  amber: "bg-amber-500",
  emerald: "bg-emerald-500",
};

function SummaryStat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: keyof typeof SUMMARY_BAR;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white via-white to-slate-50/80 p-4 shadow-sm shadow-slate-200/40">
      <div
        className={cn("absolute inset-x-0 top-0 h-0.5", SUMMARY_BAR[accent])}
        aria-hidden
      />
      <div className={cn("absolute left-0 top-0 h-full w-1", SUMMARY_BAR[accent])} aria-hidden />
      <div className="pl-3">
        <div className="text-[11px] font-semibold uppercase leading-snug tracking-wide text-slate-500">
          {label}
        </div>
        <div className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-slate-900">
          {value}
        </div>
      </div>
    </div>
  );
}

const CARD_MANUAL_VALUE = "__MANUAL__";
const CARD_NONE_VALUE = "__NONE__";

function cardLabelForUser(user: { name: string; login: string }) {
  return user.login ? `Cartão ${user.name} (@${user.login})` : `Cartão ${user.name}`;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    cache: "no-store",
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!r.ok || j.ok === false) throw new Error(j.error || `Erro ${r.status}`);
  return j as T;
}

type SaleRow = {
  id: string;
  numero: string;
  date: string;

  program: "LATAM" | "SMILES" | "LIVELO" | "ESFERA" | "IBERIA";
  points: number;
  milheiroCents: number;
  passengers: number;

  pointsValueCents?: number;
  commissionCents?: number;
  bonusCents?: number;
  metaMilheiroCents?: number;
  totalCents: number;
  paymentStatus: "PENDING" | "PAID" | "CANCELED";
  paidAt?: string | null;
  cancelFineCents?: number;
  locator: string | null;
  firstPassengerLastName?: string | null;

  // ✅ vem da API (aparece só no modal)
  feeCardLabel?: string | null;
  embarqueFeeCents?: number | null;

  cliente: { id: string; identificador: string; nome: string };

  cedente?: { id: string; identificador: string; nomeCompleto: string } | null;

  seller?: { id: string; name: string; login: string } | null;

  purchase?: { id: string; numero: string } | null;

  receivable?: {
    id: string;
    totalCents: number;
    receivedCents: number;
    balanceCents: number;
    status: "OPEN" | "RECEIVED" | "CANCELED";
  } | null;

  createdAt: string;
};

type UserSession = {
  id: string;
  login: string;
  role: "admin" | "staff";
  team: string;
  name?: string;
};

type UserLite = {
  id: string;
  name: string;
  login: string;
};

type CardOption = {
  value: string;
  label: string;
};

type SaleAuditSnapshot = {
  feeCardLabel?: string | null;
  points?: number;
  milheiroCents?: number;
  embarqueFeeCents?: number;
  pointsValueCents?: number;
  totalCents?: number;
  commissionCents?: number;
  bonusCents?: number;
  metaMilheiroCents?: number;
  paymentStatus?: string;
  cedenteIdentificador?: string;
  cedenteNome?: string;
  clienteIdentificador?: string;
  clienteNome?: string;
  purchaseNumero?: string | null;
  receivable?: {
    totalCents?: number;
    receivedCents?: number;
    balanceCents?: number;
    status?: string;
  } | null;
};

type SaleAuditLog = {
  id: string;
  action: string;
  actorLogin: string | null;
  note: string | null;
  before: SaleAuditSnapshot | null;
  after: SaleAuditSnapshot | null;
  createdAt: string;
  actor?: { id: string; name: string; login: string } | null;
};

type CedenteMini = { id: string; identificador: string; nomeCompleto: string };
type CompraLiberada = {
  id: string;
  numero: string;
  ciaAerea: string | null;
  liberadoEm: string | null;
};

type StatusFilter = "ALL" | "PENDING" | "PAID" | "CANCELED";

function pendingCentsOfSale(r: SaleRow) {
  if (r.paymentStatus === "PAID") return 0;
  if (r.paymentStatus === "CANCELED") {
    if (!saleHasUnpaidCancelFine(r)) return 0;
    if (typeof r.receivable?.balanceCents === "number")
      return Math.max(0, r.receivable.balanceCents);
    return Math.max(0, r.cancelFineCents || 0);
  }

  if (typeof r.receivable?.balanceCents === "number")
    return Math.max(0, r.receivable.balanceCents);
  return Math.max(0, r.totalCents || 0);
}

function feeCentsOfSale(r: SaleRow) {
  const v = r.embarqueFeeCents;
  return typeof v === "number" ? Math.max(0, v) : null;
}

function textOrDash(value: string | null | undefined) {
  const s = String(value || "").trim();
  return s || "—";
}

function auditChanges(log: SaleAuditLog) {
  const before = log.before || {};
  const after = log.after || {};
  const changes: string[] = [];

  if (log.action === "CEDENTE_REASSIGN") {
    const bId = before.cedenteIdentificador || before.cedenteNome || "—";
    const aId = after.cedenteIdentificador || after.cedenteNome || "—";
    changes.push(`Cedente: ${bId} → ${aId}`);
    const bCompra = before.purchaseNumero || "—";
    const aCompra = after.purchaseNumero || "—";
    if (bCompra !== aCompra) changes.push(`Compra: ${bCompra} → ${aCompra}`);
    if (before.bonusCents !== after.bonusCents) {
      changes.push(`Bônus: ${fmtMoneyBR(before.bonusCents || 0)} → ${fmtMoneyBR(after.bonusCents || 0)}`);
    }
    return changes.length ? changes : ["Correção de cedente registrada."];
  }

  if (log.action === "CLIENTE_REASSIGN") {
    const bId = before.clienteIdentificador || before.clienteNome || "—";
    const aId = after.clienteIdentificador || after.clienteNome || "—";
    changes.push(`Cliente: ${bId} → ${aId}`);
    return changes.length ? changes : ["Correção de cliente registrada."];
  }

  if (before.feeCardLabel !== after.feeCardLabel) {
    changes.push(`Cartão: ${textOrDash(before.feeCardLabel)} → ${textOrDash(after.feeCardLabel)}`);
  }
  if (before.points !== after.points) {
    changes.push(`Pontos: ${fmtInt(before.points || 0)} → ${fmtInt(after.points || 0)}`);
  }
  if (before.milheiroCents !== after.milheiroCents) {
    changes.push(
      `Milheiro: ${fmtMoneyBR(before.milheiroCents || 0)} → ${fmtMoneyBR(after.milheiroCents || 0)}`
    );
  }
  if (before.embarqueFeeCents !== after.embarqueFeeCents) {
    changes.push(
      `Taxa de embarque: ${fmtMoneyBR(before.embarqueFeeCents || 0)} → ${fmtMoneyBR(
        after.embarqueFeeCents || 0
      )}`
    );
  }
  if (before.pointsValueCents !== after.pointsValueCents) {
    changes.push(
      `Valor pontos: ${fmtMoneyBR(before.pointsValueCents || 0)} → ${fmtMoneyBR(
        after.pointsValueCents || 0
      )}`
    );
  }
  if (before.totalCents !== after.totalCents) {
    changes.push(`Total: ${fmtMoneyBR(before.totalCents || 0)} → ${fmtMoneyBR(after.totalCents || 0)}`);
  }
  if (before.receivable?.balanceCents !== after.receivable?.balanceCents) {
    changes.push(
      `Saldo recebível: ${fmtMoneyBR(before.receivable?.balanceCents || 0)} → ${fmtMoneyBR(
        after.receivable?.balanceCents || 0
      )}`
    );
  }

  return changes.length ? changes : ["Ajuste registrado."];
}

export default function VendasClient() {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [q, setQ] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // ✅ filtros
  const [clientId, setClientId] = useState<string>("ALL");
  const [status, setStatus] = useState<StatusFilter>("PENDING");

  const [updatingId, setUpdatingId] = useState<string | null>(null);
  /** Vendas pendentes marcadas para "Marcar como pagas" de uma vez. */
  const [bulkIds, setBulkIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [user, setUser] = useState<UserSession | null>(null);
  const [users, setUsers] = useState<UserLite[]>([]);

  // Mensagem de cobrança (mesma do final da venda)
  const [chargeMsgOpen, setChargeMsgOpen] = useState(false);
  const [chargeMsg, setChargeMsg] = useState("");
  const [chargeMsgTitle, setChargeMsgTitle] = useState("");
  const [chargeMsgKind, setChargeMsgKind] = useState<"full" | "pending">("full");

  // Cancelar localizador + multa CPF
  const [cancelTarget, setCancelTarget] = useState<SaleRow | null>(null);
  const [cancelChargeFine, setCancelChargeFine] = useState(true);
  const [cancelFinePerPaxStr, setCancelFinePerPaxStr] = useState("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Lançamento avulso (multa / diferença / reembolso) — só cliente
  type LancamentoKind = "MULTA" | "DIFERENCA" | "REEMBOLSO";
  type LancamentoCliente = {
    id: string;
    nome: string;
    identificador: string;
    cpfCnpj?: string | null;
    telefone?: string | null;
  };
  const [lancOpen, setLancOpen] = useState(false);
  const [lancKind, setLancKind] = useState<LancamentoKind>("MULTA");
  const [lancClienteQ, setLancClienteQ] = useState("");
  const [lancClienteHits, setLancClienteHits] = useState<LancamentoCliente[]>([]);
  const [lancCliente, setLancCliente] = useState<LancamentoCliente | null>(null);
  const [lancValorStr, setLancValorStr] = useState("");
  const [lancNote, setLancNote] = useState("");
  const [lancSubmitting, setLancSubmitting] = useState(false);
  const [lancSearching, setLancSearching] = useState(false);

  function openChargeMessage(r: SaleRow) {
    const chargeCents = saleHasUnpaidCancelFine(r)
      ? pendingCentsOfSale(r)
      : r.totalCents;
    const msg = buildClientChargeMessageFromSale({ ...r, totalCents: chargeCents });
    setChargeMsg(msg);
    setChargeMsgTitle(`${r.cliente.nome} · ${r.locator || r.numero}`);
    setChargeMsgKind("full");
    setChargeMsgOpen(true);
  }

  function openPendingTelegramCharge() {
    if (nextCursor) {
      alert("Ainda há mais vendas na lista. Clique em carregar o restante antes de gerar a cobrança.");
      return;
    }
    const pending = filtered.filter((r) => pendingCentsOfSale(r) > 0);
    if (pending.length === 0) {
      alert("Nenhuma pendência no filtro atual.");
      return;
    }
    const msg = buildPendingTelegramChargeMessage({
      clienteNome: selectedClient?.nome || null,
      lines: pending.map((r) => ({
        locator: r.locator,
        numero: r.numero,
        program: r.program,
        passengers: r.passengers,
        amountCents: pendingCentsOfSale(r),
        isCancelFine: saleHasUnpaidCancelFine(r),
        clienteNome: r.cliente?.nome || null,
        firstPassengerLastName: r.firstPassengerLastName || null,
        date: r.date,
      })),
    });
    setChargeMsg(msg);
    setChargeMsgTitle(
      selectedClient
        ? `${pending.length} localizador${pending.length === 1 ? "" : "es"} · ${selectedClient.nome}`
        : `${pending.length} localizador${pending.length === 1 ? "" : "es"} pendentes`
    );
    setChargeMsgKind("pending");
    setChargeMsgOpen(true);
  }

  function openCancelModal(r: SaleRow) {
    if (r.paymentStatus === "CANCELED") return;
    const def = defaultCancelFinePerPaxCents(r.program);
    setCancelTarget(r);
    setCancelChargeFine(def > 0);
    setCancelFinePerPaxStr(def > 0 ? moneyInputBR(def) : "");
  }

  function closeCancelModal() {
    if (cancelSubmitting) return;
    setCancelTarget(null);
  }

  function openLancamentoModal() {
    setLancKind("MULTA");
    setLancValorStr("");
    setLancNote("");
    setLancClienteHits([]);
    if (selectedClient) {
      setLancCliente({
        id: selectedClient.id,
        nome: selectedClient.nome,
        identificador: selectedClient.identificador,
      });
      setLancClienteQ(`${selectedClient.nome} (${selectedClient.identificador})`);
    } else {
      setLancCliente(null);
      setLancClienteQ("");
    }
    setLancOpen(true);
  }

  function closeLancamentoModal() {
    if (lancSubmitting) return;
    setLancOpen(false);
  }

  async function copyChargeMessage() {
    try {
      await navigator.clipboard.writeText(chargeMsg);
      alert("Mensagem de cobrança copiada.");
    } catch {
      alert("Não foi possível copiar automaticamente. Selecione o texto e copie.");
    }
  }

  // ✅ modal de detalhes
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const details = useMemo(
    () => (detailsId ? rows.find((r) => r.id === detailsId) || null : null),
    [rows, detailsId]
  );
  const isAdmin = user?.role === "admin";
  const canEditDetails =
    Boolean(details) && isAdmin && details?.paymentStatus !== "CANCELED";

  const [auditLogs, setAuditLogs] = useState<SaleAuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [editingSale, setEditingSale] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editFeeCardLabel, setEditFeeCardLabel] = useState("");
  const [editPoints, setEditPoints] = useState("");
  const [editMilheiro, setEditMilheiro] = useState("");
  const [editEmbarqueFee, setEditEmbarqueFee] = useState("");
  const [editNote, setEditNote] = useState("");

  const [reassignCedentes, setReassignCedentes] = useState<CedenteMini[]>([]);
  const [loadingReassignCedentes, setLoadingReassignCedentes] = useState(false);
  const [reassignCedenteFilter, setReassignCedenteFilter] = useState("");
  const [reassignCedenteId, setReassignCedenteId] = useState("");

  const [reassignPurchases, setReassignPurchases] = useState<CompraLiberada[]>([]);
  const [loadingReassignPurchases, setLoadingReassignPurchases] = useState(false);
  const [reassignPurchaseId, setReassignPurchaseId] = useState("");
  /** Se não aparecer na lista (ex.: compra já finalizada no fluxo) */
  const [reassignPurchaseManual, setReassignPurchaseManual] = useState("");

  const [reassignNote, setReassignNote] = useState("");
  const [savingReassign, setSavingReassign] = useState(false);

  const [reassignClienteQ, setReassignClienteQ] = useState("");
  const [reassignClienteHits, setReassignClienteHits] = useState<LancamentoCliente[]>([]);
  const [reassignCliente, setReassignCliente] = useState<LancamentoCliente | null>(null);
  const [reassignClienteSearching, setReassignClienteSearching] = useState(false);
  const [reassignClienteNote, setReassignClienteNote] = useState("");
  const [savingReassignCliente, setSavingReassignCliente] = useState(false);

  const cardOptions = useMemo<CardOption[]>(() => {
    const map = new Map<string, string>();
    map.set("Cartão Vias Aéreas", "Vias Aéreas");

    for (const u of users) {
      if (!u?.name) continue;
      const value = cardLabelForUser({ name: u.name, login: u.login || "" });
      map.set(value, u.login ? `${u.name} (@${u.login})` : u.name);
    }

    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [users]);

  const editCardSelectValue = useMemo(() => {
    const label = editFeeCardLabel.trim();
    if (!label) return CARD_NONE_VALUE;
    return cardOptions.some((option) => option.value === label)
      ? label
      : CARD_MANUAL_VALUE;
  }, [cardOptions, editFeeCardLabel]);

  const reassignCedentesFiltered = useMemo(() => {
    const cur = details?.cedente?.id;
    const q = reassignCedenteFilter.trim().toLowerCase();
    return reassignCedentes
      .filter((c) => !cur || c.id !== cur)
      .filter((c) => {
        if (!q) return true;
        return (
          (c.nomeCompleto || "").toLowerCase().includes(q) ||
          (c.identificador || "").toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q)
        );
      });
  }, [reassignCedentes, details?.cedente?.id, reassignCedenteFilter]);

  async function load(opts?: { append?: boolean }) {
    const append = Boolean(opts?.append);
    if (append && !nextCursor) return;

    if (append) setLoadingMore(true);
    else setLoading(true);

    try {
      const qs = new URLSearchParams();
      if (append && nextCursor) qs.set("cursor", nextCursor);
      qs.set("limit", "200");
      if (q.trim()) qs.set("q", q.trim());
      if (clientId !== "ALL") qs.set("clientId", clientId);
      if (status !== "ALL") qs.set("status", status);

      const out = await api<{
        ok: true;
        sales: SaleRow[];
        nextCursor?: string | null;
      }>(`/api/vendas?${qs.toString()}`);

      const list = out.sales || [];

      if (append) setRows((prev) => [...prev, ...list]);
      else setRows(list);

      setNextCursor(out.nextCursor || null);
    } catch {
      if (!append) {
        setRows([]);
        setNextCursor(null);
      }
    } finally {
      if (append) setLoadingMore(false);
      else setLoading(false);
    }
  }

  async function loadAudit(saleId: string) {
    setLoadingAudit(true);
    try {
      const out = await api<{ ok: true; logs: SaleAuditLog[] }>(`/api/vendas/${saleId}/audit`);
      setAuditLogs(out.logs || []);
    } catch {
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  }

  async function saveAdminEdit() {
    if (!details || savingEdit) return;

    if (!canEditDetails) {
      alert("Sem permissão para ajustar esta venda.");
      return;
    }

    const points = intFromBR(editPoints);
    const milheiroCents = moneyToCentsBR(editMilheiro);
    const embarqueFeeCents = moneyToCentsBR(editEmbarqueFee);
    if (points <= 0) return alert("Quantidade de pontos inválida.");
    if (milheiroCents <= 0) return alert("Valor do milheiro inválido.");
    if (embarqueFeeCents < 0) return alert("Taxa de embarque inválida.");

    setSavingEdit(true);
    try {
      const out = await api<{ ok: true; sale: SaleRow }>(`/api/vendas/${details.id}/admin-edit`, {
        method: "PATCH",
        body: JSON.stringify({
          feeCardLabel: editFeeCardLabel.trim() || null,
          points,
          milheiroCents,
          embarqueFeeCents,
          note: editNote.trim() || null,
        }),
      });

      setRows((prev) => prev.map((x) => (x.id === out.sale.id ? out.sale : x)));
      setEditingSale(false);
      setEditNote("");
      await loadAudit(details.id);
    } catch (error: unknown) {
      alert(errorMessage(error, "Falha ao ajustar venda."));
    } finally {
      setSavingEdit(false);
    }
  }

  async function saveReassignCedente() {
    if (!details || savingReassign) return;
    if (!isAdmin) return;
    if (details.paymentStatus === "CANCELED") return;

    const newCedenteKey = reassignCedenteId.trim();
    if (!newCedenteKey) {
      alert("Selecione o cedente correto na lista.");
      return;
    }

    const newPurchaseKey = details.purchase
      ? (reassignPurchaseId.trim() || reassignPurchaseManual.trim())
      : "";

    if (details.purchase && !newPurchaseKey) {
      alert("Selecione a compra liberada do cedente ou informe o número manualmente.");
      return;
    }

    setSavingReassign(true);
    try {
      const out = await api<{ ok: true; sale: SaleRow }>(`/api/vendas/${details.id}/reassign-cedente`, {
        method: "PATCH",
        body: JSON.stringify({
          newCedenteKey,
          newPurchaseKey,
          note: reassignNote.trim() || null,
        }),
      });

      setRows((prev) => prev.map((x) => (x.id === out.sale.id ? out.sale : x)));
      setReassignCedenteId("");
      setReassignPurchaseId("");
      setReassignPurchaseManual("");
      setReassignCedenteFilter("");
      setReassignNote("");
      await loadAudit(details.id);
    } catch (error: unknown) {
      alert(errorMessage(error, "Falha ao corrigir cedente."));
    } finally {
      setSavingReassign(false);
    }
  }

  async function saveReassignCliente() {
    if (!details || savingReassignCliente) return;
    if (!isAdmin) return;
    if (details.paymentStatus === "CANCELED") return;
    if (!reassignCliente?.id) {
      alert("Selecione o cliente correto na lista.");
      return;
    }
    if (reassignCliente.id === details.cliente.id) {
      alert("Este já é o cliente da venda.");
      return;
    }

    setSavingReassignCliente(true);
    try {
      const out = await api<{ ok: true; sale: SaleRow }>(`/api/vendas/${details.id}/reassign-cliente`, {
        method: "PATCH",
        body: JSON.stringify({
          newClienteId: reassignCliente.id,
          note: reassignClienteNote.trim() || null,
        }),
      });

      setRows((prev) => prev.map((x) => (x.id === out.sale.id ? out.sale : x)));
      setReassignCliente(null);
      setReassignClienteQ("");
      setReassignClienteHits([]);
      setReassignClienteNote("");
      await loadAudit(details.id);
    } catch (error: unknown) {
      alert(errorMessage(error, "Falha ao corrigir cliente."));
    } finally {
      setSavingReassignCliente(false);
    }
  }

  useEffect(() => {
    if (!detailsId) return;
    setReassignCedenteId("");
    setReassignPurchaseId("");
    setReassignPurchaseManual("");
    setReassignCedenteFilter("");
    setReassignPurchases([]);
    setReassignNote("");
    setReassignClienteQ("");
    setReassignClienteHits([]);
    setReassignCliente(null);
    setReassignClienteNote("");
  }, [detailsId]);

  useEffect(() => {
    if (!detailsId || !isAdmin) return;
    const q = reassignClienteQ.trim();
    if (reassignCliente && q === `${reassignCliente.nome} (${reassignCliente.identificador})`) {
      setReassignClienteHits([]);
      return;
    }
    if (q.length < 2) {
      setReassignClienteHits([]);
      return;
    }
    let cancelled = false;
    setReassignClienteSearching(true);
    const t = window.setTimeout(async () => {
      try {
        const out = await api<{
          ok: true;
          data?: { clientes?: LancamentoCliente[] };
        }>(`/api/clientes?q=${encodeURIComponent(q)}&limit=20`);
        if (cancelled) return;
        const list = (out.data?.clientes || []).filter((c) => c.id !== details?.cliente.id);
        setReassignClienteHits(
          list.map((c) => ({
            id: c.id,
            nome: c.nome,
            identificador: c.identificador,
            cpfCnpj: c.cpfCnpj ?? null,
            telefone: c.telefone ?? null,
          }))
        );
      } catch {
        if (!cancelled) setReassignClienteHits([]);
      } finally {
        if (!cancelled) setReassignClienteSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [detailsId, isAdmin, reassignClienteQ, reassignCliente, details?.cliente.id]);

  useEffect(() => {
    if (!detailsId || !isAdmin) return;
    let alive = true;
    setLoadingReassignCedentes(true);
    api<{ ok: true; rows: CedenteMini[] }>("/api/cedentes/mini")
      .then((out) => {
        if (!alive) return;
        setReassignCedentes(Array.isArray(out.rows) ? out.rows : []);
      })
      .catch(() => {
        if (alive) setReassignCedentes([]);
      })
      .finally(() => {
        if (alive) setLoadingReassignCedentes(false);
      });
    return () => {
      alive = false;
    };
  }, [detailsId, isAdmin]);

  useEffect(() => {
    if (!reassignCedenteId || !details?.purchase || !details.program) {
      setReassignPurchases([]);
      setReassignPurchaseId("");
      return;
    }
    let alive = true;
    setLoadingReassignPurchases(true);
    const qs = new URLSearchParams({
      cedenteId: reassignCedenteId,
      program: details.program,
      take: "100",
    });
    fetch(`/api/compras/liberadas?${qs.toString()}`, { credentials: "include", cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as {
          ok?: boolean;
          compras?: CompraLiberada[];
          error?: string;
        };
        if (!r.ok || j.ok === false) throw new Error(j.error || "Falha ao carregar compras.");
        return j.compras || [];
      })
      .then((list) => {
        if (!alive) return;
        setReassignPurchases(list);
        setReassignPurchaseId("");
      })
      .catch(() => {
        if (alive) {
          setReassignPurchases([]);
          setReassignPurchaseId("");
        }
      })
      .finally(() => {
        if (alive) setLoadingReassignPurchases(false);
      });
    return () => {
      alive = false;
    };
  }, [reassignCedenteId, details?.purchase, details?.program]);

  useEffect(() => {
    let alive = true;
    api<{ ok: true; hasSession: boolean; user: UserSession | null }>("/api/session")
      .then((out) => {
        if (alive) setUser(out.user || null);
      })
      .catch(() => {
        if (alive) setUser(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api<{ ok: true; users: UserLite[] }>("/api/users/simple")
      .then((out) => {
        if (!alive) return;
        setUsers(
          (out.users || [])
            .filter((u) => u?.id && u?.name)
            .map((u) => ({ id: u.id, name: u.name, login: u.login || "" }))
        );
      })
      .catch(() => {
        if (alive) setUsers([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!details) {
      setAuditLogs([]);
      setEditingSale(false);
      return;
    }

    setEditingSale(false);
    setEditFeeCardLabel(details.feeCardLabel || "");
    setEditPoints(intInputBR(details.points));
    setEditMilheiro(moneyInputBR(details.milheiroCents));
    setEditEmbarqueFee(moneyInputBR(feeCentsOfSale(details) || 0));
    setEditNote("");
    loadAudit(details.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [details?.id]);

  // ✅ busca no servidor (inclusive localizador) com debounce
  useEffect(() => {
    const delay = q.trim() ? 300 : 0;
    const t = setTimeout(() => {
      load();
    }, delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, clientId, status]);

  const clients = useMemo(() => {
    const map = new Map<string, { id: string; nome: string; identificador: string }>();
    for (const r of rows) {
      if (r?.cliente?.id && !map.has(r.cliente.id)) {
        map.set(r.cliente.id, {
          id: r.cliente.id,
          nome: r.cliente.nome || "—",
          identificador: r.cliente.identificador || "—",
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.nome.localeCompare(b.nome, "pt-BR")
    );
  }, [rows]);

  const selectedClient = useMemo(() => {
    if (!clientId || clientId === "ALL") return null;
    return clients.find((c) => c.id === clientId) || null;
  }, [clients, clientId]);

  useEffect(() => {
    if (!lancOpen) return;
    const q = lancClienteQ.trim();
    if (lancCliente && q === `${lancCliente.nome} (${lancCliente.identificador})`) {
      setLancClienteHits([]);
      return;
    }
    if (q.length < 2) {
      setLancClienteHits([]);
      return;
    }
    let cancelled = false;
    setLancSearching(true);
    const t = window.setTimeout(async () => {
      try {
        const out = await api<{
          ok: true;
          data?: { clientes?: LancamentoCliente[] };
        }>(`/api/clientes?q=${encodeURIComponent(q)}&limit=20`);
        if (cancelled) return;
        const list = out.data?.clientes || [];
        setLancClienteHits(
          list.map((c) => ({
            id: c.id,
            nome: c.nome,
            identificador: c.identificador,
            cpfCnpj: c.cpfCnpj ?? null,
            telefone: c.telefone ?? null,
          }))
        );
      } catch {
        if (!cancelled) setLancClienteHits([]);
      } finally {
        if (!cancelled) setLancSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [lancOpen, lancClienteQ, lancCliente]);

  async function submitLancamento() {
    if (lancSubmitting) return;
    if (!lancCliente) {
      alert("Selecione o cliente.");
      return;
    }
    const cents = moneyToCentsBR(lancValorStr);
    if (cents <= 0) {
      alert("Informe um valor maior que zero.");
      return;
    }

    const kindLabel =
      lancKind === "MULTA"
        ? "Multa"
        : lancKind === "DIFERENCA"
          ? "Diferença tarifária"
          : "Reembolso";
    const title = `${kindLabel} · ${lancCliente.nome}`;
    const note = lancNote.trim();
    const sourceLabel = `${lancKind}-${lancCliente.identificador}`;

    setLancSubmitting(true);
    try {
      if (lancKind === "REEMBOLSO") {
        await api<{ ok: true }>("/api/dividas", {
          method: "POST",
          body: JSON.stringify({
            title,
            description:
              note ||
              `Reembolso ao cliente ${lancCliente.nome} (${lancCliente.identificador}). Sem vínculo com venda/compra.`,
            creditorName: lancCliente.nome,
            total: (cents / 100).toFixed(2).replace(".", ","),
            dueDate: null,
          }),
        });
      } else {
        await api<{ ok: true }>("/api/dividas-a-receber", {
          method: "POST",
          body: JSON.stringify({
            debtorName: lancCliente.nome,
            debtorDoc: lancCliente.cpfCnpj || null,
            debtorPhone: lancCliente.telefone || null,
            title,
            description:
              note ||
              `${kindLabel} do cliente ${lancCliente.nome} (${lancCliente.identificador}). Sem vínculo com venda/compra.`,
            category: "SERVICO",
            method: "PIX",
            totalCents: cents,
            sourceLabel,
          }),
        });
      }

      setLancOpen(false);
      alert(
        lancKind === "REEMBOLSO"
          ? `Reembolso de ${fmtMoneyBR(cents)} lançado em Dívidas (a pagar).`
          : `${kindLabel} de ${fmtMoneyBR(cents)} lançada em Dívidas a receber.`
      );
    } catch (error: unknown) {
      alert(errorMessage(error, "Falha ao lançar."));
    } finally {
      setLancSubmitting(false);
    }
  }

  const filtered = useMemo(() => {
    const s = (q || "").trim().toLowerCase();

    return rows.filter((r) => {
      // 1) filtro cliente
      if (clientId !== "ALL" && r.cliente?.id !== clientId) return false;

      // 2) filtro status — pendente inclui cancelado com multa em aberto
      if (status === "PENDING") {
        if (r.paymentStatus !== "PENDING" && !saleHasUnpaidCancelFine(r)) return false;
      } else if (status !== "ALL" && r.paymentStatus !== status) {
        return false;
      }

      // 3) busca livre
      if (!s) return true;

      const ced = (r.cedente?.nomeCompleto || "").toLowerCase();
      const cedId = (r.cedente?.identificador || "").toLowerCase();
      const cliente = (r.cliente?.nome || "").toLowerCase();
      const num = (r.numero || "").toLowerCase();
      const loc = (r.locator || "").toLowerCase();
      const card = (r.feeCardLabel || "").toLowerCase();

      return (
        num.includes(s) ||
        cliente.includes(s) ||
        loc.includes(s) ||
        ced.includes(s) ||
        cedId.includes(s) ||
        card.includes(s)
      );
    });
  }, [rows, q, clientId, status]);

  const totals = useMemo(() => {
    let totalGeral = 0;
    let totalPend = 0;
    let totalPago = 0;

    for (const r of filtered) {
      totalGeral += saleHasUnpaidCancelFine(r) ? pendingCentsOfSale(r) : r.totalCents || 0;

      const pend = pendingCentsOfSale(r);
      totalPend += pend;

      if (r.paymentStatus === "PAID") totalPago += r.totalCents || 0;
    }
    return { totalGeral, totalPend, totalPago, count: filtered.length };
  }, [filtered]);

  const bulkRows = filtered.filter((r) => bulkIds.has(r.id) && r.paymentStatus === "PENDING");
  const bulkCents = bulkRows.reduce((a, r) => a + pendingCentsOfSale(r), 0);
  const pendingVisible = filtered.filter((r) => r.paymentStatus === "PENDING");
  const allPendingChecked = pendingVisible.length > 0 && pendingVisible.every((r) => bulkIds.has(r.id));

  function toggleBulk(id: string, on: boolean) {
    setBulkIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function markBulkPaid() {
    if (!bulkRows.length || bulkBusy) return;
    const ok = window.confirm(
      `Marcar ${bulkRows.length} venda(s) como paga(s)?\n\nTotal: ${fmtMoneyBR(bulkCents)}\n${bulkRows
        .map((r) => `• ${r.numero}${r.locator ? ` · ${r.locator}` : ""} · ${fmtMoneyBR(pendingCentsOfSale(r))}`)
        .join("\n")}`
    );
    if (!ok) return;
    setBulkBusy(true);
    try {
      const ids = bulkRows.map((r) => r.id);
      await api<{ ok: true; paidCount: number }>("/api/emails/pix-alerts/confirm", {
        method: "POST",
        body: JSON.stringify({ saleIds: ids, via: "painel" }),
      });
      const idSet = new Set(ids);
      setRows((prev) =>
        prev.map((x) =>
          idSet.has(x.id)
            ? {
                ...x,
                paymentStatus: "PAID",
                receivable: x.receivable
                  ? { ...x.receivable, status: "RECEIVED", receivedCents: x.totalCents, balanceCents: 0 }
                  : x.receivable,
              }
            : x
        )
      );
      setBulkIds(new Set());
    } catch (e) {
      alert(e instanceof Error ? e.message : "Falha ao marcar como pagas.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function togglePago(r: SaleRow) {
    if (updatingId) return;
    const payingCancelFine = saleHasUnpaidCancelFine(r);
    if (r.paymentStatus === "CANCELED" && !payingCancelFine) return;

    const next: "PENDING" | "PAID" = payingCancelFine
      ? "PAID"
      : r.paymentStatus === "PAID"
        ? "PENDING"
        : "PAID";

    setUpdatingId(r.id);
    try {
      const out = await api<{ ok: true; status?: string; cancelFinePaid?: boolean }>(
        "/api/vendas/status",
        {
          method: "PATCH",
          // ✅ mando os dois nomes (status e paymentStatus) pra ser compatível
          body: JSON.stringify({ saleId: r.id, status: next, paymentStatus: next }),
        }
      );

      setRows((prev) =>
        prev.map((x) =>
          x.id === r.id
            ? payingCancelFine || out.cancelFinePaid
              ? {
                  ...x,
                  paymentStatus: "CANCELED",
                  receivable: x.receivable
                    ? {
                        ...x.receivable,
                        status: "RECEIVED",
                        receivedCents: x.cancelFineCents || x.receivable.totalCents,
                        balanceCents: 0,
                      }
                    : x.receivable,
                }
              : {
                  ...x,
                  paymentStatus: next,
                  receivable: x.receivable
                    ? {
                        ...x.receivable,
                        status: next === "PAID" ? "RECEIVED" : "OPEN",
                        receivedCents: next === "PAID" ? x.totalCents : 0,
                        balanceCents: next === "PAID" ? 0 : x.totalCents,
                      }
                    : x.receivable,
                }
            : x
        )
      );
    } catch (error: unknown) {
      alert(errorMessage(error, "Falha ao atualizar status."));
    } finally {
      setUpdatingId(null);
    }
  }

  /**
   * Cancelar localizador:
   * - estorna pontos, CPF permanece queimado
   * - opcional: multa por passageiro (sem bebê)
   * - pago → reembolso = total − multa; pendente → multa fica no localizador
   */
  async function confirmCancelSale() {
    const r = cancelTarget;
    if (!r || cancelSubmitting || updatingId) return;
    if (r.paymentStatus === "CANCELED") return;

    const pax = cancelFinePaxCount(r.passengers);
    const finePerPaxCents = cancelChargeFine ? moneyToCentsBR(cancelFinePerPaxStr) : 0;
    const fineCents = cancelChargeFine
      ? computeCancelFineTotalCents({ perPaxCents: finePerPaxCents, passengers: pax })
      : 0;

    if (cancelChargeFine && fineCents <= 0) {
      alert("Informe o valor da multa por passageiro.");
      return;
    }

    const wasPaid = r.paymentStatus === "PAID";
    const refundCents = wasPaid ? Math.max(0, (r.totalCents || 0) - fineCents) : 0;

    const lines = [
      `Confirmar cancelamento de ${r.numero}?`,
      "",
      "• Pontos voltam ao cedente.",
      "• CPF permanece usado (não regenera).",
      "• Se a comissão do funcionário já foi paga, ela permanece e os pontos voltam numa compra nova.",
    ];
    if (cancelChargeFine) {
      lines.push(
        `• Multa CPF: ${fmtMoneyBR(finePerPaxCents)} × ${fmtInt(pax)} = ${fmtMoneyBR(fineCents)} (não entra no lucro da venda).`
      );
      if (wasPaid) {
        lines.push(`• Reembolso: ${fmtMoneyBR(refundCents)} (total − multa).`);
      } else {
        lines.push("• Fica no Painel de vendas como cancelado + pendente de multa.");
      }
    } else {
      lines.push("• Multa isenta.");
      if (wasPaid) lines.push(`• Reembolso integral: ${fmtMoneyBR(r.totalCents)}.`);
    }

    if (!confirm(lines.join("\n"))) return;

    setCancelSubmitting(true);
    setUpdatingId(r.id);
    try {
      const out = await api<{
        ok: true;
        fineCents?: number;
        refundCents?: number;
        commissionAlreadyPaid?: boolean;
      }>("/api/vendas/cancelar", {
        method: "POST",
        body: JSON.stringify({
          saleId: r.id,
          chargeFine: cancelChargeFine,
          finePerPaxCents: cancelChargeFine ? finePerPaxCents : 0,
        }),
      });

      setRows((prev) =>
        prev.map((x) =>
          x.id === r.id
            ? {
                ...x,
                paymentStatus: "CANCELED",
                cancelFineCents: Math.max(0, out.fineCents || 0),
                receivable: x.receivable
                  ? {
                      ...x.receivable,
                      status:
                        !wasPaid && (out.fineCents || 0) > 0 ? "OPEN" : "CANCELED",
                      totalCents:
                        !wasPaid && (out.fineCents || 0) > 0
                          ? out.fineCents || 0
                          : x.receivable.totalCents,
                      receivedCents: 0,
                      balanceCents:
                        !wasPaid && (out.fineCents || 0) > 0 ? out.fineCents || 0 : 0,
                    }
                  : x.receivable,
              }
            : x
        )
      );

      setCancelTarget(null);
      if (detailsId === r.id) setDetailsId(null);

      const fine = Math.max(0, out.fineCents || 0);
      const refund = Math.max(0, out.refundCents || 0);
      const parts = ["Cancelada."];
      if (fine > 0 && wasPaid) {
        parts.push(`Multa CPF: ${fmtMoneyBR(fine)}`, `Reembolso a pagar: ${fmtMoneyBR(refund)}`);
      } else if (fine > 0) {
        parts.push(`Multa CPF pendente: ${fmtMoneyBR(fine)}`);
      } else if (wasPaid && refund > 0) {
        parts.push(`Reembolso a pagar: ${fmtMoneyBR(refund)}`);
      }
      if (out.commissionAlreadyPaid) {
        parts.push("Comissão já paga do funcionário foi mantida.");
      }
      if (parts.length > 1) alert(parts.join("\n"));
    } catch (error: unknown) {
      alert(errorMessage(error, "Falha ao cancelar venda."));
    } finally {
      setCancelSubmitting(false);
      setUpdatingId(null);
    }
  }

  /** Erro de cadastro: exclui, devolve pontos e regenera CPF. */
  async function revertSale(r: SaleRow) {
    if (updatingId) return;

    const ok1 = confirm(
      `Reverter ${r.numero} (erro de cadastro)?\n\n• Exclui a venda da lista.\n• Devolve os pontos ao cedente.\n• Regenera o CPF/PAX.\n• Remove multa/reembolso do cancelamento, se houver.`
    );
    if (!ok1) return;

    setUpdatingId(r.id);
    try {
      await api<{ ok: true }>("/api/vendas/reverter", {
        method: "POST",
        body: JSON.stringify({ saleId: r.id }),
      });

      setRows((prev) => prev.filter((x) => x.id !== r.id));
      if (detailsId === r.id) setDetailsId(null);
      if (cancelTarget?.id === r.id) setCancelTarget(null);
    } catch (error: unknown) {
      alert(errorMessage(error, "Falha ao reverter venda."));
    } finally {
      setUpdatingId(null);
    }
  }

  function statusBadge(r: SaleRow) {
    if (r.paymentStatus === "PAID")
      return "bg-emerald-50 border-emerald-200/80 text-emerald-800 ring-1 ring-emerald-200/70";
    if (saleHasUnpaidCancelFine(r))
      return "bg-amber-50 border-amber-200/80 text-amber-900 ring-1 ring-amber-200/70";
    if (r.paymentStatus === "CANCELED")
      return "bg-slate-100 border-slate-200/80 text-slate-700 ring-1 ring-slate-200/70";
    return "bg-amber-50 border-amber-200/80 text-amber-900 ring-1 ring-amber-200/70";
  }

  function statusLabel(r: SaleRow) {
    if (r.paymentStatus === "PAID") {
      const paid = Math.max(0, r.totalCents || 0);
      return paid > 0 ? `Pago · ${fmtMoneyBR(paid)}` : "Pago";
    }
    if (saleHasUnpaidCancelFine(r)) return "Cancelado · Pendente de multa";
    if (r.paymentStatus === "CANCELED") {
      const fine = Math.max(0, r.cancelFineCents || 0);
      return fine > 0 ? "Cancelado · Multa quitada" : "Cancelado";
    }
    return "Pendente";
  }

  function chip(active: boolean) {
    return cn(
      "rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm transition",
      active
        ? "border-slate-900 bg-slate-900 text-white shadow-slate-900/20"
        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
    );
  }

  const headerSuffix = selectedClient ? ` • ${selectedClient.nome}` : "";

  // ✅ fechar modal com ESC
  useEffect(() => {
    if (!detailsId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDetailsId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailsId]);

  return (
    <div className="mx-auto max-w-[1800px] space-y-5 pb-8 sm:space-y-6 sm:p-6 sm:pb-10">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 shadow-sm">
            <ShoppingBag className="h-3.5 w-3.5 text-slate-400" strokeWidth={2} aria-hidden />
            Gestão de pontos
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Vendas{headerSuffix}</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
              Filtre por cliente e status para ver pendências e pagamentos.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => load()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-55"
            disabled={loading}
          >
            <RefreshCw className={cn("h-4 w-4 text-slate-500", loading && "animate-spin")} strokeWidth={2} aria-hidden />
            {loading ? "Atualizando..." : "Atualizar"}
          </button>
          <button
            type="button"
            onClick={openPendingTelegramCharge}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-sky-200/90 bg-sky-50 px-4 text-sm font-medium text-sky-900 shadow-sm transition hover:border-sky-300 hover:bg-sky-100"
            title="Mensagem curta de cobrança pendente para colar no Telegram"
          >
            <MessageSquareText className="h-4 w-4 shrink-0 opacity-80" strokeWidth={2} aria-hidden />
            Cobrança Telegram
          </button>
          <Link
            href="/dashboard/vendas/conciliacao-pix"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-emerald-200/90 bg-emerald-50 px-4 text-sm font-medium text-emerald-900 shadow-sm transition hover:border-emerald-300 hover:bg-emerald-100"
            title="Pix do extrato Inter com as vendas que eles pagam, para conferir e dar baixa"
          >
            <Landmark className="h-4 w-4 shrink-0 opacity-80" strokeWidth={2} aria-hidden />
            Conciliar Pix
          </Link>
          <button
            type="button"
            onClick={openLancamentoModal}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-white px-4 text-sm font-medium text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            title="Lançar multa, diferença tarifária ou reembolso para um cliente"
          >
            <Receipt className="h-4 w-4 shrink-0 text-slate-500" strokeWidth={2} aria-hidden />
            Lançar
          </button>
          <Link
            href="/dashboard/vendas/nova"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-md shadow-slate-900/20 transition hover:bg-slate-800"
          >
            <Plus className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
            Nova venda
          </Link>
        </div>
      </div>

      {/* filtros */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-200/40 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:flex-wrap xl:items-end">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className={FIELD_LABEL}>Cliente</span>
            <select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className={cn(CONTROL_SELECT, "min-w-[min(100%,320px)] w-full xl:w-auto")}
            >
              <option value="ALL">Todos os clientes</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} ({c.identificador})
                </option>
              ))}
            </select>
          </div>

          <div className="flex min-w-0 flex-col gap-1.5">
            <span className={FIELD_LABEL}>Status</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={chip(status === "ALL")} onClick={() => setStatus("ALL")}>
                Todos
              </button>
              <button type="button" className={chip(status === "PENDING")} onClick={() => setStatus("PENDING")}>
                Pendentes
              </button>
              <button type="button" className={chip(status === "PAID")} onClick={() => setStatus("PAID")}>
                Pagos
              </button>
              <button type="button" className={chip(status === "CANCELED")} onClick={() => setStatus("CANCELED")}>
                Cancelados
              </button>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-1.5 basis-full lg:basis-[min(100%,32rem)]">
            <span className={FIELD_LABEL}>Busca</span>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                strokeWidth={2}
                aria-hidden
              />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cliente, número, localizador, cedente, cartão..."
                className={CONTROL_INPUT}
              />
            </div>
          </div>

          {(clientId !== "ALL" || status !== "PENDING" || q.trim()) && (
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 xl:self-end"
              onClick={() => {
                setClientId("ALL");
                setStatus("PENDING");
                setQ("");
              }}
            >
              <FilterX className="h-4 w-4 text-slate-500" strokeWidth={2} aria-hidden />
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* resumo */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryStat label="Vendas (filtro)" value={fmtInt(totals.count)} accent="slate" />
        <SummaryStat
          label={selectedClient ? "Total no filtro (cliente)" : "Total no filtro"}
          value={fmtMoneyBR(totals.totalGeral)}
          accent="sky"
        />
        <SummaryStat
          label={selectedClient ? "Total pendente a receber (cliente)" : "Total pendente a receber"}
          value={fmtMoneyBR(totals.totalPend)}
          accent="amber"
        />
        <SummaryStat
          label={selectedClient ? "Total pago (cliente)" : "Total pago"}
          value={fmtMoneyBR(totals.totalPago)}
          accent="emerald"
        />
      </div>

      {bulkRows.length ? (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/95 px-4 py-3 shadow-sm backdrop-blur">
          <div className="text-sm text-emerald-900">
            <b>{bulkRows.length}</b> selecionada(s) · <b>{fmtMoneyBR(bulkCents)}</b>
          </div>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={() => setBulkIds(new Set())}
              className="rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
            >
              Limpar
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void markBulkPaid()}
              className="rounded-xl bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {bulkBusy ? "Salvando…" : `Marcar ${bulkRows.length} como pagas`}
            </button>
          </div>
        </div>
      ) : null}

      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/40">
        <div className="overflow-x-auto">
          <table className="w-full min-w-0 table-fixed text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/95">
              <tr className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="w-[36px] py-3 pl-3 text-left">
                  <input
                    type="checkbox"
                    aria-label="Selecionar todas as pendentes"
                    title="Selecionar todas as pendentes da lista"
                    disabled={!pendingVisible.length}
                    checked={allPendingChecked}
                    onChange={(e) =>
                      setBulkIds(e.target.checked ? new Set(pendingVisible.map((r) => r.id)) : new Set())
                    }
                  />
                </th>
                <th className="w-[88px] px-3 py-3 text-left">Data</th>
                <th className="w-[190px] px-3 py-3 text-left">Venda / Cliente</th>
                <th className="w-[140px] px-3 py-3 text-left">Cedente</th>
                <th className="w-[80px] px-3 py-3 text-left">Programa</th>
                <th className="w-[84px] px-3 py-3 text-right">Pontos</th>
                <th className="w-[80px] px-3 py-3 text-right">Milheiro</th>
                <th className="w-[48px] px-3 py-3 text-right">Pax</th>
                <th className="w-[100px] px-3 py-3 text-right">A receber</th>
                <th className="w-[90px] px-3 py-3 text-left">Status</th>
                <th className="w-[76px] px-3 py-3 text-left">Loc</th>
                <th className="w-[116px] px-3 py-3 text-right">Ação</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 && !loading ? (
                <tr>
                  <td colSpan={12} className="px-4 py-0">
                    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 ring-1 ring-slate-200/80">
                        <ShoppingBag className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                      </div>
                      <p className="text-sm font-semibold text-slate-700">Nenhum resultado</p>
                      <p className="max-w-md text-xs leading-relaxed text-slate-500">
                        Ajuste os filtros ou a busca para encontrar vendas.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : null}

              {filtered.map((r) => {
                const pend = pendingCentsOfSale(r);
                const isBusy = updatingId === r.id;

                return (
                  <tr
                    key={r.id}
                    className="cursor-pointer transition hover:bg-sky-50/40"
                    onClick={() => setDetailsId(r.id)}
                    title="Clique para ver detalhes"
                  >
                    <td className="py-3 pl-3" onClick={(e) => e.stopPropagation()}>
                      {r.paymentStatus === "PENDING" ? (
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${r.numero}`}
                          checked={bulkIds.has(r.id)}
                          onChange={(e) => toggleBulk(r.id, e.target.checked)}
                        />
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-slate-700">{fmtDateBR(r.date)}</td>

                    <td className="px-3 py-3">
                      <button
                        type="button"
                        className="font-mono text-[12px] font-semibold text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-sky-500"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailsId(r.id);
                        }}
                      >
                        {r.numero}
                      </button>
                      <div className="mt-0.5 truncate font-semibold text-slate-900" title={r.cliente.nome}>
                        {r.cliente.nome}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">{r.cliente.identificador}</div>
                    </td>

                    <td className="px-3 py-3">
                      {r.cedente?.nomeCompleto ? (
                        <div
                          className="text-[13px] font-medium leading-snug text-slate-800 break-words"
                          title={r.cedente.nomeCompleto}
                        >
                          {r.cedente.nomeCompleto}
                        </div>
                      ) : (
                        <div className="text-slate-400">—</div>
                      )}
                    </td>

                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200/80">
                        {r.program}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-800">{fmtInt(r.points)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                      {fmtMoneyBR(r.milheiroCents)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-700">{fmtInt(r.passengers)}</td>

                    <td
                      className={cn(
                        "px-3 py-3 text-right font-semibold tabular-nums",
                        pend > 0 ? "text-amber-800" : "text-slate-600"
                      )}
                    >
                      {fmtMoneyBR(pend)}
                    </td>

                    <td className="px-3 py-3">
                      <span
                        className={cn(
                          "inline-flex max-w-[16rem] flex-wrap rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                          statusBadge(r)
                        )}
                      >
                        {statusLabel(r)}
                      </span>
                    </td>

                    <td className="px-3 py-3 font-mono text-xs text-slate-600">{r.locator || "—"}</td>

                    <td
                      className="px-3 py-3 text-right align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className={cn(ACTION_STACK, "ml-auto")}>
                        <button
                          type="button"
                          onClick={() => openChargeMessage(r)}
                          className={cn(ACTION_BTN, ACTION_BTN_MSG)}
                          title="Gerar mensagem de cobrança (PIX + valores)"
                        >
                          <MessageSquareText className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={2} aria-hidden />
                          Mensagem
                        </button>

                        {r.paymentStatus !== "CANCELED" ? (
                          <>
                            <button
                              type="button"
                              onClick={() => togglePago(r)}
                              disabled={isBusy}
                              className={cn(
                                ACTION_BTN,
                                r.paymentStatus === "PAID" ? ACTION_BTN_UNPAY : ACTION_BTN_PAY
                              )}
                              title={
                                r.paymentStatus === "PAID"
                                  ? "Marcar como pendente"
                                  : "Marcar como pago"
                              }
                            >
                              <CircleCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
                              {isBusy
                                ? "…"
                                : r.paymentStatus === "PAID"
                                  ? "Pendente"
                                  : "Pago"}
                            </button>

                            <button
                              type="button"
                              onClick={() => openCancelModal(r)}
                              disabled={isBusy}
                              className={cn(ACTION_BTN, ACTION_BTN_CANCEL)}
                              title="Cancelar localizador (estorna pontos; CPF permanece usado)"
                            >
                              <Ban className="h-3.5 w-3.5 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
                              Cancelar
                            </button>

                            <button
                              type="button"
                              onClick={() => revertSale(r)}
                              disabled={isBusy}
                              className={cn(ACTION_BTN, ACTION_BTN_REVERT)}
                              title="Reverter erro de cadastro (exclui, devolve pontos e regenera CPF)"
                            >
                              <Undo2 className="h-3.5 w-3.5 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
                              Reverter
                            </button>
                          </>
                        ) : (
                          <>
                            {saleHasUnpaidCancelFine(r) ? (
                              <button
                                type="button"
                                onClick={() => togglePago(r)}
                                disabled={isBusy}
                                className={cn(ACTION_BTN, ACTION_BTN_PAY)}
                                title="Marcar multa de cancelamento como paga"
                              >
                                <CircleCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
                                {isBusy ? "…" : "Pago"}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => revertSale(r)}
                              disabled={isBusy}
                              className={cn(ACTION_BTN, ACTION_BTN_REVERT)}
                              title="Exclui a venda cancelada e regenera CPF"
                            >
                              <Undo2 className="h-3.5 w-3.5 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
                              Reverter
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {loading ? (
                <tr>
                  <td colSpan={12} className="px-4 py-10 text-center">
                    <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-600">
                      <RefreshCw className="h-4 w-4 animate-spin text-slate-400" strokeWidth={2} aria-hidden />
                      Carregando...
                    </span>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-3 text-xs leading-relaxed text-slate-600">
          <span className="font-semibold text-slate-700">A receber:</span> usa{" "}
          <code className="rounded bg-white px-1 py-0.5 text-[10px] text-slate-700 ring-1 ring-slate-200/80">
            Receivable.balanceCents
          </code>{" "}
          quando existir; caso contrário, o total da venda quando o status for Pendente.
        </div>
      </div>

      <div className="flex justify-center pb-2">
        {nextCursor ? (
          <button
            type="button"
            onClick={() => load({ append: true })}
            className={cn(
              "rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50",
              loadingMore && "pointer-events-none opacity-60"
            )}
            disabled={loadingMore}
          >
            {loadingMore ? (
              <span className="inline-flex items-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden />
                Carregando...
              </span>
            ) : (
              "Carregar mais"
            )}
          </button>
        ) : (
          <div className="rounded-full border border-slate-200/80 bg-slate-50 px-4 py-1.5 text-xs font-medium text-slate-500">
            Fim do histórico
          </div>
        )}
      </div>

      {/* ✅ MODAL DETALHES */}
      {details ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:items-center sm:p-5"
          onMouseDown={() => setDetailsId(null)}
        >
          <div
            className="my-2 flex w-full max-w-5xl max-h-[min(92dvh,960px)] flex-col overflow-hidden rounded-2xl bg-white shadow-xl sm:my-0"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b px-4 py-4 sm:px-6 sm:py-5">
              <div>
                <div className="text-sm font-medium text-slate-500">Detalhes da venda</div>
                <div className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                  {details.numero} • {fmtDateBR(details.date)}
                </div>
                <div className="mt-1 text-sm text-slate-500">
                  Criada em {fmtDateTimeBR(details.createdAt)}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                {isAdmin && details.paymentStatus !== "CANCELED" ? (
                  <button
                    className={cn(
                      "rounded-xl border px-3 py-2.5 text-sm font-medium sm:text-base",
                      canEditDetails
                        ? "hover:bg-slate-50"
                        : "cursor-not-allowed border-slate-200 text-slate-400"
                    )}
                    onClick={() => {
                      if (canEditDetails) setEditingSale((v) => !v);
                    }}
                    disabled={!canEditDetails}
                    title="Ajustar cartão, taxa de embarque, pontos e milheiro (admin)"
                  >
                    {editingSale ? "Ocultar ajuste" : "Ajustar"}
                  </button>
                ) : null}

                <button
                  className="rounded-xl border px-3 py-2.5 text-sm font-medium hover:bg-slate-50 sm:text-base"
                  onClick={() => setDetailsId(null)}
                >
                  Fechar
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:space-y-5 sm:px-6 sm:py-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200/90 bg-slate-50/30 p-4 shadow-sm">
                  <div className="text-sm font-medium text-slate-500">Status</div>
                  <div className="mt-2">
                    <span
                      className={cn(
                        "inline-flex rounded-full border px-2.5 py-1 text-sm",
                        statusBadge(details)
                      )}
                    >
                      {statusLabel(details)}
                    </span>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-slate-50/30 p-4 shadow-sm">
                  <div className="text-sm font-medium text-slate-500">Programa</div>
                  <div className="mt-2 text-base font-semibold text-slate-900">{details.program}</div>
                  <div className="mt-1 text-sm text-slate-600">
                    {fmtInt(details.points)} pts • {fmtInt(details.passengers)} pax
                  </div>
                  <div className="mt-1 text-sm text-slate-600">
                    Milheiro: <span className="font-semibold">{fmtMoneyBR(details.milheiroCents)}</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-slate-50/30 p-4 shadow-sm sm:col-span-2 lg:col-span-1">
                  <div className="text-sm font-medium text-slate-500">Localizador</div>
                  <div className="mt-2 font-mono text-base text-slate-900">{details.locator || "—"}</div>
                </div>
              </div>

              {/* ✅ cartão + taxa (SÓ no modal) */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
                  <div className="text-sm font-medium text-slate-500">Cartão usado</div>
                  <div className="mt-2 text-base text-slate-800">
                    {details.feeCardLabel ? (
                      <span className="font-semibold">{details.feeCardLabel}</span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
                  <div className="text-sm font-medium text-slate-500">Taxa de embarque</div>
                  <div className="mt-2 text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">
                    {feeCentsOfSale(details) === null
                      ? "—"
                      : fmtMoneyBR(feeCentsOfSale(details) || 0)}
                  </div>
                </div>
              </div>

              {editingSale ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-base font-semibold text-slate-900">Ajuste administrativo</div>
                      <div className="mt-0.5 text-sm text-slate-600">
                        Alterações ficam registradas no histórico da venda.
                      </div>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full border bg-white px-2.5 py-1 text-sm",
                        isTodaySaoPaulo(details.createdAt)
                          ? "border-amber-200 text-amber-800"
                          : "border-slate-300 text-slate-700"
                      )}
                    >
                      {isTodaySaoPaulo(details.createdAt) ? "Criada hoje" : "Outro dia"}
                    </span>
                  </div>

                  {!isTodaySaoPaulo(details.createdAt) ? (
                    <p className="mt-3 text-sm leading-relaxed text-amber-900/90">
                      Esta venda não é de hoje: alterar pontos ou milheiro ajusta saldo do cedente e valores do
                      recebível. Confira antes de salvar.
                    </p>
                  ) : null}

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <label className="text-sm font-medium text-slate-700">
                      Cartão usado
                      <select
                        value={editCardSelectValue}
                        onChange={(e) => {
                          const value = e.target.value;
                          if (value === CARD_NONE_VALUE) {
                            setEditFeeCardLabel("");
                            return;
                          }
                          if (value === CARD_MANUAL_VALUE) {
                            if (editCardSelectValue !== CARD_MANUAL_VALUE) setEditFeeCardLabel("");
                            return;
                          }
                          setEditFeeCardLabel(value);
                        }}
                        className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                      >
                        <option value={CARD_NONE_VALUE}>Sem cartão</option>
                        {cardOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                        <option value={CARD_MANUAL_VALUE}>Manual</option>
                      </select>
                      {editCardSelectValue === CARD_MANUAL_VALUE ? (
                        <input
                          value={editFeeCardLabel}
                          onChange={(e) => setEditFeeCardLabel(e.target.value)}
                          className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                          placeholder="Ex: Cartão Inter PJ"
                        />
                      ) : (
                        <div className="mt-1 text-sm text-slate-500">
                          {editFeeCardLabel || "—"}
                        </div>
                      )}
                    </label>

                    <label className="text-sm font-medium text-slate-700">
                      Taxa de embarque
                      <input
                        value={editEmbarqueFee}
                        onChange={(e) => setEditEmbarqueFee(e.target.value)}
                        className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                        inputMode="decimal"
                        placeholder="0,00"
                      />
                      <div className="mt-1 text-sm font-normal text-slate-500">
                        Use 0,00 se o cliente pagou no cartão dele.
                      </div>
                    </label>

                    <label className="text-sm font-medium text-slate-700">
                      Pontos
                      <input
                        value={editPoints}
                        onChange={(e) => setEditPoints(e.target.value)}
                        className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                        inputMode="numeric"
                        placeholder="23.720"
                      />
                    </label>

                    <label className="text-sm font-medium text-slate-700">
                      Milheiro
                      <input
                        value={editMilheiro}
                        onChange={(e) => setEditMilheiro(e.target.value)}
                        className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                        inputMode="decimal"
                        placeholder="28,00"
                      />
                    </label>
                  </div>

                  <label className="mt-4 block text-sm font-medium text-slate-700">
                    Observação
                    <input
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                      placeholder="Motivo do ajuste"
                    />
                  </label>

                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      className="min-h-[44px] rounded-xl border bg-white px-4 py-2.5 text-base font-medium hover:bg-slate-50"
                      onClick={() => {
                        setEditingSale(false);
                        setEditFeeCardLabel(details.feeCardLabel || "");
                        setEditPoints(intInputBR(details.points));
                        setEditMilheiro(moneyInputBR(details.milheiroCents));
                        setEditEmbarqueFee(moneyInputBR(feeCentsOfSale(details) || 0));
                        setEditNote("");
                      }}
                      disabled={savingEdit}
                    >
                      Cancelar
                    </button>
                    <button
                      className={cn(
                        "min-h-[44px] rounded-xl bg-black px-4 py-2.5 text-base font-semibold text-white",
                        savingEdit ? "cursor-not-allowed opacity-60" : "hover:bg-gray-800"
                      )}
                      onClick={() => saveAdminEdit()}
                      disabled={savingEdit}
                    >
                      {savingEdit ? "Salvando..." : "Salvar ajuste"}
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
                  <div className="text-sm font-medium text-slate-500">Cliente</div>
                  <div className="mt-2 text-base font-semibold text-slate-900">{details.cliente.nome}</div>
                  <div className="mt-1 text-sm text-slate-600">{details.cliente.identificador}</div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
                  <div className="text-sm font-medium text-slate-500">Cedente</div>
                  {details.cedente?.nomeCompleto ? (
                    <>
                      <div className="mt-2 text-base font-semibold text-slate-900">{details.cedente.nomeCompleto}</div>
                      <div className="mt-1 text-sm text-slate-600">{details.cedente.identificador}</div>
                    </>
                  ) : (
                    <div className="mt-2 text-base text-slate-400">—</div>
                  )}
                </div>
              </div>

              {isAdmin && details.paymentStatus !== "CANCELED" ? (
                <div className="rounded-2xl border border-sky-200/90 bg-sky-50/40 p-4 sm:p-5">
                  <div className="text-lg font-semibold text-slate-900">Corrigir cliente</div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700 sm:text-[15px]">
                    Use se o cliente foi informado errado na emissão. A comissão de afiliado (se ainda não
                    estiver paga) acompanha o novo cliente. Tudo fica no histórico.
                  </p>

                  <div className="relative mt-4">
                    <label className="block text-sm font-medium text-slate-700">
                      Buscar cliente correto
                      <input
                        value={reassignClienteQ}
                        onChange={(e) => {
                          setReassignClienteQ(e.target.value);
                          setReassignCliente(null);
                        }}
                        className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                        placeholder="Nome, ID ou CPF…"
                        autoComplete="off"
                      />
                    </label>
                    {reassignClienteSearching ? (
                      <div className="mt-1 text-sm text-slate-500">Buscando…</div>
                    ) : null}
                    {reassignCliente ? (
                      <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-sm text-emerald-900">
                        Selecionado: <b>{reassignCliente.nome}</b> ({reassignCliente.identificador})
                      </div>
                    ) : null}
                    {!reassignCliente && reassignClienteHits.length > 0 ? (
                      <div className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                        {reassignClienteHits.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="flex w-full flex-col gap-0.5 px-3 py-2.5 text-left text-sm hover:bg-slate-50"
                            onClick={() => {
                              setReassignCliente(c);
                              setReassignClienteQ(`${c.nome} (${c.identificador})`);
                              setReassignClienteHits([]);
                            }}
                          >
                            <span className="font-medium text-slate-900">{c.nome}</span>
                            <span className="text-xs text-slate-500">
                              {c.identificador}
                              {c.cpfCnpj ? ` · ${c.cpfCnpj}` : ""}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <label className="mt-4 block text-sm font-medium text-slate-700">
                    Motivo (opcional)
                    <input
                      value={reassignClienteNote}
                      onChange={(e) => setReassignClienteNote(e.target.value)}
                      className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                      placeholder="Ex.: Cliente informado errado na venda"
                    />
                  </label>

                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      className={cn(
                        "min-h-[44px] rounded-xl bg-slate-900 px-5 py-2.5 text-base font-semibold text-white",
                        savingReassignCliente ? "cursor-not-allowed opacity-60" : "hover:bg-slate-800"
                      )}
                      disabled={savingReassignCliente}
                      onClick={() => {
                        if (
                          !confirm(
                            "Confirmar correção de cliente? O título a receber e a comissão de afiliado (se pendente) serão atualizados."
                          )
                        )
                          return;
                        void saveReassignCliente();
                      }}
                    >
                      {savingReassignCliente ? "Aplicando…" : "Aplicar correção"}
                    </button>
                  </div>
                </div>
              ) : null}

              {isAdmin && details.paymentStatus !== "CANCELED" ? (
                <div className="rounded-2xl border border-amber-200/90 bg-amber-50/50 p-4 sm:p-5">
                  <div className="text-lg font-semibold text-slate-900">Corrigir cedente</div>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700 sm:text-[15px]">
                    Escolha o cedente certo na lista. A venda fica amarrada à <strong>compra liberada</strong> desse
                    cedente (mesmo programa) — por isso não dá para só trocar o nome sem escolher a compra certa. Tudo
                    fica no histórico.
                  </p>
                  {details.purchase?.numero ? (
                    <div className="mt-2 text-sm text-slate-800">
                      Compra vinculada hoje:{" "}
                      <span className="font-mono font-semibold">{details.purchase.numero}</span>
                    </div>
                  ) : (
                    <div className="mt-2 text-sm text-slate-600">Esta venda não tem compra vinculada no sistema.</div>
                  )}

                  <div className="mt-4 grid gap-4 lg:grid-cols-2">
                    <label className="block text-sm font-medium text-slate-700">
                      Filtrar cedente
                      <input
                        value={reassignCedenteFilter}
                        onChange={(e) => setReassignCedenteFilter(e.target.value)}
                        className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                        placeholder="Nome, identificador ou ID…"
                        autoComplete="off"
                      />
                    </label>

                    <label className="block text-sm font-medium text-slate-700">
                      Cedente correto
                      <select
                        className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                        value={reassignCedenteId}
                        onChange={(e) => {
                          setReassignCedenteId(e.target.value);
                          setReassignPurchaseId("");
                          setReassignPurchaseManual("");
                        }}
                        disabled={loadingReassignCedentes}
                      >
                        <option value="">
                          {loadingReassignCedentes ? "Carregando cedentes…" : "Selecione…"}
                        </option>
                        {reassignCedentesFiltered.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.identificador} — {c.nomeCompleto}
                          </option>
                        ))}
                      </select>
                    </label>

                    {details.purchase ? (
                      <>
                        <label className="block text-sm font-medium text-slate-700 lg:col-span-2">
                          Compra liberada no cedente escolhido ({details.program})
                          <select
                            className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                            value={reassignPurchaseId}
                            onChange={(e) => {
                              setReassignPurchaseId(e.target.value);
                              if (e.target.value) setReassignPurchaseManual("");
                            }}
                            disabled={!reassignCedenteId || loadingReassignPurchases}
                          >
                            <option value="">
                              {!reassignCedenteId
                                ? "Primeiro selecione o cedente"
                                : loadingReassignPurchases
                                  ? "Carregando compras…"
                                  : reassignPurchases.length
                                    ? "Selecione a compra…"
                                    : "Nenhuma compra liberada na lista"}
                            </option>
                            {reassignPurchases.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.numero}
                                {p.ciaAerea ? ` • ${p.ciaAerea}` : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm font-medium text-slate-700 lg:col-span-2">
                          Ou número da compra manualmente (se não aparecer acima)
                          <input
                            value={reassignPurchaseManual}
                            onChange={(e) => {
                              setReassignPurchaseManual(e.target.value);
                              if (e.target.value.trim()) setReassignPurchaseId("");
                            }}
                            className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                            placeholder="Ex.: ID00312"
                            autoComplete="off"
                          />
                        </label>
                      </>
                    ) : null}
                  </div>

                  <label className="mt-4 block text-sm font-medium text-slate-700">
                    Motivo (opcional)
                    <input
                      value={reassignNote}
                      onChange={(e) => setReassignNote(e.target.value)}
                      className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900"
                      placeholder="Ex.: Cedente informado errado na venda"
                    />
                  </label>

                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      className={cn(
                        "min-h-[44px] rounded-xl bg-slate-900 px-5 py-2.5 text-base font-semibold text-white",
                        savingReassign ? "cursor-not-allowed opacity-60" : "hover:bg-slate-800"
                      )}
                      disabled={savingReassign}
                      onClick={() => {
                        if (
                          !confirm(
                            "Confirmar correção de cedente? Os saldos de pontos serão ajustados e a venda será vinculada ao cedente e à compra informados."
                          )
                        )
                          return;
                        void saveReassignCedente();
                      }}
                    >
                      {savingReassign ? "Aplicando…" : "Aplicar correção"}
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <div className="text-sm font-medium text-slate-500">Total</div>
                    <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">
                      {fmtMoneyBR(details.totalCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-sm font-medium text-slate-500">A receber</div>
                    <div
                      className={cn(
                        "mt-1 text-xl font-semibold tabular-nums sm:text-2xl",
                        pendingCentsOfSale(details) > 0 ? "text-amber-700" : "text-slate-800"
                      )}
                    >
                      {fmtMoneyBR(pendingCentsOfSale(details))}
                    </div>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-1">
                    <div className="text-sm font-medium text-slate-500">Recebível</div>
                    {details.receivable ? (
                      <div className="mt-2 space-y-1 text-sm leading-snug text-slate-800 sm:text-base">
                        <div>
                          ID: <span className="font-mono text-[0.95em]">{details.receivable.id}</span>
                        </div>
                        <div>
                          Status: <span className="font-semibold">{details.receivable.status}</span>
                        </div>
                        <div>
                          Total:{" "}
                          <span className="font-semibold tabular-nums">
                            {fmtMoneyBR(details.receivable.totalCents)}
                          </span>
                        </div>
                        <div>
                          Recebido:{" "}
                          <span className="font-semibold tabular-nums">
                            {fmtMoneyBR(details.receivable.receivedCents)}
                          </span>
                        </div>
                        <div>
                          Saldo:{" "}
                          <span className="font-semibold tabular-nums">
                            {fmtMoneyBR(details.receivable.balanceCents)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 text-base text-slate-400">—</div>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-base font-semibold text-slate-900">Histórico de alterações</div>
                  {loadingAudit ? <div className="text-sm text-slate-500">Carregando...</div> : null}
                </div>

                {auditLogs.length ? (
                  <div className="mt-3 space-y-2">
                    {auditLogs.map((log) => (
                      <div key={log.id} className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2.5 sm:px-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
                          <span>
                            {fmtDateTimeBR(log.createdAt)} •{" "}
                            {log.actor?.name || log.actorLogin || "admin"}
                          </span>
                          <span className="font-mono">{log.action}</span>
                        </div>
                        <div className="mt-1.5 text-base text-slate-800">
                          {auditChanges(log).join(" • ")}
                        </div>
                        {log.note ? <div className="mt-1 text-sm text-slate-500">{log.note}</div> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 text-base text-slate-500">
                    {loadingAudit ? "Buscando histórico..." : "Nenhum ajuste registrado."}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 justify-end border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => openChargeMessage(details)}
                  className={cn(ACTION_BTN, ACTION_BTN_MSG, "h-10 px-4 text-sm")}
                  title="Gerar mensagem de cobrança (PIX + valores)"
                >
                  <MessageSquareText className="h-4 w-4 shrink-0 opacity-80" strokeWidth={2} aria-hidden />
                  Mensagem de cobrança
                </button>

                {details.paymentStatus !== "CANCELED" ? (
                  <>
                    <button
                      onClick={() => togglePago(details)}
                      disabled={updatingId === details.id}
                      className={cn(
                        ACTION_BTN,
                        "h-10 px-4 text-sm",
                        details.paymentStatus === "PAID" ? ACTION_BTN_UNPAY : ACTION_BTN_PAY
                      )}
                    >
                      <CircleCheck className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
                      {updatingId === details.id
                        ? "Salvando..."
                        : details.paymentStatus === "PAID"
                        ? "Marcar pendente"
                        : "Marcar pago"}
                    </button>

                    <button
                      onClick={() => openCancelModal(details)}
                      disabled={updatingId === details.id}
                      className={cn(ACTION_BTN, ACTION_BTN_CANCEL, "h-10 px-4 text-sm")}
                    >
                      <Ban className="h-4 w-4 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
                      Cancelar venda
                    </button>

                    <button
                      onClick={() => revertSale(details)}
                      disabled={updatingId === details.id}
                      className={cn(ACTION_BTN, ACTION_BTN_REVERT, "h-10 px-4 text-sm")}
                    >
                      <Undo2 className="h-4 w-4 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
                      Reverter (erro)
                    </button>
                  </>
                ) : (
                  <>
                    {saleHasUnpaidCancelFine(details) ? (
                      <button
                        onClick={() => togglePago(details)}
                        disabled={updatingId === details.id}
                        className={cn(ACTION_BTN, ACTION_BTN_PAY, "h-10 px-4 text-sm")}
                      >
                        <CircleCheck className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden />
                        {updatingId === details.id ? "Salvando..." : "Marcar multa paga"}
                      </button>
                    ) : null}
                    <button
                      onClick={() => revertSale(details)}
                      disabled={updatingId === details.id}
                      className={cn(ACTION_BTN, ACTION_BTN_REVERT, "h-10 px-4 text-sm")}
                    >
                      <Undo2 className="h-4 w-4 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
                      Reverter / excluir
                    </button>
                  </>
                )}
              </div>

              <div className="text-sm text-slate-500">
                Dica: aperta <span className="font-mono">ESC</span> pra fechar.
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {chargeMsgOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          onMouseDown={() => setChargeMsgOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">
                  Mensagem de cobrança
                </div>
                <div className="mt-1 text-xs text-slate-500">{chargeMsgTitle}</div>
              </div>
              <button
                type="button"
                onClick={() => setChargeMsgOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50"
              >
                ✕
              </button>
            </div>

            <div className="mt-4">
              <textarea
                className="min-h-[280px] w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-[13px] leading-relaxed text-slate-800 shadow-sm outline-none focus:border-slate-400"
                value={chargeMsg}
                onChange={(e) => setChargeMsg(e.target.value)}
              />
              <div className="mt-2 text-[11px] text-slate-500">
                {chargeMsgKind === "pending"
                  ? "Lista curta para colar no Telegram, separada por dia: localizador, descrição, valor, subtotal do dia e total."
                  : "Mesma mensagem do final da venda (valores, PIX Vias Aéreas e avisos)."}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setChargeMsgOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => void copyChargeMessage()}
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Copiar mensagem
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cancelTarget ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          onMouseDown={closeCancelModal}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6"
            onMouseDown={(e) => e.stopPropagation()}
          >
            {(() => {
              const r = cancelTarget;
              const pax = cancelFinePaxCount(r.passengers);
              const perPax = cancelChargeFine ? moneyToCentsBR(cancelFinePerPaxStr) : 0;
              const fineTotal = cancelChargeFine
                ? computeCancelFineTotalCents({ perPaxCents: perPax, passengers: pax })
                : 0;
              const wasPaid = r.paymentStatus === "PAID";
              const refund = wasPaid ? Math.max(0, (r.totalCents || 0) - fineTotal) : 0;

              return (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-lg font-bold tracking-tight text-slate-900">
                        Cancelar localizador
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {r.numero}
                        {r.locator ? ` · ${r.locator}` : ""} · {r.cliente.nome}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={closeCancelModal}
                      disabled={cancelSubmitting}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="mt-4 space-y-3 text-sm text-slate-700">
                    <p>
                      Pontos voltam ao cedente. O CPF <b>não</b> regenera (permanece usado).
                      Bebê não entra na multa — só os {fmtInt(pax)}{" "}
                      {pax === 1 ? "passageiro" : "passageiros"} da venda.
                    </p>

                    <div className="grid gap-2">
                      <label
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 ${
                          cancelChargeFine
                            ? "border-slate-900 bg-white ring-1 ring-slate-900/10"
                            : "border-slate-200 bg-slate-50/80"
                        }`}
                      >
                        <input
                          type="radio"
                          name="cancel-fine-vendas"
                          className="mt-1"
                          checked={cancelChargeFine}
                          onChange={() => setCancelChargeFine(true)}
                          disabled={cancelSubmitting}
                        />
                        <span>
                          <span className="font-semibold text-slate-900">Cobrar multa por passageiro</span>
                          <span className="mt-0.5 block text-xs text-slate-500">
                            Fica no localizador, no Painel de vendas. Não entra no lucro.
                          </span>
                        </span>
                      </label>
                      <label
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-3 ${
                          !cancelChargeFine
                            ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600/15"
                            : "border-slate-200 bg-slate-50/80"
                        }`}
                      >
                        <input
                          type="radio"
                          name="cancel-fine-vendas"
                          className="mt-1"
                          checked={!cancelChargeFine}
                          onChange={() => setCancelChargeFine(false)}
                          disabled={cancelSubmitting}
                        />
                        <span>
                          <span className="font-semibold text-slate-900">Isentar multa</span>
                          <span className="mt-0.5 block text-xs text-slate-500">
                            Sem cobrança de CPF. Se a venda estiver paga, reembolso integral.
                          </span>
                        </span>
                      </label>
                    </div>

                    {cancelChargeFine ? (
                      <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Valor por passageiro
                        </label>
                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="text-sm text-slate-500">R$</span>
                          <input
                            className="h-10 w-full rounded-xl border border-slate-200 px-3 text-sm tabular-nums outline-none focus:border-slate-400"
                            value={cancelFinePerPaxStr}
                            onChange={(e) => setCancelFinePerPaxStr(e.target.value)}
                            placeholder="0,00"
                            disabled={cancelSubmitting}
                          />
                        </div>
                        <div className="mt-2 text-xs text-slate-600">
                          Total multa:{" "}
                          <b className="tabular-nums text-slate-900">{fmtMoneyBR(fineTotal)}</b>
                          {" · "}
                          {fmtInt(pax)} × {fmtMoneyBR(perPax)}
                        </div>
                      </div>
                    ) : null}

                    <div className="rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
                      {wasPaid ? (
                        <>
                          Venda <b>paga</b>: reembolso = total − multa →{" "}
                          <b className="tabular-nums text-slate-900">{fmtMoneyBR(refund)}</b>
                          {fineTotal > 0
                            ? " (multa retida nesta venda)."
                            : " (reembolso integral)."}
                        </>
                      ) : (
                        <>
                          Venda <b>pendente</b>: cancelada
                          {fineTotal > 0
                            ? ", com multa pendente no localizador (filtro Pendentes)."
                            : "."}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeCancelModal}
                      disabled={cancelSubmitting}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      onClick={() => void confirmCancelSale()}
                      disabled={cancelSubmitting}
                      className="rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                    >
                      {cancelSubmitting ? "Cancelando…" : "Confirmar cancelamento"}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      ) : null}

      {lancOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          onMouseDown={closeLancamentoModal}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">
                  Lançar para cliente
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Multa, diferença tarifária ou reembolso — só vinculado ao cliente.
                </div>
              </div>
              <button
                type="button"
                onClick={closeLancamentoModal}
                disabled={lancSubmitting}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <div className={FIELD_LABEL}>Tipo</div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {(
                    [
                      ["MULTA", "Multa"],
                      ["DIFERENCA", "Diferença tarifária"],
                      ["REEMBOLSO", "Reembolso"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setLancKind(id)}
                      disabled={lancSubmitting}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                        lancKind === id
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <div className={FIELD_LABEL}>Cliente</div>
                <input
                  className={cn(CONTROL_PLAIN, "mt-1.5")}
                  value={lancClienteQ}
                  onChange={(e) => {
                    setLancClienteQ(e.target.value);
                    setLancCliente(null);
                  }}
                  placeholder="Buscar nome, ID ou CPF…"
                  disabled={lancSubmitting}
                />
                {lancSearching ? (
                  <div className="mt-1 text-[11px] text-slate-500">Buscando…</div>
                ) : null}
                {lancCliente ? (
                  <div className="mt-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900">
                    Selecionado: <b>{lancCliente.nome}</b> ({lancCliente.identificador})
                  </div>
                ) : null}
                {!lancCliente && lancClienteHits.length > 0 ? (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                    {lancClienteHits.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-slate-50"
                        onClick={() => {
                          setLancCliente(c);
                          setLancClienteQ(`${c.nome} (${c.identificador})`);
                          setLancClienteHits([]);
                        }}
                      >
                        <span className="font-medium text-slate-900">{c.nome}</span>
                        <span className="text-[11px] text-slate-500">
                          {c.identificador}
                          {c.cpfCnpj ? ` · ${c.cpfCnpj}` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div>
                <div className={FIELD_LABEL}>Valor</div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="text-sm text-slate-500">R$</span>
                  <input
                    className={CONTROL_PLAIN}
                    value={lancValorStr}
                    onChange={(e) => setLancValorStr(e.target.value)}
                    placeholder="0,00"
                    disabled={lancSubmitting}
                  />
                </div>
              </div>

              <div>
                <div className={FIELD_LABEL}>Observação (opcional)</div>
                <textarea
                  className="mt-1.5 min-h-[72px] w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400"
                  value={lancNote}
                  onChange={(e) => setLancNote(e.target.value)}
                  placeholder="Ex.: taxa de alteração de voo, LOC ABC123…"
                  disabled={lancSubmitting}
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
                {lancKind === "REEMBOLSO" ? (
                  <>
                    Vai para <b>Dívidas a pagar</b> (você deve ao cliente). Sem vínculo com venda ou
                    compra.
                  </>
                ) : (
                  <>
                    Vai para <b>Dívidas a receber</b> (cliente te deve). Sem vínculo com venda ou
                    compra — não entra no lucro da venda.
                  </>
                )}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeLancamentoModal}
                disabled={lancSubmitting}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void submitLancamento()}
                disabled={lancSubmitting}
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {lancSubmitting ? "Salvando…" : "Lançar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
