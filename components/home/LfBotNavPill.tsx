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
        title="Bot LF Viagens"
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-full px-3 text-[12.5px] font-semibold ring-1 transition-colors",
          tone === "on" && "bg-emerald-400/15 text-emerald-100 ring-emerald-300/30 hover:bg-emerald-400/25",
          tone === "off" && "bg-rose-500/20 text-rose-100 ring-rose-300/40 hover:bg-rose-500/30",
          tone === "warn" && "bg-amber-400/15 text-amber-100 ring-amber-300/30 hover:bg-amber-400/25",
          tone === "loading" && "bg-white/5 text-white/70 ring-white/10"
        )}
      >
        <span className="relative flex h-2.5 w-2.5">
          {tone === "on" ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /> : null}
          <span
            className={cn(
              "relative inline-flex h-2.5 w-2.5 rounded-full",
              tone === "on" && "bg-emerald-400",
              tone === "off" && "bg-rose-400",
              tone === "warn" && "bg-amber-400",
              tone === "loading" && "bg-white/40"
            )}
          />
        </span>
        <Bot className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
        <span className="whitespace-nowrap">
          Bot <span className="hidden 2xl:inline">· {label}</span>
        </span>
      </button>

      {open ? (
        <div className="absolute right-0 top-11 z-[60] w-72 rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-2xl">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Bot LF Viagens · grupos</div>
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
