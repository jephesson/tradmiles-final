import {
  type TravelDocType,
  bareNationalityIso,
  extractTravelDocument,
  formatTravelDocumentLines,
  isForeignPassenger,
} from "@/lib/latam/travelDocument";
import { onlyDigits, isValidCpf } from "@/lib/cpf";

export type LatamPaxKind = "ADT" | "CHD" | "INF";

export type ParsedPassenger = {
  firstName: string;
  lastName: string;
  birthDate: string | null; // YYYY-MM-DD
  birthDateBR: string | null; // DD/MM/YYYY
  /** Formato LATAM: dd-mm-aaaa */
  birthDateLatam: string | null;
  cpf: string | null;
  /** false = 11 dígitos mas checksum inválido (mantém o valor e avisa na UI) */
  cpfValid: boolean | null;
  /** true = CPF gerado (documento veio RG/passaporte sem CPF) */
  cpfGenerated?: boolean;
  email: string | null;
  phone: string | null;
  gender: "M" | "F" | null;
  /** ISO-2 do país; ausente/null = brasileiro (fluxo de sempre, com CPF). */
  nationality?: string | null;
  nationalityLabel?: string | null;
  /** Passaporte ou identidade — LATAM pede em voo internacional e para estrangeiro. */
  documentType?: TravelDocType | null;
  documentNumber?: string | null;
  raw: string;
};

/** Aceita espaços soltos: 01 / 04 / 1991, 01-04-1991, 01.04.1991 */
const DATE_RE =
  /\b(\d{1,2})\s*[\/\-.\s]\s*(\d{1,2})\s*[\/\-.\s]\s*(\d{2,4})\b/;
/** Data colada: 02091974 ou 020972 */
const DATE_COMPACT_RE = /\b(\d{2})(\d{2})(\d{4}|\d{2})\b/;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
/** Celular BR com 9º dígito (DDD + 9 + 8) ou fixo (DDD + 8). */
const PHONE_CANDIDATE_RE =
  /\b(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?(?:9\d{4}|\d{4})[-\s]?\d{4}\b/;

/**
 * Rótulos — do mais longo ao mais curto.
 * Importante: "nascimento"/"sobrenome" antes de "nome"/"nasc" (evita casar no meio).
 */
const LABEL_KEYS = [
  "nome\\s*completo",
  "data(?:\\s+de)?\\s*nasc(?:imento)?",
  "dt\\.?\\s*nasc(?:imento)?",
  "nascido\\s*em",
  "primeiro\\s*nome",
  "ultimo\\s*nome",
  "último\\s*nome",
  "sobrenome",
  "nascimento",
  "nacionalidade",
  "nationality",
  "passaporte",
  "passport",
  "pasaporte",
  "documento",
  "telefone",
  "celular",
  "whatsapp",
  "passageira",
  "passageiro",
  // Antes de "pax" solto — senão "Pax do bebê: NOME" vira nome "do bebê NOME"
  "pax\\s+do\\s+beb[eê]",
  "pax\\s+bebe",
  "beb[eê]",
  "identidade",
  "rne",
  "cpf\\/?cnpj",
  "contato",
  "e-?mail",
  "genero",
  "gênero",
  "email",
  "mail",
  "nome",
  "nasc",
  "cpf",
  "cnpj",
  "doc",
  "idt",
  "cie",
  "dni",
  "rg",
  "dn",
  "pax",
  "fone",
  "zap",
  "wpp",
  "tel",
  "cel",
  "sexo",
].join("|");

const LABELED_LINE_RE = new RegExp(
  // Sem \\b após o rótulo: \\b ASCII falha em “bebê” (ê) e faz “Pax” casar sozinho.
  `^\\s*\\b(${LABEL_KEYS})(?=\\s*(?:\\([^)]*\\))?\\s*[:\\-–.=]|\\s*$|\\s)\\s*(?:\\([^)]*\\))?\\s*[:\\-–.=]?\\s*(.+)\\s*$`,
  "i"
);

export { isValidCpf, onlyDigits } from "@/lib/cpf";

function isoDateOnly(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (!br) return null;
  let year = Number(br[3]);
  if (br[3].length === 2) year += year >= 50 ? 1900 : 2000;
  const month = Number(br[2]);
  const day = Number(br[1]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function todayISORecife() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Recife",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** LATAM: bebê < 2 na data do voo; criança 2–11; adulto 12+. */
export function latamPaxKindFromBirth(
  birth: string | null | undefined,
  travelISO?: string | null
): LatamPaxKind {
  const b = isoDateOnly(birth);
  const t = isoDateOnly(travelISO) || todayISORecife();
  if (!b) return "ADT";
  const [by, bm, bd] = b.split("-").map(Number);
  const [ty, tm, td] = t.split("-").map(Number);
  let years = ty - by;
  if (tm < bm || (tm === bm && td < bd)) years -= 1;
  if (years < 2) return "INF";
  if (years < 12) return "CHD";
  return "ADT";
}

const PAX_KIND_RANK: Record<string, number> = { ADT: 0, CHD: 1, INF: 2 };

/** Ordem da LATAM: adultos, depois crianças, depois bebês (estável dentro do tipo). */
export function sortPassengersAdultChildInfant<
  T extends {
    birthDate?: string | null;
    birthDateBR?: string | null;
    paxType?: string | null;
  },
>(passengers: T[], travelISO?: string | null): T[] {
  return passengers
    .map((p, index) => {
      const typed = String(p.paxType || "").toUpperCase();
      const kind =
        typed === "ADT" || typed === "CHD" || typed === "INF"
          ? typed
          : latamPaxKindFromBirth(p.birthDate || p.birthDateBR, travelISO);
      return { p, index, rank: PAX_KIND_RANK[kind] ?? 0 };
    })
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((row) => row.p);
}

export function generateValidCpf(): string {
  const n: number[] = [];
  for (let i = 0; i < 9; i++) n.push(Math.floor(Math.random() * 10));
  if (n.every((d) => d === n[0])) n[8] = (n[8] + 1) % 10;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += n[i] * (10 - i);
  let d1 = (sum * 10) % 11;
  if (d1 === 10) d1 = 0;
  n.push(d1);
  sum = 0;
  for (let i = 0; i < 10; i++) sum += n[i] * (11 - i);
  let d2 = (sum * 10) % 11;
  if (d2 === 10) d2 = 0;
  n.push(d2);
  return n.join("");
}

/**
 * CPF com 11 dígitos. Se a IA mandar número e o zero da frente sumir
 * (03323904206 → 3323904206), recoloca o zero.
 */
export function normalizeCpfInput(raw: unknown): string | null {
  const d = onlyDigits(String(raw ?? ""));
  if (d.length === 11) return d;
  if (d.length === 10) return d.padStart(11, "0");
  return null;
}

function looksLikeBrMobile(d: string) {
  return /^[1-9]\d9\d{8}$/.test(d);
}

/** CPFs no texto: rótulo CPF primeiro, depois 11 dígitos que não sejam celular. */
export function extractCpfsFromSource(text: string): string[] {
  const s = String(text || "");
  const out: string[] = [];
  const push = (raw: string, force = false) => {
    const cpf = normalizeCpfInput(raw);
    if (!cpf || out.includes(cpf)) return;
    if (!force && looksLikeBrMobile(cpf) && !isValidCpf(cpf)) return;
    out.push(cpf);
  };
  for (const m of s.matchAll(
    /\bcpf\b[^0-9]{0,16}(\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}|\d{11})/gi
  )) {
    push(m[1], true);
  }
  for (const m of s.matchAll(/\b\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}\b/g)) {
    push(onlyDigits(m[0]));
  }
  for (const m of s.matchAll(/\b\d{11}\b/g)) {
    push(m[0]);
  }
  return out;
}

/** Mantém 11 dígitos mesmo com checksum inválido (para avisar, não apagar). */
function extractCpfDigits(s: string | null | undefined): string | null {
  return normalizeCpfInput(s);
}

function withCpfMeta<T extends { cpf: string | null }>(
  p: T
): T & { cpfValid: boolean | null } {
  const cpf = extractCpfDigits(p.cpf);
  return {
    ...p,
    cpf,
    cpfValid: cpf ? isValidCpf(cpf) : null,
  };
}

/** Telefone BR: 10 (fixo) ou 11 (celular com 9). Remove 55. */
function normalizePhone(s: string | null | undefined): string | null {
  let d = onlyDigits(String(s || ""));
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    d = d.slice(2);
  }
  if (d.length === 11 && /^[1-9]\d9\d{8}$/.test(d)) return d;
  if (d.length === 10 && /^[1-9]\d[2-5]\d{7}$/.test(d)) return d;
  // Celular sem DDD (9 dígitos) — raro, mas aceita
  if (d.length === 9 && /^9\d{8}$/.test(d)) return d;
  return null;
}

