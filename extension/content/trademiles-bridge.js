/**
 * Ponte TradeMiles (site) ↔ extensão.
 * A página manda window.postMessage({ source: "tm-page", ... }) e recebe
 * a resposta com source "tm-ext". Usado pelo card do bot LF Viagens na página inicial.
 */
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  const ALLOWED = new Set(["TM_BOT_STATUS", "TM_BOT_SET"]);

  function announce() {
    window.postMessage({ source: "tm-ext", type: "TM_EXT_READY", version: VERSION }, window.location.origin);
  }

  window.addEventListener("message", (ev) => {
    if (ev.source !== window || ev.origin !== window.location.origin) return;
    const msg = ev.data;
    if (!msg || msg.source !== "tm-page") return;
    if (msg.type === "TM_EXT_PING") {
      announce();
      return;
    }
    if (!ALLOWED.has(msg.type)) return;
    chrome.runtime
      .sendMessage({ type: msg.type, enabled: Boolean(msg.enabled) })
      .then((res) => {
        window.postMessage({ source: "tm-ext", reqId: msg.reqId, ...(res || { ok: false, error: "Sem resposta da extensão." }) }, window.location.origin);
      })
      .catch((e) => {
        window.postMessage(
          { source: "tm-ext", reqId: msg.reqId, ok: false, error: e instanceof Error ? e.message : "Extensão indisponível — recarregue a página." },
          window.location.origin
        );
      });
  });

  announce();
})();
