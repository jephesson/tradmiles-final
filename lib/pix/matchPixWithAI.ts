import type { LearnedAlias, PendingSaleLite } from "./matchPixToPendingSales";
import { groupAmountTolerance } from "./matchPixToPendingSales";
import { namesLikelyMatch, normalizeName, sharedNameTokens } from "./normalizeName";
import type { ParsedPixEmail, PixMatchResult, PixMatchSale } from "./types";
import { AI_MODEL_FAST, openaiChatFetch } from "@/lib/ai/openaiChat";

type EmployeeLite = { id: string; name: string };

const SYSTEM = `Você concilia Pix recebidos no extrato do banco de uma agência de milhas aéreas (Vias Aéreas).
Os clientes são, em geral, outras agências de viagem; o nome do pagador no banco costuma ser a razão social
(ex. "Vooir Passagens Aereas") e o cadastro do cliente costuma ter o nome da pessoa e a empresa entre parênteses
(ex. "Alex Frota - Vooir Viagens").

Pense passo a passo, em silêncio, e responda SOMENTE JSON válido:
{
  "classification": "CLIENT_PAYMENT" | "EMPLOYEE" | "COMPANY_INTERNAL" | "UNKNOWN",
  "clienteId": string | null,
  "alreadyPaid": boolean,
  "alreadyPaidSaleIds": string[],
  "suggestedSaleIds": string[],
  "confidence": "alta" | "media" | "baixa",
  "reason": string,
  "employeeName": string | null
}

Como decidir:
1. Primeiro descubra QUEM pagou: compare o pagador com os clientes (nome, empresa, apelido já aprendido).
   Não escolha um cliente cujo nome não tem relação com o pagador só porque o valor fecha.
   Palavras genéricas (Milhas, Viagens, Turismo, Ltda, Passagens, Aereas) só contam se a expressão inteira bater (ex. "Flash Milhas").
2. Depois descubra O QUE foi pago, só entre as vendas desse cliente:
   - Uma venda com o valor igual (ou até R$ 2 de diferença).
   - Ou um lote: várias vendas que somam o Pix (até ~0,8% de diferença). Prefira as vendas MAIS ANTIGAS
     (o cliente costuma quitar na ordem); só fuja dessa ordem se outra combinação bater exatamente.
   - Vendas feitas depois do dia do Pix NÃO entram (já foram filtradas).
3. Se o valor bate com vendas JÁ PAGAS desse cliente (baixadas perto da data do Pix), responda alreadyPaid=true,
   alreadyPaidSaleIds com elas e suggestedSaleIds vazio.
4. EMPLOYEE: o pagador é claramente um funcionário (primeiro nome bate). COMPANY_INTERNAL: a própria empresa.
   UNKNOWN: valor simbólico, pagador sem relação com nenhum cliente, ou dúvida grande.
5. Pagador não identificado (null): não descarte. Se UMA venda pendente tem exatamente o valor do Pix, sugira ela
   (confidence "media"); se várias têm o mesmo valor, devolva todas com confidence "baixa".
6. Se mais de uma combinação serve e nada desempata, devolva a mais antiga com confidence "baixa" e diga isso no reason.
7. reason: uma ou duas frases em português simples para o dono conferir, citando os números das vendas
   (ex. "Pagador é a Vooir (Alex Frota). VE04185 + VE04189 somam R$ 3.202,23, igual ao Pix.").`;

