"use client";

import Link from "next/link";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Exportar o orçamento: dois conteúdos × dois formatos.
 *
 * RESUMIDA é a proposta que vai ao cliente — uma linha por etapa, no desenho
 * que a A2 fazia à mão no Canva. DETALHADA abre cada etapa nos itens, e é
 * documento de trabalho: serve para conferir com o cliente item a item, ou para
 * mandar a um fornecedor.
 *
 * Quatro opções num menu, e não quatro botões na tela: elas são a mesma ação
 * com dois eixos de escolha, e quatro botões lado a lado pediriam que a pessoa
 * lesse os quatro rótulos para achar o que quer.
 *
 * O PDF abre em aba nova (`target="_blank"`) porque a página de proposta chama
 * a impressão: abrindo na mesma aba, voltar ao orçamento seria um passo extra
 * depois de salvar. O Excel é download direto — não há o que ver no navegador.
 */
export function ExportarOrcamento({
  obraId,
  versaoId,
  rotulo = "Exportar",
}: {
  obraId: string;
  versaoId: string;
  rotulo?: string;
}) {
  const base = `/obras/${obraId}/orcamento/proposta`;
  const query = `?v=${versaoId}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="outline" size="sm">
            <Download className="size-4" />
            {rotulo}
          </Button>
        }
      />
      {/*
        Cada bloco é um `DropdownMenuGroup` porque o rótulo EXIGE um: no Base UI
        o `GroupLabel` lê o contexto do grupo e lança sem ele ("MenuGroupContext
        is missing"). Não é só semântica de leitor de tela — sem o grupo, a tela
        quebra.
      */}
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Resumida — uma linha por etapa</DropdownMenuLabel>
          <DropdownMenuItem
            render={
              <Link href={`${base}/resumida${query}`} target="_blank" rel="noopener">
                <FileText className="size-4" /> Proposta em PDF
              </Link>
            }
          />
          <DropdownMenuItem
            render={
              <a href={`${base}/resumida/planilha${query}`}>
                <FileSpreadsheet className="size-4" /> Proposta em Excel
              </a>
            }
          />
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuLabel>Detalhada — com todos os itens</DropdownMenuLabel>
          <DropdownMenuItem
            render={
              <Link href={`${base}/detalhada${query}`} target="_blank" rel="noopener">
                <FileText className="size-4" /> Orçamento em PDF
              </Link>
            }
          />
          <DropdownMenuItem
            render={
              <a href={`${base}/detalhada/planilha${query}`}>
                <FileSpreadsheet className="size-4" /> Orçamento em Excel
              </a>
            }
          />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
