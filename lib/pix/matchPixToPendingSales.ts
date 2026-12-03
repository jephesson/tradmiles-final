import { employeeNameMatch, namesLikelyMatch, normalizeName, sharedNameTokens } from "./normalizeName";
import type { ParsedPixEmail, PixClassification, PixMatchResult, PixMatchSale } from "./types";

const COMPANY_CNPJ = "63817773000185";
const COMPANY_NAMES = ["vias aereas", "vias aéreas", "vias aereo", "trade miles", "trademiles"];

/** Aceita diferença de até R$ 2,00 (centavos, IOF, arredondamento). */
export const AMOUNT_CLOSE_CENTS = 200;

/** Pagador conhecido / nome: até 0,8% do Pix ou R$ 30 (taxa, desconto, arredondamento). */
export function groupAmountTolerance(targetCents: number, preferred: boolean) {
  if (!preferred) return AMOUNT_CLOSE_CENTS;
  const pct = Math.round(Math.abs(targetCents) * 0.008);
  return Math.max(AMOUNT_CLOSE_CENTS, Math.min(3000, pct));
}

type EmployeeLite = { id: string; name: string };
export type PendingSaleLite = {
  id: string;
  numero: string;
  locator: string | null;
  totalCents: number;
  clienteId: string;
  clienteNome: string;
  date: Date;
  program: string;
  /** Só nas vendas já pagas: quando foi dada a baixa. */
  paidAt?: Date | null;
};

export type LearnedAlias = { payerNameNorm: string; clienteId: string };

