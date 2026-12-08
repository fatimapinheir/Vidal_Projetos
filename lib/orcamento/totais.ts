import { semNumeroEtapa } from "./numeracao";

/**
 * Os três totais do orçamento: obra, taxa de administração e investido.
 *
 * Mora fora da proposta porque não é dela: a mesma separação aparece no
 * cabeçalho do orçamento na tela e no rodapé do documento assinado, e são
 * números que NÃO podem divergir. Se cada lado somasse por conta própria, a
 * tela diria R$ 909.170,83 de obra e o PDF diria outro valor, e a descoberta
 * seria na reunião com o cliente.
 *
 * A taxa de administração não é obra — é o que a construtora cobra para tocar
 * a obra. Somada no mesmo número, some: o cliente não consegue responder
 * "quanto custa a casa?" nem "quanto estou pagando de administração?", que são
 * as duas perguntas que ele faz.
 */

export type Totais = {
  /** Tudo menos a taxa de administração. */
  obra: number;
  /** Só a taxa de administração. Zero quando o orçamento não tem a etapa. */
  taxa: number;
  /** O que o cliente desembolsa: obra + taxa. */
  investido: number;
  /** Há etapa de taxa? Decide se vale separar na tela. */
  temTaxa: boolean;
};

/**
 * Arredonda para o centavo.
 *
 * Somar 175 itens em ponto flutuante dá 1.044.279,9799999999 — o formato de
 * moeda esconde isso no PDF, mas a CÉLULA da planilha guarda o número cru, e
 * quem clicar nela vê a cauda. Pior: a soma do cliente no Excel pode fechar um
 * centavo diferente da nossa. Dinheiro se arredonda onde a conta termina.
 */
export function centavos(valor: number): number {
  return Math.round(valor * 100) / 100;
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
export function ehTaxaDeAdministracao(nome: string | null | undefined): boolean {
  if (!nome) return false;
  const limpo = semNumeroEtapa(nome)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  return /\bTAXA\b/.test(limpo) && /\bADM/.test(limpo);
}

/**
 * Separa qualquer lista de linhas com etapa e valor.
 *
 * Serve tanto para ETAPAS já somadas (a proposta) quanto para ITENS soltos (o
 * painel da tela), porque as duas respondem a mesma pergunta e a resposta tem
 * de ser a mesma.
 *
 * O total da obra sai de uma SUBTRAÇÃO, e não de somar as linhas que sobraram.
 * É o que garante que os três fechem entre si mesmo se alguma linha escapar do
 * agrupamento — num documento assinado, três números que não somam é pior do
 * que um número só.
 */
export function totaisDe(
  linhas: readonly { etapa: string | null; valor: number }[]
): Totais {
  const daTaxa = linhas.filter((l) => ehTaxaDeAdministracao(l.etapa));
  const taxa = centavos(daTaxa.reduce((soma, l) => soma + l.valor, 0));
  const investido = centavos(linhas.reduce((soma, l) => soma + l.valor, 0));

  return { obra: centavos(investido - taxa), taxa, investido, temTaxa: daTaxa.length > 0 };
}

/** Os três totais a partir dos ITENS do orçamento — o painel da tela. */
export function totaisDosItens(
  itens: readonly { etapa: string | null; preco_total: number }[]
): Totais {
  return totaisDe(itens.map((i) => ({ etapa: i.etapa, valor: i.preco_total })));
}
