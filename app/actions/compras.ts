"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/require-role";
import { subtotalDosItens, aplicarDescontoDaNota } from "@/lib/compras/total-item";
import { getSessao } from "@/lib/auth/sessao";
import { requireAuth } from "@/lib/auth/require-role";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  arquivosDaCompra,
  lerAnexosDoForm,
  salvarAnexosDaCompra,
} from "@/lib/compras/anexos";
import { etapaOrcamentoValida } from "@/lib/compras/etapa-orcamento";
import { hojeNoFuso } from "@/lib/fuso";
import { exigirPermissao, exigirPermissaoSeEngenheiro, pode } from "@/lib/auth/permissoes";

const parcelaSchema = z.object({
  valor: z.coerce.number().positive("Valor da parcela deve ser positivo."),
  data_vencimento: z.string().min(1, "Informe o vencimento da parcela."),
});

const compraSchema = z.object({
  fornecedor_id: z.uuid("Selecione um fornecedor."),
  descricao: z.string().min(1, "Descreva a ordem de compra."),
  forma_pagamento: z.enum([
    "dinheiro",
    "pix",
    "boleto",
    "cartao_credito",
    "cartao_debito",
    "transferencia",
    "cheque",
    "outro",
  ]),
  data_cotacao: z.string().min(1),
  // Opcional: nem toda ordem se encaixa numa categoria já cadastrada, e
  // forçar uma classificação errada é pior que não ter nenhuma.
  categoria_id: z.uuid().optional(),
  // Separado da categoria por ora: vai descer para o item, porque uma mesma
  // nota pode trazer material e serviço.
  tipo_item: z.enum(["material", "servico", "mao_de_obra"]).optional(),
  // Entrega da ORDEM. Era de cada parcela — ver a migração 0045.
  data_entrega_prevista: z.string().optional(),
  nota_fiscal_numero: z.string().trim().min(1).optional(),
  nota_fiscal_emissao: z.string().min(1).optional(),
  // Etapa do orçamento é texto livre validado contra a lista da versão ativa
  // na hora de gravar — ver `etapaOrcamentoValida`.
  orcamento_etapa: z.string().optional(),
});

const itemCompraSchema = z
  .object({
    orcamento_item_id: z.uuid().optional(),
    /**
     * Insumo do catálogo (0067). Nulo só no que foi gravado antes dele existir:
     * os 64 itens do backfill da 0069 e os gerados pela locação mensal. Item
     * novo sempre vem do catálogo — ver a 0070.
     */
    insumo_id: z.uuid().optional(),
    /*
     * `descricao` e `unidade` continuam vindo no item, mesmo com `insumo_id`.
     *
     * São CÓPIA do catálogo, não referência: renomear o insumo amanhã não pode
     * reescrever a nota de ontem, e apagá-lo não pode deixar a compra sem
     * dizer o que foi comprado.
     */
    descricao: z.string().min(1, "Descreva o item."),
    unidade: z.string().min(1, "Informe a unidade."),
    categoria_custo: z.enum(["material", "servico", "mao_de_obra"]).optional(),
    quantidade: z.coerce.number().positive("Quantidade deve ser maior que zero."),
    preco_unitario: z.coerce.number().min(0, "Preço unitário inválido."),
    desconto_tipo: z.enum(["valor", "percentual"]).optional(),
    desconto_valor: z.coerce.number().min(0).optional(),
  })
  .refine((item) => item.desconto_tipo !== "percentual" || (item.desconto_valor ?? 0) <= 100, {
    message: "Desconto percentual não pode passar de 100%.",
    path: ["desconto_valor"],
  });

const descontoNotaSchema = z
  .object({
    desconto_tipo: z.enum(["valor", "percentual"]).optional(),
    desconto_valor: z.coerce.number().min(0).optional(),
  })
  .refine((d) => d.desconto_tipo !== "percentual" || (d.desconto_valor ?? 0) <= 100, {
    message: "Desconto percentual não pode passar de 100%.",
    path: ["desconto_valor"],
  });


export type CompraFormState = { error: string | null };

type ParcelaInput = { valor: number; data_vencimento: string };
type ParseParcelasResult = { error: string; parcelas?: undefined } | { error?: undefined; parcelas: ParcelaInput[] };

function parseParcelas(formData: FormData): ParseParcelasResult {
  const parcelas: ParcelaInput[] = [];
  let index = 0;
  while (formData.has(`parcela_valor_${index}`)) {
    const parsed = parcelaSchema.safeParse({
      valor: formData.get(`parcela_valor_${index}`),
      data_vencimento: formData.get(`parcela_vencimento_${index}`),
    });
    if (!parsed.success) {
      const message: string = parsed.error.issues[0]?.message ?? "Parcela inválida.";
      return { error: message };
    }
    parcelas.push(parsed.data);
    index += 1;
  }
  return { parcelas };
}

