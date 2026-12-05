import "server-only";

/**
 * API oficial do WhatsApp (Meta Cloud API). Fica desligada até as variáveis existirem na Vercel:
 *   WHATSAPP_TOKEN            — token permanente do usuário do sistema (Meta Business)
 *   WHATSAPP_PHONE_NUMBER_ID  — id do número da empresa no WhatsApp Manager
 * Opcionais:
 *   WHATSAPP_TEMPLATE_COMPROVANTE (padrão "comprovante_pix"), WHATSAPP_TEMPLATE_LANG (padrão "pt_BR"),
 *   WHATSAPP_API_VERSION (padrão "v23.0").
 * Para receber mensagens (webhook):
 *   WHATSAPP_VERIFY_TOKEN — texto qualquer, igual ao "Verificar token" do webhook na Meta
 *   WHATSAPP_APP_SECRET   — "Chave Secreta do Aplicativo" (confere a assinatura de cada aviso da Meta)
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export function whatsappApiEnabled() {
  return Boolean(process.env.WHATSAPP_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
}

export const COMPROVANTE_TEMPLATE = () => process.env.WHATSAPP_TEMPLATE_COMPROVANTE?.trim() || "comprovante_pix";

type SendTemplateArgs = {
  /** Número no formato 55DDDNÚMERO, só dígitos. */
  to: string;
  template: string;
  lang?: string;
  /** Imagem do cabeçalho (link público que a Meta baixa). */
  headerImageUrl?: string;
  /** Valores de {{1}}, {{2}}… do corpo, na ordem. */
  bodyParams?: string[];
  /** Sufixo do botão de link dinâmico (o {{1}} da URL do botão). */
  urlButtonParam?: string;
};

export type SendResult = { ok: true; wamid: string | null } | { ok: false; error: string };

/** Traduz os erros mais comuns da Meta para algo que a equipe entenda. */
function friendlyError(code: number | undefined, message: string) {
  if (code === 132001) return "O modelo de mensagem não existe ou ainda não foi aprovado pela Meta.";
  if (code === 132000) return "O modelo aprovado tem outra quantidade de campos. Confira o texto do modelo na Meta.";
  if (code === 131026) return "Esse número não tem WhatsApp ou não pode receber mensagens.";
  if (code === 131030) return "Número fora da lista de teste da Meta (no modo de teste só os números cadastrados recebem).";
  if (code === 190) return "O token do WhatsApp venceu ou é inválido. Gere um token permanente na Meta.";
  if (code === 131047) return "Fora da janela de 24 h: só modelos aprovados podem ser enviados.";
  if (code === 131056) return "Muitas mensagens para o mesmo número em pouco tempo. Tente de novo daqui a pouco.";
  if (code === 131051) return "Esse tipo de mensagem não é aceito pelo WhatsApp.";
  if (code === 131052 || code === 131053) return "Não deu para enviar o arquivo. Tente outro formato ou um arquivo menor.";
  if (code === 10 || code === 200 || code === 131005 || /authorization/i.test(message)) {
    return "O token não tem permissão nessa conta do WhatsApp: dê ao usuário do sistema controle total da conta do WhatsApp (Business → Contas do WhatsApp) e gere o token de novo.";
  }
  return `${message || "A Meta recusou a mensagem."}${code ? ` (código ${code})` : ""}`;
}

function apiBase() {
  const version = process.env.WHATSAPP_API_VERSION?.trim() || "v23.0";
  return `https://graph.facebook.com/${version}`;
}

