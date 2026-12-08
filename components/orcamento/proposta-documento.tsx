import { Poppins } from "next/font/google";
import type { DadosProposta } from "@/lib/orcamento/carregar-proposta";
import {
  fatiar,
  moeda,
  numero,
  paginarEtapas,
  tamanhoDoTitulo,
  type EtapaDaProposta,
  type ModoProposta,
} from "@/lib/orcamento/proposta";
import { BotaoImprimirProposta } from "./botao-imprimir-proposta";
import "./proposta.css";

/*
 * A fonte do modelo.
 *
 * O PDF original traz Poppins embutida — foi feito no Canva, e é a letra que o
 * cliente já associa à A2. O resto do sistema usa Geist; aqui não vale herdar,
 * porque esta folha não é tela do sistema, é documento da construtora.
 *
 * `next/font` baixa e serve a fonte do próprio domínio, então a proposta
 * imprime igual mesmo sem internet no momento da impressão.
 */
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-proposta",
  display: "swap",
});

/** "(85) 98935-2458" — o telefone como o modelo mostra no rodapé. */
function telefoneBR(valor: string | null): string | null {
  const d = (valor ?? "").replace(/\D/g, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return valor?.trim() || null;
}

/**
 * A proposta de orçamento, pronta para virar papel.
 *
 * Dois modos, o mesmo desenho. A RESUMIDA é o modelo da A2 linha por linha: uma
 * etapa por linha, o investimento de cada uma, o total. A DETALHADA abre cada
 * etapa nos itens que a compõem — mesma faixa, mesma tabela, mesma assinatura.
 *
 * A diferença de estrutura entre as duas é só de paginação, e está explicada em
 * `paginarEtapas`: a resumida é desenhada como folhas A4 fechadas, porque cada
 * página do modelo abre com a faixa; a detalhada corre, porque com 175 itens
 * uma faixa de 45 mm por página comeria um terço do documento.
 */
export function PropostaDocumento({
  dados,
  modo,
}: {
  dados: DadosProposta;
  modo: ModoProposta;
}) {
  const folhas =
    modo === "resumida"
      ? fatiar(dados.etapas, paginarEtapas(dados.etapas.length))
      : [dados.etapas];

  return (
    <div className={`proposta-wrapper ${poppins.variable}`}>
      <BotaoImprimirProposta />

      <article className="proposta">
        {folhas.map((etapasDaFolha, i) => (
          <Folha
            key={i}
            dados={dados}
            modo={modo}
            etapas={etapasDaFolha}
            primeira={i === 0}
            ultima={i === folhas.length - 1}
          />
        ))}
      </article>
    </div>
  );
}

function Folha({
  dados,
  modo,
  etapas,
  primeira,
  ultima,
}: {
  dados: DadosProposta;
  modo: ModoProposta;
  etapas: EtapaDaProposta[];
  primeira: boolean;
  ultima: boolean;
}) {
  const detalhada = modo === "detalhada";

  return (
    <section className={`proposta-folha${detalhada ? " proposta-folha--corrida" : ""}`}>
      <Faixa dados={dados} />

      <div className="proposta-corpo">
        {primeira && <Dados dados={dados} detalhada={detalhada} />}

        <table className={`proposta-tabela${detalhada ? " proposta-tabela--detalhada" : ""}`}>
          {/*
            O `<colgroup>` é quem manda na largura, nos dois modos. A largura já
            morou na regra de `.valor`, e aí valia para as quatro colunas
            numéricas da detalhada: a soma atravessava a folha e a coluna do
            total saía cortada.
          */}
          <colgroup>
            <col />
            {detalhada && <col className="col-un" />}
            {detalhada && <col className="col-qtd" />}
            {detalhada && <col className="col-unit" />}
            {detalhada ? <col className="col-total" /> : <col className="col-valor" />}
          </colgroup>
          <thead>
            <tr>
              <th>{detalhada ? "Descrição" : "Descrição das etapas e serviços"}</th>
              {detalhada && <th className="num">Un.</th>}
              {detalhada && <th className="num">Qtd.</th>}
              {detalhada && <th className="num">Preço unit.</th>}
              <th className="valor">{detalhada ? "Total" : "Investimento"}</th>
            </tr>
          </thead>
          <tbody>
            {etapas.map((etapa) =>
              detalhada ? <LinhasDaEtapa key={etapa.nome} etapa={etapa} /> : (
                <tr key={etapa.nome}>
                  <td>{etapa.titulo}</td>
                  <td className="valor">{moeda(etapa.total)}</td>
                </tr>
              )
            )}
          </tbody>
        </table>

        <div className="proposta-rodape">
          {ultima && (
            <>
              <Totais dados={dados} />
              <Assinatura dados={dados} />
            </>
          )}
        </div>
      </div>

      {/*
        A tarja do rodapé só na RESUMIDA.
        
        Lá ela é parte do modelo da A2 e cai no pé de cada folha, porque a
        resumida é desenhada como páginas A4 fechadas. Na detalhada o documento
        CORRE — são dezenas de páginas —, e a tarja para onde o texto acabar:
        no meio da última página, com meia folha em branco embaixo. Faixa de
        fechamento que não fecha nada é pior do que nenhuma.
      */}
      {!detalhada && <div className="proposta-tarja" />}
    </section>
  );
}

function Faixa({ dados }: { dados: DadosProposta }) {
  return (
    <header className="proposta-faixa">
      <div>
        <p className="proposta-rotulo">PROPOSTA</p>
        <p
          className="proposta-obra"
          style={{ fontSize: `${tamanhoDoTitulo(dados.obraNome)}mm` }}
        >
          {dados.obraNome}
        </p>
      </div>
      {dados.logoEmpresaUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={dados.logoEmpresaUrl} alt="" className="proposta-logo" />
      )}
    </header>
  );
}

