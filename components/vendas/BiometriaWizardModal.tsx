"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  Monitor,
  Plane,
  RefreshCw,
  Search,
  SkipForward,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { getSession } from "@/lib/auth";
import { emissorViewNow } from "@/components/useEmissorView";
import { buildWhatsAppLink } from "@/lib/whatsapp";
import { EmailNaoSincronizadoAviso } from "@/components/cedentes/EmailNaoSincronizadoAviso";
import {
  isValidCpf,
  parsePassengerText,
  passengerParseNeedsAi,
  latamPaxKindFromBirth,
  collapseDuplicatePassengers,
} from "@/lib/latam/parsePassengerText";
import { dedupePassengerText } from "@/lib/documents/formatPassengerBlock";
import { OTP_LOOKBACK_MS } from "@/lib/gmail/otp";
import { buildSmilesSearchUrl } from "@/lib/cotacao-passagens";
import { OtpCountdown } from "@/components/cedentes/OtpCountdown";
import {
  buildLatamPagamentoLink,
  extractLatamOrderId,
  normalizeUnicoBiometriaLink,
} from "@/lib/latam/validacaoLinks";
import ScreenRegionPicker from "@/components/vendas/ScreenRegionPicker";
import TelegramPassengerPicker, { type TelegramFlightApply } from "@/components/vendas/TelegramPassengerPicker";
import VoarFacilOrderPicker from "@/components/vendas/VoarFacilOrderPicker";
import { type VoarFacilOrderLite, voarFacilPassengerText } from "@/lib/voarfacil/order";

type Program = "LATAM" | "SMILES";

type WhatsAppContact = {
  telefone: string | null;
  whatsappE164: string | null;
  whatsappUrl: string | null;
} | null;

type Creds = {
  cpf?: string | null;
  email?: string | null;
  programEmail?: string | null;
  senhaPrograma?: string | null;
  programPassword?: string | null;
  senhaEmail?: string | null;
  emailPassword?: string | null;
  emailRedirecionado?: boolean | null;
} | null;

type Step = "creds" | "code" | "search" | "extension" | "order";
type TripKind = "IDA" | "IDA_VOLTA";

/** Link curto para a mensagem do cedente. */
const LATAM_SITE_URL = "https://www.latamairlines.com/br/pt";
/** Tela de login — só para o atendente abrir/copiar. */
const LATAM_LOGIN_URL =
  "https://auth.latamairlines.com/u/login/identifier?state=hKFo2SBKT1dOMEF1ZXhiZkViU3hjNWJMOHVkTkFuMDFwOVljQ6Fur3VuaXZlcnNhbC1sb2dpbqN0aWTZIEpCSDM5WlBHb25VLUZVTzVKOFlkRXhySWdOVEFNRDcyo2NpZNkgUDVOSzdzam44MlNiamNaNHMyWmwzWTRhNXd2MmFzQkk&ui_locales=pt";
const SMILES_SITE_URL = "https://www.smiles.com.br";

/** Titular virtual no seletor de cartão — taxas da empresa, não do funcionário. */
const VIAS_OWNER_ID = "__vias_aereas__";

function formatArrivedAt(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function toIata(raw: string) {
  return String(raw || "")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase()
    .slice(0, 3);
}

function recifeTodayYmd() {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Recife",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((acc, x) => {
      acc[x.type] = x.value;
      return acc;
    }, {});
  return `${p.year}-${p.month}-${p.day}`;
}

function addDaysYmd(ymd: string, days: number) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

function isRealYmd(y: number, month: number, day: number) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(y, month - 1, day));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
  );
}

function isoToBrDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** Passagem: deste dia até 12 meses. Dia/mês que já passou cai no ano seguinte. */
function resolveTicketYmd(day: number, month: number, yearHint?: number) {
  const today = recifeTodayYmd();
  const max = addDaysYmd(today, 365);
  const thisYear = Number(today.slice(0, 4));

  const asIso = (y: number) => {
    if (!isRealYmd(y, month, day)) return null;
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };

  if (yearHint && yearHint >= thisYear && yearHint <= thisYear + 1) {
    const hinted = asIso(yearHint);
    if (hinted && hinted >= today && hinted <= max) return hinted;
  }

  const cur = asIso(thisYear);
  if (cur && cur >= today && cur <= max) return cur;
  const next = asIso(thisYear + 1);
  if (next && next >= today && next <= max) return next;
  return cur || next;
}

function parseTicketDateInput(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 8);
  if (digits.length < 4) return "";
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const yearHint = digits.length >= 8 ? Number(digits.slice(4, 8)) : undefined;
  if (digits.length >= 6 && digits.length < 8) return "";
  return resolveTicketYmd(day, month, yearHint) || "";
}

function formatTicketDateTyping(raw: string) {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function TicketSearchDateInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (iso: string) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState(() => (value ? isoToBrDate(value) : ""));

  useEffect(() => {
    setText(value ? isoToBrDate(value) : "");
  }, [value]);

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      disabled={disabled}
      placeholder="dd/mm"
      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm tabular-nums outline-none focus:ring-2 focus:ring-slate-900/10 disabled:bg-slate-100 disabled:text-slate-400"
      value={text}
      onChange={(e) => {
        const nextText = formatTicketDateTyping(e.target.value);
        setText(nextText);
        const digits = nextText.replace(/\D/g, "");
        if (digits.length === 8) {
          const iso = parseTicketDateInput(nextText);
          if (iso) {
            onChange(iso);
            setText(isoToBrDate(iso));
          }
        } else if (digits.length === 4) {
          const iso = parseTicketDateInput(nextText);
          if (iso) onChange(iso);
        } else if (!digits) {
          onChange("");
        }
      }}
      onBlur={() => {
        const iso = parseTicketDateInput(text);
        if (iso) {
          onChange(iso);
          setText(isoToBrDate(iso));
          return;
        }
        setText(value ? isoToBrDate(value) : "");
      }}
    />
  );
}

/** Link de ofertas LATAM em milhas (redemption=true). */
function buildLatamSearchLink(params: {
  origin: string;
  destination: string;
  outbound: string;
  inbound?: string;
  trip: "OW" | "RT";
  adt: number;
  chd?: number;
  inf?: number;
}): string | null {
  const origin = toIata(params.origin);
  const destination = toIata(params.destination);
  if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.outbound)) return null;
  if (params.trip === "RT" && !/^\d{4}-\d{2}-\d{2}$/.test(params.inbound || "")) {
    return null;
  }

  const q = new URLSearchParams();
  q.set("origin", origin);
  q.set("destination", destination);
  q.set("outbound", `${params.outbound}T12:00:00.000Z`);
  if (params.trip === "RT" && params.inbound) {
    q.set("inbound", `${params.inbound}T12:00:00.000Z`);
  }
  q.set("adt", String(Math.max(1, Math.floor(params.adt) || 1)));
  q.set("chd", String(Math.max(0, Math.floor(params.chd || 0))));
  q.set("inf", String(Math.max(0, Math.floor(params.inf || 0))));
  q.set("trip", params.trip);
  q.set("cabin", "Economy");
  q.set("redemption", "true");
  q.set("sort", "RECOMMENDED");
  return `https://www.latamairlines.com/br/pt/oferta-voos?${q.toString()}`;
}

type FlightTimes = { outboundDep?: string; outboundArr?: string; inboundDep?: string; inboundArr?: string };

/** "#tm-voo=ida:14:15-16:45;volta:..." — a extensão abre esse voo nos resultados da LATAM. */
function flightHash(t: FlightTimes | null) {
  if (!t) return "";
  const parts: string[] = [];
  if (t.outboundDep && t.outboundArr) parts.push(`ida:${t.outboundDep}-${t.outboundArr}`);
  if (t.inboundDep && t.inboundArr) parts.push(`volta:${t.inboundDep}-${t.inboundArr}`);
  return parts.length ? `#tm-voo=${parts.join(";")}` : "";
}

