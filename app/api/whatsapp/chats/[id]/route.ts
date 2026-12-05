import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { markWhatsAppRead, sendWhatsAppText } from "@/lib/whatsapp/cloud";
import { whatsappInboxSession } from "@/lib/whatsapp/access";
import { recordOutbound, REPLY_WINDOW_MS } from "@/lib/whatsapp/inbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_CACHE = { "Cache-Control": "no-store" };

/** Mensagens da conversa (as 300 últimas). Abrir a conversa zera os não lidos. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await whatsappInboxSession();
  if (!s) return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
  const { id } = await ctx.params;

  const chat = await prisma.whatsAppChat.findUnique({
    where: { id },
    select: {
      id: true,
      waId: true,
      name: true,
      unread: true,
      lastInboundAt: true,
      cedente: { select: { id: true, nomeCompleto: true, identificador: true } },
    },
  });
  if (!chat) return NextResponse.json({ ok: false, error: "Conversa não encontrada." }, { status: 404 });

  const messages = (
    await prisma.whatsAppMessage.findMany({
      where: { chatId: id },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: {
        id: true,
        direction: true,
        type: true,
        body: true,
        template: true,
        mediaId: true,
        mediaMime: true,
        mediaFilename: true,
        status: true,
        error: true,
        sentByLogin: true,
        createdAt: true,
        wamid: true,
      },
    })
  ).reverse();

  if (chat.unread > 0) {
    await prisma.whatsAppChat.update({ where: { id }, data: { unread: 0 } });
    const lastIn = [...messages].reverse().find((m) => m.direction === "IN" && m.wamid);
    if (lastIn?.wamid) void markWhatsAppRead(lastIn.wamid);
  }

  // Nome de quem escreveu (operador logado), para a equipe saber quem respondeu o quê.
  const logins = [...new Set(messages.map((m) => m.sentByLogin).filter((l): l is string => Boolean(l)))];
  const users = logins.length
    ? await prisma.user.findMany({ where: { login: { in: logins } }, select: { login: true, name: true } })
    : [];
  const nameOf = new Map(users.map((u) => [u.login, u.name]));

  const windowOpen = Boolean(chat.lastInboundAt && Date.now() - chat.lastInboundAt.getTime() < REPLY_WINDOW_MS);
  return NextResponse.json(
    {
      ok: true,
      chat: { ...chat, unread: 0, windowOpen, windowEndsAt: chat.lastInboundAt ? new Date(chat.lastInboundAt.getTime() + REPLY_WINDOW_MS) : null },
      messages: messages.map((m) => ({
        ...m,
        wamid: undefined,
        sentByName: m.sentByLogin ? nameOf.get(m.sentByLogin) || m.sentByLogin : null,
      })),
    },
    { headers: NO_CACHE }
  );
}

/** Responde em texto. Body: { text } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await whatsappInboxSession();
  if (!s) return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ ok: false, error: "Escreva a mensagem." }, { status: 400 });

  const chat = await prisma.whatsAppChat.findUnique({ where: { id }, select: { replyTo: true, lastInboundAt: true } });
  if (!chat) return NextResponse.json({ ok: false, error: "Conversa não encontrada." }, { status: 404 });
  if (!chat.lastInboundAt || Date.now() - chat.lastInboundAt.getTime() >= REPLY_WINDOW_MS) {
    return NextResponse.json({
      ok: false,
      error: "Passaram 24 h desde a última mensagem dessa pessoa. O WhatsApp só deixa responder quando ela escrever de novo.",
    });
  }

  const r = await sendWhatsAppText(chat.replyTo, text);
  const msg = await recordOutbound({
    to: chat.replyTo,
    type: "text",
    body: text,
    wamid: r.ok ? r.wamid : null,
    ok: r.ok,
    error: r.ok ? null : r.error,
    sentByLogin: s.login,
  });
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error, messageId: msg.id });
  return NextResponse.json({ ok: true, messageId: msg.id });
}
