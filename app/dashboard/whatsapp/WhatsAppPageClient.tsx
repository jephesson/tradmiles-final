"use client";

import { useRouter } from "next/navigation";
import WhatsAppInboxClient from "./WhatsAppInboxClient";

/** Endereço direto (/dashboard/whatsapp): mesma janela em tela cheia; fechar volta para o início. */
export default function WhatsAppPageClient() {
  const router = useRouter();
  return <WhatsAppInboxClient onClose={() => router.push("/dashboard")} />;
}
