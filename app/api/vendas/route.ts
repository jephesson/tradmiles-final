import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { LoyaltyProgram, Prisma, SalePaymentStatus } from "@prisma/client";
import { triggerEmployeePayoutAutoCompute } from "@/lib/payouts/autoCompute";
import { saleMeetsCedenteMinPts } from "@/lib/vendas/cedenteMinPts";
import {
  affiliateCommissionCents,
  affiliateProfitBaseCents,
} from "@/lib/affiliates/commission";
import {
  BLOCK_HISTORY_PAX_LIMIT,
  calcBonusCents,
  calcCommissionCents,
  calcPointsValueCents,
  clampInt,
  endOfYearExclusive,
  formatSaleNumber,
  passengerLimit,
  pointsField,
  startOfYear,
} from "../_helpers/sales";
import {
  DEFAULT_TARGET_MARKUP_CENTS,
} from "@/lib/purchases/purchaseDefaults";
import { DEFAULT_VENDOR_COMMISSION_BPS } from "@/lib/purchases/vendorCommission";
import {
  resolveEmployeeBonusAboveMetaBps,
  resolveEmployeeC1Bps,
  weekendC1ExtraCents,
} from "@/lib/payouts/employeeCommissionRates";
import {
  buildPurchaseFinalizeSnapshot,
  toPrismaRateioBreakdown,
  usesRateioSnapshot,
} from "@/lib/payouts/purchaseRateio";
import { readSessionCookie } from "@/lib/session";
import { loadValidatedHolidayISOs } from "@/lib/agenda/validatedHolidays";
import { loadEmissionsPanel } from "@/lib/emissions/panelData";
import { defaultCardForSocio, emissorMayUseCard } from "@/lib/emissores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Program = "LATAM" | "SMILES" | "LIVELO" | "ESFERA" | "IBERIA";
type CedentePointsField = "pontosLatam" | "pontosSmiles" | "pontosLivelo" | "pontosEsfera" | "pontosIberia";

type Sess = {
  id: string;
  login: string;
  team: string;
  role: "admin" | "staff" | "socio" | "emissor";
  name?: string;
  email?: string | null;
};



async function getServerSession(): Promise<Sess | null> {
  const store = await cookies();
  const raw = store.get("tm.session")?.value;
  return readSessionCookie(raw);
}

function isPurchaseNumero(v: string) {
  return /^ID\d{5}$/i.test((v || "").trim());
}

function parseDateISOToLocal(v?: unknown): Date {
  const s = String(v || "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return new Date();
  return new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00.000-03:00`);
}

function parseDateISOToLocalOrNull(v?: unknown): Date | null {
  const s = String(v || "").trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  return new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00.000-03:00`);
}

async function nextCounter(tx: Prisma.TransactionClient, key: string) {
  await tx.counter.upsert({
    where: { key },
    create: { key, value: 0 },
    update: {},
    select: { key: true, value: true },
  });

  const updated = await tx.counter.update({
    where: { key },
    data: { value: { increment: 1 } },
    select: { value: true },
  });

  return updated.value;
}

async function resolveCedenteId(tx: Prisma.TransactionClient, cedenteKey: string) {
  const key = (cedenteKey || "").trim();
  if (!key) return null;

  const ced = await tx.cedente.findFirst({
    where: { OR: [{ id: key }, { identificador: key }] },
    select: { id: true },
  });

  return ced?.id ?? null;
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return fallback;
}

/**
 * ✅ BLINDAGEM: normaliza PV / total / milheiro SEM deixar taxa contaminar.
 * Prioridade:
 * 1) se vier PV direto: PV + taxa = total
 * 2) se vier total: PV = total - taxa
 * 3) senão: PV = calc(points, milheiro)
 */
