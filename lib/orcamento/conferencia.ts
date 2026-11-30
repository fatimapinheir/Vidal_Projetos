/**
 * As duas regras da conferência "já conferi", longe do React.
 *
 * Ficam aqui, e não no componente, porque são a parte que pode estar errada sem
 * que a tela PAREÇA errada — uma etapa vazia que nasce verde não quebra nada,
 * só mente. Em arquivo puro, elas são testáveis.
 *
 * O resto da conferência está em `components/orcamento/conferencia.tsx`.
 */

import { semNumeroEtapa } from "./numeracao";

/**
 * A chave da etapa é o nome SEM o número.
 *
 * Porque o número muda: renumerar move "11. FORRO" para "08. FORRO", e uma
 * chave com número perderia a marcação exatamente no momento em que a pessoa
 * está mexendo no roteiro. Serve só para etapa VAZIA — tendo item, quem manda
 * são os itens, cujos ids não mudam nunca.
 */
export function chaveDaEtapa(etapa: string) {
  return `etapa:${semNumeroEtapa(etapa)}`;
}

/**
 * A etapa conta como conferida?
 *
 * Tendo itens, quem manda são eles: a etapa está conferida quando todos estão.
 * É o que faz a marcação sobreviver a mexer no roteiro — mover e renumerar não
 * encostam em id de item.
 *
 * VAZIA, não há o que derivar, e aí vale a marca da própria etapa. Sem este
 * caso a etapa recém-criada nasceria conferida — todos os seus zero itens
 * estão —, e a faixa apareceria verde dizendo que foi revisado justamente o que
 * ainda não tem nada dentro.
 */
export function etapaConferida(
  marcados: ReadonlySet<string>,
  etapa: string,
  idsDosItens: readonly string[]
): boolean {
  return idsDosItens.length
    ? idsDosItens.every((id) => marcados.has(id))
    : marcados.has(chaveDaEtapa(etapa));
}
