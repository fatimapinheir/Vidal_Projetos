import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { formatDateBR } from "@/lib/format-date";
import { TemplateDialog } from "./template-dialog";
import { CriarRascunhoButton } from "./criar-rascunho-button";
import { CopiarDeOutraObraDialog } from "@/components/obras/copiar-de-outra-obra-dialog";
import { AtivarOrcamentoButton, DescartarRascunhoButton, RemoverItemButton } from "./rascunho-actions";
import {
  AdicionarItemNaEtapa,
  MoverEtapaButtons,
  NovaEtapaButton,
  RemoverEtapaButton,
} from "@/components/orcamento/etapa-acoes";
import { EditarItemDialog } from "@/components/orcamento/editar-item-dialog";
import { ListaPorEtapa } from "@/components/orcamento/lista-por-etapa";
import { ExportarOrcamento } from "@/components/orcamento/exportar-orcamento";
import { DashboardOrcamento } from "@/components/orcamento/dashboard-orcamento";
import { VersaoHistorico } from "@/components/orcamento/versao-historico";
import { buscarTodasAsLinhas } from "@/lib/supabase/buscar-tudo";
import type { OrcamentoVersaoStatus } from "@/lib/types/database.types";
import { AjudaDaPagina } from "@/components/ui/ajuda-da-pagina";
import { BotaoExcluir } from "@/components/ui/botao-excluir";
import { excluirOrcamento } from "@/app/actions/orcamento";

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** As colunas que esta tela usa. Era `select("*")`, que trazia 12 para usar 9. */
const COLUNAS_ITEM =
  "id, codigo_sinapi, descricao, unidade, quantidade, preco_unitario, preco_total, etapa, tipo_item";

/** O item como volta da view: os campos da tela, mais o status da versão. */
type ItemComVersao = ItemOrcamento & { status: OrcamentoVersaoStatus };

