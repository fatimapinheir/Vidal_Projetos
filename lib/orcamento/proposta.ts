import { semNumeroEtapa } from "./numeracao";

/**
 * As contas e os rótulos da proposta impressa, longe do React e do Excel.
 *
 * O PDF e a planilha mostram os MESMOS números em dois lugares diferentes. Se
 * cada um somasse por conta própria, uma divergência de um centavo entre o que
 * o cliente recebe em PDF e o que recebe em Excel só apareceria na reunião.
 * Aqui é onde a soma acontece, uma vez.
 */

export type ItemDaProposta = {
  id: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  preco_unitario: number;
  preco_total: number;
  etapa: string | null;
};

export type EtapaDaProposta = {
  /** Como está guardado, com o número: "01. SERVIÇOS PRELIMINARES". */
  nome: string;
  /** Só o número, para a planilha poder pô-lo em coluna própria. */
  numero: string | null;
  /** Sem o número, que é como o modelo da A2 mostra. */
  titulo: string;
  itens: ItemDaProposta[];
  total: number;
};

export const MODOS = ["resumida", "detalhada"] as const;
export type ModoProposta = (typeof MODOS)[number];

export function ehModoProposta(valor: string): valor is ModoProposta {
  return (MODOS as readonly string[]).includes(valor);
}

/**
 * Arredonda para o centavo.
 *
 * Somar 175 itens em ponto flutuante dá 1.044.279,9799999999 — o formato de
 * moeda esconde isso no PDF, mas a CÉLULA da planilha guarda o número cru, e
 * quem clicar nela vê a cauda. Pior: a soma do cliente no Excel pode fechar um
 * centavo diferente da nossa. Dinheiro se arredonda onde a conta termina.
 */
function centavos(valor: number): number {
  return Math.round(valor * 100) / 100;
}

