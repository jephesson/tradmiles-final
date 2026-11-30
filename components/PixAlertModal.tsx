"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, CheckCircle2, AlertTriangle, Banknote, ClipboardList } from "lucide-react";
import { cn } from "@/lib/cn";
import type { PixAlertRow, PixMatchSale } from "@/lib/pix/types";

type ListaSale = {
  saleId: string;
  numero: string;
  locator: string | null;
  totalCents: number;
  date: string;
  status: "PENDING" | "PAID" | "CANCELED";
  clienteId: string;
  clienteNome: string;
};

type ListaResult = { via: "texto" | "ia"; locators: string[]; notFound: string[]; sales: ListaSale[] };

function fmtMoney(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

type Props = {
  messageId: string | null;
  onClose: () => void;
  onConfirmed: () => void;
  onDismiss: (messageId: string) => void;
};

export default function PixAlertModal({ messageId, onClose, onConfirmed, onDismiss }: Props) {
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [row, setRow] = useState<PixAlertRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [err, setErr] = useState("");
  const [mounted, setMounted] = useState(false);
  // Lista/print que o cliente mandou: marca exatamente aqueles localizadores.
  const [listaOpen, setListaOpen] = useState(false);
  const [listaText, setListaText] = useState("");
  const [listaImage, setListaImage] = useState("");
  const [listaBusy, setListaBusy] = useState(false);
  const [listaErr, setListaErr] = useState("");
  const [lista, setLista] = useState<ListaResult | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!messageId) {
      setRow(null);
      return;
    }
    setLoading(true);
    setErr("");
    void (async () => {
      try {
        const res = await fetch("/api/emails/pix-alerts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok || !json?.ok) throw new Error(json?.error || "Falha ao analisar Pix.");
        const data = json as PixAlertRow;
        setRow(data);
        setLista(null);
        setListaOpen(Boolean(data.match.ambiguous));
        setListaText("");
        setListaImage("");
        setListaErr("");
        // Mais de uma combinação bate: não pré-marca nada (o cliente diz quais pagou).
        if (data.match.ambiguous) {
          setSelected(new Set());
        } else if (data.match.matchKind === "grouped" && data.match.suggestedSales.length) {
          // Grupo que bate com o Pix: pré-seleciona todas; senão só a mais provável
          setSelected(new Set(data.match.suggestedSales.map((s) => s.saleId)));
        } else {
          const first = data.match.suggestedSales[0];
          setSelected(first ? new Set([first.saleId]) : new Set());
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Erro ao analisar.");
        setRow(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [messageId]);

  // Vendas mostradas: as sugeridas + as pendentes da lista do cliente que não estavam nelas.
  const shownSales = useMemo<PixMatchSale[]>(() => {
    const base = row?.match.suggestedSales || [];
    const extra = (lista?.sales || [])
      .filter((l) => l.status === "PENDING" && !base.some((b) => b.saleId === l.saleId))
      .map((l) => ({
        saleId: l.saleId,
        numero: l.numero,
        locator: l.locator,
        totalCents: l.totalCents,
        clienteId: l.clienteId,
        clienteNome: l.clienteNome,
        date: l.date,
        program: "",
        amountDiffCents: 0,
        reason: "da lista do cliente",
      }));
    return [...base, ...extra];
  }, [row, lista]);

  const selectedCents = shownSales
    .filter((s) => selected.has(s.saleId))
    .reduce((a, s) => a + s.totalCents, 0);

  async function lerLista() {
    if (!listaText.trim() && !listaImage) {
      setListaErr("Cole o texto ou o print da lista.");
      return;
    }
    setListaBusy(true);
    setListaErr("");
    try {
      const res = await fetch("/api/emails/pix-alerts/lista", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: listaText, image: listaImage || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Falha ao ler a lista.");
      const data = json as ListaResult;
      setLista(data);
      setSelected(new Set(data.sales.filter((x) => x.status === "PENDING").map((x) => x.saleId)));
    } catch (e) {
      setListaErr(e instanceof Error ? e.message : "Erro ao ler a lista.");
    } finally {
      setListaBusy(false);
    }
  }

  function onListaPaste(e: React.ClipboardEvent) {
    const file = Array.from(e.clipboardData.items)
      .find((i) => i.type.startsWith("image/"))
      ?.getAsFile();
    if (!file) return;
    e.preventDefault();
    const reader = new FileReader();
    reader.onload = () => setListaImage(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  if (!messageId || !mounted) return null;

  async function confirmPaid() {
    if (!row || !selected.size) return;
    setConfirming(true);
    setErr("");
    try {
      const res = await fetch("/api/emails/pix-alerts/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          saleIds: Array.from(selected),
          gmailMessageId: row.id,
          payerName: row.parsed?.payerName || "",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Falha ao marcar como pago.");
      onDismiss(row.id);
      onConfirmed();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erro ao confirmar.");
    } finally {
      setConfirming(false);
    }
  }

  const classificationTone =
    row?.match.matchKind === "already_paid"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : row?.match.classification === "UNKNOWN"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : row?.match.classification === "EMPLOYEE" || row?.match.classification === "COMPANY_INTERNAL"
          ? "bg-slate-100 text-slate-700 border-slate-200"
          : row?.match.amountDiffCents
            ? "bg-amber-50 text-amber-800 border-amber-200"
            : "bg-emerald-50 text-emerald-800 border-emerald-200";

  const modal = (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-emerald-600" />
            <div className="text-base font-semibold text-slate-900">
              {row?.parsed?.direction === "OUT" ? "Pix enviado" : "Pix recebido"}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Lendo e-mail e buscando vendas pendentes…
            </div>
          ) : err ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>
          ) : row ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-2xl font-bold text-slate-900">
                  {row.parsed ? fmtMoney(row.parsed.amountCents) : "—"}
                </div>
                {row.parsed?.payerName && (
                  <div className="mt-1 text-sm text-slate-700">
                    {row.parsed.direction === "OUT" ? "Para:" : "De:"} {row.parsed.payerName}
                  </div>
                )}
                <div className="mt-1 text-xs text-slate-500">{fmtDate(row.date)} · {row.subject}</div>
              </div>

              <div className={cn("rounded-lg border px-3 py-2 text-sm font-medium", classificationTone)}>
                {row.match.classificationLabel}
                {row.parsed?.source === "openai" && (
                  <span className="ml-1 text-xs font-normal opacity-70">(IA)</span>
                )}
              </div>

              {row.match.amountDiffCents !== 0 && row.match.suggestedSales.length > 0 && !row.match.ambiguous && (
                <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Valor do Pix e da venda não são iguais (diferença de{" "}
                  {fmtMoney(Math.abs(row.match.amountDiffCents))}). Confira antes de marcar como pago.
                </div>
              )}

              {row.match.ambiguous ? (
                <div className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Mais de uma combinação das vendas deste cliente dá esse valor, então nada foi marcado sozinho.
                  Cole abaixo a lista ou o print que o cliente mandou, ou marque à mão.
                </div>
              ) : null}

              {row.parsed?.direction !== "OUT" && row.match.classification !== "COMPANY_INTERNAL" ? (
                <div className="rounded-xl border border-slate-200 p-3">
                  <button
                    type="button"
                    onClick={() => setListaOpen((v) => !v)}
                    className="flex w-full items-center gap-2 text-left text-sm font-semibold text-slate-800"
                  >
                    <ClipboardList className="h-4 w-4 text-slate-500" />
                    Conferir com a lista do cliente
                    <span className="ml-auto text-xs font-normal text-slate-500">{listaOpen ? "fechar" : "abrir"}</span>
                  </button>
                  {listaOpen ? (
                    <div className="mt-2 space-y-2">
                      <textarea
                        value={listaText}
                        onChange={(e) => setListaText(e.target.value)}
                        onPaste={onListaPaste}
                        rows={4}
                        placeholder="Cole aqui o texto do pagamento ou o print (Ctrl/Cmd+V). Os localizadores da lista são marcados."
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-slate-900/10"
                      />
                      {listaImage ? (
                        <div className="flex items-center gap-2 text-xs text-slate-600">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={listaImage} alt="Print colado" className="h-12 rounded border border-slate-200" />
                          Print colado (a IA lê os localizadores)
                          <button type="button" className="text-red-600 hover:underline" onClick={() => setListaImage("")}>
                            tirar
                          </button>
                        </div>
                      ) : null}
                      <button
                        type="button"
                        disabled={listaBusy}
                        onClick={() => void lerLista()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {listaBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        Ler lista e marcar
                      </button>
                      {listaErr ? <div className="text-xs text-red-700">{listaErr}</div> : null}
                      {lista ? (
                        <div className="space-y-1 text-xs text-slate-700">
                          <div>
                            {lista.locators.length} localizador(es) lido(s){lista.via === "ia" ? " pela IA" : ""} ·{" "}
                            {lista.sales.filter((x) => x.status === "PENDING").length} pendente(s) marcada(s)
                          </div>
                          {lista.sales.filter((x) => x.status === "PAID").length ? (
                            <div className="text-emerald-800">
                              Já estavam pagas:{" "}
                              {lista.sales.filter((x) => x.status === "PAID").map((x) => x.locator).join(", ")}
                            </div>
                          ) : null}
                          {lista.sales.filter((x) => x.status === "CANCELED").length ? (
                            <div className="text-slate-500">
                              Canceladas:{" "}
                              {lista.sales.filter((x) => x.status === "CANCELED").map((x) => x.locator).join(", ")}
                            </div>
                          ) : null}
                          {lista.notFound.length ? (
                            <div className="text-amber-800">Não achei: {lista.notFound.join(", ")}</div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {row.match.matchKind === "already_paid" ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                  {row.match.alreadyPaidSale ? (
                    <>
                      Este Pix já foi baixado em{" "}
                      <b>{row.match.alreadyPaidSale.numero}</b> ·{" "}
                      {row.match.alreadyPaidSale.clienteNome} (
                      {fmtMoney(row.match.alreadyPaidSale.totalCents)}).
                      Não sugerimos outra venda pendente.
                    </>
                  ) : (
                    <>
                      Não há venda pendente com este valor para o pagador. Pode ser
                      que já tenha sido marcada como paga — não sugerimos outro
                      pendente.
                    </>
                  )}
                </div>
              ) : shownSales.length > 0 ? (
                <div>
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {row.match.ambiguous
                      ? "Pendências do cliente — marque as que este Pix pagou"
                      : row.match.matchKind === "grouped"
                      ? "Vendas do mesmo cliente — soma bate com o Pix"
                      : row.match.matchKind === "probable" || row.match.matchKind === "close_amount"
                        ? "Mais provável — marque se for essa venda"
                        : "Vendas sugeridas — marque as pagas"}
                  </div>
                  <div className="space-y-2">
                    {shownSales.map((s, idx) => {
                      const checked = selected.has(s.saleId);
                      return (
                        <label
                          key={s.saleId}
                          className={cn(
                            "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition",
                            checked ? "border-emerald-300 bg-emerald-50/50" : "border-slate-200 hover:bg-slate-50"
                          )}
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={checked}
                            onChange={(e) => {
                              setSelected((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(s.saleId);
                                else next.delete(s.saleId);
                                return next;
                              });
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-slate-900">
                              {idx === 0 && !row.match.ambiguous ? "★ " : ""}
                              {s.clienteNome}
                            </div>
                            <div className="text-xs text-slate-600">
                              {s.numero} · {fmtMoney(s.totalCents)}
                              {s.locator ? ` · Loc. ${s.locator}` : ""}
                              {s.amountDiffCents
                                ? ` · ${s.amountDiffCents > 0 ? "+" : ""}${fmtMoney(s.amountDiffCents)} vs Pix`
                                : ""}
                            </div>
                            {s.reason ? (
                              <div className="mt-0.5 text-[11px] text-slate-500">{s.reason}</div>
                            ) : null}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                  <div
                    className={cn(
                      "mt-2 rounded-lg border px-3 py-2 text-xs",
                      selected.size && selectedCents === (row.parsed?.amountCents || 0)
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-slate-200 bg-slate-50 text-slate-700"
                    )}
                  >
                    Marcadas: <b>{selected.size}</b> · soma <b>{fmtMoney(selectedCents)}</b> · Pix{" "}
                    <b>{fmtMoney(row.parsed?.amountCents || 0)}</b>
                    {selected.size && selectedCents !== (row.parsed?.amountCents || 0)
                      ? ` · diferença ${fmtMoney(Math.abs((row.parsed?.amountCents || 0) - selectedCents))}`
                      : selected.size
                        ? " · bate certinho"
                        : ""}
                  </div>
                  {row.match.matchKind === "grouped" && !row.match.ambiguous && (
                    <div className="mt-2 flex items-start gap-1.5 text-xs text-emerald-800">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {row.match.amountDiffCents
                        ? `Soma das pendências ${fmtMoney(row.match.matchedTotalCents)} · Pix ${fmtMoney(row.parsed?.amountCents || 0)} (diferença ${fmtMoney(Math.abs(row.match.amountDiffCents))}). Confira e marque as pagas.`
                        : "Soma das vendas selecionadas bate com o Pix recebido."}
                    </div>
                  )}
                </div>
              ) : row.match.classification === "COMPANY_INTERNAL" ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  Pix de saída — não é recebimento de cliente. Pode dispensar.
                </div>
              ) : row.match.classification === "UNKNOWN" ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Nenhuma venda pendente combina com este Pix. Aparece como <b>Pix desconhecido</b>.
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-3">
          {shownSales.length ? (
            <button
              type="button"
              disabled={confirming || !selected.size}
              onClick={() => void confirmPaid()}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {confirming ? "Salvando…" : `Marcar ${selected.size} como paga(s)`}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (row) onDismiss(row.id);
              onClose();
            }}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Dispensar alerta
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
