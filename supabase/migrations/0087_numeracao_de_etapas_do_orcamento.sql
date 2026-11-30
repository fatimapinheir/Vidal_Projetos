-- ---------------------------------------------------------------------------
-- O número da etapa do orçamento passa a ser mantido pelo sistema
--
-- O QUE ESTAVA ERRADO, medido em 30/11/2026 no banco de produção:
--
--   BRENA E THIAGO    01, 02, 04, 07, 08 … e DUAS etapas numeradas 19
--                     ("19. INSTALAÇÃO AR CONDICIONADO" e "19. INSTALAÇÃO ESGOTO")
--   CASA THAIS E RAFA "06. ESQUADRIAS DE ACM" na 6ª posição, depois da 08
--   CASA VIDAL ALPHA  sem 04, sem 06, sem 13
--
-- A causa é simples: o número mora DENTRO do nome ("09. IMPERMEABILIZAÇÃO") e
-- era digitado à mão. Apagar uma etapa abria buraco, copiar de outra obra
-- trazia a numeração da origem, e nada nunca reconferia o conjunto.
--
-- POR QUE O NÚMERO CONTINUA DENTRO DO NOME. A alternativa — guardar o nome
-- pelado e desenhar o número pela posição — é estruturalmente melhor, e foi
-- descartada por um motivo concreto: esse nome é CHAVE. `compras.orcamento_etapa`
-- e `cotacoes.orcamento_etapa` guardam o texto, e 86 ordens de compra apontam
-- para ele hoje. Tirar o número do nome obrigaria a reescrever as quatro
-- colunas de uma vez e apagaria o número de uma dúzia de telas que mostram a
-- etapa sem saber a ordem do orçamento (lista de compras, cotações, portal do
-- cliente). É a mesma escolha, pelos mesmos motivos, que `lib/cronograma/
-- numeracao.ts` já documenta para o "3.4" da tarefa.
--
-- O preço dessa escolha é alguém ter de reescrever o prefixo quando a posição
-- muda. Esse alguém é esta migração.
--
-- SÓ RASCUNHO. `renumerar_etapas_orcamento` recusa versão ativa ou
-- substituída, de propósito: renumerar um orçamento ativo mudaria os números
-- que o cliente já viu no portal e nos PDFs enviados, sem ninguém pedir. O
-- rascunho nasce renumerado quando se clica em "Editar orçamento", e os
-- números novos só chegam ao cliente no momento em que a revisão é ativada.
--
-- E É NA ATIVAÇÃO que as compras são remapeadas — ver
-- `ativar_orcamento_versao`, no fim deste arquivo.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 1. O nome sem o prefixo numérico
--
-- Exige ponto SEGUIDO DE ESPAÇO: "01. FORRO" perde o prefixo, "1.2 SUB" não
-- (ali o ponto separa níveis, não o número do nome) e "2 QUARTOS" também não
-- (não há ponto nenhum). Aceita 1 a 3 dígitos, para orçamento com mais de
-- noventa e nove etapas.
-- ---------------------------------------------------------------------------
create or replace function public.orcamento_etapa_sem_numero(p_nome text)
returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(coalesce(p_nome, ''), '^\s*\d{1,3}\.\s+', ''));
$$;

comment on function public.orcamento_etapa_sem_numero(text) is
  'O nome da etapa do orçamento sem o prefixo "NN. ". Ver 0087.';

