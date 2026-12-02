import ExcelJS from "exceljs";
import type { DadosProposta } from "./carregar-proposta";
import type { ModoProposta } from "./proposta";

/**
 * A proposta em planilha.
 *
 * Mora aqui, e não dentro da rota, pelo mesmo motivo que as contas moram em
 * `proposta.ts`: uma planilha só se confere ABRINDO, e abrir a de uma rota
 * exige sessão, navegador e Excel. Em função pura, o teste gera o arquivo, lê
 * de volta e confere o total — que é o número que vai para o cliente.
 *
 * A planilha não tenta ser o PDF. Quem abre um .xlsx vai somar, filtrar e
 * reordenar, não admirar o layout; o que ela leva da marca é o suficiente para
 * não chegar ao cliente parecendo um despejo de banco.
 */

/* As mesmas cores amostradas do PDF da A2, no formato ARGB que o Excel usa. */
const NAVY = "FF26313E";
const FAIXA_A = "FFDBE5EB";
const FAIXA_B = "FFF6F6F6";
const AZUL = "FF0B324A";
const MOEDA = 'R$ #,##0.00';

type Planilha = ExcelJS.Worksheet;

function preencher(celulas: ExcelJS.Row, cor: string) {
  celulas.eachCell((celula) => {
    celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: cor } };
  });
}

/**
 * O cabeçalho da planilha: a mesma faixa escura do PDF, em célula mesclada.
 *
 * A planilha não tenta ser o PDF — quem abre um .xlsx vai somar, filtrar e
 * reordenar, não admirar o layout. O que ela carrega da marca é o suficiente
 * para o arquivo não chegar ao cliente parecendo um despejo de banco: a faixa
 * escura, os dados da obra e as linhas alternadas.
 */
function escreverCabecalho(ws: Planilha, dados: DadosProposta, colunas: number) {
  const ultima = String.fromCharCode(64 + colunas);

  ws.mergeCells(`A1:${ultima}1`);
  const titulo = ws.getCell("A1");
  titulo.value = `PROPOSTA — ${dados.obraNome}`;
  titulo.font = { name: "Poppins", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
  titulo.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
  titulo.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 36;

  const linhas = [
    ["CLIENTE", dados.cliente],
    ["ENDEREÇO", dados.endereco],
    ...(dados.construcao ? [["CONSTRUÇÃO", dados.construcao]] : []),
    ...(dados.versaoTitulo ? [["REVISÃO", dados.versaoTitulo]] : []),
  ];

  linhas.forEach(([rotulo, valor], i) => {
    const linha = ws.getRow(3 + i);
    linha.getCell(1).value = rotulo;
    linha.getCell(1).font = { name: "Poppins", size: 10, bold: true, color: { argb: AZUL } };
    ws.mergeCells(3 + i, 2, 3 + i, colunas);
    linha.getCell(2).value = valor;
    linha.getCell(2).font = { name: "Poppins", size: 10 };
    linha.getCell(2).alignment = { horizontal: "left" };
  });

  return 3 + linhas.length + 1;
}

/**
 * O fechamento em três linhas: obra, taxa de administração e investido.
 *
 * As duas primeiras ficam claras e a última escura, porque é ela que o cliente
 * procura. Sem etapa de taxa no orçamento, sai só uma linha "TOTAL" — era como
 * era antes, e três linhas em que duas repetem o mesmo número diriam menos.
 */
function escreverTotais(
  ws: Planilha,
  linha: number,
  colunas: number,
  totais: DadosProposta["totais"]
) {
  const escrever = (
    n: number,
    rotulo: string,
    valor: number,
    { destaque }: { destaque: boolean }
  ) => {
    const r = ws.getRow(n);
    // Com duas colunas não há o que mesclar — "A até A" é mescla degenerada.
    if (colunas > 2) ws.mergeCells(n, 1, n, colunas - 1);
    r.getCell(1).value = rotulo;
    r.getCell(colunas).value = valor;
    r.getCell(colunas).numFmt = MOEDA;
    r.eachCell((celula) => {
      celula.font = {
        name: "Poppins",
        size: destaque ? 12 : 10,
        bold: true,
        color: { argb: destaque ? "FFFFFFFF" : AZUL },
      };
      if (destaque) {
        celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AZUL } };
      }
    });
    r.getCell(1).alignment = { horizontal: "left", indent: 1 };
    r.getCell(colunas).alignment = { horizontal: "right" };
    r.height = destaque ? 24 : 20;
  };

  if (totais.temTaxa) {
    escrever(linha++, "TOTAL DA OBRA", totais.obra, { destaque: false });
    escrever(linha++, "TOTAL DA TAXA DE ADMINISTRAÇÃO", totais.taxa, { destaque: false });
  }
  escrever(linha, totais.temTaxa ? "VALOR TOTAL INVESTIDO" : "TOTAL", totais.investido, {
    destaque: true,
  });
}

