import { describe, it, expect } from "vitest";
import {
  agruparProposta,
  totalDaProposta,
  linhaDaConstrucao,
  arquivoDaProposta,
  tituloDaProposta,
  ehModoProposta,
  paginarEtapas,
  fatiar,
  tamanhoDoTitulo,
  ehTaxaDeAdministracao,
  totaisDaProposta,
  moeda,
  type ItemDaProposta,
} from "./proposta";

/** Mesmo arredondamento do módulo, para o teste comparar o que ele compara. */
const centavosDe = (v: number) => Math.round(v * 100) / 100;

const item = (parcial: Partial<ItemDaProposta>): ItemDaProposta => ({
  id: crypto.randomUUID(),
  descricao: "Item",
  unidade: "VB",
  quantidade: 1,
  preco_unitario: 100,
  preco_total: 100,
  etapa: null,
  ...parcial,
});

describe("moeda", () => {
  it("usa o formato do modelo", () => {
    // O espaço depois do cifrão é um NBSP (U+00A0), que é o que o Intl põe —
    // e é também o que o modelo da A2 tem ali.
    expect(moeda(20000)).toBe("R$ 20.000,00");
    expect(moeda(1201315.56)).toBe("R$ 1.201.315,56");
  });
});

describe("agruparProposta", () => {
  it("segue a ordem do roteiro, não a dos itens", () => {
    const etapas = agruparProposta(
      [item({ etapa: "02. MÃO DE OBRA" }), item({ etapa: "01. SERVIÇOS PRELIMINARES" })],
      ["01. SERVIÇOS PRELIMINARES", "02. MÃO DE OBRA"]
    );
    expect(etapas.map((e) => e.titulo)).toEqual(["SERVIÇOS PRELIMINARES", "MÃO DE OBRA"]);
  });

  it("separa o número do título, como o modelo mostra", () => {
    const [etapa] = agruparProposta([], ["09. IMPERMEABILIZAÇÃO"]);
    expect(etapa.numero).toBe("09");
    expect(etapa.titulo).toBe("IMPERMEABILIZAÇÃO");
  });

  it("mantém a etapa declarada que ainda não tem item, com zero", () => {
    const [etapa] = agruparProposta([], ["05. PISCINA"]);
    expect(etapa.itens).toEqual([]);
    expect(etapa.total).toBe(0);
  });

  it("recolhe em 'Sem etapa' o item que não tem etapa", () => {
    const etapas = agruparProposta([item({ etapa: null, preco_total: 50 })], []);
    expect(etapas).toHaveLength(1);
    expect(etapas[0].nome).toBe("Sem etapa");
    expect(etapas[0].total).toBe(50);
  });

  it("soma cada etapa pelos itens dela", () => {
    const [etapa] = agruparProposta(
      [
        item({ etapa: "01. A", preco_total: 1000 }),
        item({ etapa: "01. A", preco_total: 234.56 }),
      ],
      ["01. A"]
    );
    expect(etapa.total).toBeCloseTo(1234.56, 2);
  });
});

describe("totalDaProposta", () => {
  it("fecha com a coluna que está acima dele", () => {
    const etapas = agruparProposta(
      [
        item({ etapa: "01. A", preco_total: 20000 }),
        item({ etapa: "02. B", preco_total: 375200 }),
        // Item sem etapa: entra no total, porque entra na tabela.
        item({ etapa: null, preco_total: 1000 }),
      ],
      ["01. A", "02. B"]
    );
    expect(totalDaProposta(etapas)).toBe(396200);
  });
});

describe("linhaDaConstrucao", () => {
  it("monta a linha do modelo", () => {
    expect(linhaDaConstrucao("Residencial", 254)).toBe("RESIDENCIAL COM 254,00 M²");
  });

  it("omite o que falta, em vez de escrever um traço", () => {
    expect(linhaDaConstrucao("Residencial", null)).toBe("RESIDENCIAL");
    expect(linhaDaConstrucao(null, 254)).toBe("254,00 M²");
    expect(linhaDaConstrucao(null, null)).toBeNull();
    expect(linhaDaConstrucao("   ", null)).toBeNull();
  });
});

describe("tituloDaProposta", () => {
  it("vira o nome do PDF que o navegador sugere", () => {
    expect(tituloDaProposta("CASA THAIS E RAFA", "resumida")).toBe(
      "Proposta — CASA THAIS E RAFA"
    );
    expect(tituloDaProposta("CASA THAIS E RAFA", "detalhada")).toBe(
      "Orçamento detalhado — CASA THAIS E RAFA"
    );
  });
});