/**
 * Confere que a etapa escolhida existe no orçamento ativo da obra.
 *
 * A coluna é texto — a etapa do orçamento é uma string, não uma tabela — então
 * sem esta checagem um valor digitado à mão criaria uma etapa fantasma que
 * aparece no comparativo com orçado zero e ninguém sabe de onde veio.
 *
 * Aceita tanto as etapas declaradas na versão quanto as que só existem em item
 * (vindas de importação de planilha): as duas aparecem na tela do orçamento.
 */

/**
 * Vincula (ou desvincula, com etapa vazia) uma ordem de compra já criada a uma
 * etapa do orçamento.
 *
 * Existe porque o vínculo é o que alimenta o comparativo orçado × comprado, e
 * as ordens criadas antes deste campo precisam poder ser classificadas sem
 * recriar nada.
 */
export async function definirEtapaOrcamento(compraId: string, etapaNome: string) {
  await requireRole("engenheiro");
  const supabase = await createClient();

  const { data: compra } = await supabase
    .from("compras")
    .select("obra_id")
    .eq("id", compraId)
    .maybeSingle();

  if (!compra) throw new Error("Ordem de compra não encontrada.");

  const etapa = await etapaOrcamentoValida(supabase, compra.obra_id, etapaNome || undefined);
  if (etapa.error) throw new Error(etapa.error);

  const { error } = await supabase
    .from("compras")
    .update({ orcamento_etapa: etapa.nome, updated_at: new Date().toISOString() })
    .eq("id", compraId);

  if (error) throw new Error("Não foi possível vincular a etapa.");

  revalidatePath(`/obras/${compra.obra_id}/compras`);
  revalidatePath(`/obras/${compra.obra_id}/compras/${compraId}`);
  revalidatePath(`/obras/${compra.obra_id}/orcamento`);
}

