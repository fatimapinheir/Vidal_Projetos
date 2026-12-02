/**
 * O número da etapa do orçamento — "09." — é mantido pelo sistema, não digitado.
 *
 * Ele vive DENTRO do nome ("09. IMPERMEABILIZAÇÃO"), e isso é escolha, não
 * descuido. A alternativa — guardar o nome pelado e desenhar o número pela
 * posição — é estruturalmente melhor e foi descartada porque esse nome é
 * CHAVE: `compras.orcamento_etapa` e `cotacoes.orcamento_etapa` guardam o
 * texto, e é por ele que o quadro "Orçado × comprado" liga gasto a orçamento.
 * Tirar o número do nome obrigaria a reescrever quatro colunas de uma vez e
 * apagaria o número de uma dúzia de telas que mostram a etapa sem conhecer a
 * ordem do orçamento. É a mesma escolha, pelos mesmos motivos, que
 * `lib/cronograma/numeracao.ts` documenta para o "3.4" da tarefa.
 *
 * Quem reescreve o prefixo quando a posição muda é a função
 * `renumerar_etapas_orcamento` no banco (0087), porque as etapas e os itens
 * precisam mudar juntos numa transação só. Este arquivo é o mesmo cálculo em
 * TypeScript, para a tela poder mostrar o número antes de salvar e para a
 * conferência de nome repetido comparar o que importa.
 */

/** Dois dígitos até 99, e aí cresce: "100. ". */
function dois(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * O nome sem o prefixo numérico. "09. FORRO" vira "FORRO".
 *
 * Exige ponto SEGUIDO DE ESPAÇO, e os dois casos que isso protege são reais:
 * "1.2 SUBSOLO" guarda o ponto como separador de nível, não como fim do
 * número, e "2 QUARTOS" não tem ponto nenhum. Nos dois o nome volta inteiro.
 *
 * Tem de ser idêntico ao `orcamento_etapa_sem_numero` do banco — se os dois
 * discordarem, a tela mostra um nome e o banco guarda outro.
 */
export function semNumeroEtapa(nome: string): string {
  return nome.replace(/^\s*\d{1,3}\.\s+/, "").trim();
}

/** O número sozinho, para quando a tela precisa dele separado do texto. */
export function numeroDaEtapa(nome: string): string | null {
  const achado = nome.match(/^\s*(\d{1,3})\.\s+/);
  return achado ? achado[1] : null;
}

/**
 * O nome com o número da posição na frente. `posicao` é 1 para a primeira.
 *
 * O prefixo antigo sai antes — senão renumerar duas vezes empilharia
 * "01. 09. FORRO".
 */
export function comNumeroEtapa(nome: string, posicao: number): string {
  const base = semNumeroEtapa(nome);
  // Etapa cujo nome era só um número fica com o número e nada mais, em vez de
  // ganhar um espaço pendurado no fim.
  return base ? `${dois(posicao)}. ${base}` : `${dois(posicao)}.`;
}

/** A lista renumerada 01..NN na ordem em que está. Idempotente. */
export function renumerarEtapas(etapas: readonly string[]): string[] {
  return etapas.map((nome, i) => comNumeroEtapa(nome, i + 1));
}

/**
 * São a mesma etapa? Compara ignorando o número e as maiúsculas.
 *
 * É o que impede "FORRO" de entrar de novo num roteiro que já tem
 * "11. FORRO" — sem isto a etapa nasceria duplicada, porque o número a
 * disfarça de nome diferente. Ignorar caixa também: o projeto já teve
 * "Fundação" e "FUNDAÇÃO" como etapas separadas.
 */
export function mesmaEtapa(a: string, b: string): boolean {
  return semNumeroEtapa(a).localeCompare(semNumeroEtapa(b), "pt-BR", {
    sensitivity: "accent",
  }) === 0;
}

/**
 * O número do item — "6.1" — é CALCULADO, nunca guardado.
 *
 * Diferente do número da etapa, que vive dentro do nome porque o nome é chave
 * (ver o topo deste arquivo), o número do item não é chave de nada: nenhuma
 * compra, cotação ou tarefa aponta para ele. Então não há motivo para guardá-lo
 * — e guardá-lo foi exatamente o que deu errado.
 *
 * O QUE ACONTECEU: a numeração das planilhas de origem ("5.11", "7.1") foi
 * importada para `orcamento_itens.codigo_sinapi`, que é a coluna do código da
 * tabela SINAPI. Dali em diante ela virou uma fotografia: apagar uma etapa,
 * mover outra, acrescentar um item — nada tocava nesses números. Em 02/12/2026,
 * nos três orçamentos ativos de produção, 394 dos 538 números guardados já
 * apontavam para a etapa errada. A etapa "06. IMPERMEABILIZAÇÃO" mostrava
 * itens 7.1, 7.2 e 7.3, e os itens acrescentados à mão não mostravam nada.
 *
 * Calculado, o número não tem como envelhecer.
 */
export function numeroDoItem(etapa: string | null, posicao: number): string | null {
  const daEtapa = etapa ? numeroDaEtapa(etapa) : null;
  // Item fora do roteiro ("Sem etapa") não tem de que número descender. Melhor
  // nenhum número do que um número que não se liga a etapa nenhuma.
  if (!daEtapa) return null;
  return `${Number(daEtapa)}.${posicao}`;
}

/**
 * Esse "código" é, na verdade, numeração de planilha?
 *
 * Distingue o que foi importado para a coluna errada ("5.11") de um código
 * SINAPI de verdade ("34353", "74209/001"). A regra é estreita de propósito —
 * um a dois dígitos, ponto, até três dígitos — porque errar para o lado de
 * esconder um código real é pior do que deixar passar um número.
 *
 * Existe para a tela não mostrar os dois lados da mesma confusão: o número
 * calculado numa coluna e a cópia velha dele na outra.
 */
export function ehNumeracaoDeItem(codigo: string | null): boolean {
  if (!codigo) return false;
  return /^\s*\d{1,2}\.\d{1,3}\s*$/.test(codigo);
}
