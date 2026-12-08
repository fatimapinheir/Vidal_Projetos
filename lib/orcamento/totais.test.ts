import { describe, it, expect } from "vitest";
import { ehTaxaDeAdministracao, totaisDe, totaisDosItens, centavos } from "./totais";

const item = (etapa: string | null, preco_total: number) => ({ etapa, preco_total });

describe("ehTaxaDeAdministracao", () => {
  it("reconhece como a etapa aparece escrita de verdade", () => {
    expect(ehTaxaDeAdministracao("19. TAXA DE ADM")).toBe(true);
    expect(ehTaxaDeAdministracao("Taxa de Administração")).toBe(true);
    expect(ehTaxaDeAdministracao("TAXA ADM")).toBe(true);
    expect(ehTaxaDeAdministracao("08. TAXA DE ADMINISTRACAO")).toBe(true);
  });

  it("não abocanha taxa de outra coisa", () => {
    expect(ehTaxaDeAdministracao("TAXA DE LIXO")).toBe(false);
    expect(ehTaxaDeAdministracao("ADMINISTRAÇÃO DO CANTEIRO")).toBe(false);
    expect(ehTaxaDeAdministracao("01. SERVIÇOS PRELIMINARES")).toBe(false);
    expect(ehTaxaDeAdministracao("SINTAXE")).toBe(false);
  });

  it("ausência não é taxa", () => {
    expect(ehTaxaDeAdministracao(null)).toBe(false);
    expect(ehTaxaDeAdministracao(undefined)).toBe(false);
    expect(ehTaxaDeAdministracao("")).toBe(false);
  });
});

describe("totaisDosItens", () => {
  it("separa obra, taxa e investido", () => {
    const t = totaisDosItens([
      item("01. SERVIÇOS PRELIMINARES", 19477.1),
      item("02. MÃO DE OBRA", 889693.73),
      item("19. TAXA DE ADM", 136375.62),
    ]);
    expect(t.obra).toBe(909170.83);
    expect(t.taxa).toBe(136375.62);
    expect(t.investido).toBe(1045546.45);
    expect(t.temTaxa).toBe(true);
  });

  it("sem etapa de taxa, obra e investido são o mesmo número", () => {
    // É o caso da CASA VIDAL ALPHA, que não tem a etapa.
    const t = totaisDosItens([item("01. A", 300), item("02. B", 266930.92)]);
    expect(t.temTaxa).toBe(false);
    expect(t.taxa).toBe(0);
    expect(t.obra).toBe(t.investido);
    expect(t.investido).toBe(267230.92);
  });

  it("item sem etapa entra na obra, não na taxa", () => {
    const t = totaisDosItens([item(null, 100), item("05. TAXA DE ADM", 10)]);
    expect(t.obra).toBe(100);
    expect(t.taxa).toBe(10);
  });

  it("lista vazia dá tudo zero, sem NaN", () => {
    const t = totaisDosItens([]);
    expect(t).toEqual({ obra: 0, taxa: 0, investido: 0, temTaxa: false });
  });

  /*
   * A invariante que protege o documento assinado: os três SEMPRE fecham,
   * porque a obra sai de uma subtração e não de uma soma paralela.
   */
  it("obra + taxa fecha com o investido, em qualquer combinação", () => {
    const casos = [
      [[item("01. A", 0.1), item("02. TAXA DE ADM", 0.2)]],
      [[item("01. A", 1234.56), item("02. TAXA ADM", 78.9)]],
      [[item("01. TAXA DE ADM", 50)]],
      [[item("01. A", 999999.99)]],
    ] as const;
    for (const [itens] of casos) {
      const t = totaisDosItens(itens);
      expect(centavos(t.obra + t.taxa)).toBe(t.investido);
    }
  });
});

describe("totaisDe", () => {
  it("dá o mesmo resultado somando etapas ou itens — é a razão de existir", () => {
    const itens = [
      item("01. A", 100),
      item("01. A", 200),
      item("09. TAXA DE ADM", 45.5),
    ];
    const porItem = totaisDosItens(itens);
    const porEtapa = totaisDe([
      { etapa: "01. A", valor: 300 },
      { etapa: "09. TAXA DE ADM", valor: 45.5 },
    ]);
    expect(porItem).toEqual(porEtapa);
  });
});
