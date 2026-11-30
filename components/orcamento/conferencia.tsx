"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { chaveDaEtapa, etapaConferida } from "@/lib/orcamento/conferencia";

/**
 * "Já conferi esta etapa" — a marcação que diz onde a revisão parou.
 *
 * Revisar um orçamento é ler de quatrocentas a duas mil linhas conferindo
 * quantidade e preço de cada uma, em várias sentadas. O que faltava não era
 * jeito de editar: era jeito de saber ONDE SE PAROU. Sem isso, quem volta
 * depois do almoço recomeça pelo começo ou aposta na memória.
 *
 * A marcação do ITEM é só apoio para não se perder na linha; a da ETAPA é o que
 * importa, e ela é derivada: a etapa fica conferida quando todos os itens dela
 * estão. Marcar a etapa marca os itens de uma vez, que é como a conferência
 * acontece de fato — lê-se o bloco, confere-se o bloco.
 *
 * MORA NO NAVEGADOR, não no banco. É rascunho de leitura, não dado do
 * orçamento: ninguém mais precisa ver, e cada clique virando ida ao banco
 * custaria uns 400 ms numa tela em que se clica dezenas de vezes seguidas. O
 * preço é que a marcação não acompanha quem troca de computador. Se um dia
 * precisar acompanhar, o lugar certo é uma tabela própria — não uma coluna em
 * `orcamento_itens`, que guarda o orçamento e não quem o leu.
 */

type Estado = {
  /** A conferência está ligada nesta lista? Decide se a coluna existe. */
  ativa: boolean;
  /**
   * Já leu o que estava guardado no navegador?
   *
   * Separado de `ativa` de propósito. A leitura só pode acontecer no cliente —
   * o servidor não tem como saber o que este navegador guardou, e adivinhar
   * renderizaria um HTML diferente do que o cliente monta. Então a COLUNA
   * aparece desde o primeiro desenho (senão o `colSpan` mudaria no meio e a
   * tabela pularia) e só as CORES esperam: antes de ler, a faixa da etapa fica
   * cinza como sempre foi, em vez de piscar salmão e virar verde.
   */
  pronta: boolean;
  marcados: ReadonlySet<string>;
  alternar: (chaves: readonly string[], marcar: boolean) => void;
  limpar: () => void;
};

/**
 * O conjunto vazio é SEMPRE o mesmo objeto, e isso não é economia.
 *
 * `useSyncExternalStore` compara os retornos por identidade: devolver um
 * `new Set()` novo a cada leitura faria o React concluir que a loja mudou,
 * redesenhar, ler de novo, e assim por diante. Serve também de retorno do
 * SERVIDOR, que não tem navegador para consultar — e é por ele que a tela sabe
 * que ainda não leu nada (ver `pronta`).
 */
const VAZIO: ReadonlySet<string> = new Set();

const SEM_CONFERENCIA: Estado = {
  ativa: false,
  pronta: false,
  marcados: VAZIO,
  alternar: () => {},
  limpar: () => {},
};

const Contexto = createContext<Estado>(SEM_CONFERENCIA);

export function useConferencia() {
  return useContext(Contexto);
}

/**
 * A marcação guardada no navegador, como uma loja que o React sabe observar.
 *
 * Ler `localStorage` num efeito e jogar no estado seria o caminho óbvio, e está
 * errado por dois motivos: provoca um segundo desenho em cascata logo depois da
 * montagem (o lint do projeto recusa) e tenta adivinhar no servidor o que só o
 * navegador sabe. `useSyncExternalStore` existe para exatamente isto — tem um
 * retorno próprio para o servidor e usa ESSE durante a hidratação, trocando
 * pelo verdadeiro quando o HTML já casou.
 *
 * O cache é o que torna a leitura comparável por identidade: sem ele, cada
 * leitura devolveria um conjunto novo e o React redesenharia sem parar.
 */
function criarArmazem(chave: string | null) {
  let cache: ReadonlySet<string> | null = null;
  const ouvintes = new Set<() => void>();

  return {
    assinar(ouvinte: () => void) {
      ouvintes.add(ouvinte);
      return () => {
        ouvintes.delete(ouvinte);
      };
    },
    ler(): ReadonlySet<string> {
      if (!chave) return VAZIO;
      if (cache) return cache;
      try {
        const guardado = localStorage.getItem(chave);
        const lista: unknown = guardado ? JSON.parse(guardado) : [];
        cache = new Set(
          Array.isArray(lista) ? lista.filter((x): x is string => typeof x === "string") : []
        );
      } catch {
        // Janela privada, ou navegador com dados de site bloqueados. A tela
        // funciona igual, só não lembra.
        cache = new Set<string>();
      }
      return cache;
    },
    escrever(proximo: ReadonlySet<string>) {
      cache = proximo;
      if (chave) {
        try {
          localStorage.setItem(chave, JSON.stringify([...proximo]));
        } catch {
          // Sem espaço ou sem permissão: perder a marcação é aceitável,
          // derrubar a tela de edição do orçamento não.
        }
      }
      for (const ouvinte of ouvintes) ouvinte();
    },
  };
}

