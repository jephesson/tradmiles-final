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

const NAVY = "#0c2340";

const ITEMS = [
  {
    href: "/dashboard",
    label: "Página inicial",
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
] as const;

const ACTION_ITEMS = [
  {
    href: "/dashboard/vendas/nova",
    label: "Vender",
    icon: ShoppingBag,
    match: (path: string) => path.startsWith("/dashboard/vendas/nova"),
  },
  {
    href: "/dashboard/compras/nova",
    label: "Comprar",
    icon: ShoppingCart,
    match: (path: string) => path.startsWith("/dashboard/compras"),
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
      className="flex min-w-0 max-w-[16rem] items-center gap-2.5 rounded-2xl bg-white/10 px-1.5 py-1.5 ring-1 ring-white/15 transition hover:bg-white/15 sm:px-2"
      title="Conta e senha"
    >
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 text-[12px] font-bold tracking-tight text-white shadow-inner"
        aria-hidden
      >
        {userInitials(session.name)}
      </div>
      <div className="hidden min-w-0 leading-tight min-[1800px]:block">
        <div className="truncate text-[13px] font-semibold text-white">{session.name}</div>
        <div className="mt-0.5 truncate text-[10px] text-white/70">
          @{session.login}
          <span className="mx-1 text-white/35">·</span>
          {roleLabel(session.role)}
        </div>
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

  return (
    <header
      className="relative z-50 shrink-0 border-b border-white/10 shadow-[0_10px_30px_-14px_rgba(12,35,64,0.55)]"
      style={{ background: `linear-gradient(90deg, #081a31 0%, ${NAVY} 45%, #11325c 100%)` }}
    >
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-sky-300/30 to-transparent" aria-hidden />
      <div className="flex h-14 items-center gap-2 px-2 sm:gap-3 sm:px-4">
        <button
          type="button"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/90 hover:bg-white/10 lg:hidden"
          aria-label={open ? "Fechar menu" : "Abrir menu"}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Menu className="h-6 w-6" />
        </button>
        <Link href="/dashboard" className="flex min-w-0 shrink-0 items-center gap-2.5 pr-2 lg:border-r lg:border-white/10 lg:pr-4">
          <Image
            src="/trademiles.png"
            alt=""
            width={36}
            height={36}
            unoptimized
            className="h-8 w-8 object-contain lg:h-9 lg:w-9"
          />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[13px] font-semibold tracking-tight text-white">TradeMiles</div>
            <div className="hidden text-[10px] text-white/55 lg:block">Vias Aéreas</div>
          </div>
        </Link>

        {asEmissor ? (
          <nav className="hidden min-w-0 flex-1 items-center gap-1 lg:flex" aria-label="Atalhos do emissor">
            {[
              { href: "/dashboard/vendas/nova", label: "Efetuar venda" },
              { href: "/dashboard/painel-emissoes", label: "Painel de emissões" },
              { href: "/dashboard/fila-assinatura", label: "Fila de assinatura" },
              { href: "/dashboard/meus-ganhos", label: "Meus ganhos" },
              { href: "/dashboard/agenda", label: "Agenda" },
            ].map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[12.5px] font-bold transition-colors",
                    active
                      ? "bg-emerald-500 text-white shadow-sm"
                      : "bg-emerald-400/15 text-emerald-100 ring-1 ring-emerald-300/20 hover:bg-emerald-400/25"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        ) : isSocioUser ? (
          <div className="hidden min-w-0 flex-1 text-sm font-semibold text-white lg:block">
            Dívida cartões
          </div>
        ) : (
          <nav className="hidden min-w-0 flex-1 items-center gap-2 lg:flex" aria-label="Atalhos principais">
            {/* Navegação: grupo discreto; rótulos aparecem em telas largas (ícone + dica nas menores) */}
            <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-white/[0.06] p-1 ring-1 ring-white/10">
              {ITEMS.map((item) => {
                const active = item.match(pathname);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.label}
                    aria-label={item.label}
                    className={cn(
                      "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-semibold transition-colors",
                      active ? "bg-white text-[#0c2340] shadow-sm" : "text-white/70 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className={cn("whitespace-nowrap", active ? "inline" : "hidden min-[1800px]:inline")}>{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <EmailAlertasNav />

            <div className="ml-auto flex min-w-0 items-center gap-1.5">
              <Link
                href="/dashboard/vendas"
                title={
                  hasPending
                    ? `${pending} venda${pending === 1 ? "" : "s"} pendente${pending === 1 ? "" : "s"} de pagamento`
                    : "Nenhuma venda pendente de pagamento"
                }
                className={cn(
                  "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-bold transition-all",
                  hasPending
                    ? cn("bg-sky-500 text-white shadow-md shadow-sky-900/30 ring-2 ring-sky-300/50", "tm-pending-glow")
                    : painelActive
                      ? "bg-sky-500 text-white"
                      : "bg-sky-400/10 text-sky-100 ring-1 ring-sky-300/25 hover:bg-sky-400/20"
                )}
              >
                <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden />
                <span className="whitespace-nowrap">
                  <span className="hidden xl:inline">Painel de vendas</span>
                  <span className="xl:hidden">Vendas</span>
                </span>
                <span
                  className={cn(
                    "inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none",
                    hasPending ? "tm-badge-pop bg-white text-sky-700" : "bg-white/15 text-sky-50"
                  )}
                >
                  {pendingCount == null ? "…" : pending}
                </span>
              </Link>

              {/* Ações: Vender em destaque, as outras discretas */}
              <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-400/[0.08] p-1 ring-1 ring-emerald-300/20">
                {ACTION_ITEMS.map((item, i) => {
                  const active = item.match(pathname);
                  const Icon = item.icon;
                  const primary = i === 0;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.label}
                      className={cn(
                        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-bold transition-colors",
                        primary
                          ? "bg-emerald-500 text-white shadow-sm shadow-emerald-950/40 hover:bg-emerald-400"
                          : active
                            ? "bg-emerald-500/80 text-white"
                            : "text-emerald-100/85 hover:bg-emerald-400/15 hover:text-white"
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden />
                      <span className={cn("whitespace-nowrap", primary ? "inline" : "hidden 2xl:inline")}>{item.label}</span>
                    </Link>
                  );
                })}
              </div>

              <LfBotNavPill />
            </div>
          </nav>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2 pl-1 lg:ml-0 lg:border-l lg:border-white/10 lg:pl-3">
          <div className="hidden xl:block">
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
