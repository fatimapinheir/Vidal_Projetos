import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { montarPlanilhaDaProposta } from "./planilha-proposta";
import { agruparProposta, totaisDaProposta, type ItemDaProposta } from "./proposta";
import type { DadosProposta } from "./carregar-proposta";

const item = (etapa: string, descricao: string, total: number): ItemDaProposta => ({
  id: `${etapa}-${descricao}`,
  descricao,
  unidade: "M2",
  quantidade: 2,
  preco_unitario: total / 2,
  preco_total: total,
  etapa,
});

function proposta(): DadosProposta {
  const itens = [
    item("01. SERVIÇOS PRELIMINARES", "Projetos", 14000),
    item("01. SERVIÇOS PRELIMINARES", "Despachante", 2500),
    item("02. MÃO DE OBRA", "Mão de obra", 375200),
  ];
  const etapas = agruparProposta(itens, ["01. SERVIÇOS PRELIMINARES", "02. MÃO DE OBRA"]);
  return {
    obraNome: "CASA THAIS E RAFA",
    cliente: "RAFAEL BARRETO",
    endereco: "Avenida José Amora Sá, S/N — Cidade Alpha, Eusébio/CE",
    construcao: "RESIDENCIAL COM 254,00 M²",
    versaoTitulo: "Revisão de 26/11/2026",
    versaoStatus: "ativa",
    etapas,
    totais: totaisDaProposta(etapas),
    responsavel: {
      nome: "ARDILES VIDAL MACIEL",
      cargo: "CEO A2 Construtora",
      crea: null,
      telefone: "11964359402",
    },
    assinaturaUrl: null,
    logoEmpresaUrl: null,
  };
}

async function abrir(bytes: ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  return wb;
}

/** Procura, na primeira planilha, a linha cuja coluna A diz exatamente isto. */
function acharLinha(ws: ExcelJS.Worksheet, texto: string) {
  let achada: ExcelJS.Row | null = null;
  ws.eachRow((linha) => {
    if (String(linha.getCell(1).value ?? "").trim() === texto) achada = linha;
  });
  return achada as ExcelJS.Row | null;
}

describe("montarPlanilhaDaProposta — resumida", () => {
  it("gera um .xlsx que abre", async () => {
    const wb = await abrir(await montarPlanilhaDaProposta(proposta(), "resumida"));
    expect(wb.worksheets).toHaveLength(1);
    expect(wb.worksheets[0].name).toBe("Proposta");
  });

  it("uma linha por etapa, com o título sem o número", async () => {
    const wb = await abrir(await montarPlanilhaDaProposta(proposta(), "resumida"));
    const ws = wb.worksheets[0];
    expect(acharLinha(ws, "SERVIÇOS PRELIMINARES")).not.toBeNull();
    expect(acharLinha(ws, "MÃO DE OBRA")).not.toBeNull();
  });

  it("o valor é NÚMERO, não texto — é o que deixa o cliente somar", async () => {
    const wb = await abrir(await montarPlanilhaDaProposta(proposta(), "resumida"));
    const linha = acharLinha(wb.worksheets[0], "SERVIÇOS PRELIMINARES")!;
    expect(linha.getCell(2).value).toBe(16500);
    expect(linha.getCell(2).numFmt).toContain("R$");
  });

  it("o TOTAL fecha com a soma das etapas", async () => {
    const dados = proposta();
    const linha = acharLinha(
      (await abrir(await montarPlanilhaDaProposta(dados, "resumida"))).worksheets[0],
      "TOTAL"
    )!;
    expect(linha.getCell(2).value).toBe(391700);
    expect(linha.getCell(2).value).toBe(dados.totais.investido);
  });

  it("leva os dados da obra no cabeçalho", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(proposta(), "resumida"))).worksheets[0];
    expect(String(ws.getCell("A1").value)).toContain("CASA THAIS E RAFA");
    expect(acharLinha(ws, "CLIENTE")!.getCell(2).value).toBe("RAFAEL BARRETO");
  });

  it("pinta as faixas, senão o arquivo chega ao cliente sem marca nenhuma", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(proposta(), "resumida"))).worksheets[0];
    const fundo = (linha: ExcelJS.Row) =>
      (linha.getCell(1).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;
    expect(fundo(ws.getRow(1))).toBe("FF26313E");
    expect(fundo(acharLinha(ws, "SERVIÇOS PRELIMINARES")!)).toBe("FFDBE5EB");
    expect(fundo(acharLinha(ws, "MÃO DE OBRA")!)).toBe("FFF6F6F6");
  });
});