/**
 * Classifica sequência de 10–11 dígitos: CPF válido vs telefone.
 * Se já temos CPF, outro número de 10–11 vira telefone.
 */
function classifyDigits(
  digits: string,
  opts: {
    alreadyHasCpf?: boolean;
    labeledAs?: "cpf" | "phone" | null;
    /** Já há nome no bloco → 11 dígitos inválidos preferem CPF (avisar) a telefone */
    preferCpf?: boolean;
  } = {}
): "cpf" | "phone" | null {
  const d = onlyDigits(digits);
  if (opts.labeledAs === "phone") {
    return normalizePhone(d) || d.length === 10 || d.length === 11
      ? "phone"
      : null;
  }
  // Rotulado como CPF: aceita 11 dígitos mesmo se checksum falhar
  if (opts.labeledAs === "cpf") {
    return d.length === 11 ? "cpf" : null;
  }

  if (isValidCpf(d)) {
    if (opts.alreadyHasCpf && normalizePhone(d)) return "phone";
    return "cpf";
  }
  // Celular BR (DDD + 9…): nunca vira CPF "inválido" por preferência
  if (normalizePhone(d)) return "phone";
  // CPF inválido (11 dígitos) mas contexto de passageiro → manter como CPF
  if (d.length === 11 && opts.preferCpf && !opts.alreadyHasCpf) {
    return "cpf";
  }
  if (d.length === 11 || d.length === 10) {
    if (opts.alreadyHasCpf) return "phone";
    if (d.length === 11 && d[2] === "9") return "phone";
    // 11 dígitos que não parecem celular → CPF inválido (avisar)
    if (d.length === 11) return "cpf";
  }
  return null;
}

function toISODate(d: string, m: string, y: string) {
  let year = Number(y);
  if (year < 100) year += year >= 30 ? 1900 : 2000;
  // Erro de digitação comum no Zap: "1068" = 1968 (o 9 virou 0)
  if (year >= 1000 && year < 1100) year += 900;
  const month = String(Number(m)).padStart(2, "0");
  const day = String(Number(d)).padStart(2, "0");
  if (year < 1900 || year > 2100) return null;
  const mi = Number(month);
  const di = Number(day);
  if (mi < 1 || mi > 12 || di < 1 || di > 31) return null;
  return `${year}-${month}-${day}`;
}

function toBRDate(iso: string | null) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return null;
  return `${d}/${m}/${y}`;
}

function toLatamDate(iso: string | null) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return null;
  return `${d}-${m}-${y}`;
}

function sanitizeLatamName(s: string) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** F/M (ou Fem/Masc) solto no Zap — sexo, não parte do nome. */
function parseGenderToken(raw: string): "M" | "F" | null {
  const t = String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z]/g, "");
  if (t === "f" || t === "fem" || t === "feminino") return "F";
  if (t === "m" || t === "masc" || t === "masculino") return "M";
  return null;
}

function stripGenderTokensFromName(full: string): {
  name: string;
  gender: "M" | "F" | null;
} {
  const parts = sanitizeLatamName(full).split(/\s+/).filter(Boolean);
  let gender: "M" | "F" | null = null;
  const kept: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const g = parseGenderToken(part);
    // "F"/"M" solto no meio do nome é inicial ("Angela Caroline L F Soares"); só no fim é sexo
    const isInitial = part.replace(/\./g, "").length === 1 && i < parts.length - 1;
    if (g && parts.length > 1 && !isInitial) {
      gender = gender || g;
      continue;
    }
    kept.push(part);
  }
  return { name: kept.join(" "), gender };
}

/** Linha de dados ("12/04/1970 F 05053869090"): F/M solto é o sexo. */
function genderFromDataLine(line: string): "M" | "F" | null {
  if (!/\d/.test(line)) return null;
  for (const tok of String(line || "").split(/[\s,;|]+/)) {
    const g = parseGenderToken(tok);
    if (g) return g;
  }
  return null;
}

function splitName(full: string) {
  const parts = stripGenderTokensFromName(full)
    .name.split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
  };
}

export function guessGender(name: string): "M" | "F" | null {
  const first = sanitizeLatamName(name).split(/\s+/)[0]?.toLowerCase() || "";
  if (!first) return null;

  const male = new Set([
    "jose",
    "jorge",
    "andre",
    "lucas",
    "matheus",
    "mateus",
    "nicolas",
    "nicholas",
    "luca",
    "noah",
    "davi",
    "david",
    "gabriel",
    "rafael",
    "miguel",
    "samuel",
    "daniel",
    "henrique",
    "felipe",
    "guilherme",
    "alexandre",
    "kaique",
    "caique",
    "isaac",
    "isac",
    "moises",
    "juan",
    "luan",
    "bryan",
    "ryan",
    "ian",
    "enzo",
    "lorenzo",
    "theo",
    "heitor",
    "arthur",
    "artur",
    "victor",
    "vitor",
    "pedro",
    "paulo",
    "carlos",
    "marcos",
    "luis",
    "luiz",
    "bruno",
    "diego",
    "tiago",
    "thiago",
    "igor",
    "kevin",
    "erick",
    "eric",
    "joao",
    "wellington",
    "washington",
    "worlei",
    "ronaldo",
    "isaias",
    "jaci",
  ]);
  const female = new Set([
    "alice",
    "beatriz",
    "raquel",
    "isabel",
    "isabelle",
    "carmen",
    "ingrid",
    "lais",
    "nicole",
    "michele",
    "michelle",
    "irene",
    "ivone",
    "elis",
    "heloise",
    "louise",
    "jennifer",
    "kelly",
    "yasmin",
    "iasmin",
    "milene",
    "gisele",
    "giselle",
    "sheila",
    "debora",
    "deborah",
    "ester",
    "esther",
    "ruth",
    "rayssa",
    "raissa",
    "laura",
    "flavia",
    "jackeline",
    "jacqueline",
    "jakeline",
  ]);

  if (female.has(first)) return "F";
  if (male.has(first)) return "M";
  if (first.endsWith("a")) return "F";
  if (first.endsWith("o")) return "M";
  return null;
}

