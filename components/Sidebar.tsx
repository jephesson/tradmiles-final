"use client";

import Link from "next/link";
import Image from "next/image";
import {
  usePathname,
  useRouter,
  useSearchParams,
  type ReadonlyURLSearchParams,
} from "next/navigation";
import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, LogOut, Settings, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { EXTENSION_SEEN_KEY, EXTENSION_VERSION } from "@/lib/extensaoLatam";
import { useEmissorView } from "@/components/useEmissorView";
import { getSession, setSession, signOut, type Session } from "@/lib/auth";
import { useDashboardNav } from "@/components/DashboardNavContext";

const NavChrome = createContext({ mobile: false });
function useNavChrome() {
  return useContext(NavChrome);
}

const STRICT_NOQUERY_ACTIVE_PATHS = new Set<string>([
  "/dashboard/cedentes/visualizar",
  "/dashboard/emissoes",
  "/dashboard/painel-emissoes",
  "/dashboard/clubes",
]);

const VISUALIZAR_PONTOS_PATH = "/dashboard/cedentes/visualizar";

type Accent =
  | "sky"
  | "emerald"
  | "amber"
  | "teal"
  | "rose"
  | "orange"
  | "lime"
  | "cyan"
  | "blue"
  | "violet"
  | "slate";

const ACCENTS: Record<
  Accent,
  { accent: string; soft: string; text: string; border: string }
> = {
  sky: {
    accent: "#0ea5e9",
    soft: "rgba(14,165,233,0.12)",
    text: "#075985",
    border: "rgba(14,165,233,0.35)",
  },
  emerald: {
    accent: "#10b981",
    soft: "rgba(16,185,129,0.12)",
    text: "#065f46",
    border: "rgba(16,185,129,0.35)",
  },
  amber: {
    accent: "#f59e0b",
    soft: "rgba(245,158,11,0.14)",
    text: "#92400e",
    border: "rgba(245,158,11,0.35)",
  },
  teal: {
    accent: "#14b8a6",
    soft: "rgba(20,184,166,0.12)",
    text: "#0f766e",
    border: "rgba(20,184,166,0.35)",
  },
  rose: {
    accent: "#f43f5e",
    soft: "rgba(244,63,94,0.12)",
    text: "#9f1239",
    border: "rgba(244,63,94,0.35)",
  },
  orange: {
    accent: "#f97316",
    soft: "rgba(249,115,22,0.14)",
    text: "#9a3412",
    border: "rgba(249,115,22,0.35)",
  },
  lime: {
    accent: "#84cc16",
    soft: "rgba(132,204,22,0.14)",
    text: "#3f6212",
    border: "rgba(132,204,22,0.35)",
  },
  cyan: {
    accent: "#06b6d4",
    soft: "rgba(6,182,212,0.12)",
    text: "#0e7490",
    border: "rgba(6,182,212,0.35)",
  },
  blue: {
    accent: "#3b82f6",
    soft: "rgba(59,130,246,0.12)",
    text: "#1e40af",
    border: "rgba(59,130,246,0.35)",
  },
  violet: {
    accent: "#8b5cf6",
    soft: "rgba(139,92,246,0.12)",
    text: "#5b21b6",
    border: "rgba(139,92,246,0.35)",
  },
  slate: {
    accent: "#64748b",
    soft: "rgba(100,116,139,0.12)",
    text: "#334155",
    border: "rgba(100,116,139,0.35)",
  },
};