describe("arquivoDaProposta", () => {
  it("tira acento e espaço — Content-Disposition só promete ASCII", () => {
    expect(arquivoDaProposta("CASA THAIS E RAFA", "resumida")).toBe(
      "PROPOSTA-CASA-THAIS-E-RAFA.xlsx"
    );
    expect(arquivoDaProposta("Construção Nº 3", "detalhada")).toBe(
      "ORCAMENTO-DETALHADO-CONSTRUCAO-N-3.xlsx"
    );
  });

  it("não deixa traço sobrando nas pontas", () => {
    expect(arquivoDaProposta("  — obra —  ", "resumida")).toBe("PROPOSTA-OBRA.xlsx");
  });
});

describe("ehModoProposta", () => {
  it("só aceita os dois modos", () => {
    expect(ehModoProposta("resumida")).toBe(true);
    expect(ehModoProposta("detalhada")).toBe(true);
    expect(ehModoProposta("completa")).toBe(false);
  });
});

describe("paginarEtapas", () => {
  it("nada não vira folha nenhuma", () => {
    expect(paginarEtapas(0)).toEqual([]);
    expect(paginarEtapas(-3)).toEqual([]);
  });

  it("cabendo numa folha só, o limite é o da ÚLTIMA — ela carrega a assinatura", () => {
    expect(paginarEtapas(9)).toEqual([9]);
    // 10 já não cabe junto com o TOTAL e a assinatura.
    expect(paginarEtapas(10)).not.toEqual([10]);
  });

  it("as 20 etapas da CASA THAIS E RAFA cabem em duas folhas, como o modelo", () => {
    expect(paginarEtapas(20)).toEqual([11, 9]);
  });

  it("as 19 da BRENA E THIAGO também", () => {
    expect(paginarEtapas(19)).toEqual([11, 8]);
  });

  it("nunca deixa a última folha maior do que o rodapé permite", () => {
    for (let n = 1; n <= 120; n++) {
      const folhas = paginarEtapas(n);
      expect(folhas[folhas.length - 1]).toBeLessThanOrEqual(9);
    }
  });

  it("nunca perde nem inventa linha", () => {
    for (let n = 1; n <= 120; n++) {
      const soma = paginarEtapas(n).reduce((a, b) => a + b, 0);
      expect(soma).toBe(n);
    }
  });

  it("nunca devolve folha vazia", () => {
    for (let n = 1; n <= 120; n++) {
      expect(paginarEtapas(n).every((f) => f > 0)).toBe(true);
    }
  });
});

describe("fatiar", () => {
  it("corta nos tamanhos pedidos", () => {
    expect(fatiar(["a", "b", "c", "d"], [1, 3])).toEqual([["a"], ["b", "c", "d"]]);
  });

  it("devolve as etapas na mesma ordem, sem repetir nem perder", () => {
    const etapas = Array.from({ length: 20 }, (_, i) => i);
    const folhas = fatiar(etapas, paginarEtapas(20));
    expect(folhas.flat()).toEqual(etapas);
  });
});

describe("tamanhoDoTitulo", () => {
  it("dá ao nome curto o corpo do modelo", () => {
    expect(tamanhoDoTitulo("RAFA & THAYS")).toBe(15);
  });

  it("encolhe conforme o nome cresce", () => {
    const nomes = ["CASA X", "BRENA E THIAGO", "CASA THAIS E RAFA", "CONDOMÍNIO RESIDENCIAL ALPHA"];
    const tamanhos = nomes.map(tamanhoDoTitulo);
    for (let i = 1; i < tamanhos.length; i++) {
      expect(tamanhos[i]).toBeLessThanOrEqual(tamanhos[i - 1]);
    }
  });

  it("o nome nunca passa da largura útil da faixa", () => {
    /*
     * 150 mm é o que sobra da faixa depois da logo e das margens. A largura de
     * um caractere maiúsculo em Poppins Bold gira em torno de 0,62 do corpo —
     * é estimativa, e é de propósito: o ponto do teste não é prever o pixel,
     * é impedir que alguém mexa nos degraus e deixe um nome comprido estourar.
     */
    const nomes = [
      "A",
      "CASA X",
      "RAFA & THAYS",
      "BRENA E THIAGO",
      "CASA THAIS E RAFA",
      "CASA VIDAL ALPHA",
      "CONDOMÍNIO RESIDENCIAL ALPHAVILLE CEARÁ",
      "OBRA COM UM NOME ABSURDAMENTE LONGO PARA TESTAR O LIMITE",
      "X".repeat(200),
    ];
    for (const nome of nomes) {
      expect(nome.length * tamanhoDoTitulo(nome) * 0.62).toBeLessThanOrEqual(150);
    }
  });
});