function normKey(k: string) {
  return k
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extrai nome mesmo quando a linha mistura Nasc/CPF/data. */
function extractNameFromLine(line: string): string {
  let s = String(line || "");
  s = s.replace(/[*~`]+/g, " ");
  s = s.replace(/_{2,}/g, " ");
  s = s.replace(EMAIL_RE, " ");
  s = s.replace(DATE_RE, " ");
  s = s.replace(DATE_COMPACT_RE, " ");
  s = s.replace(
    /\b(nome\s*completo|passageira|passageiro|pax(?:\s+do\s+beb[eê])?|pax\s+bebe|beb[eê]|contato|data\s+(?:de\s+)?nasc(?:imento)?|nascido\s*em|nasc(?:imento)?|dt\.?\s*nasc|dn|cpf\/?cnpj|cpf|c\.?p\.?f\.?|cnpj|rg|idt|identidade|passaporte|passport|rne|documento|doc|e-?mail|email|mail|tel(?:efone)?|cel(?:ular)?|whats?app?|zap|wpp|fone|sexo|genero)\b[:\s.=]*/gi,
    " "
  );
  s = s.replace(/^(?:do\s+)?beb[eê]\s+/i, " ");
  s = s.replace(/\b\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}\b/g, " ");
  s = s.replace(/\b[A-Z]{1,3}\d{5,9}\b/gi, " ");
  s = s.replace(/\b\d{8,13}\b/g, " ");
  return stripGenderTokensFromName(s).name;
}

/** Meses em PT (abreviado ou completo) → 01–12. */
const MONTH_NAME_TO_NUM: Record<string, string> = {
  jan: "01",
  janeiro: "01",
  fev: "02",
  fevereiro: "02",
  mar: "03",
  marco: "03",
  março: "03",
  abr: "04",
  abril: "04",
  mai: "05",
  maio: "05",
  jun: "06",
  junho: "06",
  jul: "07",
  julho: "07",
  ago: "08",
  agosto: "08",
  set: "09",
  setembro: "09",
  out: "10",
  outubro: "10",
  nov: "11",
  novembro: "11",
  dez: "12",
  dezembro: "12",
};

/** Ano com 4 dígitos primeiro: "12.03.1979" ganha de "29. 12.03" (fim do CPF + início da data). */
const DATE_FULL_YEAR_RE =
  /\b(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*((?:19|20)\d{2})\b/;
/** CPF com ou sem máscara (inclusive "000.000.000.00") — some antes de procurar data. */
const CPF_LIKE_RE = /\b\d{3}\.?\d{3}\.?\d{3}\s?[-.]?\s?\d{2}\b/g;

function parseDateFromText(s: string, { allowCompact = false } = {}): string | null {
  const original = String(s || "").trim();
  if (!original) return null;
  const raw = original.replace(CPF_LIKE_RE, " ").trim() || original;

  const full = raw.match(DATE_FULL_YEAR_RE);
  if (full) {
    const iso = toISODate(full[1], full[2], full[3]);
    if (iso) return iso;
  }

  // Numérico clássico: 02/05/1995, 02-05-1995, 02.05.1995
  const dateM = raw.match(DATE_RE);
  if (dateM) return toISODate(dateM[1], dateM[2], dateM[3]);

  // Com nome do mês: "--02-MAIO - 1995", "02 MAIO 1995", "15 de junho de 1988"
  const named = raw.match(
    /(\d{1,2})\s*[-–./\s]*\s*(?:de\s+)?([A-Za-zÀ-ÿ]{3,9})\s*(?:de\s+)?[-–./\s]*\s*(\d{2,4})/i
  );
  if (named) {
    const monthKey = named[2]
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "");
    const mm =
      MONTH_NAME_TO_NUM[monthKey] || MONTH_NAME_TO_NUM[monthKey.slice(0, 3)];
    if (mm) return toISODate(named[1], mm, named[3]);
  }

  // Só dígitos soltos no meio de lixo: "--02--05--1995"
  const digAll = onlyDigits(raw);
  const canCompact =
    allowCompact ||
    /\b(nasc|dn|nascimento|nascido)\b/i.test(raw) ||
    /^\d{8}$/.test(digAll);
  if (canCompact) {
    const compact = digAll.match(/^(\d{2})(\d{2})(\d{4})$/);
    if (compact) return toISODate(compact[1], compact[2], compact[3]);
  }
  return null;
}

/** Normaliza texto de Zap: espaços estranhos, rótulos colados, datas sujas. */
/** Títulos de seção da ordem de emissão do Telegram (EMISSOR / EMITIR / VOOS / PASSAGEIROS / BUSCAR). */
const SECTION_HEADER_RE =
  /^[^\p{L}\n]*(emissor|emitir|voos?|trechos?|buscar|observa(?:ç|c)(?:õ|o)es|pagamento|valores?|tx\s+de\s+embarque)\b[^\n]*$/imu;
const PAX_HEADER_RE = /^[^\p{L}\n]*passageir(?:o|a)s?\s*:?\s*$/imu;

/**
 * Ordem de emissão completa colada (com voos, links, emissor): fica só a seção PASSAGEIROS.
 * Sem isso, "✈️ VOOS:" e "Chegada: 06/02/2027 16:40" viravam passageiros com a data do voo.
 */
function onlyPassengerSection(t: string): string {
  const head = PAX_HEADER_RE.exec(t);
  if (!head) return t;
  const hasOtherSections = SECTION_HEADER_RE.test(t.slice(0, head.index)) || SECTION_HEADER_RE.test(t.slice(head.index + head[0].length));
  if (!hasOtherSections) return t;
  const rest = t.slice(head.index + head[0].length);
  const lines = rest.split("\n");
  const out: string[] = [];
  for (const ln of lines) {
    const trimmed = ln.trim();
    if (/^[-–—_=]{4,}$/.test(trimmed)) break;
    if (/^[^\p{L}\n]*(emissor|emitir|voos?|trechos?|buscar)\b/iu.test(trimmed)) break;
    out.push(ln);
  }
  return out.join("\n");
}

/** Linhas de voo/links nunca são dados de passageiro (horário, trecho, URL). */
function stripFlightLines(t: string): string {
  return t
    .split("\n")
    .filter((ln) => {
      const s = ln.trim();
      if (!s) return true;
      if (/https?:\/\//i.test(s)) return false;
      if (/\b[A-Z]{3}\s*(?:→|->|➔|➜|=>|>)\s*[A-Z]{3}\b/.test(s)) return false;
      if (/^[^\p{L}]*voos?\s*:?\s*$/iu.test(s)) return false;
      if (
        /^[^\p{L}]*(sa[ií]da|chegada|partida|embarque|desembarque|ida|volta|retorno)\b\s*:?\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s+\d{1,2}[:h]\d{2}/iu.test(s)
      ) {
        return false;
      }
      return true;
    })
    .join("\n");
}

function preprocessPassengerText(raw: string): string {
  let t = String(raw || "").replace(/\r/g, "");
  t = onlyPassengerSection(t);
  t = stripFlightLines(t);

  // Espaços unicode (NBSP, estreitos, word joiner do WhatsApp, etc.) → espaço normal
  t = t.replace(
    /[\u00A0\u1680\u2000-\u200B\u200C\u200D\u202F\u205F\u2060\u3000\uFEFF]/g,
    " "
  );
  // Tabs / form-feed
  t = t.replace(/[\t\f\v]+/g, " ");

  // Markdown Zap (**bold**, ~~strike~~) — NÃO remove `_` solto (e-mail)
  t = t.replace(/\*{1,2}|~{2}|`{1,3}/g, "");
  t = t.replace(/_{2}/g, "");

  // Separadores visuais / bullets (•, ∙, ●, ○, ■…) → quebra
  t = t.replace(/\s*[|•·∙●○■□▪▫‣⁃]\s*/g, "\n");

  // Cabeçalho "Passageiro 2" → novo bloco
  t = t.replace(/\bpassageiro\s*\d+\b/gi, "\n\n");

  // Normaliza “Pax do bebê:” antes do rótulo curto “Pax:” engolir o resto
  t = t.replace(/\bpax\s+do\s+beb[eê]\s*[:\-–.=]\s*/gi, "Pax bebe: ");
  t = t.replace(/^\s*beb[eê]\s*[:\-–.=]\s*/gim, "Pax bebe: ");

  // Rótulos em espanhol / com espaço: "Nombre", "Apellido", "Sobre nome", "Fecha de nacimiento"
  t = t.replace(/\bnombres?\b(?=\s*[:\-–.=])/gi, "Nome");
  t = t.replace(/\bapellidos?\b(?=\s*[:\-–.=])/gi, "Sobrenome");
  t = t.replace(/\bsobre\s+nome\b/gi, "Sobrenome");
  t = t.replace(/\b(?:(?:fecha|data)\s+(?:de\s+)?)?nacimiento\b/gi, "Nascimento");

  // Validade/emissão do documento não é dado de pax (e a data virava "passageiro" novo)
  t = t.replace(
    /^[^\S\n]*(?:validade|validez|vencimento|vence|expira(?:ç|c)?(?:ão|ao)?|data\s+de\s+(?:validade|expira(?:ç|c)(?:ão|ao)|emiss(?:ã|a)o|vencimento)|emiss(?:ã|a)o|expedi(?:ç|c)(?:ão|ao)|fecha\s+de\s+(?:vencimiento|expiraci[oó]n|emisi[oó]n))\b[^\n]*(?:\n|$)/gim,
    ""
  );

  // Linha só com a nacionalidade ("COLOMBIANA") → "Nacionalidade: COLOMBIANA"
  t = t
    .split("\n")
    .map((ln) => (bareNationalityIso(ln) ? `Nacionalidade: ${ln.trim()}` : ln))
    .join("\n");

  // Unifica variações de data de nascimento num rótulo só (evita split em "Data"+"Nascimento")
  t = t.replace(
    /\bdata\s+(?:de\s+)?nasc(?:imento)?\b/gi,
    "Nascimento"
  );

  // "Número do CPF" / "Nº do CPF" / "Numero de telefone" → só o rótulo (evita "Número do" virar linha solta)
  t = t.replace(
    /(?:\bn[uú]mero|\bn\.?\s*[º°o]\.?|\bnro\.?)\s+(?:d[oae]s?\s+)?(cpf|rg|passaporte|documento|telefone|celular|whats(?:app)?)\b/gi,
    "$1"
  );

  // E-mail digitado no Zap: "fulano@gmail. Com" → "fulano@gmail.com"
  t = t.replace(
    /(@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*)[^\S\n]*\.[^\S\n]*(com|br|net|org)\b/gi,
    (_, host: string, tld: string) => `${host}.${tld.toLowerCase()}`
  );
  // Sem @: "fulano12gmail .com" → "fulano12@gmail.com" (só provedores comuns)
  t = t.replace(
    /(^|[\s:])([A-Z0-9._%+-]{3,}?)(gmail|hotmail|outlook|yahoo|icloud|live|bol|uol)[^\S\n]*\.[^\S\n]*(com(?:\.br)?)\b/gim,
    (all, pre: string, user: string, host: string, tld: string) =>
      /@$/.test(user) ? all : `${pre}${user}@${host.toLowerCase()}.${tld.toLowerCase()}`
  );

  // Tipo/quantidade de pax ("ADT", "Tipo: ADT", "2 ADT", "1 CHD") não é nome nem passageiro extra
  t = t.replace(
    /^[^\S\n]*(?:tipo\s*[:\-–=]?\s*)?(?:\d+\s*x?\s*)?(?:adt|adl|chd|inf|adultos?|crian[cç]as?|beb[eê]s?)(?:\s*[:\-–=]?\s*\d+)?[^\S\n]*(?:\n|$)/gim,
    ""
  );
  // "Maurilucio Brandao ADT 26/10/1959" → tira o tipo do meio da linha
  t = t.replace(/(^|[^\S\n]|[(\[])(?:ADT|ADL|CHD|INF)(?=$|[^\S\n]|[)\],;:.\-])[)\]]?/gim, "$1");

  // Colapsa espaços repetidos (mantém quebras de linha)
  t = t.replace(/[^\S\n]+/g, " ");
  t = t.replace(/ *\n */g, "\n");
  t = t.replace(/\n{3,}/g, "\n\n");

  // "Nome: X\n\nSobrenome: Y\n\nCPF: …" — linha em branco antes de rótulo de continuação
  // não separa passageiro (senão "Sobrenome" vira o nome de um pax novo)
  t = t.replace(
    /\n[^\S\n]*\n+(?=[^\S\n]*(?:sobrenome|cpf|nascimento|nasc|dn|sexo|g[eê]nero|e-?mail|telefone|tel|celular|cel|rg|passaporte|nacionalidade|documento)\s*[:\-–=])/gi,
    "\n"
  );

  // Horário de bolha do Zap (14:51) — não é dado de pax
  t = t.replace(/^\s*\d{1,2}:\d{2}\s*$/gm, "");

  // Zap manda nome / CPF / data em linhas (às vezes com linha em branco no meio)
  t = t.replace(
    /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' ]{2,80})\n+\s*(\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}|\d{11})\n+\s*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/g,
    "$1\n$2\n$3"
  );
  t = t.replace(/\n{3,}/g, "\n\n");

  // "Nome :" / "Nome:Valor" / "CPF - 015..." → "Label: valor"
  t = t.replace(
    new RegExp(
      `\\b(${LABEL_KEYS})\\b\\s*(?:\\([^)]*\\))?\\s*[:\\-–.=]\\s*`,
      "gi"
    ),
    (_full, key: string) => `${String(key).replace(/\s+/g, " ").trim()}: `
  );

  // Rótulo colado no fim do valor: "CoelhoCPF:" / "1995Nome:" (com \b)
  t = t.replace(
    new RegExp(
      `([\\dA-Za-zÀ-ÿ])(?=\\b(?:${LABEL_KEYS})\\b\\s*(?:\\([^)]*\\))?\\s*:)`,
      "gi"
    ),
    "$1\n"
  );

  // Split por rótulo no meio da linha (só espaço/tab — NÃO comer \n\n entre pax)
  t = t.replace(
    new RegExp(
      `[^\\S\\n]+(?=\\b(?:${LABEL_KEYS})\\b\\s*(?:\\([^)]*\\))?\\s*:)`,
      "gi"
    ),
    "\n"
  );

  // Cada "Pax:" / "Passageiro:" / "Pax do bebê:" em linha própria inicia bloco
  t = t.replace(
    /\n(?=(?:pax(?:\s+do\s+beb[eê])?|passageir[oa]|nome(?:\s+completo)?)\s*(?:\([^)]*\))?\s*[:\-–.=])/gi,
    "\n\n"
  );

  // Datas numéricas com espaços: "01 / 04 / 1991" → "01/04/1991"
  t = t.replace(
    /\b(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})\b/g,
    "$1/$2/$3"
  );

  // Lixo em volta de dia-mês-ano com nome: "--02-MAIO - 1995" → "02-MAIO-1995"
  t = t.replace(
    /[-–_\s.]*(\d{1,2})\s*[-–./\s]+\s*([A-Za-zÀ-ÿ]{3,9})\s*[-–./\s]+\s*(\d{2,4})\b/gi,
    "$1-$2-$3"
  );

  // Remove hífens/pontos sobrando no começo do valor da data
  t = t.replace(
    /\b((?:Data\s+)?Nascimento|DN|Nasc)\s*:\s*[-–_.\s]+/gi,
    "$1: "
  );

  return t.trim();
}

