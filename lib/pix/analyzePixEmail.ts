import { prisma } from "@/lib/prisma";
import { classifyAndMatchPix, salesBeforePix } from "./matchPixToPendingSales";
import { classifyPixWithAI, shouldUseAiMatch } from "./matchPixWithAI";
import { interpretPixEmailWithAI } from "./interpretPixEmailWithAI";
import { parsePixEmailText } from "./parsePixEmail";
import { normalizeName } from "./normalizeName";
import type { PixAlertRow, PixMatchResult, ParsedPixEmail } from "./types";

export async function loadPendingSales(team: string) {
  const rows = await prisma.sale.findMany({
    where: {
      paymentStatus: "PENDING",
      cedente: { owner: { team } },
    },
    select: {
      id: true,
      numero: true,
      locator: true,
      totalCents: true,
      date: true,
      program: true,
      clienteId: true,
      cliente: { select: { nome: true } },
    },
    orderBy: { date: "desc" },
    take: 600, // até 100 por cliente na busca de combinações
  });

  return rows.map((r) => ({
    id: r.id,
    numero: r.numero,
    locator: r.locator,
    totalCents: r.totalCents,
    clienteId: r.clienteId,
    clienteNome: r.cliente.nome,
    date: r.date,
    program: String(r.program),
  }));
}

function mapSaleLite(r: {
  id: string;
  numero: string;
  locator: string | null;
  totalCents: number;
  clienteId: string;
  cliente: { nome: string };
  date: Date;
  program: unknown;
}) {
  return {
    id: r.id,
    numero: r.numero,
    locator: r.locator,
    totalCents: r.totalCents,
    clienteId: r.clienteId,
    clienteNome: r.cliente.nome,
    date: r.date,
    program: String(r.program),
  };
}

export async function loadPaidSales(team: string) {
  const since = new Date();
  since.setDate(since.getDate() - 21);
  const rows = await prisma.sale.findMany({
    where: {
      paymentStatus: "PAID",
      cedente: { owner: { team } },
      OR: [{ paidAt: { gte: since } }, { date: { gte: since } }],
    },
    select: {
      id: true,
      numero: true,
      locator: true,
      totalCents: true,
      date: true,
      program: true,
      clienteId: true,
      paidAt: true,
      cliente: { select: { nome: true } },
    },
    orderBy: [{ paidAt: "desc" }, { date: "desc" }],
    take: 200,
  });

  return rows.map((r) => ({ ...mapSaleLite(r), paidAt: r.paidAt }));
}

export async function loadEmployees(team: string) {
  return prisma.user.findMany({
    where: { team, isActive: true },
    select: { id: true, name: true },
  });
}

export async function loadLearnedAliases(team: string) {
  try {
    const rows = await prisma.pixPayerAlias.findMany({
      where: { team },
      select: { payerNameNorm: true, clienteId: true },
    });
    return rows;
  } catch {
    return [];
  }
}

export async function rememberPayerAlias(args: {
  team: string;
  payerName: string;
  clienteId: string;
}) {
  const payerNameNorm = normalizeName(args.payerName);
  if (!payerNameNorm || payerNameNorm.length < 3) return;

  try {
    const existing = await prisma.pixPayerAlias.findFirst({
      where: { team: args.team, payerNameNorm },
    });
    if (existing) {
      await prisma.pixPayerAlias.update({
        where: { id: existing.id },
        data: { clienteId: args.clienteId, payerNameRaw: args.payerName },
      });
      return;
    }
    await prisma.pixPayerAlias.create({
      data: {
        team: args.team,
        payerNameNorm,
        payerNameRaw: args.payerName,
        clienteId: args.clienteId,
      },
    });
  } catch {
    /* tabela pode ainda não existir neste deploy */
  }
}

const emptyMatch: PixMatchResult = {
  classification: "UNKNOWN",
  classificationLabel: "Não foi possível ler o Pix",
  suggestedSales: [],
  matchKind: "none",
  matchedTotalCents: 0,
  amountDiffCents: 0,
  employeeName: null,
};

export async function analyzeParsedPix(args: {
  team: string;
  parsed: ParsedPixEmail | null;
  useAi?: boolean;
  /** Quando o Pix entrou (extrato / e-mail). */
  pixAt?: Date | string | null;
}): Promise<{ parsed: ParsedPixEmail | null; match: PixMatchResult }> {
  const { team, useAi = true, pixAt = null } = args;
  const parsed = args.parsed;

  if (!parsed || parsed.direction === "OUT") {
    return { parsed: null, match: emptyMatch };
  }

  const [pendingSales, paidSales, employees, learnedAliases] = await Promise.all([
    loadPendingSales(team),
    loadPaidSales(team),
    loadEmployees(team),
    loadLearnedAliases(team),
  ]);

  let match = classifyAndMatchPix({
    parsed,
    pendingSales,
    employees,
    learnedAliases,
    paidSales,
    pixAt,
  });

  if (useAi && shouldUseAiMatch(match, parsed)) {
    const aiMatch = await classifyPixWithAI({
      parsed,
      pendingSales: salesBeforePix(pendingSales, pixAt),
      paidSales,
      employees,
      learnedAliases,
      pixAt,
    });
    // A IA só substitui a regra quando traz algo: "não achei" não apaga uma sugestão que a regra encontrou.
    if (aiMatch) {
      const aiHasAnswer =
        aiMatch.suggestedSales.length > 0 ||
        aiMatch.matchKind === "already_paid" ||
        aiMatch.classification === "EMPLOYEE" ||
        aiMatch.classification === "COMPANY_INTERNAL";
      if (aiHasAnswer || !match.suggestedSales.length) match = aiMatch;
      else if (aiMatch.aiReason) match = { ...match, aiReason: `IA em dúvida: ${aiMatch.aiReason}` };
    }
  }

  return { parsed, match };
}

export async function analyzePixEmailContent(args: {
  team: string;
  subject: string;
  body: string;
  useAi?: boolean;
  pixAt?: Date | string | null;
}): Promise<{ parsed: ParsedPixEmail | null; match: PixMatchResult }> {
  const { team, subject, body, useAi = true, pixAt = null } = args;

  let parsed = parsePixEmailText(subject, body);
  if (!parsed && useAi) {
    parsed = await interpretPixEmailWithAI(subject, body);
  }
  if (parsed?.payerName && parsed.source === "regex" && useAi && /r\$/i.test(parsed.payerName)) {
    const ai = await interpretPixEmailWithAI(subject, body);
    if (ai?.payerName) parsed = { ...parsed, payerName: ai.payerName, source: "openai" };
  }

  return analyzeParsedPix({ team, parsed, useAi, pixAt });
}

export function buildPixAlertRow(args: {
  id: string;
  subject: string;
  snippet: string;
  date: string | null;
  parsed: ParsedPixEmail | null;
  match: PixMatchResult;
}): PixAlertRow {
  return {
    id: args.id,
    subject: args.subject,
    snippet: args.snippet,
    date: args.date,
    parsed: args.parsed,
    match: args.match,
  };
}