export function ConferenciaProvider({
  versaoId,
  children,
}: {
  /** A versão do orçamento; `null` desliga a conferência. */
  versaoId: string | null;
  children: ReactNode;
}) {
  /*
   * A chave é a VERSÃO, não a obra: cada revisão do orçamento começa com a
   * conferência limpa, porque ter conferido a revisão passada não diz nada
   * sobre esta.
   */
  const armazem = useMemo(
    () => criarArmazem(versaoId ? `ankora:orcamento-conferido:${versaoId}` : null),
    [versaoId]
  );

  const marcados = useSyncExternalStore(armazem.assinar, armazem.ler, () => VAZIO);

  const alternar = useCallback(
    (chaves: readonly string[], marcar: boolean) => {
      const proximo = new Set(armazem.ler());
      for (const k of chaves) {
        if (marcar) proximo.add(k);
        else proximo.delete(k);
      }
      armazem.escrever(proximo);
    },
    [armazem]
  );

  const limpar = useCallback(() => armazem.escrever(new Set<string>()), [armazem]);

  return (
    <Contexto.Provider
      value={{
        ativa: !!versaoId,
        // Durante a hidratação a loja devolve o conjunto vazio compartilhado;
        // qualquer outro conjunto significa que o navegador já foi lido.
        pronta: marcados !== VAZIO,
        marcados,
        alternar,
        limpar,
      }}
    >
      {children}
    </Contexto.Provider>
  );
}

/** Quanto da etapa já foi conferido, e se ela conta como conferida. */
export function useEtapaConferida(etapa: string, idsDosItens: readonly string[]) {
  const { ativa, pronta, marcados } = useConferencia();
  const conferidos = idsDosItens.reduce((n, id) => n + (marcados.has(id) ? 1 : 0), 0);
  return {
    ativa,
    /** Só depois de ler o navegador vale pintar — ver `pronta` no Estado. */
    pintar: ativa && pronta,
    conferida: etapaConferida(marcados, etapa, idsDosItens),
    conferidos,
    total: idsDosItens.length,
  };
}

/** A marcação de uma linha. Apoio para não se perder, nada mais. */
export function CheckboxItem({ id, rotulo }: { id: string; rotulo: string }) {
  const { ativa, marcados, alternar } = useConferencia();
  if (!ativa) return null;

  return (
    <Checkbox
      checked={marcados.has(id)}
      onCheckedChange={(m) => alternar([id], m === true)}
      aria-label={`Já conferi: ${rotulo}`}
    />
  );
}

/** A marcação da etapa, que marca ou desmarca os itens dela de uma vez. */
export function CheckboxEtapa({
  etapa,
  idsDosItens,
}: {
  etapa: string;
  idsDosItens: readonly string[];
}) {
  const { ativa, alternar } = useConferencia();
  const { conferida } = useEtapaConferida(etapa, idsDosItens);
  if (!ativa) return null;

  return (
    <Checkbox
      checked={conferida}
      onCheckedChange={(m) => alternar([chaveDaEtapa(etapa), ...idsDosItens], m === true)}
      aria-label={
        conferida ? `Desmarcar a etapa ${etapa} inteira` : `Já conferi a etapa ${etapa} inteira`
      }
    />
  );
}

/**
 * "7/15 conferidos" ao lado do nome da etapa.
 *
 * Só no MEIO do caminho: em 0 de 15 e em 15 de 15 a cor da faixa já diz tudo, e
 * repetir em número seria ruído em vinte linhas ao mesmo tempo.
 */
export function ContadorConferidos({
  etapa,
  idsDosItens,
}: {
  etapa: string;
  idsDosItens: readonly string[];
}) {
  const { pintar, conferidos, total } = useEtapaConferida(etapa, idsDosItens);
  if (!pintar || !total || conferidos === 0 || conferidos === total) return null;

  return (
    <span className="text-xs font-normal text-muted-foreground tabular-nums">
      {conferidos}/{total} conferidos
    </span>
  );
}

/** O placar da revisão, acima da tabela. */
export function ResumoConferencia({
  etapas,
}: {
  etapas: readonly { etapa: string; ids: string[] }[];
}) {
  const { ativa, pronta, marcados, limpar } = useConferencia();
  if (!ativa) return null;

  const conferidas = etapas.filter(({ etapa, ids }) => etapaConferida(marcados, etapa, ids)).length;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">
        Marque o que já conferiu. A faixa da etapa fica{" "}
        <span className="rounded bg-sucesso/15 px-1 font-medium text-sucesso">verde</span> quando
        todos os itens dela estão conferidos e{" "}
        <span className="rounded bg-destructive/15 px-1 font-medium text-destructive">salmão</span>{" "}
        enquanto falta algum. A marcação fica neste navegador.
      </p>
      <div className="flex items-center gap-2">
        {pronta && (
          <span className="text-xs font-medium tabular-nums">
            {conferidas} de {etapas.length} {etapas.length === 1 ? "etapa" : "etapas"}
          </span>
        )}
        {conferidas > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={limpar}>
            <Eraser className="size-4" aria-hidden /> Limpar marcações
          </Button>
        )}
      </div>
    </div>
  );
}