function isContactOnlyBlock(block: string): boolean {
  const lines = block
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return true;
  let hasName = false;
  let hasContact = false;
  for (const line of lines) {
    // Cabeçalho "Contato:" sem valor não conta como nome de pax
    if (/^\s*contato\s*[:\-–.]?\s*$/i.test(line)) continue;
    const name = extractNameFromLine(line);
    if (name.split(/\s+/).filter(Boolean).length >= 2) hasName = true;
    if (EMAIL_RE.test(line)) hasContact = true;
    const dig = onlyDigits(line);
    if (dig.length >= 10 && dig.length <= 13) hasContact = true;
  }
  return hasContact && !hasName;
}

function parseLabeledBlock(block: string): ParsedPassenger | null {
  const lines = block
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  let labeledHits = 0;
  let firstName = "";
  let lastName = "";
  let birthDate: string | null = null;
  let cpf: string | null = null;
  let email: string | null = null;
  let phone: string | null = null;
  let gender: "M" | "F" | null = null;

  for (const line of lines) {
    const m = line.match(LABELED_LINE_RE);
    if (!m) continue;
    labeledHits++;
    const key = normKey(m[1]);
    const val = m[2].trim();

    if (
      key === "nome" ||
      key === "nome completo" ||
      key === "primeiro nome"
    ) {
      firstName = sanitizeLatamName(val);
      continue;
    }
    // "Passageiro 2" / "Pax 1" = cabeçalho, não nome
    if (key === "passageiro" || key === "passageira" || key === "pax") {
      if (/^\d+$/.test(val.trim())) continue;
      firstName = sanitizeLatamName(val);
      if (key === "passageira" && !gender) gender = "F";
      if (key === "passageiro" && !gender) gender = "M";
      continue;
    }
    // "Pax do bebê: NOME" / "Bebê: NOME" / preprocess → "Pax bebe: NOME"
    if (key === "pax do bebe" || key === "pax bebe" || key === "bebe") {
      const cleaned = val
        .replace(/^(?:do\s+)?beb[eê]\s*[:\-–.]?\s*/i, "")
        .trim();
      firstName = sanitizeLatamName(cleaned || val);
      continue;
    }
    // "Contato:" só agrupa e-mail/telefone — não é passageiro
    if (key === "contato") {
      const emailM = val.match(EMAIL_RE);
      if (emailM) email = emailM[0].toLowerCase();
      const maybePhone = normalizePhone(val);
      if (maybePhone) phone = maybePhone;
      continue;
    }
    if (key === "sobrenome" || key === "ultimo nome" || key === "último nome") {
      lastName = sanitizeLatamName(val);
      continue;
    }
    // Idt/RG/CIE/passaporte: adulto emite com CPF na LATAM — ignora (não vira nome).
    if (
      key === "idt" ||
      key === "identidade" ||
      key === "rg" ||
      key === "cie" ||
      key === "passaporte" ||
      key === "passport" ||
      key === "rne"
    ) {
      continue;
    }
    if (
      key === "documento" ||
      key === "doc" ||
      key === "cpf" ||
      key === "cnpj" ||
      key === "cpf/cnpj"
    ) {
      const dig = onlyDigits(val);
      // Só aceita CPF real (11 dígitos). RG/passaporte (R250886, P746212) → gera depois.
      if (dig.length === 11) {
        const kind = classifyDigits(dig, {
          labeledAs: "cpf",
          alreadyHasCpf: Boolean(cpf),
        });
        if (kind === "cpf") cpf = dig.slice(0, 11);
      }
      continue;
    }
    if (
      key.includes("nasc") ||
      key === "dn" ||
      key === "nascido em" ||
      key === "data nascimento" ||
      key.startsWith("dt")
    ) {
      birthDate = parseDateFromText(val, { allowCompact: true }) || birthDate;
      continue;
    }
    if (key === "email" || key === "e-mail" || key === "mail") {
      const emailM = val.match(EMAIL_RE);
      if (emailM) email = emailM[0].toLowerCase();
      continue;
    }
    if (
      key === "telefone" ||
      key === "celular" ||
      key === "fone" ||
      key === "whatsapp" ||
      key === "zap" ||
      key === "wpp"
    ) {
      phone = normalizePhone(val) || onlyDigits(val).replace(/^55/, "") || null;
      continue;
    }
    if (key === "sexo" || key === "genero" || key === "gênero") {
      const g = val.toLowerCase();
      if (/^f|fem/.test(g)) gender = "F";
      else if (/^m|masc/.test(g)) gender = "M";
      continue;
    }
  }

  if (labeledHits < 1) return null;

  if (firstName && !lastName) {
    const cleaned = stripGenderTokensFromName(firstName);
    if (cleaned.gender && !gender) gender = cleaned.gender;
    const parts = cleaned.name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      firstName = parts[0];
      lastName = parts.slice(1).join(" ");
    } else {
      firstName = parts[0] || firstName;
    }
  }

  if (!firstName && !lastName && !cpf) return null;

  return withCpfMeta({
    firstName,
    lastName: lastName || firstName,
    birthDate,
    birthDateBR: toBRDate(birthDate),
    birthDateLatam: toLatamDate(birthDate),
    cpf: extractCpfDigits(cpf),
    email,
    phone,
    gender: gender || guessGender(firstName),
    raw: block.trim(),
  });
}

