/** Preferir www — o apex redireciona e o Chrome bloqueia (CORS). */
const APP_ORIGINS = [
  "https://www.trademiles.com.br",
  "https://trademiles.com.br",
  "http://localhost:3000",
];

async function fetchFillPayload() {
  let lastError = null;
  for (const origin of APP_ORIGINS) {
    try {
      const res = await fetch(`${origin}/api/latam-extension/fill-session`, {
        credentials: "include",
        cache: "no-store",
        redirect: "follow",
      });
      const json = await res.json().catch(() => null);
      if (res.status === 401) {
        lastError =
          "Faça login no TradeMiles nesta mesma janela (use www.trademiles.com.br).";
        continue;
      }
      if (!res.ok || !json?.ok) {
        lastError = json?.error || "Sem sessão de preenchimento.";
        continue;
      }
      return { ok: true, origin, data: json.data };
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Falha de rede.";
    }
  }
  return { ok: false, error: lastError || "TradeMiles offline." };
}

/** Chama a API do TradeMiles com o cookie do usuário (tenta www, apex e localhost). */
async function appApi(path, init) {
  let lastError = null;
  for (const origin of APP_ORIGINS) {
    try {
      const res = await fetch(`${origin}${path}`, {
        credentials: "include",
        cache: "no-store",
        redirect: "follow",
        ...(init || {}),
      });
      const json = await res.json().catch(() => null);
      if (res.status === 401) {
        lastError = "Faça login no TradeMiles nesta mesma janela (use www.trademiles.com.br).";
        continue;
      }
      if (!res.ok || !json?.ok) {
        lastError = json?.error || `Erro ${res.status}.`;
        if (res.status === 404 || res.status === 400) return { ok: false, error: lastError };
        continue;
      }
      return { ok: true, origin, data: json.data };
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Falha de rede.";
    }
  }
  return { ok: false, error: lastError || "TradeMiles offline." };
}

/* ---------- Bot LF Viagens (chatbot.lfviagens.com) ---------- */
const LF_BOT = "https://chatbot.lfviagens.com";

/** Chama o painel do bot com o login que já está aberto neste Chrome. */
async function lfBotFetch(path, init) {
  try {
    const res = await fetch(`${LF_BOT}${path}`, {
      credentials: "include",
      cache: "no-store",
      ...(init || {}),
      headers: { Accept: "application/json", ...((init && init.headers) || {}) },
    });
    const json = await res.json().catch(() => null);
    if (res.status === 401 || res.status === 403) {
      return { ok: false, needLogin: true, error: "Entre no painel do bot neste Chrome." };
    }
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.message || json?.error || `Painel do bot respondeu ${res.status}.` };
    }
    return { ok: true, data: json?.data ?? json };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Painel do bot fora do ar." };
  }
}

function lfBotStatusShape(d) {
  return {
    isEnabled: Boolean(d?.isEnabled),
    preferenceEnabled: Boolean(d?.preferenceEnabled ?? d?.isEnabled),
    source: d?.source || "preference",
    overrideExpiresAt: d?.overrideExpiresAt || null,
    nextTransitionAt: d?.nextTransitionAt || null,
  };
}

async function lfBotStatus() {
  const r = await lfBotFetch("/dashboard/bot-status");
  return r.ok ? { ok: true, data: lfBotStatusShape(r.data) } : r;
}

/** Igual ao botão do painel: PUT bot-status e, ao ligar, inicia o worker. */
async function lfBotSet(enabled) {
  const put = await lfBotFetch("/dashboard/bot-status", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isEnabled: Boolean(enabled) }),
  });
  if (!put.ok) return put;
  if (enabled) {
    const w = await lfBotFetch("/dashboard/worker/status");
    const running = Boolean(w.ok && (w.data?.running || w.data?.isRunning || w.data?.status === "running" || w.data?.connected));
    if (!running) {
      await lfBotFetch("/dashboard/worker/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
    }
  }
  return lfBotStatus();
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "TM_BOT_STATUS") {
    lfBotStatus().then(sendResponse);
    return true;
  }
  if (msg?.type === "TM_BOT_SET") {
    lfBotSet(Boolean(msg.enabled)).then(sendResponse);
    return true;
  }
  if (msg?.type === "TM_VF_CAPTURE") {
    appApi("/api/voarfacil/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order: msg.order }),
    }).then(sendResponse);
    return true;
  }
  if (msg?.type === "TM_VF_GET_FILL") {
    appApi(`/api/voarfacil/orders/by-code?code=${encodeURIComponent(msg.code || "")}`).then(sendResponse);
    return true;
  }
  if (msg?.type === "TM_GET_FILL_PAYLOAD") {
    fetchFillPayload().then(sendResponse);
    return true;
  }
  if (msg?.type === "TM_FILL_ACTIVE_TAB") {
    (async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!tab?.id) {
        sendResponse({ ok: false, error: "Nenhuma aba ativa." });
        return;
      }
      if (!/latamairlines\.com/i.test(tab.url || "")) {
        sendResponse({
          ok: false,
          error: "Deixe a aba da LATAM (passageiros) ativa e tente de novo.",
        });
        return;
      }
      try {
        const result = await chrome.tabs.sendMessage(tab.id, {
          type: "TM_RUN_FILL",
        });
        sendResponse(
          result || { ok: false, error: "Sem resposta do content script." }
        );
      } catch {
        sendResponse({
          ok: false,
          error:
            "Content script ausente. Remova a extensão, baixe o ZIP novo e carregue de novo. F5 na LATAM.",
        });
      }
    })();
    return true;
  }
  return false;
});