/** "R$ 20.000,00" — o formato do modelo, com o espaço depois do cifrão. */
export function moeda(valor: number): string {
  return valor.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/** "254,00 m²", "1.009.670,74" — número sem símbolo, para célula de planilha. */
export function numero(valor: number, casas = 2): string {
  return valor.toLocaleString("pt-BR", {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

/**
 * Agrupa os itens por etapa, na ordem do roteiro da versão.
 *
 * Etapa declarada SEM item entra mesmo assim, com total zero. Some da proposta
 * resumida seria pior: o cliente compara a proposta com o cronograma e uma
 * etapa que existe num e não no outro vira pergunta. Com zero ao lado, a
 * resposta já está escrita.
 */
export function agruparProposta(
  itens: readonly ItemDaProposta[],
  etapasDeclaradas: readonly string[]
): EtapaDaProposta[] {
  const porNome = new Map<string, ItemDaProposta[]>();
  for (const etapa of etapasDeclaradas) porNome.set(etapa, []);

  for (const item of itens) {
    const chave = item.etapa || "Sem etapa";
    if (!porNome.has(chave)) porNome.set(chave, []);
    porNome.get(chave)!.push(item);
  }

  return [...porNome].map(([nome, itensDaEtapa]) => ({
    nome,
    numero: nome.match(/^\s*(\d{1,3})\.\s+/)?.[1] ?? null,
    titulo: semNumeroEtapa(nome),
    itens: itensDaEtapa,
    total: centavos(itensDaEtapa.reduce((soma, item) => soma + item.preco_total, 0)),
  }));
}

/**
 * O total da proposta.
 *
 * Soma as ETAPAS, não os itens soltos — é o mesmo número, mas garante que o
 * rodapé feche com a coluna acima dele. Somar os itens por fora deixaria a
 * conta certa e a tabela com cara de errada no dia em que um item ficasse de
 * fora do agrupamento.
 */
export function totalDaProposta(etapas: readonly EtapaDaProposta[]): number {
  return centavos(etapas.reduce((soma, etapa) => soma + etapa.total, 0));
}

/**
 * A etapa é a taxa de administração?
 *
 * Reconhecida pelo NOME, porque é só isso que existe: a etapa do orçamento é
 * uma cadeia de texto num array, sem lugar para marcar "esta é a taxa". A
 * regra é deliberadamente estreita — precisa ter "TAXA" e algo começando por
 * "ADM" — para não abocanhar uma etapa de taxa de outra coisa.
 *
 * Ignora número, acento e caixa, que é como a mesma etapa aparece escrita de
 * três jeitos entre orçamentos: "19. TAXA DE ADM", "Taxa de Administração",
 * "TAXA ADM".
 */
export function ehTaxaDeAdministracao(nome: string): boolean {
  const limpo = semNumeroEtapa(nome)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  return /\bTAXA\b/.test(limpo) && /\bADM/.test(limpo);
}

/**
 * Os três totais do rodapé.
 *
 * A taxa de administração não é obra: é o que a construtora cobra para tocar a
 * obra. Somada no mesmo número, o cliente não consegue responder "quanto custa
 * a casa?" nem "quanto estou pagando de administração?" — e são as duas
 * perguntas que ele faz. Por isso o rodapé abre em três: o que a obra custa, o
 * que a administração custa, e o que ele desembolsa.
 *
 * A etapa continua na LISTA, no lugar dela. O que muda é só o fechamento.
 *
 * Sem etapa de taxa, `taxa` é zero e `temTaxa` é falso — e aí o rodapé volta a
 * ser uma linha só. Três linhas em que duas repetem o mesmo número e a do meio
 * é zero seria pior do que a linha única que havia antes.
 */
export function totaisDaProposta(etapas: readonly EtapaDaProposta[]): {
  obra: number;
  taxa: number;
  investido: number;
  temTaxa: boolean;
} {
  const daTaxa = etapas.filter((e) => ehTaxaDeAdministracao(e.nome));
  const taxa = centavos(daTaxa.reduce((soma, e) => soma + e.total, 0));
  const investido = totalDaProposta(etapas);

  return {
    obra: centavos(investido - taxa),
    taxa,
    investido,
    temTaxa: daTaxa.length > 0,
  };
}

/**
 * "RESIDENCIAL COM 254,00 M²" — a linha "CONSTRUÇÃO" do cabeçalho.
 *
 * Omite o que falta em vez de escrever "— m²": proposta com buraco no cadastro
 * é melhor sem a linha do que com a linha pela metade.
 */
export function linhaDaConstrucao(
  tipo: string | null,
  metragem: number | null
): string | null {
  const partes = [
    tipo?.trim().toUpperCase() || null,
    metragem != null ? `${numero(metragem)} M²` : null,
  ].filter(Boolean);

  if (!partes.length) return null;
  return partes.join(" COM ");
}

/**
 * O nome do arquivo, que é o título da página.
 *
 * O PDF sai da impressão do navegador, e o navegador sugere o `document.title`
 * como nome do arquivo — mesmo caminho do RDO. Sem isso o cliente recebe
 * "obras-071a0960-...-proposta.pdf".
 */
export function tituloDaProposta(obraNome: string, modo: ModoProposta): string {
  const sufixo = modo === "detalhada" ? "Orçamento detalhado" : "Proposta";
  return `${sufixo} — ${obraNome}`;
}

/** O mesmo nome, servindo de arquivo para download da planilha. */
export function arquivoDaProposta(obraNome: string, modo: ModoProposta): string {
  const limpo = obraNome
    .normalize("NFD")
    // Tira os acentos: `Content-Disposition` só promete ASCII, e nome de
    // arquivo com acento chega truncado ou com lixo em parte dos navegadores.
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toUpperCase();
  return `${modo === "detalhada" ? "ORCAMENTO-DETALHADO" : "PROPOSTA"}-${limpo}.xlsx`;
}

/*
 * Quantas linhas cabem em cada folha da proposta resumida.
 *
 * A proposta resumida é desenhada como FOLHAS A4 de verdade, uma por página,
 * e não como um texto corrido que o navegador quebra onde quiser. O motivo é
 * o modelo da A2: cada página dele abre com a faixa escura e o nome da obra, e
 * texto corrido só repetiria a barra da tabela.
 *
 * As contas vêm da geometria da folha, em milímetros:
 *
 *   A4                             297
 *   faixa do cabeçalho             −45
 *   bloco DADOS (só na 1ª)         −30
 *   barra da tabela                −16
 *   tarja do rodapé e margens      −20
 *   bloco TOTAL + assinatura       −70  (só na última)
 *   ────────────────────────────────────
 *   linha de etapa                  16
 *
 * Daí 11 na primeira, 13 nas do meio e 9 na última. Bate com o modelo, que tem
 * 11 linhas na página 1.
 */
const LINHAS_PRIMEIRA = 11;
const LINHAS_MEIO = 13;
const LINHAS_ULTIMA = 9;

/**
 * O tamanho de cada folha, em linhas, para `n` etapas.
 *
 * Devolve `[]` para nenhuma etapa — quem chama decide o que mostrar no lugar.
 *
 * A última folha é menor porque carrega o TOTAL e a assinatura. Quando a conta
 * normal deixaria linhas demais na última, elas passam para uma folha nova em
 * vez de espremer o rodapé: proposta com a assinatura empurrada para fora da
 * página é pior do que proposta com uma página a mais.
 */
export function paginarEtapas(n: number): number[] {
  if (n <= 0) return [];

  // Cabe tudo numa folha só? Ela é primeira e última ao mesmo tempo, e aí o
  // limite é o menor dos dois.
  const soUma = Math.min(LINHAS_PRIMEIRA, LINHAS_ULTIMA);
  if (n <= soUma) return [n];

  const folhas: number[] = [Math.min(n, LINHAS_PRIMEIRA)];
  let restam = n - folhas[0];
  while (restam > 0) {
    const cabe = Math.min(restam, LINHAS_MEIO);
    folhas.push(cabe);
    restam -= cabe;
  }

  // A última folha tem de caber com o rodapé. Sobrando, o excedente vira folha
  // nova — e a conta se repete, porque a folha nova também é a última agora.
  while (folhas[folhas.length - 1] > LINHAS_ULTIMA) {
    const ultima = folhas.pop()!;
    folhas.push(LINHAS_MEIO >= ultima ? ultima - LINHAS_ULTIMA : LINHAS_MEIO);
    folhas.push(LINHAS_ULTIMA);
  }

  return folhas;
}

/** Fatia uma lista nos tamanhos que `paginarEtapas` devolveu. */
export function fatiar<T>(itens: readonly T[], tamanhos: readonly number[]): T[][] {
  const folhas: T[][] = [];
  let i = 0;
  for (const tamanho of tamanhos) {
    folhas.push(itens.slice(i, i + tamanho));
    i += tamanho;
  }
  return folhas;
}

/** A faixa (210 mm) menos a logo e as margens. */
const LARGURA_UTIL_DA_FAIXA = 150;
/** Largura média do caractere maiúsculo em Poppins Bold, em frações do corpo. */
const LARGURA_DO_CARACTERE = 0.62;

/**
 * O tamanho do nome da obra na faixa, em milímetros.
 *
 * A faixa tem 210 mm de largura e precisa caber o nome mais a logo. No modelo,
 * "RAFA & THAYS" ocupa quase toda a faixa com ~14 mm de corpo — mas nomes de
 * obra aqui chegam a "CASA THAIS E RAFA" e a "BRENA E THIAGO", e com o mesmo
 * corpo o nome atravessaria a logo.
 *
 * Degraus, e não uma conta contínua, porque o que importa é o nome CABER:
 * meio milímetro a mais ou a menos não muda nada, e degrau é previsível de
 * olhar e de testar.
 */
export function tamanhoDoTitulo(nome: string): number {
  const n = nome.trim().length;
  if (n <= 12) return 15;
  if (n <= 18) return 11;
  if (n <= 26) return 8.5;
  if (n <= 36) return 6.5;
  if (n <= 48) return 5;

  /*
   * Abaixo de 48 caracteres os degraus bastam — é a faixa em que nome de obra
   * de verdade cai. Acima disso vale a conta, que é a válvula: garante que o
   * nome caiba em UMA linha por mais absurdo que seja, em vez de deixar o
   * último degrau estourar a faixa calado.
   *
   * 150 mm é a faixa menos a logo e as margens; 0,62 é a largura média do
   * caractere maiúsculo em Poppins Bold, em frações do corpo.
   */
  return Math.min(5, LARGURA_UTIL_DA_FAIXA / (n * LARGURA_DO_CARACTERE));
}
