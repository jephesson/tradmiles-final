import "server-only";
import { prisma } from "@/lib/prisma";

/**
 * Caixa de conversas do WhatsApp oficial: guarda o que chega pelo webhook da Meta e
 * o que a equipe/TradeMiles envia, agrupado por contato.
 */

/** Janela em que a Meta aceita texto livre depois da última mensagem do contato. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Número canônico para agrupar conversas: 55 + DDD + 9 dígitos. A Meta às vezes
 * manda celulares brasileiros sem o 9 (55 53 9976-0707 → 555399760707).
 */
export function canonicalWaId(raw: string) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length === 12 && /[6-9]/.test(d[4])) return `${d.slice(0, 4)}9${d.slice(4)}`;
  return d;
}

/** Formas em que o mesmo celular pode estar salvo no cadastro do cedente. */
function phoneVariants(waId: string) {
  const out = new Set<string>([waId]);
  if (waId.startsWith("55")) {
    const local = waId.slice(2);
    out.add(local);
    if (local.length === 11 && local[2] === "9") {
      const no9 = local.slice(0, 2) + local.slice(3);
      out.add(no9);
      out.add(`55${no9}`);
    }
  }
  return [...out];
}

async function findCedenteId(waId: string) {
  const variants = phoneVariants(waId);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "cedentes"
    WHERE regexp_replace(coalesce(telefone, ''), '\\D', '', 'g') = ANY(${variants})
    ORDER BY "updatedAt" DESC
    LIMIT 1`;
  return rows[0]?.id ?? null;
}

/** Acha ou cria a conversa desse número (e liga ao cedente pelo telefone, se houver). */
export async function ensureChat(rawNumber: string, name?: string | null) {
  const waId = canonicalWaId(rawNumber);
  const digits = String(rawNumber).replace(/\D/g, "");
  const existing = await prisma.whatsAppChat.findUnique({ where: { waId } });
  if (existing) {
    if (name && name !== existing.name) {
      return prisma.whatsAppChat.update({ where: { id: existing.id }, data: { name } });
    }
    return existing;
  }
  const cedenteId = await findCedenteId(waId).catch(() => null);
  return prisma.whatsAppChat.upsert({
    where: { waId },
    create: { waId, replyTo: digits, name: name || null, cedenteId },
    update: {},
  });
}

function preview(type: string, body?: string | null) {
  if (body) return body.slice(0, 140);
  const map: Record<string, string> = {
    image: "📷 Foto",
    audio: "🎤 Áudio",
    video: "🎥 Vídeo",
    document: "📄 Documento",
    sticker: "Figurinha",
    location: "📍 Localização",
    contacts: "👤 Contato",
    template: "Mensagem automática",
  };
  return map[type] || "Mensagem";
}

/* ---------- webhook ---------- */

type WaMedia = { id?: string; mime_type?: string; caption?: string; filename?: string };
type WaInbound = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: WaMedia;
  audio?: WaMedia;
  video?: WaMedia;
  document?: WaMedia;
  sticker?: WaMedia;
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  reaction?: { emoji?: string };
  contacts?: { name?: { formatted_name?: string } }[];
};
type WaStatus = {
  id?: string;
  status?: string;
  recipient_id?: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
};
export type WaWebhook = {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: WaInbound[];
        statuses?: WaStatus[];
      };
    }[];
  }[];
};

function inboundBody(m: WaInbound): { body: string | null; media: WaMedia | null } {
  switch (m.type) {
    case "text":
      return { body: m.text?.body ?? null, media: null };
    case "image":
    case "audio":
    case "video":
    case "document":
    case "sticker": {
      const media = m[m.type] ?? null;
      return { body: media?.caption ?? null, media };
    }
    case "location": {
      const l = m.location;
      const where = [l?.name, l?.address].filter(Boolean).join(" — ");
      return { body: `${where ? `${where}\n` : ""}https://maps.google.com/?q=${l?.latitude},${l?.longitude}`, media: null };
    }
    case "button":
      return { body: m.button?.text ?? null, media: null };
    case "interactive":
      return { body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null, media: null };
    case "reaction":
      return { body: m.reaction?.emoji ? `Reagiu com ${m.reaction.emoji}` : null, media: null };
    case "contacts":
      return { body: m.contacts?.map((c) => c.name?.formatted_name).filter(Boolean).join(", ") || null, media: null };
    default:
      return { body: "(tipo de mensagem não suportado pelo WhatsApp oficial)", media: null };
  }
}