describe("arredondamento", () => {
  /*
   * Os 175 itens da CASA THAIS E RAFA somam 1.044.279,9799999999 em ponto
   * flutuante. O formato de moeda esconde a cauda no PDF, mas a célula da
   * planilha guarda o número cru.
   */
  it("o total não carrega cauda de ponto flutuante", () => {
    const itens = Array.from({ length: 3 }, (_, i) =>
      item({ etapa: "01. A", preco_total: [0.1, 0.2, 1249.38][i] })
    );
    const etapas = agruparProposta(itens, ["01. A"]);
    expect(etapas[0].total).toBe(1249.68);
    expect(totalDaProposta(etapas)).toBe(1249.68);
  });

  it("o total é a soma das etapas, ao centavo", () => {
    const etapas = agruparProposta(
      [
        item({ etapa: "01. A", preco_total: 19477.1 }),
        item({ etapa: "02. B", preco_total: 10791.58 }),
        item({ etapa: "03. C", preco_total: 19839.2 }),
      ],
      ["01. A", "02. B", "03. C"]
    );
    expect(totalDaProposta(etapas)).toBe(50107.88);
  });
});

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
});

describe("totaisDaProposta", () => {
  const comTaxa = () =>
    agruparProposta(
      [
        item({ etapa: "01. OBRA", preco_total: 909170.83 }),
        item({ etapa: "19. TAXA DE ADM", preco_total: 136375.62 }),
      ],
      ["01. OBRA", "19. TAXA DE ADM"]
    );

  it("separa a obra da taxa", () => {
    const t = totaisDaProposta(comTaxa());
    expect(t.obra).toBe(909170.83);
    expect(t.taxa).toBe(136375.62);
    expect(t.temTaxa).toBe(true);
  });

  it("o investido é a soma dos outros dois, ao centavo", () => {
    const t = totaisDaProposta(comTaxa());
    expect(t.investido).toBe(1045546.45);
    expect(centavosDe(t.obra + t.taxa)).toBe(t.investido);
  });

  it("sem etapa de taxa, não há o que detalhar", () => {
    const t = totaisDaProposta(agruparProposta([item({ etapa: "01. OBRA", preco_total: 500 })], ["01. OBRA"]));
    expect(t.temTaxa).toBe(false);
    expect(t.taxa).toBe(0);
    expect(t.obra).toBe(500);
    expect(t.investido).toBe(500);
  });

  it("mais de uma etapa de taxa soma todas", () => {
    const t = totaisDaProposta(
      agruparProposta(
        [
          item({ etapa: "01. OBRA", preco_total: 100 }),
          item({ etapa: "02. TAXA DE ADM", preco_total: 10 }),
          item({ etapa: "03. TAXA DE ADMINISTRAÇÃO EXTRA", preco_total: 5 }),
        ],
        ["01. OBRA", "02. TAXA DE ADM", "03. TAXA DE ADMINISTRAÇÃO EXTRA"]
      )
    );
    expect(t.taxa).toBe(15);
    expect(t.obra).toBe(100);
  });

  /*
   * O total da obra sai de uma SUBTRAÇÃO, e não de uma soma das etapas que
   * sobraram. É o que garante que os três números fechem entre si mesmo se uma
   * etapa escapar do agrupamento — o rodapé nunca mostra uma conta que não bate.
   */
  it("os três fecham sempre, para qualquer combinação", () => {
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1234.56, 78.9], [0.1, 0.2]]) {
      const t = totaisDaProposta(
        agruparProposta(
          [item({ etapa: "01. OBRA", preco_total: a }), item({ etapa: "02. TAXA DE ADM", preco_total: b })],
          ["01. OBRA", "02. TAXA DE ADM"]
        )
      );
      expect(centavosDe(t.obra + t.taxa)).toBe(t.investido);
    }
  });
});
