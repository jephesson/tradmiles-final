/** Mensagem de cobrança enviada ao cliente após emitir a passagem. */

function fmtInt(n: number) {
  return new Intl.NumberFormat("pt-BR").format(Math.max(0, Math.floor(Number(n) || 0)));
}

function fmtMoneyBR(cents: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format((Number(cents) || 0) / 100);
}

function toBRDate(iso: string) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(iso);
  if (!Number.isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  return iso;
}

function cap1(s?: string | null) {
  const v = (s || "").trim();
  if (!v) return "";
  return v.charAt(0).toUpperCase() + v.slice(1);
}

export type ClientChargeMessageInput = {
  dateISO: string;
  vendedorNome?: string | null;
  clienteNome?: string | null;
  program: string;
  pointsTotal: number;
  passengers: number;
  milheiroCents: number;
  pointsValueCents: number;
  embarqueFeeCents: number;
  totalCents: number;
  feeCardLabel?: string | null;
  locator?: string | null;
  /** Link do PDF da passagem (já no formato curto, se houver). */
  pdfUrl?: string | null;
};

export function buildClientChargeMessage(args: ClientChargeMessageInput): string {
  const lines: string[] = [];

  lines.push("Parabéns — sua passagem foi emitida com sucesso!");
  lines.push("");
  lines.push("Resumo da emissão:");
  lines.push("");

  lines.push(`📅 Data da emissão: ${toBRDate(args.dateISO)}`);

  if (args.vendedorNome) lines.push(`👤 Vendedor(a): ${cap1(args.vendedorNome)}`);
  if (args.clienteNome) lines.push(`🧾 Cliente: ${args.clienteNome}`);

  lines.push(`✈️ Programa: ${args.program}`);
  lines.push(`🎯 Pontos: ${fmtInt(args.pointsTotal)}`);
  lines.push(`👥 Passageiros (PAX): ${fmtInt(args.passengers)}`);
  lines.push(`💸 Milheiro: ${fmtMoneyBR(args.milheiroCents)}`);
  lines.push(`🧮 Valor dos pontos: ${fmtMoneyBR(args.pointsValueCents)}`);
  lines.push(`🛄 Taxa de embarque: ${fmtMoneyBR(args.embarqueFeeCents)}`);
  lines.push(`💰 Total: ${fmtMoneyBR(args.totalCents)}`);
  lines.push(`💳 Cartão usado: ${args.feeCardLabel?.trim() || "—"}`);

  if (args.locator?.trim()) lines.push(`🔎 Localizador: ${args.locator.trim()}`);

  lines.push("");
  lines.push("Pagamento");
  lines.push("Pix: 63817773000185 (CNPJ)");
  lines.push("Nome: Vias Aereas");
  lines.push("Banco: Inter");
  lines.push(`Valor a pagar: ${fmtMoneyBR(args.totalCents)}`);
  lines.push("");
  lines.push("⚠️ Antes de viajar");
  lines.push(
    "Confira datas, horários e os dados dos passageiros. Em caso de divergência, avise em até 24 horas após a emissão. Depois desse prazo, ajustes podem gerar taxa administrativa de R$ 30,00."
  );

  const program = String(args.program || "").toUpperCase();
  if (program === "LATAM" || program === "SMILES") {
    const perCpfCents = program === "LATAM" ? 15_000 : 10_000;
    const pax = Math.max(0, Math.floor(Number(args.passengers) || 0));
    const totalCancelCents = perCpfCents * pax;
    const prog = program === "LATAM" ? "LATAM" : "Smiles";
    lines.push("");
    lines.push(`🎫 Cancelamento da passagem (${prog})`);
    lines.push(
      program === "LATAM"
        ? `Em caso de cancelamento, a taxa é de ${fmtMoneyBR(perCpfCents)} por CPF (por passageiro) na LATAM.`
        : `Em caso de cancelamento, a taxa é de ${fmtMoneyBR(perCpfCents)} por CPF (por passageiro) na Smiles.`
    );
    if (pax > 0) {
      lines.push(
        `Nesta emissão: ${fmtInt(pax)} ${pax === 1 ? "passageiro" : "passageiros"} → total estimado da taxa em cancelamento: ${fmtMoneyBR(totalCancelCents)}.`
      );
    } else {
      lines.push(
        `Total estimado da taxa em cancelamento: ${fmtMoneyBR(totalCancelCents)} (conferir número de passageiros na reserva).`
      );
    }
  }

  lines.push("");
  lines.push(
    "📌 Atenção: emissões com menos de 24 horas de antecedência ou com voo em até 7 dias podem estar sujeitas a taxas adicionais (Resolução ANAC nº 400)."
  );
  lines.push("");
  lines.push("Qualquer dúvida, fale conosco. Boa viagem! ✈️");

  const pdf = String(args.pdfUrl || "").trim();
  if (pdf) {
    lines.push("");
    lines.push("📄 PDF da passagem:");
    lines.push(pdf);
  }

  return lines.join("\n");
}

