import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/require-role";
import { carregarProposta } from "@/lib/orcamento/carregar-proposta";
import { montarPlanilhaDaProposta } from "@/lib/orcamento/planilha-proposta";
import { arquivoDaProposta, ehModoProposta } from "@/lib/orcamento/proposta";

/*
 * Node, e não Edge: a ExcelJS monta um zip e usa APIs de buffer que não
 * existem no runtime Edge.
 */
export const runtime = "nodejs";

/**
 * O .xlsx da proposta, montado na hora.
 *
 * Rota e não Server Action porque o resultado é um ARQUIVO: a action devolve
 * dados para a tela, e fazer o navegador salvar um anexo a partir dela
 * exigiria montar um blob no cliente. Aqui o `Content-Disposition` resolve com
 * um link comum.
 */
export async function GET(
  pedido: Request,
  { params }: { params: Promise<{ obraId: string; modo: string }> }
) {
  const { obraId, modo } = await params;
  if (!ehModoProposta(modo)) {
    return new Response("Modo de exportação desconhecido.", { status: 404 });
  }

  await requireRole("engenheiro");
  const supabase = await createClient();

  /*
   * Sem `?v=`, cai na ativa — mesma regra da página da proposta, para um link
   * colado sem a query continuar valendo.
   */
  let versaoId = new URL(pedido.url).searchParams.get("v") ?? undefined;
  if (!versaoId) {
    const { data: ativa } = await supabase
      .from("orcamento_versoes")
      .select("id")
      .eq("obra_id", obraId)
      .eq("status", "ativa")
      .maybeSingle();
    versaoId = ativa?.id;
  }

  if (!versaoId) {
    return new Response("Essa obra não tem orçamento para exportar.", { status: 404 });
  }

  const dados = await carregarProposta(supabase, obraId, versaoId);
  if (!dados) return new Response("Orçamento não encontrado.", { status: 404 });

  const conteudo = await montarPlanilhaDaProposta(dados, modo);

  return new Response(conteudo, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${arquivoDaProposta(dados.obraNome, modo)}"`,
      // Documento montado na hora a partir de dados que mudam: guardar seria
      // entregar o orçamento de ontem sem avisar.
      "Cache-Control": "no-store",
    },
  });
}
