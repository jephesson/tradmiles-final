export type ParsedPixEmail = {
  bank: "INTER" | "NUBANK" | "OTHER";
  direction: "IN" | "OUT";
  amountCents: number;
  payerName: string | null;
  payeeAccount: string | null;
  confidence: "high" | "medium" | "low";
  source: "regex" | "openai";
};

export type PixClassification =
  | "CLIENT_PAYMENT"
  | "EMPLOYEE"
  | "COMPANY_INTERNAL"
  | "UNKNOWN";

export type PixMatchSale = {
  saleId: string;
  numero: string;
  locator: string | null;
  totalCents: number;
  clienteId: string;
  clienteNome: string;
  date: string;
  program: string;
  amountDiffCents: number;
  reason: string;
};

export type PixMatchResult = {
  classification: PixClassification;
  classificationLabel: string;
  suggestedSales: PixMatchSale[];
  matchKind:
    | "exact"
    | "close_amount"
    | "grouped"
    | "learned"
    | "name_only"
    | "amount_only"
    | "probable"
    | "already_paid"
    | "none";
  matchedTotalCents: number;
  amountDiffCents: number;
  employeeName: string | null;
  /** Mais de uma combinação de vendas dá o valor do Pix: não pré-marcar nenhuma. */
  ambiguous?: boolean;
  alreadyPaidSale?: PixMatchSale | null;
  /** Explicação curta da IA (quando ela foi consultada). */
  aiReason?: string | null;
  /** Confiança da sugestão (regra ou IA). */
  confidence?: "alta" | "media" | "baixa" | null;
};

export type PixAlertRow = {
  id: string;
  subject: string;
  snippet: string;
  date: string | null;
  parsed: ParsedPixEmail | null;
  match: PixMatchResult;
};
