import { describe, it, expect } from "vitest";
import {
  semNumeroEtapa,
  numeroDaEtapa,
  comNumeroEtapa,
  renumerarEtapas,
  mesmaEtapa,
} from "./numeracao";

describe("semNumeroEtapa", () => {
  it("tira o prefixo numérico", () => {
    expect(semNumeroEtapa("09. IMPERMEABILIZAÇÃO")).toBe("IMPERMEABILIZAÇÃO");
    expect(semNumeroEtapa("1. FORRO")).toBe("FORRO");
    expect(semNumeroEtapa("100. ALGO")).toBe("ALGO");
  });

  it("não confunde ponto de nível com fim de número", () => {
    expect(semNumeroEtapa("1.2 SUBSOLO")).toBe("1.2 SUBSOLO");
  });

  it("não come número que é parte do nome", () => {
    expect(semNumeroEtapa("2 QUARTOS")).toBe("2 QUARTOS");
    expect(semNumeroEtapa("3º PAVIMENTO")).toBe("3º PAVIMENTO");
  });

  it("é idempotente", () => {
    expect(semNumeroEtapa(semNumeroEtapa("09. FORRO"))).toBe("FORRO");
  });
});

describe("numeroDaEtapa", () => {
  it("devolve só o número", () => {
    expect(numeroDaEtapa("09. FORRO")).toBe("09");
    expect(numeroDaEtapa("FORRO")).toBeNull();
    expect(numeroDaEtapa("1.2 SUBSOLO")).toBeNull();
  });
});

describe("comNumeroEtapa", () => {
  it("numera pela posição, com dois dígitos", () => {
    expect(comNumeroEtapa("FORRO", 1)).toBe("01. FORRO");
    expect(comNumeroEtapa("FORRO", 11)).toBe("11. FORRO");
    expect(comNumeroEtapa("FORRO", 100)).toBe("100. FORRO");
  });

  it("troca o número antigo em vez de empilhar", () => {
    expect(comNumeroEtapa("09. FORRO", 3)).toBe("03. FORRO");
    expect(comNumeroEtapa(comNumeroEtapa("09. FORRO", 3), 5)).toBe("05. FORRO");
  });

  it("etapa que era só um número não ganha espaço pendurado", () => {
    expect(comNumeroEtapa("05. ", 2)).toBe("02.");
  });
});

describe("renumerarEtapas", () => {
  /*
   * Os três casos abaixo são os três orçamentos de produção em 30/11/2026, e é
   * por eles que esta função existe. O estado "antes" foi lido do banco.
   */
  it("fecha os buracos que apagar etapa deixou", () => {
    expect(
      renumerarEtapas([
        "01. SERVIÇOS PRELIMINARES",
        "02. MÃO DE OBRA",
        "04. SUPRA-ESTRUTURA",
        "07. ESQUADRIAS DE MADEIRA",
      ])
    ).toEqual([
      "01. SERVIÇOS PRELIMINARES",
      "02. MÃO DE OBRA",
      "03. SUPRA-ESTRUTURA",
      "04. ESQUADRIAS DE MADEIRA",
    ]);
  });

  it("desfaz número repetido", () => {
    // A BRENA E THIAGO tinha DUAS etapas numeradas 19.
    expect(
      renumerarEtapas(["19. INSTALAÇÃO AR CONDICIONADO", "19. INSTALAÇÃO ESGOTO"])
    ).toEqual(["01. INSTALAÇÃO AR CONDICIONADO", "02. INSTALAÇÃO ESGOTO"]);
  });

  it("faz o número obedecer a posição, não o contrário", () => {
    // A CASA THAIS E RAFA tinha a "06. ACM" na 6ª posição, depois da 08.
    expect(
      renumerarEtapas([
        "08. ESQUADRIAS DE ALUMÍNIO",
        "06. ESQUADRIAS DE ACM",
      ])
    ).toEqual(["01. ESQUADRIAS DE ALUMÍNIO", "02. ESQUADRIAS DE ACM"]);
  });

  it("é idempotente", () => {
    const uma = renumerarEtapas(["04. A", "02. B", "09. C"]);
    expect(renumerarEtapas(uma)).toEqual(uma);
  });

  it("lista vazia continua vazia", () => {
    expect(renumerarEtapas([])).toEqual([]);
  });

  /*
   * O caso que obriga o banco a atualizar os itens em UM comando só: o nome
   * NOVO de uma etapa é o nome VELHO de outra. Em dois comandos, os itens das
   * duas acabariam na mesma etapa.
   */
  it("o nome novo de uma pode ser o nome velho de outra", () => {
    // Duas etapas de mesmo nome-base, trocadas de posição: a primeira passa a
    // se chamar exatamente como a segunda se chamava.
    const antes = ["02. A", "01. A"];
    const depois = renumerarEtapas(antes);
    expect(depois).toEqual(["01. A", "02. A"]);
    expect(antes).toContain(depois[0]);
    expect(antes).toContain(depois[1]);
  });
});

describe("mesmaEtapa", () => {
  it("ignora o número", () => {
    expect(mesmaEtapa("11. FORRO", "FORRO")).toBe(true);
    expect(mesmaEtapa("11. FORRO", "08. FORRO")).toBe(true);
  });

  it("ignora a caixa", () => {
    expect(mesmaEtapa("Fundação", "FUNDAÇÃO")).toBe(true);
  });

  it("não ignora o acento — são palavras diferentes", () => {
    expect(mesmaEtapa("Fundacao", "Fundação")).toBe(false);
  });

  it("nomes diferentes seguem diferentes", () => {
    expect(mesmaEtapa("19. INSTALAÇÃO ESGOTO", "19. INSTALAÇÃO AR CONDICIONADO")).toBe(false);
  });
});
