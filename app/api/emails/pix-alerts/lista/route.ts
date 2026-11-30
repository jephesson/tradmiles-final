import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { readSessionCookie } from "@/lib/session";
import { locatorsFromImage, locatorsFromText } from "@/lib/pix/readPaymentList";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function bad(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/**
 * Lista do cliente (texto ou print) → vendas daqueles localizadores.
 * Devolve as pendentes (para marcar), as já pagas e os localizadores que não achou.
 */
export async function POST(req: Request) {
  const store = await cookies();
  const session = readSessionCookie(store.get("tm.session")?.value);
  if (!session?.id) return bad("Não autenticado", 401);

  const body = await req.json().catch(() => ({}));
  const text = String(body?.text || "").slice(0, 20_000);
  const image = String(body?.image || "");
  if (!text.trim() && !image) return bad("Cole o texto ou o print da lista do cliente.");
  if (image.length > 8_000_000) return bad("Imagem grande demais.");

  let locators = text.trim() ? locatorsFromText(text) : [];
  let via: "texto" | "ia" = "texto";
  if (image) {
    const fromImg = await locatorsFromImage(image);
    if (fromImg === null) return bad("Não consegui ler o print. Tente colar o texto.");
    locators = [...new Set([...locators, ...fromImg])];
    via = "ia";
  }
  if (!locators.length) return bad("Não achei localizadores nessa lista.");

  const sales = await prisma.sale.findMany({
    where: {
      cedente: { owner: { team: session.team } },
      paymentStatus: { in: ["PENDING", "PAID", "CANCELED"] },
      OR: locators.map((l) => ({ locator: { equals: l, mode: "insensitive" as const } })),
    },
    select: {
      id: true,
      numero: true,
      locator: true,
      totalCents: true,
      date: true,
      paymentStatus: true,
      clienteId: true,
      cliente: { select: { nome: true } },
    },
    orderBy: { date: "desc" },
  });

  const found = new Set(sales.map((s) => String(s.locator || "").toUpperCase()));
  return NextResponse.json({
    ok: true,
    via,
    locators,
    notFound: locators.filter((l) => !found.has(l)),
    sales: sales.map((s) => ({
      saleId: s.id,
      numero: s.numero,
      locator: s.locator,
      totalCents: s.totalCents,
      date: s.date.toISOString(),
      status: s.paymentStatus as "PENDING" | "PAID" | "CANCELED",
      clienteId: s.clienteId,
      clienteNome: s.cliente.nome,
    })),
  });
}