function normalizeSaleValues(args: {
  points: number;
  milheiroCents: number;
  embarqueFeeCents: number;
  totalCentsIn?: number;
  pointsValueCentsIn?: number;
}) {
  const points = clampInt(args.points);
  const fee = clampInt(args.embarqueFeeCents);
  const milIn = clampInt(args.milheiroCents);

  const totalIn = clampInt(args.totalCentsIn);
  const pvIn = clampInt(args.pointsValueCentsIn);

  let pv = 0;
  let total = 0;
  let milFinal = milIn;

  // 1) PV informado (fonte forte)
  if (pvIn > 0) {
    pv = pvIn;
    total = pv + fee;
    milFinal = points > 0 ? Math.round((pv * 1000) / points) : milIn;
    return { pointsValueCents: pv, totalCents: total, milheiroFinal: milFinal };
  }

  // 2) Total informado (nunca deixa taxa entrar no PV)
  if (totalIn > 0) {
    total = totalIn;
    pv = Math.max(total - fee, 0);
    milFinal = points > 0 && pv > 0 ? Math.round((pv * 1000) / points) : milIn;
    return { pointsValueCents: pv, totalCents: total, milheiroFinal: milFinal };
  }

  // 3) fallback: milheiro sem taxa
  pv = calcPointsValueCents(points, milIn);
  total = pv + fee;
  milFinal = points > 0 && pv > 0 ? Math.round((pv * 1000) / points) : milIn;

  return { pointsValueCents: pv, totalCents: total, milheiroFinal: milFinal };
}

export async function GET(req: Request) {
  const session = await getServerSession();
  if (!session?.id) {
    return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const limitRaw = Number(searchParams.get("limit") || 200);
  const limit = Math.max(1, Math.min(500, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 200));
  const cursor = (searchParams.get("cursor") || "").trim();
  const q = (searchParams.get("q") || "").trim();
  const status = (searchParams.get("status") || "").trim().toUpperCase();
  const clientId = (searchParams.get("clientId") || "").trim();

  const parts: Prisma.SaleWhereInput[] = [];

  if (status && status !== "ALL") {
    if (status === "PENDING") {
      parts.push({
        OR: [
          { paymentStatus: SalePaymentStatus.PENDING },
          {
            paymentStatus: SalePaymentStatus.CANCELED,
            cancelFineCents: { gt: 0 },
            receivable: { is: { status: "OPEN", balanceCents: { gt: 0 } } },
          },
        ],
      });
    } else if (status === "PAID" || status === "CANCELED") {
      parts.push({ paymentStatus: status as SalePaymentStatus });
    }
  }

  if (clientId && clientId !== "ALL") {
    parts.push({ clienteId: clientId });
  }

  if (q) {
    parts.push({
      OR: [
        { numero: { contains: q, mode: "insensitive" } },
        { locator: { contains: q, mode: "insensitive" } },
        { feeCardLabel: { contains: q, mode: "insensitive" } },
        { cliente: { nome: { contains: q, mode: "insensitive" } } },
        { cliente: { identificador: { contains: q, mode: "insensitive" } } },
        { cedente: { nomeCompleto: { contains: q, mode: "insensitive" } } },
        { cedente: { identificador: { contains: q, mode: "insensitive" } } },
      ],
    });
  }

  const where: Prisma.SaleWhereInput = parts.length ? { AND: parts } : {};

  const sales = await prisma.sale.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      numero: true,
      date: true,
      program: true,
      points: true,
      passengers: true,
      milheiroCents: true,
      embarqueFeeCents: true,
      pointsValueCents: true,
      totalCents: true,
      paymentStatus: true,
      paidAt: true,
      cancelFineCents: true,
      locator: true,
      purchaseCode: true,
      firstPassengerLastName: true,
      departureAirportIata: true,
      departureDate: true,
      returnDate: true,
      feeCardLabel: true,
      commissionCents: true,
      bonusCents: true,
      metaMilheiroCents: true,
      affiliateCommission: {
        select: {
          id: true,
          amountCents: true,
          profitCents: true,
          status: true,
          affiliate: {
            select: { id: true, name: true, login: true },
          },
        },
      },

      cliente: { select: { id: true, identificador: true, nome: true } },
      cedente: { select: { id: true, identificador: true, nomeCompleto: true } },
      purchase: { select: { id: true, numero: true } },
      seller: { select: { id: true, name: true, login: true } },

      receivable: {
        select: {
          id: true,
          totalCents: true,
          receivedCents: true,
          balanceCents: true,
          status: true,
        },
      },

      createdAt: true,
    },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  let nextCursor: string | null = null;
  let list = sales;

  if (sales.length > limit) {
    const next = sales.pop();
    nextCursor = next?.id || null;
    list = sales;
  }

  return NextResponse.json({ ok: true, sales: list, nextCursor });
}

