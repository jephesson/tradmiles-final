import { AI_MODEL_FAST, AI_MODEL_VISION, openaiChatFetch } from "@/lib/ai/openaiChat";

/** Dados da venda lidos da ordem de emissão (texto e/ou print do Telegram). Campo que não achou vem null. */
export type TelegramSaleData = {
  program: "LATAM" | "SMILES" | "LIVELO" | "ESFERA" | "IBERIA" | null;
  trip: "IDA" | "IDA_VOLTA" | null;
  /** Milhas da ida e da volta, como vieram (ver milesKind). */
  idaMiles: number | null;
  voltaMiles: number | null;
  /** TOTAL = já é o total da emissão; POR_PAX = por passageiro (adulto/criança; bebê não conta). */
  milesKind: "TOTAL" | "POR_PAX" | null;
  /** Milheiro negociado em centavos (R$ 28,00/mil → 2800). */
  milheiroCents: number | null;
  /** Taxa de embarque informada na ordem, em centavos. */
  embarqueFeeCents: number | null;
  adt: number | null;
  chd: number | null;
  inf: number | null;
  /** Uma frase curta explicando de onde veio cada número (para conferir). */
  note: string | null;
};

const SYSTEM = `Você lê a ordem de emissão de passagem que a equipe recebe no Telegram (texto e/ou prints) e tira os dados da VENDA.
Responda SOMENTE JSON:
{
  "program": "LATAM"|"SMILES"|"LIVELO"|"ESFERA"|"IBERIA"|null,
  "trip": "IDA"|"IDA_VOLTA"|null,
  "idaMiles": number|null,
  "voltaMiles": number|null,
  "milesKind": "TOTAL"|"POR_PAX"|null,
  "milheiro": number|null,
  "embarqueFee": number|null,
  "adt": number|null, "chd": number|null, "inf": number|null,
  "note": string
}
Regras:
- program: LATAM Pass = LATAM; Smiles/GOL = SMILES; Iberia/Avios = IBERIA. Se não estiver claro, null.
- trip: "somente ida"/"só ida" = IDA; "ida e volta"/há trecho de volta = IDA_VOLTA.
- Milhas: escreva o número inteiro (13.388 → 13388).
  * No PRINT do site/app da LATAM (card de busca, "milhas + BRL", "Combine suas milhas"), o valor é POR PASSAGEIRO → milesKind "POR_PAX".
  * No TEXTO da ordem ("LATAM - 13.388 milhas"), se disser "por pax", "por passageiro", "cada" → POR_PAX; se disser "total" ou não disser nada → TOTAL.
  * Se houver print e texto com números diferentes, prefira o do texto e diga no note.
  * Ida e volta com valores separados: idaMiles e voltaMiles. Um valor só para ida e volta: coloque em idaMiles e voltaMiles null.
  * Se não achar milhas, idaMiles e voltaMiles null (não invente).
- milheiro: valor negociado em reais por mil ("negociado R$ 28,00/mil" → 28). Não confunda com taxa. Se não houver, null.
- embarqueFee: "Tx de embarque: R$ 47,70" → 47.7 (total informado). Se não houver, null.
- Passageiros: conte pelos "Tipo: ADT/CHD/INF" ou pelas datas de nascimento na data do voo (bebê < 2, criança 2–11, adulto 12+).
  Se só houver o número de passageiros do print (ex. "2 adultos"), use-o. Se não der para saber, null.
- Ignore comprovantes de Pix, recibos, links e conversas que não são a ordem.
- note: uma frase curta em português dizendo de onde tirou as milhas (texto ou print) e se é total ou por passageiro.`;

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function count(v: unknown): number | null {
  const n = num(v);
  if (n === null) return null;
  const k = Math.trunc(n);
  return k >= 0 && k <= 9 ? k : null;
}

function miles(v: unknown): number | null {
  const n = num(v);
  if (n === null) return null;
  const k = Math.round(n);
  return k >= 1000 && k <= 2_000_000 ? k : null;
}

function cents(v: unknown, min: number, max: number): number | null {
  const n = num(v);
  if (n === null) return null;
  const c = Math.round(n * 100);
  return c >= min && c <= max ? c : null;
}

export async function parseSaleFromEmission(args: {
  text: string;
  images?: { mimeType: string; base64: string }[];
}): Promise<TelegramSaleData | null> {
  const apiKey = process.env.OPENAI_API_KEY || process.env.DOCUMENT_AI_API_KEY || "";
  if (!apiKey) return null;
  const text = String(args.text || "").trim();
  const images = (args.images || []).slice(0, 6);
  if (!text && !images.length) return null;

  const model = images.length
    ? process.env.DOCUMENT_AI_MODEL || process.env.OPENAI_DOCUMENT_MODEL || AI_MODEL_VISION
    : process.env.OPENAI_PASSENGER_MODEL || process.env.OPENAI_DOCUMENT_MODEL || AI_MODEL_FAST;
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");

  const userContent: unknown[] = [
    { type: "text", text: `Mensagens do Telegram:\n${text.slice(0, 12000) || "(só imagens)"}` },
    ...images.map((img) => ({
      type: "image_url",
      image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
    })),
  ];

  const res = await openaiChatFetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: images.length ? userContent : String((userContent[0] as { text: string }).text) },
      ],
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) return null;
  try {
    const d = JSON.parse(String(json?.choices?.[0]?.message?.content || "{}"));
    const program = ["LATAM", "SMILES", "LIVELO", "ESFERA", "IBERIA"].includes(d.program) ? d.program : null;
    const trip = d.trip === "IDA" || d.trip === "IDA_VOLTA" ? d.trip : null;
    const idaMiles = miles(d.idaMiles);
    const voltaMiles = miles(d.voltaMiles);
    return {
      program,
      trip: trip || (voltaMiles ? "IDA_VOLTA" : null),
      idaMiles,
      voltaMiles,
      milesKind: d.milesKind === "POR_PAX" || d.milesKind === "TOTAL" ? d.milesKind : idaMiles ? "TOTAL" : null,
      milheiroCents: cents(d.milheiro, 500, 10000),
      embarqueFeeCents: cents(d.embarqueFee, 0, 5_000_000),
      adt: count(d.adt),
      chd: count(d.chd),
      inf: count(d.inf),
      note: d.note ? String(d.note).slice(0, 300) : null,
    };
  } catch {
    return null;
  }
}