function fmtMoney(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function amountClose(a: number, b: number, tol = AMOUNT_CLOSE_CENTS) {
  return Math.abs(a - b) <= tol;
}

function groupByCliente(sales: PendingSaleLite[]) {
  const map = new Map<string, PendingSaleLite[]>();
  for (const s of sales) {
    const arr = map.get(s.clienteId) || [];
    arr.push(s);
    map.set(s.clienteId, arr);
  }
  return map;
}

/**
 * Soma (ou subconjunto) das vendas pendentes do mesmo cliente ≈ valor do Pix.
 * Prioriza: soma total do cliente → depois subconjunto.
 */
type GroupedFind = { sales: PendingSaleLite[]; ambiguous: boolean; clienteSales: PendingSaleLite[] };

function findClienteGroupedMatch(
  sales: PendingSaleLite[],
  target: number,
  preferClienteIds?: Set<string>
): GroupedFind | null {
  const byCliente = groupByCliente(sales);
  type Cand = GroupedFind & { diff: number; fullGroup: boolean; preferred: boolean };
  const cands: Cand[] = [];

  for (const [clienteId, list] of byCliente) {
    if (list.length < 2) continue;
    const preferred = preferClienteIds?.has(clienteId) ?? false;
    const tol = groupAmountTolerance(target, preferred);
    const fullSum = list.reduce((a, s) => a + s.totalCents, 0);
    const fullDiff = Math.abs(fullSum - target);

    if (fullDiff <= tol) {
      cands.push({ sales: list, ambiguous: false, clienteSales: list, diff: fullDiff, fullGroup: true, preferred });
      continue;
    }

    // Cliente sem relação com o pagador: só a soma de TODAS as pendências conta.
    // Quem tem muitas vendas pendentes sempre tem alguma combinação que dá o valor de qualquer Pix.
    if (!preferred) continue;

    const fifo = oldestFirstPrefix(list, target, tol);
    if (fifo) {
      cands.push({ sales: fifo.sales, ambiguous: false, clienteSales: list, diff: fifo.diff, fullGroup: false, preferred });
      continue;
    }

    const r = searchSubsets(list, target, tol);
    if (r.best && r.best.length >= 2) {
      cands.push({
        sales: r.best,
        ambiguous: r.ambiguous,
        clienteSales: list,
        diff: r.bestDiff,
        fullGroup: false,
        preferred,
      });
    }
  }

  if (!cands.length) return null;

  cands.sort((a, b) => {
    if (a.preferred !== b.preferred) return a.preferred ? -1 : 1;
    if (a.fullGroup !== b.fullGroup) return a.fullGroup ? -1 : 1;
    if (a.diff !== b.diff) return a.diff - b.diff;
    return b.sales.length - a.sales.length;
  });

  const top = cands[0]!;
  // Dois clientes diferentes com combinação quase igual também é dúvida.
  const second = cands[1];
  const otherClienteClose =
    !top.preferred && second && second.diff <= top.diff + AMBIGUOUS_WINDOW_CENTS;
  return otherClienteClose ? { ...top, ambiguous: true } : top;
}

/**
 * Clientes costumam pagar as vendas mais antigas primeiro: se as N mais antigas somam o Pix, é esse lote.
 */
function oldestFirstPrefix(
  items: PendingSaleLite[],
  target: number,
  tol: number
): { sales: PendingSaleLite[]; diff: number } | null {
  const list = [...items].sort(
    (a, b) => a.date.getTime() - b.date.getTime() || a.numero.localeCompare(b.numero)
  );
  let sum = 0;
  for (let i = 0; i < list.length; i++) {
    sum += list[i]!.totalCents;
    if (i >= 1 && Math.abs(sum - target) <= tol) {
      return { sales: list.slice(0, i + 1), diff: Math.abs(sum - target) };
    }
    if (sum > target + tol) break;
  }
  return null;
}

/** Diferença extra (centavos) em que outra combinação conta como "também bate". */
const AMBIGUOUS_WINDOW_CENTS = 150;
/** Pendências do cliente que entram na busca: as dos últimos 5 dias, até 100 (as mais novas). */
const SUBSET_MAX_ITEMS = 100;
const SUBSET_WINDOW_DAYS = 5;

type SubsetSearch = { best: PendingSaleLite[] | null; bestDiff: number; ambiguous: boolean };

/**
 * Procura a combinação de vendas (2+) cuja soma fica mais perto do Pix.
 * Também diz se há OUTRA combinação quase tão boa: aí não dá para saber quais vendas o cliente pagou.
 */
function searchSubsets(
  items: PendingSaleLite[],
  target: number,
  tol = AMOUNT_CLOSE_CENTS,
  maxItems = SUBSET_MAX_ITEMS
): SubsetSearch {
  const since = Date.now() - SUBSET_WINDOW_DAYS * 86_400_000;
  let list = items.filter((s) => s.date.getTime() >= since);
  if (list.length > maxItems) {
    list = list.sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, maxItems);
  }
  list.sort((a, b) => b.totalCents - a.totalCents);
  const n = list.length;
  const suffix = new Array<number>(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) suffix[i] = suffix[i + 1]! + list[i]!.totalCents;

  const found: Array<{ idx: number[]; diff: number }> = [];
  let nodes = 0;
  const NODE_LIMIT = 4_000_000;
  // Duas combinações já bem perto do Pix: é dúvida com certeza, não precisa procurar mais.
  let closeHits = 0;
  let stop = false;
  const picked: number[] = [];

  function walk(i: number, sum: number) {
    if (stop) return;
    if (++nodes > NODE_LIMIT || found.length > 500) {
      stop = true;
      return;
    }
    if (picked.length >= 2) {
      const diff = Math.abs(sum - target);
      if (diff <= tol) {
        found.push({ idx: [...picked], diff });
        if (diff <= AMBIGUOUS_WINDOW_CENTS && ++closeHits >= 2) {
          stop = true;
          return;
        }
      }
    }
    if (i >= n) return;
    if (sum > target + tol) return;
    if (sum + suffix[i]! < target - tol) return;
    picked.push(i);
    walk(i + 1, sum + list[i]!.totalCents);
    picked.pop();
    walk(i + 1, sum);
  }
  walk(0, 0);

  if (!found.length) return { best: null, bestDiff: Number.POSITIVE_INFINITY, ambiguous: stop };
  found.sort((a, b) => a.diff - b.diff || b.idx.length - a.idx.length);
  const top = found[0]!;
  // Parou antes de olhar tudo (muitas vendas): não dá para garantir que só essa combinação bate.
  const ambiguous = stop || (found.length > 1 && found[1]!.diff <= top.diff + AMBIGUOUS_WINDOW_CENTS);
  return { best: top.idx.map((k) => list[k]!), bestDiff: top.diff, ambiguous };
}

