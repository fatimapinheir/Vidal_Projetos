-- ---------------------------------------------------------------------------
-- Quem assina a proposta de orçamento
--
-- A proposta saiu assinada pelo RESPONSÁVEL TÉCNICO, porque foi o caminho que
-- o RDO já tinha pronto. Está errado, e a Fátima apontou o porquê em
-- 02/12/2026: "o orçamento é uma negociação financeira, nesse caso não é o
-- responsável técnico que assina". Quem fecha preço é o dono da construtora;
-- quem responde tecnicamente pela execução é outra pessoa, e no caso da A2 são
-- duas pessoas diferentes — Ardiles assina a proposta, Thiago assina o RDO.
--
-- Uma COLUNA e não uma permissão: permissão responde "pode fazer?", e isto
-- responde "é quem?". São perguntas diferentes, e misturá-las faria o catálogo
-- de permissões virar depósito de configuração.
--
-- O índice único parcial é o que garante UM assinante. Sem ele, dois cliques
-- rápidos na tela deixariam dois marcados e a proposta escolheria um ao acaso
-- — o tipo de defeito que só aparece no documento que já foi enviado.
-- ---------------------------------------------------------------------------

alter table profiles
  add column if not exists assina_propostas boolean not null default false,
  add column if not exists cargo text;

comment on column profiles.assina_propostas is
  'Assina as propostas de orçamento. No máximo um por instalação — ver o índice parcial. 0088.';
comment on column profiles.cargo is
  'Cargo impresso sob a assinatura da proposta ("CEO A2 Construtora"). 0088.';

create unique index if not exists profiles_um_assinante_de_proposta
  on profiles (assina_propostas)
  where assina_propostas;

-- ---------------------------------------------------------------------------
-- Trocar quem assina
--
-- Limpa e marca em dois comandos dentro da MESMA transação. O índice único não
-- aceitaria os dois marcados nem por um instante, e é por isso que a limpeza
-- vem primeiro em vez de um `update` só com `case`.
--
-- `null` desmarca todo mundo: a proposta volta a cair no responsável técnico,
-- que é o que faz sentido para uma instalação onde a mesma pessoa faz as duas
-- coisas.
-- ---------------------------------------------------------------------------
create or replace function public.definir_assinante_da_proposta(p_usuario uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    raise exception 'Só quem administra o sistema pode mudar quem assina as propostas.';
  end if;

  update profiles set assina_propostas = false where assina_propostas;

  if p_usuario is null then
    return;
  end if;

  -- Checa PAPEIS e não `role`: quem tem perfil duplo pode estar com o de
  -- cliente ativo no momento e nem por isso deixa de ser o dono da empresa.
  if not exists (
    select 1 from profiles where id = p_usuario and 'engenheiro' = any (papeis)
  ) then
    raise exception 'Quem assina a proposta precisa ter perfil de engenheiro.';
  end if;

  update profiles set assina_propostas = true where id = p_usuario;
end;
$$;

comment on function public.definir_assinante_da_proposta(uuid) is
  'Define o único perfil que assina as propostas de orçamento; null desmarca. Exige administrador. Ver 0088.';

-- ---------------------------------------------------------------------------
-- O estado de hoje na A2: Ardiles assina, e o cargo é o que o modelo dele
-- sempre trouxe impresso sob a assinatura.
-- ---------------------------------------------------------------------------
update profiles
   set assina_propostas = true,
       cargo = coalesce(cargo, 'CEO A2 Construtora')
 where email = 'ardilesvidal@hotmail.com';
