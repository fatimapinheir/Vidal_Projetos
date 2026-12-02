import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/require-role";
import { carregarProposta } from "@/lib/orcamento/carregar-proposta";
import { ehModoProposta, tituloDaProposta } from "@/lib/orcamento/proposta";
import { PropostaDocumento } from "@/components/orcamento/proposta-documento";

type Parametros = {
  params: Promise<{ obraId: string; modo: string }>;
  searchParams: Promise<{ v?: string }>;
};

/**
 * O título da página É o nome do arquivo PDF.
 *
 * O PDF sai da impressão do navegador, e o navegador sugere o `document.title`
 * como nome do arquivo — mesmo caminho do RDO. Sem isto o cliente receberia
 * "obras-071a0960-3559-....pdf".
 */
export async function generateMetadata({ params }: Parametros): Promise<Metadata> {
  const { obraId, modo } = await params;
  if (!ehModoProposta(modo)) return {};

  const supabase = await createClient();
  const { data: obra } = await supabase
    .from("obras")
    .select("nome")
    .eq("id", obraId)
    .maybeSingle();

  return obra ? { title: tituloDaProposta(obra.nome, modo) } : {};
}

/**
 * A proposta de orçamento, pronta para virar PDF.
 *
 * A VERSÃO vem na URL (`?v=`), e não é descoberta pelo status, porque a tela do
 * orçamento tem rascunho e ativa ao mesmo tempo: o botão vive dentro do bloco
 * de cada um, e exportar o rascunho é o caso normal — manda-se a proposta e
 * ativa-se o orçamento quando ela é aceita.
 *
 * Sem `?v=`, cai na ativa. É o que faz um link colado sem a query continuar
 * mostrando algo coerente em vez de um 404.
 */
export default async function PropostaPage({ params, searchParams }: Parametros) {
  const { obraId, modo } = await params;
  if (!ehModoProposta(modo)) notFound();

  await requireRole("engenheiro");
  const supabase = await createClient();

  const { v } = await searchParams;
  let versaoId = v;

  if (!versaoId) {
    const { data: ativa } = await supabase
      .from("orcamento_versoes")
      .select("id")
      .eq("obra_id", obraId)
      .eq("status", "ativa")
      .maybeSingle();
    versaoId = ativa?.id;
  }

  if (!versaoId) notFound();

  const dados = await carregarProposta(supabase, obraId, versaoId);
  if (!dados) notFound();

  return <PropostaDocumento dados={dados} modo={modo} />;
}