function mapSale(s: PendingSaleLite, pixAmount: number, reason: string, groupMatched = false): PixMatchSale {
  return {
    saleId: s.id,
    numero: s.numero,
    locator: s.locator,
    totalCents: s.totalCents,
    clienteId: s.clienteId,
    clienteNome: s.clienteNome,
    date: s.date.toISOString(),
    program: s.program,
    // Em grupo que bate, não mostrar "vs Pix" por venda isolada
    amountDiffCents: groupMatched ? 0 : pixAmount - s.totalCents,
    reason,
  };
}

function nameOverlapScore(payer: string, cliente: string) {
  return sharedNameTokens(payer, cliente).length;
}

function rankProbable(pendingSales: PendingSaleLite[], parsed: ParsedPixEmail, learnedClienteIds: Set<string>) {
  const payer = parsed.payerName || "";
  return [...pendingSales]
    .map((s) => {
      const diff = Math.abs(s.totalCents - parsed.amountCents);
      let score = 0;
      if (diff === 0) score += 80;
      else if (diff <= 60) score += 70;
      else if (diff <= AMOUNT_CLOSE_CENTS) score += 55;
      else score += Math.max(0, 25 - Math.floor(diff / 100));

      const overlap = nameOverlapScore(payer, s.clienteNome);
      if (namesLikelyMatch(payer, s.clienteNome)) score += 40;
      else if (overlap) score += 20 * overlap;

      if (learnedClienteIds.has(s.clienteId)) score += 50;

      return { sale: s, score, diff };
    })
    .sort((a, b) => b.score - a.score || a.diff - b.diff)
    .slice(0, 4);
}

function reasonFor(sale: PendingSaleLite, parsed: ParsedPixEmail, learned: boolean, grouped = false) {
  const diff = parsed.amountCents - sale.totalCents;
  const parts: string[] = [];
  if (grouped) parts.push("agrupada com outras do mesmo cliente");
  if (learned) parts.push("pagador já vinculado a este cliente");
  if (namesLikelyMatch(parsed.payerName || "", sale.clienteNome)) parts.push("nome parecido");
  else if (sharedNameTokens(parsed.payerName || "", sale.clienteNome).length) {
    parts.push("parte do nome em comum");
  }
  if (!grouped) {
    if (diff === 0) parts.push("valor igual");
    else if (Math.abs(diff) <= AMOUNT_CLOSE_CENTS) {
      parts.push(`diferença de ${fmtMoney(Math.abs(diff))}`);
    } else {
      parts.push(`valor pendente ${fmtMoney(sale.totalCents)}`);
    }
  } else {
    parts.push(`valor pendente ${fmtMoney(sale.totalCents)}`);
  }
  return parts.join(" · ");
}