function fmtMoney(cents: number) {
  return ((cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDay(d: Date | null | undefined) {
  if (!d) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Recife",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function mapSale(s: PendingSaleLite, pixAmount: number, reason: string): PixMatchSale {
  return {
    saleId: s.id,
    numero: s.numero,
    locator: s.locator,
    totalCents: s.totalCents,
    clienteId: s.clienteId,
    clienteNome: s.clienteNome,
    date: s.date.toISOString(),
    program: s.program,
    amountDiffCents: pixAmount - s.totalCents,
    reason,
  };
}

export function shouldUseAiMatch(match: PixMatchResult, parsed: ParsedPixEmail) {
  if (match.matchKind === "already_paid" && match.alreadyPaidSale) return false;
  if (match.matchKind === "exact") return false;
  if (match.matchKind === "learned" && match.amountDiffCents === 0) return false;
  if (match.matchKind === "grouped" && !match.ambiguous) return false;
  if (match.classification === "COMPANY_INTERNAL") return false;
  if (match.classification === "EMPLOYEE" && parsed.amountCents >= 500) return false;
  return true;
}

/** Clientes que podem ser o pagador: apelido aprendido ou nome parecido. */
function candidateClienteIds(
  payer: string,
  sales: PendingSaleLite[],
  aliases: LearnedAlias[]
) {
  const norm = normalizeName(payer);
  const ids = new Set(aliases.filter((a) => a.payerNameNorm === norm).map((a) => a.clienteId));
  for (const s of sales) {
    if (namesLikelyMatch(payer, s.clienteNome) || sharedNameTokens(payer, s.clienteNome).length) {
      ids.add(s.clienteId);
    }
  }
  return ids;
}

export async function classifyPixWithAI(args: {
  parsed: ParsedPixEmail;
  pendingSales: PendingSaleLite[];
  paidSales?: PendingSaleLite[];
  employees: EmployeeLite[];
  learnedAliases?: LearnedAlias[];
  pixAt?: Date | string | null;
}): Promise<PixMatchResult | null> {
  const apiKey = process.env.OPENAI_API_KEY || process.env.DOCUMENT_AI_API_KEY || "";
  if (!apiKey) return null;

  const { parsed, pendingSales, employees } = args;
  const paidSales = args.paidSales || [];
  const aliases = args.learnedAliases || [];
  const pixAt = args.pixAt ? new Date(args.pixAt) : null;
  const model = process.env.OPENAI_PIX_MODEL || process.env.OPENAI_DOCUMENT_MODEL || AI_MODEL_FAST;
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const payer = parsed.payerName || "";

  const candidates = candidateClienteIds(payer, [...pendingSales, ...paidSales], aliases);
  const focused = candidates.size > 0;

  // Com cliente provável: só as vendas dele (pendentes e pagas recentes). Sem: resumo por cliente para a IA achar o pagador.
  const pendingPool = focused ? pendingSales.filter((s) => candidates.has(s.clienteId)) : pendingSales;
  const paidPool = focused ? paidSales.filter((s) => candidates.has(s.clienteId)).slice(0, 40) : [];

  const byCliente = new Map<string, { clienteId: string; cliente: string; vendas: PendingSaleLite[] }>();
  for (const s of pendingPool) {
    const cur = byCliente.get(s.clienteId) || { clienteId: s.clienteId, cliente: s.clienteNome, vendas: [] };
    cur.vendas.push(s);
    byCliente.set(s.clienteId, cur);
  }

  const clientes = [...byCliente.values()].slice(0, focused ? 10 : 60).map((c) => {
    const vendas = [...c.vendas].sort((a, b) => a.date.getTime() - b.date.getTime());
    return {
      clienteId: c.clienteId,
      cliente: c.cliente,
      apelidoAprendido: aliases.some(
        (a) => a.clienteId === c.clienteId && a.payerNameNorm === normalizeName(payer)
      ),
      totalPendente: fmtMoney(vendas.reduce((a, s) => a + s.totalCents, 0)),
      vendasPendentes: (focused ? vendas : vendas.slice(0, 12)).map((s) => ({
        id: s.id,
        numero: s.numero,
        dia: fmtDay(s.date)?.slice(0, 5),
        valor: fmtMoney(s.totalCents),
        valorCentavos: s.totalCents,
      })),
    };
  });

  const userContent = JSON.stringify({
    pix: {
      pagador: payer || null,
      valor: fmtMoney(parsed.amountCents),
      valorCentavos: parsed.amountCents,
      entrouEm: fmtDay(pixAt),
    },
    clientePorNome: focused ? "sim (só vieram os clientes com nome parecido)" : "não achei pelo nome",
    clientes,
    vendasJaPagasDesseCliente: paidPool.map((s) => ({
      id: s.id,
      numero: s.numero,
      cliente: s.clienteNome,
      valor: fmtMoney(s.totalCents),
      valorCentavos: s.totalCents,
      baixadaEm: fmtDay(s.paidAt || null),
    })),
    funcionarios: employees.map((e) => e.name),
  });

  const res = await openaiChatFetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      reasoning_effort: "medium",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: userContent },
      ],
    }),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok) return null;

  const raw = json?.choices?.[0]?.message?.content;
  if (!raw) return null;

  try {
    const data = JSON.parse(String(raw));
    const classification = data.classification as PixMatchResult["classification"];
    if (!["CLIENT_PAYMENT", "EMPLOYEE", "COMPANY_INTERNAL", "UNKNOWN"].includes(classification)) {
      return null;
    }
    const confidence = (["alta", "media", "baixa"].includes(data.confidence) ? data.confidence : "baixa") as
      | "alta"
      | "media"
      | "baixa";
    const aiReason = String(data.reason || "").trim().slice(0, 400) || null;

    const ids = (v: unknown) => (Array.isArray(v) ? v.map((id) => String(id)) : []);

    if (data.alreadyPaid) {
      const paid = ids(data.alreadyPaidSaleIds)
        .map((id) => paidSales.find((s) => s.id === id))
        .filter((s): s is PendingSaleLite => Boolean(s));
      if (paid.length) {
        const total = paid.reduce((a, s) => a + s.totalCents, 0);
        return {
          classification: "CLIENT_PAYMENT",
          classificationLabel: `Já está pago — ${paid.map((s) => s.numero).join(" + ")} · ${paid[0]!.clienteNome}`,
          suggestedSales: [],
          matchKind: "already_paid",
          matchedTotalCents: total,
          amountDiffCents: parsed.amountCents - total,
          employeeName: null,
          alreadyPaidSale: mapSale(paid[0]!, parsed.amountCents, "já marcada como paga (IA)"),
          aiReason,
          confidence,
        };
      }
    }

    const suggestedSales = ids(data.suggestedSaleIds)
      .map((id) => pendingSales.find((s) => s.id === id))
      .filter((s): s is PendingSaleLite => Boolean(s))
      .map((s) => mapSale(s, parsed.amountCents, "sugestão IA"));

    const matchedTotalCents = suggestedSales.reduce((a, s) => a + s.totalCents, 0);
    const isGroup = suggestedSales.length >= 2;
    const groupTol = groupAmountTolerance(parsed.amountCents, true);
    const fits = Math.abs(matchedTotalCents - parsed.amountCents) <= groupTol;
    const clienteNome = suggestedSales[0]?.clienteNome || "";

    const label =
      classification === "EMPLOYEE"
        ? `Funcionário: ${data.employeeName || payer}`
        : classification === "COMPANY_INTERNAL"
          ? "Pix interno / empresa"
          : !suggestedSales.length
            ? "IA não achou venda pendente para este Pix"
            : isGroup
              ? `IA: ${clienteNome} · ${suggestedSales.length} vendas somam ${fmtMoney(matchedTotalCents)}`
              : `IA: ${clienteNome} · ${suggestedSales[0]!.numero}`;

    return {
      classification,
      classificationLabel: label,
      suggestedSales: isGroup
        ? suggestedSales.map((s) => ({ ...s, amountDiffCents: 0, reason: "lote · sugestão IA" }))
        : suggestedSales,
      matchKind: isGroup && fits ? "grouped" : suggestedSales[0] ? "probable" : "none",
      matchedTotalCents,
      amountDiffCents: parsed.amountCents - matchedTotalCents,
      employeeName: data.employeeName ? String(data.employeeName) : null,
      aiReason,
      confidence,
    };
  } catch {
    return null;
  }
}
