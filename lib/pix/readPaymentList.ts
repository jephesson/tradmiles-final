import { AI_MODEL_VISION, openaiChatFetch } from "@/lib/ai/openaiChat";

/**
 * Lista de pagamento que o cliente manda (texto do WhatsApp ou print do sistema dele):
 * o que importa são os localizadores. Texto: regex. Print: OpenAI lê a imagem.
 */

const STOP = new Set([
  "LATAM", "SMILES", "LIVELO", "ESFERA", "IBERIA", "PAGAMENTO", "VENDA", "TOTAL", "TAXA", "STATUS",
  "PENDENTE", "MILHAS", "EMITIDA", "PEDIDO", "OBSERV", "PROMOC", "BRASIL",
]);

/** Candidatos a localizador (6 letras/números, com pelo menos 4 letras) num texto. */
export function locatorsFromText(text: string): string[] {
  const out = new Set<string>();
  for (const m of String(text || "").toUpperCase().matchAll(/\b([A-Z0-9]{6})\b/g)) {
    const code = m[1]!;
    if (STOP.has(code)) continue;
    if ((code.match(/[A-Z]/g) || []).length < 4) continue;
    out.add(code);
  }
  return [...out];
}

export async function locatorsFromImage(dataUrl: string): Promise<string[] | null> {
  const apiKey = process.env.OPENAI_API_KEY || process.env.DOCUMENT_AI_API_KEY || "";
  if (!apiKey || !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(dataUrl)) return null;
  const model = process.env.OPENAI_VISION_MODEL || AI_MODEL_VISION;
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");

  const res = await openaiChatFetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'Você lê prints de listas de pagamento de passagens aéreas. Responda só JSON: {"itens":[{"localizador":"ABCDEF","valor":"R$ 123,45"}]}. ' +
            "Localizador é o código de reserva de 6 letras/números (coluna Localizador). Copie exatamente cada um que aparece, sem inventar. " +
            "Não use número do pedido, CPF nem nome como localizador.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: "Liste os localizadores e valores deste print." },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  try {
    const data = JSON.parse(String(json?.choices?.[0]?.message?.content || "{}"));
    const itens = Array.isArray(data?.itens) ? data.itens : [];
    return locatorsFromText(itens.map((i: { localizador?: unknown }) => String(i?.localizador || "")).join(" "));
  } catch {
    return null;
  }
}