function buildWhatsAppUrlFromContact(contact: WhatsAppContact, message: string) {
  if (!contact || !message.trim()) return null;
  if (contact.whatsappE164) return buildWhatsAppLink(contact.whatsappE164, message);
  const base = contact.whatsappUrl;
  if (!base) return null;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}text=${encodeURIComponent(message)}`;
}

/** Link na mensagem WhatsApp (curto, amigável). */
function siteUrl(program: Program) {
  return program === "SMILES" ? SMILES_SITE_URL : LATAM_SITE_URL;
}

/** Link que o atendente abre/copia (login direto na LATAM). */
function openSiteUrl(program: Program) {
  return program === "SMILES" ? SMILES_SITE_URL : LATAM_LOGIN_URL;
}

function programLabel(program: Program) {
  return program === "SMILES" ? "Smiles" : "LATAM";
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    prompt("Copie:", value);
    return false;
  }
}

function fmtPts(n: number) {
  return (n || 0).toLocaleString("pt-BR");
}

type Props = {
  open: boolean;
  program: Program;
  cedenteId: string;
  cedenteNome: string;
  /** Cliente da venda (mostrado na conferência da extensão). */
  clienteNome?: string;
  /** Saldo cadastrado no momento da sugestão. */
  accountPoints?: number;
  /** Pontos desta emissão (ida + volta). */
  salePoints?: number;
  creds: Creds;
  loadingCreds: boolean;
  credsError: string;
  whatsapp: WhatsAppContact;
  whatsappPhoneLabel?: string;
  /** Pré-preenche trecho/PAX da tela de venda. */
  initialTripKind?: TripKind;
  initialAdults?: number;
  initialChildren?: number;
  /** Bebê: entra no link de pesquisa, não consome CPF do cedente. */
  initialInfants?: number;
  /** Outras contas elegíveis — troca sem apagar trecho, datas, passageiros e Order ID. */
  cedenteOptions?: Array<{
    id: string;
    nomeCompleto: string;
    identificador: string;
    pts: number;
    leftoverPoints: number;
    ownerName: string;
  }>;
  onSwitchCedente?: (cedenteId: string) => void | Promise<void>;
  /** Pedido do parceiro Voar Fácil escolhido na venda (voos + passageiros). */
  voarFacilOrder?: VoarFacilOrderLite | null;
  onVoarFacilOrder?: (order: VoarFacilOrderLite) => void;
  /** Ordem já lida do Telegram na etapa 1: voo e passageiros entram sozinhos ao abrir. */
  telegramPrefill?: { key: string; passengerText: string; flight: TelegramFlightApply | null } | null;
  onClose: () => void;
  onComplete: (result: {
    purchaseCode: string | null;
    pagamentoLink: string | null;
    searchLink: string | null;
    departureDate: string | null;
    returnDate: string | null;
    skippedOrder: boolean;
    /** Cartão da taxa na venda: SELF | VIAS | USER:id */
    feeCardPreset?: string | null;
    /** PAX usados no link de pesquisa (só quando houve pesquisa). Vale para a venda. */
    searchPax?: { adt: number; chd: number; inf: number } | null;
  }) => void;
};


type LatamCardPref = { ownerId: string; cardId: string; pinned?: boolean };
const LATAM_CARD_PREF_KEY = "tm:latam-card-pref:";

function readLatamCardPref(userId: string): LatamCardPref | null {
  if (!userId) return null;
  try {
    const raw = window.localStorage.getItem(LATAM_CARD_PREF_KEY + userId);
    const j = raw ? JSON.parse(raw) : null;
    if (j && typeof j.cardId === "string" && typeof j.ownerId === "string") {
      return { ownerId: j.ownerId, cardId: j.cardId, pinned: Boolean(j.pinned) };
    }
  } catch {
    /* sem storage */
  }
  return null;
}

function writeLatamCardPref(userId: string, pref: LatamCardPref) {
  if (!userId) return;
  try {
    window.localStorage.setItem(LATAM_CARD_PREF_KEY + userId, JSON.stringify(pref));
  } catch {
    /* sem storage */
  }
}

export default function BiometriaWizardModal({
  open,
  program,
  cedenteId,
  cedenteNome,
  clienteNome = "",
  accountPoints = 0,
  salePoints = 0,
  creds,
  loadingCreds,
  credsError,
  whatsapp,
  whatsappPhoneLabel,
  initialTripKind = "IDA",
  initialAdults = 1,
  initialChildren = 0,
  initialInfants = 0,
  cedenteOptions = [],
  onSwitchCedente,
  voarFacilOrder = null,
  onVoarFacilOrder,
  telegramPrefill = null,
  onClose,
  onComplete,
}: Props) {
  const [step, setStep] = useState<Step>("creds");
  const [codeWatchAfter, setCodeWatchAfter] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState<string | null>(null);
  const [otpMeta, setOtpMeta] = useState<{ subject: string; date: string | null } | null>(
    null
  );
  const [otpSynced, setOtpSynced] = useState(true);
  const [otpReason, setOtpReason] = useState<string | null>(null);
  const [orderLinkInput, setOrderLinkInput] = useState("");
  const [bioLinkInput, setBioLinkInput] = useState("");

  const [searchTrip, setSearchTrip] = useState<TripKind>("IDA");
  const [searchOrigin, setSearchOrigin] = useState("");
  const [searchDestination, setSearchDestination] = useState("");
  const [searchOutbound, setSearchOutbound] = useState("");
  const [searchInbound, setSearchInbound] = useState("");
  /** Horário do voo que o cliente mandou no Telegram (a extensão seleciona esse voo). */
  const [flightTimes, setFlightTimes] = useState<FlightTimes | null>(null);
  const [searchAdt, setSearchAdt] = useState(1);
  const [searchChd, setSearchChd] = useState(0);
  const [searchInf, setSearchInf] = useState(0);

  /** Extensão LATAM — passo após o link de pesquisa. */
  const [useLatamExtension, setUseLatamExtension] = useState(true);
  const [latamPassengerText, setLatamPassengerText] = useState("");
  const [docExtracting, setDocExtracting] = useState(false);
  const [docExtractError, setDocExtractError] = useState("");
  const [docExtractWarnings, setDocExtractWarnings] = useState<string[]>([]);
  const [screenCapture, setScreenCapture] = useState<string | null>(null);
  const [showTelegram, setShowTelegram] = useState(false);
  const [showVoarFacil, setShowVoarFacil] = useState(false);
  const [latamPaymentCards, setLatamPaymentCards] = useState<
    Array<{
      id: string;
      label: string;
      last4: string;
      email?: string | null;
      isDefaultBoarding: boolean;
      isCompany: boolean;
      userId: string | null;
    }>
  >([]);
  const [latamPaymentCardId, setLatamPaymentCardId] = useState("");
  const [latamCardOwnerId, setLatamCardOwnerId] = useState("");
  const [latamEmployees, setLatamEmployees] = useState<
    Array<{ id: string; name: string; login: string }>
  >([]);
  const [latamExtSyncing, setLatamExtSyncing] = useState(false);
  const [latamExtMsg, setLatamExtMsg] = useState<string | null>(null);
  /** Identifica esta emissão (cada abertura do assistente) na sessão da extensão. */
  const saleKeyRef = useRef("");
  /** O que a extensão recebeu desta venda (para conferir). */
  const [extPrepared, setExtPrepared] = useState<{
    at: string;
    names: string[];
    clienteNome: string | null;
    route: string;
  } | null>(null);
  /** A extensão ainda está com dados de outra emissão. */
  const [staleExt, setStaleExt] = useState<{
    at: string | null;
    names: string[];
    clienteNome: string | null;
    cedenteNome: string | null;
    route: string;
  } | null>(null);
  /** Contato do titular (cartão/funcionário) — fallback se o texto não tiver e-mail/tel. */
  const [latamTitularContact, setLatamTitularContact] = useState<{
    email: string | null;
    phone: string | null;
  }>({ email: null, phone: null });
  const [latamAiPassengers, setLatamAiPassengers] = useState<
    ReturnType<typeof parsePassengerText> | null
  >(null);
  const [latamParseSource, setLatamParseSource] = useState<"regex" | "openai">(
    "regex"
  );
  const [latamAiParsing, setLatamAiParsing] = useState(false);
  const [liveAccountPoints, setLiveAccountPoints] = useState<number | null>(null);
  const [pickingCedente, setPickingCedente] = useState(false);
  const [cedentePickQ, setCedentePickQ] = useState("");
  const [cedenteSwitching, setCedenteSwitching] = useState(false);
  const [allCedentesLite, setAllCedentesLite] = useState<
    Array<{
      id: string;
      identificador: string;
      nomeCompleto: string;
      cpf?: string | null;
      status?: string;
    }>
  >([]);
  const [allCedentesLoading, setAllCedentesLoading] = useState(false);
  const openedOnce = useRef(false);
  const lastCedenteId = useRef(cedenteId);
  const pendingTelegramPrep = useRef(false);
  const lastLatamPrepKey = useRef("");

  const expectedPassengerCount = Math.max(
    0,
    searchAdt + searchChd + searchInf
  );

  const latamRegexPassengers = useMemo(
    () =>
      useLatamExtension
        ? parsePassengerText(latamPassengerText, latamTitularContact, searchOutbound)
        : [],
    [useLatamExtension, latamPassengerText, latamTitularContact, searchOutbound]
  );

  const latamParsedPassengers = useMemo(
    () =>
      collapseDuplicatePassengers(latamAiPassengers ?? latamRegexPassengers),
    [latamAiPassengers, latamRegexPassengers]
  );
  const latamMissingBirth = latamParsedPassengers.filter((p) => !p.birthDate);

  // Regex primeiro; se ficar incompleto, tenta OpenAI (não quebra se falhar).
  useEffect(() => {
    if (!useLatamExtension || !latamPassengerText.trim()) {
      setLatamAiPassengers(null);
      setLatamParseSource("regex");
      setLatamAiParsing(false);
      return;
    }
    if (
      !passengerParseNeedsAi(
        latamRegexPassengers,
        expectedPassengerCount,
        latamPassengerText
      )
    ) {
      setLatamAiPassengers(null);
      setLatamParseSource("regex");
      setLatamAiParsing(false);
      return;
    }

    let cancelled = false;
    setLatamAiParsing(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/latam-extension/parse-passengers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: latamPassengerText,
            expectedCount: expectedPassengerCount,
            travelDate: searchOutbound || null,
            titular: latamTitularContact,
          }),
        });
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && json?.ok && Array.isArray(json.passengers)) {
          setLatamAiPassengers(collapseDuplicatePassengers(json.passengers));
          setLatamParseSource(json.source === "openai" ? "openai" : "regex");
        } else {
          setLatamAiPassengers(null);
          setLatamParseSource("regex");
        }
      } catch {
        if (!cancelled) {
          setLatamAiPassengers(null);
          setLatamParseSource("regex");
        }
      } finally {
        if (!cancelled) setLatamAiParsing(false);
      }
    }, 700);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [
    useLatamExtension,
    latamPassengerText,
    expectedPassengerCount,
    latamRegexPassengers.length,
    latamTitularContact,
    searchOutbound,
  ]);

  const cpf = creds?.cpf || "";
  const email = creds?.programEmail || creds?.email || "";
  const programPass = creds?.programPassword || creds?.senhaPrograma || "";
  const emailPass = creds?.emailPassword || creds?.senhaEmail || "";

  const extractedOrderId = useMemo(
    () => (program === "LATAM" ? extractLatamOrderId(orderLinkInput) : null),
    [orderLinkInput, program]
  );
  const pagamentoLink = useMemo(
    () => (extractedOrderId ? buildLatamPagamentoLink(extractedOrderId) : null),
    [extractedOrderId]
  );
  const bioLinkNormalized = useMemo(
    () => (program === "LATAM" ? normalizeUnicoBiometriaLink(bioLinkInput) : null),
    [bioLinkInput, program]
  );
  const bioSendMessage = useMemo(() => {
    if (!bioLinkNormalized) return "";
    const nome = cedenteNome?.trim();
    return [
      nome ? `Olá, ${nome}! Tudo bem?` : "Olá, tudo bem?",
      "",
      "Segue o link da biometria:",
      bioLinkNormalized,
    ].join("\n");
  }, [bioLinkNormalized, cedenteNome]);
  const bioWaUrl = useMemo(
    () => buildWhatsAppUrlFromContact(whatsapp, bioSendMessage),
    [whatsapp, bioSendMessage]
  );

  const searchLink = useMemo(() => {
    if (program === "SMILES") {
      const url = buildSmilesSearchUrl(
        searchOrigin,
        searchDestination,
        searchOutbound,
        searchAdt,
        searchTrip === "IDA_VOLTA" ? searchInbound : null,
        { children: searchChd, infants: searchInf }
      );
      return url || null;
    }
    const latam = buildLatamSearchLink({
      origin: searchOrigin,
      destination: searchDestination,
      outbound: searchOutbound,
      inbound: searchInbound,
      trip: searchTrip === "IDA_VOLTA" ? "RT" : "OW",
      adt: searchAdt,
      chd: searchChd,
      inf: searchInf,
    });
    return latam ? latam + flightHash(flightTimes) : null;
  }, [
    flightTimes,
    program,
    searchOrigin,
    searchDestination,
    searchOutbound,
    searchInbound,
    searchTrip,
    searchAdt,
    searchChd,
    searchInf,
  ]);

  const loginMessage = useMemo(() => {
    const site = siteUrl(program);
    const label = programLabel(program);
    return [
      cedenteNome ? `Olá, ${cedenteNome}! Tudo bem?` : "Olá, tudo bem?",
      "",
      `Preciso que você acesse o site da ${label}, faça login com seus dados e me envie o código que chegar no e-mail:`,
      "",
      `Site: ${site}`,
      "",
      `Login (CPF): ${cpf.trim() || "—"}`,
      `Senha ${label}: ${programPass.trim() || "—"}`,
    ].join("\n");
  }, [cedenteNome, program, cpf, programPass]);

  const loginWaUrl = useMemo(
    () => buildWhatsAppUrlFromContact(whatsapp, loginMessage),
    [whatsapp, loginMessage]
  );

  const manualEmailMessage = useMemo(() => {
    return [
      cedenteNome ? `Olá, ${cedenteNome}! Tudo bem?` : "Olá, tudo bem?",
      "",
      "Preciso que você entre no e-mail e me envie o código de verificação que acabou de chegar.",
      "",
      `E-mail: ${email.trim() || "—"}`,
      `Senha do e-mail: ${emailPass.trim() || "—"}`,
    ].join("\n");
  }, [cedenteNome, email, emailPass]);

  const manualEmailWaUrl = useMemo(
    () => buildWhatsAppUrlFromContact(whatsapp, manualEmailMessage),
    [whatsapp, manualEmailMessage]
  );

  useEffect(() => {
    if (!open) {
      openedOnce.current = false;
      return;
    }

    const justOpened = !openedOnce.current;
    openedOnce.current = true;

    if (justOpened) {
      setStep("creds");
      setCodeWatchAfter(null);
      setManualMode(false);
      setOtpCode(null);
      setOtpMeta(null);
      setOtpError(null);
      setOtpSynced(true);
      setOtpReason(null);
      setOrderLinkInput("");
      setBioLinkInput("");
      setSearchTrip(initialTripKind);
      setSearchOrigin("");
      setSearchDestination("");
      setSearchOutbound("");
      setSearchInbound("");
      setSearchAdt(Math.max(1, Math.min(9, Math.floor(initialAdults) || 1)));
      setSearchChd(Math.max(0, Math.min(9, Math.floor(initialChildren) || 0)));
      setSearchInf(Math.max(0, Math.min(9, Math.floor(initialInfants) || 0)));
      setUseLatamExtension(true);
      setLatamPassengerText("");
      setDocExtracting(false);
      setDocExtractError("");
      setDocExtractWarnings([]);
      setLatamPaymentCardId("");
      setLatamExtMsg(null);
      setExtPrepared(null);
      setStaleExt(null);
      lastLatamPrepKey.current = "";
      saleKeyRef.current = `${cedenteId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setPickingCedente(false);
      setCedentePickQ("");
      lastCedenteId.current = cedenteId;
      return;
    }

    if (lastCedenteId.current === cedenteId) return;
    lastCedenteId.current = cedenteId;
    setStep("creds");
    setCodeWatchAfter(null);
    setManualMode(false);
    setOtpLoading(false);
    setOtpCode(null);
    setOtpMeta(null);
    setOtpError(null);
    setOtpSynced(true);
    setOtpReason(null);
    setLiveAccountPoints(null);
    setPickingCedente(false);
    setCedentePickQ("");
  }, [
    open,
    cedenteId,
    program,
    initialTripKind,
    initialAdults,
    initialChildren,
    initialInfants,
  ]);

  const fetchOtp = useCallback(async (opts?: { force?: boolean }) => {
    if (!cedenteId) return;
    setOtpLoading(true);
    setOtpError(null);
    try {
      const params = new URLSearchParams({
        cedenteId,
        program,
      });
      if (codeWatchAfter) params.set("after", codeWatchAfter);
      if (opts?.force) params.set("force", "1");

      const res = await fetch(`/api/emails/verification-code?${params}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Falha ao buscar código.");

      setOtpSynced(Boolean(json.synced));
      setOtpReason(json.reason || null);

      if (!json.synced) {
        setManualMode(true);
        setOtpCode(null);
        setOtpMeta(null);
        return;
      }

      if (json.latest?.code) {
        setOtpCode(String(json.latest.code));
        setOtpMeta({
          subject: String(json.latest.subject || ""),
          date: json.latest.date || null,
        });
      } else {
        setOtpCode(null);
        setOtpMeta(null);
      }
    } catch (e) {
      setOtpError(e instanceof Error ? e.message : "Falha ao buscar código.");
    } finally {
      setOtpLoading(false);
    }
  }, [cedenteId, program, codeWatchAfter]);

  function markCodeWatch(atMs = Date.now()) {
    const iso = new Date(atMs).toISOString();
    setCodeWatchAfter((prev) => {
      if (!prev) return iso;
      // Mantém o marco mais cedo (WhatsApp / abrir site antes do Seguir).
      return new Date(prev).getTime() <= atMs ? prev : iso;
    });
  }

  function startCodeStep() {
    // Se ainda não marcou (WhatsApp/site), olha 3 min atrás — código já pedido na cia.
    const lookbackMs = Date.now() - OTP_LOOKBACK_MS;
    setCodeWatchAfter((prev) => {
      if (!prev) return new Date(lookbackMs).toISOString();
      return new Date(prev).getTime() <= lookbackMs
        ? prev
        : new Date(lookbackMs).toISOString();
    });
    setStep("code");
    setManualMode(!email);
  }

  useEffect(() => {
    if (!open || step !== "code" || manualMode || !codeWatchAfter) return;
    void fetchOtp();
    const t = window.setInterval(() => void fetchOtp(), 60_000);
    return () => window.clearInterval(t);
  }, [open, step, manualMode, codeWatchAfter, fetchOtp]);

  function resolveFeeCardPreset(): string | null {
    const selected = latamPaymentCards.find((c) => c.id === latamPaymentCardId);
    if (!latamPaymentCardId || !selected) return null;
    if (selected.isCompany || latamCardOwnerId === VIAS_OWNER_ID) return "VIAS";
    const sess = getSession();
    const me = sess?.id || "";
    // Dono real é o do cartão escolhido (o seletor de dono pode ter ficado em "você").
    const owner =
      selected.userId ||
      (latamCardOwnerId && latamCardOwnerId !== VIAS_OWNER_ID ? latamCardOwnerId : "");
    // Emissor só emite: o cartão é sempre do sócio vinculado ou da Vias Aéreas.
    if (sess?.role === "emissor" || emissorViewNow().preview) {
      return owner && owner !== me ? `USER:${owner}` : null;
    }
    if (!owner || owner === me) return "SELF";
    return `USER:${owner}`;
  }

  function finish(opts: { purchaseCode: string | null; skippedOrder: boolean }) {
    onComplete({
      purchaseCode: opts.purchaseCode,
      pagamentoLink:
        opts.purchaseCode && program === "LATAM"
          ? buildLatamPagamentoLink(opts.purchaseCode)
          : null,
      searchLink,
      departureDate: searchOutbound || null,
      returnDate:
        searchTrip === "IDA_VOLTA" && searchInbound ? searchInbound : null,
      skippedOrder: opts.skippedOrder,
      feeCardPreset: resolveFeeCardPreset(),
      searchPax: searchLink
        ? { adt: searchAdt, chd: searchChd, inf: searchInf }
        : null,
    });
  }

  /** Aplica voo (abre a pesquisa) e passageiros — Telegram ou pedido Voar Fácil. */
  function applyFlightAndPassengers(payload: {
    flight?: {
      origin?: string;
      destination?: string;
      outbound?: string;
      inbound?: string;
      trip?: string;
      adt?: number;
      chd?: number;
      inf?: number;
      outboundDep?: string;
      outboundArr?: string;
      inboundDep?: string;
      inboundArr?: string;
    } | null;
    passengerText: string;
    /** false = só preenche (não abre a aba da pesquisa). */
    openSearch?: boolean;
  }) {
    const f = payload.flight;
    const openSearch = payload.openSearch !== false;
    if (f) {
      const times: FlightTimes = {
        outboundDep: f.outboundDep || "",
        outboundArr: f.outboundArr || "",
        inboundDep: f.inboundDep || "",
        inboundArr: f.inboundArr || "",
      };
      setFlightTimes(times.outboundDep || times.inboundDep ? times : null);
      if (f.origin) setSearchOrigin(f.origin);
      if (f.destination) setSearchDestination(f.destination);
      if (f.outbound) setSearchOutbound(f.outbound);
      if (f.inbound) setSearchInbound(f.inbound);
      setSearchTrip(
        f.inbound || f.trip === "IDA_VOLTA" ? "IDA_VOLTA" : "IDA"
      );
      setSearchAdt(Math.max(1, Math.min(9, f.adt || 1)));
      setSearchChd(Math.max(0, Math.min(9, f.chd || 0)));
      setSearchInf(Math.max(0, Math.min(9, f.inf || 0)));
      if (program === "LATAM" && f.origin && f.destination && f.outbound) {
        const link = buildLatamSearchLink({
          origin: f.origin,
          destination: f.destination,
          outbound: f.outbound,
          inbound: f.inbound,
          trip: f.inbound || f.trip === "IDA_VOLTA" ? "RT" : "OW",
          adt: f.adt || 1,
          chd: f.chd,
          inf: f.inf,
        });
        if (link && openSearch) window.open(link + flightHash(times), "_blank");
      } else if (f.origin && f.destination && f.outbound) {
        const url = buildSmilesSearchUrl(
          f.origin,
          f.destination,
          f.outbound,
          f.adt || 1,
          f.trip === "IDA_VOLTA" ? f.inbound || null : null,
          { children: f.chd, infants: f.inf }
        );
        if (url && openSearch) window.open(url, "_blank");
      }
    }
    if (payload.passengerText.trim()) {
      setLatamPassengerText(dedupePassengerText(payload.passengerText));
      setUseLatamExtension(true);
      pendingTelegramPrep.current = true;
      // Já vai para a extensão: ela é preparada sozinha com os passageiros lidos.
      if (program === "LATAM" && openSearch) setStep("extension");
    }
  }

  function applyVoarFacil(order: VoarFacilOrderLite, opts?: { openSearch?: boolean }) {
    const d = order.data;
    const ida = d.legs.find((l) => l.direction === "IDA") || d.legs[0];
    const volta = d.legs.find((l) => l.direction === "VOLTA");
    applyFlightAndPassengers({
      flight: ida
        ? {
            origin: ida.from,
            destination: ida.to,
            outbound: ida.date,
            inbound: volta?.date || "",
            trip: volta ? "IDA_VOLTA" : "IDA",
            adt: Math.max(1, d.counts.adt || 0),
            chd: d.counts.chd || 0,
            inf: d.counts.inf || 0,
          }
        : null,
      passengerText: voarFacilPassengerText(d),
      openSearch: opts?.openSearch,
    });
  }

  // Fluxo parceiro: trecho, datas, PAX e passageiros já entram do pedido ao abrir
  const vfAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      vfAppliedRef.current = null;
      return;
    }
    if (!voarFacilOrder) return;
    if (vfAppliedRef.current === voarFacilOrder.id) return;
    vfAppliedRef.current = voarFacilOrder.id;
    applyVoarFacil(voarFacilOrder, { openSearch: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, voarFacilOrder?.id]);

  // Ordem lida do Telegram na Nova venda: preenche voo e passageiros sem ler de novo
  const tgAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      tgAppliedRef.current = null;
      return;
    }
    if (!telegramPrefill || voarFacilOrder) return;
    if (tgAppliedRef.current === telegramPrefill.key) return;
    tgAppliedRef.current = telegramPrefill.key;
    if (latamPassengerText.trim() && !telegramPrefill.flight) return;
    applyFlightAndPassengers({
      flight: telegramPrefill.flight,
      passengerText: latamPassengerText.trim() ? latamPassengerText : telegramPrefill.passengerText,
      openSearch: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, telegramPrefill?.key]);

  function openVoarFacil() {
    if (voarFacilOrder) applyVoarFacil(voarFacilOrder, { openSearch: false });
    else setShowVoarFacil(true);
  }

  function goAfterCode() {
    setStep("search");
  }

  function goAfterSearch() {
    if (program === "LATAM") setStep("extension");
    else finish({ purchaseCode: null, skippedOrder: true });
  }

  /**
   * Carrega cartões começando pelo "Padrão da taxa" (Dados de pagamento);
   * sem padrão, usa o último cartão usado neste navegador.
   */
  async function loadLatamPaymentCardsWithPref() {
    const me = getSession()?.id || "";
    if (!latamPaymentCardId) {
      try {
        const prev = emissorViewNow().preview;
        const res = await fetch(
          `/api/funcionarios/payment-cards/default${prev ? `?emissorId=${encodeURIComponent(prev.id)}` : ""}`,
          { cache: "no-store" }
        );
        const json = await res.json().catch(() => null);
        const def = json?.ok ? json.data : null;
        if (def?.id) {
          const ownerId = def.isCompany ? VIAS_OWNER_ID : def.userId || me;
          setLatamCardOwnerId(ownerId);
          return loadLatamPaymentCards(ownerId, def.id);
        }
      } catch {
        /* segue para o último usado */
      }
      const pref = readLatamCardPref(me);
      if (pref) {
        setLatamCardOwnerId(pref.ownerId);
        return loadLatamPaymentCards(pref.ownerId, pref.cardId);
      }
    }
    return loadLatamPaymentCards();
  }

  async function loadLatamPaymentCards(ownerId?: string, preferCardId?: string) {
    try {
      const me = getSession()?.id || "";
      const rawOwner = ownerId || latamCardOwnerId || me;
      const viasMode = rawOwner === VIAS_OWNER_ID;
      // API: cartões do user + empresa; para Vias pedimos o do logado (inclui company)
      const uid = viasMode ? me : rawOwner;
      if (!latamCardOwnerId && me) setLatamCardOwnerId(me);
      const qs = uid ? `?userId=${encodeURIComponent(uid)}` : "";
      const res = await fetch(`/api/funcionarios/payment-cards${qs}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) return;
      const list = Array.isArray(json.data) ? json.data : [];
      setLatamPaymentCards(list);
      setLatamPaymentCardId((prev) => {
        if (!prev && preferCardId && list.some((c: { id: string }) => c.id === preferCardId)) {
          return preferCardId;
        }
        if (prev && list.some((c: { id: string }) => c.id === prev)) {
          // Se mudou para Vias, força cartão empresa se o atual não for
          if (viasMode) {
            const cur = list.find((c: { id: string }) => c.id === prev);
            if (cur?.isCompany) return prev;
            return (
              list.find((c: { isCompany: boolean }) => c.isCompany)?.id || prev
            );
          }
          return prev;
        }
        if (viasMode) {
          return (
            list.find((c: { isCompany: boolean }) => c.isCompany)?.id ||
            list[0]?.id ||
            ""
          );
        }
        const def = list.find(
          (c: {
            isDefaultBoarding: boolean;
            isCompany: boolean;
            userId: string | null;
          }) => c.isDefaultBoarding && !c.isCompany && (!uid || c.userId === uid)
        );
        return (
          def?.id ||
          list.find((c: { isCompany: boolean }) => !c.isCompany)?.id ||
          list[0]?.id ||
          ""
        );
      });
    } catch {
      /* ignore */
    }
  }

  async function loadLatamEmployeesForCards() {
    try {
      const res = await fetch("/api/funcionarios", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) return;
      const list = (Array.isArray(json.data) ? json.data : [])
        .filter((u: { isActive?: boolean }) => u.isActive !== false)
        .map((u: { id: string; name: string; login: string }) => ({
          id: u.id,
          name: u.name,
          login: u.login,
        }));
      setLatamEmployees(list);
      const me = getSession()?.id || "";
      if (me) setLatamCardOwnerId((prev) => prev || me);
    } catch {
      /* ignore */
    }
  }

  /** E-mail/tel do titular do cartão (ou do funcionário dono) para fallback nos pax. */
  async function loadLatamTitularContact() {
    try {
      const card = latamPaymentCards.find((c) => c.id === latamPaymentCardId);
      const me = getSession()?.id || "";
      const rawOwner = latamCardOwnerId || card?.userId || me;
      const hintUserId =
        rawOwner === VIAS_OWNER_ID ? me : rawOwner || me;
      const qs = hintUserId
        ? `?userId=${encodeURIComponent(hintUserId)}`
        : "";
      const res = await fetch(
        `/api/funcionarios/payment-cards/titular-hint${qs}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => null);
      const hint = json?.ok ? json.data : null;
      setLatamTitularContact({
        email:
          (card?.email || "").trim() ||
          (hint?.email || "").trim() ||
          null,
        phone: (hint?.phone || "").trim() || null,
      });
    } catch {
      setLatamTitularContact({ email: null, phone: null });
    }
  }

  async function extractDocumentsFromFiles(
    fileList: FileList | File[] | null,
    existingOverride?: string
  ) {
    if (!fileList?.length) return;
    setDocExtracting(true);
    setDocExtractError("");
    setDocExtractWarnings([]);
    try {
      const fd = new FormData();
      Array.from(fileList)
        .slice(0, 12)
        .forEach((f) => fd.append("files", f));
      fd.append("existingText", existingOverride ?? latamPassengerText);
      const res = await fetch("/api/documents/extract", {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Falha ao ler documentos.");
      }
      const merged = String(json.mergedText || json.passengerText || "");
      setLatamPassengerText(dedupePassengerText(merged));
      setDocExtractWarnings(
        Array.isArray(json.warnings) ? json.warnings.map(String) : []
      );
      if (!json.passengers?.length) {
        setDocExtractError(
          "Nenhum passageiro reconhecido — confira a foto, a tela ou cole o texto."
        );
      }
      setScreenCapture(null);
    } catch (e: any) {
      setDocExtractError(e?.message || "Falha ao ler documentos.");
    } finally {
      setDocExtracting(false);
    }
  }

  async function captureTelegramScreen() {
    const media = navigator.mediaDevices;
    if (!media?.getDisplayMedia) {
      setDocExtractError(
        "Este navegador não deixa escolher a tela. Tire um print e cole (Ctrl+V / ⌘V) na caixa."
      );
      return;
    }
    setDocExtractError("");
    let stream: MediaStream | null = null;
    try {
      stream = await media.getDisplayMedia({
        video: { frameRate: 2 },
        audio: false,
      });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      await new Promise((r) => window.setTimeout(r, 180));
      const w = video.videoWidth || 0;
      const h = video.videoHeight || 0;
      if (w < 8 || h < 8) throw new Error("Não deu para capturar a tela.");
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas indisponível.");
      ctx.drawImage(video, 0, 0);
      setScreenCapture(canvas.toDataURL("image/jpeg", 0.88));
    } catch (e: any) {
      const msg = String(e?.message || e || "");
      if (/not allowed|permission|denied|abort|NotAllowed/i.test(msg)) return;
      setDocExtractError(msg || "Falha ao selecionar a tela.");
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
    }
  }

  function onPassengerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files: File[] = [];
    const items = e.clipboardData?.items;
    if (items) {
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    const pastedText = String(e.clipboardData?.getData("text/plain") || "").trim();
    if (!files.length) return;
    e.preventDefault();
    const existing = pastedText
      ? [latamPassengerText.trim(), pastedText].filter(Boolean).join("\n\n")
      : latamPassengerText;
    if (pastedText) setLatamPassengerText(existing);
    void extractDocumentsFromFiles(files, existing);
  }

  async function syncLatamExtensionSession(nextUse?: boolean) {
    const on = typeof nextUse === "boolean" ? nextUse : useLatamExtension;
    setLatamExtSyncing(true);
    setLatamExtMsg(null);
    if (on && latamParsedPassengers.some((p) => !p.birthDate)) {
      setLatamExtMsg(
        "Data de nascimento é obrigatória em todos os passageiros."
      );
      setLatamExtSyncing(false);
      return;
    }
    try {
      const res = await fetch("/api/latam-extension/fill-session", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          useExtension: on,
          passengerText: latamPassengerText,
          passengers: latamParsedPassengers,
          expectedCount: expectedPassengerCount,
          travelDate: searchOutbound || null,
          paymentCardId: latamPaymentCardId || null,
          saleHint: extractedOrderId || searchLink || null,
          context: {
            saleKey: saleKeyRef.current,
            clienteNome: clienteNome || null,
            cedenteNome: cedenteNome || null,
            origin: searchOrigin || null,
            destination: searchDestination || null,
            outbound: searchOutbound || null,
            inbound: searchTrip === "IDA_VOLTA" ? searchInbound || null : null,
            outboundDep: flightTimes?.outboundDep || null,
            outboundArr: flightTimes?.outboundArr || null,
            inboundDep: flightTimes?.inboundDep || null,
            inboundArr: flightTimes?.inboundArr || null,
            preparedBy: getSession()?.name || getSession()?.login || null,
          },
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Falha ao sincronizar extensão.");
      }
      const n = json.data?.passengers?.length ?? 0;
      if (on) {
        const ctx = json.data?.context || {};
        setExtPrepared({
          at: String(ctx.preparedAt || new Date().toISOString()),
          names: (json.data?.passengers || []).map((p: { firstName?: string; lastName?: string }) =>
            [p.firstName, p.lastName].filter(Boolean).join(" ")
          ),
          clienteNome: ctx.clienteNome || null,
          route: [ctx.origin, ctx.destination].filter(Boolean).join(" → "),
        });
        setStaleExt(null);
      } else {
        setExtPrepared(null);
      }
      const badCpf = latamParsedPassengers.filter(
        (p) => p.cpf && (p.cpfValid === false || !isValidCpf(p.cpf))
      ).length;
      setLatamExtMsg(
        on
          ? badCpf
            ? `Extensão pronta · ${n} passageiro(s), mas ${badCpf} CPF incorreto — confira antes de emitir.`
            : `Extensão pronta · ${n} passageiro(s)${
                latamParseSource === "openai" ? " (IA)" : ""
              }. Abra a LATAM com a extensão.`
          : "Extensão desligada nesta venda."
      );
    } catch (e) {
      setLatamExtMsg(e instanceof Error ? e.message : "Erro ao sincronizar.");
    } finally {
      setLatamExtSyncing(false);
    }
  }

  const latamPrepKey = latamParsedPassengers
    .map((p) => `${p.firstName}|${p.lastName}|${p.cpf}|${p.birthDate}|${p.email}|${p.phone}`)
    .join(";");

  useEffect(() => {
    if (!open || step !== "extension") return;
    if (!useLatamExtension) return;
    if (latamAiParsing || docExtracting) return;
    if (!latamParsedPassengers.length) {
      lastLatamPrepKey.current = "";
      return;
    }
    if (latamParsedPassengers.some((p) => !p.birthDate)) return;
    if (lastLatamPrepKey.current === latamPrepKey) return;

    const t = window.setTimeout(() => {
      lastLatamPrepKey.current = latamPrepKey;
      pendingTelegramPrep.current = false;
      void syncLatamExtensionSession(true);
    }, 800);
    return () => window.clearTimeout(t);
  }, [
    open,
    step,
    useLatamExtension,
    latamAiParsing,
    docExtracting,
    latamPrepKey,
    latamParsedPassengers,
  ]);

  // Ao entrar no passo: confere se a extensão ainda está com dados de outra emissão
  useEffect(() => {
    if (!open || step !== "extension") return;
    let alive = true;
    fetch("/api/latam-extension/fill-session", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive || !j?.ok) return;
        const d = j.data || {};
        const ctx = d.context || {};
        const pax: Array<{ firstName?: string; lastName?: string }> = Array.isArray(d.passengers)
          ? d.passengers
          : [];
        // Gravada agora pela leitura do Telegram desta venda: não é de outra emissão
        const fromThisTelegram =
          ctx.source === "telegram" && (pendingTelegramPrep.current || Boolean(telegramPrefill));
        if (d.useExtension && pax.length && ctx.saleKey !== saleKeyRef.current && !fromThisTelegram) {
          setStaleExt({
            at: ctx.preparedAt || (d.updatedAt ? new Date(d.updatedAt).toISOString() : null),
            names: pax.map((p) => [p.firstName, p.lastName].filter(Boolean).join(" ")),
            clienteNome: ctx.clienteNome || null,
            cedenteNome: ctx.cedenteNome || null,
            route: [ctx.origin, ctx.destination].filter(Boolean).join(" → "),
          });
        } else {
          setStaleExt(null);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, step]);

  // Ao entrar no passo: carrega cartões e pré-seleciona o padrão de taxa
  useEffect(() => {
    if (!open || step !== "extension") return;
    void loadLatamEmployeesForCards();
    void loadLatamPaymentCardsWithPref();
  }, [open, step]);

  // Guarda o último cartão usado (a menos que haja um fixado)
  useEffect(() => {
    if (!open || step !== "extension" || !latamPaymentCardId) return;
    const me = getSession()?.id || "";
    writeLatamCardPref(me, {
      ownerId: latamCardOwnerId || me,
      cardId: latamPaymentCardId,
      pinned: false,
    });
  }, [open, step, latamPaymentCardId, latamCardOwnerId]);

  // Cartão empresa → titular Vias Aéreas (taxa da empresa, não do funcionário)
  useEffect(() => {
    if (!latamPaymentCardId) return;
    const card = latamPaymentCards.find((c) => c.id === latamPaymentCardId);
    if (card?.isCompany && latamCardOwnerId !== VIAS_OWNER_ID) {
      setLatamCardOwnerId(VIAS_OWNER_ID);
    }
  }, [latamPaymentCardId, latamPaymentCards, latamCardOwnerId]);

  // Contato do titular para fallback de e-mail/tel nos passageiros
  useEffect(() => {
    if (!open || step !== "extension" || !useLatamExtension) return;
    void loadLatamTitularContact();
  }, [
    open,
    step,
    useLatamExtension,
    latamPaymentCardId,
    latamCardOwnerId,
    latamPaymentCards,
  ]);

  useEffect(() => {
    if (!open || !cedenteId) {
      setLiveAccountPoints(null);
      return;
    }

    let cancelled = false;

    async function loadPoints() {
      try {
        const res = await fetch(
          `/api/cedentes/${encodeURIComponent(cedenteId)}/pontos?program=${encodeURIComponent(
            program
          )}`,
          { cache: "no-store" }
        );
        const j = await res.json().catch(() => null);
        if (cancelled || !j?.ok || typeof j.points !== "number") return;
        setLiveAccountPoints(Math.max(0, Math.trunc(j.points)));
      } catch {
        // mantém o saldo da sugestão
      }
    }

    void loadPoints();
    const t = window.setInterval(() => void loadPoints(), 8000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [open, cedenteId, program]);

  useEffect(() => {
    if (!open || !pickingCedente || allCedentesLite.length > 0) return;
    let cancelled = false;
    setAllCedentesLoading(true);
    void (async () => {
      try {
        const res = await fetch("/api/cedentes/lite", { cache: "no-store" });
        const j = await res.json().catch(() => null);
        if (cancelled || !j?.ok || !Array.isArray(j.rows)) return;
        setAllCedentesLite(
          j.rows.filter(
            (r: { id?: string; status?: string }) =>
              r?.id && String(r.status || "APPROVED").toUpperCase() === "APPROVED"
          )
        );
      } catch {
        // cai na lista da busca atual
      } finally {
        if (!cancelled) setAllCedentesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, pickingCedente, allCedentesLite.length]);

  const otherCedentes = useMemo(() => {
    const q = cedentePickQ.trim().toLowerCase();
    const ptsMap = new Map(cedenteOptions.map((c) => [c.id, c]));
    const source =
      allCedentesLite.length > 0
        ? allCedentesLite.map((r) => {
            const known = ptsMap.get(r.id);
            return {
              id: r.id,
              nomeCompleto: r.nomeCompleto || known?.nomeCompleto || "—",
              identificador: r.identificador || known?.identificador || "",
              pts: known?.pts ?? null,
              leftoverPoints: known?.leftoverPoints ?? null,
              ownerName: known?.ownerName || "",
              cpf: r.cpf || "",
            };
          })
        : cedenteOptions.map((c) => ({
            ...c,
            pts: c.pts as number | null,
            leftoverPoints: c.leftoverPoints as number | null,
            cpf: "",
          }));

    return source
      .filter((c) => {
        if (c.id === cedenteId) return false;
        if (!q) return true;
        const hay =
          `${c.nomeCompleto} ${c.identificador} ${c.ownerName} ${c.cpf}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const la = a.leftoverPoints;
        const lb = b.leftoverPoints;
        if (la != null && lb != null && la !== lb) return lb - la;
        if (la != null && lb == null) return -1;
        if (la == null && lb != null) return 1;
        return String(a.nomeCompleto).localeCompare(String(b.nomeCompleto), "pt-BR");
      })
      .slice(0, 60);
  }, [allCedentesLite, cedenteOptions, cedenteId, cedentePickQ]);

  async function applyCedenteSwitch(nextId: string, nome: string) {
    if (!onSwitchCedente || nextId === cedenteId || cedenteSwitching) return;
    const ok = window.confirm(
      `Trocar para ${nome}?\n\nLogin e código de acesso recomeçam neste cedente. Trecho, datas, passageiros, cartão e Order ID continuam.`
    );
    if (!ok) return;
    setCedenteSwitching(true);
    try {
      await onSwitchCedente(nextId);
    } finally {
      setCedenteSwitching(false);
    }
  }

  if (!open) return null;

  const stepsForProgram: Step[] =
    program === "LATAM"
      ? ["creds", "code", "search", "extension", "order"]
      : ["creds", "code", "search"];

  const stepIndex = stepsForProgram.indexOf(step);
  const ptsNaConta =
    liveAccountPoints != null ? liveAccountPoints : Math.max(0, Math.trunc(accountPoints));
  const ptsEmissao = Math.max(0, Math.trunc(salePoints));
  const ptsSobra = ptsNaConta - ptsEmissao;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl shadow-slate-900/20 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-900">
              {program === "LATAM" ? "Biometria LATAM" : "Acesso Smiles"}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Passo {stepIndex + 1} de {stepsForProgram.length}
              {cedenteNome ? ` • ${cedenteNome}` : ""}
              {whatsappPhoneLabel ? ` • ${whatsappPhoneLabel}` : ""}
            </div>
            {onSwitchCedente ? (
              <button
                type="button"
                className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                onClick={() => {
                  setPickingCedente((v) => !v);
                  setCedentePickQ("");
                }}
              >
                {pickingCedente ? "Cancelar troca" : "Trocar cedente"}
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-600 hover:bg-slate-50"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 flex gap-1.5">
          {stepsForProgram.map((s, i) => (
            <div
              key={s}
              className={cn(
                "h-1.5 flex-1 rounded-full",
                i <= stepIndex ? "bg-slate-900" : "bg-slate-200"
              )}
            />
          ))}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Na conta
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
              {fmtPts(ptsNaConta)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Esta emissão
            </div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
              {fmtPts(ptsEmissao)}
            </div>
          </div>
          <div
            className={cn(
              "rounded-xl border px-3 py-2",
              ptsSobra < 0
                ? "border-rose-200 bg-rose-50"
                : "border-emerald-200 bg-emerald-50"
            )}
          >
            <div
              className={cn(
                "text-[10px] font-semibold uppercase tracking-wide",
                ptsSobra < 0 ? "text-rose-700" : "text-emerald-800"
              )}
            >
              Vai sobrar
            </div>
            <div
              className={cn(
                "mt-0.5 text-sm font-bold tabular-nums",
                ptsSobra < 0 ? "text-rose-800" : "text-emerald-900"
              )}
            >
              {fmtPts(ptsSobra)}
            </div>
          </div>
        </div>

        {pickingCedente ? (
          <div className="mt-4 rounded-2xl border border-sky-200 bg-sky-50/50 p-4">
            <div className="text-sm font-semibold text-slate-900">Escolher outro cedente</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Trecho, datas, passageiros, cartão e Order ID ficam. Só o login e o código desta
              conta recomeçam.
            </p>
            <label className="relative mt-3 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-sky-300 focus:ring-2 focus:ring-sky-900/10"
                placeholder="Buscar por nome, ID ou CPF"
                value={cedentePickQ}
                onChange={(e) => setCedentePickQ(e.target.value)}
                autoFocus
              />
            </label>
            <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white">
              {allCedentesLoading && !otherCedentes.length ? (
                <div className="px-3 py-6 text-center text-sm text-slate-500">
                  Carregando cedentes…
                </div>
              ) : otherCedentes.length ? (
                otherCedentes.map((c) => {
                  const leftover =
                    c.leftoverPoints == null ? null : Math.trunc(c.leftoverPoints);
                  const short = leftover != null && leftover < 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={cedenteSwitching}
                      className="flex w-full items-start justify-between gap-3 border-b border-slate-100 px-3 py-2.5 text-left last:border-0 hover:bg-slate-50 disabled:opacity-60"
                      onClick={() => applyCedenteSwitch(c.id, c.nomeCompleto)}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900">
                          {c.nomeCompleto}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {c.identificador}
                          {c.ownerName ? ` · ${c.ownerName}` : ""}
                        </div>
                      </div>
                      <div
                        className={cn(
                          "shrink-0 text-right text-[11px] font-medium tabular-nums",
                          short ? "text-amber-700" : "text-slate-600"
                        )}
                      >
                        {c.pts == null ? "—" : `${fmtPts(c.pts)} pts`}
                        {leftover != null ? (
                          <div className="font-normal text-slate-400">
                            sobra {fmtPts(leftover)}
                          </div>
                        ) : null}
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="px-3 py-6 text-center text-sm text-slate-500">
                  {cedentePickQ.trim()
                    ? "Nenhum cedente com esse nome."
                    : "Nenhum outro cedente cadastrado."}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {step === "creds" ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="font-semibold text-slate-900">
                1. Credenciais da conta {programLabel(program)}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Peça ao cedente para logar no site e te enviar o código do e-mail.
              </p>

              <EmailNaoSincronizadoAviso
                className="mt-3"
                cedenteId={cedenteId}
                emailRedirecionado={creds?.emailRedirecionado}
              />

              {loadingCreds ? (
                <div className="mt-3 flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Carregando credenciais…
                </div>
              ) : credsError ? (
                <div className="mt-3 text-sm text-rose-600">{credsError}</div>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <CredBox label="CPF / Login" value={cpf} />
                  <CredBox label={`Senha ${programLabel(program)}`} value={programPass} />
                  <CredBox label="E-mail" value={email} />
                  <CredBox label="Senha do e-mail" value={emailPass} />
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(openSiteUrl(program))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                  Copiar link
                </button>
                <button
                  type="button"
                  onClick={() => {
                    markCodeWatch();
                    window.open(openSiteUrl(program), "_blank", "noopener,noreferrer");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  Abrir link
                </button>
              </div>

              <div className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Mensagem pronta
              </div>
              <div className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] leading-relaxed text-slate-700">
                {loginMessage}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(loginMessage)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                  Copiar mensagem
                </button>
                <button
                  type="button"
                  disabled={!loginWaUrl}
                  onClick={() => {
                    if (!loginWaUrl) return;
                    // Marca o horário do envio para filtrar códigos antigos.
                    markCodeWatch();
                    window.open(loginWaUrl, "_blank", "noopener,noreferrer");
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium",
                    loginWaUrl
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      : "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                  )}
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                  Enviar por WhatsApp
                </button>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={startCodeStep}
                className="inline-flex h-11 items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Seguir
              </button>
            </div>
          </div>
        ) : null}

        {step === "code" ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="font-semibold text-slate-900">2. Código de verificação</div>
              <p className="mt-1 text-xs text-slate-500">
                Busca o código mais recente da {programLabel(program)} deste
                cedente — puxa até 3 min antes; contador de 5 min desde a
                chegada (ENC/Fwd do Outlook também)
                {codeWatchAfter
                  ? ` · a partir de ${new Date(codeWatchAfter).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}`
                  : ""}
                .
              </p>

              {!manualMode && otpSynced ? (
                <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
                  {otpLoading ? (
                    <div className="flex items-center gap-2 text-sm text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      Procurando o último código no Gmail…
                    </div>
                  ) : otpCode ? (
                    <div>
                      <div className="text-xs font-medium text-emerald-700">
                        Último código encontrado
                      </div>
                      <div className="mt-1 font-mono text-3xl font-bold tracking-widest text-slate-900">
                        {otpCode}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {formatArrivedAt(otpMeta?.date) ? (
                          <div className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900">
                            Chegou às {formatArrivedAt(otpMeta?.date)}
                          </div>
                        ) : null}
                        <OtpCountdown
                          arrivedIso={otpMeta?.date}
                          program={program}
                        />
                      </div>
                      {otpMeta?.subject ? (
                        <div className="mt-1.5 text-xs text-slate-500">{otpMeta.subject}</div>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void copyText(otpCode)}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden />
                        Copiar código
                      </button>
                    </div>
                  ) : (
                    <div className="text-sm text-slate-600">
                      Ainda não chegou um código novo deste cedente nesse intervalo.
                    </div>
                  )}
                  {otpError ? <div className="mt-2 text-xs text-rose-600">{otpError}</div> : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void fetchOtp({ force: true })}
                      disabled={otpLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {otpLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                      )}
                      Atualizar
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualMode(true)}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Fazer manual
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <div className="text-sm font-semibold text-amber-950">
                    {otpReason === "cedente_sem_email" || !email
                      ? "Cedente sem e-mail cadastrado"
                      : otpReason === "gmail_not_configured"
                      ? "Caixa da empresa não conectada"
                      : "Modo manual"}
                  </div>
                  <p className="mt-1 text-xs text-amber-900">
                    Peça ao cedente para abrir o e-mail e te enviar o código. Credenciais:
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <CredBox label="E-mail" value={email} />
                    <CredBox label="Senha do e-mail" value={emailPass} />
                  </div>
                  <div className="mt-3 whitespace-pre-wrap rounded-xl border border-amber-200 bg-white px-3 py-2 text-[11px] text-slate-700">
                    {manualEmailMessage}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText(manualEmailMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Copiar mensagem
                    </button>
                    <button
                      type="button"
                      disabled={!manualEmailWaUrl}
                      onClick={() => {
                        if (!manualEmailWaUrl) return;
                        window.open(manualEmailWaUrl, "_blank", "noopener,noreferrer");
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium",
                        manualEmailWaUrl
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "cursor-not-allowed border-slate-200 text-slate-400"
                      )}
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                      WhatsApp
                    </button>
                    {email ? (
                      <button
                        type="button"
                        onClick={() => {
                          setManualMode(false);
                          void fetchOtp({ force: true });
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                      >
                        Tentar puxar do Gmail
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <button
                type="button"
                onClick={() => setStep("creds")}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={goAfterCode}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <SkipForward className="h-4 w-4" aria-hidden />
                  Pular
                </button>
                <button
                  type="button"
                  onClick={goAfterCode}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  {otpCode ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" aria-hidden />
                      Seguir com código
                    </>
                  ) : (
                    "Seguir"
                  )}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {step === "search" ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="font-semibold text-slate-900">
                3. Link de pesquisa (milhas)
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Preencha o trecho para abrir a busca{" "}
                {program === "SMILES" ? "Smiles" : "LATAM"} já em milhas.
                Adultos/crianças/bebês vêm da venda — bebê entra no link, mas não
                conta CPF do cedente. Dá para ler rota e passageiros no Telegram.
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSearchTrip("IDA")}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs font-semibold",
                    searchTrip === "IDA"
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  Somente ida
                </button>
                <button
                  type="button"
                  onClick={() => setSearchTrip("IDA_VOLTA")}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs font-semibold",
                    searchTrip === "IDA_VOLTA"
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  Ida e volta
                </button>
                {voarFacilOrder ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800">
                    <Plane className="h-3.5 w-3.5" />
                    Preenchido do pedido Voar Fácil {voarFacilOrder.pedido || ""}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowTelegram(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Ler no Telegram
                  </button>
                )}
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    De (IATA)
                  </label>
                  <input
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm uppercase outline-none focus:ring-2 focus:ring-slate-900/10"
                    value={searchOrigin}
                    maxLength={3}
                    onChange={(e) => setSearchOrigin(toIata(e.target.value))}
                    placeholder="SAO"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Para (IATA)
                  </label>
                  <input
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm uppercase outline-none focus:ring-2 focus:ring-slate-900/10"
                    value={searchDestination}
                    maxLength={3}
                    onChange={(e) => setSearchDestination(toIata(e.target.value))}
                    placeholder="POA"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Data ida
                  </label>
                  <TicketSearchDateInput
                    value={searchOutbound}
                    onChange={(iso) => {
                      setSearchOutbound(iso);
                      if (iso && searchInbound && searchInbound < iso) setSearchInbound("");
                    }}
                  />
                  <p className="text-[11px] text-slate-500">
                    Digite dia e mês; o ano entra sozinho. Dá para editar o ano (até 12 meses).
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Data volta
                  </label>
                  <TicketSearchDateInput
                    value={searchInbound}
                    disabled={searchTrip !== "IDA_VOLTA"}
                    onChange={setSearchInbound}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Adultos (12+) · CPF
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={9}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                    value={searchAdt}
                    onChange={(e) =>
                      setSearchAdt(Math.max(1, Math.min(9, Number(e.target.value) || 1)))
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Crianças · CPF
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={9}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                      value={searchChd}
                      onChange={(e) =>
                        setSearchChd(Math.max(0, Math.min(9, Number(e.target.value) || 0)))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Bebês · sem CPF
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={9}
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                      value={searchInf}
                      onChange={(e) =>
                        setSearchInf(Math.max(0, Math.min(9, Number(e.target.value) || 0)))
                      }
                    />
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                No link:{" "}
                {program === "SMILES" ? (
                  <>
                    <span className="font-mono">adults={searchAdt}</span>
                    {" · "}
                    <span className="font-mono">children={searchChd}</span>
                    {" · "}
                    <span className="font-mono">infants={searchInf}</span>
                  </>
                ) : (
                  <>
                    <span className="font-mono">adt={searchAdt}</span>
                    {" · "}
                    <span className="font-mono">chd={searchChd}</span>
                    {" · "}
                    <span className="font-mono">inf={searchInf}</span>
                  </>
                )}
                {" · "}
                CPF do cedente:{" "}
                <b className="tabular-nums text-slate-800">
                  {Math.max(1, searchAdt + searchChd)}
                </b>
              </p>

              {searchLink ? (
                <div className="mt-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                    Link gerado (milhas)
                  </div>
                  <div className="mt-1 break-all rounded-xl border border-emerald-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-800">
                    {searchLink}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText(searchLink)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Copiar link
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        window.open(searchLink, "_blank", "noopener,noreferrer")
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      Abrir pesquisa {program === "SMILES" ? "Smiles" : "LATAM"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-white px-3 py-3 text-[11px] text-slate-500">
                  Preencha origem, destino e datas para gerar o link.
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <button
                type="button"
                onClick={() => setStep("code")}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={goAfterSearch}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <SkipForward className="h-4 w-4" aria-hidden />
                  Pular
                </button>
                <button
                  type="button"
                  onClick={goAfterSearch}
                  className="inline-flex h-11 items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Seguir
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {step === "extension" ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="font-semibold text-slate-900">
                4. Extensão LATAM
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Prepare passageiros e cartão para preencher na LATAM. Desmarque
                só se for emitir sem a extensão.
              </p>

              {useLatamExtension && staleExt && !extPrepared ? (
                <div className="mt-3 rounded-xl border-2 border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                  <div className="font-bold">
                    ⚠ A extensão ainda está com os dados de OUTRA emissão
                  </div>
                  <div className="mt-1 space-y-0.5">
                    <div>
                      Preparada {fmtPreparedAt(staleExt.at)}
                      {staleExt.clienteNome ? <> · cliente <b>{staleExt.clienteNome}</b></> : null}
                      {staleExt.route ? <> · {staleExt.route}</> : null}
                    </div>
                    <div>
                      Passageiros salvos: <b>{staleExt.names.join(", ") || "—"}</b>
                    </div>
                  </div>
                  <div className="mt-1.5 font-semibold">
                    Não preencha na LATAM antes de preparar a extensão com os passageiros desta venda.
                  </div>
                </div>
              ) : null}

              {useLatamExtension && extPrepared ? (
                <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                  <div className="font-bold">✓ Extensão preparada para esta venda {fmtPreparedAt(extPrepared.at)}</div>
                  <div className="mt-1 space-y-0.5">
                    <div>
                      Cliente: <b>{extPrepared.clienteNome || "—"}</b>
                      {extPrepared.route ? <> · {extPrepared.route}</> : null}
                    </div>
                    <div>
                      Passageiros ({extPrepared.names.length}): <b>{extPrepared.names.join(", ") || "—"}</b>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={useLatamExtension}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setUseLatamExtension(on);
                      if (on) {
                        void loadLatamEmployeesForCards();
                        void loadLatamPaymentCardsWithPref();
                      } else void syncLatamExtensionSession(false);
                    }}
                  />
                  Usar extensão LATAM
                </label>

                {useLatamExtension ? (
                  <div className="mt-3 space-y-3">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                          Passageiros (colar, foto ou tela do Telegram)
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!voarFacilOrder ? (
                          <button
                            type="button"
                            disabled={docExtracting}
                            onClick={() => setShowTelegram(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Telegram
                          </button>
                          ) : null}
                          {voarFacilOrder ? (
                            <button
                              type="button"
                              disabled={docExtracting}
                              onClick={openVoarFacil}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 shadow-sm hover:bg-sky-100 disabled:opacity-60"
                            >
                              <Plane className="h-3.5 w-3.5" />
                              Recarregar do pedido
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={docExtracting}
                            onClick={() => void captureTelegramScreen()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
                          >
                            <Monitor className="h-3.5 w-3.5" />
                            Selecionar tela
                          </button>
                          <label
                            className={cn(
                              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm hover:bg-slate-50",
                              docExtracting && "pointer-events-none opacity-60"
                            )}
                          >
                            {docExtracting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            {docExtracting ? "Lendo…" : "Ler documentos"}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/jpg"
                              multiple
                              className="hidden"
                              disabled={docExtracting}
                              onChange={(e) => {
                                void extractDocumentsFromFiles(e.target.files);
                                e.target.value = "";
                              }}
                            />
                          </label>
                        </div>
                      </div>
                      <p className="mt-1 text-[10px] text-slate-500">
                        Vários passageiros: cole texto/print, selecione a tela, ou
                        conecte o Telegram com o código, escolha a conversa e a
                        OpenAI lê o que estiver lá.
                      </p>
                      <textarea
                        className="mt-1 min-h-[120px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-slate-300 focus:ring-2 focus:ring-slate-900/10"
                        value={latamPassengerText}
                        onChange={(e) => setLatamPassengerText(e.target.value)}
                        onPaste={onPassengerPaste}
                        placeholder={
                          "Rosiele Dias Vieira\n03323904206\n12/02/1997\n\nemail@exemplo.com\n81999999999\n\n(nome + CPF + data, mesmo sem rótulo; 1 e-mail + 1 tel → todos)"
                        }
                      />
                      {docExtractError ? (
                        <p className="mt-1 text-[11px] font-medium text-amber-800">
                          {docExtractError}
                        </p>
                      ) : null}
                      {docExtractWarnings.length > 0 ? (
                        <ul className="mt-1 space-y-0.5 text-[10px] text-slate-500">
                          {docExtractWarnings.map((w, i) => (
                            <li key={`${w}-${i}`}>• {w}</li>
                          ))}
                        </ul>
                      ) : null}
                      {latamParsedPassengers.length > 0 ? (
                        <ul className="mt-1.5 space-y-1.5 text-[11px] text-slate-600">
                          {latamParsedPassengers.map((p, i) => {
                            const cpfOk =
                              p.cpfValid !== false &&
                              (!p.cpf || isValidCpf(p.cpf));
                            const cpfBad = Boolean(p.cpf && !cpfOk);
                            const cpfGen = Boolean(p.cpfGenerated);
                            const missingBirth = !p.birthDate;
                            return (
                            <li
                              key={`${p.cpf || p.firstName}-${i}`}
                              className={
                                missingBirth
                                  ? "rounded-md border border-red-200 bg-red-50 px-2 py-1.5"
                                  : cpfBad
                                  ? "rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5"
                                  : cpfGen
                                    ? "rounded-md border border-sky-200 bg-sky-50 px-2 py-1.5"
                                  : "rounded-md bg-slate-50 px-2 py-1.5"
                              }
                            >
                              <div>
                                {i + 1}.{" "}
                                <b>
                                  {[p.firstName, p.lastName]
                                    .filter(Boolean)
                                    .join(" ") || "(sem nome)"}
                                </b>
                                {(() => {
                                  const kind = latamPaxKindFromBirth(
                                    p.birthDate,
                                    searchOutbound
                                  );
                                  if (kind === "CHD") return " · Criança";
                                  if (kind === "INF") return " · Bebê";
                                  return "";
                                })()}
                                {p.gender
                                  ? ` · ${p.gender === "F" ? "Fem" : "Masc"}`
                                  : ""}
                              </div>
                              <div className="mt-0.5 text-slate-500">
                                {p.birthDateBR ? (
                                  `Nasc ${p.birthDateBR}`
                                ) : (
                                  <span className="font-semibold text-red-700">
                                    Nasc obrigatório
                                  </span>
                                )}
                                {" · "}
                                {p.cpf ? (
                                  cpfBad ? (
                                    <span className="font-semibold text-amber-800">
                                      CPF {p.cpf} (incorreto)
                                    </span>
                                  ) : cpfGen ? (
                                    <span className="font-semibold text-sky-800">
                                      CPF {p.cpf} (gerado)
                                    </span>
                                  ) : (
                                    `CPF ${p.cpf}`
                                  )
                                ) : p.nationality || p.nationalityLabel ? (
                                  "sem CPF (estrangeiro)"
                                ) : (
                                  "CPF —"
                                )}
                                {" · "}
                                {p.email || "e-mail —"}
                                {" · "}
                                {p.phone ? `Tel ${p.phone}` : "tel —"}
                              </div>
                              {p.nationality ||
                              p.nationalityLabel ||
                              p.documentNumber ? (
                                <div className="mt-0.5 text-slate-500">
                                  {[
                                    p.nationalityLabel ||
                                      p.nationality ||
                                      "Brasil",
                                    p.documentNumber
                                      ? `${
                                          p.documentType === "ID"
                                            ? "Identidade"
                                            : "Passaporte"
                                        } ${p.documentNumber}`
                                      : "documento —",
                                  ].join(" · ")}
                                </div>
                              ) : null}
                              {cpfBad ? (
                                <div className="mt-1 text-[10px] font-semibold text-amber-800">
                                  CPF inválido — confira os dígitos antes de
                                  emitir. O valor não foi apagado.
                                </div>
                              ) : null}
                              {cpfGen && !cpfBad ? (
                                <div className="mt-1 text-[10px] font-semibold text-sky-800">
                                  CPF gerado automaticamente (não veio no
                                  texto). Cliente altera no check-in. Em voo
                                  internacional o CPF fica vazio — vai só o
                                  documento.
                                </div>
                              ) : null}
                              {missingBirth ? (
                                <div className="mt-1 text-[10px] font-semibold text-red-700">
                                  Data de nascimento é obrigatória — complete no
                                  texto.
                                </div>
                              ) : null}
                            </li>
                            );
                          })}
                        </ul>
                      ) : latamPassengerText.trim() ? (
                        <p className="mt-1 text-[11px] text-amber-700">
                          Não deu para organizar — confira o formato.
                          {latamAiParsing
                            ? " Tentando leitura inteligente…"
                            : expectedPassengerCount >
                                latamRegexPassengers.length
                              ? ` (achou ${latamRegexPassengers.length} de ${expectedPassengerCount})`
                              : ""}
                        </p>
                      ) : null}
                      {latamMissingBirth.length > 0 ? (
                        <p className="mt-1 text-[11px] font-medium text-red-700">
                          {latamMissingBirth.length} passageiro
                          {latamMissingBirth.length === 1 ? "" : "s"} sem data de
                          nascimento. Não dá para emitir sem isso.
                        </p>
                      ) : null}
                      {latamAiParsing ? (
                        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                          Completando leitura dos passageiros…
                        </p>
                      ) : null}
                      {latamParseSource === "openai" &&
                      latamParsedPassengers.length > 0 ? (
                        <p className="mt-1 text-[11px] text-sky-700">
                          Lista ajustada automaticamente ({latamParsedPassengers.length}{" "}
                          passageiro
                          {latamParsedPassengers.length === 1 ? "" : "s"}).
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                        Cartão (taxa / pagamento)
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Cartão empresa = taxa de embarque da Vias Aéreas. Cartão
                        do funcionário = taxa dele. CVV você digita na LATAM.
                      </p>
                      <select
                        className="mt-1.5 mb-1.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                        value={latamCardOwnerId || getSession()?.id || ""}
                        onChange={(e) => {
                          const id = e.target.value;
                          setLatamCardOwnerId(id);
                          setLatamPaymentCardId("");
                          void loadLatamPaymentCards(id);
                        }}
                      >
                        <option value={VIAS_OWNER_ID}>
                          Vias Aéreas (empresa)
                        </option>
                        {latamEmployees.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name || u.login}
                            {u.id === getSession()?.id ? " (você)" : ""}
                          </option>
                        ))}
                      </select>
                      <select
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"
                        value={latamPaymentCardId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setLatamPaymentCardId(id);
                          const card = latamPaymentCards.find((c) => c.id === id);
                          if (card?.isCompany) {
                            setLatamCardOwnerId(VIAS_OWNER_ID);
                          } else if (card?.userId) {
                            setLatamCardOwnerId(card.userId);
                          }
                        }}
                      >
                        <option value="">Sem cartão (só passageiros)</option>
                        {latamPaymentCards.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.isCompany ? "Vias Aéreas · " : ""}
                            {c.label} · •••• {c.last4}
                            {c.isDefaultBoarding ? " (padrão taxa)" : ""}
                          </option>
                        ))}
                      </select>
                      {emissorViewNow().asEmissor ? (
                        <p className="mt-1 text-[11px] text-slate-500">
                          Abre com o cartão padrão do seu sócio. Você pode escolher outro sócio ou a Vias
                          Aéreas.
                        </p>
                      ) : (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Abre com o cartão marcado como{" "}
                        <Link
                          href="/dashboard/funcionarios/dados-pagamento"
                          className="font-semibold text-sky-700 underline"
                          target="_blank"
                        >
                          padrão da taxa
                        </Link>{" "}
                        (ou o último usado).
                      </p>
                      )}
                      {latamCardOwnerId === VIAS_OWNER_ID ||
                      latamPaymentCards.find((c) => c.id === latamPaymentCardId)
                        ?.isCompany ? (
                        <p className="mt-1 text-[11px] font-medium text-violet-700">
                          Taxa de embarque desta emissão: Vias Aéreas
                        </p>
                      ) : null}
                      {latamPaymentCards.length === 0 && !emissorViewNow().asEmissor ? (
                        <p className="mt-1 text-[11px] text-slate-500">
                          Nenhum cartão cadastrado. Cadastre em{" "}
                          <Link
                            href="/dashboard/funcionarios/dados-pagamento"
                            className="font-semibold text-sky-700 underline"
                            target="_blank"
                          >
                            Dados de pagamento
                          </Link>
                          .
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      disabled={
                        latamExtSyncing || latamMissingBirth.length > 0
                      }
                      onClick={() => void syncLatamExtensionSession(true)}
                      className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      {latamExtSyncing ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden
                        />
                      ) : null}
                      Preparar extensão
                    </button>
                    {latamExtMsg ? (
                      <p className="text-[11px] text-slate-600">{latamExtMsg}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <button
                type="button"
                onClick={() => setStep("search")}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setStep("order")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <SkipForward className="h-4 w-4" aria-hidden />
                  Pular
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      useLatamExtension &&
                      !extPrepared &&
                      !window.confirm(
                        staleExt
                          ? `A extensão ainda está com os passageiros de outra emissão (${staleExt.names.join(", ") || "—"}). Seguir mesmo assim?`
                          : "A extensão não foi preparada para esta venda. Seguir mesmo assim?"
                      )
                    )
                      return;
                    setStep("order");
                  }}
                  className="inline-flex h-11 items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Seguir
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {step === "order" ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="font-semibold text-slate-900">
                5. Order ID e link de pagamento
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Cole o link da reserva ou o Order ID. Se preferir, pule e siga para a emissão.
              </p>
              <input
                className="mt-3 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                value={orderLinkInput}
                onChange={(e) => setOrderLinkInput(e.target.value)}
                placeholder="Link com orderId ou Order ID (LA…)"
              />
              {orderLinkInput.trim() && !extractedOrderId ? (
                <div className="mt-2 text-[11px] text-rose-600">
                  Order ID inválido (precisa começar com LA).
                </div>
              ) : null}
              {extractedOrderId ? (
                <div className="mt-2 text-[11px] text-emerald-700">
                  Order ID: <b className="font-mono">{extractedOrderId}</b>
                </div>
              ) : null}
              {pagamentoLink ? (
                <div className="mt-3">
                  <div className="break-all rounded-xl border border-emerald-200 bg-white px-3 py-2 font-mono text-[11px]">
                    {pagamentoLink}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText(pagamentoLink)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Copiar link
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        window.open(pagamentoLink, "_blank", "noopener,noreferrer")
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-medium text-sky-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      Abrir pagamento
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="font-semibold text-slate-900">
                Link da biometria (Unico)
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Cole o link do intro ou do process. O intro é convertido automaticamente para o
                link que o cedente deve abrir.
              </p>
              <input
                className="mt-3 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
                value={bioLinkInput}
                onChange={(e) => setBioLinkInput(e.target.value)}
                placeholder="https://cadastro.unico.app/flow/intro?…&id=…"
              />
              {bioLinkInput.trim() && !bioLinkNormalized ? (
                <div className="mt-2 text-[11px] text-rose-600">
                  Link Unico inválido. Use o intro (com id=) ou o /process/….
                </div>
              ) : null}
              {bioLinkNormalized ? (
                <div className="mt-3">
                  <div className="break-all rounded-xl border border-emerald-200 bg-white px-3 py-2 font-mono text-[11px]">
                    {bioLinkNormalized}
                  </div>
                  {bioLinkNormalized !== bioLinkInput.trim() ? (
                    <div className="mt-1.5 text-[11px] text-emerald-700">
                      Convertido do intro → process
                    </div>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText(bioLinkNormalized)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Copiar link
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(bioSendMessage)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden />
                      Copiar mensagem
                    </button>
                    <button
                      type="button"
                      disabled={!bioWaUrl}
                      onClick={() => {
                        if (!bioWaUrl) return;
                        window.open(bioWaUrl, "_blank", "noopener,noreferrer");
                      }}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium",
                        bioWaUrl
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "cursor-not-allowed border-slate-200 text-slate-400"
                      )}
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                      Enviar por WhatsApp
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <button
                type="button"
                onClick={() => setStep("extension")}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Voltar
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => finish({ purchaseCode: null, skippedOrder: true })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <SkipForward className="h-4 w-4" aria-hidden />
                  Pular e emitir
                </button>
                <button
                  type="button"
                  disabled={!extractedOrderId}
                  onClick={() =>
                    finish({
                      purchaseCode: extractedOrderId,
                      skippedOrder: false,
                    })
                  }
                  className={cn(
                    "inline-flex h-11 items-center justify-center rounded-xl px-5 text-sm font-semibold",
                    extractedOrderId
                      ? "bg-slate-900 text-white hover:bg-slate-800"
                      : "cursor-not-allowed bg-slate-200 text-slate-500"
                  )}
                >
                  Seguir para emissão
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      {screenCapture ? (
        <ScreenRegionPicker
          dataUrl={screenCapture}
          busy={docExtracting}
          onCancel={() => setScreenCapture(null)}
          onConfirm={(file) => void extractDocumentsFromFiles([file])}
        />
      ) : null}
      {showVoarFacil ? (
        <VoarFacilOrderPicker
          onClose={() => setShowVoarFacil(false)}
          onPick={(o) => {
            onVoarFacilOrder?.(o);
            applyVoarFacil(o);
            setShowVoarFacil(false);
          }}
        />
      ) : null}

      {showTelegram ? (
        <TelegramPassengerPicker
          existingText={latamPassengerText}
          expectedCount={expectedPassengerCount}
          emission={{
            origin: searchOrigin,
            destination: searchDestination,
            outbound: searchOutbound,
            inbound: searchInbound,
            trip: searchTrip,
            adt: searchAdt,
            chd: searchChd,
            inf: searchInf,
            expectedCount: expectedPassengerCount,
          }}
          onClose={() => setShowTelegram(false)}
          onApply={(payload) => {
            applyFlightAndPassengers(payload);
            setShowTelegram(false);
          }}
        />
      ) : null}
    </div>
  );
}

function CredBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-0.5 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-900">
          {value || "—"}
        </span>
        {value ? (
          <button
            type="button"
            onClick={() => void copyText(value)}
            className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label={`Copiar ${label}`}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** "às 14:32 (há 5 min)" */
function fmtPreparedAt(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hm = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Recife" });
  const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  const ago = min < 1 ? "agora" : min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
  return `às ${hm} (${ago})`;
}
