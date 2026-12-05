import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionServer } from "@/lib/auth-server";
import { whatsappApiEnabled } from "@/lib/whatsapp/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Diz à tela se o WhatsApp oficial (Meta) já está configurado e quantas mensagens não foram lidas. */
export async function GET() {
  const session = await getSessionServer();
  if (!session?.id) return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
  const inbox = session.role === "admin" || session.role === "staff";
  const unread = inbox ? ((await prisma.whatsAppChat.aggregate({ _sum: { unread: true } }))._sum.unread ?? 0) : 0;
  return NextResponse.json(
    { ok: true, enabled: whatsappApiEnabled(), inbox, unread },
    { headers: { "Cache-Control": "no-store" } }
  );
}