function montarResumida(ws: Planilha, dados: DadosProposta) {
  ws.columns = [{ width: 52 }, { width: 20 }];
  let linha = escreverCabecalho(ws, dados, 2);

  const cabecalho = ws.getRow(linha);
  cabecalho.values = ["DESCRIÇÃO DAS ETAPAS E SERVIÇOS", "INVESTIMENTO"];
  cabecalho.font = { name: "Poppins", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
  preencher(cabecalho, NAVY);
  cabecalho.height = 22;
  cabecalho.getCell(2).alignment = { horizontal: "right" };
  linha++;

  dados.etapas.forEach((etapa, i) => {
    const r = ws.getRow(linha++);
    r.values = [etapa.titulo, etapa.total];
    r.getCell(2).numFmt = MOEDA;
    r.font = { name: "Poppins", size: 10 };
    preencher(r, i % 2 === 0 ? FAIXA_A : FAIXA_B);
    r.height = 20;
  });

  escreverTotais(ws, linha, 2, dados.totais);
}

function montarDetalhada(ws: Planilha, dados: DadosProposta) {
  ws.columns = [{ width: 58 }, { width: 8 }, { width: 12 }, { width: 16 }, { width: 18 }];
  let linha = escreverCabecalho(ws, dados, 5);

  const cabecalho = ws.getRow(linha);
  cabecalho.values = ["DESCRIÇÃO", "UN.", "QTD.", "PREÇO UNIT.", "TOTAL"];
  cabecalho.font = { name: "Poppins", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
  preencher(cabecalho, NAVY);
  cabecalho.height = 22;
  linha++;

  /*
   * A primeira linha de dados fica congelada junto com o cabeçalho: um
   * orçamento detalhado tem centenas de linhas, e rolar até a etapa 17 sem
   * saber mais o que é cada coluna é o tipo de atrito que faz a pessoa voltar
   * ao PDF.
   */
  ws.views = [{ state: "frozen", ySplit: linha - 1 }];

  for (const etapa of dados.etapas) {
    const titulo = ws.getRow(linha++);
    titulo.getCell(1).value = etapa.nome;
    titulo.getCell(5).value = etapa.total;
    titulo.getCell(5).numFmt = MOEDA;
    titulo.font = { name: "Poppins", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    for (let c = 1; c <= 5; c++) {
      titulo.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    }

    for (const item of etapa.itens) {
      const r = ws.getRow(linha++);
      r.values = [
        item.descricao,
        item.unidade,
        item.quantidade,
        item.preco_unitario,
        item.preco_total,
      ];
      r.font = { name: "Poppins", size: 9 };
      r.getCell(3).numFmt = "#,##0.00";
      r.getCell(4).numFmt = MOEDA;
      r.getCell(5).numFmt = MOEDA;
      r.getCell(1).alignment = { wrapText: true, vertical: "middle" };
    }
  }

  escreverTotais(ws, linha, 5, dados.totais);

  /*
   * O filtro automático cobre o cabeçalho e os dados. É o que transforma a
   * planilha em ferramenta: "me mostra só o que custa mais de mil reais" vira
   * dois cliques em vez de um pedido de nova exportação.
   */
  ws.autoFilter = { from: { row: linha - dados.etapas.length, column: 1 }, to: { row: linha - 1, column: 5 } };
}


/** Monta o arquivo .xlsx inteiro e devolve os bytes. */
export async function montarPlanilhaDaProposta(
  dados: DadosProposta,
  modo: ModoProposta
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ankora";
  wb.created = new Date();

  const ws = wb.addWorksheet(modo === "detalhada" ? "Orçamento detalhado" : "Proposta", {
    pageSetup: {
      paperSize: 9,
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  if (modo === "detalhada") montarDetalhada(ws, dados);
  else montarResumida(ws, dados);

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
