import { prisma } from "@/lib/prisma";
import type { DespesaCategoria } from "@prisma/client";

export const DESPESA_CATEGORIAS: DespesaCategoria[] = [
  "OPERACIONAL",
  "ADMINISTRATIVO",
  "MARKETING",
  "TECNOLOGIA",
  "PESSOAL",
  "OUTROS",
];

export const DESPESA_CATEGORIA_LABEL: Record<DespesaCategoria, string> = {
  OPERACIONAL: "Operacional",
  ADMINISTRATIVO: "Administrativo",
  MARKETING: "Marketing",
  TECNOLOGIA: "Tecnologia",
  PESSOAL: "Pessoal",
  OUTROS: "Outros",
};

export function parseCategory(v: unknown): DespesaCategoria {
  const raw = String(v || "OPERACIONAL").toUpperCase();
  return DESPESA_CATEGORIAS.includes(raw as DespesaCategoria)
    ? (raw as DespesaCategoria)
    : "OPERACIONAL";
}

export function isValidMonthKey(month: string) {
  return /^\d{4}-\d{2}$/.test(month);
}

export function clampDayOfMonth(day: number, year: number, month: number) {
  const max = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.min(Math.max(Math.trunc(day) || 1, 1), Math.min(28, max));
}

export function dueDateForMonth(month: string, dayOfMonth: number) {
  const [yRaw, mRaw] = month.split("-");
  const year = Number(yRaw);
  const monthNum = Number(mRaw);
  if (!year || !monthNum) return null;

  const day = clampDayOfMonth(dayOfMonth, year, monthNum);
  return new Date(Date.UTC(year, monthNum - 1, day, 12, 0, 0));
}

export function fmtMonthPTBR(month: string) {
  if (!isValidMonthKey(month)) return month;
  const [y, m] = month.split("-");
  const d = new Date(Date.UTC(Number(y), Number(m) - 1, 15));
  return new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

export async function sumDespesasMonthCents(team: string, month: string) {
  if (!isValidMonthKey(month)) return 0;
  await syncRecurringDespesas(team, month);
  const agg = await prisma.despesa.aggregate({
    where: { team, referenceMonth: month, status: { not: "CANCELED" } },
    _sum: { amountCents: true },
  });
  const n = Number(agg._sum.amountCents || 0);
  const comissoes = await sumComissoesComoDespesaCents(team, month);
  return (Number.isFinite(n) ? Math.trunc(n) : 0) + comissoes.totalCents;
}

export async function syncRecurringDespesas(team: string, month: string) {
  if (!isValidMonthKey(month)) return;

  const templates = await prisma.despesaRecorrente.findMany({
    where: { team, active: true },
  });

  for (const template of templates) {
    // Recorrente vale do mês em que foi cadastrada em diante: não muda meses já fechados.
    const createdMonth = new Date(template.createdAt.getTime() - 3 * 3600_000).toISOString().slice(0, 7);
    if (month < createdMonth) continue;

    const existing = await prisma.despesa.findFirst({
      where: {
        team,
        referenceMonth: month,
        recurringId: template.id,
      },
    });

    if (existing) continue;

    await prisma.despesa.create({
      data: {
        team,
        referenceMonth: month,
        title: template.title,
        description: template.description,
        amountCents: template.amountCents,
        category: template.category,
        recurringId: template.id,
        dueDate: dueDateForMonth(month, template.dayOfMonth),
        status: "PENDING",
      },
    });
  }
}

/* =========================
 * Comissões de cedente sem compra (lançamento manual em Comissões · Cedentes e bônus de indicação)
 * entram como despesa do mês em que foram lançadas (horário de Brasília).
 * As comissões de compra já estão no custo da compra, então ficam de fora.
 * ========================= */

export type DespesaComissaoRow = {
  id: string;
  source: "comissao";
  commissionId: string;
  referenceMonth: string;
  title: string;
  description: string | null;
  amountCents: number;
  category: DespesaCategoria;
  status: "PENDING" | "PAID" | "CANCELED";
  dueDate: string;
  paidAt: string | null;
  recurringId: null;
  recurring: null;
  createdBy: { id: string; name: string; login: string } | null;
  createdAt: string;
};

/** Início do mês em Brasília (UTC−3, sem horário de verão). */
function monthStartBR(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1, 3, 0, 0));
}

function nextMonthKey(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

function comissaoSemCompraWhere(team: string, month: string) {
  return {
    purchaseId: null,
    cedente: { owner: { team } },
    generatedAt: { gte: monthStartBR(month), lt: monthStartBR(nextMonthKey(month)) },
  };
}

export async function listComissoesComoDespesa(team: string, month: string): Promise<DespesaComissaoRow[]> {
  if (!isValidMonthKey(month)) return [];
  const rows = await prisma.cedenteCommission.findMany({
    where: comissaoSemCompraWhere(team, month),
    orderBy: { generatedAt: "asc" },
    select: {
      id: true,
      amountCents: true,
      status: true,
      note: true,
      generatedAt: true,
      paidAt: true,
      referral: { select: { id: true } },
      cedente: { select: { nomeCompleto: true, identificador: true } },
      generatedBy: { select: { id: true, name: true, login: true } },
    },
  });
  return rows.map((r) => {
    const indicacao = Boolean(r.referral);
    const quem = `${r.cedente.identificador} · ${r.cedente.nomeCompleto}`;
    const note = String(r.note || "").trim();
    return {
      id: `comissao:${r.id}`,
      source: "comissao" as const,
      commissionId: r.id,
      referenceMonth: month,
      title: indicacao ? `Bônus de indicação · ${r.cedente.nomeCompleto}` : `Pagamento a cedente · ${r.cedente.nomeCompleto}`,
      description: note && !indicacao ? `${quem} · ${note}` : indicacao ? note || quem : quem,
      amountCents: r.amountCents,
      category: "OPERACIONAL" as DespesaCategoria,
      status: r.status,
      dueDate: r.generatedAt.toISOString(),
      paidAt: r.paidAt ? r.paidAt.toISOString() : null,
      recurringId: null,
      recurring: null,
      createdBy: r.generatedBy,
      createdAt: r.generatedAt.toISOString(),
    };
  });
}

export async function sumComissoesComoDespesaCents(team: string, month: string) {
  if (!isValidMonthKey(month)) return { totalCents: 0, paidCents: 0, count: 0, paidCount: 0 };
  const base = comissaoSemCompraWhere(team, month);
  const [all, paid] = await Promise.all([
    prisma.cedenteCommission.aggregate({
      where: { ...base, status: { not: "CANCELED" } },
      _sum: { amountCents: true },
      _count: true,
    }),
    prisma.cedenteCommission.aggregate({
      where: { ...base, status: "PAID" },
      _sum: { amountCents: true },
      _count: true,
    }),
  ]);
  return {
    totalCents: Math.trunc(Number(all._sum.amountCents || 0)),
    paidCents: Math.trunc(Number(paid._sum.amountCents || 0)),
    count: all._count,
    paidCount: paid._count,
  };
}