function accentStyle(accent?: Accent): CSSProperties {
  const a = ACCENTS[accent || "slate"];
  return {
    "--accent": a.accent,
    "--accent-soft": a.soft,
    "--accent-text": a.text,
    "--accent-border": a.border,
  } as CSSProperties;
}

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const [session, setSessionState] = useState<Session | null>(() =>
    typeof window === "undefined" ? null : getSession()
  );
  const { asEmissor } = useEmissorView();

  useEffect(() => {
    const fromStorage = getSession();
    setSessionState(fromStorage);
    const roleOk =
      fromStorage?.role === "admin" ||
      fromStorage?.role === "staff" ||
      fromStorage?.role === "socio" ||
      fromStorage?.role === "emissor";
    if (roleOk) return;

    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/auth/me", { credentials: "include" });
        const j = await r.json().catch(() => ({}));
        if (cancelled || !j?.ok || !j?.data?.session) return;
        setSession(j.data.session);
        setSessionState(j.data.session);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* =========================
   * ROTAS
   * ========================= */

  const isPontosVisualizarRoute = pathname.startsWith(VISUALIZAR_PONTOS_PATH);

  // Cedentes raros: ficam em Outros (não no menu principal de Cadastro).
  const isCedentesOutrosRoute =
    pathname.startsWith("/dashboard/cedentes/importar") ||
    pathname.startsWith("/dashboard/cedentes/novo");

  // ✅ Cadastro NÃO deve “pegar” Visualizar cedentes nem os itens movidos p/ Outros
  const isAfiliadosRoute = pathname.startsWith("/dashboard/afiliados");

  const isPendenciasRoute =
    pathname.startsWith("/dashboard/cedentes/latam-pendente") ||
    pathname.startsWith("/dashboard/cedentes/smiles-pendente") ||
    pathname.startsWith("/dashboard/cedentes/livelo-pendente");

  const isCadastroRoute =
    (pathname.startsWith("/dashboard/cedentes") &&
      !isPontosVisualizarRoute &&
      !isCedentesOutrosRoute &&
      !isPendenciasRoute) ||
    pathname.startsWith("/dashboard/clientes") ||
    pathname.startsWith("/dashboard/funcionarios") ||
    pathname.startsWith("/dashboard/socios") ||
    pathname.startsWith("/dashboard/emissores") ||
    pathname.startsWith("/dashboard/bloqueios");

  const isIndicacoesRoute = pathname.startsWith("/dashboard/indicacoes");
  const isRedeRoute = pathname.startsWith("/dashboard/rede");

  const isComprasRoute = pathname.startsWith("/dashboard/compras");
  const isVendasRoute = pathname.startsWith("/dashboard/vendas");
  const isCheckLocalizadorRoute = pathname.startsWith(
    "/dashboard/check-localizador"
  );
  const isClubesRoute = pathname.startsWith("/dashboard/clubes");

  // ✅ Gestão de pontos engloba Visualizar, Compras, Vendas e Clubes
  const isCotacaoPassagensRoute = pathname.startsWith("/dashboard/cotacao-passagens");

  const isGestaoPontosRoute =
    isPontosVisualizarRoute ||
    isComprasRoute ||
    isVendasRoute ||
    isClubesRoute ||
    isCheckLocalizadorRoute ||
    isCotacaoPassagensRoute;

  // ✅ Lucros/Comissões
  const isLucrosRoute =
    pathname.startsWith("/dashboard/lucros") ||
    pathname.startsWith("/dashboard/comissoes");

  // ✅ RESUMO (link mantém /dashboard/resumo)
  const isResumoRoute = pathname.startsWith("/dashboard/resumo");

  // ✅ ANÁLISE & ESTRATÉGIA
  const isEstrategiaCompraRoute = pathname.startsWith(
    "/dashboard/estrategia-compra"
  );

  const isContasSelecionadasRoute = pathname.startsWith(
    "/dashboard/contas-selecionadas"
  );
  const isContasSelecionadasLatamRoute = pathname.startsWith(
    "/dashboard/contas-selecionadas/latam"
  );
  const isContasSelecionadasSmilesRoute = pathname.startsWith(
    "/dashboard/contas-selecionadas/smiles"
  );

  // ✅ NOVO: Livelo em Contas selecionadas
  const isContasSelecionadasLiveloRoute = pathname.startsWith(
    "/dashboard/contas-selecionadas/livelo"
  );

  // ✅ NOVO: Análise de dados
  const isAnaliseDadosRoute = pathname.startsWith("/dashboard/analise-dados");

  const isAnaliseRoute =
    isEstrategiaCompraRoute || isContasSelecionadasRoute || isAnaliseDadosRoute;

  // ✅ FINANCEIRO
  const isDividasRoute = pathname.startsWith("/dashboard/dividas");

  // ✅ NOVO: Dívidas a receber (ROTA SEPARADA, não mistura com /recebimentos)
  const isDividasAReceberRoute = pathname.startsWith(
    "/dashboard/dividas-a-receber"
  );

  const isImpostosRoute = pathname.startsWith("/dashboard/impostos");

  // ✅ NOVO: Caixa imediato
  const isCaixaImediatoRoute = pathname.startsWith("/dashboard/caixa-imediato");

  // ✅ NOVO: Prejuízo
  const isPrejuizoRoute = pathname.startsWith("/dashboard/prejuizo");
  const isDespesasRoute = pathname.startsWith("/dashboard/despesas");
  const isCaixaViasAereasRoute = pathname.startsWith("/dashboard/caixa-vias-aereas");
  const isDividasCartoesRoute = pathname.startsWith("/dashboard/dividas-cartoes");

  const isDadosContabeisRoute = pathname.startsWith("/dashboard/dados-contabeis");
  const isContabilidadeRoute = isDadosContabeisRoute || isImpostosRoute;

  const isFinanceiroRoute =
    isDividasRoute ||
    isDividasAReceberRoute ||
    isDespesasRoute ||
    isImpostosRoute ||
    isResumoRoute ||
    isCaixaImediatoRoute ||
    isPrejuizoRoute ||
    isDadosContabeisRoute ||
    isCaixaViasAereasRoute ||
    isDividasCartoesRoute;

  // ✅ IMPORTAÇÕES (fora do Gestor de emissões)
  const isImportacoesRoute = pathname.startsWith("/dashboard/importacoes");
  const isImportacoesEmissoesLatamRoute = pathname.startsWith(
    "/dashboard/emissoes/import-latam"
  );
  const isImportacoesEmissoesSubRoute = isImportacoesEmissoesLatamRoute;

  // ✅ Painel de Emissões (novo)
  const isPainelEmissoesRoute = pathname.startsWith(
    "/dashboard/painel-emissoes"
  );

  // ✅ GESTOR DE EMISSÕES (exclui importação)
  const isEmissoesBaseRoute =
    pathname === "/dashboard/emissoes" ||
    pathname.startsWith("/dashboard/emissoes/");
  const isEmissoesRoute =
    isEmissoesBaseRoute && !isImportacoesEmissoesLatamRoute;

  const isGestorEmissoesRoute = isEmissoesRoute || isPainelEmissoesRoute;

  // ✅ Rotas de comissões (subitens)
  const isComissoesCedentesRoute = pathname.startsWith(
    "/dashboard/comissoes/cedentes"
  );
  const isComissoesFuncionariosRoute = pathname.startsWith(
    "/dashboard/comissoes/funcionarios"
  );
  const isComissoesAfiliadosRoute = pathname.startsWith(
    "/dashboard/comissoes/afiliados"
  );
  const isComissoesSubRoute =
    isComissoesCedentesRoute ||
    isComissoesFuncionariosRoute ||
    isComissoesAfiliadosRoute;

  // ✅ Rotas / queries do submenu "Emissões por cedente"
  const isEmissoesBasePath = pathname === "/dashboard/emissoes";
  const programaEmissoes = (search?.get("programa") || "").toLowerCase();
  const isEmissoesUltimas = isEmissoesBasePath && programaEmissoes === "";
  const isEmissoesLatam = isEmissoesBasePath && programaEmissoes === "latam";
  const isEmissoesSmiles = isEmissoesBasePath && programaEmissoes === "smiles";

  // ✅ Rotas / queries do submenu "Painel de Emissões"
  const isPainelBasePath = pathname === "/dashboard/painel-emissoes";
  const programaPainel = (search?.get("programa") || "").toLowerCase();
  const isPainelLatam =
    isPainelBasePath && (programaPainel === "" || programaPainel === "latam");

  // ✅ NOVO: Protocolos
  const isProtocolosRoute = pathname.startsWith("/dashboard/protocolos");

  // ✅ NOVO: Grupo VIP WhatsApp
  const isGrupoVipWhatsappRoute = pathname.startsWith("/dashboard/grupo-vip-whatsapp");

  // ✅ NOVO: OUTROS
  const isAutomacaoRoute = pathname.startsWith("/dashboard/automacao");
  const isWalletRoute = pathname.startsWith("/dashboard/wallet");

  // ✅ NOVO: Anotações
  const isAnotacoesRoute = pathname.startsWith("/dashboard/anotacoes");

  // ✅ NOVO: Atualização dos termos (em OUTROS)
  const isAtualizacaoTermosRoute = pathname.startsWith(
    "/dashboard/atualizacao-termos"
  );

  // ✅ NOVO: Horário biometria (em OUTROS)
  const isHorarioBiometriaRoute = pathname.startsWith(
    "/dashboard/horario-biometria"
  );

  const isExtensaoLatamRoute = pathname.startsWith("/dashboard/extensao-latam");
  const isTelegramRoute = pathname.startsWith("/dashboard/telegram");
  const isCartaoViasRoute = pathname.startsWith("/dashboard/cartao-vias-aereas");

  // ✅ NOVO: Emissões no balcão
  const isEmissoesBalcaoRoute = pathname.startsWith(
    "/dashboard/emissoes-balcao"
  );

  const isOutrosRoute =
    isAutomacaoRoute ||
    isWalletRoute ||
    isGrupoVipWhatsappRoute ||
    isAnotacoesRoute ||
    isAtualizacaoTermosRoute ||
    isHorarioBiometriaRoute ||
    isExtensaoLatamRoute ||
    isTelegramRoute ||
    isCartaoViasRoute ||
    isImportacoesRoute ||
    isImportacoesEmissoesLatamRoute ||
    isProtocolosRoute ||
    isCedentesOutrosRoute ||
    isIndicacoesRoute ||
    isAfiliadosRoute ||
    isPendenciasRoute;

  /* =========================
   * ACCORDIONS
   * ========================= */
  const [openCadastro, setOpenCadastro] = useState(isCadastroRoute);

  const [openIndicacoes, setOpenIndicacoes] = useState(isIndicacoesRoute);
  const [openRede, setOpenRede] = useState(isRedeRoute);
  const [openPendencias, setOpenPendencias] = useState(isPendenciasRoute);

  const [openCedentes, setOpenCedentes] = useState(
    (pathname.startsWith("/dashboard/cedentes") &&
      !isPontosVisualizarRoute &&
      !isPendenciasRoute &&
      !isCedentesOutrosRoute) ||
      pathname.startsWith("/dashboard/bloqueios")
  );

  const [openFuncionarios, setOpenFuncionarios] = useState(
    pathname.startsWith("/dashboard/funcionarios")
  );
  const [openSocios, setOpenSocios] = useState(pathname.startsWith("/dashboard/socios"));
  const [openEmissores, setOpenEmissores] = useState(pathname.startsWith("/dashboard/emissores"));
  const [openClientes, setOpenClientes] = useState(
    pathname.startsWith("/dashboard/clientes")
  );
  const [openAfiliados, setOpenAfiliados] = useState(isAfiliadosRoute);

  const [openGestaoPontos, setOpenGestaoPontos] = useState(isGestaoPontosRoute);
  const [openPontosVisualizar, setOpenPontosVisualizar] = useState(
    isPontosVisualizarRoute
  );

  const [openClubes, setOpenClubes] = useState(isClubesRoute);

  const [openCompras, setOpenCompras] = useState(isComprasRoute);
  const [openVendas, setOpenVendas] = useState(isVendasRoute);
  const [openCheckLocalizador, setOpenCheckLocalizador] = useState(
    isCheckLocalizadorRoute
  );
  const [openCotacaoPassagens, setOpenCotacaoPassagens] = useState(
    isCotacaoPassagensRoute
  );

  const [openLucros, setOpenLucros] = useState(isLucrosRoute);

  const [openAnalise, setOpenAnalise] = useState(isAnaliseRoute);

  // ✅ novo: submenus de Contas selecionadas
  const [openContasSelecionadas, setOpenContasSelecionadas] = useState(
    isContasSelecionadasRoute
  );
  const [openContasSelecionadasLatam, setOpenContasSelecionadasLatam] =
    useState(isContasSelecionadasLatamRoute);

  // ✅ Smiles como sub-accordion (igual Latam)
  const [openContasSelecionadasSmiles, setOpenContasSelecionadasSmiles] =
    useState(isContasSelecionadasSmilesRoute);

  // ✅ NOVO: Livelo como sub-accordion (igual Latam/Smiles)
  const [openContasSelecionadasLivelo, setOpenContasSelecionadasLivelo] =
    useState(isContasSelecionadasLiveloRoute);

  const [openFinanceiro, setOpenFinanceiro] = useState(isFinanceiroRoute);

  // ✅ NOVO: dados contábeis
  const [openContabilidade, setOpenContabilidade] = useState(isContabilidadeRoute);

  const [openGestorEmissoes, setOpenGestorEmissoes] = useState(
    isGestorEmissoesRoute
  );

  const [openImportacoes, setOpenImportacoes] = useState(
    isImportacoesRoute || isImportacoesEmissoesLatamRoute
  );
  const [openImportacoesEmissoes, setOpenImportacoesEmissoes] = useState(
    isImportacoesEmissoesSubRoute
  );

  const [openComissoes, setOpenComissoes] = useState(isComissoesSubRoute);

  const [openEmissoesPorCedente, setOpenEmissoesPorCedente] = useState(
    isEmissoesRoute
  );

  const [openPainelEmissoes, setOpenPainelEmissoes] = useState(
    isPainelEmissoesRoute
  );

  // ✅ NOVO: Protocolos
  const [openProtocolos, setOpenProtocolos] = useState(isProtocolosRoute);

  // ✅ NOVO: OUTROS
  const [openOutros, setOpenOutros] = useState(isOutrosRoute);
  const [openEmissoesBalcao, setOpenEmissoesBalcao] = useState(
    isEmissoesBalcaoRoute
  );
  const [openGrupoVip, setOpenGrupoVip] = useState(isGrupoVipWhatsappRoute);

  useEffect(() => setOpenCadastro(isCadastroRoute), [isCadastroRoute]);

  useEffect(() => setOpenIndicacoes(isIndicacoesRoute), [isIndicacoesRoute]);
  useEffect(() => setOpenRede(isRedeRoute), [isRedeRoute]);
  useEffect(() => setOpenPendencias(isPendenciasRoute), [isPendenciasRoute]);

  useEffect(() => {
    setOpenCedentes(
      (pathname.startsWith("/dashboard/cedentes") &&
        !isPontosVisualizarRoute &&
        !isPendenciasRoute &&
        !isCedentesOutrosRoute) ||
        pathname.startsWith("/dashboard/bloqueios")
    );
  }, [pathname, isPontosVisualizarRoute, isPendenciasRoute, isCedentesOutrosRoute]);

  useEffect(() => {
    setOpenFuncionarios(pathname.startsWith("/dashboard/funcionarios"));
  }, [pathname]);

  useEffect(() => {
    setOpenSocios(pathname.startsWith("/dashboard/socios"));
    setOpenEmissores(pathname.startsWith("/dashboard/emissores"));
  }, [pathname]);

  useEffect(() => {
    setOpenClientes(pathname.startsWith("/dashboard/clientes"));
  }, [pathname]);

  useEffect(() => {
    setOpenAfiliados(isAfiliadosRoute);
  }, [isAfiliadosRoute]);

  useEffect(
    () => setOpenGestaoPontos(isGestaoPontosRoute),
    [isGestaoPontosRoute]
  );
  useEffect(
    () => setOpenPontosVisualizar(isPontosVisualizarRoute),
    [isPontosVisualizarRoute]
  );

  useEffect(() => setOpenClubes(isClubesRoute), [isClubesRoute]);

  useEffect(() => setOpenCompras(isComprasRoute), [isComprasRoute]);
  useEffect(() => setOpenVendas(isVendasRoute), [isVendasRoute]);
  useEffect(
    () => setOpenCheckLocalizador(isCheckLocalizadorRoute),
    [isCheckLocalizadorRoute]
  );
  useEffect(
    () => setOpenCotacaoPassagens(isCotacaoPassagensRoute),
    [isCotacaoPassagensRoute]
  );

  useEffect(() => setOpenLucros(isLucrosRoute), [isLucrosRoute]);

  useEffect(() => setOpenAnalise(isAnaliseRoute), [isAnaliseRoute]);

  // ✅ mantém aberto quando entrar em /contas-selecionadas/*
  useEffect(() => {
    setOpenContasSelecionadas(isContasSelecionadasRoute);
  }, [isContasSelecionadasRoute]);

  // ✅ mantém aberto quando entrar em /contas-selecionadas/latam/*
  useEffect(() => {
    setOpenContasSelecionadasLatam(isContasSelecionadasLatamRoute);
  }, [isContasSelecionadasLatamRoute]);

  // ✅ mantém aberto quando entrar em /contas-selecionadas/smiles/*
  useEffect(() => {
    setOpenContasSelecionadasSmiles(isContasSelecionadasSmilesRoute);
  }, [isContasSelecionadasSmilesRoute]);

  // ✅ NOVO: mantém aberto quando entrar em /contas-selecionadas/livelo/*
  useEffect(() => {
    setOpenContasSelecionadasLivelo(isContasSelecionadasLiveloRoute);
  }, [isContasSelecionadasLiveloRoute]);

  useEffect(() => setOpenFinanceiro(isFinanceiroRoute), [isFinanceiroRoute]);

  useEffect(() => {
    setOpenContabilidade(isContabilidadeRoute);
  }, [isContabilidadeRoute]);

  useEffect(
    () => setOpenGestorEmissoes(isGestorEmissoesRoute),
    [isGestorEmissoesRoute]
  );

  useEffect(() => {
    setOpenImportacoes(isImportacoesRoute || isImportacoesEmissoesLatamRoute);
  }, [isImportacoesRoute, isImportacoesEmissoesLatamRoute]);

  useEffect(() => {
    setOpenImportacoesEmissoes(isImportacoesEmissoesSubRoute);
  }, [isImportacoesEmissoesSubRoute]);

  useEffect(() => setOpenComissoes(isComissoesSubRoute), [isComissoesSubRoute]);

  useEffect(() => {
    setOpenEmissoesPorCedente(isEmissoesRoute);
  }, [isEmissoesRoute]);

  useEffect(() => {
    setOpenPainelEmissoes(isPainelEmissoesRoute);
  }, [isPainelEmissoesRoute]);

  // ✅ mantém aberto quando entrar em /protocolos/*
  useEffect(() => {
    setOpenProtocolos(isProtocolosRoute);
  }, [isProtocolosRoute]);

  // ✅ mantém aberto quando entrar em /automacao/*, /wallet/*, /grupo-vip-whatsapp/*, /atualizacao-termos/*, etc.
  useEffect(() => {
    setOpenOutros(isOutrosRoute);
  }, [isOutrosRoute]);

  useEffect(() => {
    setOpenEmissoesBalcao(isEmissoesBalcaoRoute);
  }, [isEmissoesBalcaoRoute]);

  useEffect(() => {
    setOpenGrupoVip(isGrupoVipWhatsappRoute);
  }, [isGrupoVipWhatsappRoute]);

  /* =========================
   * FILTRO (VISUALIZAR PONTOS)
   * ========================= */

  // ✅ só marca ativo quando estiver na tela de visualizar
  const programa = isPontosVisualizarRoute
    ? (search?.get("programa") || "").toLowerCase()
    : "";

  // ✅ navega SEMPRE pra página de visualizar
  function goVisualizarPrograma(value: string | undefined) {
    const qs = new URLSearchParams(
      isPontosVisualizarRoute ? search?.toString() || "" : ""
    );

    if (!value) qs.delete("programa");
    else qs.set("programa", value);

    const q = qs.toString();
    router.push(q ? `${VISUALIZAR_PONTOS_PATH}?${q}` : VISUALIZAR_PONTOS_PATH);
  }

  /* =========================
   * LOGOUT
   * ========================= */
  async function doLogout() {
    await signOut();
    setSessionState(null);
    router.replace("/login");
  }

  /* Menu em sanfona: abrir um grupo fecha os irmãos do mesmo nível. */
  const NAV_SETTERS: Record<string, (v: boolean) => void> = {
    Cadastro: setOpenCadastro,
    GestaoPontos: setOpenGestaoPontos,
    Lucros: setOpenLucros,
    Analise: setOpenAnalise,
    Financeiro: setOpenFinanceiro,
    Rede: setOpenRede,
    GestorEmissoes: setOpenGestorEmissoes,
    EmissoesBalcao: setOpenEmissoesBalcao,
    Outros: setOpenOutros,
    Cedentes: setOpenCedentes,
    Funcionarios: setOpenFuncionarios,
    Socios: setOpenSocios,
    Emissores: setOpenEmissores,
    Clientes: setOpenClientes,
    PontosVisualizar: setOpenPontosVisualizar,
    Clubes: setOpenClubes,
    Compras: setOpenCompras,
    Vendas: setOpenVendas,
    CheckLocalizador: setOpenCheckLocalizador,
    CotacaoPassagens: setOpenCotacaoPassagens,
    ContasSelecionadasLatam: setOpenContasSelecionadasLatam,
    ContasSelecionadasSmiles: setOpenContasSelecionadasSmiles,
    ContasSelecionadasLivelo: setOpenContasSelecionadasLivelo,
    EmissoesPorCedente: setOpenEmissoesPorCedente,
    PainelEmissoes: setOpenPainelEmissoes,
    Indicacoes: setOpenIndicacoes,
    Afiliados: setOpenAfiliados,
    Pendencias: setOpenPendencias,
    Importacoes: setOpenImportacoes,
    Protocolos: setOpenProtocolos,
    GrupoVip: setOpenGrupoVip,
  };
  const NAV_GROUPS: string[][] = [
    ["Cadastro", "GestaoPontos", "Lucros", "Analise", "Financeiro", "Rede", "GestorEmissoes", "EmissoesBalcao", "Outros"],
    ["Cedentes", "Funcionarios", "Emissores", "Socios", "Clientes"],
    ["PontosVisualizar", "Clubes", "Compras", "Vendas", "CheckLocalizador", "CotacaoPassagens"],
    ["ContasSelecionadasLatam", "ContasSelecionadasSmiles", "ContasSelecionadasLivelo"],
    ["EmissoesPorCedente", "PainelEmissoes"],
    ["Indicacoes", "Afiliados", "Pendencias", "Importacoes", "Protocolos", "GrupoVip"],
  ];
  function toggleNav(name: string, isOpen: boolean) {
    if (!isOpen) {
      const siblings = NAV_GROUPS.find((g) => g.includes(name)) || [];
      for (const other of siblings) if (other !== name) NAV_SETTERS[other]?.(false);
    }
    NAV_SETTERS[name]?.(!isOpen);
  }

  /* =========================
   * UI
   * ========================= */
  const { open: mobileOpen, setOpen: setMobileOpen } = useDashboardNav();

  const NavTree = () => (
    <>
      <div className="flex min-h-0 flex-1 flex-col">
        <NavScroll>
        {asEmissor ? (
          <Accordion
            title="Emissões"
            open
            onToggle={() => {}}
            active
            accent="emerald"
          >
            <NavLink href="/dashboard/vendas/nova">Efetuar venda</NavLink>
            <NavLink href="/dashboard/painel-emissoes">Painel de emissões</NavLink>
            <NavLink href="/dashboard/fila-assinatura">Fila de assinatura</NavLink>
            <NavLink href="/dashboard/meus-ganhos">Meus ganhos</NavLink>
            <NavLink href="/dashboard/agenda">Agenda</NavLink>
            <NavLink href="/dashboard/telegram">Conectar Telegram</NavLink>
            <ExtensaoNavLink />
          </Accordion>
        ) : session?.role === "socio" ? (
          <Accordion
            title="Financeiro"
            open
            onToggle={() => {}}
            active
            accent="orange"
          >
            {(session.pages || []).includes("dividas-cartoes") ? (
              <NavLink href="/dashboard/dividas-cartoes">Dívida cartões</NavLink>
            ) : (
              <div className="px-3 py-2 text-xs text-slate-500">Nenhuma tela liberada.</div>
            )}
          </Accordion>
        ) : (
        <>
        <MobileAgendaLink />
        {/* ================= CADASTRO ================= */}
        <Accordion
          title="Cadastro"
          open={openCadastro}
          onToggle={() => toggleNav("Cadastro", openCadastro)}
          active={isCadastroRoute}
          accent="sky"
        >
          <SubAccordion
            title="Cedentes"
            open={openCedentes}
            onToggle={() => toggleNav("Cedentes", openCedentes)}
          >
            <NavLink href="/dashboard/cedentes/redirecionar-email">
              Redirecionar e-mail
            </NavLink>

            <NavLink href="/dashboard/cedentes/pendentes">
              Cedentes pendentes
            </NavLink>

            <NavLink href="/dashboard/cedentes/historico-cadastro">
              Histórico de cadastro
            </NavLink>

            <NavLink href="/dashboard/cedentes/score">
              Score cedentes
            </NavLink>

            <NavLink href="/dashboard/cedentes/exclusao-definitiva">
              Exclusão definitiva
            </NavLink>

            <NavLink href="/dashboard/bloqueios">Contas bloqueadas</NavLink>
            <NavLink href="/dashboard/cedentes/impedir-bloqueio">
              Impedir bloqueio
            </NavLink>
            <NavLink href="/dashboard/cedentes/min-milheiro">
              Média mínima
            </NavLink>
          </SubAccordion>

          <SubAccordion
            title="Funcionários"
            open={openFuncionarios}
            onToggle={() => toggleNav("Funcionarios", openFuncionarios)}
          >
            <NavLink href="/dashboard/funcionarios/novo">
              Cadastrar funcionário
            </NavLink>

            <NavLink href="/dashboard/funcionarios" exact>
              Visualizar funcionários
            </NavLink>

            <NavLink href="/dashboard/funcionarios/recrutamento">
              Recrutamento
            </NavLink>

            <NavLink href="/dashboard/funcionarios/rateio">
              Rateio do lucro
            </NavLink>

            <NavLink href="/dashboard/funcionarios/dados-pagamento">
              Dados de pagamento
            </NavLink>
          </SubAccordion>

          {session?.role === "admin" ? (
          <SubAccordion
            title="Emissores"
            open={openEmissores}
            onToggle={() => toggleNav("Emissores", openEmissores)}
          >
            <NavLink href="/dashboard/emissores">Emissores</NavLink>
          </SubAccordion>
          ) : null}

          {session?.role === "admin" ? (
          <SubAccordion
            title="Sócios"
            open={openSocios}
            onToggle={() => toggleNav("Socios", openSocios)}
          >
            <NavLink href="/dashboard/socios">Sócios</NavLink>
          </SubAccordion>
          ) : null}

          <SubAccordion
            title="Clientes"
            open={openClientes}
            onToggle={() => toggleNav("Clientes", openClientes)}
          >
            <NavLink href="/dashboard/clientes/novo">Cadastrar cliente</NavLink>

            <NavLink href="/dashboard/clientes" exact>
              Visualizar clientes
            </NavLink>
          </SubAccordion>
        </Accordion>

        {/* ================= GESTÃO DE PONTOS ================= */}
        <Accordion
          title="Gestão de pontos"
          open={openGestaoPontos}
          onToggle={() => toggleNav("GestaoPontos", openGestaoPontos)}
          active={isGestaoPontosRoute}
          accent="emerald"
        >
          <SubAccordion
            title="Visualizar pontos"
            open={openPontosVisualizar}
            onToggle={() => toggleNav("PontosVisualizar", openPontosVisualizar)}
          >
            {/* ✅ APENAS OS RETÂNGULOS */}
            <div className="pl-2 pr-2 pb-1">
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => goVisualizarPrograma(undefined)}
                  className={cn(
                    "px-3 py-1 text-xs rounded-full border",
                    programa === "" ? "bg-black text-white" : "hover:bg-slate-100"
                  )}
                >
                  Todos
                </button>

                <button
                  type="button"
                  onClick={() => goVisualizarPrograma("latam")}
                  className={cn(
                    "px-3 py-1 text-xs rounded-full border",
                    programa === "latam"
                      ? "bg-black text-white"
                      : "hover:bg-slate-100"
                  )}
                >
                  Latam
                </button>

                <button
                  type="button"
                  onClick={() => goVisualizarPrograma("smiles")}
                  className={cn(
                    "px-3 py-1 text-xs rounded-full border",
                    programa === "smiles"
                      ? "bg-black text-white"
                      : "hover:bg-slate-100"
                  )}
                >
                  Smiles
                </button>

                <button
                  type="button"
                  onClick={() => goVisualizarPrograma("livelo")}
                  className={cn(
                    "px-3 py-1 text-xs rounded-full border",
                    programa === "livelo"
                      ? "bg-black text-white"
                      : "hover:bg-slate-100"
                  )}
                >
                  Livelo
                </button>

                <button
                  type="button"
                  onClick={() => goVisualizarPrograma("esfera")}
                  className={cn(
                    "px-3 py-1 text-xs rounded-full border",
                    programa === "esfera"
                      ? "bg-black text-white"
                      : "hover:bg-slate-100"
                  )}
                >
                  Esfera
                </button>

                <button
                  type="button"
                  onClick={() => goVisualizarPrograma("iberia")}
                  className={cn(
                    "px-3 py-1 text-xs rounded-full border",
                    programa === "iberia"
                      ? "bg-black text-white"
                      : "hover:bg-slate-100"
                  )}
                >
                  Iberia
                </button>
              </div>
            </div>
          </SubAccordion>

          <SubAccordion
            title="Clube"
            open={openClubes}
            onToggle={() => toggleNav("Clubes", openClubes)}
          >
            <NavLink href="/dashboard/clubes/cadastrar" exact>
              Cadastrar clube
            </NavLink>

            <NavLink href="/dashboard/clubes" exact>
              Lista
            </NavLink>

            <NavLink href="/dashboard/clubes/historico">
              Histórico
            </NavLink>
          </SubAccordion>

          <SubAccordion
            title="Compras"
            open={openCompras}
            onToggle={() => toggleNav("Compras", openCompras)}
          >
            <NavLink href="/dashboard/compras/nova">Efetuar compra</NavLink>
            <NavLink href="/dashboard/compras" exact>
              Visualizar compras
            </NavLink>
          </SubAccordion>

          <SubAccordion
            title="Vendas"
            open={openVendas}
            onToggle={() => toggleNav("Vendas", openVendas)}
          >
            <NavLink href="/dashboard/vendas/nova">Efetuar venda</NavLink>

            <NavLink href="/dashboard/vendas" exact>
              Painel de vendas
            </NavLink>

            <NavLink href="/dashboard/vendas/conciliacao-pix">Conciliação Pix</NavLink>

            <NavLink href="/dashboard/vendas/compras-a-finalizar">
              Compras a finalizar
            </NavLink>
            <NavLink href="/dashboard/vendas/compras-finalizadas">
              Compras finalizadas
            </NavLink>
          </SubAccordion>

          <SubAccordion
            title="Check Localizador"
            open={openCheckLocalizador}
            onToggle={() => toggleNav("CheckLocalizador", openCheckLocalizador)}
          >
            <NavLink href="/dashboard/check-localizador/latam">Latam</NavLink>
            <NavLink href="/dashboard/check-localizador/smiles" exact>
              Smiles
            </NavLink>
            <NavLink href="/dashboard/check-localizador/smiles/email-confirmacao">
              Email de confirmação
            </NavLink>
          </SubAccordion>

          <SubAccordion
            title="Cotação de passagens"
            href="/dashboard/cotacao-passagens"
            open={openCotacaoPassagens}
            onToggle={() => toggleNav("CotacaoPassagens", openCotacaoPassagens)}
          >
            <NavLink href="/dashboard/cotacao-passagens" exact>
              Pesquisar
            </NavLink>
          </SubAccordion>
        </Accordion>

        {/* ================= LUCROS ================= */}
        <Accordion
          title="Lucros & Comissões"
          open={openLucros}
          onToggle={() => toggleNav("Lucros", openLucros)}
          active={isLucrosRoute}
          accent="amber"
        >
          <NavLink href="/dashboard/lucros">Lucros</NavLink>

          <SubAccordion
            title="Comissões"
            open={openComissoes}
            onToggle={() => setOpenComissoes((v) => !v)}
            variant="nav"
            active={pathname.startsWith("/dashboard/comissoes")}
          >
            <NavLink href="/dashboard/comissoes/cedentes">Cedentes</NavLink>
            <NavLink href="/dashboard/comissoes/afiliados">Afiliados</NavLink>
            <NavLink href="/dashboard/comissoes/funcionarios">
              Funcionários
            </NavLink>
          </SubAccordion>
        </Accordion>

        {/* ================= ANÁLISE ================= */}
        <Accordion
          title="Análise & Estratégia"
          open={openAnalise}
          onToggle={() => toggleNav("Analise", openAnalise)}
          active={isAnaliseRoute}
          accent="teal"
        >
          <NavLink href="/dashboard/analise-dados">Análise de dados</NavLink>

          <NavLink href="/dashboard/estrategia-compra">
            Estratégia de compra
          </NavLink>

          <SubAccordion
            title="Contas selecionadas"
            href="/dashboard/contas-selecionadas"
            open={openContasSelecionadas}
            onToggle={() => setOpenContasSelecionadas((v) => !v)}
            variant="nav"
            active={isContasSelecionadasRoute}
          >
            <SubAccordion
              title="Latam"
              href="/dashboard/contas-selecionadas/latam"
              open={openContasSelecionadasLatam}
              onToggle={() => toggleNav("ContasSelecionadasLatam", openContasSelecionadasLatam)}
              variant="nav"
              active={isContasSelecionadasLatamRoute}
            >
              <NavLink href="/dashboard/contas-selecionadas/latam/lista-promo">
                Lista promo
              </NavLink>
              <NavLink href="/dashboard/contas-selecionadas/latam/turbo">
                Turbo Latam
              </NavLink>
              <NavLink href="/dashboard/contas-selecionadas/latam/escolha-automatica">
                Escolha automática
              </NavLink>
            </SubAccordion>

            {/* ✅ Smiles agora é SubAccordion, igual Latam */}
            <SubAccordion
              title="Smiles"
              href="/dashboard/contas-selecionadas/smiles"
              open={openContasSelecionadasSmiles}
              onToggle={() => toggleNav("ContasSelecionadasSmiles", openContasSelecionadasSmiles)}
              variant="nav"
              active={isContasSelecionadasSmilesRoute}
            >
              <NavLink href="/dashboard/contas-selecionadas/smiles/renovacao-clube">
                Renovação Clube
              </NavLink>
            </SubAccordion>

            {/* ✅ NOVO: Livelo */}
            <SubAccordion
              title="Livelo"
              href="/dashboard/contas-selecionadas/livelo"
              open={openContasSelecionadasLivelo}
              onToggle={() => toggleNav("ContasSelecionadasLivelo", openContasSelecionadasLivelo)}
              variant="nav"
              active={isContasSelecionadasLiveloRoute}
            >
              <NavLink href="/dashboard/contas-selecionadas/livelo/aniversario">
                Aniversário
              </NavLink>
              <NavLink href="/dashboard/contas-selecionadas/livelo/bonus-clube">
                Bônus clube Livelo
              </NavLink>
            </SubAccordion>
          </SubAccordion>
        </Accordion>

        {/* ================= FINANCEIRO ================= */}
        <Accordion
          title="Financeiro"
          open={openFinanceiro}
          onToggle={() => toggleNav("Financeiro", openFinanceiro)}
          active={isFinanceiroRoute}
          accent="orange"
        >
          <NavLink href="/dashboard/resumo">Resumo</NavLink>
          <NavLink href="/dashboard/resumo/analise-caixa">Análise do caixa</NavLink>

          {/* ✅ NOVO: Prejuízo */}
          <NavLink href="/dashboard/prejuizo">Prejuízo</NavLink>

          <NavLink href="/dashboard/dividas">Dívidas</NavLink>
          <NavLink href="/dashboard/dividas-cartoes">Dívida cartões</NavLink>

          <NavLink href="/dashboard/despesas">Despesas</NavLink>

          <NavLink href="/dashboard/caixa-vias-aereas">Caixa Vias Aéreas</NavLink>

          {/* ✅ rota separada */}
          <NavLink href="/dashboard/dividas-a-receber">
            Dívidas a receber
          </NavLink>

          <SubAccordion
            title="Contabilidade"
            open={openContabilidade}
            onToggle={() => setOpenContabilidade((v) => !v)}
            variant="nav"
            active={isContabilidadeRoute}
          >
            <NavLink href="/dashboard/dados-contabeis/vendas">Vendas</NavLink>
            <NavLink href="/dashboard/dados-contabeis/compras">Compras</NavLink>
            <NavLink href="/dashboard/impostos">Impostos</NavLink>
          </SubAccordion>
        </Accordion>

        {/* ================= REDE ================= */}
        <Accordion
          title="Rede"
          open={openRede}
          onToggle={() => toggleNav("Rede", openRede)}
          active={isRedeRoute}
          accent="violet"
        >
          <NavLink href="/dashboard/rede">Fluxograma</NavLink>
        </Accordion>

        {/* ================= GESTOR DE EMISSÕES ================= */}
        <Accordion
          title="Gestor de emissões"
          open={openGestorEmissoes}
          onToggle={() => toggleNav("GestorEmissoes", openGestorEmissoes)}
          active={isGestorEmissoesRoute}
          accent="blue"
        >
          <SubAccordion
            title="Emissões por cedente"
            open={openEmissoesPorCedente}
            onToggle={() => toggleNav("EmissoesPorCedente", openEmissoesPorCedente)}
            variant="nav"
            active={isEmissoesRoute}
          >
            <NavLink href="/dashboard/emissoes" className="font-semibold">
              Últimas emissões
            </NavLink>

            <NavLink
              href="/dashboard/emissoes?programa=latam"
              className="font-semibold"
            >
              Latam
            </NavLink>

            <NavLink
              href="/dashboard/emissoes?programa=smiles"
              className="font-semibold"
            >
              Smiles
            </NavLink>
          </SubAccordion>

          <SubAccordion
            title="Painel de Emissões"
            open={openPainelEmissoes}
            onToggle={() => toggleNav("PainelEmissoes", openPainelEmissoes)}
            variant="nav"
            active={isPainelEmissoesRoute}
          >
            <NavLink
              href="/dashboard/painel-emissoes?programa=latam"
              className={cn(
                "font-semibold",
                isPainelLatam && "bg-black text-white"
              )}
            >
              Latam
            </NavLink>
          </SubAccordion>
        </Accordion>

        <TopLink
          href="/dashboard/localizadores"
          title="Localizadores"
          accent="sky"
        />

        {/* ================= OUTROS ================= */}
        <Accordion
          title="Emissões no balcão"
          open={openEmissoesBalcao}
          onToggle={() => toggleNav("EmissoesBalcao", openEmissoesBalcao)}
          active={isEmissoesBalcaoRoute}
          accent="cyan"
        >
          <NavLink href="/dashboard/emissoes-balcao/compra-venda">
            Compra e Venda
          </NavLink>
        </Accordion>

        <TopLink
          href="/dashboard/fila-assinatura"
          title="Fila de assinatura"
          accent="sky"
        />

        <TopLink
          href="/dashboard/relatos-problemas"
          title="Relato de problemas"
          accent="rose"
        />

        {/* ================= OUTROS ================= */}
        <Accordion
          title="Outros"
          open={openOutros}
          onToggle={() => toggleNav("Outros", openOutros)}
          active={isOutrosRoute}
          accent="slate"
        >
          <SubAccordion
            title="Indicações"
            open={openIndicacoes}
            onToggle={() => toggleNav("Indicacoes", openIndicacoes)}
            variant="nav"
            active={isIndicacoesRoute}
          >
            <NavLink href="/dashboard/indicacoes/codigos">Código cedente</NavLink>
            <NavLink href="/dashboard/indicacoes/historico">Histórico cedente</NavLink>
          </SubAccordion>

          <SubAccordion
            title="Afiliados"
            open={openAfiliados}
            onToggle={() => toggleNav("Afiliados", openAfiliados)}
            variant="nav"
            active={isAfiliadosRoute}
          >
            <NavLink href="/dashboard/afiliados" exact>
              Gerenciar afiliados
            </NavLink>
          </SubAccordion>

          <SubAccordion
            title="Pendências"
            open={openPendencias}
            onToggle={() => toggleNav("Pendencias", openPendencias)}
            variant="nav"
            active={isPendenciasRoute}
          >
            <NavLink href="/dashboard/cedentes/latam-pendente">Latam pendente</NavLink>
            <NavLink href="/dashboard/cedentes/smiles-pendente">Smiles pendente</NavLink>
            <NavLink href="/dashboard/cedentes/livelo-pendente">Livelo pendente</NavLink>
          </SubAccordion>

          <SubAccordion
            title="Importações"
            open={openImportacoes}
            onToggle={() => toggleNav("Importacoes", openImportacoes)}
            variant="nav"
            active={isImportacoesRoute || isImportacoesEmissoesLatamRoute}
          >
            <SubAccordion
              title="Emissões"
              open={openImportacoesEmissoes}
              onToggle={() => setOpenImportacoesEmissoes((v) => !v)}
              variant="nav"
              active={isImportacoesEmissoesLatamRoute}
            >
              <NavLink
                href="/dashboard/emissoes/import-latam"
                className="font-semibold"
              >
                Latam
              </NavLink>
            </SubAccordion>
          </SubAccordion>

          <SubAccordion
            title="Protocolos"
            open={openProtocolos}
            onToggle={() => toggleNav("Protocolos", openProtocolos)}
            variant="nav"
            active={isProtocolosRoute}
          >
            <NavLink href="/dashboard/protocolos/latam">Latam</NavLink>
            <NavLink href="/dashboard/protocolos/smiles">Smiles</NavLink>
            <NavLink href="/dashboard/protocolos/livelo">Livelo</NavLink>
            <NavLink href="/dashboard/protocolos/esfera">Esfera</NavLink>
          </SubAccordion>

          <SubAccordion
            title="Grupo VIP WhatsApp"
            open={openGrupoVip}
            onToggle={() => toggleNav("GrupoVip", openGrupoVip)}
            variant="nav"
            active={isGrupoVipWhatsappRoute}
          >
            <NavLink href="/dashboard/grupo-vip-whatsapp" exact>
              Cadastros
            </NavLink>
            <NavLink href="/dashboard/grupo-vip-whatsapp/clientes" exact>
              Clientes
            </NavLink>
            <NavLink href="/dashboard/grupo-vip-whatsapp/rateio" exact>
              Rateio do lucro
            </NavLink>
          </SubAccordion>

          <NavLink href="/dashboard/automacao">Automação</NavLink>

          <NavLink href="/dashboard/extensao-latam">Extensão LATAM</NavLink>
          <NavLink href="/dashboard/whatsapp">WhatsApp da empresa</NavLink>
          <NavLink href="/dashboard/telegram">Telegram</NavLink>

          <NavLink href="/dashboard/anotacoes">Anotações</NavLink>

          {/* ✅ NOVO: Atualização dos termos */}
          <NavLink href="/dashboard/atualizacao-termos">
            Atualização dos termos
          </NavLink>

          <NavLink href="/dashboard/horario-biometria">
            Horário biometria
          </NavLink>

          <NavLink href="/dashboard/cartao-vias-aereas">Cartão Vias Aéreas</NavLink>

          <NavLink href="/dashboard/cedentes/importar">
            Importar cedentes
          </NavLink>

          <NavLink href="/dashboard/cedentes/novo">Cadastrar cedente</NavLink>

          <NavLink href="/dashboard/wallet">Wallet</NavLink>
        </Accordion>
        </>
        )}
        </NavScroll>

        <BrandMark />
      </div>
      <NavFooter
        isSocio={session?.role === "socio" || asEmissor}
        isAdmin={session?.role === "admin" && !asEmissor}
        onLogout={() => void doLogout()}
      />
    </>
  );

  return (
    <>
      <NavChrome.Provider value={{ mobile: false }}>
        <aside className="hidden h-full min-h-0 w-[15.5rem] shrink-0 flex-col overflow-hidden bg-gradient-to-b from-slate-50 via-white to-slate-50/90 shadow-[4px_0_32px_-16px_rgba(15,23,42,0.18)] ring-1 ring-slate-200/55 sm:w-64 lg:flex">
          {NavTree()}
        </aside>
      </NavChrome.Provider>
      {mobileOpen
        ? createPortal(
            <NavChrome.Provider value={{ mobile: true }}>
              <div className="fixed inset-0 z-[80] flex h-[100dvh] w-full flex-col bg-slate-100 lg:hidden">
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
                  <div>
                    <p className="text-lg font-bold tracking-tight text-slate-900">Menu</p>
                    <p className="text-xs text-slate-500">Toque numa seção para abrir as telas</p>
                  </div>
                  <button
                    type="button"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-700"
                    aria-label="Fechar menu"
                    onClick={() => setMobileOpen(false)}
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                {NavTree()}
              </div>
            </NavChrome.Provider>,
            document.body
          )
        : null}
    </>
  );
}