function groupedResult(
  grouped: PendingSaleLite[],
  parsed: ParsedPixEmail,
  learnedClienteIds: Set<string>,
  ambiguity?: { ambiguous: boolean; clienteSales: PendingSaleLite[] }
): PixMatchResult {
  if (ambiguity?.ambiguous) {
    // Mais de uma combinação dá o valor: mostra todas as pendências do cliente e não marca nenhuma.
    const all = [...ambiguity.clienteSales].sort((a, b) => a.date.getTime() - b.date.getTime());
    const clienteNome = all[0]?.clienteNome || grouped[0]?.clienteNome || "cliente";
    const total = all.reduce((a, s) => a + s.totalCents, 0);
    return {
      classification: "CLIENT_PAYMENT",
      classificationLabel: `${clienteNome}: mais de uma combinação de vendas dá ${fmtMoney(parsed.amountCents)}`,
      suggestedSales: all.map((s) =>
        mapSale(s, parsed.amountCents, reasonFor(s, parsed, learnedClienteIds.has(s.clienteId), true), true)
      ),
      matchKind: "grouped",
      ambiguous: true,
      matchedTotalCents: total,
      amountDiffCents: parsed.amountCents - total,
      employeeName: null,
    };
  }
  const total = grouped.reduce((a, s) => a + s.totalCents, 0);
  const clienteNome = grouped[0]?.clienteNome || "cliente";
  const diff = parsed.amountCents - total;
  const diffLabel =
    diff === 0
      ? "soma igual ao Pix"
      : `soma ${fmtMoney(total)} · diferença de ${fmtMoney(Math.abs(diff))}`;
  return {
    classification: "CLIENT_PAYMENT",
    classificationLabel: `Pix agrupado · ${clienteNome} (${grouped.length} vendas, ${diffLabel})`,
    suggestedSales: grouped.map((s) =>
      mapSale(
        s,
        parsed.amountCents,
        reasonFor(s, parsed, learnedClienteIds.has(s.clienteId), true),
        true
      )
    ),
    matchKind: "grouped",
    matchedTotalCents: total,
    amountDiffCents: parsed.amountCents - total,
    employeeName: null,
  };
}

function alreadyPaidResult(sale: PendingSaleLite, parsed: ParsedPixEmail): PixMatchResult {
  const saleView = mapSale(sale, parsed.amountCents, "já marcada como paga");
  return {
    classification: "CLIENT_PAYMENT",
    classificationLabel: `Já está pago — ${sale.numero} · ${sale.clienteNome}`,
    suggestedSales: [],
    matchKind: "already_paid",
    matchedTotalCents: sale.totalCents,
    amountDiffCents: parsed.amountCents - sale.totalCents,
    employeeName: null,
    alreadyPaidSale: saleView,
  };
}

/**
 * Pix que já foi baixado em lote: vendas pagas do mesmo cliente, baixadas depois do Pix, somam o valor exato.
 */
function findPaidGroupMatch(
  paidSales: PendingSaleLite[],
  parsed: ParsedPixEmail,
  learnedClienteIds: Set<string>,
  pixAt: Date | null
): PendingSaleLite[] | null {
  const payer = parsed.payerName || "";
  if (!paidSales.length || parsed.amountCents <= 0) return null;
  const related = paidSales.filter((s) => {
    if (!(learnedClienteIds.has(s.clienteId) || namesLikelyMatch(payer, s.clienteNome))) return false;
    if (!pixAt || !s.paidAt) return true;
    const dt = s.paidAt.getTime() - pixAt.getTime();
    return dt >= -2 * 3_600_000 && dt <= 4 * 86_400_000;
  });
  if (related.length < 2) return null;
  const list = related.sort((a, b) => b.totalCents - a.totalCents).slice(0, 40);
  const TOL = 5;
  const target = parsed.amountCents;
  const picked: number[] = [];
  let hit: number[] | null = null;
  let nodes = 0;
  function walk(i: number, sum: number) {
    if (hit || ++nodes > 400_000) return;
    if (picked.length >= 2 && Math.abs(sum - target) <= TOL) {
      hit = [...picked];
      return;
    }
    if (i >= list.length || sum > target + TOL) return;
    picked.push(i);
    walk(i + 1, sum + list[i]!.totalCents);
    picked.pop();
    walk(i + 1, sum);
  }
  walk(0, 0);
  const found = hit as number[] | null;
  return found ? found.map((k) => list[k]!) : null;
}

function alreadyPaidGroupResult(sales: PendingSaleLite[], parsed: ParsedPixEmail): PixMatchResult {
  const total = sales.reduce((a, s) => a + s.totalCents, 0);
  const first = sales[0]!;
  return {
    classification: "CLIENT_PAYMENT",
    classificationLabel: `Já está pago — ${sales.map((s) => s.numero).join(" + ")} · ${first.clienteNome}`,
    suggestedSales: [],
    matchKind: "already_paid",
    matchedTotalCents: total,
    amountDiffCents: parsed.amountCents - total,
    employeeName: null,
    alreadyPaidSale: mapSale(first, parsed.amountCents, `já paga junto com ${sales.length - 1} outra(s)`),
  };
}

