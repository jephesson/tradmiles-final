"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";
import WhatsAppInboxClient, { COMPANY_NAME, CompanyAvatar } from "@/app/dashboard/whatsapp/WhatsAppInboxClient";

/**
 * Atalho da barra superior para o WhatsApp da empresa: foto e nome da empresa, número de
 * mensagens não lidas, e um clique abre as conversas em tela cheia.
 */
export default function WhatsAppNavButton() {
  const pathname = usePathname();
  const [state, setState] = useState<{ inbox: boolean; unread: number } | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp/status", { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (j?.ok) setState({ inbox: Boolean(j.inbox), unread: Number(j.unread) || 0 });
    } catch {
      /* tenta de novo no próximo ciclo */
    }
  }, []);

  useEffect(() => {
    const t0 = window.setTimeout(() => void load(), 0);
    const t = window.setInterval(() => void load(), 30_000);
    window.addEventListener("focus", load);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(t);
      window.removeEventListener("focus", load);
    };
  }, [load, pathname]);

  const close = useCallback(() => {
    setOpen(false);
    void load();
  }, [load]);

  if (!state?.inbox) return null;
  const n = state.unread;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={n ? `${n} mensage${n === 1 ? "m" : "ns"} não lida${n === 1 ? "" : "s"} no WhatsApp da empresa` : "Abrir o WhatsApp da empresa"}
        className={cn(
          "relative inline-flex h-10 items-center gap-2 rounded-full py-1 pl-1 pr-1 text-left ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 2xl:pr-3",
          n ? "bg-emerald-50 ring-emerald-300 hover:bg-emerald-100" : "bg-white ring-slate-200 hover:bg-slate-50"
        )}
      >
        <span className="relative shrink-0">
          <CompanyAvatar className="h-8 w-8" />
          {/* Símbolo do WhatsApp no canto da foto da empresa */}
          <span className="absolute -bottom-0.5 -right-1 grid h-[18px] w-[18px] place-items-center rounded-full bg-[#25D366] text-white ring-2 ring-white">
            <WhatsAppIcon className="h-[11px] w-[11px]" />
          </span>
        </span>
        <span className="hidden leading-tight 2xl:block">
          <span className="flex items-center gap-1 text-[12.5px] font-bold text-[#0c2340]">
            <WhatsAppIcon className="h-3 w-3 text-[#25D366]" />
            WhatsApp
          </span>
          <span className="block text-[11px] text-slate-500">{COMPANY_NAME}</span>
        </span>
        {n ? (
          <span className="absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-emerald-600 px-1 text-[10.5px] font-bold text-white ring-2 ring-white">
            {n > 99 ? "99+" : n}
          </span>
        ) : null}
      </button>
      {open ? createPortal(<WhatsAppInboxClient onClose={close} />, document.body) : null}
    </>
  );
}
