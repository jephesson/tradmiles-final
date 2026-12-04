import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { loadCedenteCommissionReceipt } from "@/lib/pix/cedenteCommissionReceipt";
import { verifyReceiptToken } from "@/lib/pix/receiptLink";

export const dynamic = "force-dynamic";

function fmtMoney(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

async function load(token: string) {
  const id = verifyReceiptToken(token);
  if (!id) return null;
  const row = await loadCedenteCommissionReceipt(id);
  if (!row || row.status === "CANCELED") return null;
  return row;
}

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "www.trademiles.com.br";
  const proto = h.get("x-forwarded-proto") || "https";
  return `${proto}://${host}`;
}

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const row = await load(token);
  if (!row) return { title: "Comprovante", robots: { index: false, follow: false } };
  const paid = row.status === "PAID" || row.pix?.status === "PAID";
  const title = `Comprovante de PIX · ${fmtMoney(row.amountCents)}`;
  const description = `${row.cedente.nomeCompleto} · ${paid ? "Pagamento aprovado" : "Em aprovação"} · Vias Aéreas`;
  const image = `${await origin()}/comprovante/${encodeURIComponent(token)}/imagem`;
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      siteName: "Vias Aéreas",
      type: "website",
      images: [{ url: image, width: 1080, height: 1500, alt: title }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

/** Página pública do comprovante: só a imagem, centralizada. */
export default async function ComprovantePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await load(token);
  if (!row) notFound();
  const src = `/comprovante/${encodeURIComponent(token)}/imagem`;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-slate-100 p-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={`Comprovante de PIX de ${fmtMoney(row.amountCents)}`} className="w-full max-w-md rounded-3xl shadow-xl" />
      <a href={src} download="comprovante-pix.png" className="text-sm font-medium text-slate-600 underline">
        Baixar imagem
      </a>
    </main>
  );
}
