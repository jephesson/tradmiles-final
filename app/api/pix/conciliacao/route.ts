import { NextResponse } from "next/server";
import { requireSession } from "@/lib/require-session";
import { prisma } from "@/lib/prisma";
import { interConfigured } from "@/lib/inter/config";
import { fetchInterIncomingPix, findInterIncomingPix } from "@/lib/inter/extrato";
import {
  loadEmployees,
  loadLearnedAliases,
  loadPaidSales,
  loadPendingSales,
} from "@/lib/pix/analyzePixEmail";
import { classifyAndMatchPix, salesBeforePix } from "@/lib/pix/matchPixToPendingSales";
import { classifyPixWithAI } from "@/lib/pix/matchPixWithAI";
import type { PixMatchResult } from "@/lib/pix/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function bad(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/** pronto: dá para confirmar · duvida: precisa olhar · ja_baixado / interno: nada a fazer. */
export type ConciliacaoStatus = "conciliado" | "ja_baixado" | "pronto" | "duvida" | "interno";

function statusOf(match: PixMatchResult): ConciliacaoStatus {
  if (match.matchKind === "already_paid" && match.alreadyPaidSale) return "ja_baixado";
  if (match.classification === "EMPLOYEE" || match.classification === "COMPANY_INTERNAL") return "interno";
  if (
    match.suggestedSales.length &&
    !match.ambiguous &&
    ["exact", "learned", "grouped", "close_amount"].includes(match.matchKind)
  ) {
    return "pronto";
  }
  return "duvida";
}

async function context(team: string) {
  const [pending, paid, employees, aliases] = await Promise.all([
    loadPendingSales(team),
    loadPaidSales(team),
    loadEmployees(team),
    loadLearnedAliases(team),
  ]);
  return { pending, paid, employees, aliases };
}

/** Pix que o sistema já usou para dar baixa (o id do extrato fica na nota da auditoria). */
async function conciliatedIds(ids: string[]) {
  if (!ids.length) return new Map<string, string[]>();
  const logs = await prisma.saleAuditLog.findMany({
    where: {
      action: "PAYMENT_PIX_ALERT",
      OR: ids.map((id) => ({ note: { contains: id } })),
    },
    select: { note: true, sale: { select: { numero: true } } },
  });
  const out = new Map<string, string[]>();
  for (const id of ids) {
    const numeros = logs.filter((l) => l.note?.includes(id)).map((l) => l.sale.numero);
    if (numeros.length) out.set(id, numeros);
  }
  return out;
}

export async function GET(req: Request) {
  let session;
  try {
    session = requireSession(req);
  } catch {
    return bad("Não autenticado", 401);
  }
  if (session.role === "socio" || session.role === "emissor") return bad("Sem permissão.", 403);
  if (!interConfigured()) {
    return NextResponse.json({ ok: true, configured: false, rows: [], pending: [] });
  }

  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get("days") || 3), 1), 14);

  try {
    const [txs, ctx] = await Promise.all([fetchInterIncomingPix({ days }), context(session.team)]);
    const done = await conciliatedIds(txs.map((t) => t.id));

    // Do Pix mais antigo para o mais novo: uma venda sugerida para um Pix não é sugerida de novo para outro.
    const used = new Set<string>();
    const ordered = [...txs].sort(
      (a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime()
    );
    const rows = ordered.map((tx) => {
      const numeros = done.get(tx.id);
      if (numeros) {
        return {
          id: tx.id,
          occurredAt: tx.occurredAt,
          amountCents: tx.amountCents,
          payerName: tx.payerName,
          description: tx.description,
          status: "conciliado" as ConciliacaoStatus,
          conciliatedNumeros: numeros,
          match: null as PixMatchResult | null,
        };
      }
      const pool = ctx.pending.filter((s) => !used.has(s.id));
      const match = classifyAndMatchPix({
        parsed: tx.parsed,
        pendingSales: pool,
        paidSales: ctx.paid,
        employees: ctx.employees,
        learnedAliases: ctx.aliases,
        pixAt: tx.occurredAt,
      });
      const status = statusOf(match);
      if (status === "pronto") for (const s of match.suggestedSales) used.add(s.saleId);
      return {
        id: tx.id,
        occurredAt: tx.occurredAt,
        amountCents: tx.amountCents,
        payerName: tx.payerName,
        description: tx.description,
        status,
        conciliatedNumeros: null as string[] | null,
        match,
      };
    });

    rows.reverse();

    return NextResponse.json({
      ok: true,
      configured: true,
      days,
      rows,
      // Pendências de todos os clientes, para escolher à mão quando o pagador não é reconhecido.
      pending: ctx.pending.map((s) => ({
        saleId: s.id,
        numero: s.numero,
        locator: s.locator,
        totalCents: s.totalCents,
        clienteId: s.clienteId,
        clienteNome: s.clienteNome,
        date: s.date.toISOString(),
        program: s.program,
      })),
    });
  } catch (err) {
    console.error("pix conciliacao", err);
    return bad(err instanceof Error ? err.message : "Falha ao ler o extrato Inter.", 502);
  }
}

/** Pede para a IA pensar sobre um Pix do extrato. */
export async function POST(req: Request) {
  let session;
  try {
    session = requireSession(req);
  } catch {
    return bad("Não autenticado", 401);
  }
  if (session.role === "socio" || session.role === "emissor") return bad("Sem permissão.", 403);

  const body = await req.json().catch(() => ({}));
  const pixId = String(body?.pixId || "").trim();
  const excludeSaleIds = new Set<string>(
    Array.isArray(body?.excludeSaleIds) ? body.excludeSaleIds.map((x: unknown) => String(x)) : []
  );
  if (!pixId.startsWith("inter:")) return bad("pixId inválido.");

  try {
    const [txs, ctx] = await Promise.all([fetchInterIncomingPix({ days: 14 }), context(session.team)]);
    const tx = findInterIncomingPix(txs, pixId);
    if (!tx) return bad("Pix não encontrado no extrato Inter.", 404);

    const pending = salesBeforePix(
      ctx.pending.filter((s) => !excludeSaleIds.has(s.id)),
      tx.occurredAt
    );
    const match = await classifyPixWithAI({
      parsed: tx.parsed,
      pendingSales: pending,
      paidSales: ctx.paid,
      employees: ctx.employees,
      learnedAliases: ctx.aliases,
      pixAt: tx.occurredAt,
    });
    if (!match) return bad("A IA não respondeu agora. Tente de novo em instantes.", 502);

    return NextResponse.json({ ok: true, match, status: statusOf(match) });
  } catch (err) {
    return bad(err instanceof Error ? err.message : "Falha ao consultar a IA.", 500);
  }
}
