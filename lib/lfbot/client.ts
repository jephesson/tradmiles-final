import "server-only";
import { prisma } from "@/lib/prisma";
import { decryptTelegramSession, encryptTelegramSession } from "@/lib/telegram/sessionCrypto";

/**
 * Fala com o painel do bot LF Viagens (chatbot.lfviagens.com) usando a sessão
 * que a extensão entregou ao TradeMiles. O painel renova o login sozinho (Set-Cookie);
 * guardamos os cookies novos a cada resposta. As chamadas de um time passam por um
 * lock no Postgres para duas renovações nunca usarem o mesmo cookie ao mesmo tempo.
 */

export const LF_BOT_ORIGIN = "https://chatbot.lfviagens.com";

export type LfBotStatus = {
  isEnabled: boolean;
  preferenceEnabled: boolean;
  source: string;
  overrideExpiresAt: string | null;
  nextTransitionAt: string | null;
};

type Jar = Record<string, string>;
/** Resposta JSON do painel ({ success, data } ou erro). */
type BotJson = { success?: boolean; message?: string; error?: string; data?: unknown; [k: string]: unknown } | null;
type BotRecord = Record<string, unknown>;

export class LfBotError extends Error {
  constructor(
    message: string,
    public code: "NOT_CONNECTED" | "EXPIRED" | "FAILED"
  ) {
    super(message);
  }
}

function readJar(enc: string): Jar {
  if (!enc) return {};
  try {
    const j = JSON.parse(decryptTelegramSession(enc));
    return j && typeof j === "object" ? (j as Jar) : {};
  } catch {
    return {};
  }
}

function writeJar(jar: Jar) {
  return encryptTelegramSession(JSON.stringify(jar));
}

/** Aplica os Set-Cookie da resposta no jar (remove os que vieram expirados/vazios). */
function mergeSetCookies(jar: Jar, setCookies: string[]) {
  let changed = false;
  for (const sc of setCookies) {
    const [pair, ...attrs] = sc.split(";");
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    const expired = attrs.some((a) => {
      const [k, v] = a.split("=").map((x) => x?.trim().toLowerCase());
      if (k === "max-age") return Number(v) <= 0;
      if (k === "expires") return new Date(v || "").getTime() < Date.now();
      return false;
    });
    if (expired || !value) {
      if (name in jar) {
        delete jar[name];
        changed = true;
      }
    } else if (jar[name] !== value) {
      jar[name] = value;
      changed = true;
    }
  }
  return changed;
}

function lockKey(team: string) {
  let h = 0;
  for (const ch of `lfbot:${team}`) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h;
}

/**
 * Roda `fn` com o jar do time, em série (lock por time). `call` faz o pedido ao painel
 * e já guarda os cookies renovados.
 */