type ItemOrcamento = {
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

export default async function OrcamentoObraPage({
  params,
}: {
  params: Promise<{ obraId: string }>;
}) {
  const { obraId } = await params;
  const supabase = await createClient();

  /*
   * UMA ida ao Supabase para tudo que a tela precisa.
   *
   * Eram duas em fila: versões, e depois os itens dessas versões. Cada espera
   * custa 431 ms daqui (Virgínia → São Paulo), e esta tela tinha duas.
   */
  const [
    { data: versaoAtiva },
    { data: versaoRascunho },
    { data: versoesHistorico },
    { data: resumoVersoes },
    { data: todosOsItens },
    { data: comprasVinculadas },
    { data: progresso },
    { data: obraCadastro },
  ] = await Promise.all([
    supabase
      .from("orcamento_versoes")
      .select("id, titulo, mes_referencia, etapas")
      .eq("obra_id", obraId)
      .eq("status", "ativa")
      .maybeSingle(),
    supabase
      .from("orcamento_versoes")
      .select("id, titulo, created_at, etapas")
      .eq("obra_id", obraId)
      .eq("status", "rascunho")
      .maybeSingle(),
    supabase
      .from("orcamento_versoes")
      .select("id, titulo, mes_referencia, created_at")
      .eq("obra_id", obraId)
      .eq("status", "substituida")
      .order("created_at", { ascending: false }),
    /*
     * O resumo das versões vem JUNTO, não depois.
     *
     * Eu havia colocado esta consulta em seguida, filtrando pelos ids que a
     * consulta acima devolve — e com isso ela virou um estágio sequencial
     * próprio: mais uma ida inteira ao Supabase antes de a tela poder
     * continuar. A dependência era desnecessária, porque a view tem `obra_id`
     * e `status`: dá para pedir o resumo das substituídas desta obra sem saber
     * quais são.
     */
    supabase
      .from("vw_orcamento_versao_resumo")
      .select("versao_id, itens, total")
      .eq("obra_id", obraId)
      .eq("status", "substituida"),
    /*
     * Os ITENS vêm neste mesmo lote, e isso é o ponto da mudança.
     *
     * Estavam num segundo `Promise.all`, porque precisavam do id da versão que
     * a consulta acima devolve. Esperar esse id custava uma ida INTEIRA ao
     * Supabase — 431 ms medidos em produção, porque a função roda na Virgínia
     * e o banco está em São Paulo.
     *
     * A dependência se dissolve com um join embutido: em vez de "os itens da
     * versão X", pede-se "os itens das versões ativa e rascunho DESTA OBRA".
     * O `!inner` filtra pela versão sem precisar conhecê-la, e o `status` vem
     * junto para separar rascunho de ativa depois, já em memória.
     */
    buscarTodasAsLinhas<ItemComVersao>((de, ate) =>
      supabase
        .from("vw_orcamento_itens_vigentes")
        .select(`${COLUNAS_ITEM}, status`)
        .eq("obra_id", obraId)
        // `id` desempata: sem ordem estável, duas linhas de mesma `ordem` podem
        // trocar de lugar entre páginas — uma repete, a outra se perde.
        .order("ordem")
        .order("id")
        .range(de, ate)
    ).then((r) => ({ data: r.linhas })),
    supabase.from("compras").select("valor_total, status, orcamento_etapa").eq("obra_id", obraId),
    supabase.from("vw_progresso_obra").select("*").eq("obra_id", obraId).maybeSingle(),
    supabase.from("obras").select("metragem_quadrada").eq("id", obraId).maybeSingle(),
  ]);

  /*
   * Do histórico vem só contagem e total — uma linha por versão.
   *
   * Carregava os ITENS de todas as versões substituídas numa consulta só, para
   * montar o cabeçalho "227 itens · R$ 486.000" de um bloco que nasce FECHADO.
   * Eram 352 linhas por abertura da tela, lidas por ninguém — e, pior, sem
   * limite: o PostgREST corta em 1000 sem avisar, e a ALPHA já tem 438 em duas
   * versões. Na quinta revisão o histórico passaria a mostrar menos itens do
   * que existem, com total errado e nenhum erro na tela.
   *
   * Os itens de cada versão são buscados quando alguém a abre — ver
   * `VersaoHistorico` e `buscarItensDaVersao`.
   */
  const resumoPorVersao = new Map(
    (resumoVersoes ?? []).map((r) => [r.versao_id, { itens: r.itens, total: r.total }])
  );

  const historico = (versoesHistorico ?? []).map((v) => ({
    ...v,
    itens: resumoPorVersao.get(v.id)?.itens ?? 0,
    total: resumoPorVersao.get(v.id)?.total ?? 0,
  }));

  const cabecalho = (
    <div>
      <h1 className="flex items-center gap-1 font-heading text-lg font-semibold">
        Orçamento
        <AjudaDaPagina titulo="Orçamento">
          <p>
            Aqui você monta o orçamento planejado desta obra — escolha itens da tabela SINAPI ou
            cadastre itens avulsos, informando a quantidade que essa obra específica vai precisar.
          </p>
          <p>
            Depois de ativado, isso vira a meta comparada com o avanço físico e o gasto real nas
            ordens de compra.
          </p>
        </AjudaDaPagina>
      </h1>
    </div>
  );

  if (!versaoAtiva && !versaoRascunho) {
    return (
      <div className="flex flex-col items-start gap-4">
        {cabecalho}
        <div className="flex flex-wrap gap-2">
          <CriarRascunhoButton obraId={obraId} copiarDaAtiva={false} label="Montar item por item" />
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href={`/obras/${obraId}/orcamento/upload`}>Importar planilha completa</Link>}
          />
          <CopiarDeOutraObraDialog
            obraId={obraId}
            padrao={{ orcamento: true, cronograma: false }}
          />
        </div>
        {!!historico.length && <HistoricoRevisoes obraId={obraId} versoes={historico} />}
      </div>
    );
  }

  /*
   * Rascunho e ativa saem do MESMO lote, separados pelo status que veio
   * embutido. Antes eram duas consultas, cada uma esperando o id da sua
   * versão — e as duas esperavam o lote anterior terminar.
   *
   * O comentário que estava aqui sobre o teto de 1000 do PostgREST continua
   * valendo: `buscarTodasAsLinhas` pagina, porque um orçamento de casa tem de
   * 500 a 2000 linhas e a resposta é cortada em 1000 SEM aviso. A soma desta
   * tela é o "orçado" que o cliente lê; cortada, devolve um número menor com
   * cara de certo.
   */
  /*
   * O `status` só serviu para separar rascunho de ativa; não vai para a tela.
   * Desestruturar e devolver o resto é o jeito de tirá-lo sem copiar campo a
   * campo — e sem deixar uma variável sem uso para o lint reclamar.
   */
  const semStatus = (item: ItemComVersao): ItemOrcamento => {
    const copia: Partial<ItemComVersao> = { ...item };
    delete copia.status;
    return copia as ItemOrcamento;
  };

  const itensAtiva = (todosOsItens ?? []).filter((i) => i.status === "ativa").map(semStatus);
  const itensRascunho = (todosOsItens ?? []).filter((i) => i.status === "rascunho").map(semStatus);

  /**
   * Orçado × comprado por etapa do orçamento.
   *
   * "Comprado" conta ordem aprovada ou paga. Cotada fica fora: ainda é proposta
   * e pode ser recusada — somá-la mostraria estouro de etapa que talvez nunca
   * aconteça.
   */
  const COMPROMETIDAS = ["aprovada", "paga"];
  const compradoPorEtapa = new Map<string, number>();
  for (const compra of comprasVinculadas ?? []) {
    if (!COMPROMETIDAS.includes(compra.status)) continue;
    // Sem etapa vai para a linha "Sem etapa", a mesma dos itens do orçamento
    // sem etapa: entra no total e aparece no comparativo, em vez de sumir.
    const chave = compra.orcamento_etapa || "Sem etapa";
    compradoPorEtapa.set(chave, (compradoPorEtapa.get(chave) ?? 0) + compra.valor_total);
  }

  const orcadoPorEtapa = new Map<string, number>();
  for (const etapa of versaoAtiva?.etapas ?? []) orcadoPorEtapa.set(etapa, 0);
  for (const item of itensAtiva ?? []) {
    const chave = item.etapa || "Sem etapa";
    orcadoPorEtapa.set(chave, (orcadoPorEtapa.get(chave) ?? 0) + item.preco_total);
  }
  // Etapa que só aparece em compra (renomeada no orçamento, por exemplo) não
  // pode desaparecer do comparativo — senão o valor some sem explicação.
  for (const etapa of compradoPorEtapa.keys()) {
    if (!orcadoPorEtapa.has(etapa)) orcadoPorEtapa.set(etapa, 0);
  }

  const comparativo = [...orcadoPorEtapa.entries()].map(([etapa, orcado]) => {
    const comprado = compradoPorEtapa.get(etapa) ?? 0;
    return { etapa, orcado, comprado, saldo: orcado - comprado };
  });
  const totalOrcadoEtapas = comparativo.reduce((s, l) => s + l.orcado, 0);
  const totalComprado = comparativo.reduce((s, l) => s + l.comprado, 0);

  return (
    <div className="flex flex-col gap-4">
      {cabecalho}
      {versaoRascunho && (
        <Card className="border-primary/40">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              Rascunho em andamento{versaoRascunho.titulo ? ` — ${versaoRascunho.titulo}` : ""}
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              <TemplateDialog
                obraId={obraId}
                versaoId={versaoRascunho.id}
                metragem={obraCadastro?.metragem_quadrada ?? null}
              />
              {/*
                Exportar o RASCUNHO é o caso normal, não a exceção: manda-se a
                proposta ao cliente e ativa-se o orçamento quando ela é aceita.
              */}
              <ExportarOrcamento obraId={obraId} versaoId={versaoRascunho.id} />
              <DescartarRascunhoButton obraId={obraId} versaoId={versaoRascunho.id} />
              <AtivarOrcamentoButton obraId={obraId} versaoId={versaoRascunho.id} />
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <NovaEtapaButton obraId={obraId} versaoId={versaoRascunho.id} />
              <p className="text-xs text-muted-foreground">
                Itens entram dentro de cada etapa, pelo botão &ldquo;Adicionar item&rdquo;.
              </p>
            </div>

            {(!!itensRascunho?.length || !!versaoRascunho.etapas.length) && (
              <ListaPorEtapa
                itens={itensRascunho ?? []}
                etapasDeclaradas={versaoRascunho.etapas}
                rotuloTotal="Total do rascunho"
                /*
                  A conferência vale para o RASCUNHO, que é onde se revisa. A
                  chave é a versão: cada revisão começa com a conferência
                  limpa, porque conferir a revisão passada não diz nada sobre
                  esta.
                */
                conferencia={versaoRascunho.id}
                acoesItem={(item) => (
                  <>
                    <EditarItemDialog
                      obraId={obraId}
                      item={item}
                      etapas={versaoRascunho.etapas}
                    />
                    <RemoverItemButton obraId={obraId} itemId={item.id} />
                  </>
                )}
                acoesEtapa={(etapa, itens) => (
                  <>
                    {/*
                      O índice vem do roteiro DECLARADO, não da ordem em que a
                      tela desenhou os grupos: etapa que só existe dentro de
                      item entra no fim da tela sem estar no roteiro, e mover
                      uma coisa que não tem posição não quer dizer nada. Para
                      essas, `indexOf` devolve -1 e as setas não aparecem.
                    */}
                    <MoverEtapaButtons
                      obraId={obraId}
                      versaoId={versaoRascunho.id}
                      etapa={etapa}
                      indice={versaoRascunho.etapas.indexOf(etapa)}
                      total={versaoRascunho.etapas.length}
                    />
                    {etapa !== "Sem etapa" && !itens.length && (
                      <RemoverEtapaButton
                        obraId={obraId}
                        versaoId={versaoRascunho.id}
                        etapa={etapa}
                      />
                    )}
                  </>
                )}
                rodapeEtapa={(etapa) =>
                  etapa !== "Sem etapa" ? (
                    <AdicionarItemNaEtapa
                      obraId={obraId}
                      versaoId={versaoRascunho.id}
                      etapa={etapa}
                    />
                  ) : null
                }
              />
            )}

            <Button
              variant="outline"
              size="sm"
              className="w-fit"
              nativeButton={false}
              render={<Link href={`/obras/${obraId}/orcamento/upload`}>Importar planilha para este rascunho</Link>}
            />
          </CardContent>
        </Card>
      )}

      {versaoAtiva && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Orçamento ativo
              {versaoAtiva.titulo
                ? ` — ${versaoAtiva.titulo}`
                : versaoAtiva.mes_referencia
                  ? ` — referência ${formatDateBR(versaoAtiva.mes_referencia)}`
                  : ""}
            </p>
            {/*
              A lixeira no fim da linha, como em toda exclusão deste sistema.
              
              O caminho normal de trocar um orçamento é criar uma revisão e
              ativá-la — a antiga vira "substituída" e fica no histórico. Isto
              aqui é para o outro caso: a versão criada ERRADA, que não deveria
              virar histórico de nada. Até existir, um orçamento ativo criado
              por engano só saía por acesso direto ao banco.
              
              Quem decide se pode é a RPC `excluir_orcamento` (0086): ela
              recusa, nomeando os vínculos, se alguma compra, proposta ou
              tarefa estiver amarrada aos itens.
            */}
            <div className="flex items-center gap-1">
              <ExportarOrcamento obraId={obraId} versaoId={versaoAtiva.id} />
              {!versaoRascunho && (
                <CriarRascunhoButton obraId={obraId} copiarDaAtiva label="Editar orçamento" />
              )}
              <BotaoExcluir
                rotulo="Excluir este orçamento"
                confirmacao={`Excluir o orçamento ativo da obra? Os ${itensAtiva?.length ?? 0} itens vão junto, e não dá para desfazer.\n\nSe você quer apenas REVISAR o orçamento, cancele e use "Editar orçamento": a versão atual vira histórico em vez de sumir.`}
                acao={excluirOrcamento.bind(null, obraId, versaoAtiva.id)}
              />
            </div>
          </div>

          {/* 1. O orçamento em si — é o que se vem ver. Mesmo layout do rascunho. */}
          <ListaPorEtapa
            itens={itensAtiva ?? []}
            etapasDeclaradas={versaoAtiva.etapas}
            rotuloTotal="Total do orçamento"
            destacarTotal
          />

          {/* 2. Para onde o dinheiro vai, depois da lista. */}
          <DashboardOrcamento
            itens={itensAtiva ?? []}
            metragem={obraCadastro?.metragem_quadrada ?? null}
          />

          {progresso && progresso.total_tarefas > 0 && (
            <Card>
              <CardContent className="flex flex-wrap items-baseline justify-between gap-2 py-4">
                <div>
                  <p className="text-sm text-muted-foreground">% físico executado</p>
                  <p className="font-heading text-2xl font-semibold">
                    {progresso.percentual_fisico.toFixed(1)}%
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {progresso.tarefas_concluidas} de {progresso.total_tarefas} tarefas do
                  cronograma ·{" "}
                  <Link
                    href={`/obras/${obraId}/avanco`}
                    className="text-primary-texto underline underline-offset-4"
                  >
                    registrar avanço
                  </Link>
                </p>
              </CardContent>
            </Card>
          )}

          {/*
            3. Orçado × comprado por etapa, por último.

            É acompanhamento de execução, não composição do orçamento: quem
            abre a tela quer primeiro saber quanto custa e onde pesa. O
            comparativo nasce do campo "etapa do orçamento" da ordem de compra
            — sem ele não há como saber a qual linha do orçamento um material
            pertence, e o estouro só apareceria no total da obra, quando já não
            há o que fazer.
          */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Orçado × comprado por etapa</CardTitle>
              <p className="text-sm text-muted-foreground">
                Comprado: <span className="font-medium text-foreground">{formatCurrency(totalComprado)}</span>{" "}
                de {formatCurrency(totalOrcadoEtapas)}
              </p>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Etapa</TableHead>
                      <TableHead className="text-right">Orçado</TableHead>
                      <TableHead className="text-right">Comprado</TableHead>
                      <TableHead className="text-right">Saldo</TableHead>
                      <TableHead>%</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {comparativo.map((linha) => {
                      const percentual =
                        linha.orcado > 0 ? (linha.comprado / linha.orcado) * 100 : 0;
                      const estourou = linha.saldo < 0;
                      return (
                        <TableRow key={linha.etapa}>
                          <TableCell className="max-w-64 truncate font-medium">
                            {linha.etapa}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatCurrency(linha.orcado)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {linha.comprado > 0 ? formatCurrency(linha.comprado) : "—"}
                          </TableCell>
                          <TableCell
                            className={`text-right tabular-nums ${estourou ? "text-destructive" : ""}`}
                          >
                            {formatCurrency(linha.saldo)}
                          </TableCell>
                          <TableCell>
                            {linha.orcado > 0 ? (
                              <Badge variant={estourou ? "destructive" : "outline"}>
                                {percentual.toFixed(0)}%
                              </Badge>
                            ) : (
                              <Badge variant="atencao">Sem orçamento</Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {!comparativo.length && (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                          Nenhuma etapa no orçamento ativo.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              {!totalComprado && (
                <p className="px-4 py-3 text-sm text-muted-foreground">
                  Nenhuma ordem de compra vinculada a etapa ainda. O vínculo se escolhe ao criar a
                  ordem, ou na tela da ordem já existente.
                </p>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {!!historico.length && <HistoricoRevisoes obraId={obraId} versoes={historico} />}
    </div>
  );
}

function HistoricoRevisoes({
  obraId,
  versoes,
}: {
  obraId: string;
  versoes: {
    id: string;
    titulo: string | null;
    mes_referencia: string | null;
    created_at: string;
    itens: number;
    total: number;
  }[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="font-heading text-base font-semibold">Histórico de revisões</h2>
      <p className="text-sm text-muted-foreground">
        Versões anteriores do orçamento, substituídas quando uma nova revisão foi ativada. Ficam
        guardadas para consulta — não afetam mais os cálculos atuais.
      </p>
      <div className="flex flex-col gap-2">
        {versoes.map((versao) => (
          <VersaoHistorico key={versao.id} obraId={obraId} versao={versao} />
        ))}
      </div>
    </div>
  );
}