describe("montarPlanilhaDaProposta — detalhada", () => {
  it("abre cada etapa nos itens dela", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(proposta(), "detalhada")))
      .worksheets[0];
    // A etapa aparece com o número; os itens, com a descrição.
    expect(acharLinha(ws, "01. SERVIÇOS PRELIMINARES")).not.toBeNull();
    expect(acharLinha(ws, "Projetos")).not.toBeNull();
    expect(acharLinha(ws, "Despachante")).not.toBeNull();
    expect(acharLinha(ws, "Mão de obra")).not.toBeNull();
  });

  it("quantidade e preços entram como número", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(proposta(), "detalhada")))
      .worksheets[0];
    const linha = acharLinha(ws, "Projetos")!;
    expect(linha.getCell(2).value).toBe("M2");
    expect(linha.getCell(3).value).toBe(2);
    expect(linha.getCell(4).value).toBe(7000);
    expect(linha.getCell(5).value).toBe(14000);
  });

  it("o TOTAL é o mesmo das duas exportações", async () => {
    const dados = proposta();
    const resumida = await abrir(await montarPlanilhaDaProposta(dados, "resumida"));
    const detalhada = await abrir(await montarPlanilhaDaProposta(dados, "detalhada"));
    const totalResumida = acharLinha(resumida.worksheets[0], "TOTAL")!.getCell(2).value;
    const totalDetalhada = acharLinha(detalhada.worksheets[0], "TOTAL")!.getCell(5).value;
    expect(totalResumida).toBe(totalDetalhada);
  });

  it("congela o cabeçalho — são centenas de linhas", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(proposta(), "detalhada")))
      .worksheets[0];
    expect(ws.views[0]).toMatchObject({ state: "frozen" });
  });
});

describe("etapa sem item", () => {
  it("entra na resumida com zero, em vez de sumir", async () => {
    const dados = proposta();
    dados.etapas = agruparProposta([], ["05. PISCINA"]);
    dados.totais = totaisDaProposta(dados.etapas);
    const ws = (await abrir(await montarPlanilhaDaProposta(dados, "resumida"))).worksheets[0];
    expect(acharLinha(ws, "PISCINA")!.getCell(2).value).toBe(0);
  });

  it("não quebra a detalhada", async () => {
    const dados = proposta();
    dados.etapas = agruparProposta([], ["05. PISCINA"]);
    dados.totais = totaisDaProposta(dados.etapas);
    const ws = (await abrir(await montarPlanilhaDaProposta(dados, "detalhada"))).worksheets[0];
    expect(acharLinha(ws, "05. PISCINA")).not.toBeNull();
  });
});

describe("os três totais na planilha", () => {
  function comTaxa(): DadosProposta {
    const base = proposta();
    const itens = [
      item("01. SERVIÇOS PRELIMINARES", "Projetos", 909170.83),
      item("19. TAXA DE ADM", "Taxa de adm 15%", 136375.62),
    ];
    base.etapas = agruparProposta(itens, ["01. SERVIÇOS PRELIMINARES", "19. TAXA DE ADM"]);
    base.totais = totaisDaProposta(base.etapas);
    return base;
  }

  it("separa obra, taxa e investido na resumida", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(comTaxa(), "resumida"))).worksheets[0];
    expect(acharLinha(ws, "TOTAL DA OBRA")!.getCell(2).value).toBe(909170.83);
    expect(acharLinha(ws, "TOTAL DA TAXA DE ADMINISTRAÇÃO")!.getCell(2).value).toBe(136375.62);
    expect(acharLinha(ws, "VALOR TOTAL INVESTIDO")!.getCell(2).value).toBe(1045546.45);
  });

  it("a etapa da taxa CONTINUA na listagem", async () => {
    // O pedido foi separar só o fechamento: a lista fica exatamente igual.
    const ws = (await abrir(await montarPlanilhaDaProposta(comTaxa(), "resumida"))).worksheets[0];
    expect(acharLinha(ws, "TAXA DE ADM")!.getCell(2).value).toBe(136375.62);
  });

  it("idem na detalhada", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(comTaxa(), "detalhada"))).worksheets[0];
    expect(acharLinha(ws, "TOTAL DA OBRA")!.getCell(5).value).toBe(909170.83);
    expect(acharLinha(ws, "VALOR TOTAL INVESTIDO")!.getCell(5).value).toBe(1045546.45);
  });

  it("sem taxa, volta a ser uma linha só", async () => {
    const ws = (await abrir(await montarPlanilhaDaProposta(proposta(), "resumida"))).worksheets[0];
    expect(acharLinha(ws, "TOTAL")).not.toBeNull();
    expect(acharLinha(ws, "TOTAL DA OBRA")).toBeNull();
    expect(acharLinha(ws, "VALOR TOTAL INVESTIDO")).toBeNull();
  });
});