/* =========================
 * COMPONENTES AUXILIARES
 * ========================= */

function NavScroll({ children }: { children: ReactNode }) {
  const { mobile } = useNavChrome();
  return (
    <nav
      className={cn(
        "min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgba(148,163,184,0.45)_transparent]",
        mobile ? "space-y-3 px-3 py-3" : "space-y-1 px-2 py-2"
      )}
    >
      {children}
    </nav>
  );
}

function MobileAgendaLink() {
  const { mobile } = useNavChrome();
  if (!mobile) return null;
  return (
    <NavLink href="/dashboard/agenda" className="mb-1 font-semibold">
      Agenda
    </NavLink>
  );
}

function BrandMark() {
  const { mobile } = useNavChrome();
  if (mobile) return null;
  return (
    <div className="shrink-0 border-t border-slate-200/50 px-2.5 py-3">
      <Image
        src="/vias-aereas-mark.png"
        alt="Vias Aéreas — Conectando destinos, realizando sonhos"
        width={200}
        height={200}
        className="mx-auto h-auto max-h-[88px] w-full max-w-[168px] object-contain opacity-90"
      />
    </div>
  );
}

function NavFooter({
  isAdmin,
  isSocio,
  onLogout,
}: {
  isAdmin: boolean;
  isSocio: boolean;
  onLogout: () => void;
}) {
  const { mobile } = useNavChrome();
  return (
    <div
      className={cn(
        "shrink-0 space-y-2 border-t border-slate-200/55 bg-white/90 p-3 backdrop-blur-md",
        mobile && "p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      )}
    >
      {isAdmin ? (
        <Link
          href="/dashboard/configuracoes"
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 shadow-md shadow-slate-900/[0.05] ring-1 ring-slate-200/70 transition hover:bg-slate-50",
            mobile && "h-12 text-base"
          )}
        >
          <Settings className="h-4 w-4 shrink-0 text-sky-600" strokeWidth={2} aria-hidden />
          Configurações
        </Link>
      ) : null}
      {isSocio ? (
        <Link
          href="/dashboard/conta"
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 shadow-md shadow-slate-900/[0.05] ring-1 ring-slate-200/70",
            mobile && "h-12 text-base"
          )}
        >
          Alterar senha
        </Link>
      ) : null}
      <button
        type="button"
        onClick={onLogout}
        className={cn(
          "flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white shadow-md shadow-slate-900/25 transition hover:bg-slate-800",
          mobile && "h-12 text-base"
        )}
      >
        <LogOut className="h-4 w-4 shrink-0 opacity-90" strokeWidth={2} />
        Sair
      </button>
    </div>
  );
}