function parseFreeformBlock(block: string): ParsedPassenger | null {
  const lines = block
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return null;

  let birthDate: string | null = null;
  let cpf: string | null = null;
  let email: string | null = null;
  let phone: string | null = null;
  let gender: "M" | "F" | null = null;
  const nameCandidates: string[] = [];

  for (const line of lines) {
    const nameEarly = extractNameFromLine(line);
    const tokens = nameEarly.split(/\s+/).filter(Boolean);
    if (
      tokens.length >= 2 ||
      (tokens.length === 1 &&
        tokens[0].length >= 3 &&
        !isBogusPassengerName(tokens[0]))
    ) {
      nameCandidates.push(nameEarly);
    }
  }

  for (const line of lines) {
    const labeled = line.match(LABELED_LINE_RE);
    if (labeled) {
      const key = String(labeled[1] || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{M}/gu, "");
      const val = String(labeled[2] || "").trim();

      // Idt/RG em adulto não entra na LATAM
      if (
        key === "idt" ||
        key === "identidade" ||
        key === "rg" ||
        key === "cie" ||
        key === "passaporte" ||
        key === "passport" ||
        key === "rne"
      ) {
        continue;
      }

      // Sempre extrai data/sexo/cpf da linha rotulada — parseLabeledBlock
      // isolado (só "Nasc …") retorna null e antes perdíamos a data.
      if (
        key.includes("nasc") ||
        key === "dn" ||
        key === "nascido em" ||
        key === "data nascimento" ||
        key.startsWith("dt")
      ) {
        if (!birthDate) {
          birthDate = parseDateFromText(val, { allowCompact: true });
        }
      } else if (key === "sexo" || key === "genero" || key === "gênero") {
        const g = val.toLowerCase();
        if (!gender) {
          if (/^f|fem/.test(g)) gender = "F";
          else if (/^m|masc/.test(g)) gender = "M";
        }
      } else if (
        key === "cpf" ||
        key === "cnpj" ||
        key === "cpf/cnpj" ||
        key === "documento" ||
        key === "doc"
      ) {
        const dig = onlyDigits(val);
        if (dig.length === 11 && !cpf) {
          const kind = classifyDigits(dig, {
            labeledAs: "cpf",
            alreadyHasCpf: false,
            preferCpf: true,
          });
          if (kind === "cpf") cpf = dig;
        }
      }

      // Reaproveita parser rotulado para a linha isolada (nome etc.)
      const mini = parseLabeledBlock(line);
      if (mini) {
        if (mini.firstName && !nameCandidates.length) {
          nameCandidates.push(`${mini.firstName} ${mini.lastName}`.trim());
        }
        if (mini.birthDate && !birthDate) birthDate = mini.birthDate;
        if (mini.cpf && !cpf) cpf = mini.cpf;
        if (mini.email && !email) email = mini.email;
        if (mini.phone && !phone) phone = mini.phone;
        if (mini.gender && !gender) gender = mini.gender;
      }
      continue;
    }

    // Linha de identidade/passaporte sem rótulo capturado — não vira telefone nem nome
    if (/^\s*(idt|identidade|rg|cie|dni|passaporte|passport|pasaporte|rne|nacionalidade|nationality|estrangeir[oa])\b/i.test(line))
      continue;

    const emailM = line.match(EMAIL_RE);
    if (emailM && !email) {
      email = emailM[0].toLowerCase();
    }

    if (!birthDate) {
      birthDate = parseDateFromText(line);
    }

    const labeledPhone = /\b(tel|cel|fone|whats|whatsapp|zap|wpp)\b/i.test(line);
    const labeledCpf = /\b(cpf|c\.?p\.?f\.?|documento|doc)\b/i.test(line);

    // CPFs formatados / 11 dígitos — sem misturar com a data na mesma linha
    for (const dig of extractCpfCandidatesFromLine(line)) {
      const kind = classifyDigits(dig, {
        alreadyHasCpf: Boolean(cpf),
        labeledAs: labeledPhone ? "phone" : labeledCpf ? "cpf" : null,
        preferCpf: nameCandidates.length > 0 || labeledCpf,
      });
      if (kind === "cpf" && !cpf) cpf = dig;
      else if (kind === "phone" && !phone) {
        phone = normalizePhone(dig) || dig.replace(/^55/, "");
      }
    }

    // Telefone com máscara (não CPF)
    if (!phone && !labeledCpf) {
      const phoneM = line.match(PHONE_CANDIDATE_RE);
      if (phoneM) {
        const p = normalizePhone(phoneM[0]);
        if (p && !isValidCpf(p)) phone = p;
      }
    }
  }

  // nomes sem duplicar (já coletamos no 1º loop)
  const uniqueNames = [...new Set(nameCandidates)];
  nameCandidates.length = 0;
  nameCandidates.push(...uniqueNames);

  // Fallback: se sobrou só um número 11 dígitos e não classificamos
  if (!cpf && !phone) {
    const allDigits = onlyDigits(block);
    // não usar o bloco inteiro se misturar vários números
  }

  const fullName = nameCandidates[0] || "";
  // Bloco só de contato → não é passageiro
  if (!fullName && !cpf) {
    if (email || phone) return null;
    return null;
  }

  const stripped = stripGenderTokensFromName(fullName);
  if (stripped.gender && !gender) gender = stripped.gender;
  const { firstName, lastName } = splitName(stripped.name);
  if (!gender) {
    for (const line of lines) {
      const fromLine =
        stripGenderTokensFromName(line).gender || genderFromDataLine(line);
      if (fromLine) {
        gender = fromLine;
        break;
      }
    }
  }

  return withCpfMeta({
    firstName,
    lastName,
    birthDate,
    birthDateBR: toBRDate(birthDate),
    birthDateLatam: toLatamDate(birthDate),
    cpf: extractCpfDigits(cpf),
    email,
    phone,
    gender: gender || guessGender(firstName),
    raw: block.trim(),
  });
}

