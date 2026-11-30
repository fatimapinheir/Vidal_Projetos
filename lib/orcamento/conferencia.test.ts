import { describe, it, expect } from "vitest";
import { chaveDaEtapa, etapaConferida } from "./conferencia";

const marcas = (...chaves: string[]) => new Set(chaves);

describe("chaveDaEtapa", () => {
  /*
   * A chave ignora o número DE PROPÓSITO: renumerar muda "11. FORRO" para
   * "08. FORRO", e uma chave com número perderia a marcação exatamente no
   * momento em que a pessoa está mexendo no roteiro.
   */
  it("não muda quando a etapa é renumerada", () => {
    expect(chaveDaEtapa("11. FORRO")).toBe(chaveDaEtapa("08. FORRO"));
  });

  it("separa etapas de nomes diferentes", () => {
    expect(chaveDaEtapa("11. FORRO")).not.toBe(chaveDaEtapa("11. PISOS"));
  });
});

describe("etapaConferida", () => {
  it("fica conferida quando todos os itens estão", () => {
    expect(etapaConferida(marcas("a", "b"), "01. X", ["a", "b"])).toBe(true);
  });

  it("não fica conferida faltando um", () => {
    expect(etapaConferida(marcas("a"), "01. X", ["a", "b"])).toBe(false);
  });

  it("marcar a etapa não basta se os itens não estão marcados", () => {
    // Quem manda são os itens. Marcar a etapa marca os itens junto — não é um
    // atalho que os dispensa.
    expect(etapaConferida(marcas(chaveDaEtapa("01. X")), "01. X", ["a"])).toBe(false);
  });

  it("etapa VAZIA segue a própria marca", () => {
    expect(etapaConferida(marcas(), "01. X", [])).toBe(false);
    expect(etapaConferida(marcas(chaveDaEtapa("01. X")), "01. X", [])).toBe(true);
  });

  it("etapa vazia NÃO nasce conferida", () => {
    // O caso que o `every` sozinho erraria: todo conjunto vazio satisfaz
    // qualquer condição, e a etapa recém-criada apareceria verde.
    expect(etapaConferida(marcas("a", "b", "c"), "20. NOVA", [])).toBe(false);
  });

  it("a marcação sobrevive à renumeração da etapa", () => {
    const antes = marcas("a", "b");
    expect(etapaConferida(antes, "11. FORRO", ["a", "b"])).toBe(true);
    expect(etapaConferida(antes, "08. FORRO", ["a", "b"])).toBe(true);
  });
});
