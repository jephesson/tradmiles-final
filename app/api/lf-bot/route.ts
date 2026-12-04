import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth-server";
import { LfBotError, lfBotGetStatus, lfBotSetEnabled } from "@/lib/lfbot/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_CACHE = { "Cache-Control": "no-store" };

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : "Erro ao falar com o bot.";
  if (msg === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401, headers: NO_CACHE });
  if (e instanceof LfBotError) {
    return NextResponse.json({ ok: false, code: e.code, error: msg }, { status: 200, headers: NO_CACHE });
  }
  return NextResponse.json({ ok: false, code: "FAILED", error: msg }, { status: 200, headers: NO_CACHE });
}

async function meta(team: string) {
  const row = await prisma.lfBotConnection.findUnique({
    where: { team },
    select: { connectedByLogin: true, connectedAt: true, lastToggleByLogin: true, lastToggleAt: true, lastToggleTo: true },
  });
  return row;
}

/** Status do bot LF Viagens (qualquer pessoa logada do time). */
export async function GET() {
  try {
    const s = await requireSession();
    if (s.role !== "admin" && s.role !== "staff") throw new Error("UNAUTHENTICATED");
    const status = await lfBotGetStatus(s.team);
    return NextResponse.json({ ok: true, data: { status, meta: await meta(s.team) } }, { headers: NO_CACHE });
  } catch (e) {
    return fail(e);
  }
}

/** Liga/desliga o bot. Body: { enabled: boolean } */
export async function POST(req: Request) {
  try {
    const s = await requireSession();
    if (s.role !== "admin" && s.role !== "staff") throw new Error("UNAUTHENTICATED");
    const body = await req.json().catch(() => ({}));
    if (typeof body?.enabled !== "boolean") {
      return NextResponse.json({ ok: false, error: "Informe enabled." }, { status: 400, headers: NO_CACHE });
    }
    const status = await lfBotSetEnabled(s.team, body.enabled);
    await prisma.lfBotConnection.update({
      where: { team: s.team },
      data: { lastToggleByLogin: s.login, lastToggleAt: new Date(), lastToggleTo: body.enabled },
    });
    return NextResponse.json({ ok: true, data: { status, meta: await meta(s.team) } }, { headers: NO_CACHE });
  } catch (e) {
    return fail(e);
  }
}