function mergeParsed(
  a: ParsedPassenger | null,
  b: ParsedPassenger | null
): ParsedPassenger | null {
  if (!a) return b;
  if (!b) return a;
  const birthDate = a.birthDate || b.birthDate;
  const firstName = a.firstName || b.firstName;
  const lastName =
    a.lastName && a.lastName !== a.firstName
      ? a.lastName
      : b.lastName || a.lastName;
  return withCpfMeta({
    firstName,
    lastName: lastName || firstName,
    birthDate,
    birthDateBR: toBRDate(birthDate),
    birthDateLatam: toLatamDate(birthDate),
    cpf: extractCpfDigits(a.cpf || b.cpf),
    email: a.email || b.email,
    phone: a.phone || b.phone,
    gender: a.gender || b.gender || guessGender(firstName),
    raw: a.raw || b.raw,
  });
}

function parseBlock(block: string): ParsedPassenger | null {
  // Rotulado sozinho falha em "Jaci... CPF 071..." (só a linha CPF é rotulada).
  // Sempre mescla com freeform para pegar nome/nasc na mesma mensagem.
  return mergeParsed(parseLabeledBlock(block), parseFreeformBlock(block));
}

/** Extrai e-mails/telefones soltos do texto inteiro (contato no fim do Zap). */
function extractFloatingContacts(text: string): {
  emails: string[];
  phones: string[];
} {
  // Remove linhas de Idt/RG para não virarem "telefone"
  const cleaned = String(text || "")
    .split(/\n+/)
    .filter((ln) => !/^\s*(idt|identidade|rg|cie|dni|passaporte|passport|pasaporte|rne|nacionalidade|nationality|estrangeir[oa])\b/i.test(ln))
    .join("\n");

  const emails = Array.from(
    cleaned.matchAll(new RegExp(EMAIL_RE.source, "gi"))
  ).map((m) => m[0].toLowerCase());
  const phones: string[] = [];
  const chunks = cleaned.match(/\d[\d.\-\s()]{7,}\d/g) || [];
  for (const chunk of chunks) {
    const dig = onlyDigits(chunk);
    if (DATE_RE.test(chunk) && onlyDigits(chunk).length <= 8) continue;
    const kind = classifyDigits(dig, { alreadyHasCpf: true });
    if (kind === "phone" || (!isValidCpf(dig) && normalizePhone(dig))) {
      const p = normalizePhone(dig) || dig.replace(/^55/, "");
      if (p && !phones.includes(p)) phones.push(p);
    } else if (!isValidCpf(dig) && (dig.length === 10 || dig.length === 11)) {
      const p = dig.replace(/^55/, "");
      if (!phones.includes(p)) phones.push(p);
    }
  }
  for (const m of cleaned.matchAll(new RegExp(PHONE_CANDIDATE_RE.source, "g"))) {
    const p = normalizePhone(m[0]);
    if (p && !phones.includes(p) && !isValidCpf(p)) phones.push(p);
  }
  // Prefere celular 11 dígitos (9º dígito) na frente de fixo/Idt 10 dígitos
  phones.sort((a, b) => b.length - a.length);
  return { emails: [...new Set(emails)], phones };
}

function lineLooksLikeName(trimmed: string): boolean {
  if (!trimmed || EMAIL_RE.test(trimmed)) return false;
  if (/^[A-Za-zÀ-ÿ].*>\s*[A-Za-zÀ-ÿ]/.test(trimmed)) return false;
  if (/\b(milhas|duração|duracao|parada|operado pela|por pessoa)\b/i.test(trimmed))
    return false;
  if (/^\s*(comprar\s+voos|mais\s+econ[oô]mico)\b/i.test(trimmed)) return false;
  // Linha rotulada (Data Nascimento:, Documento:, Sexo:, etc.) nunca é nome de pax
  if (
    /^\s*(nome|sobrenome|documento|doc|cpf|cnpj|rg|idt|identidade|dni|passaporte|passport|pasaporte|rne|nacionalidade|nationality|estrangeir[oa]|data\s+(?:de\s+)?nasc|nasc(?:imento)?|dn|e-?mail|email|tel|cel|fone|zap|whats|passageira|passageiro|pax(?:\s+do\s+beb[eê])?|beb[eê]|contato|sexo|genero|gênero|tipo)\b/i.test(
      trimmed
    )
  ) {
    return false;
  }
  if (/^\s*(adulto|crian[cç]a|beb[eê])\s*$/i.test(trimmed)) {
    return false;
  }
  // Só sexo sem rótulo
  if (/^\s*(feminino|masculino|fem\.?|masc\.?)\s*$/i.test(trimmed)) {
    return false;
  }
  // Só data ou só CPF
  if (DATE_RE.test(trimmed) && !/[A-Za-zÀ-ÿ]{3,}/.test(trimmed)) return false;
  const dig = onlyDigits(trimmed);
  if (dig.length >= 10 && dig.length <= 11 && !/[A-Za-zÀ-ÿ]{3,}/.test(trimmed)) {
    return false;
  }
  const name = extractNameFromLine(trimmed);
  const tokens = name.split(/\s+/).filter(Boolean);
  if (tokens.length === 1 && isBogusPassengerName(tokens[0])) return false;
  if (tokens.every((t) => isBogusPassengerName(t))) return false;
  return tokens.length >= 2 || (tokens.length === 1 && tokens[0].length >= 4);
}

