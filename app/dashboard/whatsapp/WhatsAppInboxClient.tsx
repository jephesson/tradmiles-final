"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, CheckCheck, FileText, Loader2, Search, Send, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/cn";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";

type ChatRow = {
  id: string;
  waId: string;
  name: string | null;
  lastMessageAt: string;
  lastMessagePreview: string | null;
  lastInboundAt: string | null;
  unread: number;
  cedente: { id: string; nomeCompleto: string; identificador: string } | null;
};

type Msg = {
  id: string;
  direction: "IN" | "OUT";
  type: string;
  body: string | null;
  template: string | null;
  mediaId: string | null;
  mediaMime: string | null;
  mediaFilename: string | null;
  status: string;
  error: string | null;
  sentByLogin: string | null;
  sentByName?: string | null;
  createdAt: string;
  pending?: boolean;
};

type ChatDetail = {
  id: string;
  waId: string;
  name: string | null;
  windowOpen: boolean;
  windowEndsAt: string | null;
  cedente: { id: string; nomeCompleto: string; identificador: string } | null;
};

const TZ = "America/Recife";

/** Número oficial da empresa, mostrado no topo da janela. */
export const COMPANY_WA_DISPLAY = "(53) 99976-0707";
export const COMPANY_NAME = "Vias Aéreas";

export function CompanyAvatar({ className }: { className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full bg-white ring-1 ring-slate-200", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/vias-aereas-mark.png" alt="" className="h-full w-full origin-[50%_40%] scale-[1.5] object-contain" />
    </span>
  );
}

function fmtPhone(waId: string) {
  const d = waId.replace(/\D/g, "");
  if (d.startsWith("55") && d.length === 13) return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.startsWith("55") && d.length === 12) return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return `+${d}`;
}

function displayName(c: { name: string | null; waId: string; cedente: { nomeCompleto: string } | null }) {
  return c.cedente?.nomeCompleto || c.name || fmtPhone(c.waId);
}

function initials(name: string) {
  const p = name.replace(/[()\d+-]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!p.length) return "#";
  return ((p[0][0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}

function dayKey(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ });
}

function listTime(iso: string) {
  const d = new Date(iso);
  if (dayKey(iso) === dayKey(new Date().toISOString())) {
    return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  }
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TZ });
}

function hhmm(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
}

function dayLabel(iso: string) {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const k = dayKey(iso);
  if (k === today) return "Hoje";
  if (k === yesterday) return "Ontem";
  return new Date(iso).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", timeZone: TZ });
}

function StatusTick({ m }: { m: Msg }) {
  if (m.pending) return <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="Enviando" />;
  if (m.status === "FAILED") return <TriangleAlert className="h-3.5 w-3.5 text-rose-300" aria-label="Não enviada" />;
  if (m.status === "READ") return <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Lida" />;
  if (m.status === "DELIVERED") return <CheckCheck className="h-3.5 w-3.5" aria-label="Entregue" />;
  return <Check className="h-3.5 w-3.5" aria-label="Enviada" />;
}

function MediaBlock({ m }: { m: Msg }) {
  if (!m.mediaId) return null;
  const src = `/api/whatsapp/media/${m.id}`;
  if (m.type === "image" || m.type === "sticker") {
    return (
      <a href={src} target="_blank" rel="noreferrer" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="Foto recebida" loading="lazy" className="max-h-72 rounded-lg object-contain" />
      </a>
    );
  }
  if (m.type === "audio") return <audio controls preload="none" src={src} className="w-64 max-w-full" />;
  if (m.type === "video") return <video controls preload="none" src={src} className="max-h-72 rounded-lg" />;
  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
    >
      <FileText className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">{m.mediaFilename || "Abrir documento"}</span>
    </a>
  );
}