function authHeader() {
  return { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN!.trim()}` };
}

type GraphJson = {
  messages?: { id?: string }[];
  error?: { code?: number; message?: string; error_data?: { details?: string } };
} | null;

/** POST em /{phone-id}/messages com o corpo já montado. */
async function postMessage(payload: Record<string, unknown>): Promise<SendResult> {
  if (!whatsappApiEnabled()) return { ok: false, error: "WhatsApp oficial ainda não configurado na Vercel." };
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
  try {
    const res = await fetch(`${apiBase()}/${phoneId}/messages`, {
      method: "POST",
      headers: { ...authHeader(), "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => null)) as GraphJson;
    if (!res.ok || json?.error) {
      const e = json?.error;
      const raw = e?.error_data?.details || e?.message || `Erro ${res.status}`;
      const friendly = friendlyError(e?.code, raw);
      // Guarda também o código e o texto originais da Meta, para diagnosticar sem adivinhar.
      return { ok: false, error: friendly.includes(raw) ? friendly : `${friendly} [Meta ${e?.code ?? res.status}: ${raw}]` };
    }
    return { ok: true, wamid: json?.messages?.[0]?.id || null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Falha de rede ao falar com a Meta." };
  }
}

/** Texto livre: só funciona até 24 h depois da última mensagem do contato. */
export async function sendWhatsAppText(to: string, text: string, replyToWamid?: string | null): Promise<SendResult> {
  const digits = String(to || "").replace(/\D/g, "");
  if (digits.length < 12) return { ok: false, error: "Número de WhatsApp inválido." };
  return postMessage({
    recipient_type: "individual",
    to: digits,
    type: "text",
    text: { body: text.slice(0, 4096), preview_url: true },
    ...(replyToWamid ? { context: { message_id: replyToWamid } } : {}),
  });
}

/** Marca a mensagem recebida como lida (os dois tracinhos azuis do lado do contato). */
export async function markWhatsAppRead(wamid: string) {
  if (!whatsappApiEnabled()) return;
  await postMessage({ status: "read", message_id: wamid }).catch(() => null);
}

/** Baixa uma mídia recebida (foto, áudio, documento) pelo id que veio no webhook. */
export async function downloadWhatsAppMedia(mediaId: string): Promise<{ ok: true; bytes: ArrayBuffer; mime: string } | { ok: false; error: string }> {
  if (!whatsappApiEnabled()) return { ok: false, error: "WhatsApp oficial não configurado." };
  try {
    const meta = await fetch(`${apiBase()}/${encodeURIComponent(mediaId)}`, {
      headers: authHeader(),
      signal: AbortSignal.timeout(15_000),
    });
    const info = (await meta.json().catch(() => null)) as { url?: string; mime_type?: string } | null;
    if (!meta.ok || !info?.url) return { ok: false, error: "Mídia não encontrada (a Meta guarda por cerca de 30 dias)." };
    const file = await fetch(info.url, { headers: authHeader(), signal: AbortSignal.timeout(30_000) });
    if (!file.ok) return { ok: false, error: `Erro ${file.status} ao baixar a mídia.` };
    return { ok: true, bytes: await file.arrayBuffer(), mime: info.mime_type || file.headers.get("content-type") || "application/octet-stream" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Falha ao baixar a mídia." };
  }
}

/** Confere o X-Hub-Signature-256 que a Meta manda em cada aviso do webhook. */
export function verifyWebhookSignature(rawBody: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const got = header.slice("sha256=".length);
  if (got.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex"));
}

export async function sendWhatsAppTemplate(args: SendTemplateArgs): Promise<SendResult> {
  const to = String(args.to || "").replace(/\D/g, "");
  if (to.length < 12) return { ok: false, error: "Número de WhatsApp inválido." };

  const components: unknown[] = [];
  if (args.headerImageUrl) {
    components.push({ type: "header", parameters: [{ type: "image", image: { link: args.headerImageUrl } }] });
  }
  if (args.bodyParams?.length) {
    components.push({
      type: "body",
      parameters: args.bodyParams.map((text) => ({ type: "text", text: String(text).slice(0, 1000) })),
    });
  }
  if (args.urlButtonParam) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: args.urlButtonParam }],
    });
  }

  return postMessage({
    to,
    type: "template",
    template: {
      name: args.template,
      language: { code: args.lang || process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "pt_BR" },
      ...(components.length ? { components } : {}),
    },
  });
}
