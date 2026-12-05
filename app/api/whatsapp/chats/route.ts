import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { whatsappApiEnabled } from "@/lib/whatsapp/cloud";
import { whatsappInboxSession } from "@/lib/whatsapp/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_CACHE = { "Cache-Control": "no-store" };

/** Lista de conversas, mais recentes primeiro. ?q= busca por nome ou número. */
export async function GET(req: Request) {
  const s = await whatsappInboxSession();
  if (!s) return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });

  const q = new URL(req.url).searchParams.get("q")?.trim() || "";
  const digits = q.replace(/\D/g, "");
  const where = q
    ? {
        OR: [
          { name: { contains: q, mode: "insensitive" as const } },
          { cedente: { nomeCompleto: { contains: q, mode: "insensitive" as const } } },
          ...(digits.length >= 4 ? [{ waId: { contains: digits } }] : []),
        ],
      }
    : {};

  const [chats, unread] = await Promise.all([
    prisma.whatsAppChat.findMany({
      where,
      orderBy: { lastMessageAt: "desc" },
      take: 200,
      select: {
        id: true,
        waId: true,
        name: true,
        lastMessageAt: true,
        lastMessagePreview: true,
        lastInboundAt: true,
        unread: true,
        cedente: { select: { id: true, nomeCompleto: true, identificador: true } },
      },
    }),
    prisma.whatsAppChat.aggregate({ _sum: { unread: true } }),
  ]);

  return NextResponse.json(
    { ok: true, enabled: whatsappApiEnabled(), unread: unread._sum.unread ?? 0, chats },
    { headers: NO_CACHE }
  );
}
