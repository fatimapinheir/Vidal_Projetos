-- ---------------------------------------------------------------------------
-- Excluir uma versão de orçamento
--
-- O QUE FALTAVA: só havia `descartarRascunho`, que recusa qualquer coisa que
-- não seja rascunho. Um orçamento ATIVO criado por engano — copiado da obra
-- errada, por exemplo — não tinha como sair pela tela. Aconteceu em
-- 30/11/2026 na obra BRENA E THIAGO e precisou de acesso direto ao banco.
--
-- A TRAVA VIVE AQUI, e não na Server Action, porque é ela que torna a exclusão
-- segura: `orcamento_itens` some em cascata com a versão, mas três tabelas
-- apontam para os itens com `NO ACTION` — `compra_itens`,
-- `cotacao_proposta_itens` e `cronograma_tarefas`. Sem a checagem o delete
-- falharia com erro de chave estrangeira, cru e em inglês; com ela, a pessoa
-- lê o que está no caminho.
--
-- Deixar a regra na aplicação seria controle de fachada: quem chamasse a API
-- direto passaria por cima.
-- ---------------------------------------------------------------------------

insert into permissoes_catalogo (acao, grupo, rotulo, descricao, ordem) values
  ('orcamento.excluir', 'Orçamento', 'Excluir uma versão de orçamento',
   'Apaga uma versão inteira com todos os seus itens. Só funciona se nada depender dela — nenhuma compra, proposta de cotação ou tarefa de cronograma pode estar ligada aos itens. Não tem desfazer.',
   35)
on conflict (acao) do nothing;

/*
 * Só o Thiago e a Fátima, que administram, já passam por serem administradores.
 * Ninguém mais recebe a chave: é capacidade NOVA, e conceder a quem não pediu
 * seria inventar poder — mesma regra da 0083.
 */

create or replace function public.excluir_orcamento(p_versao_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_obra uuid;
  v_compras integer;
  v_cotacoes integer;
  v_cronograma integer;
begin
  select obra_id into v_obra from orcamento_versoes where id = p_versao_id;

  if v_obra is null then
    raise exception 'Versão de orçamento não encontrada.';
  end if;

  if not pode('orcamento.excluir') then
    raise exception 'Você não tem permissão para excluir orçamento. Fale com quem administra o sistema.';
  end if;

  select
    (select count(*) from compra_itens x
      where x.orcamento_item_id in (select id from orcamento_itens where orcamento_versao_id = p_versao_id)),
    (select count(*) from cotacao_proposta_itens x
      where x.orcamento_item_id in (select id from orcamento_itens where orcamento_versao_id = p_versao_id)),
    (select count(*) from cronograma_tarefas x
      where x.orcamento_item_id in (select id from orcamento_itens where orcamento_versao_id = p_versao_id))
  into v_compras, v_cotacoes, v_cronograma;

  /*
   * A mensagem NOMEIA o que está no caminho, em vez de só dizer "não pode".
   * Quem lê precisa saber onde mexer para destravar — e, principalmente,
   * entender que o orçamento está em uso, não que o sistema quebrou.
   */
  if v_compras > 0 or v_cotacoes > 0 or v_cronograma > 0 then
    raise exception 'Esse orçamento está em uso e por isso não pode ser excluído: % item(ns) em ordens de compra, % em propostas de cotação e % em tarefas do cronograma. Desfaça esses vínculos antes.',
      v_compras, v_cotacoes, v_cronograma;
  end if;

  -- `orcamento_itens` tem cascade para a versão; apagar a versão leva os itens.
  delete from orcamento_versoes where id = p_versao_id;
end;
$$;

comment on function public.excluir_orcamento(uuid) is
  'Apaga uma versão de orçamento e seus itens. Recusa se qualquer item estiver vinculado a compra, cotação ou cronograma. Exige a permissão orcamento.excluir. Ver 0086.';