function findPaidMatch(
  paidSales: PendingSaleLite[],
  parsed: ParsedPixEmail,
  learnedClienteIds: Set<string>
): PendingSaleLite | null {
  const payer = parsed.payerName || "";
  if (!paidSales.length || parsed.amountCents <= 0) return null;

  const related = paidSales.filter(
    (s) => learnedClienteIds.has(s.clienteId) || namesLikelyMatch(payer, s.clienteNome)
  );
  if (!related.length) return null;

  return (
    related.find((s) => s.totalCents === parsed.amountCents) ||
    related.find((s) => amountClose(s.totalCents, parsed.amountCents)) ||
    null
  );
}

/** Dia (Recife) em que o Pix entrou; vendas desse dia ou antes continuam valendo. */
function recifeDay(d: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Recife",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function salesBeforePix<T extends { date: Date }>(sales: T[], pixAt?: Date | string | null) {
  if (!pixAt) return sales;
  const at = pixAt instanceof Date ? pixAt : new Date(pixAt);
  if (!Number.isFinite(at.getTime())) return sales;
  const day = recifeDay(at);
  return sales.filter((s) => recifeDay(s.date) <= day);
}

export function classifyAndMatchPix(args: {
  parsed: ParsedPixEmail;
  pendingSales: PendingSaleLite[];
  employees: EmployeeLite[];
  learnedAliases?: LearnedAlias[];
  paidSales?: PendingSaleLite[];
  /** Quando o Pix entrou: vendas lançadas depois disso não podem ter sido pagas por ele. */
  pixAt?: Date | string | null;
}): PixMatchResult {
  const { parsed, employees, learnedAliases = [], paidSales = [] } = args;
  const pendingSales = salesBeforePix(args.pendingSales, args.pixAt);
  const payer = parsed.payerName || "";
  const payerNorm = normalizeName(payer);
  const learnedClienteIds = new Set(
    learnedAliases.filter((a) => a.payerNameNorm === payerNorm).map((a) => a.clienteId)
  );

  if (parsed.direction === "OUT") {
    const dest = payer.trim();
    const toCompany =
      COMPANY_NAMES.some((n) => payerNorm.includes(n)) || payerNorm.includes(COMPANY_CNPJ);
    return {
      classification: "COMPANY_INTERNAL",
      classificationLabel: dest
        ? toCompany
          ? `Pix enviado para ${dest} (interno)`
          : `Pix enviado para ${dest}`
        : "Pix enviado (saída)",
      suggestedSales: [],
      matchKind: "none",
      matchedTotalCents: 0,
      amountDiffCents: parsed.amountCents,
      employeeName: null,
    };
  }

  if (
    COMPANY_NAMES.some((n) => payerNorm.includes(n)) ||
    payerNorm.includes(COMPANY_CNPJ)
  ) {
    return {
      classification: "COMPANY_INTERNAL",
      classificationLabel: "Pix interno / empresa",
      suggestedSales: [],
      matchKind: "none",
      matchedTotalCents: 0,
      amountDiffCents: parsed.amountCents,
      employeeName: null,
    };
  }

  const closeSales = pendingSales.filter((s) => amountClose(s.totalCents, parsed.amountCents));
  const employeeHit = employees.find((e) => employeeNameMatch(payer, e.name));
  const tinyPix = parsed.amountCents < 100;

  if (tinyPix && !employeeHit && !closeSales.length) {
    return {
      classification: "UNKNOWN",
      classificationLabel: "Valor simbólico — confira manualmente",
      suggestedSales: [],
      matchKind: "none",
      matchedTotalCents: 0,
      amountDiffCents: parsed.amountCents,
      employeeName: null,
    };
  }

  if (employeeHit && (tinyPix || !closeSales.length)) {
    return {
      classification: "EMPLOYEE",
      classificationLabel: `Funcionário: ${employeeHit.name}`,
      suggestedSales: [],
      matchKind: "none",
      matchedTotalCents: 0,
      amountDiffCents: parsed.amountCents,
      employeeName: employeeHit.name,
    };
  }

  const byLearned = pendingSales.filter((s) => learnedClienteIds.has(s.clienteId));
  const byName = pendingSales.filter((s) => namesLikelyMatch(payer, s.clienteNome));
  const preferClienteIds = new Set([
    ...learnedClienteIds,
    ...byName.map((s) => s.clienteId),
  ]);

  // 1) Venda única com valor exato (pagador conhecido / nome — não outro cliente com o mesmo valor)
  const exactPool = byLearned.length ? byLearned : byName;
  const exact = exactPool.find((s) => s.totalCents === parsed.amountCents);
  if (exact) {
    const learned = learnedClienteIds.has(exact.clienteId);
    return {
      classification: "CLIENT_PAYMENT",
      classificationLabel: learned
        ? "Pagador conhecido — venda com valor igual"
        : "Provável pagamento de cliente (valor igual)",
      suggestedSales: [mapSale(exact, parsed.amountCents, reasonFor(exact, parsed, learned))],
      matchKind: learned ? "learned" : "exact",
      matchedTotalCents: exact.totalCents,
      amountDiffCents: 0,
      employeeName: null,
    };
  }

  // 1a) Banco não trouxe o nome do pagador: se só UMA venda pendente tem exatamente esse valor, é ela.
  if (!payerNorm) {
    const sameValue = pendingSales.filter((s) => s.totalCents === parsed.amountCents);
    if (sameValue.length === 1) {
      const only = sameValue[0]!;
      return {
        classification: "CLIENT_PAYMENT",
        classificationLabel: `Valor igual à única venda pendente com ${fmtMoney(parsed.amountCents)} · ${only.clienteNome}`,
        suggestedSales: [mapSale(only, parsed.amountCents, "única pendente com este valor (pagador não identificado)")],
        matchKind: "exact",
        matchedTotalCents: only.totalCents,
        amountDiffCents: 0,
        employeeName: null,
      };
    }
  }

  // 1b) Já baixado: uma venda paga com o valor exato, ou um lote pago que soma o Pix certinho.
  const pixAtDate = args.pixAt ? new Date(args.pixAt) : null;
  const pixAtValid = pixAtDate && Number.isFinite(pixAtDate.getTime()) ? pixAtDate : null;
  const paidExact = findPaidMatch(paidSales, parsed, learnedClienteIds);
  if (paidExact && paidExact.totalCents === parsed.amountCents) {
    return alreadyPaidResult(paidExact, parsed);
  }
  const paidGroup = findPaidGroupMatch(paidSales, parsed, learnedClienteIds, pixAtValid);
  if (paidGroup) return alreadyPaidGroupResult(paidGroup, parsed);

  // 2) Agrupamento por cliente (soma das pendências = Pix) — antes de nome fraco / venda isolada
  const clienteGroup = findClienteGroupedMatch(pendingSales, parsed.amountCents, preferClienteIds);
  if (clienteGroup?.sales.length) {
    return groupedResult(clienteGroup.sales, parsed, learnedClienteIds, clienteGroup);
  }

  // 3) Venda única com valor próximo (só no pagador conhecido / nome — não pega outro pendente solto)
  const closePool = byLearned.length ? byLearned : byName;
  const close = closePool.find((s) => amountClose(s.totalCents, parsed.amountCents));
  if (close) {
    const diff = parsed.amountCents - close.totalCents;
    const learned = learnedClienteIds.has(close.clienteId);
    return {
      classification: "CLIENT_PAYMENT",
      classificationLabel: `Mais provável: ${close.clienteNome} (diferença de ${fmtMoney(Math.abs(diff))})`,
      suggestedSales: [mapSale(close, parsed.amountCents, reasonFor(close, parsed, learned))],
      matchKind: learned ? "learned" : "close_amount",
      matchedTotalCents: close.totalCents,
      amountDiffCents: diff,
      employeeName: null,
    };
  }

  // 3b) Sem pendente que bata: se já marcaram como pago, avisa e NÃO procura outro
  const paidHit = findPaidMatch(paidSales, parsed, learnedClienteIds);
  if (paidHit) {
    return alreadyPaidResult(paidHit, parsed);
  }

  // 4) Subconjunto em pool aprendido / nome
  for (const pool of [byLearned, byName]) {
    if (pool.length < 2) continue;
    const preferred = pool === byLearned || pool === byName;
    const tol = groupAmountTolerance(parsed.amountCents, preferred);
    const fifo = oldestFirstPrefix(pool, parsed.amountCents, tol);
    if (fifo) return groupedResult(fifo.sales, parsed, learnedClienteIds);
    const r = searchSubsets(pool, parsed.amountCents, tol);
    if (r.best?.length) {
      return groupedResult(r.best, parsed, learnedClienteIds, { ambiguous: r.ambiguous, clienteSales: pool });
    }
  }

  // Pagador conhecido com pendências: mostra as vendas e deixa a IA decidir o recorte.
  // Não tratar como "já pago" — isso impedia sugerir o lote do mesmo cliente.
  if (learnedClienteIds.size && byLearned.length) {
    const sum = byLearned.reduce((a, s) => a + s.totalCents, 0);
    return {
      classification: "CLIENT_PAYMENT",
      classificationLabel: "Pagador conhecido — confira quais vendas este Pix cobre",
      suggestedSales: byLearned
        .slice(0, 12)
        .map((s) => mapSale(s, parsed.amountCents, reasonFor(s, parsed, true))),
      matchKind: "name_only",
      matchedTotalCents: sum,
      amountDiffCents: parsed.amountCents - sum,
      employeeName: null,
    };
  }

  if (learnedClienteIds.size) {
    return {
      classification: "CLIENT_PAYMENT",
      classificationLabel:
        "Pagador conhecido — nenhuma pendência com este valor (confira se já foi baixado)",
      suggestedSales: [],
      matchKind: "already_paid",
      matchedTotalCents: 0,
      amountDiffCents: parsed.amountCents,
      employeeName: null,
      alreadyPaidSale: null,
    };
  }

  if (byName.length) {
    return {
      classification: "CLIENT_PAYMENT",
      classificationLabel: "Nome bate, valor diferente — confira manualmente",
      suggestedSales: byName.slice(0, 5).map((s) => mapSale(s, parsed.amountCents, reasonFor(s, parsed, false))),
      matchKind: "name_only",
      matchedTotalCents: byName.reduce((a, s) => a + s.totalCents, 0),
      amountDiffCents: parsed.amountCents - byName.reduce((a, s) => a + s.totalCents, 0),
      employeeName: null,
    };
  }

  const ranked = rankProbable(pendingSales, parsed, learnedClienteIds);
  const suggested = ranked
    .filter((r) => r.score >= 20 || r.diff <= 1500)
    .slice(0, 3)
    .map((r) => mapSale(r.sale, parsed.amountCents, reasonFor(r.sale, parsed, learnedClienteIds.has(r.sale.clienteId))));

  if (suggested.length) {
    const top = suggested[0]!;
    return {
      classification: "CLIENT_PAYMENT",
      classificationLabel: `Mais provável: ${top.clienteNome}`,
      suggestedSales: suggested,
      matchKind: "probable",
      matchedTotalCents: top.totalCents,
      amountDiffCents: top.amountDiffCents,
      employeeName: null,
    };
  }

  return {
    classification: "UNKNOWN" as PixClassification,
    classificationLabel: "Pix desconhecido",
    suggestedSales: [],
    matchKind: "none",
    matchedTotalCents: 0,
    amountDiffCents: parsed.amountCents,
    employeeName: null,
  };
}
