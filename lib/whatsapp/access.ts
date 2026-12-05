import "server-only";
import { getSessionServer } from "@/lib/auth-server";

/** Quem pode ler e responder as conversas do WhatsApp da empresa. */
export async function whatsappInboxSession() {
  const s = await getSessionServer();
  if (!s?.id) return null;
  if (s.role !== "admin" && s.role !== "staff") return null;
  return s;
}
