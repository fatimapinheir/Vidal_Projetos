"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SinapiPicker } from "./sinapi-picker";
import {
  adicionarEtapaOrcamento,
  moverEtapaOrcamento,
  removerEtapaOrcamento,
} from "@/app/actions/orcamento";

/**
 * Botão de adicionar item dentro de uma etapa.
 *
 * O formulário abre colado na etapa e já com ela preenchida. Antes havia um
 * único campo de busca no topo e a etapa era digitada à mão em cada item — o
 * que, além de trabalhoso, produzia "Fundação" e "Fundacao" como etapas
 * diferentes.
 */
export function AdicionarItemNaEtapa({
  obraId,
  versaoId,
  etapa,
}: {
  obraId: string;
  versaoId: string;
  etapa: string;
}) {
  const [aberto, setAberto] = useState(false);

  if (!aberto) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setAberto(true)}>
        <Plus className="size-4" />
        Adicionar item
      </Button>
    );
  }

  return (
    <div className="w-full">
      <SinapiPicker
        obraId={obraId}
        versaoId={versaoId}
        etapa={etapa}
        onDone={() => setAberto(false)}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="mt-2"
        onClick={() => setAberto(false)}
      >
        Fechar
      </Button>
    </div>
  );
}

/**
 * Sobe ou desce a etapa uma posição no roteiro.
 *
 * Existe porque o NÚMERO passou a obedecer a posição. Sem isto a numeração
 * automática seria camisa de força: a ordem errada ganharia números novos e
 * continuaria errada — é o caso da "ESQUADRIAS DE ACM", que estava depois da
 * "ESQUADRIAS DE ALUMÍNIO" na CASA THAIS E RAFA.
 *
 * Duas setas e não arrastar: arrastar linha de tabela quer biblioteca, não
 * funciona bem no toque e não tem como ser usado por teclado. Vinte etapas se
 * reordenam em poucos cliques, e cada clique é uma operação atômica no banco —
 * se a página recarregar no meio, não existe meia reordenação.
 */
export function MoverEtapaButtons({
  obraId,
  versaoId,
  etapa,
  indice,
  total,
}: {
  obraId: string;
  versaoId: string;
  etapa: string;
  /** Posição no roteiro, de 0. -1 para etapa que não está declarada. */
  indice: number;
  total: number;
}) {
  const [pendente, setPendente] = useState(false);
  const router = useRouter();

  // Etapa fora do roteiro ("Sem etapa") não tem posição para mover.
  if (indice < 0 || total < 2) return null;

  async function mover(direcao: "cima" | "baixo") {
    setPendente(true);
    const r = await moverEtapaOrcamento(obraId, versaoId, etapa, direcao);
    setPendente(false);
    if (r.error) {
      toast.error(r.error);
      return;
    }
    router.refresh();
  }

  return (
    <span className="flex items-center">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => mover("cima")}
        disabled={pendente || indice === 0}
        aria-label={`Subir a etapa ${etapa}`}
      >
        <ChevronUp className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => mover("baixo")}
        disabled={pendente || indice === total - 1}
        aria-label={`Descer a etapa ${etapa}`}
      >
        <ChevronDown className="size-4" />
      </Button>
    </span>
  );
}

/** Remove a etapa do roteiro. A action recusa se ainda houver item dentro. */
export function RemoverEtapaButton({
  obraId,
  versaoId,
  etapa,
}: {
  obraId: string;
  versaoId: string;
  etapa: string;
}) {
  const [pendente, setPendente] = useState(false);
  const router = useRouter();

  async function remover() {
    setPendente(true);
    const r = await removerEtapaOrcamento(obraId, versaoId, etapa);
    setPendente(false);
    if (r.error) {
      toast.error(r.error);
      return;
    }
    router.refresh();
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={remover}
      disabled={pendente}
      aria-label={`Remover etapa ${etapa}`}
    >
      <Trash2 className="size-4" />
    </Button>
  );
}

/** Cria uma etapa vazia, para quem monta o roteiro sem usar template. */
export function NovaEtapaButton({ obraId, versaoId }: { obraId: string; versaoId: string }) {
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [pendente, setPendente] = useState(false);
  const router = useRouter();

  async function criar() {
    setPendente(true);
    const r = await adicionarEtapaOrcamento(obraId, versaoId, nome);
    setPendente(false);
    if (r.error) {
      toast.error(r.error);
      return;
    }
    setNome("");
    setAberto(false);
    router.refresh();
  }

  if (!aberto) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setAberto(true)}>
        <Plus className="size-4" />
        Nova etapa
      </Button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        value={nome}
        onChange={(e) => setNome(e.target.value)}
        placeholder="Nome da etapa"
        className="max-w-56 uppercase"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            criar();
          }
        }}
      />
      <Button type="button" size="sm" onClick={criar} disabled={pendente || !nome.trim()}>
        {pendente ? "Criando..." : "Criar"}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setAberto(false)}>
        Cancelar
      </Button>
    </div>
  );
}
