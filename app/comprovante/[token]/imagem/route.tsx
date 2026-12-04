import { NextResponse } from "next/server";
import { loadCedenteCommissionReceipt } from "@/lib/pix/cedenteCommissionReceipt";
import { verifyReceiptToken } from "@/lib/pix/receiptLink";
import { loadReceiptLogo, renderCommissionReceiptImage } from "@/lib/pix/receiptImage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Imagem pública do comprovante (o link é assinado). É a prévia que aparece no WhatsApp. */
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const id = verifyReceiptToken(token);
  if (!id) return new NextResponse("Comprovante não encontrado.", { status: 404 });

  const row = await loadCedenteCommissionReceipt(id);
  if (!row || row.status === "CANCELED") return new NextResponse("Comprovante não encontrado.", { status: 404 });

  const img = renderCommissionReceiptImage(row, await loadReceiptLogo(req));
  const body = await img.arrayBuffer();
  return new NextResponse(body, {
    headers: {
      "Content-Type": "image/png",
      // Curto: um comprovante "em aprovação" vira "aprovado" depois.
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