function paramsEqual(
  current: ReadonlyURLSearchParams | null,
  hrefQuery: string
) {
  const a = new URLSearchParams(current?.toString() || "");
  const b = new URLSearchParams(hrefQuery || "");

  const aEntries = Array.from(a.entries()).sort();
  const bEntries = Array.from(b.entries()).sort();
  if (aEntries.length !== bEntries.length) return false;

  for (let i = 0; i < aEntries.length; i++) {
    if (aEntries[i][0] !== bEntries[i][0]) return false;
    if (aEntries[i][1] !== bEntries[i][1]) return false;
  }
  return true;
}

function NavLink({
  href,
  children,
  className,
  exact = false,
}: {
  href: string;
  children: ReactNode;
  className?: string;
  exact?: boolean;
}) {
  const { mobile } = useNavChrome();
  const pathname = usePathname();
  const search = useSearchParams();

  const [hrefPath, hrefQuery = ""] = href.split("?");
  const hasQuery = href.includes("?");
  const currentQuery = search?.toString() || "";

  const active = hasQuery
    ? pathname === hrefPath && paramsEqual(search, hrefQuery)
    : exact
    ? pathname === hrefPath
    : !(
        STRICT_NOQUERY_ACTIVE_PATHS.has(hrefPath) &&
        pathname === hrefPath &&
        currentQuery
      ) && (pathname === href || pathname.startsWith(href + "/"));

  return (
    <Link
      href={href}
      className={cn(
        "relative block rounded-xl px-3 py-2 pl-5 text-[13px] font-medium transition-colors",
        mobile && "rounded-none border-b border-slate-100 px-4 py-4 pl-4 text-[16px] last:border-b-0",
        active
          ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
          : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
        !mobile && "before:content-[''] before:absolute before:left-2 before:top-2 before:bottom-2 before:w-1 before:rounded-full",
        !mobile && (active ? "before:bg-[var(--accent)]" : "before:bg-transparent"),
        className
      )}
    >
      {children}
    </Link>
  );
}

