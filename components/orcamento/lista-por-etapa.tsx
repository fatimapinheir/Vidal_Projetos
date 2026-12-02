import { type ReactNode } from "react";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { EtapaColapsavel } from "./etapa-colapsavel";
import { ControleEtapas } from "./controle-etapas";
import { CheckboxItem, ConferenciaProvider, ResumoConferencia } from "./conferencia";
import { ehNumeracaoDeItem, numeroDoItem } from "@/lib/orcamento/numeracao";

export type ItemDaLista = {
  id: string;
  codigo_sinapi: string | null;
  descricao: string;
  unidade: string;
  quantidade: number;
  preco_unitario: number;
  preco_total: number;
  etapa: string | null;
  tipo_item: string | null;
};

function moeda(valor: number) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * Agrupa por etapa, trazendo as etapas declaradas que ainda não têm item.
 *
 * As declaradas vêm primeiro, na ordem em que foram declaradas; etapa que só
 * existe em item (de importação, por exemplo) entra no fim.
 */
export function agruparPorEtapa(itens: ItemDaLista[], etapasDeclaradas: string[] = []) {
  const grupos = new Map<string, ItemDaLista[]>();
  for (const etapa of etapasDeclaradas) grupos.set(etapa, []);

  for (const item of itens) {
    const chave = item.etapa || "Sem etapa";
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave)!.push(item);
  }
  return grupos;
}

/**
 * O orçamento em uma tabela só, com as etapas como linhas de grupo.
 *
 * Era uma tabela por etapa no rascunho e uma tabela corrida no ativo. As duas
 * tinham problema: várias tabelas significam várias larguras de coluna, então
 * nenhum cabeçalho serve para todas; e a tabela corrida perdia o agrupamento,
 * com a etapa repetida como selo em cada linha.
 *
 * Uma tabela com `table-fixed` resolve os dois: cabeçalho único no topo, todas
 * as linhas alinhadas sob ele, e a etapa como faixa de grupo. Sem isso, item
 * de uma unidade só (quantidade 1) ficava ambíguo — não dava para saber se o
 * número da direita era preço unitário ou total.
 */
