import { NextResponse } from "next/server";
import { getSessionServer } from "@/lib/auth-server";
import { loadCedenteCommissionReceipt, sendCedenteCommissionReceiptByApi } from "@/lib/pix/cedenteCommissionReceipt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Envia o comprovante do PIX ao cedente pelo WhatsApp oficial (sem abrir o WhatsApp de ninguém). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionServer();
  if (!session?.id) return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });

  const { id } = await ctx.params;
  const row = await loadCedenteCommissionReceipt(id);
  if (!row) return NextResponse.json({ ok: false, error: "Comissão não encontrada." }, { status: 404 });

  const r = await sendCedenteCommissionReceiptByApi(row, new URL(req.url).origin, session.login);
  if (!r.ok) {
    return NextResponse.json({ ok: false, error: r.error, noPhone: Boolean(r.noPhone) }, { status: 200 });
  }
  return NextResponse.json({ ok: true });
}