function blockHasPaxData(lines: string[]): boolean {
  const text = lines.join("\n");
  if (DATE_RE.test(text)) return true;
  if (/\bcpf\b/i.test(text)) return true;
  // CPF formatado ou 11 dígitos em alguma linha
  for (const line of lines) {
    const dig = onlyDigits(line);
    if (dig.length === 11) return true;
    if (/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(line)) return true;
  }
  return false;
}

/** Fatia um bloco em vários pax sempre que achar novo nome. */
function splitBlockByNames(block: string): string[] {
  const lines = block.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];

  const rebuilt: string[] = [];
  let cur: string[] = [];

  for (const trimmed of lines) {
    const looksName = lineLooksLikeName(trimmed);
    if (looksName && cur.length && blockHasPaxData(cur)) {
      // Novo nome depois de data/CPF do anterior
      rebuilt.push(cur.join("\n"));
      cur = [trimmed];
      continue;
    }
    cur.push(trimmed);
  }
  if (cur.length) rebuilt.push(cur.join("\n"));
  return rebuilt.length ? rebuilt : [block];
}

/**
 * Formato colado numa linha / poucas linhas:
 * "Isabella Angelis 08/07/82 719.122.311-15 Ovidio Angelis 14/11/44 ..."
 */
function explodeDensePassengerLine(text: string): string | null {
  // Já bem estruturado em linhas → não remistura
  const lineCount = text.split(/\n/).filter((l) => l.trim()).length;
  if (lineCount >= 6) return null;

  const compact = text.replace(/\s+/g, " ").trim();
  const dates = [...compact.matchAll(new RegExp(DATE_RE.source, "g"))];
  const cpfs = [...compact.matchAll(/\b\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}\b/g)];
  if (dates.length < 2 && cpfs.length < 2) return null;

  let out = compact;
  // Nome + data → linhas separadas (aceita iniciais: "Angela Caroline L F Soares")
  out = out.replace(
    /([A-Za-zÀ-ÿ]{2,}(?:\s+[A-Za-zÀ-ÿ]{1,}\.?){1,7})\s+(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/g,
    "\n$1\n$2"
  );
  // Data (+ sexo) + CPF → linhas separadas (evita blob 080782719…); o sexo fica com a data
  out = out.replace(
    /(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}(?:\s+(?:[MF]|masc\w*|fem\w*)\.?)?)\s+(CPF\s*)?(\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}|\d{11})/gi,
    "$1\n$2$3"
  );
  // Nome + CPF (sem data na frente)
  out = out.replace(
    /([A-Za-zÀ-ÿ]{2,}(?:\s+[A-Za-zÀ-ÿ]{2,}){1,5})\s+(CPF\s*)?(\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}|\d{11})/gi,
    "\n$1\n$2$3"
  );
  // CPF + data (caso Camila)
  out = out.replace(
    /(\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}|\d{11})\s+(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/g,
    "$1\n$2"
  );
  return out.includes("\n") ? out : null;
}

/** Extrai candidatos a CPF numa linha sem misturar com a data. */
function extractCpfCandidatesFromLine(line: string): string[] {
  const out: string[] = [];
  // Remove datas da linha antes de caçar CPF
  const withoutDates = line.replace(DATE_RE, " ");
  // Aceita 044.672.853-50 e também 044.672.853.50 (ponto no fim, comum no Zap)
  for (const m of withoutDates.matchAll(/\b\d{3}\.?\d{3}\.?\d{3}[\-.]?\d{2}\b/g)) {
    out.push(onlyDigits(m[0]));
  }
  for (const m of withoutDates.matchAll(/\b\d{11}\b/g)) {
    out.push(m[0]);
  }
  return [...new Set(out.filter((d) => d.length === 11))];
}