export async function createCompra(
  obraId: string,
  _prevState: CompraFormState,
  formData: FormData
): Promise<CompraFormState> {
  const profile = await requireRole("engenheiro");

  const parsed = compraSchema.safeParse({
    fornecedor_id: formData.get("fornecedor_id"),
    descricao: formData.get("descricao"),
    forma_pagamento: formData.get("forma_pagamento"),
    data_cotacao: formData.get("data_cotacao"),
    categoria_id: formData.get("categoria_id") || undefined,
    tipo_item: formData.get("tipo_item") || undefined,
    data_entrega_prevista: formData.get("data_entrega_prevista") || undefined,
    nota_fiscal_numero: formData.get("nota_fiscal_numero") || undefined,
    nota_fiscal_emissao: formData.get("nota_fiscal_emissao") || undefined,
    orcamento_etapa: formData.get("orcamento_etapa") || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const parcelasResult = parseParcelas(formData);
  if (parcelasResult.error !== undefined) return { error: parcelasResult.error };
  const { parcelas } = parcelasResult;

  if (!parcelas.length) {
    return { error: "Adicione ao menos uma parcela." };
  }

  const itensRaw = formData.get("itens");
  if (!itensRaw) return { error: "Adicione ao menos um item à ordem de compra." };

  let itens: z.infer<typeof itemCompraSchema>[];
  try {
    itens = z.array(itemCompraSchema).parse(JSON.parse(String(itensRaw)));
  } catch (err) {
    return { error: err instanceof z.ZodError ? err.issues[0]?.message ?? "Item inválido." : "Não foi possível interpretar os itens." };
  }
  if (!itens.length) return { error: "Adicione ao menos um item à ordem de compra." };

  const descontoNota = descontoNotaSchema.safeParse({
    desconto_tipo: formData.get("desconto_tipo") || undefined,
    desconto_valor: formData.get("desconto_valor") || undefined,
  });
  if (!descontoNota.success) {
    return { error: descontoNota.error.issues[0]?.message ?? "Desconto da nota inválido." };
  }

  /*
   * Confere se a soma das parcelas bate com o total: itens com desconto
   * individual, e o desconto da nota por cima. Mesma fórmula do gatilho
   * `recalcular_valor_compra`, agora importada em vez de reescrita.
   *
   * O desconto da nota era calculado chamando a conta do ITEM com
   * `quantidade: 1` e `preco_unitario: subtotal` — dava o número certo, mas
   * escondia que são dois descontos diferentes. `aplicarDescontoDaNota` diz o
   * que faz.
   */
  const subtotalItens = subtotalDosItens(itens);
  const valorTotalEsperado = aplicarDescontoDaNota(
    subtotalItens,
    descontoNota.data.desconto_tipo,
    descontoNota.data.desconto_valor
  );
  const valorParcelas = parcelas.reduce((sum, p) => sum + p.valor, 0);
  if (Math.abs(valorParcelas - valorTotalEsperado) > 0.01) {
    return {
      error: `A soma das parcelas (${valorParcelas.toFixed(2)}) precisa bater com o total da ordem de compra (${valorTotalEsperado.toFixed(2)}).`,
    };
  }

  const supabase = await createClient();

  const etapa = await etapaOrcamentoValida(supabase, obraId, parsed.data.orcamento_etapa);
  if (etapa.error) return { error: etapa.error };

  // Aprovação do cliente é opcional: se o engenheiro não marcar a exigência,
  // a compra já nasce aprovada por ele mesmo, sem travar esperando o cliente.
  const requerAprovacaoCliente = !!formData.get("requer_aprovacao_cliente");

  // Quando marcado, as parcelas dessa ordem só entram na lista de pagamentos
  // depois que o recebimento da mercadoria for confirmado.
  const pagamentoAposRecebimento = !!formData.get("pagamento_apos_recebimento");

  const { data: compra, error: compraError } = await supabase
    .from("compras")
    .insert({
      obra_id: obraId,
      fornecedor_id: parsed.data.fornecedor_id,
      descricao: parsed.data.descricao,
      forma_pagamento: parsed.data.forma_pagamento,
      data_cotacao: parsed.data.data_cotacao,
      valor_total: 0,
      desconto_tipo: descontoNota.data.desconto_tipo ?? null,
      desconto_valor: descontoNota.data.desconto_valor ?? 0,
      requer_aprovacao_cliente: requerAprovacaoCliente,
      pagamento_apos_recebimento: pagamentoAposRecebimento,
      orcamento_etapa: etapa.nome,
      categoria_id: parsed.data.categoria_id ?? null,
      tipo_item: parsed.data.tipo_item ?? null,
      data_entrega_prevista: parsed.data.data_entrega_prevista ?? null,
      nota_fiscal_numero: parsed.data.nota_fiscal_numero ?? null,
      nota_fiscal_emissao: parsed.data.nota_fiscal_emissao ?? null,
      status: requerAprovacaoCliente ? "cotada" : "aprovada",
      aprovado_por: requerAprovacaoCliente ? null : profile.id,
      aprovado_em: requerAprovacaoCliente ? null : new Date().toISOString(),
      criado_por: profile.id,
    })
    .select("id")
    .single();

  if (compraError || !compra) {
    return { error: "Não foi possível criar a ordem de compra." };
  }

  // O navegador já enviou os anexos ao Storage e manda só os caminhos:
  // arquivo pela Server Action estoura o limite de payload em produção.
  const erroAnexos = await salvarAnexosDaCompra(
    supabase,
    compra.id,
    "cotacoes",
    lerAnexosDoForm(formData),
    profile.id
  );
  if (erroAnexos) return { error: erroAnexos };

  const { error: itensError } = await supabase.from("compra_itens").insert(
    itens.map((item, i) => ({
      compra_id: compra.id,
      orcamento_item_id: item.orcamento_item_id ?? null,
      insumo_id: item.insumo_id ?? null,
      descricao: item.descricao,
      unidade: item.unidade,
      categoria_custo: item.categoria_custo ?? null,
      quantidade: item.quantidade,
      preco_unitario: item.preco_unitario,
      desconto_tipo: item.desconto_tipo ?? null,
      desconto_valor: item.desconto_valor ?? 0,
      ordem: i + 1,
    }))
  );

  if (itensError) {
    return { error: "Ordem de compra criada, mas houve erro ao salvar os itens." };
  }

  const { error: parcelasError } = await supabase.from("compra_parcelas").insert(
    parcelas.map((p, i) => ({
      compra_id: compra.id,
      numero_parcela: i + 1,
      valor: p.valor,
      data_vencimento: p.data_vencimento,
    }))
  );

  if (parcelasError) {
    return { error: "Itens salvos, mas houve erro ao salvar as parcelas." };
  }

  revalidatePath(`/obras/${obraId}/compras`);
  // Volta para a lista, e não para a ordem recém-criada: salvar é o fim da
  // tarefa, e a próxima coisa que se quer ver é a fila de compras. Quem
  // precisar da ordem abre dela.
  redirect(`/obras/${obraId}/compras`);
}

/**
 * Edita uma ordem de compra já registrada.
 *
 * Existia só para lançamento financeiro, e a tela de ordem de compra mandava
 * de volta ao detalhe — o que na prática significava recriar a ordem para
 * corrigir um fornecedor trocado ou uma descrição mal escrita, e perder no
 * caminho os anexos e o histórico de aprovação.
 *
 * O que pode mudar depende de DINHEIRO JÁ MOVIMENTADO, e não do estado da
 * aprovação:
 *
 *   - Nenhuma parcela paga nem com pagamento enviado → tudo é editável,
 *     inclusive itens, desconto e o plano de parcelas, que é reescrito.
 *   - Alguma parcela já paga ou enviada → o valor congela. Itens, desconto e
 *     parcelas ficam como estão, e só os campos cadastrais mudam.
 *
 * O corte é esse porque reescrever um plano de parcelas que já tem uma paga
 * significaria escolher qual pagamento jogar fora. Os campos cadastrais não
 * têm esse problema: corrigir o número da nota de uma ordem paga é justamente
 * o que se quer poder fazer.
 */
export async function atualizarCompra(
  obraId: string,
  compraId: string,
  _prevState: CompraFormState,
  formData: FormData
): Promise<CompraFormState> {
  await requireRole("engenheiro");

  const parsed = compraSchema.safeParse({
    fornecedor_id: formData.get("fornecedor_id"),
    descricao: formData.get("descricao"),
    forma_pagamento: formData.get("forma_pagamento"),
    data_cotacao: formData.get("data_cotacao"),
    categoria_id: formData.get("categoria_id") || undefined,
    tipo_item: formData.get("tipo_item") || undefined,
    data_entrega_prevista: formData.get("data_entrega_prevista") || undefined,
    nota_fiscal_numero: formData.get("nota_fiscal_numero") || undefined,
    nota_fiscal_emissao: formData.get("nota_fiscal_emissao") || undefined,
    orcamento_etapa: formData.get("orcamento_etapa") || undefined,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await createClient();

  // A ordem tem de ser desta obra: o id vem da URL, e sem o filtro uma
  // requisição forjada editaria compra de outra obra.
  const { data: compra } = await supabase
    .from("compras")
    .select("id, eh_lancamento")
    .eq("id", compraId)
    .eq("obra_id", obraId)
    .maybeSingle();

  if (!compra) return { error: "Ordem de compra não encontrada nesta obra." };
  if (compra.eh_lancamento) {
    return { error: "Lançamento financeiro se edita pela tela de lançamento." };
  }

  const { data: parcelasAtuais } = await supabase
    .from("compra_parcelas")
    .select("id, status, data_pagamento, comprovante_pagamento_path, pagamento_enviado_em")
    .eq("compra_id", compraId);

  const valorCongelado = (parcelasAtuais ?? []).some(
    (p) =>
      p.status === "paga" ||
      !!p.data_pagamento ||
      !!p.comprovante_pagamento_path ||
      !!p.pagamento_enviado_em
  );

  const etapa = await etapaOrcamentoValida(supabase, obraId, parsed.data.orcamento_etapa);
  if (etapa.error) return { error: etapa.error };

  const requerAprovacaoCliente = !!formData.get("requer_aprovacao_cliente");
  const pagamentoAposRecebimento = !!formData.get("pagamento_apos_recebimento");

  const cadastrais = {
    fornecedor_id: parsed.data.fornecedor_id,
    descricao: parsed.data.descricao,
    forma_pagamento: parsed.data.forma_pagamento,
    data_cotacao: parsed.data.data_cotacao,
    requer_aprovacao_cliente: requerAprovacaoCliente,
    pagamento_apos_recebimento: pagamentoAposRecebimento,
    orcamento_etapa: etapa.nome,
    categoria_id: parsed.data.categoria_id ?? null,
    tipo_item: parsed.data.tipo_item ?? null,
    data_entrega_prevista: parsed.data.data_entrega_prevista ?? null,
    nota_fiscal_numero: parsed.data.nota_fiscal_numero ?? null,
    nota_fiscal_emissao: parsed.data.nota_fiscal_emissao ?? null,
    updated_at: new Date().toISOString(),
  };

  if (valorCongelado) {
    const { error } = await supabase
      .from("compras")
      .update(cadastrais)
      .eq("id", compraId)
      .eq("obra_id", obraId);
    if (error) return { error: "Não foi possível salvar a ordem de compra." };
    revalidarCompra(obraId, compraId);
    redirect(`/obras/${obraId}/compras/${compraId}`);
  }

  // Daqui para baixo o valor também muda: itens, desconto e parcelas vêm do
  // formulário e precisam fechar a mesma conta exigida na criação.
  const itensRaw = formData.get("itens");
  if (!itensRaw) return { error: "Adicione ao menos um item à ordem de compra." };

  let itens: z.infer<typeof itemCompraSchema>[];
  try {
    itens = z.array(itemCompraSchema).parse(JSON.parse(String(itensRaw)));
  } catch (err) {
    return {
      error:
        err instanceof z.ZodError
          ? err.issues[0]?.message ?? "Item inválido."
          : "Não foi possível interpretar os itens.",
    };
  }
  if (!itens.length) return { error: "Adicione ao menos um item à ordem de compra." };

  const descontoNota = descontoNotaSchema.safeParse({
    desconto_tipo: formData.get("desconto_tipo") || undefined,
    desconto_valor: formData.get("desconto_valor") || undefined,
  });
  if (!descontoNota.success) {
    return { error: descontoNota.error.issues[0]?.message ?? "Desconto da nota inválido." };
  }

  const parcelasResult = parseParcelas(formData);
  if (parcelasResult.error !== undefined) return { error: parcelasResult.error };
  const { parcelas } = parcelasResult;
  if (!parcelas.length) return { error: "Adicione ao menos uma parcela." };

  const subtotalItens = subtotalDosItens(itens);
  const valorTotalEsperado = aplicarDescontoDaNota(
    subtotalItens,
    descontoNota.data.desconto_tipo,
    descontoNota.data.desconto_valor
  );
  const valorParcelas = parcelas.reduce((sum, p) => sum + p.valor, 0);
  if (Math.abs(valorParcelas - valorTotalEsperado) > 0.01) {
    return {
      error: `A soma das parcelas (${valorParcelas.toFixed(2)}) precisa bater com o total da ordem de compra (${valorTotalEsperado.toFixed(2)}).`,
    };
  }

  const { error: erroCompra } = await supabase
    .from("compras")
    .update({
      ...cadastrais,
      desconto_tipo: descontoNota.data.desconto_tipo ?? null,
      desconto_valor: descontoNota.data.desconto_valor ?? 0,
    })
    .eq("id", compraId)
    .eq("obra_id", obraId);

  if (erroCompra) return { error: "Não foi possível salvar a ordem de compra." };

  /*
   * Itens e parcelas são trocados por inteiro, não casados linha a linha.
   *
   * Casar exigiria identidade estável dos itens no formulário, e o seletor de
   * itens não tem — ele monta a lista no navegador. Apagar e reinserir dá o
   * mesmo resultado e não deixa meio caminho: nenhuma das duas tabelas é
   * referenciada por outra coisa, e as parcelas aqui estão todas pendentes,
   * sem pagamento nem comprovante para perder.
   */
  await supabase.from("compra_itens").delete().eq("compra_id", compraId);
  const { error: erroItens } = await supabase.from("compra_itens").insert(
    itens.map((item, i) => ({
      compra_id: compraId,
      orcamento_item_id: item.orcamento_item_id ?? null,
      insumo_id: item.insumo_id ?? null,
      descricao: item.descricao,
      unidade: item.unidade,
      categoria_custo: item.categoria_custo ?? null,
      quantidade: item.quantidade,
      preco_unitario: item.preco_unitario,
      desconto_tipo: item.desconto_tipo ?? null,
      desconto_valor: item.desconto_valor ?? 0,
      ordem: i + 1,
    }))
  );
  if (erroItens) return { error: "Não foi possível salvar os itens da ordem de compra." };

  await supabase.from("compra_parcelas").delete().eq("compra_id", compraId);
  const { error: erroParcelas } = await supabase.from("compra_parcelas").insert(
    parcelas.map((p, i) => ({
      compra_id: compraId,
      numero_parcela: i + 1,
      valor: p.valor,
      data_vencimento: p.data_vencimento,
    }))
  );
  if (erroParcelas) return { error: "Itens salvos, mas houve erro ao salvar as parcelas." };

  revalidarCompra(obraId, compraId);
  redirect(`/obras/${obraId}/compras/${compraId}`);
}

function revalidarCompra(obraId: string, compraId: string) {
  revalidatePath(`/obras/${obraId}/compras`);
  revalidatePath(`/obras/${obraId}/compras/${compraId}`);
  revalidatePath(`/obras/${obraId}/orcamento`);
  revalidatePath(`/obras/${obraId}`);
  revalidatePath(`/portal/obras/${obraId}`);
}


async function resolveObraIdForCompra(compraId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("compras").select("obra_id").eq("id", compraId).single();
  return data?.obra_id;
}

export async function aprovarCompraAction(compraId: string) {
  const profile = await getSessao();
  if (!profile) redirect("/login");

  const negado = await exigirPermissaoSeEngenheiro("compra.aprovar", profile.role);
  /*
 * Devolve o erro em vez de lançar, e isto conserta um defeito real.
 *
 * O Next REDIGE mensagens de erro lançadas em Server Action quando está em
 * produção: a frase vira "An error occurred in the Server Components render…"
 * mais um digest. Para falha técnica isso é aceitável — ninguém quer vazar o
 * interior do sistema. Para FALTA DE PERMISSÃO é péssimo: a mensagem é a única
 * coisa que distingue "você não pode" de "o sistema quebrou", e sem ela a
 * pessoa reporta um bug que não existe.
 *
 * Erro devolvido não passa pela redação e chega inteiro à tela.
 */
  if (negado) return { error: negado };

  const supabase = await createClient();
  const { error } = await supabase.rpc("aprovar_compra", { p_compra_id: compraId });

  const obraId = await resolveObraIdForCompra(compraId);
  if (obraId) {
    const base = profile.role === "engenheiro" ? `/obras/${obraId}` : `/portal/obras/${obraId}`;
    revalidatePath(`${base}/compras`);
    revalidatePath(`${base}/compras/${compraId}`);
  }

  if (error) throw new Error("Não foi possível aprovar a compra.");
}

export async function recusarCompraAction(compraId: string, formData: FormData) {
  const profile = await getSessao();
  if (!profile) redirect("/login");

  const negado = await exigirPermissaoSeEngenheiro("compra.aprovar", profile.role);
  if (negado) return { error: negado };

  const motivo = String(formData.get("motivo") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.rpc("recusar_compra", {
    p_compra_id: compraId,
    p_motivo: motivo,
  });

  const obraId = await resolveObraIdForCompra(compraId);
  if (obraId) {
    const base = profile.role === "engenheiro" ? `/obras/${obraId}` : `/portal/obras/${obraId}`;
    revalidatePath(`${base}/compras`);
    revalidatePath(`${base}/compras/${compraId}`);
  }

  if (error) throw new Error("Não foi possível recusar a compra.");
}

/**
 * Confirma (ou desfaz) o recebimento da mercadoria de uma ORDEM.
 *
 * Era por parcela, e isso significava liberar o pagamento aos pedaços: numa
 * compra de cimento em três vezes, confirmar o recebimento soltava só a
 * primeira parcela e as outras duas seguiam travadas sem motivo visível. A
 * mercadoria chega uma vez; quando chega, a ordem inteira passa a poder ser
 * paga.
 *
 * Quando a compra é "pagamento após recebimento", é isto que libera as
 * parcelas — antes disso nenhuma aparece como pendente nem vence.
 */
export async function confirmarRecebimentoOrdem(compraId: string, recebido: boolean) {
  const profile = await requireAuth();
  const supabase = await createClient();

  if (profile.role === "engenheiro") {
    await supabase
      .from("compras")
      .update({
        data_entrega_real: recebido ? hojeNoFuso() : null,
        recebimento_confirmado_por: recebido ? profile.id : null,
        recebimento_confirmado_em: recebido ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", compraId);
  } else {
    /*
     * O cliente passa por uma função no banco, não por este update.
     *
     * Ele não tem (e não deve ter) policy de update em `compras`: RLS autoriza
     * a LINHA, não a coluna, e a policy que o deixasse marcar a entrega o
     * deixaria reescrever valor e descrição do mesmo lançamento. A função
     * `cli_marcar_entrega_lancamento` (0049) confere que o lançamento é dele e
     * toca só a entrega — o resto continua fora do alcance.
     */
    const { error } = await supabase.rpc("cli_marcar_entrega_lancamento", {
      p_compra_id: compraId,
      p_entregue: recebido,
    });
    if (error) {
      throw new Error("Não foi possível alterar a entrega deste lançamento.");
    }
  }

  const obraId = await resolveObraIdForCompra(compraId);
  if (obraId) {
    revalidatePath(`/obras/${obraId}/compras/${compraId}`);
    revalidatePath(`/obras/${obraId}/compras`);
    revalidatePath(`/portal/obras/${obraId}/compras/${compraId}`);
    revalidatePath(`/portal/obras/${obraId}/compras`);
    revalidatePath(`/portal/obras/${obraId}`);
  }
  revalidatePath("/dashboard");
}

/**
 * Marca (ou desmarca) que o pagamento da parcela foi lançado.
 *
 * É o passo entre "pode pagar" e "pago": nas ordens com pagamento condicionado
 * ao recebimento, o lançamento é um ato manual depois da mercadoria chegar, e
 * sem registrá-lo a parcela fica igual a uma que ninguém tocou. A partir daqui
 * ela deixa de aparecer como vencida — o atraso não é mais pendência de quem
 * olha a tela.
 *
 * Só aceita parcela liberada: dizer que o pagamento saiu antes do material
 * chegar contradiz exatamente a regra que a ordem pediu.
 */
export async function marcarPagamentoEnviado(
  compraId: string,
  parcelaId: string,
  enviado: boolean
) {
  const profile = await requireRole("engenheiro");

  const negado = await exigirPermissao("compra.pagar");
  if (negado) return { error: negado };

  const supabase = await createClient();

  const { data: parcela } = await supabase
    .from("vw_compra_parcelas")
    .select("id, status, liberada_para_pagamento")
    // Sem o compra_id, um id de parcela de outra compra seria aceito.
    .eq("compra_id", compraId)
    .eq("id", parcelaId)
    .maybeSingle();

  if (!parcela) throw new Error("Parcela não encontrada nessa ordem de compra.");
  if (parcela.status === "paga") {
    throw new Error("Essa parcela já está paga.");
  }
  if (enviado && !parcela.liberada_para_pagamento) {
    throw new Error("A mercadoria dessa parcela ainda não foi recebida.");
  }

  const { error } = await supabase
    .from("compra_parcelas")
    .update({
      pagamento_enviado_em: enviado ? new Date().toISOString().slice(0, 10) : null,
      pagamento_enviado_por: enviado ? profile.id : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", parcelaId)
    .eq("compra_id", compraId);

  if (error) throw new Error("Não foi possível registrar o envio do pagamento.");

  const obraId = await resolveObraIdForCompra(compraId);
  if (obraId) {
    revalidatePath(`/obras/${obraId}/compras`);
    revalidatePath(`/obras/${obraId}/compras/${compraId}`);
    revalidatePath(`/obras/${obraId}`);
    revalidatePath(`/portal/obras/${obraId}`);
    revalidatePath(`/portal/obras/${obraId}/compras`);
    revalidatePath(`/portal/obras/${obraId}/compras/${compraId}`);
  }
  revalidatePath("/dashboard");
}

export async function pagarParcelaAction(
  compraId: string,
  parcelaId: string,
  /** Nulo quando quem paga tem `pagamento.sem_comprovante` (0083). */
  comprovantePath: string | null
) {
  const profile = await getSessao();
  if (!profile) redirect("/login");

  const negado = await exigirPermissaoSeEngenheiro("compra.pagar", profile.role);
  if (negado) return { error: negado };

  /*
   * O comprovante segue obrigatório por padrão; `pagamento.sem_comprovante`
   * (0083) é a exceção. A RPC refaz esta checagem no banco (0084), então
   * pular por aqui não abre porta — isto existe para a mensagem chegar ao
   * formulário em vez de vir como erro cru do Postgres.
   */
  if (!comprovantePath && !(await pode("pagamento.sem_comprovante"))) {
    throw new Error("Anexe o comprovante de pagamento.");
  }

  const supabase = await createClient();
  const obraId = await resolveObraIdForCompra(compraId);

  const { error } = await supabase.rpc("pagar_parcela", {
    p_parcela_id: parcelaId,
    p_comprovante_path: comprovantePath || null,
  });

  if (obraId) {
    const base = profile.role === "engenheiro" ? `/obras/${obraId}` : `/portal/obras/${obraId}`;
    revalidatePath(`${base}/compras`);
    revalidatePath(`${base}/compras/${compraId}`);
  }

  if (error) throw new Error("Não foi possível marcar a parcela como paga.");
}

/**
 * "Pagar agora" (compra de parcela única): aprova e paga numa transação só.
 *
 * Antes eram duas chamadas em sequência. Falhando a segunda, a compra ficava
 * aprovada e o cliente não conseguia mais recusá-la — recusar_compra exige
 * status 'cotada'. O RPC faz as duas mudanças juntas ou nenhuma.
 */
export async function pagarCompraAgoraAction(
  compraId: string,
  parcelaId: string,
  /** Nulo quando quem paga tem `pagamento.sem_comprovante` (0083). */
  comprovantePath: string | null
) {
  const profile = await getSessao();
  if (!profile) redirect("/login");

  const negado = await exigirPermissaoSeEngenheiro("compra.pagar", profile.role);
  if (negado) return { error: negado };

  /*
   * O comprovante segue obrigatório por padrão; `pagamento.sem_comprovante`
   * (0083) é a exceção. A RPC refaz esta checagem no banco (0084), então
   * pular por aqui não abre porta — isto existe para a mensagem chegar ao
   * formulário em vez de vir como erro cru do Postgres.
   */
  if (!comprovantePath && !(await pode("pagamento.sem_comprovante"))) {
    throw new Error("Anexe o comprovante de pagamento.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("aprovar_e_pagar_parcela", {
    p_compra_id: compraId,
    p_parcela_id: parcelaId,
    p_comprovante_path: comprovantePath || null,
  });

  const obraId = await resolveObraIdForCompra(compraId);
  if (obraId) {
    const base = profile.role === "engenheiro" ? `/obras/${obraId}` : `/portal/obras/${obraId}`;
    revalidatePath(`${base}/compras`);
    revalidatePath(`${base}/compras/${compraId}`);
  }

  if (error) throw new Error("Não foi possível aprovar e pagar a ordem de compra.");
}

/**
 * Exclui uma ordem de compra ou um lançamento financeiro, com os itens,
 * parcelas e arquivos que pertencem a ele.
 *
 * Quem pode é decidido pela RLS, não aqui: o engenheiro apaga qualquer uma
 * (`eng_all_compras`), o cliente só o lançamento que ele mesmo registrou
 * (`cli_delete_lancamento`, migração 0048). Por isso o delete sai com a sessão
 * do usuário e o resultado é conferido pelas linhas afetadas — zero linha
 * significa "a policy recusou", e aí o usuário merece ouvir isso em vez de um
 * sucesso falso.
 *
 * Não há desfazer e não há lixeira. O valor sai do custo da obra na hora, o que
 * é justamente o motivo de existir: um lançamento errado mente no total.
 */
export async function excluirCompra(compraId: string): Promise<{ error: string | null }> {
  const sessao = await requireAuth();

  const negado = await exigirPermissaoSeEngenheiro("compra.excluir", sessao.role);
  if (negado) return { error: negado };

  const supabase = await createClient();

  const { data: compra } = await supabase
    .from("compras")
    .select("id, obra_id, eh_lancamento")
    .eq("id", compraId)
    .maybeSingle();

  if (!compra) return { error: "Registro não encontrado." };

  const rotulo = compra.eh_lancamento ? "lançamento" : "ordem de compra";

  // Os caminhos são levantados ANTES do delete: depois dele as linhas que
  // apontam para os arquivos já não existem, e os objetos ficariam órfãos no
  // bucket, invisíveis e ocupando armazenamento pago.
  const arquivos = await arquivosDaCompra(supabase, compraId);

  const { data: apagadas, error } = await supabase
    .from("compras")
    .delete()
    .eq("id", compraId)
    .select("id");

  if (error) return { error: `Não foi possível excluir este ${rotulo}.` };
  if (!apagadas?.length) {
    return {
      error: compra.eh_lancamento
        ? "Você só pode excluir lançamentos registrados por você."
        : "Só o engenheiro pode excluir uma ordem de compra.",
    };
  }

  /*
   * A limpeza do Storage usa a service key, não a sessão do usuário.
   *
   * O cliente não tem policy de delete em `comprovantes-pagamento` (ver 0006),
   * e dar-lhe uma abriria apagar o comprovante de QUALQUER parcela da obra,
   * inclusive os que o engenheiro anexou — perder prova de pagamento é caro
   * demais para destravar uma limpeza. Aqui os caminhos são exatamente os da
   * compra que a RLS acabou de autorizar a apagar.
   *
   * É best-effort: a linha já se foi, e falha em remover arquivo não deve
   * transformar uma exclusão concluída em erro na tela.
   */
  const admin = createAdminClient();
  for (const { bucket, paths } of arquivos) {
    if (paths.length) await admin.storage.from(bucket).remove(paths);
  }

  // Os dois lados: o lançamento do cliente aparece na tela do engenheiro e
  // vice-versa, e os totais da obra mudam com ele.
  revalidatePath(`/obras/${compra.obra_id}/compras`);
  revalidatePath(`/obras/${compra.obra_id}`);
  revalidatePath(`/portal/obras/${compra.obra_id}/compras`);
  revalidatePath(`/portal/obras/${compra.obra_id}`);

  return { error: null };
}