export async function POST(req: Request) {
  const session = await getServerSession();
  const userId = session?.id ?? null;
  const sessionTeam = session?.team ?? null;

  if (!userId || !sessionTeam) {
    return NextResponse.json({ ok: false, error: "Não autenticado" }, { status: 401 });
  }

  const holidayISOs = await loadValidatedHolidayISOs(sessionTeam);

  const body = await req.json().catch(() => ({}));

  const program = body.program as Program;
  const points = clampInt(body.points);
  const passengers = clampInt(body.passengers);

  // inputs
  const milheiroCents = clampInt(body.milheiroCents);
  const embarqueFeeCents = clampInt(body.embarqueFeeCents);

  // ✅ opcionais (pra blindar entrada)
  const totalCentsIn = clampInt(body.totalCents);
  const pointsValueCentsIn = clampInt(body.pointsValueCents);

  const cedenteKey = String(body.cedenteId || "").trim();
  const clienteId = String(body.clienteId || "").trim();
  const purchaseKey = String(body.purchaseNumero || body.purchaseId || "").trim();
  // Emissor vende sempre em nome próprio (não atribui a outra pessoa).
  const sellerIdRaw = session?.role === "emissor" ? "" : String(body.sellerId || "").trim();

  let feeCardLabel = body.feeCardLabel ? String(body.feeCardLabel) : null;
  // Emissor só emite: taxa sempre no cartão do sócio vinculado ou da Vias Aéreas.
  if (session?.role === "emissor" && sessionTeam) {
    const ownLogin = String(session.login || "").toLowerCase();
    const looksOwn =
      !feeCardLabel ||
      (ownLogin && feeCardLabel.toLowerCase().includes(`(@${ownLogin})`));
    if (looksOwn) {
      feeCardLabel = await emissorDefaultFeeCardLabel(sessionTeam, session.id);
    }
  }
  const locator = body.locator ? String(body.locator) : null;
  const purchaseCodeRaw = body.purchaseCode
    ? String(body.purchaseCode).trim()
    : null;
  const purchaseCode = purchaseCodeRaw ? purchaseCodeRaw.toUpperCase() : null;
  const firstPassengerLastName = body.firstPassengerLastName
    ? String(body.firstPassengerLastName).trim()
    : null;
  const departureAirportIataRaw = body.departureAirportIata
    ? String(body.departureAirportIata).trim()
    : null;
  const departureAirportIata = departureAirportIataRaw
    ? departureAirportIataRaw.toUpperCase()
    : null;
  const departureDate = parseDateISOToLocalOrNull(body.departureDate);
  const returnDate = parseDateISOToLocalOrNull(body.returnDate);

  const date = parseDateISOToLocal(body.date);

  if (!["LATAM", "SMILES", "LIVELO", "ESFERA", "IBERIA"].includes(program)) {
    return NextResponse.json({ ok: false, error: "Programa inválido" }, { status: 400 });
  }
  if (!cedenteKey || !clienteId) {
    return NextResponse.json({ ok: false, error: "Cedente/Cliente obrigatório" }, { status: 400 });
  }
  if (!purchaseKey && program !== "IBERIA") {
    return NextResponse.json({ ok: false, error: "Compra (ID) obrigatória" }, { status: 400 });
  }
  if (points <= 0 || passengers <= 0) {
    return NextResponse.json({ ok: false, error: "Pontos/Passageiros inválidos" }, { status: 400 });
  }
  // ✅ se o front não manda PV/total, exige milheiro
  if (pointsValueCentsIn <= 0 && totalCentsIn <= 0 && milheiroCents <= 0) {
    return NextResponse.json({ ok: false, error: "Milheiro inválido" }, { status: 400 });
  }
  if (program === "SMILES" || program === "LATAM") {
    if (!firstPassengerLastName) {
      return NextResponse.json(
        { ok: false, error: "Sobrenome do 1º passageiro é obrigatório para Smiles e Latam." },
        { status: 400 }
      );
    }
  }
  if (program === "SMILES" || program === "LATAM") {
    if (!departureDate) {
      return NextResponse.json(
        { ok: false, error: "Data de ida é obrigatória para Smiles e Latam." },
        { status: 400 }
      );
    }
  }
  if (program === "LATAM") {
    if (!purchaseCode || !/^LA[A-Z0-9]*$/i.test(purchaseCode)) {
      return NextResponse.json(
        { ok: false, error: "Código de compra LATAM deve iniciar com LA." },
        { status: 400 }
      );
    }
  }
  if (program === "SMILES") {
    if (!departureAirportIata || !/^[A-Z]{3}$/.test(departureAirportIata)) {
      return NextResponse.json(
        { ok: false, error: "Aeroporto de ida deve ter 3 letras (IATA) para Smiles." },
        { status: 400 }
      );
    }
  }

  try {
    const commissionSettings = await prisma.settings.upsert({
      where: { key: "default" },
      create: { key: "default" },
      update: {},
      select: {
        employeeC1Bps: true,
        employeeBonusAboveMetaBps: true,
        finalizeSuggestBelowPoints: true,
      },
    });
    const employeeC1Bps = resolveEmployeeC1Bps(commissionSettings);
    const employeeBonusAboveMetaBps = resolveEmployeeBonusAboveMetaBps(commissionSettings);
    const finalizeSuggestBelowPoints = Math.max(
      0,
      clampInt(commissionSettings.finalizeSuggestBelowPoints ?? 5000)
    );

    const result = await prisma.$transaction(async (tx) => {
      const effectiveSellerId = sellerIdRaw || userId;
      const seller = await tx.user.findFirst({
        where: { id: effectiveSellerId, team: sessionTeam },
        select: { id: true },
      });
      if (!seller) throw new Error("Vendedor não encontrado.");

      const cedenteId = await resolveCedenteId(tx, cedenteKey);
      if (!cedenteId) throw new Error("Cedente não encontrado.");

      const hasBlock = await tx.blockedAccount.findFirst({
        where: { cedenteId, program, status: "OPEN" },
        select: { id: true },
      });
      if (hasBlock) throw new Error("Conta bloqueada para este programa.");

      const ced = await tx.cedente.findUnique({
        where: { id: cedenteId },
        select: {
          id: true,
          status: true,
          ownerId: true,
          pontosLatam: true,
          pontosSmiles: true,
          pontosLivelo: true,
          pontosEsfera: true,
          pontosIberia: true,
          impedirBloqueioPax: true,
          minSellPtsPerPax: true,
        },
      });
      if (!ced) throw new Error("Cedente não encontrado.");
      if (ced.status !== "APPROVED") throw new Error("Cedente não aprovado.");

      // Conta que já teve bloqueio neste programa: no máximo 24 passageiros na janela.
      const hadBlock = await tx.blockedAccount.findFirst({
        where: { cedenteId, program },
        select: { id: true },
      });
      if (hadBlock) {
        let used = 0;
        if (program === "LATAM") {
          const panel = await loadEmissionsPanel({
            team: sessionTeam,
            program: LoyaltyProgram.LATAM,
            months: 13,
            cedenteIds: [cedenteId],
          });
          used = clampInt(panel.rows.find((r) => r.cedenteId === cedenteId)?.total);
        } else {
          const usage = await tx.emissionEvent.aggregate({
            where: { cedenteId, program, issuedAt: { gte: startOfYear(), lt: endOfYearExclusive() } },
            _sum: { passengersCount: true },
          });
          used = clampInt(usage._sum.passengersCount);
        }
        if (used + passengers > BLOCK_HISTORY_PAX_LIMIT) {
          throw new Error(
            `Esta conta já teve bloqueio na ${program}: o limite é ${BLOCK_HISTORY_PAX_LIMIT} passageiros e ela já tem ${used}. Esta venda levaria a ${used + passengers}.`
          );
        }
      }

      if (ced.impedirBloqueioPax) {
        const yearStart = startOfYear();
        const yearEnd = endOfYearExclusive();
        const paxLimit = passengerLimit(program);
        const usage = await tx.emissionEvent.aggregate({
          where: {
            cedenteId,
            program,
            issuedAt: { gte: yearStart, lt: yearEnd },
          },
          _sum: { passengersCount: true },
        });
        const used = clampInt(usage._sum.passengersCount);
        const availablePax = Math.max(0, paxLimit - used);
        if (availablePax < passengers) {
          throw new Error(
            "Esta conta está em Impedir bloqueio e não pode ultrapassar o limite de passageiros."
          );
        }
      }

      const field = pointsField(program) as CedentePointsField;
      const availablePts = clampInt(ced[field]);
      if (availablePts < points) throw new Error("Pontos insuficientes.");

      if (
        !saleMeetsCedenteMinPts({
          minSellPtsPerPax: ced.minSellPtsPerPax,
          pointsNeeded: points,
          passengersNeeded: passengers,
          leftoverPoints: availablePts - points,
        })
      ) {
        throw new Error(
          "Esta conta só vende com média de pontos por CPF na mínima (ou emissão MAX)."
        );
      }

      const purchaseSelect = {
        id: true,
        numero: true,
        cedenteId: true,
        status: true,
        finalizedAt: true,
        pontosCiaTotal: true,
        totalCents: true,
        comissaoCents: true,
        metaMilheiroCents: true,
        custoMilheiroCents: true,
      } as const;

      let purchase =
        program === "IBERIA"
          ? null
          : purchaseKey
          ? isPurchaseNumero(purchaseKey)
            ? await tx.purchase.findFirst({
                where: { numero: purchaseKey.toUpperCase(), cedenteId },
                select: purchaseSelect,
              })
            : await tx.purchase.findUnique({
                where: { id: purchaseKey },
                select: purchaseSelect,
              })
          : null;

      if (!purchase && program === "IBERIA") {
        const iberiaSettings = await tx.settings.upsert({
          where: { key: "default" },
          create: { key: "default" },
          update: {},
          select: { iberiaRateCents: true, vendorCommissionBps: true },
        });
        const acquisitionMilheiroCents = Math.max(
          0,
          clampInt(body.acquisitionMilheiroCents) ||
            clampInt(iberiaSettings.iberiaRateCents)
        );
        if (acquisitionMilheiroCents <= 0) {
          throw new Error("Informe o milheiro de aquisição Iberia (configurações).");
        }

        const totalCostCents = Math.round((points / 1000) * acquisitionMilheiroCents);
        const metaMarkupCents = DEFAULT_TARGET_MARKUP_CENTS;
        const metaMilheiroCreate = acquisitionMilheiroCents + metaMarkupCents;
        const nPurchase = await nextCounter(tx, "purchase");
        const purchaseNumero = `ID${String(nPurchase).padStart(5, "0")}`;
        const now = new Date();
        const remainingAfter = Math.max(0, availablePts - points);
        const vendorBps = clampInt(iberiaSettings.vendorCommissionBps) || DEFAULT_VENDOR_COMMISSION_BPS;

        purchase = await tx.purchase.create({
          data: {
            numero: purchaseNumero,
            cedenteId,
            status: "CLOSED",
            ciaAerea: "IBERIA",
            pontosCiaTotal: points,
            remainingCostCents: totalCostCents,
            vendorCommissionBps: vendorBps,
            subtotalCents: totalCostCents,
            comissaoCents: 0,
            totalCents: totalCostCents,
            custoMilheiroCents: acquisitionMilheiroCents,
            metaMarkupCents,
            metaMilheiroCents: metaMilheiroCreate,
            saldoPrevistoIberia: remainingAfter,
            saldoAplicadoIberia: remainingAfter,
            observacao:
              "Custo de aquisição Iberia gerado na venda (pontos negociados). Rateio por venda.",
            liberadoEm: now,
            liberadoPorId: seller.id,
            items: {
              create: [
                {
                  type: "POINTS_BUY",
                  status: "RELEASED",
                  programTo: "IBERIA",
                  pointsBase: points,
                  pointsFinal: points,
                  amountCents: totalCostCents,
                  title: "Aquisição Iberia (venda)",
                },
              ],
            },
          },
          select: purchaseSelect,
        });
      }

      if (!purchase) throw new Error("Compra não encontrada.");
      if (purchase.status !== "CLOSED") throw new Error("Compra não está LIBERADA.");
      if (purchase.cedenteId !== cedenteId) throw new Error("Compra não pertence ao cedente selecionado.");

      const purchaseIdReal = purchase.id;
      const metaMilheiroCents = clampInt(purchase.metaMilheiroCents);

      // ✅ NORMALIZA (PV sem taxa, total com taxa, milheiro sem taxa)
      const norm = normalizeSaleValues({
        points,
        milheiroCents,
        embarqueFeeCents,
        totalCentsIn,
        pointsValueCentsIn,
      });

      const pointsValueCents = norm.pointsValueCents;
      const totalCents = norm.totalCents;
      const milheiroFinal = norm.milheiroFinal;

      // ✅ comissão e bônus SEM taxa (percentuais configuráveis em Configurações)
      const commissionCents = calcCommissionCents(pointsValueCents, employeeC1Bps, date, holidayISOs);
      const bonusCents = calcBonusCents(points, milheiroFinal, metaMilheiroCents, employeeBonusAboveMetaBps);

      const n = await nextCounter(tx, "SALE");
      const numero = formatSaleNumber(n);

      const cliente = await tx.cliente.findUnique({
        where: { id: clienteId },
        select: {
          id: true,
          nome: true,
          affiliateId: true,
          affiliate: {
            select: {
              id: true,
              commissionBps: true,
              isActive: true,
              status: true,
            },
          },
        },
      });
      if (!cliente) throw new Error("Cliente não encontrado.");

      const receivable = await tx.receivable.create({
        data: {
          title: `Venda ${numero} • ${cliente.nome}`,
          description: `Programa ${program} • ${points} pts • ${passengers} pax`,
          totalCents,
          receivedCents: 0,
          balanceCents: totalCents,
          status: "OPEN",
        },
      });

      const sale = await tx.sale.create({
        data: {
          numero,
          date,
          program,
          points,
          passengers,

          // ✅ grava milheiro CONSISTENTE (sem taxa)
          milheiroCents: milheiroFinal,

          embarqueFeeCents,
          pointsValueCents,
          totalCents,

          commissionCents,
          bonusCents,
          metaMilheiroCents,

          feeCardLabel,
          locator,
          purchaseCode,
          firstPassengerLastName,
          departureAirportIata,
          departureDate,
          returnDate,
          paymentStatus: "PENDING",
          cedenteId,
          clienteId,
          purchaseId: purchaseIdReal,
          sellerId: seller.id,
          receivableId: receivable.id,
        },
        select: { id: true, numero: true },
      });

      let affiliateAmountCents = 0;
      const affiliate = cliente.affiliate;
      if (
        cliente.affiliateId &&
        affiliate &&
        affiliate.isActive &&
        String(affiliate.status || "").toUpperCase() === "APPROVED"
      ) {
        const commissionBase = affiliateProfitBaseCents({
          pointsValueCents,
          points,
          costPerKiloCents: clampInt(purchase.custoMilheiroCents),
          bonusCents: bonusCents + weekendC1ExtraCents(pointsValueCents, employeeC1Bps, date, holidayISOs),
        });
        const amountCents = affiliateCommissionCents({
          profitCents: commissionBase.profitCents,
          commissionBps: clampInt(affiliate.commissionBps),
        });
        affiliateAmountCents = amountCents;

        await tx.affiliateCommission.create({
          data: {
            affiliateId: affiliate.id,
            clienteId: cliente.id,
            saleId: sale.id,
            purchaseId: purchaseIdReal,
            commissionBps: clampInt(affiliate.commissionBps),
            costCents: commissionBase.costCents,
            bonusCents,
            profitCents: commissionBase.profitCents,
            amountCents,
            status: "PENDING",
            generatedById: seller.id,
            note:
              amountCents > 0
                ? `Gerada automaticamente na venda ${sale.numero}.`
                : "Venda vinculada ao afiliado sem comissão positiva.",
          },
        });
      }

      const decData = {
        [field]: { decrement: points },
      } as Prisma.CedenteUpdateInput;

      await tx.cedente.update({
        where: { id: cedenteId },
        data: decData,
      });

      await tx.emissionEvent.create({
        data: {
          cedenteId,
          program,
          passengersCount: passengers,
          issuedAt: date,
          source: "SALE",
          note: `Venda ${sale.numero}${locator ? ` • Locator ${locator}` : ""}`,
        },
      });

      if (program === "IBERIA") {
        const ownerId = String(ced.ownerId || "").trim();
        if (!ownerId) throw new Error("Cedente sem responsável para o rateio Iberia.");
        const finalizedAt = new Date();
        const snapshot = await buildPurchaseFinalizeSnapshot(tx, {
          team: sessionTeam,
          ownerId,
          sales: [
            {
              points,
              passengers,
              totalCents,
              pointsValueCents,
              embarqueFeeCents,
              milheiroCents: milheiroFinal,
              bonusCents,
              commissionCents,
              date,
              affiliateCommissionCents: affiliateAmountCents,
            },
          ],
          purchaseTotalCents: clampInt(purchase.totalCents),
          purchaseMetaMilheiroCents: metaMilheiroCents,
          purchaseReservedC1Cents: clampInt(purchase.comissaoCents),
          bonusAboveMetaBps: employeeBonusAboveMetaBps,
          refDate: finalizedAt,
        });
        await tx.purchase.update({
          where: { id: purchaseIdReal },
          data: {
            remainingCostCents: 0,
            finalizedAt,
            finalizedById: seller.id,
            finalSalesCents: snapshot.finalSalesCents,
            finalSalesPointsValueCents: snapshot.finalSalesPointsValueCents,
            finalProfitBrutoCents: snapshot.finalProfitBrutoCents,
            finalBonusCents: snapshot.finalBonusCents,
            finalProfitCents: snapshot.finalProfitCents,
            finalSoldPoints: snapshot.finalSoldPoints,
            finalPax: snapshot.finalPax,
            finalAvgMilheiroCents: snapshot.finalAvgMilheiroCents,
            finalRateioBreakdown: usesRateioSnapshot(finalizedAt)
              ? toPrismaRateioBreakdown(snapshot.finalRateioBreakdown)
              : undefined,
          },
        });
      }

      const soldAgg = await tx.sale.aggregate({
        where: {
          purchaseId: purchaseIdReal,
          paymentStatus: { not: "CANCELED" },
        },
        _sum: {
          points: true,
          pointsValueCents: true,
          totalCents: true,
        },
      });

      const salesTotalCents = clampInt(soldAgg._sum.totalCents);
      let salesPointsValueCents = clampInt(soldAgg._sum.pointsValueCents);
      if (salesPointsValueCents <= 0 && salesTotalCents > 0) {
        salesPointsValueCents = salesTotalCents;
      }

      // Base = estoque TOTAL da conta no programa (após debitar esta venda),
      // não a sobra só da compra vinculada.
      const accountPointsAfter = Math.max(0, availablePts - points);
      const purchaseTotalCents = clampInt(purchase.totalCents);
      const profitCents = salesPointsValueCents - purchaseTotalCents;
      const alreadyFinalized = Boolean(purchase.finalizedAt) || program === "IBERIA";
      const shouldSuggest =
        !alreadyFinalized && accountPointsAfter < finalizeSuggestBelowPoints;

      return {
        sale,
        // Emissor também finaliza, mas não vê o lucro: só se a conta deu prejuízo.
        finalizeSuggest: shouldSuggest
          ? {
              purchaseId: purchaseIdReal,
              purchaseNumero: purchase.numero,
              remainingPoints: accountPointsAfter,
              ...(session?.role === "emissor"
                ? { profitHidden: true, negativeProfit: profitCents < 0 }
                : { profitCents }),
              threshold: finalizeSuggestBelowPoints,
            }
          : null,
      };
    });

    const payoutAutoCompute = await triggerEmployeePayoutAutoCompute(req, {
      team: sessionTeam,
      fallbackBasis: "SALE_DATE",
    });

    return NextResponse.json({
      ok: true,
      sale: result.sale,
      finalizeSuggest: result.finalizeSuggest,
      payoutAutoCompute,
    });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: getErrorMessage(e, "Erro ao criar venda") },
      { status: 400 }
    );
  }
}


/** Rótulo do cartão padrão da taxa de um emissor (do cadastro ou do sócio vinculado). */
async function emissorDefaultFeeCardLabel(team: string, emissorId: string) {
  const user = await prisma.user.findFirst({
    where: { id: emissorId, team },
    select: { defaultFeeCardId: true, linkedSocioId: true },
  });
  const chosen =
    user?.defaultFeeCardId && (await emissorMayUseCard(team, user.defaultFeeCardId))
      ? await prisma.employeePaymentCard.findFirst({
          where: { id: user.defaultFeeCardId, team },
          select: { id: true, userId: true, isCompany: true },
        })
      : null;
  const card =
    chosen ||
    (user?.linkedSocioId ? await defaultCardForSocio(team, user.linkedSocioId) : null);
  if (!card || card.isCompany || !card.userId) return "Cartão Vias Aéreas";
  const owner = await prisma.user.findFirst({
    where: { id: card.userId, team },
    select: { name: true, login: true },
  });
  if (!owner) return "Cartão Vias Aéreas";
  return owner.login ? `Cartão ${owner.name} (@${owner.login})` : `Cartão ${owner.name}`;
}
