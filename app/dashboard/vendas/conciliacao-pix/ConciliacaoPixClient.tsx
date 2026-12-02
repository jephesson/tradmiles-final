"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  CircleHelp,
  Landmark,
  Loader2,
  RefreshCw,
  Sparkles,
  UserRound,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { PixMatchResult, PixMatchSale } from "@/lib/pix/types";

type Status = "conciliado" | "ja_baixado" | "pronto" | "duvida" | "interno";

type Row = {
  id: string;
  occurredAt: string;
  amountCents: number;
  payerName: string | null;
  description: string;
  status: Status;
  conciliatedNumeros: string[] | null;
  match: PixMatchResult | null;
};

type PendingSale = Omit<PixMatchSale, "amountDiffCents" | "reason">;

type Api = {
  ok: boolean;
  configured?: boolean;
  error?: string;
  rows?: Row[];
  pending?: PendingSale[];
};

type AiState = { loading: boolean; error?: string | null; done?: boolean };

const STATUS_META: Record<Status, { label: string; cls: string }> = {
  pronto: { label: "Pronto para confirmar", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  duvida: { label: "Conferir", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  conciliado: { label: "Baixado por este Pix", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
  ja_baixado: { label: "Já estava baixado", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
  interno: { label: "Funcionário / interno", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
};

const DAY_OPTIONS = [1, 3, 7, 14];

function money(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function when(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Recife",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function dayBR(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Recife", day: "2-digit", month: "2-digit" });
}

function needsLook(s: Status) {
  return s === "pronto" || s === "duvida";
}

/** Sugestão boa o bastante para já vir marcada. */
function preChecked(match: PixMatchResult | null, status: Status) {
  if (!match || !match.suggestedSales.length) return [];
  if (status === "pronto") return match.suggestedSales.map((s) => s.saleId);
  if (match.aiReason && match.confidence === "alta") return match.suggestedSales.map((s) => s.saleId);
  return [];
}

export default function ConciliacaoPixClient() {
  const [days, setDays] = useState(3);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [pending, setPending] = useState<PendingSale[]>([]);
  const [view, setView] = useState<"conferir" | "todos">("conferir");
  const [checked, setChecked] = useState<Record<string, string[]>>({});
  const [pickedCliente, setPickedCliente] = useState<Record<string, string>>({});
  const [ai, setAi] = useState<Record<string, AiState>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const autoAiRan = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/pix/conciliacao?days=${days}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as Api | null;
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Não foi possível ler o extrato.");
      setConfigured(json.configured !== false);
      const list = json.rows || [];
      setRows(list);
      setPending(json.pending || []);
      setChecked(() => {
        const next: Record<string, string[]> = {};
        for (const r of list) next[r.id] = preChecked(r.match, r.status);
        return next;
      });
      setPickedCliente({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar.");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { pronto: 0, duvida: 0, conciliado: 0, ja_baixado: 0, interno: 0 };
    for (const r of rows) c[r.status] += 1;
    return c;
  }, [rows]);

  const visible = useMemo(
    () => (view === "conferir" ? rows.filter((r) => needsLook(r.status)) : rows),
    [rows, view]
  );

  /** Vendas já marcadas em outros Pix desta tela (não deixar marcar a mesma venda duas vezes). */
  const takenBy = useMemo(() => {
    const m = new Map<string, string>();
    for (const [pixId, ids] of Object.entries(checked)) for (const id of ids) m.set(id, pixId);
    return m;
  }, [checked]);

  const askAi = useCallback(
    async (row: Row) => {
      setAi((p) => ({ ...p, [row.id]: { loading: true } }));
      const exclude = [...takenBy.entries()].filter(([, pixId]) => pixId !== row.id).map(([id]) => id);
      try {
        const res = await fetch("/api/pix/conciliacao", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pixId: row.id, excludeSaleIds: exclude }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) throw new Error(json?.error || "A IA não respondeu.");
        const match = json.match as PixMatchResult;
        const status = json.status as Status;
        setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, match, status } : r)));
        setChecked((p) => ({ ...p, [row.id]: preChecked(match, status) }));
        setPickedCliente((p) => {
          const next = { ...p };
          delete next[row.id];
          return next;
        });
        setAi((p) => ({ ...p, [row.id]: { loading: false, done: true } }));
      } catch (e) {
        setAi((p) => ({
          ...p,
          [row.id]: { loading: false, error: e instanceof Error ? e.message : "Falhou." },
        }));
      }
    },
    [takenBy]
  );

  // Ao abrir: a IA pensa sozinha nos Pix em dúvida (até 6, um de cada vez).
  useEffect(() => {
    const queue = rows.filter((r) => r.status === "duvida" && !autoAiRan.current.has(r.id)).slice(0, 6);
    if (!queue.length) return;
    let cancelled = false;
    (async () => {
      for (const r of queue) {
        if (cancelled) return;
        autoAiRan.current.add(r.id);
        await askAi(r);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.length, rows.map((r) => r.id).join("|")]);

  function toggle(rowId: string, saleId: string) {
    setChecked((p) => {
      const cur = new Set(p[rowId] || []);
      if (cur.has(saleId)) cur.delete(saleId);
      else cur.add(saleId);
      return { ...p, [rowId]: [...cur] };
    });
  }

  async function confirm(row: Row) {
    const ids = checked[row.id] || [];
    if (!ids.length) return;
    setSaving(row.id);
    setFlash(null);
    try {
      const res = await fetch("/api/emails/pix-alerts/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saleIds: ids, gmailMessageId: row.id, payerName: row.payerName || "" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Não foi possível dar baixa.");
      const numeros: string[] = json.numeros || [];
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, status: "conciliado", conciliatedNumeros: numeros } : r))
      );
      setPending((prev) => prev.filter((s) => !ids.includes(s.saleId)));
      setChecked((p) => ({ ...p, [row.id]: [] }));
      setFlash(`${numeros.join(", ")} marcada(s) como paga(s).`);
    } catch (e) {
      setFlash(e instanceof Error ? e.message : "Erro ao dar baixa.");
    } finally {
      setSaving(null);
    }
  }

  const clientes = useMemo(() => {
    const m = new Map<string, { id: string; nome: string; total: number; n: number }>();
    for (const s of pending) {
      const cur = m.get(s.clienteId) || { id: s.clienteId, nome: s.clienteNome, total: 0, n: 0 };
      cur.total += s.totalCents;
      cur.n += 1;
      m.set(s.clienteId, cur);
    }
    return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }, [pending]);

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 pb-8 sm:space-y-6 sm:p-6 sm:pb-10">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 shadow-sm">
            <Landmark className="h-3.5 w-3.5 text-slate-400" strokeWidth={2} aria-hidden />
            Extrato Inter
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Conciliação de Pix</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
              Cada Pix que entrou no banco, com as vendas que ele paga. Nada é baixado sozinho: confira e clique em
              Confirmar. Quando há dúvida, a IA analisa o pagador, as datas e as vendas do cliente.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
            {DAY_OPTIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition",
                  days === d ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"
                )}
              >
                {d === 1 ? "Hoje" : `${d} dias`}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-55"
          >
            <RefreshCw className={cn("h-4 w-4 text-slate-500", loading && "animate-spin")} aria-hidden />
            {loading ? "Lendo extrato..." : "Atualizar"}
          </button>
        </div>
      </div>

      {!configured ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          A integração com o Inter não está configurada neste ambiente.
        </div>
      ) : null}
      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>
      ) : null}
      {flash ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{flash}</div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryTile label="Prontos para confirmar" value={counts.pronto} tone="emerald" />
        <SummaryTile label="Para conferir" value={counts.duvida} tone="amber" />
        <SummaryTile label="Já baixados" value={counts.conciliado + counts.ja_baixado} tone="slate" />
        <SummaryTile label="Funcionários / internos" value={counts.interno} tone="sky" />
      </div>

      <div className="flex items-center gap-2">
        {(["conferir", "todos"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
              view === v ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700"
            )}
          >
            {v === "conferir" ? `A confirmar (${counts.pronto + counts.duvida})` : `Todos os Pix (${rows.length})`}
          </button>
        ))}
      </div>

      {loading && !rows.length ? (
        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Lendo o extrato do Inter...
        </div>
      ) : null}

      {!loading && !visible.length && configured && !error ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
          Nenhum Pix esperando confirmação neste período.
        </div>
      ) : null}

      <div className="space-y-3">
        {visible.map((row) => (
          <PixCard
            key={row.id}
            row={row}
            checkedIds={checked[row.id] || []}
            takenBy={takenBy}
            pending={pending}
            clientes={clientes}
            pickedCliente={pickedCliente[row.id] || ""}
            onPickCliente={(id) => setPickedCliente((p) => ({ ...p, [row.id]: id }))}
            onToggle={(saleId) => toggle(row.id, saleId)}
            onConfirm={() => void confirm(row)}
            onAskAi={() => void askAi(row)}
            ai={ai[row.id]}
            saving={saving === row.id}
          />
        ))}
      </div>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "emerald" | "amber" | "slate" | "sky";
}) {
  const bar = {
    emerald: "border-l-emerald-500",
    amber: "border-l-amber-500",
    slate: "border-l-slate-400",
    sky: "border-l-sky-500",
  }[tone];
  return (
    <div className={cn("rounded-2xl border border-l-4 border-slate-200 bg-white px-4 py-3 shadow-sm", bar)}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-slate-900">{value}</div>
    </div>
  );
}