/** Janela de conversas do WhatsApp da empresa, ocupando a tela inteira. */
export default function WhatsAppInboxClient({ onClose }: { onClose?: () => void }) {
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChatDetail | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [text, setText] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const activeRef = useRef<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(`/api/whatsapp/chats${q ? `?q=${encodeURIComponent(q)}` : ""}`, { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        setListError(j?.error || "Não foi possível carregar as conversas.");
        return;
      }
      setListError(null);
      setEnabled(Boolean(j.enabled));
      setChats(j.chats as ChatRow[]);
    } catch {
      setListError("Erro de rede ao carregar as conversas.");
    }
  }, [q]);

  const loadChat = useCallback(async (id: string) => {
    const res = await fetch(`/api/whatsapp/chats/${id}`, { cache: "no-store" });
    const j = await res.json().catch(() => null);
    if (activeRef.current !== id || !j?.ok) return;
    setDetail(j.chat as ChatDetail);
    setMessages((prev) => {
      const pending = prev.filter((m) => m.pending);
      return [...(j.messages as Msg[]), ...pending];
    });
    setChats((list) => list?.map((c) => (c.id === id ? { ...c, unread: 0 } : c)) ?? list);
  }, []);

  useEffect(() => {
    const t0 = window.setTimeout(() => void loadList(), q ? 250 : 0);
    const t = window.setInterval(() => void loadList(), 10_000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
    };
  }, [loadList, q]);

  useEffect(() => {
    activeRef.current = activeId;
    if (!activeId) return;
    stickToBottom.current = true;
    const t = window.setInterval(() => void loadChat(activeId), 5_000);
    return () => window.clearInterval(t);
  }, [activeId, loadChat]);

  async function openChat(id: string) {
    if (id === activeId) return;
    activeRef.current = id;
    setActiveId(id);
    setDetail(null);
    setMessages([]);
    setSendError(null);
    setText("");
    setLoadingChat(true);
    await loadChat(id);
    setLoadingChat(false);
  }

  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  useEffect(() => {
    const el = scroller.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  async function send() {
    const body = text.trim();
    if (!body || !activeId) return;
    const tempId = `tmp-${Date.now()}`;
    stickToBottom.current = true;
    setText("");
    setSendError(null);
    setMessages((m) => [
      ...m,
      {
        id: tempId,
        direction: "OUT",
        type: "text",
        body,
        template: null,
        mediaId: null,
        mediaMime: null,
        mediaFilename: null,
        status: "SENT",
        error: null,
        sentByLogin: null,
        createdAt: new Date().toISOString(),
        pending: true,
      },
    ]);
    const chatId = activeId;
    try {
      const res = await fetch(`/api/whatsapp/chats/${chatId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: body }),
      });
      const j = await res.json().catch(() => null);
      if (!j?.ok) {
        setSendError(j?.error || "Não foi possível enviar.");
        if (!j?.messageId) setText(body);
      }
    } catch {
      setSendError("Erro de rede. A mensagem não foi enviada.");
      setText(body);
    }
    setMessages((m) => m.filter((x) => x.id !== tempId));
    await loadChat(chatId);
    void loadList();
  }

  const active = useMemo(() => chats?.find((c) => c.id === activeId) ?? null, [chats, activeId]);
  const headerName = detail ? displayName(detail) : active ? displayName(active) : "";

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label={`WhatsApp ${COMPANY_NAME}`}
    >
      <div className="flex shrink-0 items-center gap-3 bg-[#0c2340] px-4 py-2.5 text-white">
        <span className="relative shrink-0">
          <CompanyAvatar className="h-11 w-11" />
          <span className="absolute -bottom-0.5 -right-1 grid h-5 w-5 place-items-center rounded-full bg-[#25D366] text-white ring-2 ring-[#0c2340]">
            <WhatsAppIcon className="h-3 w-3" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate text-[15px] font-bold">
            <WhatsAppIcon className="h-4 w-4 shrink-0 text-[#25D366]" />
            WhatsApp {COMPANY_NAME}
          </div>
          <div className="truncate text-[12.5px] text-slate-300">
            {COMPANY_WA_DISPLAY} · número oficial da empresa · toda a equipe vê e responde
          </div>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-slate-200 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            aria-label="Fechar o WhatsApp"
            title="Fechar (Esc)"
          >
            <X className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      {!enabled ? (
        <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          O WhatsApp oficial ainda não está ligado: faltam as variáveis da Meta na Vercel. As conversas aparecem aqui
          assim que o número estiver configurado e o webhook apontar para o TradeMiles.
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden bg-white">
        {/* Lista de conversas */}
        <aside
          className={cn(
            "flex min-h-0 w-full flex-col border-r border-slate-200 md:w-[360px] md:shrink-0 xl:w-[400px]",
            activeId ? "hidden md:flex" : "flex"
          )}
        >
          <div className="border-b border-slate-100 p-3">
            <label className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-sky-500">
              <Search className="h-4 w-4 text-slate-400" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar nome ou número"
                className="w-full bg-transparent outline-none placeholder:text-slate-400"
              />
            </label>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {listError ? <div className="p-4 text-sm text-rose-700">{listError}</div> : null}
            {chats === null && !listError ? (
              <div className="flex items-center gap-2 p-4 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando conversas…
              </div>
            ) : null}
            {chats && chats.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                {q ? "Nenhuma conversa encontrada." : "Nenhuma conversa ainda. Quando alguém escrever para o número da empresa, aparece aqui."}
              </div>
            ) : null}
            <ul>
              {chats?.map((c) => {
                const name = displayName(c);
                const isActive = c.id === activeId;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => void openChat(c.id)}
                      className={cn(
                        "flex w-full items-center gap-3 border-b border-slate-100 px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500",
                        isActive ? "bg-sky-50" : "hover:bg-slate-50"
                      )}
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#0c2340] text-[13px] font-bold text-white">
                        {initials(name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn("truncate text-[14px]", c.unread ? "font-bold text-slate-900" : "font-semibold text-slate-800")}>
                            {name}
                          </span>
                          <span className={cn("shrink-0 text-[11px]", c.unread ? "font-semibold text-emerald-700" : "text-slate-400")}>
                            {listTime(c.lastMessageAt)}
                          </span>
                        </span>
                        <span className="mt-0.5 flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] text-slate-500">{c.lastMessagePreview || fmtPhone(c.waId)}</span>
                          {c.unread ? (
                            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">
                              {c.unread}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>

        {/* Conversa aberta */}
        <section className={cn("min-h-0 min-w-0 flex-1 flex-col", activeId ? "flex" : "hidden md:flex")}>
          {!activeId ? (
            <div className="grid flex-1 place-items-center p-8 text-center text-slate-500">
              <div>
                <WhatsAppIcon className="mx-auto h-12 w-12 text-[#25D366]/40" />
                <p className="mt-3 text-sm">Escolha uma conversa para ler e responder.</p>
              </div>
            </div>
          ) : (
            <>
              <header className="flex items-center gap-3 border-b border-slate-200 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    activeRef.current = null;
                    setActiveId(null);
                  }}
                  className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 md:hidden"
                  aria-label="Voltar para a lista"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#0c2340] text-[13px] font-bold text-white">
                  {initials(headerName || "#")}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-slate-900">{headerName}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span>{fmtPhone(detail?.waId || active?.waId || "")}</span>
                    {detail?.cedente ? (
                      <Link href={`/dashboard/cedentes/${detail.cedente.id}`} className="font-semibold text-sky-700 hover:underline">
                        Cedente {detail.cedente.identificador}
                      </Link>
                    ) : null}
                    {detail?.name && detail.cedente ? <span>WhatsApp: {detail.name}</span> : null}
                  </div>
                </div>
              </header>

              <div
                ref={scroller}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                }}
                className="min-h-0 flex-1 overflow-y-auto bg-slate-50 px-3 py-4 sm:px-6"
              >
                {loadingChat ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> Carregando mensagens…
                  </div>
                ) : null}
                <ol className="flex flex-col gap-1.5">
                  {messages.map((m, i) => {
                    const out = m.direction === "OUT";
                    const newDay = i === 0 || dayKey(messages[i - 1].createdAt) !== dayKey(m.createdAt);
                    return (
                      <li key={m.id} className="flex flex-col">
                        {newDay ? (
                          <span className="mx-auto my-3 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">
                            {dayLabel(m.createdAt)}
                          </span>
                        ) : null}
                        <div
                          className={cn(
                            "max-w-[78%] rounded-2xl px-3 py-2 text-[14px] leading-snug shadow-sm",
                            out ? "self-end rounded-br-md bg-[#0c2340] text-white" : "self-start rounded-bl-md bg-white text-slate-900 ring-1 ring-slate-200",
                            m.status === "FAILED" && "bg-rose-700"
                          )}
                        >
                          {out ? (
                            <div className="mb-1 text-[11.5px] font-bold text-sky-200">
                              {m.pending
                                ? "Você · enviando…"
                                : m.type === "template"
                                  ? `TradeMiles (automático)${m.sentByName ? ` · por ${m.sentByName}` : ""}`
                                  : m.sentByName || "Equipe"}
                            </div>
                          ) : null}
                          <MediaBlock m={m} />
                          {m.body ? <p className="whitespace-pre-wrap break-words">{m.body}</p> : null}
                          {m.status === "FAILED" && m.error ? <p className="mt-1 text-[12px] text-rose-100">{m.error}</p> : null}
                          <div className={cn("mt-1 flex items-center justify-end gap-1 text-[10.5px]", out ? "text-slate-300" : "text-slate-400")}>
                            <span>{hhmm(m.createdAt)}</span>
                            {out ? <StatusTick m={m} /> : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <footer className="border-t border-slate-200 bg-white p-3">
                {sendError ? <p className="mb-2 text-sm font-medium text-rose-700">{sendError}</p> : null}
                {detail && !detail.windowOpen ? (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    Passaram 24 h desde a última mensagem dessa pessoa. O WhatsApp só deixa responder quando ela escrever de novo.
                  </p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send();
                    }}
                    className="flex items-end gap-2"
                  >
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void send();
                        }
                      }}
                      rows={1}
                      placeholder="Escreva uma resposta (Enter envia, Shift+Enter quebra linha)"
                      className="max-h-40 min-h-[44px] flex-1 resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-[14px] outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/30"
                      disabled={!detail}
                    />
                    <button
                      type="submit"
                      disabled={!text.trim() || !detail}
                      className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#0c2340] px-4 text-sm font-semibold text-white hover:bg-[#123c7a] disabled:opacity-40"
                    >
                      <Send className="h-4 w-4" aria-hidden />
                      Enviar
                    </button>
                  </form>
                )}
              </footer>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
