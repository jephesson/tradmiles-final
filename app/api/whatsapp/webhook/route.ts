import { NextResponse } from "next/server";
import { verifyWebhookSignature } from "@/lib/whatsapp/cloud";
import { handleWebhook, type WaWebhook } from "@/lib/whatsapp/inbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A Meta chama uma vez ao salvar o webhook: devolve o desafio se o token bater. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
  if (
    expected &&
    url.searchParams.get("hub.mode") === "subscribe" &&
    url.searchParams.get("hub.verify_token") === expected
  ) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Mensagens recebidas e status (entregue/lida/falhou) chegam aqui. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let payload: WaWebhook;
  try {
    payload = JSON.parse(raw) as WaWebhook;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  try {
    await handleWebhook(payload);
  } catch (e) {
    console.error("[whatsapp webhook]", e);
    // 500 faz a Meta tentar de novo depois; mensagens repetidas são ignoradas pelo wamid.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
