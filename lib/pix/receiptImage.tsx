import { ImageResponse } from "next/og";
import type { CedenteCommissionReceipt } from "@/lib/pix/cedenteCommissionReceipt";

const NAVY = "#0b3a8c";
const ORANGE = "#f97316";

function fmtMoney(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtWhen(d: Date | null | undefined) {
  if (!d) return "—";
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Recife",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mask(v: string) {
  const k = String(v || "").trim();
  if (k.length <= 4) return k;
  return `•••${k.slice(-4)}`;
}

/** Logo da empresa como data URL (o arquivo do site é JPEG apesar do nome .png: o tipo vem do conteúdo). */
export async function loadReceiptLogo(req: Request) {
  try {
    const res = await fetch(new URL("/vias-aereas-logo.png", req.url), { cache: "force-cache" });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const mime = buf[0] === 0xff && buf[1] === 0xd8 ? "image/jpeg" : "image/png";
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/** Desenha o comprovante de PIX da comissão (PNG 1080×1500) com a logo da Vias Aéreas. */
export function renderCommissionReceiptImage(row: CedenteCommissionReceipt, logo: string | null) {
  const paid = row.status === "PAID" || row.pix?.status === "PAID";
  const pixKey = row.pix?.pixKey || row.cedente.chavePix;
  const pixTipo = row.pix?.pixTipo || row.cedente.pixTipo;
  const cpfDigits = row.cedente.cpf.replace(/\D/g, "");
  const pixKeyIsCpf = pixKey.replace(/\D/g, "") === cpfDigits;

  const lines: Array<[string, string]> = [
    ["Recebedor", row.cedente.nomeCompleto],
    ["CPF", mask(cpfDigits)],
    ...(pixKeyIsCpf ? [] : ([[`Chave PIX (${String(pixTipo || "").toLowerCase()})`, mask(pixKey)]] as Array<[string, string]>)),
    ["Motivo", row.note?.trim() || "Comissão pela cessão de pontos"],
    ["Data", fmtWhen(row.paidAt || row.generatedAt)],
    ["Pagador", "Grupo Vias Aéreas LTDA"],
    ["CNPJ", "63.817.773/0001-85"],
    ...(row.pix?.endToEnd ? ([["ID da transação", row.pix.endToEnd]] as Array<[string, string]>) : []),
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#f1f5f9",
          padding: 48,
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            background: "#ffffff",
            borderRadius: 36,
            overflow: "hidden",
            boxShadow: "0 10px 40px rgba(15,23,42,0.12)",
          }}
        >
          <div style={{ display: "flex", height: 14, background: `linear-gradient(90deg, ${NAVY}, ${ORANGE})` }} />

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "36px 56px 8px" }}>
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} width={260} height={260} alt="" style={{ objectFit: "contain" }} />
            ) : (
              <div style={{ display: "flex", fontSize: 56, fontWeight: 800, color: NAVY }}>VIAS AÉREAS</div>
            )}
            <div
              style={{
                display: "flex",
                marginTop: 8,
                fontSize: 30,
                fontWeight: 700,
                letterSpacing: 4,
                color: "#64748b",
                textTransform: "uppercase",
              }}
            >
              Comprovante de PIX
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "20px 56px 28px" }}>
            <div style={{ display: "flex", fontSize: 96, fontWeight: 800, color: "#0f172a", letterSpacing: -2 }}>
              {fmtMoney(row.amountCents)}
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 14,
                padding: "10px 28px",
                borderRadius: 999,
                fontSize: 30,
                fontWeight: 700,
                color: paid ? "#047857" : "#b45309",
                background: paid ? "#d1fae5" : "#fef3c7",
              }}
            >
              {paid ? "Pagamento aprovado" : "Pagamento em aprovação (até 2h)"}
            </div>
          </div>

          <div style={{ display: "flex", margin: "0 56px", borderTop: "3px dashed #e2e8f0" }} />

          <div style={{ display: "flex", flexDirection: "column", padding: "16px 56px", flex: 1 }}>
            {lines.map(([label, value]) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  padding: "18px 0",
                  borderBottom: "2px solid #f1f5f9",
                  gap: 24,
                }}
              >
                <div style={{ display: "flex", fontSize: 28, color: "#64748b", flexShrink: 0 }}>{label}</div>
                <div
                  style={{
                    display: "flex",
                    fontSize: label === "ID da transação" ? 22 : 30,
                    fontWeight: 600,
                    color: "#0f172a",
                    textAlign: "right",
                    maxWidth: 620,
                    justifyContent: "flex-end",
                  }}
                >
                  {value}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "center",
              padding: "22px 56px 30px",
              fontSize: 24,
              color: "#94a3b8",
            }}
          >
            Vias Aéreas · Conectando destinos, realizando sonhos
          </div>
        </div>
      </div>
    ),
    { width: 1080, height: 1500 }
  );

}
