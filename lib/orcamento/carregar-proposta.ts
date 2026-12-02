import type { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buscarTodasAsLinhas } from "@/lib/supabase/buscar-tudo";
import { formatarEndereco } from "@/lib/obra-cadastro";
import {
  agruparProposta,
  linhaDaConstrucao,
  totalDaProposta,
  type EtapaDaProposta,
  type ItemDaProposta,
} from "./proposta";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type DadosProposta = {
  obraNome: string;
  cliente: string;
  endereco: string;
  construcao: string | null;
  /** O título da versão, para a proposta dizer de qual revisão ela saiu. */
  versaoTitulo: string | null;
  versaoStatus: string;
  etapas: EtapaDaProposta[];
  total: number;
  /** Quem assina: o responsável técnico da obra (0081), como no RDO. */
  responsavel: { nome: string; crea: string | null; telefone: string | null };
  assinaturaUrl: string | null;
  logoEmpresaUrl: string | null;
};

const COLUNAS_ITEM = "id, descricao, unidade, quantidade, preco_unitario, preco_total, etapa";

/**
 * Monta a proposta de uma versão do orçamento.
 *
 * As duas leituras fora da RLS são as MESMAS do RDO, pelo mesmo motivo
 * (`lib/diario/carregar-rdo.ts` explica em detalhe): o perfil de quem assina e
 * a imagem da assinatura só saem pelo client administrativo, porque o bucket
 * `assinaturas` libera o arquivo apenas para o dono. O que autoriza isso é a
 * ORDEM: quem chama já leu a versão do orçamento com a sessão do próprio
 * usuário e só chega aqui se a RLS devolveu a linha.
 *
 * A versão é passada por id, e não buscada pelo status: a tela do orçamento tem
 * rascunho e ativa ao mesmo tempo, e o botão de exportar fica dentro do bloco
 * de cada um. Proposta a partir do rascunho é o caso normal, não a exceção —
 * manda-se a proposta e ativa-se o orçamento quando ela é aceita.
 */
export async function carregarProposta(
  supabase: SupabaseClient,
  obraId: string,
  versaoId: string
): Promise<DadosProposta | null> {
  const [{ data: obra }, { data: versao }] = await Promise.all([
    supabase
      .from("obras")
      .select(
        "nome, logradouro, numero, complemento, bairro, cidade, uf, metragem_quadrada, responsavel_tecnico_id, obra_tipos(nome)"
      )
      .eq("id", obraId)
      .maybeSingle(),
    supabase
      .from("orcamento_versoes")
      .select("id, titulo, status, etapas, obra_id")
      .eq("id", versaoId)
      .maybeSingle(),
  ]);

  // A versão tem de ser DESTA obra: o id vem da URL, e sem esta conferência
  // trocar o id na barra de endereços imprimiria o orçamento de outra obra no
  // cabeçalho desta.
  if (!obra || !versao || versao.obra_id !== obraId) return null;

  const [{ linhas: itens }, { data: vinculos }] = await Promise.all([
    /*
     * Paginado, como em toda leitura de itens de orçamento: o PostgREST corta
     * em 1000 linhas sem avisar, e a proposta detalhada é exatamente o lugar
     * onde um corte silencioso faria mais estrago — o total sairia menor, com
     * cara de certo, num documento assinado.
     */
    buscarTodasAsLinhas<ItemDaProposta>((de, ate) =>
      supabase
        .from("orcamento_itens")
        .select(COLUNAS_ITEM)
        .eq("orcamento_versao_id", versaoId)
        .order("ordem")
        .order("id")
        .range(de, ate)
    ),
    supabase.from("obra_clientes").select("profiles(nome)").eq("obra_id", obraId),
  ]);

  const cliente =
    (vinculos ?? [])
      .map((v) => (v.profiles as unknown as { nome: string } | null)?.nome)
      .filter(Boolean)
      .join(" e ") || "—";

  const admin = createAdminClient();
  let responsavel = { nome: "—", crea: null as string | null, telefone: null as string | null };
  let assinaturaUrl: string | null = null;
  let logoEmpresaUrl: string | null = null;

  if (obra.responsavel_tecnico_id) {
    const { data: assinante } = await admin
      .from("profiles")
      .select("nome, crea, telefone, assinatura_path, logo_path")
      .eq("id", obra.responsavel_tecnico_id)
      .maybeSingle();

    if (assinante) {
      responsavel = {
        nome: assinante.nome,
        crea: assinante.crea,
        telefone: assinante.telefone,
      };
      if (assinante.assinatura_path) {
        const { data: url } = await admin.storage
          .from("assinaturas")
          .createSignedUrl(assinante.assinatura_path, 60 * 30);
        assinaturaUrl = url?.signedUrl ?? null;
      }
      /*
       * A logo por URL pública, não assinada — o bucket `logos` é público
       * (0051). Uma proposta salva em PDF e reaberta semanas depois continua
       * mostrando a marca; com link assinado, a imagem morreria junto com a
       * validade dele.
       */
      if (assinante.logo_path) {
        logoEmpresaUrl = admin.storage.from("logos").getPublicUrl(assinante.logo_path)
          .data.publicUrl;
      }
    }
  }

  const etapas = agruparProposta(itens, versao.etapas ?? []);
  const tipo = (obra.obra_tipos as unknown as { nome: string } | null)?.nome ?? null;

  return {
    obraNome: obra.nome,
    cliente,
    endereco: formatarEndereco(obra) ?? "—",
    construcao: linhaDaConstrucao(tipo, obra.metragem_quadrada),
    versaoTitulo: versao.titulo,
    versaoStatus: versao.status,
    etapas,
    total: totalDaProposta(etapas),
    responsavel,
    assinaturaUrl,
    logoEmpresaUrl,
  };
}
