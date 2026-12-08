/**
 * O texto do orçamento é sempre em MAIÚSCULAS.
 *
 * Em 08/12/2026 as 3.251 descrições de item do sistema tinham 2.967 grafias
 * fora do padrão: "Porta de correr 2 folhas", "Registro De Esfera, 32 mm",
 * "PORCELANATO ÔNIX ACETINADO 90x90". Vinham de planilhas diferentes, de
 * pessoas diferentes e da tabela SINAPI, cada fonte com a sua convenção — e o
 * orçamento é o documento que vai ao cliente com o nome da construtora em
 * cima.
 *
 * A normalização acontece na ENTRADA, não na exibição. Com `text-transform` no
 * CSS a tela ficaria certa e a planilha exportada sairia misturada, porque
 * Excel não tem CSS; e a busca, que compara texto, continuaria tropeçando nas
 * duas grafias. Guardando em maiúsculas, todo lugar que lê o campo já lê
 * padronizado — inclusive o que ainda não foi escrito.
 */

/**
 * Em maiúsculas, sem espaço sobrando nas pontas.
 *
 * `toLocaleUpperCase("pt-BR")` e não `toUpperCase()`: o resultado é o mesmo em
 * português, e dizer a língua deixa explícito que a regra é de idioma. Acento
 * sobe junto — "impermeabilização" vira "IMPERMEABILIZAÇÃO", não
 * "IMPERMEABILIZACAO".
 *
 * Espaço INTERNO fica como está. Colapsar "PORTA  DE  CORRER" seria outra
 * normalização, com outro risco: há descrição que usa espaçamento para alinhar
 * medida, e mexer nisso sem pedido seria passar do combinado.
 */
export function emMaiusculas(texto: string): string {
  return texto.trim().toLocaleUpperCase("pt-BR");
}

/**
 * O mesmo, preservando ausência.
 *
 * Campo opcional vazio tem de continuar vazio: transformado em `""` ele vira
 * "etapa de nome vazio" em vez de "sem etapa", e aí aparece um grupo anônimo
 * na lista.
 */
export function emMaiusculasOuNulo(texto: string | null | undefined): string | null {
  const limpo = texto?.trim();
  return limpo ? emMaiusculas(limpo) : null;
}