function PixCard(props: {
  row: Row;
  checkedIds: string[];
  takenBy: Map<string, string>;
  pending: PendingSale[];
  clientes: { id: string; nome: string; total: number; n: number }[];
  pickedCliente: string;
  onPickCliente: (id: string) => void;
  onToggle: (saleId: string) => void;
  onConfirm: () => void;
  onAskAi: () => void;
  ai?: AiState;
  saving: boolean;
}) {
  const { row, checkedIds, takenBy, pending, clientes, pickedCliente, ai, saving } = props;
  const match = row.match;
  const meta = STATUS_META[row.status];
  const open = needsLook(row.status);

  // Vendas mostradas: as sugeridas + as outras pendentes do mesmo cliente (ou do cliente escolhido à mão).
  const shown = useMemo(() => {
    if (!open) return [] as (PendingSale & { suggested: boolean })[];
    const suggested = new Set((match?.suggestedSales || []).map((s) => s.saleId));
    const clienteIds = new Set((match?.suggestedSales || []).map((s) => s.clienteId));
    if (pickedCliente) {
      clienteIds.clear();
      clienteIds.add(pickedCliente);
    }
    const pixDay = new Date(row.occurredAt).getTime() + 86_400_000;
    const list = pending.filter(
      (s) => (clienteIds.has(s.clienteId) || suggested.has(s.saleId)) && new Date(s.date).getTime() <= pixDay
    );
    return list
      .map((s) => ({ ...s, suggested: suggested.has(s.saleId) }))
      .sort((a, b) => Number(b.suggested) - Number(a.suggested) || a.date.localeCompare(b.date));
  }, [open, match, pickedCliente, pending, row.occurredAt]);

  const checkedTotal = shown.filter((s) => checkedIds.includes(s.saleId)).reduce((a, s) => a + s.totalCents, 0);
  const diff = row.amountCents - checkedTotal;

  return (
    <div
      className={cn(
        "rounded-2xl border bg-white shadow-sm",
        row.status === "pronto" ? "border-emerald-200" : row.status === "duvida" ? "border-amber-200" : "border-slate-200"
      )}
    >
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <Banknote className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-bold text-slate-900">{money(row.amountCents)}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1", meta.cls)}>
                {meta.label}
              </span>
              {match?.confidence && match.aiReason ? (
                <span className="text-[11px] text-slate-500">confiança {match.confidence}</span>
              ) : null}
            </div>
            <div className="mt-0.5 truncate text-sm text-slate-700">
              <UserRound className="mr-1 inline h-3.5 w-3.5 text-slate-400" />
              {row.payerName || "pagador não identificado"} · {when(row.occurredAt)}
            </div>
            <div className="mt-1 text-sm text-slate-600">
              {row.status === "conciliado"
                ? `Baixa feita com este Pix: ${(row.conciliatedNumeros || []).join(", ")}`
                : match?.classificationLabel}
            </div>
          </div>
        </div>
        {open ? (
          <button
            type="button"
            onClick={props.onAskAi}
            disabled={ai?.loading}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-xl border border-violet-200 bg-violet-50 px-3 text-sm font-medium text-violet-800 transition hover:bg-violet-100 disabled:opacity-60"
          >
            {ai?.loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {ai?.loading ? "IA pensando..." : ai?.done ? "Pensar de novo" : "Pensar com IA"}
          </button>
        ) : null}
      </div>

      {match?.aiReason ? (
        <div className="mx-4 mb-3 flex gap-2 rounded-xl bg-violet-50/70 p-3 text-sm text-violet-900">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{match.aiReason}</span>
        </div>
      ) : null}
      {ai?.error ? <div className="mx-4 mb-3 text-sm text-rose-700">{ai.error}</div> : null}

      {open ? (
        <div className="border-t border-slate-100 p-4">
          {shown.length ? (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              {shown.map((s) => {
                const other = takenBy.get(s.saleId);
                const blocked = Boolean(other && other !== row.id);
                const on = checkedIds.includes(s.saleId);
                return (
                  <label
                    key={s.saleId}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 text-sm last:border-b-0",
                      on ? "bg-emerald-50/60" : "bg-white hover:bg-slate-50",
                      blocked && "cursor-not-allowed opacity-50"
                    )}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-emerald-600"
                      checked={on}
                      disabled={blocked}
                      onChange={() => props.onToggle(s.saleId)}
                    />
                    <span className="w-16 shrink-0 font-mono text-xs text-slate-500">{s.numero}</span>
                    <span className="w-12 shrink-0 text-xs text-slate-500">{dayBR(s.date)}</span>
                    <span className="min-w-0 flex-1 truncate text-slate-700">
                      {s.clienteNome}
                      {s.locator ? <span className="text-slate-400"> · {s.locator}</span> : null}
                      {s.suggested ? <span className="ml-2 text-[11px] font-semibold text-emerald-700">sugerida</span> : null}
                      {blocked ? <span className="ml-2 text-[11px] text-slate-500">marcada em outro Pix</span> : null}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-slate-900">{money(s.totalCents)}</span>
                  </label>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
              <CircleHelp className="h-4 w-4 text-slate-400" />
              Nenhuma venda pendente ligada a este pagador. Escolha o cliente abaixo, se souber quem pagou.
            </div>
          )}

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <select
              value={pickedCliente}
              onChange={(e) => props.onPickCliente(e.target.value)}
              className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 sm:w-80"
            >
              <option value="">{shown.length ? "Outro cliente pagou?" : "Escolher cliente..."}</option>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} · {c.n} pendente(s) · {money(c.total)}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center justify-end gap-3">
              {checkedIds.length ? (
                <span
                  className={cn(
                    "text-sm tabular-nums",
                    Math.abs(diff) <= 200 ? "text-emerald-700" : "text-amber-700"
                  )}
                >
                  Marcadas {money(checkedTotal)}
                  {diff === 0 ? " · igual ao Pix" : ` · ${diff > 0 ? "sobra" : "falta"} ${money(Math.abs(diff))}`}
                </span>
              ) : null}
              <button
                type="button"
                onClick={props.onConfirm}
                disabled={!checkedIds.length || saving}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {checkedIds.length ? `Confirmar ${checkedIds.length} como paga(s)` : "Marque as vendas"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