export type PendingTelegramChargeLine = {
  locator?: string | null;
  numero: string;
  program: string;
  passengers: number;
  amountCents: number;
  isCancelFine?: boolean;
  clienteNome?: string | null;
  firstPassengerLastName?: string | null;
  /** Data da venda (ISO): a mensagem agrupa por dia. */
  date?: string | null;
};

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Chave do dia (AAAA-MM-DD, horário de Recife) e rótulo "02/12 (terça)". */
function pendingDay(iso: string | null | undefined) {
  const d = iso ? new Date(iso) : null;
  if (!d || !Number.isFinite(d.getTime())) return { key: "9999-99-99", label: "Sem data" };
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Recife",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  const [y, m, day] = parts.split("-");
  const wd = WEEKDAYS[new Date(Date.UTC(Number(y), Number(m) - 1, Number(day))).getUTCDay()];
  return { key: parts, label: `${day}/${m} (${wd})` };
}

function briefPendingDesc(line: PendingTelegramChargeLine, withCliente: boolean) {
  const bits: string[] = [];
  if (line.isCancelFine) bits.push("multa CPF");
  const program = String(line.program || "").trim();
  if (program) bits.push(program);
  const pax = Math.max(0, Math.floor(Number(line.passengers) || 0));
  if (pax > 0) bits.push(`${fmtInt(pax)} pax`);
  const last = String(line.firstPassengerLastName || "").trim();
  if (last && !line.isCancelFine) bits.push(last.toUpperCase());
  if (withCliente) {
    const cliente = String(line.clienteNome || "").trim();
    if (cliente) bits.push(cliente);
  }
  return bits.join(", ");
}

/** Lista curta para Telegram: localizador, valor e total das pendências. */
export function buildPendingTelegramChargeMessage(args: {
  lines: PendingTelegramChargeLine[];
  clienteNome?: string | null;
}): string {
  const items = (args.lines || []).filter((line) => Math.max(0, Math.floor(Number(line.amountCents) || 0)) > 0);
  const headerCliente = String(args.clienteNome || "").trim();
  const uniqueClients = new Set(
    items.map((line) => String(line.clienteNome || "").trim()).filter(Boolean)
  );
  const withCliente = !headerCliente && uniqueClients.size > 1;

  const out: string[] = [];
  out.push(headerCliente ? `Cobrança pendente — ${headerCliente}` : "Cobrança pendente");
  out.push("");

  // Agrupa por dia da venda, do mais antigo para o mais novo, com o subtotal de cada dia.
  const groups = new Map<string, { label: string; lines: PendingTelegramChargeLine[] }>();
  for (const line of items) {
    const day = pendingDay(line.date);
    const g = groups.get(day.key) || { label: day.label, lines: [] };
    g.lines.push(line);
    groups.set(day.key, g);
  }
  const ordered = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const multiDay = ordered.length > 1;

  let total = 0;
  ordered.forEach(([, g], idx) => {
    const dayTotal = g.lines.reduce((a, l) => a + Math.max(0, Math.floor(Number(l.amountCents) || 0)), 0);
    total += dayTotal;
    if (idx > 0) out.push("");
    out.push(
      multiDay
        ? `📅 ${g.label} — ${fmtMoneyBR(dayTotal)}`
        : `📅 ${g.label}`
    );
    for (const line of g.lines) {
      const amount = Math.max(0, Math.floor(Number(line.amountCents) || 0));
      const loc = String(line.locator || "").trim().toUpperCase() || String(line.numero || "").trim();
      const desc = briefPendingDesc(line, withCliente);
      out.push(desc ? `${loc} — ${desc} — ${fmtMoneyBR(amount)}` : `${loc} — ${fmtMoneyBR(amount)}`);
    }
  });

  out.push("");
  out.push(`Total: ${fmtMoneyBR(total)}`);
  out.push("");
  out.push("Pix: 63817773000185 (CNPJ)");
  out.push("Nome: Vias Aereas");
  out.push("Banco: Inter");

  return out.join("\n");
}

/** Monta a mensagem a partir de uma linha de venda do painel. */
export function buildClientChargeMessageFromSale(sale: {
  date: string;
  program: string;
  points: number;
  passengers: number;
  milheiroCents: number;
  pointsValueCents?: number | null;
  embarqueFeeCents?: number | null;
  totalCents: number;
  feeCardLabel?: string | null;
  locator?: string | null;
  pdfUrl?: string | null;
  cliente?: { nome?: string | null } | null;
  seller?: { name?: string | null } | null;
}): string {
  const points = Math.max(0, Math.floor(Number(sale.points) || 0));
  const milheiroCents = Math.max(0, Math.floor(Number(sale.milheiroCents) || 0));
  let pointsValueCents = Math.max(0, Math.floor(Number(sale.pointsValueCents) || 0));
  if (pointsValueCents <= 0 && points > 0 && milheiroCents > 0) {
    pointsValueCents = Math.round((points / 1000) * milheiroCents);
  }

  return buildClientChargeMessage({
    dateISO: sale.date,
    vendedorNome: sale.seller?.name || null,
    clienteNome: sale.cliente?.nome || null,
    program: sale.program,
    pointsTotal: points,
    passengers: Math.max(0, Math.floor(Number(sale.passengers) || 0)),
    milheiroCents,
    pointsValueCents,
    embarqueFeeCents: Math.max(0, Math.floor(Number(sale.embarqueFeeCents) || 0)),
    totalCents: Math.max(0, Math.floor(Number(sale.totalCents) || 0)),
    feeCardLabel: sale.feeCardLabel || "—",
    locator: sale.locator || null,
    pdfUrl: sale.pdfUrl || null,
  });
}