function splitIntoBlocks(text: string): string[] {
  // Zap às vezes cola com \u2028 / espaços estranhos
  let normalized = text
    .replace(/\u2028|\u2029/g, "\n")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();

  const dense = explodeDensePassengerLine(normalized);
  if (dense) normalized = dense;

  // Une blocos que são só e-mail/telefone ao bloco anterior
  const raw = normalized.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  const merged: string[] = [];
  const NAME_LABEL_RE = /^\s*(?:nome|pax|passageir[oa]|beb[eê]|primeiro\s*nome|sobrenome)\b/im;
  const hasDate = (b: string) => DATE_RE.test(b) || DATE_COMPACT_RE.test(b);
  for (const block of raw) {
    if (merged.length && isContactOnlyBlock(block)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]}\n${block}`;
      continue;
    }
    // "Nome completo: X" + linha em branco + "Data de nascimento / CPF..." → mesmo passageiro
    const prev = merged[merged.length - 1];
    if (
      prev &&
      NAME_LABEL_RE.test(prev) &&
      !hasDate(prev) &&
      !NAME_LABEL_RE.test(block) &&
      hasDate(block)
    ) {
      merged[merged.length - 1] = `${prev}\n${block}`;
      continue;
    }
    merged.push(block);
  }

  let blocks = merged.length ? merged : raw;

  // Vários "Nome:" / "Pax:" / "Pax do bebê:" no mesmo bloco
  const byNomeLabel: string[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    let cur: string[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      // \b evita casar "Nascimento" / "Sobrenome"
      const startsPax =
        /^\s*\b(?:nome(?:\s+completo)?|pax(?:\s+do\s+beb[eê])?|passageir[oa]|beb[eê])\b(?:\s+\d+)?\s*(?:\([^)]*\))?\s*[:\-–.]/i.test(
          trimmed
        ) && !/^\s*\bnome\b\s*$/i.test(trimmed);
      if (startsPax && cur.length) {
        byNomeLabel.push(cur.join("\n"));
        cur = [trimmed];
      } else {
        cur.push(trimmed);
      }
    }
    if (cur.length) byNomeLabel.push(cur.join("\n"));
  }
  if (byNomeLabel.length > blocks.length) blocks = byNomeLabel;

  // Sempre fatia por nome — inclusive quando já há 2+ blocos (bug: Zap cria 1 linha em branco no meio)
  const byNames: string[] = [];
  for (const block of blocks) {
    byNames.push(...splitBlockByNames(block));
  }
  if (byNames.length > blocks.length) blocks = byNames;
  else if (byNames.length === blocks.length && byNames.length > 0) {
    blocks = byNames;
  }

  return blocks.filter(Boolean);
}

export type TitularContact = {
  email?: string | null;
  phone?: string | null;
};

/**
 * Contato compartilhado:
 * 1) Se o texto trouxer 1 e-mail / 1 telefone → preenche em todos.
 * 2) Se não trouxer nenhum → usa e-mail/telefone do titular (cartão/funcionário).
 */
function applySharedContacts(
  passengers: ParsedPassenger[],
  text: string,
  titular?: TitularContact | null
): ParsedPassenger[] {
  if (!passengers.length) return passengers;
  const { emails, phones } = extractFloatingContacts(text);

  const usedCpfs = new Set(
    passengers.map((p) => p.cpf).filter(Boolean) as string[]
  );

  // Contato vindo do texto (solto ou já no 1º pax)
  const textEmail =
    emails[0] || passengers.find((p) => p.email)?.email || null;
  const textPhone =
    phones.find((ph) => !usedCpfs.has(ph)) ||
    passengers.find((p) => p.phone)?.phone ||
    null;

  const titularEmail = (titular?.email || "").trim() || null;
  const titularPhone =
    normalizePhone(titular?.phone) ||
    (() => {
      const d = onlyDigits(String(titular?.phone || ""));
      return d.length >= 10 ? d : null;
    })();

  return passengers.map((p) => {
    let email = p.email;
    let phone = p.phone;
    if (textEmail) email = textEmail;
    else if (!email && titularEmail) email = titularEmail;
    if (textPhone) phone = textPhone;
    else if (!phone && titularPhone) phone = titularPhone;
    return withCpfMeta({ ...p, email, phone });
  });
}

/**
 * Aceita formatos livres e rotulados. Ex. WhatsApp:
 * Jaci de Oliveira. Nasc 02.09.1974.
 * CPF 07157181770.
 *
 * isaiasbrunovooir@gmail.com
 * 97981039054
 *
 * @param titular Contato do titular do cartão/funcionário — usado só se o texto
 *                não trouxer e-mail/telefone.
 */
function isBogusPassengerName(name: string) {
  const n = String(name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim();
  return (
    !n ||
    /^(data|nascimento|nasc|dn|passageira|passageiro|pax|contato|nome|sobrenome|documento|doc|cpf|rg|passaporte|passport|rne|sexo|genero|feminino|masculino|fem|masc|do|bebe|bebê|[fm])$/.test(
      n
    ) ||
    /^passaporte\b/.test(n)
  );
}

function isGhostPassenger(p: ParsedPassenger) {
  const full = `${p.firstName || ""} ${p.lastName || ""}`.trim();
  if (isBogusPassengerName(full) || /^passaporte\b/i.test(full)) return true;
  if (isBogusPassengerName(p.firstName) && (!p.lastName || p.lastName.length <= 3)) {
    return true;
  }
  return false;
}

/** Resultado incompleto: falta nascimento, nome lixo, ou o texto parece ter mais gente. */
export function passengerParseNeedsAi(
  passengers: ParsedPassenger[],
  expectedCount = 0,
  rawText = ""
): boolean {
  const expected = Math.max(0, Math.trunc(Number(expectedCount) || 0));
  const real = collapseDuplicatePassengers(
    passengers.filter((p) => !isGhostPassenger(p))
  );
  if (passengers.some(isGhostPassenger)) return true;
  if (real.some((p) => !p.birthDate || !p.firstName)) return true;
  const raw = String(rawText || "").trim();
  if (!real.length && (expected > 0 || raw.length > 12)) {
    return true;
  }
  // Mais CPFs válidos no texto do que pax lidos → faltou alguém (independe da cota do voo)
  if (new Set(extractCpfsFromSource(raw).filter((c) => isValidCpf(c))).size > real.length) {
    return true;
  }
  // Cota do voo (2 ADT etc.) NÃO é motivo para inventar/clonar quem não está no texto.
  if (expected > 0 && real.length < expected) {
    const dates = [
      ...new Set(
        (raw.match(
          /\b\d{1,2}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{2,4}\b/g
        ) || []).map((d) => d.replace(/\s+/g, ""))
      ),
    ];
    const extraDates = dates.length > real.length;
    const extraCpfs =
      new Set(extractCpfsFromSource(raw).filter((c) => isValidCpf(c))).size >
      real.length;
    if (extraDates || extraCpfs) return true;
  }
  return false;
}

function passengerNameKey(p: {
  firstName?: string | null;
  lastName?: string | null;
}) {
  return `${p.firstName || ""} ${p.lastName || ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function nameTokens(name: string) {
  return name.split(" ").filter((t) => t.length > 1);
}

function namesAreSamePerson(a: string, b: string) {
  if (!a || !b) return false;
  if (a === b) return true;
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return false;
  const [sm, lg] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (sm.length < 2) return false;
  return sm.every((t) => lg.includes(t));
}

function passengersAreSamePerson(a: ParsedPassenger, b: ParsedPassenger) {
  const ca = extractCpfDigits(a.cpf);
  const cb = extractCpfDigits(b.cpf);
  const sameCpf = Boolean(ca && cb && ca === cb);
  if (sameCpf && !a.cpfGenerated && !b.cpfGenerated) return true;
  const na = passengerNameKey(a);
  const nb = passengerNameKey(b);
  if (!namesAreSamePerson(na, nb)) return false;
  if (a.birthDate && b.birthDate && a.birthDate !== b.birthDate) return false;
  return true;
}

/** Mesma pessoa duas vezes (mesmo CPF ou nome) → um só. */
export function collapseDuplicatePassengers(
  passengers: ParsedPassenger[]
): ParsedPassenger[] {
  const unique: ParsedPassenger[] = [];
  for (const p of passengers) {
    const same = unique.find((u) => passengersAreSamePerson(u, p));
    if (!same) {
      unique.push({ ...p });
      continue;
    }
    same.email = same.email || p.email;
    same.phone = same.phone || p.phone;
    if ((!same.birthDate && p.birthDate) || (p.birthDate && !same.birthDate)) {
      same.birthDate = same.birthDate || p.birthDate;
      same.birthDateBR = same.birthDateBR || p.birthDateBR;
      same.birthDateLatam = same.birthDateLatam || p.birthDateLatam;
    }
    if (same.cpfGenerated && p.cpf && !p.cpfGenerated) {
      same.cpf = p.cpf;
      same.cpfValid = p.cpfValid;
      same.cpfGenerated = false;
    }
  }
  return unique;
}

/** Nacionalidade + passaporte/identidade lidos do bloco do passageiro. */
export function withTravelDocument<T extends ParsedPassenger>(p: T, source: string): T {
  const doc = extractTravelDocument(source);
  return {
    ...p,
    nationality: p.nationality ?? doc.nationality,
    nationalityLabel: p.nationalityLabel ?? doc.nationalityLabel,
    documentType: p.documentType ?? doc.documentType,
    documentNumber: p.documentNumber ?? doc.documentNumber,
  };
}

export function formatParsedPassengerText(
  passengers: ParsedPassenger[]
): string {
  return passengers
    .map((p) => {
      const first = String(p.firstName || "").trim();
      const last = String(p.lastName || "").trim();
      const name =
        !last || last.toLowerCase() === first.toLowerCase()
          ? first
          : `${first} ${last}`.trim();
      return [
        name,
        p.birthDateBR ? `Nasc ${p.birthDateBR}` : "",
        p.cpf ? `CPF ${p.cpf}` : "",
        ...formatTravelDocumentLines(p),
        p.email || "",
        p.phone || "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

export function parsePassengerText(
  raw: string,
  titular?: TitularContact | null,
  travelISO?: string | null
): ParsedPassenger[] {
  const text = preprocessPassengerText(raw);
  if (!text) return [];

  const parsed: ParsedPassenger[] = splitIntoBlocks(text)
    .map(parseBlock)
    .filter((p): p is ParsedPassenger =>
      Boolean(p && (p.firstName || extractCpfDigits(p.cpf)))
    )
    .filter((p) => {
      if (isGhostPassenger(p)) return false;
      if (isBogusPassengerName(p.firstName) && isBogusPassengerName(p.lastName)) {
        return false;
      }
      if (isBogusPassengerName(p.firstName) && !p.cpf && !p.birthDate) {
        return false;
      }
      if (!p.birthDate) return false;
      if (p.firstName) return true;
      if (p.cpf && p.cpfValid) return true;
      return false;
    });

  const withCpfs: ParsedPassenger[] = parsed.map((p0) => {
    const p = withTravelDocument(p0, p0.raw);
    const meta = withCpfMeta(p);
    if (meta.cpf) return meta;
    const fromText =
      extractCpfsFromSource(p.raw).find((c) => c) ||
      extractCpfsFromSource(text).find(
        (c) => !parsed.some((o) => o !== p && o.cpf === c)
      );
    if (fromText) {
      return withCpfMeta({ ...meta, cpf: fromText });
    }
    // Estrangeiro viaja com passaporte/identidade — não inventa CPF
    if (isForeignPassenger(meta)) return meta;
    // Sem CPF (RG/passaporte) → gera válido; cliente altera no check-in
    const generated = generateValidCpf();
    return {
      ...withCpfMeta({ ...meta, cpf: generated }),
      cpfGenerated: true,
    };
  });

  return sortPassengersAdultChildInfant(
    applySharedContacts(collapseDuplicatePassengers(withCpfs), text, titular),
    travelISO
  );
}
