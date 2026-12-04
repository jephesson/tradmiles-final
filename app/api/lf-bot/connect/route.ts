import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-server";
import { LfBotError, lfBotConnect } from "@/lib/lfbot/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Recebe da extensão a sessão do painel do bot (cookies de chatbot.lfviagens.com)
 * e guarda criptografada para o time inteiro usar. Body: { cookies: [{ name, value }] }
 */
export async function POST(req: Request) {
  try {
    const s = await requireSession();
    if (s.role !== "admin" && s.role !== "staff") throw new Error("UNAUTHENTICATED");
    const body = await req.json().catch(() => ({}));
    const cookies = Array.isArray(body?.cookies) ? body.cookies.slice(0, 40) : [];
    const status = await lfBotConnect(s.team, s.login, cookies);
    return NextResponse.json({ ok: true, data: { status } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro ao conectar o bot.";
    if (msg === "UNAUTHENTICATED") return NextResponse.json({ ok: false, error: "Faça login no TradeMiles." }, { status: 401 });
    return NextResponse.json({ ok: false, code: e instanceof LfBotError ? e.code : "FAILED", error: msg }, { status: 400 });
  }
}