/** Item de primeiro nível que é só um link (sem submenu). */
function TopLink({ href, title, accent }: { href: string; title: string; accent?: Accent }) {
  const { mobile } = useNavChrome();
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(href + "/");
  return (
    <div style={accentStyle(accent)}>
      <Link
        href={href}
        className={cn(
          "group flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-semibold tracking-tight transition-all",
          mobile && "rounded-2xl bg-white px-4 py-4 text-[16px] ring-1 ring-slate-200/80",
          active
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-sm ring-1 ring-[var(--accent-border)]/80"
            : "text-slate-800 hover:bg-slate-100/85"
        )}
      >
        <span
          className={cn(
            "h-5 w-1 shrink-0 rounded-full transition-colors",
            active ? "bg-[var(--accent)]" : "bg-slate-200 group-hover:bg-slate-300"
          )}
          aria-hidden
        />
        <span className="truncate">{title}</span>
      </Link>
    </div>
  );
}

function Accordion({
  title,
  open,
  onToggle,
  active,
  accent,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  active?: boolean;
  accent?: Accent;
  children: ReactNode;
}) {
  const { mobile } = useNavChrome();
  return (
    <div
      className={cn("space-y-1", mobile && "overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/80")}
      style={accentStyle(accent)}
    >
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          "group flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold tracking-tight transition-all",
          mobile && "rounded-none px-4 py-4 text-[17px]",
          active
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-sm ring-1 ring-[var(--accent-border)]/80"
            : "text-slate-800 hover:bg-slate-100/85"
        )}
      >
        <span className="inline-flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className={cn(
              "h-5 w-1 shrink-0 rounded-full transition-colors",
              active
                ? "bg-[var(--accent)]"
                : "bg-slate-200 group-hover:bg-slate-300"
            )}
            aria-hidden
          />
          <span className="truncate">{title}</span>
        </span>
        <ChevronRight
          className={cn(
            "h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-hover:text-slate-500",
            open && "rotate-90"
          )}
          strokeWidth={2}
          aria-hidden
        />
      </button>
      {open && (
        <div
          className={
            mobile
              ? "border-t border-slate-100"
              : "ml-3 space-y-1 border-l border-slate-200/70 pl-2.5"
          }
        >
          {children}
        </div>
      )}
    </div>
  );
}

