import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Política de Privacidade",
  description: "Como a Vias Aéreas trata os dados de quem fala com a empresa pelo WhatsApp e pelo TradeMiles.",
};

const UPDATED_AT = "5 de dezembro de 2026";
const WHATSAPP = "(53) 99976-0707";
const WHATSAPP_LINK = "https://wa.me/5553999760707";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <div className="space-y-3 text-[15px] leading-7 text-slate-700">{children}</div>
    </section>
  );
}

/** Página pública exigida pela Meta para publicar o app do WhatsApp oficial. */
export default function PrivacidadePage() {
  return (
    <main className="min-h-dvh bg-slate-50 px-5 py-12">
      <article className="mx-auto max-w-2xl space-y-10">
        <header className="space-y-2">
          <p className="text-sm font-medium text-sky-800">Vias Aéreas · TradeMiles</p>
          <h1 className="text-3xl font-bold text-slate-900">Política de Privacidade</h1>
          <p className="text-sm text-slate-500">Atualizada em {UPDATED_AT}</p>
        </header>

        <Section title="Quem somos">
          <p>
            A Vias Aéreas (Grupo Vias Aéreas LTDA, CNPJ 63.817.773/0001-85) trabalha com compra e venda de milhas e emissão de passagens. O TradeMiles é o sistema
            interno que a equipe usa para organizar esse trabalho, inclusive as conversas pelo WhatsApp oficial da
            empresa, no número {WHATSAPP}.
          </p>
        </Section>

        <Section title="Quais dados usamos">
          <ul className="list-disc space-y-2 pl-5">
            <li>Nome e número de telefone de quem fala com a empresa pelo WhatsApp.</li>
            <li>O conteúdo das mensagens, fotos, áudios e documentos enviados na conversa.</li>
            <li>
              Para quem vende milhas para a empresa (cedentes): os dados de cadastro, os dados do PIX e os
              comprovantes dos pagamentos feitos a essa pessoa.
            </li>
          </ul>
        </Section>

        <Section title="Para que usamos">
          <ul className="list-disc space-y-2 pl-5">
            <li>Responder às mensagens e atender quem fala com a empresa.</li>
            <li>Enviar o comprovante de cada PIX pago a um cedente.</li>
            <li>Cumprir obrigações legais, fiscais e contábeis.</li>
          </ul>
          <p>Não vendemos dados e não os usamos para publicidade.</p>
        </Section>

        <Section title="Com quem compartilhamos">
          <p>
            As mensagens passam pela Meta (WhatsApp Business Platform), que entrega as mensagens entre a empresa e o
            contato. Os dados ficam guardados em servidores contratados pela Vias Aéreas para rodar o TradeMiles. Só a
            equipe da Vias Aéreas tem acesso às conversas, e cada mensagem enviada registra qual pessoa da equipe a
            escreveu.
          </p>
          <p>Também compartilhamos dados quando a lei ou uma autoridade competente exigir.</p>
        </Section>

        <Section title="Por quanto tempo guardamos">
          <p>
            Guardamos as conversas e os comprovantes enquanto houver relação com a pessoa e pelo prazo que a lei exigir
            para registros fiscais e contábeis. Fotos, áudios e documentos recebidos pelo WhatsApp ficam disponíveis na
            Meta por cerca de 30 dias.
          </p>
        </Section>

        <Section title="Seus direitos">
          <p>
            Pela Lei Geral de Proteção de Dados (LGPD), você pode pedir para ver, corrigir ou apagar seus dados, ou
            saber com quem eles foram compartilhados. Dados que a lei nos obriga a guardar só são apagados quando o
            prazo legal terminar.
          </p>
        </Section>

        <Section title="Como apagar seus dados ou falar conosco">
          <p>
            Mande uma mensagem para o WhatsApp da empresa,{" "}
            <a href={WHATSAPP_LINK} className="font-medium text-sky-800 underline underline-offset-2">
              {WHATSAPP}
            </a>
            , pedindo a exclusão. Respondemos em até 15 dias e confirmamos quando os dados forem apagados.
          </p>
        </Section>
      </article>
    </main>
  );
}