async function withBot<T>(
  team: string,
  fn: (call: (path: string, init?: RequestInit) => Promise<{ status: number; json: BotJson }>) => Promise<T>
): Promise<T> {
  const result = await prisma.$transaction(
    async (tx): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${lockKey(team)})`);
      const row = await tx.lfBotConnection.findUnique({ where: { team } });
      if (!row || !row.cookiesEnc) throw new LfBotError("Bot ainda não conectado ao TradeMiles.", "NOT_CONNECTED");
      const jar = readJar(row.cookiesEnc);
      if (!Object.keys(jar).length) throw new LfBotError("Bot ainda não conectado ao TradeMiles.", "NOT_CONNECTED");

      let dirty = false;
      const call = async (path: string, init?: RequestInit) => {
        const res = await fetch(`${LF_BOT_ORIGIN}${path}`, {
          ...init,
          cache: "no-store",
          redirect: "manual",
          headers: {
            Accept: "application/json",
            Origin: LF_BOT_ORIGIN,
            Referer: `${LF_BOT_ORIGIN}/dashboard`,
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36",
            Cookie: Object.entries(jar)
              .map(([k, v]) => `${k}=${v}`)
              .join("; "),
            ...((init?.headers as Record<string, string>) || {}),
          },
          signal: AbortSignal.timeout(12_000),
        });
        if (mergeSetCookies(jar, res.headers.getSetCookie?.() || [])) dirty = true;
        const json = (await res.json().catch(() => null)) as BotJson;
        return { status: res.status, json };
      };

      try {
        const out = await fn(call);
        await tx.lfBotConnection.update({
          where: { team },
          data: { ...(dirty ? { cookiesEnc: writeJar(jar) } : {}), status: "OK", lastOkAt: new Date(), lastError: null },
        });
        return { ok: true, value: out };
      } catch (e) {
        const expired = e instanceof LfBotError && e.code === "EXPIRED";
        await tx.lfBotConnection.update({
          where: { team },
          data: {
            ...(dirty ? { cookiesEnc: writeJar(jar) } : {}),
            ...(expired ? { status: "EXPIRED" } : {}),
            lastError: e instanceof Error ? e.message.slice(0, 300) : "Erro",
          },
        });
        // Devolve o erro em vez de lançar: lançar desfaria o registro acima (rollback).
        return { ok: false, error: e };
      }
    },
    { timeout: 45_000, maxWait: 20_000 }
  );
  if (!result.ok) throw result.error;
  return result.value;
}

function check(r: { status: number; json: BotJson }, what: string): BotRecord {
  if (r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400)) {
    throw new LfBotError("O login do painel do bot venceu. Reconecte pela extensão.", "EXPIRED");
  }
  if (r.status >= 400 || r.json?.success === false) {
    throw new LfBotError(r.json?.message || r.json?.error || `${what}: o painel respondeu ${r.status}.`, "FAILED");
  }
  return ((r.json?.data ?? r.json) || {}) as BotRecord;
}

function shape(d: BotRecord): LfBotStatus {
  return {
    isEnabled: Boolean(d?.isEnabled),
    preferenceEnabled: Boolean(d?.preferenceEnabled ?? d?.isEnabled),
    source: String(d?.source || "preference"),
    overrideExpiresAt: d?.overrideExpiresAt ? String(d.overrideExpiresAt) : null,
    nextTransitionAt: d?.nextTransitionAt ? String(d.nextTransitionAt) : null,
  };
}

/** Cache curto por instância: o atalho da barra consulta em toda página aberta. */
const statusCache = new Map<string, { at: number; status: LfBotStatus }>();
const CACHE_MS = 20_000;

export async function lfBotGetStatus(team: string, { fresh = false } = {}): Promise<LfBotStatus> {
  const hit = statusCache.get(team);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.status;
  const status = await withBot(team, async (call) => shape(check(await call("/dashboard/bot-status"), "Status do bot")));
  statusCache.set(team, { at: Date.now(), status });
  return status;
}

/** Igual ao botão do painel: PUT bot-status e, ao ligar, inicia o worker. */
export async function lfBotSetEnabled(team: string, enabled: boolean): Promise<LfBotStatus> {
  return withBot(team, async (call) => {
    check(
      await call("/dashboard/bot-status", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: enabled }),
      }),
      enabled ? "Ligar o bot" : "Desligar o bot"
    );
    if (enabled) {
      const w = await call("/dashboard/worker/status");
      const d = ((w.json?.data ?? w.json) || {}) as BotRecord;
      const running = Boolean(d?.running || d?.isRunning || d?.connected || d?.status === "running");
      if (!running) {
        await call("/dashboard/worker/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
      }
    }
    return shape(check(await call("/dashboard/bot-status"), "Status do bot"));
  }).then((status) => {
    statusCache.set(team, { at: Date.now(), status });
    return status;
  });
}

/** Guarda a sessão entregue pela extensão e confere se ela funciona. */
export async function lfBotConnect(team: string, login: string, cookies: { name: string; value: string }[]) {
  const jar: Jar = {};
  for (const c of cookies) {
    const name = String(c?.name || "").trim();
    const value = String(c?.value || "");
    if (name && value && name.length < 200 && value.length < 8000) jar[name] = value;
  }
  if (!Object.keys(jar).length) throw new LfBotError("A extensão não achou o login do painel neste Chrome.", "NOT_CONNECTED");
  await prisma.lfBotConnection.upsert({
    where: { team },
    create: { team, cookiesEnc: writeJar(jar), status: "OK", connectedByLogin: login, connectedAt: new Date() },
    update: { cookiesEnc: writeJar(jar), status: "OK", connectedByLogin: login, connectedAt: new Date(), lastError: null },
  });
  statusCache.delete(team);
  return lfBotGetStatus(team, { fresh: true });
}
