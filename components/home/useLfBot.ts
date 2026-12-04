"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

/**
 * Estado do bot LF Viagens compartilhado entre o cartão da página inicial e o atalho
 * da barra superior: um só polling por aba, os dois mudam juntos.
 */

export type LfBotStatus = {
  isEnabled: boolean;
  preferenceEnabled: boolean;
  source: string;
  overrideExpiresAt: string | null;
  nextTransitionAt: string | null;
};

export type LfBotMeta = {
  connectedByLogin: string | null;
  connectedAt: string | null;
  lastToggleByLogin: string | null;
  lastToggleAt: string | null;
  lastToggleTo: boolean | null;
} | null;

export type LfBotState =
  | { kind: "loading" }
  | { kind: "notConnected" }
  | { kind: "expired" }
  | { kind: "error"; message: string }
  | { kind: "ready"; status: LfBotStatus; meta: LfBotMeta };

type ApiReply = { ok: boolean; code?: string; error?: string; data?: { status: LfBotStatus; meta?: LfBotMeta } };

let state: LfBotState = { kind: "loading" };
let saving = false;
const listeners = new Set<() => void>();
let snapshot: { state: LfBotState; saving: boolean } = { state, saving };

function emit() {
  snapshot = { state, saving };
  for (const l of listeners) l();
}

function fromReply(r: ApiReply): LfBotState {
  if (r.ok && r.data?.status) return { kind: "ready", status: r.data.status, meta: r.data.meta ?? null };
  if (r.code === "NOT_CONNECTED") return { kind: "notConnected" };
  if (r.code === "EXPIRED") return { kind: "expired" };
  return { kind: "error", message: r.error || "Não foi possível falar com o bot." };
}

let inflight: Promise<void> | null = null;
export function refreshLfBot() {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch("/api/lf-bot", { cache: "no-store" });
      if (res.status === 401) return;
      state = fromReply((await res.json().catch(() => ({ ok: false }))) as ApiReply);
    } catch {
      state = { kind: "error", message: "Erro de rede ao falar com o bot." };
    } finally {
      inflight = null;
      emit();
    }
  })();
  return inflight;
}

export async function setLfBotEnabled(enabled: boolean) {
  if (saving) return;
  saving = true;
  if (state.kind === "ready") state = { ...state, status: { ...state.status, isEnabled: enabled, preferenceEnabled: enabled } };
  emit();
  try {
    const res = await fetch("/api/lf-bot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    state = fromReply((await res.json().catch(() => ({ ok: false }))) as ApiReply);
  } catch {
    state = { kind: "error", message: "Erro de rede ao falar com o bot." };
  } finally {
    saving = false;
    emit();
  }
}

/** Pede à extensão (neste Chrome) para entregar o login do painel ao TradeMiles. */
export function connectLfBotViaExtension(): Promise<{ ok: boolean; error?: string; noExtension?: boolean }> {
  return new Promise((resolve) => {
    const reqId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let gotReady = false;
    const done = (r: { ok: boolean; error?: string; noExtension?: boolean }) => {
      window.removeEventListener("message", onMsg);
      window.clearTimeout(t);
      resolve(r);
    };
    function onMsg(ev: MessageEvent) {
      if (ev.source !== window || ev.origin !== window.location.origin) return;
      const m = ev.data;
      if (!m || m.source !== "tm-ext") return;
      if (m.type === "TM_EXT_READY") {
        gotReady = true;
        return;
      }
      if (m.reqId === reqId) done({ ok: Boolean(m.ok), error: m.error });
    }
    window.addEventListener("message", onMsg);
    const t = window.setTimeout(
      () =>
        done(
          gotReady
            ? { ok: false, error: "A extensão não respondeu. Recarregue a página e tente de novo." }
            : { ok: false, noExtension: true, error: "Precisa da extensão do TradeMiles 0.2.70 ou mais nova neste Chrome." }
        ),
      20_000
    );
    window.postMessage({ source: "tm-page", type: "TM_EXT_PING" }, window.location.origin);
    window.postMessage({ source: "tm-page", type: "TM_BOT_CONNECT", reqId }, window.location.origin);
  });
}

let pollers = 0;
let timer: number | null = null;
function onFocus() {
  void refreshLfBot();
}

export function useLfBot() {
  const snap = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshot,
    () => snapshot
  );

  useEffect(() => {
    pollers += 1;
    if (pollers === 1) {
      void refreshLfBot();
      timer = window.setInterval(() => void refreshLfBot(), 60_000);
      window.addEventListener("focus", onFocus);
    }
    return () => {
      pollers -= 1;
      if (pollers === 0) {
        if (timer) window.clearInterval(timer);
        timer = null;
        window.removeEventListener("focus", onFocus);
      }
    };
  }, []);

  const toggle = useCallback(async () => {
    if (snap.state.kind !== "ready") return;
    const want = !snap.state.status.preferenceEnabled;
    if (!want && !window.confirm("Desligar o bot da LF Viagens? Ele para de responder nos grupos.")) return;
    await setLfBotEnabled(want);
  }, [snap.state]);

  return { state: snap.state, saving: snap.saving, toggle, refresh: refreshLfBot };
}

export function hhmmRecife(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Recife" });
}

export const LF_BOT_PANEL_URL = "https://chatbot.lfviagens.com/dashboard";
