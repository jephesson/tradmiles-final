"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Bell,
  CalendarDays,
  Home,
  LayoutDashboard,
  Mail,
  Menu,
  Percent,
  ShoppingBag,
  ShoppingCart,
  Trophy,
} from "lucide-react";
import { cn } from "@/lib/cn";
import EmailAlertasNav from "@/components/EmailAlertasNav";
import { useEmissorView } from "@/components/useEmissorView";
import { readViewAsEmissorClient, stopViewAsEmissor } from "@/lib/viewAsEmissor";
import { getSession, type Session } from "@/lib/auth";
import SessionIdleClock from "@/components/SessionIdleClock";
import { useDashboardNav } from "@/components/DashboardNavContext";
import LfBotNavPill from "@/components/home/LfBotNavPill";
import WhatsAppNavButton from "@/components/WhatsAppNavButton";

const NAVY = "#0c2340";

/** Navegação: abas com nome visível; a ativa ganha o traço azul-marinho na borda de baixo. */
const ITEMS = [
  {
    href: "/dashboard",
    label: "Início",
    icon: Home,
    match: (path: string) => path === "/dashboard" || path === "/dashboard/",
  },
  {
    href: "/dashboard/bonus",
    label: "Bônus",
    icon: Trophy,
    match: (path: string) => path.startsWith("/dashboard/bonus"),
  },
  {
    href: "/dashboard/agenda",
    label: "Agenda",
    icon: CalendarDays,
    match: (path: string) => path.startsWith("/dashboard/agenda"),
  },
  {
    href: "/dashboard/avisos",
    label: "Avisos",
    icon: Bell,
    match: (path: string) => path.startsWith("/dashboard/avisos"),
  },
  {
    href: "/dashboard/emails",
    label: "E-mail",
    icon: Mail,
    match: (path: string) => path.startsWith("/dashboard/emails"),
  },
  {
    href: "/dashboard/comissoes/funcionarios",
    label: "Comissão",
    icon: Percent,
    match: (path: string) => path.startsWith("/dashboard/comissoes/funcionarios"),
  },
] as const;

function isPainelVendas(path: string) {
  return path === "/dashboard/vendas" || path === "/dashboard/vendas/";
}

function userInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function roleLabel(role: Session["role"] | undefined) {
  if (role === "admin") return "Admin";
  if (role === "staff") return "Equipe";
  if (role === "socio") return "Sócio";
  if (role === "emissor") return "Emissor";
  return "";
}

function UserChip({ session }: { session: Session | null }) {
  if (!session) return null;
  return (
    <Link
      href="/dashboard/conta"
      className="flex min-w-0 items-center gap-2 rounded-xl p-1 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      title={`${session.name} (@${session.login}) — conta e senha`}
    >
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white"
        style={{ backgroundColor: NAVY }}
        aria-hidden
      >
        {userInitials(session.name)}
      </div>
      <div className="hidden min-w-0 max-w-[10rem] pr-1 leading-tight min-[1700px]:block">
        <div className="truncate text-[13px] font-semibold text-[#0c2340]">{session.name.split(" ")[0]}</div>
        <div className="truncate text-[11px] text-slate-500">{roleLabel(session.role)}</div>
      </div>
    </Link>
  );
}

