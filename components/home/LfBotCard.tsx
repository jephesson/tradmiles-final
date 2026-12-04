"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";

/**
 * Liga/desliga o bot da LF Viagens (chatbot.lfviagens.com) pela extensão do TradeMiles.
 * O painel do bot só aceita o login do navegador (código por e-mail), então quem
 * fala com ele é a extensão, usando a sessão já aberta neste Chrome.
 */

const PANEL_URL = "https://chatbot.lfviagens.com/dashboard";
const MIN_EXT_VERSION = "0.2.69";

type BotStatus = {
  isEnabled: boolean;
  preferenceEnabled: boolean;
  source: "preference" | "schedule" | "override" | string;
  overrideExpiresAt: string | null;
  nextTransitionAt: string | null;
};

type ExtReply = { ok: boolean; data?: BotStatus; error?: string; needLogin?: boolean };

type View =
  | { kind: "checking" }
  | { kind: "noExtension" }
  | { kind: "needLogin" }
  | { kind: "error"; message: string }
  | { kind: "ready"; status: BotStatus };

function versionAtLeast(v: string, min: string) {
  const a = v.split(".").map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d !== 0) return d > 0;
  }
  return true;
}

function hhmm(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Recife" });
}

export default function LfBotCard() {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [extVersion, setExtVersion] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef(new Map<string, (r: ExtReply) => void>());

  const ask = useCallback((type: "TM_BOT_STATUS" | "TM_BOT_SET", enabled?: boolean) => {
    return new Promise<ExtReply>((resolve) => {
      const reqId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const timer = window.setTimeout(() => {
        pending.current.delete(reqId);
        resolve({ ok: false, error: "A extensão não respondeu. Recarregue a página." });
      }, 15_000);
      pending.current.set(reqId, (r) => {
        window.clearTimeout(timer);
        resolve(r);
      });
      window.postMessage({ source: "tm-page", type, enabled, reqId }, window.location.origin);
    });
  }, []);

  const apply = useCallback((r: ExtReply) => {
    if (r.ok && r.data) setView({ kind: "ready", status: r.data });
    else if (r.needLogin) setView({ kind: "needLogin" });
    else setView({ kind: "error", message: r.error || "Não foi possível falar com o bot." });
  }, []);

  const refresh = useCallback(async () => {
    apply(await ask("TM_BOT_STATUS"));
  }, [apply, ask]);

  // Escuta a extensão (presença + respostas)
  useEffect(() => {
    let found = false;
    function onMsg(ev: MessageEvent) {
      if (ev.source !== window || ev.origin !== window.location.origin) return;
      const m = ev.data;
      if (!m || m.source !== "tm-ext") return;
      if (m.type === "TM_EXT_READY") {
        if (found) return;
        found = true;
        setExtVersion(String(m.version || ""));
        return;
      }
      const cb = m.reqId ? pending.current.get(m.reqId) : null;
      if (cb) {
        pending.current.delete(m.reqId);
        cb(m as ExtReply);
      }
    }
    window.addEventListener("message", onMsg);
    window.postMessage({ source: "tm-page", type: "TM_EXT_PING" }, window.location.origin);
    const t = window.setTimeout(() => {
      if (!found) setView({ kind: "noExtension" });
    }, 1500);
    return () => {
      window.removeEventListener("message", onMsg);
      window.clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    if (!extVersion) return;
    if (!versionAtLeast(extVersion, MIN_EXT_VERSION)) {
      setView({ kind: "noExtension" });
      return;
    }
    void refresh();
    const t = window.setInterval(() => void refresh(), 60_000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [extVersion, refresh]);

  async function toggle() {
    if (view.kind !== "ready" || saving) return;
    const want = !view.status.preferenceEnabled;
    if (!want && !confirm("Desligar o bot da LF Viagens? Ele para de responder nos grupos.")) return;
    setSaving(true);
    setView({ kind: "ready", status: { ...view.status, preferenceEnabled: want, isEnabled: want } });
    try {
      apply(await ask("TM_BOT_SET", want));
    } finally {
      setSaving(false);
    }
  }

  const on = view.kind === "ready" && view.status.isEnabled;
  const off = view.kind === "ready" && !view.status.isEnabled;
  const s = view.kind === "ready" ? view.status : null;
  const scheduleNote =
    s && s.source === "schedule"
      ? `Pela agenda do painel${hhmm(s.nextTransitionAt) ? ` — muda às ${hhmm(s.nextTransitionAt)}` : ""}.`
      : s && s.source === "override"
        ? `Ajuste temporário${hhmm(s.overrideExpiresAt) ? ` até ${hhmm(s.overrideExpiresAt)}` : ""}.`
        : null;

  return (
    <section
      className={cn(
        "rounded-3xl border p-4 shadow-[0_12px_32px_-16px_rgba(15,23,42,0.25)] sm:p-5",
        on && "border-emerald-200 bg-gradient-to-r from-emerald-50 to-white",
        off && "border-rose-200 bg-gradient-to-r from-rose-50 to-white",
        !on && !off && "border-slate-200 bg-white"
      )}
    >
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={cn(
            "grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl",
            on ? "bg-emerald-500 text-white" : off ? "bg-rose-500 text-white" : "bg-slate-100 text-slate-500"
          )}
          aria-hidden
        >
          🤖
        </div>

        <div className="min-w-[12rem] flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bot LF Viagens · grupos</div>
          <div className="mt-0.5 text-lg font-bold text-slate-900">
            {view.kind === "checking" && "Verificando…"}
            {on && <span className="text-emerald-700">Ligado — respondendo nos grupos</span>}
            {off && <span className="text-rose-700">Desligado — não responde nos grupos</span>}
            {view.kind === "noExtension" && "Precisa da extensão do TradeMiles"}
            {view.kind === "needLogin" && "Entre no painel do bot"}
            {view.kind === "error" && "Não consegui falar com o bot"}
          </div>
          <div className="mt-0.5 text-sm text-slate-600">
            {view.kind === "ready" && (scheduleNote || "Muda na hora, igual ao botão do painel.")}
            {view.kind === "noExtension" &&
              (extVersion
                ? `Sua extensão está na ${extVersion}. Atualize para a ${MIN_EXT_VERSION} ou mais nova.`
                : "Instale ou atualize a extensão do TradeMiles neste Chrome para ligar e desligar daqui.")}
            {view.kind === "needLogin" && "O login do painel venceu neste Chrome. Entre de novo (e-mail + código) e volte aqui."}
            {view.kind === "error" && view.message}
          </div>
        </div>

        <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
          {view.kind === "ready" ? (
            <button
              type="button"
              role="switch"
              aria-checked={s?.preferenceEnabled}
              onClick={toggle}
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
          {view.kind === "needLogin" || view.kind === "error" ? (
            <button
              type="button"
              onClick={() => void refresh()}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Tentar de novo
            </button>
          ) : null}
          {view.kind === "noExtension" ? (
            <a
              href="/dashboard/extensao-latam"
              className="rounded-xl bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Ver extensão
            </a>
          ) : null}
          <a
            href={PANEL_URL}
            target="_blank"
            rel="noreferrer"
            className={cn(
              "rounded-xl px-3 py-2 text-sm font-semibold",
              view.kind === "needLogin"
                ? "bg-slate-900 text-white hover:bg-slate-800"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            )}
          >
            {view.kind === "needLogin" ? "Entrar no painel" : "Abrir painel"}
          </a>
        </div>
      </div>
    </section>
  );
}
