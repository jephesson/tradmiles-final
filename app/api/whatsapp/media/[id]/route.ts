import { prisma } from "@/lib/prisma";
import { downloadWhatsAppMedia } from "@/lib/whatsapp/cloud";
import { whatsappInboxSession } from "@/lib/whatsapp/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Foto/áudio/documento recebido: busca na Meta na hora (o arquivo não fica guardado aqui). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await whatsappInboxSession();
  if (!s) return new Response("Não autenticado", { status: 401 });
  const { id } = await ctx.params;
  const msg = await prisma.whatsAppMessage.findUnique({
    where: { id },
    select: { mediaId: true, mediaFilename: true },
  });
  if (!msg?.mediaId) return new Response("Sem mídia", { status: 404 });
  const r = await downloadWhatsAppMedia(msg.mediaId);
  if (!r.ok) return new Response(r.error, { status: 502 });
  const name = (msg.mediaFilename || "arquivo").replace(/[^\w.\- ]/g, "_");
  return new Response(r.bytes, {
    headers: {
      "Content-Type": r.mime,
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, max-age=86400",
    },
  });
}