export default function DashboardTopNav() {
  const pathname = usePathname() || "";
  const { open, setOpen } = useDashboardNav();
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [session, setSessionState] = useState<Session | null>(null);

  useEffect(() => {
    setSessionState(getSession());
  }, []);

  useEffect(() => {
    let alive = true;

    async function load() {
      // Emissor não vê o painel de vendas.
      if (getSession()?.role === "emissor" || readViewAsEmissorClient()) return;
      try {
        const res = await fetch("/api/vendas/pending-count", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!alive) return;
        if (res.ok && json?.ok) setPendingCount(Number(json.count) || 0);
      } catch {
        if (alive) setPendingCount(null);
      }
    }

    void load();
    const t = window.setInterval(() => void load(), 60_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);

    return () => {
      alive = false;
      window.clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [pathname]);

  const isSocioUser = session?.role === "socio";
  const { asEmissor, preview } = useEmissorView();
  const pending = pendingCount ?? 0;
  const hasPending = pending > 0;
  const painelActive = isPainelVendas(pathname);

  const tabClass = (active: boolean) =>
    cn(
      "relative inline-flex h-14 shrink-0 items-center gap-1.5 px-2 text-[13.5px] 2xl:px-3 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500",
      "after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-t-full after:transition-colors",
      active ? "text-[#0c2340] after:bg-[#0c2340]" : "text-slate-500 after:bg-transparent hover:text-[#0c2340] hover:after:bg-slate-200"
    );

  return (
    <header className="relative z-50 shrink-0 border-b border-slate-200 bg-white">
      <div className="flex h-14 items-center gap-1 pl-2 pr-2 sm:pl-3 sm:pr-4">
        <button
          type="button"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
          aria-label={open ? "Fechar menu" : "Abrir menu"}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Menu className="h-6 w-6" />
        </button>

        <Link
          href="/dashboard"
          className="mr-2 flex shrink-0 items-center gap-2 rounded-lg pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 lg:mr-3"
        >
          {/* Só o símbolo do logo (o PNG tem margem e o nome escrito embaixo) */}
          <span className="relative block h-9 w-9 shrink-0 overflow-hidden" aria-hidden>
            <Image
              src="/trademiles.png"
              alt=""
              width={92}
              height={92}
              unoptimized
              className="absolute left-[-28px] top-[-18px] h-[92px] w-[92px] max-w-none"
            />
          </span>
          <span className="text-[16px] font-bold tracking-tight lg:hidden xl:inline">
            <span className="text-[#123c7a]">Trade</span>
            <span className="text-[#159a93]">Miles</span>
          </span>
        </Link>

        {asEmissor ? (
          <nav className="hidden min-w-0 flex-1 items-center lg:flex" aria-label="Atalhos do emissor">
            {[
              { href: "/dashboard/vendas/nova", label: "Efetuar venda" },
              { href: "/dashboard/painel-emissoes", label: "Painel de emissões" },
              { href: "/dashboard/fila-assinatura", label: "Fila de assinatura" },
              { href: "/dashboard/meus-ganhos", label: "Meus ganhos" },
              { href: "/dashboard/agenda", label: "Agenda" },
            ].map((item) => (
              <Link key={item.href} href={item.href} className={tabClass(pathname.startsWith(item.href))}>
                {item.label}
              </Link>
            ))}
          </nav>
        ) : isSocioUser ? (
          <div className="hidden min-w-0 flex-1 text-[13.5px] font-semibold text-[#0c2340] lg:block">Dívida cartões</div>
        ) : (
          <>
            <nav className="hidden min-w-0 items-center lg:flex" aria-label="Navegação principal">
              {ITEMS.map((item) => {
                const active = item.match(pathname);
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} className={tabClass(active)} aria-current={active ? "page" : undefined}>
                    <Icon className="hidden h-4 w-4 shrink-0 min-[1600px]:block" aria-hidden />
                    <span className="whitespace-nowrap">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="ml-auto hidden items-center gap-1 lg:flex">
              <EmailAlertasNav />
              <WhatsAppNavButton />
              <LfBotNavPill />
            </div>

            <span className="mx-2 hidden h-7 w-px bg-slate-200 lg:block" aria-hidden />

            <div className="hidden items-center gap-2 lg:flex" aria-label="Vendas e compras">
              <Link
                href="/dashboard/vendas"
                title={
                  hasPending
                    ? `${pending} venda${pending === 1 ? "" : "s"} esperando pagamento`
                    : "Nenhuma venda esperando pagamento"
                }
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
                  painelActive
                    ? "bg-sky-50 text-sky-800 ring-sky-300"
                    : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50 hover:text-[#0c2340]"
                )}
              >
                <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden />
                <span className="whitespace-nowrap">
                  <span className="hidden 2xl:inline">Painel de vendas</span>
                  <span className="2xl:hidden">Vendas</span>
                </span>
                <span
                  className={cn(
                    "inline-flex min-w-[1.4rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none",
                    hasPending ? "tm-badge-pop bg-sky-600 text-white" : "bg-slate-100 text-slate-500"
                  )}
                >
                  {pendingCount == null ? "…" : pending}
                </span>
              </Link>

              <Link
                href="/dashboard/compras/nova"
                title="Comprar"
                aria-label="Comprar"
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
                  pathname.startsWith("/dashboard/compras")
                    ? "bg-slate-100 text-[#0c2340] ring-slate-300"
                    : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50 hover:text-[#0c2340]"
                )}
              >
                <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden />
                <span className="hidden whitespace-nowrap xl:inline">Comprar</span>
              </Link>

              <Link
                href="/dashboard/vendas/nova"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-bold text-white shadow-sm transition-colors hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
                style={{ backgroundColor: NAVY }}
              >
                <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden />
                <span className="whitespace-nowrap">Vender</span>
              </Link>
            </div>
          </>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1 pl-1 lg:ml-2 lg:border-l lg:border-slate-200 lg:pl-3">
          <div className="hidden lg:block">
            <SessionIdleClock />
          </div>
          <UserChip session={session} />
        </div>
      </div>
      {preview ? (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-400 px-3 py-1.5 text-center text-[12.5px] font-semibold text-amber-950">
          <span>
            Você está vendo como <b>{preview.name}</b> (emissor). É só visualização: o que fizer aqui vale como você.
          </span>
          <button
            type="button"
            onClick={() => {
              stopViewAsEmissor();
              window.location.href = "/dashboard/emissores";
            }}
            className="rounded-full bg-amber-950 px-3 py-0.5 text-[12px] font-bold text-amber-50 hover:bg-amber-900"
          >
            Sair da visualização
          </button>
        </div>
      ) : null}
    </header>
  );
}
