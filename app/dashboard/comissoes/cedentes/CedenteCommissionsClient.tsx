"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { Banknote, ChevronDown, ChevronRight, Plus, RefreshCw, Search, Split, Trophy, Users, X } from "lucide-react";
import BulkPixModal, { type BulkPixRow } from "./BulkPixModal";
import PixDestinoConfirmModal, { type PixDestinoView } from "@/components/PixDestinoConfirmModal";
import { cn } from "@/lib/cn";

type Status = "PENDING" | "PAID" | "CANCELED" | "";

type CommissionItem = {
  id: string;
  cedenteId: string;
  purchaseId: string | null;
  amountCents: number;
  status: "PENDING" | "PAID" | "CANCELED";
  generatedAt: string;
  paidAt: string | null;
  note: string | null;
  interPixPayments?: {
    status: string;
    interStatus?: string | null;
    codigoSolicitacao?: string | null;
    errorMessage?: string | null;
  }[];

  cedente?: {
    id: string;
    nomeCompleto: string;
    cpf: string;
    identificador: string;
    telefone?: string | null;
    banco?: string | null;
    pixTipo?: string | null;
    chavePix?: string | null;
  } | null;

  purchase?: {
    id: string;
    numero: string;
    status: string;
    totalCents?: number | null;
  } | null;

  generatedBy?: { id: string; name: string; login: string } | null;
  paidBy?: { id: string; name: string; login: string } | null;
  employeeShareCents?: number;
  splitAt?: string | null;
  employeeSharePaidAt?: string | null;
  splitEmployee?: { id: string; name: string; login: string } | null;
  splitBy?: { id: string; name: string; login: string } | null;
};

type TopRecebedor = {
  cedenteId: string | null;
  totalCents: number;
  count: number;
  cedente?: {
    id: string;
    nomeCompleto: string;
    cpf: string;
    identificador: string;
  } | null;
};

type ListResp = {
  total: number;
  take: number;
  skip: number;
  items: CommissionItem[];
  topWindowDays?: number;
  topRecebedores?: TopRecebedor[];
};

const INPUT =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:ring-2 focus:ring-slate-900/10";
const TH =
  "px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";

function fmtMoneyBR(cents: number) {
  const v = (cents || 0) / 100;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDateTimeBR(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR");
}

function statusBadge(
  status: CommissionItem["status"],
  interStatus?: string | null
) {
  if (status === "PENDING" && (interStatus === "AWAITING_APPROVAL" || interStatus === "PROCESSING" || interStatus === "CREATED")) {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
        Aguardando Inter
      </span>
    );
  }
  if (status === "PENDING" && interStatus === "FAILED") {
    return (
      <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800">
        PIX falhou
      </span>
    );
  }
  if (status === "PENDING") {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
        Pendente
      </span>
    );
  }
  if (status === "PAID") {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
        Paga
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
      Cancelada
    </span>
  );
}