-- ---------------------------------------------------------------------------
-- 2. Renumerar: a posição manda, sempre
--
-- Reescreve `orcamento_versoes.etapas` como 01..NN na ordem em que o array já
-- está, e arrasta `orcamento_itens.etapa` junto. Idempotente: rodar duas vezes
-- dá o mesmo resultado.
--
-- Os dois lados têm de andar juntos numa transação só. A etapa do orçamento
-- vive em dois lugares — declarada no array da versão e escrita em cada item —
-- e a tela desenha a união dos dois. Renumerar o array sem renumerar os itens
-- partiria cada etapa em duas: a declarada, vazia, e a dos itens, com o número
-- velho.
-- ---------------------------------------------------------------------------
create or replace function public.renumerar_etapas_orcamento(p_versao_id uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  v_status orcamento_versoes.status%type;
  v_etapas text[];
  v_novas text[];
  r record;
begin
  if not is_engenheiro() then
    raise exception 'Só o engenheiro edita orçamento.';
  end if;

  -- `for update` porque duas renumerações simultâneas (apagar etapa em duas
  -- abas, por exemplo) leriam o mesmo array e a segunda sobrescreveria a
  -- primeira com uma numeração calculada a partir do estado velho.
  select status, etapas into v_status, v_etapas
    from orcamento_versoes where id = p_versao_id for update;

  if v_status is null then
    raise exception 'Versão de orçamento não encontrada.';
  end if;

  if v_status <> 'rascunho' then
    raise exception 'Só um rascunho pode ser renumerado — esta versão está "%". Crie uma revisão para mexer na numeração.', v_status;
  end if;

  v_etapas := coalesce(v_etapas, '{}'::text[]);

  /*
   * Etapa que só existe DENTRO de item entra no roteiro antes de numerar.
   *
   * Orçamento vindo de planilha é assim: os itens trazem a etapa e o array da
   * versão nasce vazio. Sem este passo, renumerar não encostaria nessas etapas
   * e a tela mostraria metade numerada e metade não.
   *
   * Entram na ordem do primeiro item de cada uma — a mesma ordem em que a tela
   * já as desenha.
   */
  for r in
    select i.etapa, min(i.ordem) as primeira
      from orcamento_itens i
     where i.orcamento_versao_id = p_versao_id
       and i.etapa is not null
     group by i.etapa
     order by min(i.ordem), i.etapa
  loop
    if not (r.etapa = any (v_etapas)) then
      v_etapas := v_etapas || r.etapa;
    end if;
  end loop;

  if cardinality(v_etapas) = 0 then
    update orcamento_versoes set etapas = '{}'::text[] where id = p_versao_id;
    return '{}'::text[];
  end if;

  /*
   * O nome novo. `with ordinality` dá a posição, e o `order by n` no
   * `array_agg` garante que o array volte na ordem — sem ele a ordem do
   * agregado não é prometida.
   *
   * Etapa cujo nome era SÓ um número ("05. ") fica com o número e nada mais,
   * em vez de virar "05.  " com espaço pendurado.
   */
  select array_agg(
           case
             when orcamento_etapa_sem_numero(e) = ''
               then lpad(n::text, 2, '0') || '.'
             else lpad(n::text, 2, '0') || '. ' || orcamento_etapa_sem_numero(e)
           end
           order by n
         )
    into v_novas
    from unnest(v_etapas) with ordinality as t(e, n);

  /*
   * Os itens em UM comando só, e isso não é economia — é correção.
   *
   * Renumerar pode fazer o nome NOVO de uma etapa ser igual ao nome VELHO de
   * outra: trocar "02. A" e "01. B" de lugar produz "01. A", que é o número que
   * B tinha. Em comandos separados, o primeiro update jogaria os itens de A
   * para dentro de B e o segundo levaria os dois juntos — as duas etapas
   * fundidas, sem erro nenhum.
   *
   * Um comando só lê o estado de antes para decidir tudo, e a troca acontece
   * simultânea.
   */
  update orcamento_itens i
     set etapa = m.nova
    from unnest(v_etapas, v_novas) as m(antiga, nova)
   where i.orcamento_versao_id = p_versao_id
     and i.etapa = m.antiga
     and m.antiga <> m.nova;

  update orcamento_versoes set etapas = v_novas where id = p_versao_id;
  return v_novas;
end;
$$;

comment on function public.renumerar_etapas_orcamento(uuid) is
  'Reescreve as etapas de um RASCUNHO como 01..NN pela posição, arrastando orcamento_itens.etapa junto. Recusa versão ativa ou substituída. Ver 0087.';

-- ---------------------------------------------------------------------------
-- 3. Mover etapa de lugar
--
-- Troca a etapa com a vizinha e renumera no mesmo passo. Sem isto a
-- renumeração seria uma camisa de força: o número passaria a obedecer a ordem
-- do array, e ninguém teria como corrigir a ordem — é exatamente o caso da
-- "06. ESQUADRIAS DE ACM" que está na 6ª posição da CASA THAIS E RAFA, depois
-- da ALUMÍNIO.
--
-- `p_delta` é -1 para subir e 1 para descer. No limite não faz nada e devolve
-- o array como está, em vez de recusar: botão no fim da lista que reclama em
-- vez de ficar quieto é ruído.
-- ---------------------------------------------------------------------------
create or replace function public.mover_etapa_orcamento(
  p_versao_id uuid,
  p_etapa text,
  p_delta integer
)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  v_status orcamento_versoes.status%type;
  v_etapas text[];
  v_de integer;
  v_para integer;
  v_troca text;
begin
  if not is_engenheiro() then
    raise exception 'Só o engenheiro edita orçamento.';
  end if;

  if p_delta not in (-1, 1) then
    raise exception 'Movimento inválido: mova uma posição por vez.';
  end if;

  select status, etapas into v_status, v_etapas
    from orcamento_versoes where id = p_versao_id for update;

  if v_status is null then
    raise exception 'Versão de orçamento não encontrada.';
  end if;

  -- Checado AQUI e não só dentro de `renumerar_etapas_orcamento`: lá a recusa
  -- chegaria depois de a troca já estar escrita.
  if v_status <> 'rascunho' then
    raise exception 'Só um rascunho pode ter as etapas reordenadas — esta versão está "%".', v_status;
  end if;

  v_de := array_position(coalesce(v_etapas, '{}'::text[]), p_etapa);
  if v_de is null then
    raise exception 'A etapa "%" não está no roteiro deste rascunho.', p_etapa;
  end if;

  v_para := v_de + p_delta;
  if v_para < 1 or v_para > cardinality(v_etapas) then
    return v_etapas;
  end if;

  v_troca := v_etapas[v_de];
  v_etapas[v_de] := v_etapas[v_para];
  v_etapas[v_para] := v_troca;

  update orcamento_versoes set etapas = v_etapas where id = p_versao_id;
  return renumerar_etapas_orcamento(p_versao_id);
end;
$$;

comment on function public.mover_etapa_orcamento(uuid, text, integer) is
  'Sobe (-1) ou desce (1) uma etapa do rascunho e renumera. Ver 0087.';

-- ---------------------------------------------------------------------------
-- 4. Ativar a revisão, levando as compras junto
--
-- ERA DUAS ESCRITAS SOLTAS na Server Action: uma marcando a ativa como
-- substituída, outra promovendo o rascunho. Entre as duas a obra fica sem
-- orçamento ativo, e se a segunda falhasse ficaria assim — o comparativo
-- zerado, o portal do cliente vazio e nada na tela dizendo por quê. Aqui as
-- duas são uma transação.
--
-- E AQUI ENTRA A RENUMERAÇÃO. `compras.orcamento_etapa` e
-- `cotacoes.orcamento_etapa` guardam o NOME da etapa do orçamento ativo. Se o
-- rascunho renumerou "18. INSTALAÇÃO ÁGUA QUENTE" para "15. INSTALAÇÃO ÁGUA
-- QUENTE", a ordem de compra continuaria apontando para um nome que não existe
-- mais — e o quadro "Orçado × comprado" racharia em duas linhas por etapa: uma
-- com orçamento e sem gasto, outra com gasto e sem orçamento. O vínculo é
-- remapeado pelo nome SEM o número, que é a parte estável.
--
-- Este é o momento certo para remapear, e não durante a edição: até ativar, as
-- compras apontam para a versão que ainda está no ar.
-- ---------------------------------------------------------------------------
create or replace function public.ativar_orcamento_versao(p_versao_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_obra uuid;
  v_status orcamento_versoes.status%type;
  v_itens integer;
  v_antigas text[];
  v_novas text[];
begin
  if not pode('orcamento.ativar') then
    raise exception 'Você não tem permissão para ativar orçamento. Fale com quem administra o sistema.';
  end if;

  select obra_id, status, etapas into v_obra, v_status, v_novas
    from orcamento_versoes where id = p_versao_id for update;

  if v_obra is null then
    raise exception 'Versão de orçamento não encontrada.';
  end if;

  if v_status <> 'rascunho' then
    raise exception 'Essa versão do orçamento não é um rascunho e por isso não pode ser ativada.';
  end if;

  select count(*) into v_itens
    from orcamento_itens where orcamento_versao_id = p_versao_id;

  if v_itens = 0 then
    raise exception 'Adicione ao menos um item antes de ativar o orçamento.';
  end if;

  select etapas into v_antigas
    from orcamento_versoes
   where obra_id = v_obra and status = 'ativa'
     for update;

  update orcamento_versoes set status = 'substituida'
   where obra_id = v_obra and status = 'ativa';

  update orcamento_versoes set status = 'ativa' where id = p_versao_id;

  /*
   * Remapeia só o que PRECISA: nome antigo que não existe mais na versão nova,
   * e que tem um correspondente de mesmo nome-sem-número.
   *
   * `distinct on (antiga)` protege o caso de duas etapas novas compartilharem
   * o nome-sem-número (acontece de verdade: a BRENA E THIAGO tinha duas "19.").
   * Sem ele o update poderia casar duas vezes a mesma linha e o Postgres
   * escolheria uma arbitrariamente — aqui a escolha é explícita e estável.
   */
  if v_antigas is not null and cardinality(coalesce(v_novas, '{}'::text[])) > 0 then
    update compras c set orcamento_etapa = m.nova
      from (
        select distinct on (a.e) a.e as antiga, n.e as nova
          from unnest(v_antigas) as a(e)
          join unnest(v_novas) as n(e)
            on orcamento_etapa_sem_numero(n.e) = orcamento_etapa_sem_numero(a.e)
         where not (a.e = any (v_novas))
         order by a.e, n.e
      ) m
     where c.obra_id = v_obra and c.orcamento_etapa = m.antiga;

    update cotacoes t set orcamento_etapa = m.nova
      from (
        select distinct on (a.e) a.e as antiga, n.e as nova
          from unnest(v_antigas) as a(e)
          join unnest(v_novas) as n(e)
            on orcamento_etapa_sem_numero(n.e) = orcamento_etapa_sem_numero(a.e)
         where not (a.e = any (v_novas))
         order by a.e, n.e
      ) m
     where t.obra_id = v_obra and t.orcamento_etapa = m.antiga;
  end if;
end;
$$;

comment on function public.ativar_orcamento_versao(uuid) is
  'Promove um rascunho a ativo numa transação só, substituindo a ativa anterior e remapeando compras.orcamento_etapa e cotacoes.orcamento_etapa quando a numeração da etapa mudou. Exige a permissão orcamento.ativar. Ver 0087.';
