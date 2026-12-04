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
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={`Bot LF Viagens: ${label}`}
        className={cn(
          "relative inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
          open ? "bg-slate-100 text-[#0c2340]" : "text-slate-600 hover:bg-slate-100 hover:text-[#0c2340]",
          tone === "off" && !open && "bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 hover:text-rose-800",
          tone === "warn" && !open && "bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
        )}
      >
        <Bot className="h-[18px] w-[18px] shrink-0" aria-hidden />
        <span className="hidden whitespace-nowrap xl:inline">Bot</span>
        <span className="relative flex h-2 w-2">
          {tone === "on" ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" /> : null}
          <span
            className={cn(
              "relative inline-flex h-2 w-2 rounded-full",
              tone === "on" && "bg-emerald-500",
              tone === "off" && "bg-rose-500",
              tone === "warn" && "bg-amber-500",
              tone === "loading" && "bg-slate-300"
            )}
          />
        </span>
        <span className="sr-only">{label}</span>
      </button>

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
