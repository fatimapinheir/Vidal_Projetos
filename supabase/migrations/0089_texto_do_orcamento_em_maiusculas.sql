-- ---------------------------------------------------------------------------
-- O texto do orçamento em maiúsculas
--
-- Medido em 08/12/2026: das 3.251 descrições de item do sistema, 2.967 estavam
-- fora do padrão. "Porta de correr 2 folhas", "Registro De Esfera, 32 mm",
-- "PORCELANATO ÔNIX ACETINADO 90x90" — cada planilha importada, cada pessoa e
-- a própria tabela SINAPI trazendo a sua convenção. O orçamento é o documento
-- que vai ao cliente com o nome da construtora em cima.
--
-- A aplicação passou a normalizar na ENTRADA (ver `lib/orcamento/texto.ts`).
-- Esta migração acerta o que já estava gravado — sem ela a lista ficaria meio
-- em maiúsculas e meio não, que é pior do que estava.
--
-- AS ETAPAS NÃO PRECISAM: as 329 do array das versões e as 73 distintas
-- gravadas nos itens já estavam 100% em maiúsculas. O `update` abaixo só toca
-- no que muda, então para elas é operação vazia — fica escrito mesmo assim,
-- porque uma etapa criada em minúsculas antes desta migração chegar ao ar
-- precisaria dele.
--
-- INCLUI O HISTÓRICO, de propósito. Versão substituída é o mesmo orçamento num
-- estado anterior, e deixá-la em outra grafia faria a comparação entre revisões
-- parecer diferença de conteúdo onde só há diferença de caixa.
--
-- A grafia original não volta. É exatamente o que foi pedido: em 08/12/2026,
-- "preciso padronizar o texto do orçamento para tudo maiúsculo".
-- ---------------------------------------------------------------------------

update orcamento_itens
   set descricao = upper(btrim(descricao))
 where descricao <> upper(btrim(descricao));

update orcamento_itens
   set etapa = upper(btrim(etapa))
 where etapa is not null
   and etapa <> upper(btrim(etapa));

/*
 * O array da versão e o campo do item guardam o MESMO nome de etapa, e é por
 * igualdade de texto que a tela os junta. Subir a caixa de um e não do outro
 * partiria cada etapa em duas — a declarada e a dos itens.
 */
update orcamento_versoes v
   set etapas = (select array_agg(upper(btrim(e)) order by n)
                   from unnest(v.etapas) with ordinality as t(e, n))
 where exists (select 1 from unnest(v.etapas) e where e <> upper(btrim(e)));

/*
 * A unidade também é texto do orçamento, e "rol" (70 linhas) era a única
 * minúscula entre UN, M2, M, VB, KG, M3 e SC. Fora da lista fechada de
 * `lib/orcamento/unidades.ts`, ela não é trocada por palpite — só sobe a
 * caixa, que é o que foi pedido.
 */
update orcamento_itens
   set unidade = upper(btrim(unidade))
 where unidade <> upper(btrim(unidade));
