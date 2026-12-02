import type { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buscarTodasAsLinhas } from "@/lib/supabase/buscar-tudo";
import { formatarEndereco } from "@/lib/obra-cadastro";
import {
  agruparProposta,
  linhaDaConstrucao,
  totaisDaProposta,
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
  /** Obra, taxa de administração e investido — ver `totaisDaProposta`. */
  totais: { obra: number; taxa: number; investido: number; temTaxa: boolean };
  /** Quem assina a proposta — ver `assinanteDaProposta`. */
  responsavel: {
    nome: string;
    cargo: string | null;
    crea: string | null;
    telefone: string | null;
  };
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

/**
 * Quem assina a proposta.
 *
 * NÃO é o responsável técnico, e essa foi a correção de 02/12/2026: o
 * orçamento é negociação financeira, e quem fecha preço é o dono da
 * construtora. Na A2 são duas pessoas — Ardiles assina a proposta, Thiago
 * assina o RDO.
 *
 * Quem é fica em `profiles.assina_propostas`, que admite no máximo um (0088).
 * Sem ninguém marcado, cai no responsável técnico da obra: é o comportamento
 * certo para uma instalação onde a mesma pessoa faz as duas coisas, e evita que
 * a proposta saia sem assinatura nenhuma enquanto alguém não configura.
 *
 * Pelo client administrativo, como no RDO: o bucket `assinaturas` só libera o
 * arquivo para o dono, e `profiles` de outra pessoa é invisível ao cliente.
 */
async function assinanteDaProposta(
  admin: ReturnType<typeof createAdminClient>,
  responsavelTecnicoId: string | null
) {
  const { data: designado } = await admin
    .from("profiles")
    .select("nome, cargo, crea, telefone, assinatura_path, logo_path")
    .eq("assina_propostas", true)
    .maybeSingle();

  if (designado) return designado;
  if (!responsavelTecnicoId) return null;

  const { data: tecnico } = await admin
    .from("profiles")
    .select("nome, cargo, crea, telefone, assinatura_path, logo_path")
    .eq("id", responsavelTecnicoId)
    .maybeSingle();

  return tecnico;
}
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
  const assinante = await assinanteDaProposta(admin, obra.responsavel_tecnico_id);

  let responsavel = {
    nome: "—",
    cargo: null as string | null,
    crea: null as string | null,
    telefone: null as string | null,
  };
  let assinaturaUrl: string | null = null;

  if (assinante) {
    responsavel = {
      nome: assinante.nome,
      cargo: assinante.cargo,
      crea: assinante.crea,
      telefone: assinante.telefone,
    };
    if (assinante.assinatura_path) {
      const { data: url } = await admin.storage
        .from("assinaturas")
        .createSignedUrl(assinante.assinatura_path, 60 * 30);
      assinaturaUrl = url?.signedUrl ?? null;
    }
  }

  /*
   * A LOGO não vem de quem assina — vem da empresa.
   *
   * São coisas diferentes, e misturá-las foi o que fez a proposta sair sem
   * marca quando quem assina não tem logo no perfil (é o caso do Ardiles). A
   * `logo_da_empresa` (0051) já responde "qual é a marca desta instalação",
   * e é a mesma que o menu e o RDO usam.
   *
   * URL pública, não assinada: o bucket `logos` é público, e uma proposta
   * salva em PDF e reaberta semanas depois continua mostrando a marca — com
   * link assinado, a imagem morreria junto com a validade dele.
   */
  const { data: empresa } = await admin.rpc("logo_da_empresa");
  const logoPath = (Array.isArray(empresa) ? empresa[0] : empresa)?.logo_path ?? null;
  const logoEmpresaUrl = logoPath
    ? admin.storage.from("logos").getPublicUrl(logoPath).data.publicUrl
    : null;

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
    totais: totaisDaProposta(etapas),
    responsavel,
    assinaturaUrl,
    logoEmpresaUrl,
  };
}