function Dados({ dados, detalhada }: { dados: DadosProposta; detalhada: boolean }) {
  return (
    <div className="proposta-dados">
      <h2>DADOS</h2>
      <p>CLIENTE: {dados.cliente}</p>
      <p>ENDEREÇO: {dados.endereco}</p>
      {dados.construcao && <p>CONSTRUÇÃO: {dados.construcao}</p>}
      {/*
        A revisão aparece só na DETALHADA. Na proposta que vai ao cliente, o
        número da revisão interna não diz nada e levanta pergunta ("por que a
        terceira?"); no documento de trabalho, saber de qual versão saiu aquela
        lista é exatamente o que se precisa.
      */}
      {detalhada && dados.versaoTitulo && <p>REVISÃO: {dados.versaoTitulo}</p>}
    </div>
  );
}

function LinhasDaEtapa({ etapa }: { etapa: EtapaDaProposta }) {
  return (
    <>
      <tr className="etapa">
        <td colSpan={4}>{etapa.nome}</td>
        <td className="valor">{moeda(etapa.total)}</td>
      </tr>
      {etapa.itens.map((item) => (
        <tr className="item" key={item.id}>
          <td>{item.descricao}</td>
          <td className="num">{item.unidade}</td>
          <td className="num">{numero(item.quantidade)}</td>
          <td className="num">{moeda(item.preco_unitario)}</td>
          <td className="num">{moeda(item.preco_total)}</td>
        </tr>
      ))}
      {!etapa.itens.length && (
        <tr className="item">
          <td colSpan={5}>Nenhum item nesta etapa.</td>
        </tr>
      )}
    </>
  );
}

/**
 * O fechamento: o que a obra custa, o que a administração custa, e o que o
 * cliente desembolsa.
 *
 * Era um número só, e um número só não responde as duas perguntas que o cliente
 * faz — "quanto custa a casa?" e "quanto estou pagando de administração?". A
 * etapa da taxa continua na lista, no lugar dela; o que muda é só o rodapé.
 *
 * Sem etapa de taxa no orçamento, volta a ser uma linha. Três linhas em que
 * duas repetem o mesmo número e a do meio é zero diriam menos que uma.
 */
function Totais({ dados }: { dados: DadosProposta }) {
  const { obra, taxa, investido, temTaxa } = dados.totais;

  return (
    <div className="proposta-totais">
      {temTaxa && (
        <>
          <p className="proposta-total-linha">
            <span>Total da obra</span>
            <span>{moeda(obra)}</span>
          </p>
          <p className="proposta-total-linha">
            <span>Total da taxa de administração</span>
            <span>{moeda(taxa)}</span>
          </p>
        </>
      )}
      <p className="proposta-total">
        <span>{temTaxa ? "VALOR TOTAL INVESTIDO" : "TOTAL"}</span>
        <span>{moeda(investido)}</span>
      </p>
    </div>
  );
}

function Assinatura({ dados }: { dados: DadosProposta }) {
  const telefone = telefoneBR(dados.responsavel.telefone);

  return (
    <div className="proposta-assinatura">
      <div>
        <div className="risco" />
        {dados.assinaturaUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={dados.assinaturaUrl} alt="" />
        )}
        <p className="nome">{dados.responsavel.nome}</p>
        {/*
          O cargo é de quem assina, e por isso vem do perfil — "CEO A2
          Construtora" no caso do dono. Estava escrito "Responsável técnico"
          fixo aqui, e isso era errado duas vezes: rotulava o dono de técnico, e
          tratava como constante algo que muda de empresa para empresa.
        */}
        {dados.responsavel.cargo && <p className="cargo">{dados.responsavel.cargo}</p>}
      </div>
      <div className="proposta-contato">
        {dados.responsavel.crea && <div>CREA {dados.responsavel.crea}</div>}
        {telefone && <div>{telefone}</div>}
      </div>
    </div>
  );
}
