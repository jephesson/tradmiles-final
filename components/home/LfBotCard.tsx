"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { LF_BOT_PANEL_URL, connectLfBotViaExtension, hhmmRecife, useLfBot } from "@/components/home/useLfBot";

/**
 * Liga/desliga o bot da LF Viagens (chatbot.lfviagens.com) pelo servidor do TradeMiles,
 * para qualquer pessoa da equipe. A sessão do painel é entregue uma vez pela extensão.
 */
export default function LfBotCard() {
  const { state, saving, toggle, refresh } = useLfBot();
  const [connecting, setConnecting] = useState(false);
  const [connectMsg, setConnectMsg] = useState<string | null>(null);

  async function connect() {
    setConnecting(true);
    setConnectMsg(null);
    const r = await connectLfBotViaExtension();
    setConnecting(false);
    if (!r.ok) setConnectMsg(r.error || "Não deu para conectar.");
    await refresh();
  }

  const s = state.kind === "ready" ? state.status : null;
  const on = Boolean(s?.isEnabled);
  const off = Boolean(s && !s.isEnabled);
  const needConnect = state.kind === "notConnected" || state.kind === "expired";

  const sub = (() => {
    if (state.kind === "loading") return "Consultando o painel…";
    if (state.kind === "notConnected")
      return "Alguém com a extensão do TradeMiles entra no painel do bot neste Chrome e clica Conectar. Depois disso, a equipe toda liga e desliga daqui.";
    if (state.kind === "expired")
      return "O login do painel venceu. Entre no painel do bot (e-mail + código) num Chrome com a extensão e clique Reconectar.";
    if (state.kind === "error") return state.message;
    if (!s) return "";
    if (s.source === "schedule") {
      const at = hhmmRecife(s.nextTransitionAt);
      return `Seguindo a agenda do painel${at ? ` — muda às ${at}` : ""}.`;
    }
    if (s.source === "override") {
      const at = hhmmRecife(s.overrideExpiresAt);
      return `Ajuste temporário${at ? ` até ${at}` : ""}.`;
    }
    const m = state.kind === "ready" ? state.meta : null;
    if (m?.lastToggleByLogin && m.lastToggleAt) {
      const when = new Date(m.lastToggleAt).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Recife",
      });
      return `${m.lastToggleTo ? "Ligado" : "Desligado"} por @${m.lastToggleByLogin} em ${when}.`;
    }
    return "Muda na hora para todo mundo, igual ao botão do painel.";
  })();

  return (
    <section
      id="bot-lf"
      className={cn(
        "scroll-mt-4 rounded-3xl border p-4 shadow-[0_12px_32px_-16px_rgba(15,23,42,0.25)] sm:p-5",
        on && "border-emerald-200 bg-gradient-to-r from-emerald-50 to-white",
        off && "border-rose-200 bg-gradient-to-r from-rose-50 to-white",
        !on && !off && "border-slate-200 bg-white"
      )}
    >
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={cn(
            "relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl",
            on ? "bg-emerald-500 text-white" : off ? "bg-rose-500 text-white" : "bg-slate-100 text-slate-500"
          )}
          aria-hidden
        >
          🤖
          {on ? <span className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-ping rounded-full bg-emerald-400" /> : null}
        </div>

        <div className="min-w-[12rem] flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bot LF Viagens · grupos</div>
          <div className="mt-0.5 text-lg font-bold text-slate-900">
            {state.kind === "loading" && "Verificando…"}
            {on && <span className="text-emerald-700">Ligado — respondendo nos grupos</span>}
            {off && <span className="text-rose-700">Desligado — não responde nos grupos</span>}
            {state.kind === "notConnected" && "Conectar o bot ao TradeMiles"}
            {state.kind === "expired" && "Reconectar o bot"}
            {state.kind === "error" && "Não consegui falar com o bot"}
          </div>
          <div className="mt-0.5 text-sm text-slate-600">{sub}</div>
          {connectMsg ? <div className="mt-1 text-sm font-medium text-rose-700">{connectMsg}</div> : null}
        </div>

        <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          {state.kind === "ready" ? (
            <button
              type="button"
              role="switch"
              aria-checked={s?.preferenceEnabled}
              onClick={() => void toggle()}
              disabled={saving}
              className={cn(
                "relative h-10 w-[4.5rem] rounded-full transition-colors disabled:opacity-60",
                s?.preferenceEnabled ? "bg-emerald-500" : "bg-slate-300"
              )}
              title={s?.preferenceEnabled ? "Desligar o bot" : "Ligar o bot"}
            >
              <span
                className={cn(
                  "absolute top-1 h-8 w-8 rounded-full bg-white shadow transition-all",
                  s?.preferenceEnabled ? "left-[2.25rem]" : "left-1"
                )}
              />
            </button>
          ) : null}
          {needConnect ? (
            <button
              type="button"
              onClick={() => void connect()}
              disabled={connecting}
              className="rounded-xl bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {connecting ? "Conectando…" : state.kind === "expired" ? "Reconectar" : "Conectar"}
            </button>
          ) : null}
          {state.kind === "error" ? (
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tentar de novo
            </button>
          ) : null}
          <a
            href={LF_BOT_PANEL_URL}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Abrir painel
          </a>
        </div>
      </div>
    </section>
  );
}