export function ListaPorEtapa({
  itens,
  etapasDeclaradas,
  acoesItem,
  acoesEtapa,
  rodapeEtapa,
  conferencia = null,
  rotuloTotal = "Total",
  destacarTotal = false,
}: {
  itens: ItemDaLista[];
  etapasDeclaradas: string[];
  /** Botões por item (editar, remover). Ausente, a lista é só leitura. */
  acoesItem?: (item: ItemDaLista) => ReactNode;
  /** Botões no cabeçalho da etapa (remover etapa). */
  acoesEtapa?: (etapa: string, itens: ItemDaLista[]) => ReactNode;
  /** Linha ao fim de cada etapa (adicionar item). */
  rodapeEtapa?: (etapa: string, itens: ItemDaLista[]) => ReactNode;
  /**
   * O id da versão liga a conferência "já conferi" — a coluna de marcação e a
   * cor da faixa de etapa. `null` desliga.
   *
   * É prop explícita, e não derivada de `editavel`, porque são coisas
   * diferentes: a lista do orçamento ATIVO não é editável e um dia pode querer
   * a conferência; um rascunho que fosse só leitura não deveria perdê-la.
   */
  conferencia?: string | null;
  rotuloTotal?: string;
  destacarTotal?: boolean;
}) {
  const grupos = agruparPorEtapa(itens, etapasDeclaradas);
  const total = itens.reduce((soma, item) => soma + item.preco_total, 0);
  const editavel = !!acoesItem || !!acoesEtapa || !!rodapeEtapa;
  const conferindo = !!conferencia;

  const colunas = 6 + (editavel ? 1 : 0) + (conferindo ? 1 : 0);

  if (!grupos.size) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        Nenhum item no orçamento.
      </p>
    );
  }

  return (
    <ControleEtapas quantidadeDeEtapas={grupos.size}>
      <ConferenciaProvider versaoId={conferencia}>
        <ResumoConferencia
          etapas={[...grupos].map(([etapa, itensDaEtapa]) => ({
            etapa,
            ids: itensDaEtapa.map((item) => item.id),
          }))}
        />
        {/*
          `bg-card` explícito: a mesma lista aparece dentro de um Card (no
          rascunho) e solta sobre o degradê da página (no ativo). Sem uma
          superfície própria, o `bg-muted/40` da faixa de etapa rendia tons
          diferentes nos dois lugares e a etapa deixava de se separar dos itens
          no orçamento ativo.
        */}
        <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
          <Table className="min-w-[52rem] table-fixed">
            <colgroup>
              {conferindo && <col className="w-10" />}
              <col className="w-16" />
              <col />
              <col className="w-16" />
              <col className="w-24" />
              <col className="w-32" />
              <col className="w-32" />
              {editavel && <col className="w-20" />}
            </colgroup>
            <TableHeader>
              <TableRow>
                {conferindo && (
                  <TableHead>
                    <span className="sr-only">Conferido</span>
                  </TableHead>
                )}
                <TableHead>Nº</TableHead>
                <TableHead>Descrição</TableHead>
                <TableHead>Un.</TableHead>
                <TableHead className="text-right">Qtd.</TableHead>
                <TableHead className="text-right">Preço unit.</TableHead>
                <TableHead className="text-right">Total</TableHead>
                {editavel && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...grupos].map(([etapa, itensDaEtapa]) => {
                const subtotal = itensDaEtapa.reduce((soma, item) => soma + item.preco_total, 0);
                return (
                  <EtapaColapsavel
                    key={etapa}
                    etapa={etapa}
                    quantidade={itensDaEtapa.length}
                    subtotal={moeda(subtotal)}
                    colunas={colunas}
                    idsDosItens={itensDaEtapa.map((item) => item.id)}
                    acoes={acoesEtapa?.(etapa, itensDaEtapa)}
                    rodape={
                      rodapeEtapa && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={colunas} className="py-1.5">
                            <span className="flex flex-wrap items-center gap-2">
                              {!itensDaEtapa.length && (
                                <span className="text-xs text-muted-foreground">
                                  Nenhum item nesta etapa ainda.
                                </span>
                              )}
                              {rodapeEtapa(etapa, itensDaEtapa)}
                            </span>
                          </TableCell>
                        </TableRow>
                      )
                    }
                  >
                    {itensDaEtapa.map((item, posicao) => (
                      <TableRow key={item.id}>
                        {conferindo && (
                          <TableCell className="pr-0 align-middle">
                            <CheckboxItem id={item.id} rotulo={item.descricao} />
                          </TableCell>
                        )}
                        {/*
                          O número vem da POSIÇÃO na etapa, não do banco: assim
                          ele acompanha apagar, mover e renumerar sem ninguém
                          precisar reescrever nada. Ver `numeroDoItem`.
                        */}
                        <TableCell className="truncate text-xs tabular-nums text-muted-foreground">
                          {numeroDoItem(item.etapa, posicao + 1) ?? "—"}
                        </TableCell>
                        {/*
                          O código SINAPI vem JUNTO da descrição, não em coluna
                          própria. Dos 2.639 itens da base, dez têm código de
                          verdade — uma coluna para eles seria 24 mm de traço em
                          todas as outras linhas. Aqui ele aparece onde existe e
                          não ocupa nada onde não existe.

                          Código que parece numeração de planilha ("5.11") não
                          entra: é a cópia velha do número que a coluna "Nº" já
                          calcula, e mostrá-la seria exibir a confusão em dobro.
                        */}
                        <TableCell className="truncate" title={item.descricao}>
                          {item.descricao}
                          {item.codigo_sinapi && !ehNumeracaoDeItem(item.codigo_sinapi) && (
                            <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                              SINAPI {item.codigo_sinapi}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">{item.unidade}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.quantidade}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {moeda(item.preco_unitario)}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {moeda(item.preco_total)}
                        </TableCell>
                        {editavel && (
                          <TableCell className="text-right">
                            <span className="flex items-center justify-end gap-1">
                              {acoesItem?.(item)}
                            </span>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </EtapaColapsavel>
                );
              })}

              <TableRow
                className={
                  destacarTotal
                    ? "border-t-2 border-primary/40 bg-primary/5 hover:bg-primary/5"
                    : "bg-muted/40 hover:bg-muted/40"
                }
              >
                <TableCell colSpan={colunas - 1} className="font-semibold">
                  {rotuloTotal}
                </TableCell>
                <TableCell
                  className={
                    destacarTotal
                      ? "text-right font-heading text-base font-semibold tabular-nums"
                      : "text-right font-semibold tabular-nums"
                  }
                >
                  {moeda(total)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </ConferenciaProvider>
    </ControleEtapas>
  );
}
