"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bot, ExternalLink, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { LF_BOT_PANEL_URL, hhmmRecife, useLfBot } from "@/components/home/useLfBot";

/** Atalho do bot LF Viagens na barra superior: mostra se está ligado e liga/desliga num clique. */
export default function LfBotNavPill() {
  const { state, saving, toggle } = useLfBot();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const s = state.kind === "ready" ? state.status : null;
  const on = Boolean(s?.isEnabled);
  const tone = s ? (on ? "on" : "off") : state.kind === "loading" ? "loading" : "warn";
  const label = s ? (on ? "Ligado" : "Desligado") : state.kind === "loading" ? "…" : "Conectar";

  return (
    <div className="relative" ref={ref}>
      {/* Destaque na barra: nome + estado por extenso e a chave de ligar/desligar ali mesmo. */}
      <div
        className={cn(
          "inline-flex h-10 items-center gap-1 rounded-full pr-1.5 ring-1 transition-colors",
          tone === "on" && "bg-emerald-50 text-emerald-800 ring-emerald-300",
          tone === "off" && "bg-rose-600 text-white ring-rose-700 shadow-md shadow-rose-900/20",
          tone === "warn" && "bg-amber-500 text-white ring-amber-600",
          tone === "loading" && "bg-slate-50 text-slate-500 ring-slate-200"
        )}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          title={`Bot da LF Viagens: ${label}`}
          className="inline-flex h-10 items-center gap-2 rounded-full pl-3 pr-1 text-[13px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <span className="relative">
            <Bot className="h-[18px] w-[18px] shrink-0" aria-hidden />
            {tone === "on" ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70 motion-reduce:hidden" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
            ) : null}
          </span>
          <span className="hidden whitespace-nowrap xl:inline">
            {tone === "warn" ? (
              "Conectar bot"
            ) : (
              <>
                Bot
                {tone === "on" ? <span className="hidden 2xl:inline"> ligado</span> : null}
                {tone === "off" ? <span className="hidden 2xl:inline"> desligado</span> : null}
              </>
            )}
          </span>
          <span className="sr-only xl:hidden">{label}</span>
        </button>
        {s ? (
          <button
            type="button"
            role="switch"
            aria-checked={s.preferenceEnabled}
            aria-label={s.preferenceEnabled ? "Desligar o bot" : "Ligar o bot"}
            title={s.preferenceEnabled ? "Desligar o bot" : "Ligar o bot"}
            onClick={() => void toggle()}
            disabled={saving}
            className={cn(
              "relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-60",
              s.preferenceEnabled ? "bg-emerald-500" : "bg-white/35"
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white shadow transition-all",
                s.preferenceEnabled ? "left-[22px]" : "left-0.5"
              )}
            >
              {saving ? <Loader2 className="h-3 w-3 animate-spin text-slate-400" /> : null}
            </span>
          </button>
        ) : null}
      </div>

      {open ? (
        <div className="absolute right-0 top-12 z-[60] w-72 rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-2xl">
          <div className="text-[12px] font-medium text-slate-500">Bot da LF Viagens</div>
          {s ? (
            <>
              <div className="mt-2 flex items-center justify-between gap-3">
                <div>
                  <div className={cn("text-base font-bold", on ? "text-emerald-700" : "text-rose-700")}>
                    {on ? "Ligado" : "Desligado"}
                  </div>
                  <div className="text-xs text-slate-500">
                    {on ? "Respondendo nos grupos" : "Não responde nos grupos"}
                    {s.source === "schedule" && hhmmRecife(s.nextTransitionAt)
                      ? ` · agenda muda às ${hhmmRecife(s.nextTransitionAt)}`
                      : ""}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={s.preferenceEnabled}
                  onClick={() => void toggle()}
                  disabled={saving}
                  title={s.preferenceEnabled ? "Desligar o bot" : "Ligar o bot"}
                  className={cn(
                    "relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-60",
                    s.preferenceEnabled ? "bg-emerald-500" : "bg-slate-300"
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1 grid h-6 w-6 place-items-center rounded-full bg-white shadow transition-all",
                      s.preferenceEnabled ? "left-7" : "left-1"
                    )}
                  >
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" /> : null}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="mt-2 text-sm text-slate-600">
              {state.kind === "loading" && "Consultando o painel…"}
              {state.kind === "notConnected" && "O bot ainda não está conectado ao TradeMiles."}
              {state.kind === "expired" && "O login do painel venceu — precisa reconectar."}
              {state.kind === "error" && state.message}
            </div>
          )}
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
            <Link href="/dashboard#bot-lf" onClick={() => setOpen(false)} className="font-semibold text-sky-700 hover:underline">
              {s ? "Ver na página inicial" : "Conectar na página inicial"}
            </Link>
            <a
              href={LF_BOT_PANEL_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-slate-800"
            >
              Painel <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}
