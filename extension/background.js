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
const LF_BOT_URL = "https://chatbot.lfviagens.com/";

/**
 * Entrega ao TradeMiles o login do painel do bot que está neste Chrome, para o time
 * inteiro ligar/desligar pelo site. Depois tira esse login daqui: o servidor passa a
 * renovar a sessão sozinho, e duas cópias da mesma sessão derrubariam uma à outra.
 */
async function lfBotConnect() {
  const cookies = await chrome.cookies.getAll({ url: LF_BOT_URL });
  if (!cookies.length) {
    return { ok: false, needLogin: true, error: "Entre no painel do bot neste Chrome e clique Conectar de novo." };
  }
  const res = await appApi("/api/lf-bot/connect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cookies: cookies.map((c) => ({ name: c.name, value: c.value })) }),
  });
  if (!res.ok) return res;
  for (const c of cookies) {
    const host = c.domain.replace(/^\./, "");
    await chrome.cookies.remove({ url: `https://${host}${c.path || "/"}`, name: c.name }).catch(() => null);
  }
  return { ok: true, data: res.data };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "TM_BOT_CONNECT") {
    lfBotConnect()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : "Falha ao conectar." }));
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
