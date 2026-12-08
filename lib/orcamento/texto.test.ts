import { describe, it, expect } from "vitest";
import { emMaiusculas, emMaiusculasOuNulo } from "./texto";

describe("emMaiusculas", () => {
  it("sobe a caixa", () => {
    expect(emMaiusculas("Porta de correr 2 folhas")).toBe("PORTA DE CORRER 2 FOLHAS");
  });

  it("leva o acento junto", () => {
    expect(emMaiusculas("impermeabilização")).toBe("IMPERMEABILIZAÇÃO");
    expect(emMaiusculas("Porcelanato Ônix")).toBe("PORCELANATO ÔNIX");
    expect(emMaiusculas("concretagem à vista")).toBe("CONCRETAGEM À VISTA");
  });

  it("tira espaço das pontas e mantém o de dentro", () => {
    // Há descrição que usa espaçamento para alinhar medida; colapsar seria
    // outra normalização, não pedida.
    expect(emMaiusculas("  porta 80 x 210  ")).toBe("PORTA 80 X 210");
    expect(emMaiusculas("porta  80  x  210")).toBe("PORTA  80  X  210");
  });

  it("é idempotente — rodar duas vezes dá o mesmo", () => {
    const uma = emMaiusculas("Registro De Esfera, 32 mm");
    expect(emMaiusculas(uma)).toBe(uma);
  });

  it("não estraga número, medida nem símbolo", () => {
    expect(emMaiusculas('Registro 1/2" e 3/4"')).toBe('REGISTRO 1/2" E 3/4"');
    expect(emMaiusculas("Porcelanato 120x120 - Eliane")).toBe("PORCELANATO 120X120 - ELIANE");
    expect(emMaiusculas("Tubo DN50mm Série Normal")).toBe("TUBO DN50MM SÉRIE NORMAL");
  });
});

describe("emMaiusculasOuNulo", () => {
  it("preserva a ausência", () => {
    // Virar "" faria a etapa vazia aparecer como um grupo anônimo na lista,
    // em vez de o item cair em "Sem etapa".
    expect(emMaiusculasOuNulo(null)).toBeNull();
    expect(emMaiusculasOuNulo(undefined)).toBeNull();
    expect(emMaiusculasOuNulo("")).toBeNull();
    expect(emMaiusculasOuNulo("   ")).toBeNull();
  });

  it("sobe a caixa quando há texto", () => {
    expect(emMaiusculasOuNulo(" forro ")).toBe("FORRO");
  });
});