function clampInt(v: unknown, min: number, max: number) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export default function CedenteCommissionsClient() {
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [okMsg, setOkMsg] = useState("");
  /** WhatsApp oficial (Meta) configurado: o comprovante vai direto, sem abrir o WhatsApp. */
  const [waApi, setWaApi] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/whatsapp/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => alive && setWaApi(Boolean(j?.enabled)))
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!okMsg) return;
    const t = window.setTimeout(() => setOkMsg(""), 6000);
    return () => window.clearTimeout(t);
  }, [okMsg]);

  const [status, setStatus] = useState<Status>("PENDING");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [take, setTake] = useState(50);
  const [skip, setSkip] = useState(0);
  const [topWindowDays, setTopWindowDays] = useState(30);
  // Ranking: linha aberta mostra tudo que foi pago ao cedente no período.
  const [openPaidCedenteId, setOpenPaidCedenteId] = useState<string | null>(null);
  const [paidDetail, setPaidDetail] = useState<{
    key: string;
    loading: boolean;
    error: string;
    items: CommissionItem[];
  } | null>(null);

  const [data, setData] = useState<ListResp>({
    total: 0,
    take: 50,
    skip: 0,
    items: [],
  });

  const [addOpen, setAddOpen] = useState(false);
  const [cedentes, setCedentes] = useState<
    { id: string; nomeCompleto: string; cpf: string; identificador: string }[]
  >([]);
  const [cedenteQ, setCedenteQ] = useState("");
  const [cedenteId, setCedenteId] = useState("");
  const [amount, setAmount] = useState("");
  const [addNote, setAddNote] = useState("");
  const [pixModal, setPixModal] = useState<{
    id: string;
    amountCents: number;
    destino: PixDestinoView;
    needsPix?: boolean;
    pixError?: string | null;
    share?: "cedente" | "employee";
  } | null>(null);
  const [bulkRows, setBulkRows] = useState<BulkPixRow[] | null>(null);
  const [splitRow, setSplitRow] = useState<CommissionItem | null>(null);
  const [employees, setEmployees] = useState<
    { id: string; name: string; login: string; isActive?: boolean }[]
  >([]);
  const [employeeQ, setEmployeeQ] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [employeeAmount, setEmployeeAmount] = useState("");

  async function load() {
    try {
      setLoading(true);
      setErr("");

      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      params.set("topWindowDays", String(topWindowDays));
      params.set("take", String(clampInt(take, 1, 200)));
      params.set("skip", String(clampInt(skip, 0, 1_000_000)));

      const res = await fetch(`/api/cedente-commissions?${params.toString()}`, {
        cache: "no-store",
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json?.message || "Falha ao carregar.");
        return;
      }

      setData(json);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Erro inesperado.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, from, to, take, skip, topWindowDays]);

  const filteredItems = useMemo(() => {
    const s = (q || "").trim().toLowerCase();
    if (!s) return data.items;

    return data.items.filter((it) => {
      const ced = it.cedente;
      const p = it.purchase;
      const hay = [
        it.id,
        ced?.nomeCompleto,
        ced?.cpf,
        ced?.identificador,
        p?.numero,
        it.note,
        it.splitEmployee?.name,
        it.splitEmployee?.login,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(s);
    });
  }, [data.items, q]);

  // Pendentes que ainda podem sair por PIX (sem PIX em andamento no Inter).
  const payableRows: BulkPixRow[] = useMemo(
    () =>
      filteredItems
        .filter((it) => {
          const inter = it.interPixPayments?.[0]?.status;
          return (
            it.status === "PENDING" &&
            inter !== "AWAITING_APPROVAL" &&
            inter !== "PROCESSING" &&
            inter !== "CREATED"
          );
        })
        .map((it) => ({
          id: it.id,
          nome: it.cedente?.nomeCompleto || "—",
          identificador: it.cedente?.identificador || "",
        })),
    [filteredItems]
  );

  const pageSum = useMemo(() => {
    return filteredItems.reduce((acc, it) => acc + (it.amountCents || 0), 0);
  }, [filteredItems]);

  const topRecebedores = data.topRecebedores || [];

  async function togglePaidDetail(cedenteId: string | null) {
    if (!cedenteId) return;
    if (openPaidCedenteId === cedenteId) {
      setOpenPaidCedenteId(null);
      return;
    }
    setOpenPaidCedenteId(cedenteId);
    const key = `${cedenteId}:${topWindowDays}`;
    if (paidDetail?.key === key && !paidDetail.error) return;
    setPaidDetail({ key, loading: true, error: "", items: [] });
    try {
      const params = new URLSearchParams({
        status: "PAID",
        cedenteId,
        paidSinceDays: String(topWindowDays),
        take: "200",
      });
      const res = await fetch(`/api/cedente-commissions?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Não deu para carregar os pagamentos.");
      const items = (json.data?.items ?? json.items ?? []) as CommissionItem[];
      setPaidDetail({ key, loading: false, error: "", items });
    } catch (e: unknown) {
      setPaidDetail({
        key,
        loading: false,
        error: e instanceof Error ? e.message : "Não deu para carregar os pagamentos.",
        items: [],
      });
    }
  }

  const totalPages = useMemo(() => {
    const t = data?.total || 0;
    const tk = data?.take || take || 50;
    return Math.max(1, Math.ceil(t / tk));
  }, [data.total, data.take, take]);

  const currentPage = useMemo(() => {
    const tk = data?.take || take || 50;
    return Math.floor((data?.skip || 0) / tk) + 1;
  }, [data.skip, data.take, take]);

  function parseBRLToCents(raw: string) {
    const s = String(raw || "")
      .trim()
      .replace(/\s/g, "")
      .replace(/\./g, "")
      .replace(",", ".");
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * 100);
  }

  async function payCommission(id: string, via: "local" | "inter", share: "cedente" | "employee" = "cedente") {
    if (via === "inter") {
      try {
        setLoading(true);
        setErr("");
        const qs = share === "employee" ? "?share=employee" : "";
        const res = await fetch(`/api/cedente-commissions/${id}/pix-destino${qs}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          setErr(json?.error || "Não deu para conferir o PIX.");
          return;
        }
        setPixModal({
          id,
          amountCents: json.amountCents,
          destino: json.destino,
          needsPix: Boolean(json.needsPix),
          pixError: json.pixError || null,
          share,
        });
      } catch (e: unknown) {
        setErr(e instanceof Error ? e.message : "Falha ao conferir PIX.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (share === "employee") {
      if (!window.confirm("Confirmar: marcar a parte do funcionário como paga (sem enviar PIX)?")) return;
      await postPayEmployee(id, "local");
      return;
    }

    const note = window.prompt("Observação (opcional):", "") ?? "";
    if (!window.confirm("Confirmar: marcar a parte do cedente como PAGA (sem enviar PIX)?")) return;
    await postPay(id, "local", note);
  }

  async function deliverReceiptWhatsApp(id: string, waWin?: Window | null) {
    const res = await fetch(`/api/cedente-commissions/${id}/comprovante`, {
      cache: "no-store",
      credentials: "include",
    });
    const meta = await res.json().catch(() => ({}));
    if (!res.ok || !meta?.ok) {
      waWin?.close();
      throw new Error(meta?.error || "Não deu para gerar o comprovante.");
    }

    // WhatsApp oficial: manda direto do número da empresa.
    if (meta.apiEnabled && meta.hasWhatsapp) {
      const sent = await fetch(`/api/cedente-commissions/${id}/whatsapp`, { method: "POST", credentials: "include" })
        .then((r) => r.json())
        .catch(() => ({ ok: false, error: "Falha de rede." }));
      if (sent?.ok) {
        waWin?.close();
        setOkMsg("Comprovante enviado pelo WhatsApp da empresa.");
        return;
      }
      setErr(`O WhatsApp oficial não enviou (${sent?.error || "erro"}). Abrindo o WhatsApp para enviar à mão.`);
    }

    const message = String(meta.message || "");
    if (message) {
      try {
        await navigator.clipboard.writeText(message);
      } catch {
        /* se o WhatsApp abrir, a mensagem já vai na URL */
      }
    }

    if (meta.whatsappUrl) {
      if (waWin && !waWin.closed) waWin.location.href = String(meta.whatsappUrl);
      else window.open(String(meta.whatsappUrl), "_blank", "noopener,noreferrer");
    } else {
      waWin?.close();
      alert("Comprovante copiado. Cadastre o WhatsApp do cedente para enviar direto.");
    }
  }

  async function postPay(id: string, via: "local" | "inter", note = "") {
    try {
      setLoading(true);
      setErr("");
      const res = await fetch(`/api/cedente-commissions/${id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note, via }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json?.error || json?.detail || json?.message || "Falha ao pagar comissão.");
        return;
      }
      setPixModal(null);
      await load();
      if (via === "inter") {
        // Com o WhatsApp oficial não precisa abrir aba nenhuma.
        const waWin = waApi ? null : window.open("about:blank", "_blank");
        try {
          await deliverReceiptWhatsApp(id, waWin);
        } catch (e: unknown) {
          waWin?.close();
          setErr(e instanceof Error ? e.message : "PIX enviado, mas o comprovante falhou.");
        }
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Erro inesperado ao pagar.");
    } finally {
      setLoading(false);
    }
  }

  async function postPayEmployee(id: string, via: "local" | "inter") {
    try {
      setLoading(true);
      setErr("");
      const res = await fetch(`/api/cedente-commissions/${id}/pay-employee`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ via }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setErr(json?.error || json?.message || "Falha ao pagar a parte do funcionário.");
        return;
      }
      setPixModal(null);
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Erro ao pagar a parte do funcionário.");
    } finally {
      setLoading(false);
    }
  }

  async function openSplit(row: CommissionItem) {
    setSplitRow(row);
    setEmployeeQ("");
    setEmployeeId("");
    setEmployeeAmount("");
    setErr("");
    try {
      const res = await fetch("/api/funcionarios", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      const rows = Array.isArray(json?.data) ? json.data : [];
      setEmployees(
        rows.filter((u: { isActive?: boolean; role?: string }) => u.isActive !== false)
      );
    } catch {
      setErr("Não deu para carregar os funcionários.");
    }
  }

  async function saveSplit() {
    if (!splitRow || !employeeId) {
      setErr("Escolha o funcionário.");
      return;
    }
    const empCents = parseBRLToCents(employeeAmount);
    if (empCents <= 0 || empCents >= splitRow.amountCents) {
      setErr("A parte do funcionário tem que ser maior que zero e menor que o valor gerado.");
      return;
    }
    try {
      setLoading(true);
      setErr("");
      const res = await fetch(`/api/cedente-commissions/${splitRow.id}/split`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeUserId: employeeId, employeeShareCents: empCents }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setErr(json?.error || json?.message || "Falha ao dividir.");
        return;
      }
      setSplitRow(null);
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Erro ao dividir.");
    } finally {
      setLoading(false);
    }
  }

  async function cancelCommission(id: string) {
    const note = window.prompt("Motivo/observação (opcional):", "") ?? "";
    if (!window.confirm("Confirmar: cancelar esta comissão?")) return;

    try {
      setLoading(true);
      setErr("");
      const res = await fetch(`/api/cedente-commissions/${id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json?.message || "Falha ao cancelar comissão.");
        return;
      }
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Erro inesperado ao cancelar.");
    } finally {
      setLoading(false);
    }
  }

  function resetPaging() {
    setSkip(0);
  }

  const employeeHits = useMemo(() => {
    const s = employeeQ.trim().toLowerCase();
    const rows = s
      ? employees.filter((u) =>
          [u.name, u.login].join(" ").toLowerCase().includes(s)
        )
      : employees;
    return rows.slice(0, 12);
  }, [employees, employeeQ]);

  const cedenteHits = useMemo(() => {
    const s = cedenteQ.trim().toLowerCase();
    const rows = s
      ? cedentes.filter((c) =>
          [c.nomeCompleto, c.cpf, c.identificador].join(" ").toLowerCase().includes(s)
        )
      : cedentes;
    return rows.slice(0, 12);
  }, [cedentes, cedenteQ]);

  async function openAdd() {
    setAddOpen(true);
    setErr("");
    setCedenteQ("");
    setCedenteId("");
    setAmount("");
    setAddNote("");
    try {
      const res = await fetch("/api/cedentes/lite", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) setCedentes(json.rows || []);
    } catch {
      setErr("Não deu para carregar a lista de cedentes.");
    }
  }

  async function saveAdd() {
    if (!cedenteId) {
      setErr("Selecione o cedente.");
      return;
    }
    try {
      setLoading(true);
      setErr("");
      const res = await fetch("/api/cedente-commissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cedenteId, amount, note: addNote }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        setErr(json?.error || json?.message || "Falha ao criar pagamento.");
        return;
      }
      setAddOpen(false);
      setStatus("PENDING");
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Erro ao criar pagamento.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Lucros & Comissões
            </div>
            <h1 className="mt-0.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Comissões · Cedentes
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              Marque como pago, envie PIX pelo Inter, divida com funcionário (o valor gerado fica na lista) ou lance um pagamento avulso.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
              onClick={() => void openAdd()}
              disabled={loading}
            >
              <Plus className="h-4 w-4" />
              Adicionar pagamento
            </button>
            <button
              type="button"
              className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-50"
              onClick={() => {
                setStatus("PENDING");
                setFrom("");
                setTo("");
                setQ("");
                setTake(50);
                setSkip(0);
              }}
              disabled={loading}
            >
              Limpar filtros
            </button>
            <button
              type="button"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50"
              onClick={() => void load()}
              disabled={loading}
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              {loading ? "Atualizando..." : "Atualizar"}
            </button>
          </div>
        </div>
      </div>

      {okMsg ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{okMsg}</div>
      ) : null}
      {err ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{err}</div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-200/40">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-slate-500 to-slate-700 text-white">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                No filtro
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">{data.total}</div>
              <div className="text-xs text-slate-500">comissões no backend</div>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-200/40">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white">
              <Banknote className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Soma desta lista
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">{fmtMoneyBR(pageSum)}</div>
              <div className="text-xs text-slate-500">página / busca local</div>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-200/40">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Nesta página
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                {filteredItems.length}
              </div>
              <div className="text-xs text-slate-500">linhas visíveis</div>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm shadow-slate-200/40">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "PENDING" as Status, label: "Pendentes" },
              { id: "PAID" as Status, label: "Pagas" },
              { id: "CANCELED" as Status, label: "Canceladas" },
              { id: "" as Status, label: "Todas" },
            ]
          ).map((opt) => (
            <button
              key={opt.id || "all"}
              type="button"
              onClick={() => {
                setStatus(opt.id);
                resetPaging();
              }}
              className={cn(
                "h-9 rounded-full px-3 text-xs font-semibold transition",
                status === opt.id
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-12 md:items-end">
          <div className="md:col-span-5">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Buscar
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className={cn(INPUT, "pl-9")}
                placeholder="Nome, CPF, ID ou nº da compra"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">De</label>
            <input
              type="date"
              className={cn(INPUT, "mt-1")}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                resetPaging();
              }}
            />
          </div>
          <div className="md:col-span-2">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Até</label>
            <input
              type="date"
              className={cn(INPUT, "mt-1")}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                resetPaging();
              }}
            />
          </div>
          <div className="md:col-span-3">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Por página
            </label>
            <select
              className={cn(INPUT, "mt-1")}
              value={take}
              onChange={(e) => {
                setTake(Number(e.target.value));
                resetPaging();
              }}
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
            </select>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/40">
        {payableRows.length ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <p className="text-sm text-slate-600">
              <span className="font-semibold text-slate-900">{payableRows.length}</span> pendente(s) prontas para PIX
              nesta lista
            </p>
            <button
              type="button"
              onClick={() => setBulkRows(payableRows)}
              disabled={loading}
              className="h-9 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
              title="Confere a chave PIX de todos e paga os selecionados pelo Banco Inter"
            >
              Checar PIX e pagar todos
            </button>
          </div>
        ) : null}
        <p className="text-[11px] text-slate-500 lg:hidden">
          Deslize a tabela para o lado para ver todas as colunas.
        </p>
        <div className="overflow-x-auto">
          <table className="min-w-[1080px] w-full text-sm">
            <thead className="bg-slate-50/90">
              <tr>
                <th className={TH}>Status</th>
                <th className={TH}>Cedente</th>
                <th className={TH}>Compra</th>
                <th className={TH}>Valor</th>
                <th className={TH}>Gerada em</th>
                <th className={TH}>Paga em</th>
                <th className={TH}>Obs.</th>
                <th className={cn(TH, "text-right")}>Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && data.items.length === 0 ? (
                <tr>
                  <td className="px-4 py-12 text-center text-slate-500" colSpan={8}>
                    Carregando comissões…
                  </td>
                </tr>
              ) : null}

              {!loading && filteredItems.length === 0 ? (
                <tr>
                  <td className="px-4 py-12 text-center text-slate-500" colSpan={8}>
                    Nenhuma comissão encontrada.
                  </td>
                </tr>
              ) : null}

              {filteredItems.map((it) => (
                <tr key={it.id} className="align-top hover:bg-slate-50/70">
                  <td className="px-4 py-3.5">{statusBadge(it.status, it.interPixPayments?.[0]?.status)}</td>
                  <td className="px-4 py-3.5">
                    <div className="font-semibold text-slate-900">{it.cedente?.nomeCompleto || "—"}</div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {it.cedente?.identificador ? `${it.cedente.identificador} · ` : ""}
                      {it.cedente?.cpf || ""}
                    </div>
                    {it.cedente?.chavePix ? (
                      <div className="mt-1 text-[11px] text-slate-500">
                        PIX {it.cedente.pixTipo}: {it.cedente.chavePix}
                        {it.cedente.banco ? ` · ${it.cedente.banco}` : ""}
                      </div>
                    ) : (
                      <div className="mt-1 text-[11px] text-amber-700">Sem chave PIX — dá para cadastrar no envio</div>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-medium text-slate-900">{it.purchase?.numero || "—"}</div>
                    {it.purchase?.status ? (
                      <div className="text-xs text-slate-400">{it.purchase.status}</div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5 font-semibold tabular-nums text-slate-900">
                    {fmtMoneyBR(it.amountCents)}
                    {it.employeeShareCents && it.employeeShareCents > 0 ? (
                      <div className="mt-1 space-y-0.5 text-[11px] font-medium leading-snug">
                        <div className="text-slate-600">
                          Cedente {fmtMoneyBR(it.amountCents - it.employeeShareCents)}
                        </div>
                        <div className="text-violet-800">
                          Func. {fmtMoneyBR(it.employeeShareCents)}
                          {it.splitEmployee?.name ? ` · ${it.splitEmployee.name}` : ""}
                          {it.employeeSharePaidAt ? " · pago" : " · pendente"}
                        </div>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-slate-600">
                    {fmtDateTimeBR(it.generatedAt)}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-slate-600">{fmtDateTimeBR(it.paidAt)}</td>
                  <td className="px-4 py-3.5">
                    <div className="max-w-[240px] truncate text-slate-600" title={it.note || ""}>
                      {it.note || "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {it.status === "PENDING" && !(it.employeeShareCents && it.employeeShareCents > 0) ? (
                        <button
                          type="button"
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
                          onClick={() => void openSplit(it)}
                          disabled={loading}
                          title="Dividir o valor gerado entre cedente e funcionário"
                        >
                          <Split className="h-3.5 w-3.5" />
                          Dividir
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="h-8 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                        onClick={() => void payCommission(it.id, "local")}
                        disabled={loading || it.status !== "PENDING"}
                        title="Marcar a parte do cedente como paga sem enviar PIX"
                      >
                        Marcar pago
                      </button>
                      <button
                        type="button"
                        className="h-8 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                        onClick={() => void payCommission(it.id, "inter")}
                        disabled={
                          loading ||
                          it.status !== "PENDING" ||
                          it.interPixPayments?.[0]?.status === "AWAITING_APPROVAL" ||
                          it.interPixPayments?.[0]?.status === "PROCESSING" ||
                          it.interPixPayments?.[0]?.status === "CREATED"
                        }
                        title="Enviar PIX do cedente pelo Banco Inter"
                      >
                        Enviar PIX
                      </button>
                      {it.employeeShareCents && it.employeeShareCents > 0 && !it.employeeSharePaidAt ? (
                        <button
                          type="button"
                          className="h-8 rounded-xl bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-40"
                          onClick={() => void payCommission(it.id, "inter", "employee")}
                          disabled={
                            loading ||
                            it.status === "CANCELED" ||
                            it.interPixPayments?.[0]?.status === "AWAITING_APPROVAL" ||
                            it.interPixPayments?.[0]?.status === "PROCESSING" ||
                            it.interPixPayments?.[0]?.status === "CREATED"
                          }
                          title="Enviar PIX da parte do funcionário"
                        >
                          PIX funcionário
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="h-8 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                        onClick={() => void deliverReceiptWhatsApp(it.id).catch((e) => setErr(e instanceof Error ? e.message : "Falha no comprovante."))}
                        disabled={loading || it.status === "CANCELED"}
                        title={waApi ? "Enviar o comprovante pelo WhatsApp da empresa" : "Abrir o comprovante no WhatsApp do cedente"}
                      >
                        Comprovante
                      </button>
                      <button
                        type="button"
                        className="h-8 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-40"
                        onClick={() => void cancelCommission(it.id)}
                        disabled={loading || it.status !== "PENDING"}
                        title={
                          it.status !== "PENDING"
                            ? "Somente pendente pode ser cancelada"
                            : "Cancelar"
                        }
                      >
                        Cancelar
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm">
          <div className="text-slate-500">
            Página <span className="font-semibold text-slate-900">{currentPage}</span> de{" "}
            <span className="font-semibold text-slate-900">{totalPages}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="h-9 rounded-xl border border-slate-200 px-3 text-sm font-medium hover:bg-slate-50 disabled:opacity-40"
              disabled={loading || skip <= 0}
              onClick={() => setSkip(Math.max(0, skip - take))}
            >
              Anterior
            </button>
            <button
              type="button"
              className="h-9 rounded-xl border border-slate-200 px-3 text-sm font-medium hover:bg-slate-50 disabled:opacity-40"
              disabled={loading || skip + take >= (data.total || 0)}
              onClick={() => setSkip(skip + take)}
            >
              Próxima
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-200/40">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Quem mais recebeu dinheiro</h2>
            <p className="text-sm text-slate-500">Comissões pagas por cedente no período.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[30, 60, 90, 180, 365].map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => {
                  setTopWindowDays(days);
                  setOpenPaidCedenteId(null);
                }}
                className={cn(
                  "h-9 rounded-full px-3 text-xs font-semibold transition",
                  topWindowDays === days
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                {days === 365 ? "1 ano" : `${days} dias`}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50/90">
              <tr>
                <th className={TH}>#</th>
                <th className={TH}>Cedente</th>
                <th className={TH}>ID</th>
                <th className={TH}>CPF</th>
                <th className={TH}>Qtd. pagas</th>
                <th className={TH}>Total recebido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topRecebedores.length === 0 ? (
                <tr>
                  <td className="px-4 py-10 text-center text-slate-500" colSpan={6}>
                    Nenhuma comissão paga neste período.
                  </td>
                </tr>
              ) : (
                topRecebedores.map((item, idx) => {
                  const isOpen = Boolean(item.cedenteId) && openPaidCedenteId === item.cedenteId;
                  const detail =
                    isOpen && paidDetail?.key === `${item.cedenteId}:${topWindowDays}` ? paidDetail : null;
                  return (
                  <Fragment key={item.cedenteId || `sem-cedente-${item.totalCents}`}>
                  <tr
                    onClick={() => void togglePaidDetail(item.cedenteId)}
                    className={cn(
                      "cursor-pointer hover:bg-slate-50/70",
                      isOpen && "bg-slate-50"
                    )}
                    title="Ver tudo que foi pago"
                  >
                    <td className="px-4 py-3 text-xs font-semibold text-slate-400">{idx + 1}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <span className="inline-flex items-center gap-1.5">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
                        )}
                        {item.cedente?.nomeCompleto || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{item.cedente?.identificador || "—"}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">{item.cedente?.cpf || "—"}</td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">{item.count}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-slate-900">
                      {fmtMoneyBR(item.totalCents)}
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="bg-slate-50">
                      <td colSpan={6} className="px-4 pb-4 pt-1">
                        <PaidList detail={detail} />
                      </td>
                    </tr>
                  ) : null}
                  </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {bulkRows ? (
        <BulkPixModal rows={bulkRows} waApi={waApi} onClose={() => setBulkRows(null)} onDone={() => void load()} />
      ) : null}

      {pixModal ? (
        <PixDestinoConfirmModal
          title={
            pixModal.share === "employee"
              ? "Enviar PIX ao funcionário"
              : "Enviar PIX ao cedente"
          }
          amountCents={pixModal.amountCents}
          destino={pixModal.destino}
          busy={loading}
          editable={pixModal.share !== "employee"}
          needsPix={pixModal.needsPix}
          pixError={pixModal.pixError}
          onCancel={() => setPixModal(null)}
          onConfirm={() =>
            void (pixModal.share === "employee"
              ? postPayEmployee(pixModal.id, "inter")
              : postPay(pixModal.id, "inter"))
          }
          onSavePix={async (pixTipo, pixKey) => {
            const res = await fetch(`/api/cedente-commissions/${pixModal.id}/pix`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ pixTipo, chavePix: pixKey }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json?.ok) {
              throw new Error(json?.error || "Não deu para gravar a chave PIX.");
            }
            setPixModal((m) =>
              m
                ? {
                    ...m,
                    destino: json.destino,
                    needsPix: Boolean(json.needsPix),
                    pixError: json.pixError || null,
                  }
                : m
            );
            await load();
          }}
        />
      ) : null}

      {splitRow ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Dividir PIX</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Valor gerado {fmtMoneyBR(splitRow.amountCents)} ·{" "}
                  {splitRow.cedente?.nomeCompleto || "cedente"}. A lista continua com o total e o rastro da divisão.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
                onClick={() => setSplitRow(null)}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Funcionário
            </label>
            <input
              className={cn(INPUT, "mt-1")}
              placeholder="Buscar nome ou login"
              value={employeeQ}
              onChange={(e) => setEmployeeQ(e.target.value)}
            />
            <div className="mt-2 max-h-44 overflow-y-auto rounded-xl border border-slate-200">
              {employeeHits.length === 0 ? (
                <div className="px-3 py-6 text-center text-sm text-slate-500">Nenhum funcionário.</div>
              ) : (
                employeeHits.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setEmployeeId(u.id);
                      setEmployeeQ(`${u.name} · ${u.login}`);
                    }}
                    className={cn(
                      "flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-slate-50",
                      employeeId === u.id ? "bg-violet-50" : "bg-white"
                    )}
                  >
                    <span className="font-semibold text-slate-900">{u.name}</span>
                    <span className="text-xs text-slate-500">{u.login}</span>
                  </button>
                ))
              )}
            </div>

            <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Valor para o funcionário (R$)
            </label>
            <input
              className={cn(INPUT, "mt-1")}
              placeholder="40,00"
              value={employeeAmount}
              onChange={(e) => setEmployeeAmount(e.target.value)}
              inputMode="decimal"
            />
            <div className="mt-2 text-sm text-slate-600">
              Cedente fica com{" "}
              <span className="font-semibold text-slate-900">
                {fmtMoneyBR(
                  Math.max(0, splitRow.amountCents - parseBRLToCents(employeeAmount))
                )}
              </span>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                onClick={() => setSplitRow(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="h-10 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-amber-950 hover:bg-amber-400 disabled:opacity-50"
                onClick={() => void saveSplit()}
                disabled={loading || !employeeId || !employeeAmount.trim()}
              >
                Confirmar divisão
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {addOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Adicionar pagamento</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Lança um valor para o cedente. Depois você marca como pago ou envia o PIX.
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-700"
                onClick={() => setAddOpen(false)}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Cedente
            </label>
            <input
              className={cn(INPUT, "mt-1")}
              placeholder="Buscar nome, CPF ou ID"
              value={cedenteQ}
              onChange={(e) => setCedenteQ(e.target.value)}
            />
            <div className="mt-2 max-h-44 overflow-y-auto rounded-xl border border-slate-200">
              {cedenteHits.length === 0 ? (
                <div className="px-3 py-6 text-center text-sm text-slate-500">Nenhum cedente.</div>
              ) : (
                cedenteHits.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setCedenteId(c.id);
                      setCedenteQ(`${c.identificador} · ${c.nomeCompleto}`);
                    }}
                    className={cn(
                      "flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-slate-50",
                      cedenteId === c.id ? "bg-emerald-50" : "bg-white"
                    )}
                  >
                    <span className="font-semibold text-slate-900">{c.nomeCompleto}</span>
                    <span className="text-xs text-slate-500">
                      {c.identificador} · {c.cpf}
                    </span>
                  </button>
                ))
              )}
            </div>

            <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Valor (R$)
            </label>
            <input
              className={cn(INPUT, "mt-1")}
              placeholder="80,00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
            />

            <label className="mt-4 block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Observação
            </label>
            <input
              className={cn(INPUT, "mt-1")}
              placeholder="Opcional"
              value={addNote}
              onChange={(e) => setAddNote(e.target.value)}
            />

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                onClick={() => setAddOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="h-10 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                onClick={() => void saveAdd()}
                disabled={loading || !cedenteId || !amount.trim()}
              >
                Lançar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PaidList({
  detail,
}: {
  detail: { loading: boolean; error: string; items: CommissionItem[] } | null;
}) {
  if (!detail || detail.loading) {
    return <div className="rounded-xl bg-white px-4 py-6 text-center text-sm text-slate-500">Carregando pagamentos…</div>;
  }
  if (detail.error) {
    return <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{detail.error}</div>;
  }
  if (!detail.items.length) {
    return <div className="rounded-xl bg-white px-4 py-6 text-center text-sm text-slate-500">Nenhum pagamento no período.</div>;
  }
  const total = detail.items.reduce((a, it) => a + (it.amountCents || 0), 0);
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="min-w-full text-xs">
        <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Pago em</th>
            <th className="px-3 py-2 text-left font-semibold">Valor</th>
            <th className="px-3 py-2 text-left font-semibold">Origem</th>
            <th className="px-3 py-2 text-left font-semibold">Gerada em</th>
            <th className="px-3 py-2 text-left font-semibold">Pago por</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {detail.items.map((it) => (
            <tr key={it.id}>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">{fmtDateTimeBR(it.paidAt)}</td>
              <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums text-slate-900">
                {fmtMoneyBR(it.amountCents)}
              </td>
              <td className="px-3 py-2 text-slate-600">
                {it.purchase?.numero ? `Compra ${it.purchase.numero}` : it.note || "—"}
              </td>
              <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-500">{fmtDateTimeBR(it.generatedAt)}</td>
              <td className="px-3 py-2 text-slate-600">{it.paidBy?.name || "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-slate-50">
            <td className="px-3 py-2 text-[11px] font-semibold text-slate-500">
              {detail.items.length} pagamento{detail.items.length === 1 ? "" : "s"}
            </td>
            <td className="px-3 py-2 font-bold tabular-nums text-slate-900" colSpan={4}>
              {fmtMoneyBR(total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