function SubAccordion({
  title,
  href,
  open,
  onToggle,
  children,
  variant = "default",
  active,
}: {
  title: string;
  href?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  variant?: "default" | "nav";
  active?: boolean;
}) {
  const { mobile } = useNavChrome();
  const isNav = variant === "nav";

  const rowClass = cn(
    isNav
      ? cn(
          "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors",
          mobile && "rounded-none px-4 py-4 text-[16px]",
          active
            ? "bg-[var(--accent-soft)] text-[var(--accent-text)] ring-1 ring-[var(--accent-border)]/80 shadow-sm"
            : "text-slate-600 hover:bg-slate-100/80"
        )
      : cn(
          "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100/90",
          mobile && "rounded-none px-4 py-3.5 text-[15px]"
        )
  );

  if (href) {
    return (
      <>
        <div className={rowClass}>
          <Link href={href} className="flex-1 text-left">
            {title}
          </Link>

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggle();
            }}
            className={cn(
              "ml-2 rounded px-2 py-1",
              isNav && active ? "hover:bg-black/5" : "hover:bg-slate-200"
            )}
            aria-label={open ? `Fechar ${title}` : `Abrir ${title}`}
          >
            {isNav ? (
              <ChevronRight
                className={cn(
                  "h-4 w-4 text-slate-400 transition-transform duration-200",
                  open && "rotate-90"
                )}
                strokeWidth={2}
              />
            ) : open ? (
              "−"
            ) : (
              "+"
            )}
          </button>
        </div>

        {open && (
          <div className={mobile ? "border-t border-slate-100" : "space-y-1 pl-4"}>
            {children}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <button type="button" onClick={onToggle} className={rowClass}>
        <span className="min-w-0 truncate text-left">{title}</span>
        {isNav ? (
          <ChevronRight
            className={cn(
              "h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200",
              open && "rotate-90"
            )}
            strokeWidth={2}
            aria-hidden
          />
        ) : (
          <span className="shrink-0 tabular-nums text-slate-400">
            {open ? "−" : "+"}
          </span>
        )}
      </button>

      {open && (
        <div
          className={cn(
            mobile
              ? "border-t border-slate-100"
              : cn("space-y-1 pl-4", isNav && "ml-3 border-l border-slate-200/70 pl-3")
          )}
        >
          {children}
        </div>
      )}
    </>
  );
}

/** Link da extensão de emissão com selo "nova" quando a versão publicada ainda não foi baixada neste navegador. */
function ExtensaoNavLink() {
  const [isNew, setIsNew] = useState(false);
  useEffect(() => {
    const check = () => {
      let seen = "";
      try {
        seen = localStorage.getItem(EXTENSION_SEEN_KEY) || "";
      } catch {
        seen = EXTENSION_VERSION;
      }
      setIsNew(seen !== EXTENSION_VERSION);
    };
    const t = window.setTimeout(check, 0);
    window.addEventListener("tm:extensao-vista", check);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("tm:extensao-vista", check);
    };
  }, []);
  return (
    <NavLink href="/dashboard/extensao-latam">
      <span className="inline-flex items-center gap-1.5">
        Extensão de emissão
        <span className="text-[10px] font-semibold text-slate-400">v{EXTENSION_VERSION}</span>
        {isNew ? (
          <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">nova</span>
        ) : null}
      </span>
    </NavLink>
  );
}