const STATUS_RANK: Record<string, number> = { SENT: 1, DELIVERED: 2, READ: 3, FAILED: 4 };

/** Processa um aviso do webhook: mensagens novas e mudanças de status (entregue, lida, falhou). */
export async function handleWebhook(payload: WaWebhook) {
  const myPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages" || !change.value) continue;
      const v = change.value;
      if (myPhoneId && v.metadata?.phone_number_id && v.metadata.phone_number_id !== myPhoneId) continue;

      for (const m of v.messages ?? []) {
        if (!m.from || !m.id) continue;
        const profile = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null;
        const chat = await ensureChat(m.from, profile);
        const { body, media } = inboundBody(m);
        const type = m.type || "unknown";
        const at = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
        const created = await prisma.whatsAppMessage
          .create({
            data: {
              chatId: chat.id,
              direction: "IN",
              to: String(m.from).replace(/\D/g, ""),
              type,
              body,
              mediaId: media?.id ?? null,
              mediaMime: media?.mime_type ?? null,
              mediaFilename: media?.filename ?? null,
              status: "RECEIVED",
              wamid: m.id,
              createdAt: at,
            },
          })
          .catch((e: { code?: string }) => {
            if (e?.code === "P2002") return null; // a Meta reenviou o mesmo aviso
            throw e;
          });
        if (!created) continue;
        await prisma.whatsAppChat.update({
          where: { id: chat.id },
          data: {
            replyTo: String(m.from).replace(/\D/g, ""),
            lastMessageAt: at,
            lastInboundAt: at,
            lastMessagePreview: preview(type, body),
            unread: { increment: 1 },
          },
        });
      }

      for (const s of v.statuses ?? []) {
        if (!s.id || !s.status) continue;
        const next = s.status.toUpperCase();
        if (!STATUS_RANK[next]) continue;
        const msg = await prisma.whatsAppMessage.findUnique({ where: { wamid: s.id }, select: { id: true, status: true } });
        if (!msg) continue;
        // Os avisos podem chegar fora de ordem: nunca volta de "lida" para "entregue".
        if ((STATUS_RANK[msg.status] ?? 0) >= STATUS_RANK[next] && next !== "FAILED") continue;
        const err = s.errors?.[0];
        await prisma.whatsAppMessage.update({
          where: { id: msg.id },
          data: {
            status: next,
            ...(next === "FAILED"
              ? { error: (err?.error_data?.details || err?.message || err?.title || "A Meta não entregou a mensagem.").slice(0, 500) }
              : {}),
          },
        });
      }
    }
  }
}

/** Registra uma mensagem que saiu (comprovante ou resposta da equipe) na conversa do contato. */
export async function recordOutbound(args: {
  to: string;
  type: string;
  body?: string | null;
  template?: string | null;
  refType?: string | null;
  refId?: string | null;
  wamid?: string | null;
  ok: boolean;
  error?: string | null;
  sentByLogin?: string | null;
}) {
  const chat = await ensureChat(args.to).catch(() => null);
  const now = new Date();
  const msg = await prisma.whatsAppMessage.create({
    data: {
      chatId: chat?.id ?? null,
      direction: "OUT",
      to: String(args.to).replace(/\D/g, ""),
      type: args.type,
      body: args.body ?? null,
      template: args.template ?? null,
      refType: args.refType ?? null,
      refId: args.refId ?? null,
      status: args.ok ? "SENT" : "FAILED",
      wamid: args.ok ? args.wamid || null : null,
      error: args.ok ? null : (args.error || "Falhou").slice(0, 500),
      sentByLogin: args.sentByLogin ?? null,
    },
  });
  if (chat && args.ok) {
    await prisma.whatsAppChat.update({
      where: { id: chat.id },
      data: { lastMessageAt: now, lastMessagePreview: preview(args.type, args.body) },
    });
  }
  return msg;
}
