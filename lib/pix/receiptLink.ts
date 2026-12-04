import { createHmac, timingSafeEqual } from "node:crypto";
import { sessionSecret } from "@/lib/session-secret";

/**
 * Link público do comprovante de PIX do cedente: /comprovante/<id>.<assinatura>.
 * A assinatura (HMAC com o segredo do sistema) impede adivinhar o comprovante de outra pessoa.
 */
function sign(id: string) {
  return createHmac("sha256", sessionSecret()).update(`receipt:${id}`).digest("base64url").slice(0, 22);
}

export function receiptToken(commissionId: string) {
  return `${commissionId}.${sign(commissionId)}`;
}

/** Devolve o id da comissão se a assinatura confere; senão null. */
export function verifyReceiptToken(token: string): string | null {
  const raw = decodeURIComponent(String(token || ""));
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) return null;
  const expected = sign(id);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return id;
}

export function receiptPublicUrl(origin: string, commissionId: string) {
  return `${origin.replace(/\/+$/, "")}/comprovante/${receiptToken(commissionId)}`;
}
