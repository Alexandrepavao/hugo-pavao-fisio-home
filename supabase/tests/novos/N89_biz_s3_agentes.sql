-- NOVO — N89: Sprint 03.7 PREPARAÇÃO PARA AGENTES DE IA / OMNICHANNEL: estrutura vazia devolve "sem dados", atividade por agente (humano × IA), repasses, tokens e custo só quando medidos,
-- contratos/receita por agente, canais, validação de organização, só administrador, sem escrita direta. Organização fictícia (transação desfeita).
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;

create or replace function pg_temp.sale(p_org uuid, p_unit uuid, p_person uuid, p_opp uuid, p_prod uuid, p_cents bigint, p_days_ago int) returns uuid language plpgsql as $$
declare s uuid; r uuid;
begin
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due) values (p_org, p_unit, p_person, p_opp, 'pending', p_cents, p_cents, 1, current_date - p_days_ago) returning id into s;
  insert into public.sale_items (org_id, sale_id, product_id, description, qty, unit_price_cents, discount_cents) values (p_org, s, p_prod, 'Item', 1, p_cents, 0);
  update public.sales set status = 'confirmed' where id = s;
  update public.sales set sold_at = now() - make_interval(days => p_days_ago) where id = s;
  return s;
end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; ub uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_adm2 uuid := gen_random_uuid(); rep text := ''; j jsonb; er text; pipe uuid; st uuid; pr1 uuid;
  p uuid; o uuid; s uuid; c1 uuid; c2 uuid; c3 uuid; c_other uuid; g_h uuid; g_ai uuid; g_other uuid; ag jsonb; ai jsonb; rid uuid;
begin
  insert into public.organizations (name, slug) values ('Org N89', 'n89-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N89 outra', 'n89-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N89', 'n89-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n89.local'),(u_ops,'authenticated','authenticated','o@n89.local'),(u_adm2,'authenticated','authenticated','b@n89.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N89'),(u_ops, v_org, null, 'Comercial N89'),(u_adm2, v_org2, null, 'Gestor Outra');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N89', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto N89', 10000, true) returning id into pr1;

  -- ===== AGT-00 estrutura vazia
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_agent_summary(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(not (j ->> 'has_data')::boolean and jsonb_array_length(j -> 'agents') = 0 and (j ->> 'note') ilike '%nenhum agente de IA está integrado%' and j -> 'channels_active' = '["whatsapp"]'::jsonb, 'AGT-00 sem agentes e sem atividade: "sem dados" e o aviso de que nenhuma IA está integrada');

  -- ===== cenário: 1 agente humano e 1 de IA; 3 conversas; repasse IA → humano; contrato fechado na conversa 1
  insert into public.biz_agents (org_id, kind, display_name, user_id) values (v_org, 'human', 'Atendente Humana N89', u_ops) returning id into g_h;
  insert into public.biz_agents (org_id, kind, display_name, provider, model_label) values (v_org, 'ai', 'OpenBot N89', 'fornecedor-ficticio', 'modelo-ficticio') returning id into g_ai;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'P1 N89') returning id into p;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p, pipe, st, 'O1') returning id into o;
  update public.opportunities set status = 'won', closed_at = now() - interval '2 days' where id = o;
  s := pg_temp.sale(v_org, ua, p, o, pr1, 25000, 2);
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel, status) values (v_org, ua, p, o, 'whatsapp', 'open') returning id into c1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'P3 N89') returning id into p;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, status) values (v_org, ua, p, 'whatsapp', 'open') returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, status) values (v_org, ua, p, 'phone', 'open') returning id into c3;
  perform private.biz_agent_log(v_org, c1, g_ai, 'whatsapp', now() - interval '3 days', now() - interval '3 days' + interval '10 minutes', null, null, 1200, 300, 40000);
  perform private.biz_agent_log(v_org, c1, g_h, 'whatsapp', now() - interval '3 days' + interval '10 minutes', now() - interval '2 days', g_ai, 'cliente pediu atendente', null, null, null);
  perform private.biz_agent_log(v_org, c2, g_ai, 'whatsapp', now() - interval '1 day', null, null, null, 800, 200, 25000);
  perform private.biz_agent_log(v_org, c3, g_h, 'phone', now() - interval '1 day', null, null, null, null, null, null);

  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_agent_summary(current_date - 29, current_date); reset role;
  ag := (select x from jsonb_array_elements(j -> 'agents') x where x ->> 'kind' = 'human'); ai := (select x from jsonb_array_elements(j -> 'agents') x where x ->> 'kind' = 'ai');
  rep := rep || pg_temp.chk((j ->> 'has_data')::boolean and jsonb_array_length(j -> 'agents') = 2, 'AGT-01 os dois agentes (humano e IA) aparecem com atividade');
  rep := rep || pg_temp.chk((ai ->> 'conversations')::int = 2 and (ai ->> 'tokens_input')::int = 2000 and (ai ->> 'tokens_output')::int = 500 and (ai ->> 'cost_micros')::bigint = 65000, 'AGT-02 agente de IA: 2 conversas, tokens 2.000 / 500 e custo R$ 0,065 somados');
  rep := rep || pg_temp.chk((ai ->> 'handoffs_out')::int = 1 and (ai ->> 'handoffs_in')::int = 0 and (ag ->> 'handoffs_in')::int = 1 and (ag ->> 'handoffs_out')::int = 0, 'AGT-03 repasse IA → humano contado como saída da IA e entrada do humano');
  rep := rep || pg_temp.chk((ag ->> 'tokens_input') is null and (ag ->> 'cost_micros') is null and (ag ->> 'cost_unmeasured_activities')::int = 2, 'AGT-04 humano: tokens não se aplicam (nulo) e custo não medido NÃO vira zero (2 atividades sem medição)');
  rep := rep || pg_temp.chk((ai ->> 'contracts')::int = 1 and (ag ->> 'contracts')::int = 1 and (ai ->> 'contracted_cents')::bigint = 25000 and (ag ->> 'contracted_cents')::bigint = 25000, 'AGT-05 contrato e receita contratada da conversa 1 aparecem para os dois que participaram (a regra diz para não somar)');
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(j -> 'channels') x where x ->> 'channel' = 'whatsapp' and (x ->> 'conversations')::int = 2 and (x ->> 'supported')::boolean) and exists (select 1 from jsonb_array_elements(j -> 'channels') x where x ->> 'channel' = 'phone' and not (x ->> 'supported')::boolean), 'AGT-06 conversas por canal; só o WhatsApp consta como ativo');
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rules') = 2 and j -> 'channels_planned' @> '["instagram_direct","messenger"]'::jsonb, 'AGT-07 regras de leitura e canais previstos (Instagram Direct, Messenger) declarados');

  -- ===== período sem atividade
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_agent_summary(current_date - 400, current_date - 390); reset role;
  rep := rep || pg_temp.chk(not (j ->> 'has_data')::boolean and not exists (select 1 from jsonb_array_elements(j -> 'agents') x where x ->> 'state' <> 'sem_dados' or x ->> 'conversations' <> '0'), 'AGT-08 período sem atividade: agentes com estado "sem_dados"');

  -- ===== validações e segurança
  insert into public.people (org_id, full_name) values (v_org2, 'P2 N89') returning id into p;
  insert into public.units (org_id, name, slug) values (v_org2, 'Unidade N89 B', 'n89-b') returning id into ub;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, status) values (v_org2, ub, p, 'whatsapp', 'open') returning id into c_other;
  insert into public.biz_agents (org_id, kind, display_name) values (v_org2, 'ai', 'Agente outra org') returning id into g_other;
  er := pg_temp.err(format('select private.biz_agent_log(%L, %L, %L, ''whatsapp'', now())', v_org, c_other, g_ai)); rep := rep || pg_temp.chk(er like '%conversa não encontrada%', 'AGT-09 conversa de outra organização é recusada');
  er := pg_temp.err(format('select private.biz_agent_log(%L, %L, %L, ''whatsapp'', now())', v_org, c1, g_other)); rep := rep || pg_temp.chk(er like '%agente não encontrado%', 'AGT-10 agente de outra organização é recusado');
  er := pg_temp.err(format('select private.biz_agent_log(%L, %L, %L, ''telegram'', now())', v_org, c1, g_ai)); rep := rep || pg_temp.chk(er like '23514%' or er ilike '%check%', 'AGT-11 canal desconhecido é recusado pelo banco');
  er := pg_temp.err(format('insert into public.biz_agents (org_id, kind, display_name, user_id) values (%L, ''ai'', ''IA com usuário'', %L)', v_org, u_adm)); rep := rep || pg_temp.chk(er is not null, 'AGT-12 agente de IA não pode ter usuário humano');
  er := pg_temp.err(format('select private.biz_agent_log(%L, %L, %L, ''whatsapp'', now(), now() - interval ''1 hour'')', v_org, c1, g_ai)); rep := rep || pg_temp.chk(er is not null, 'AGT-13 fim antes do início é recusado');
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err(format('select public.biz_agent_summary(%L::date, %L::date)', current_date - 29, current_date)); rep := rep || pg_temp.chk(er like '42501%', 'AGT-14 quem não é administrador não vê o resumo');
  rep := rep || pg_temp.chk((select count(*) from public.biz_agents) = 0 and (select count(*) from public.biz_agent_activity) = 0, 'AGT-15 nem as tabelas: a RLS esconde agentes e atividade de quem não é administrador');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm);
  er := pg_temp.err(format('insert into public.biz_agents (org_id, kind, display_name) values (%L, ''ai'', ''Direto'')', v_org)); rep := rep || pg_temp.chk(er like '42501%', 'AGT-16 nem o administrador grava direto nas tabelas (escrita só pelo servidor)');
  er := pg_temp.err(format('select private.biz_agent_log(%L, %L, %L, ''whatsapp'', now())', v_org, c1, g_ai)); rep := rep || pg_temp.chk(er is not null, 'AGT-17 a gravação do atendimento não é acessível ao usuário');
  rep := rep || pg_temp.chk((select count(*) from public.biz_agents) = 2, 'AGT-18 o administrador lê só os agentes da própria organização');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm2); j := public.biz_agent_summary(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'agents') = 1 and not (j ->> 'has_data')::boolean and not exists (select 1 from jsonb_array_elements(j -> 'agents') x where x ->> 'name' like '%N89' and x ->> 'name' not like 'Agente%'), 'AGT-19 outra organização vê apenas os próprios agentes e nenhuma atividade desta');
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.biz_agent_summary(date,date)', 'execute') and not has_table_privilege('anon', 'public.biz_agents', 'select') and not has_function_privilege('authenticated', 'private.biz_agent_log(uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,text,int,int,bigint)', 'execute'), 'AGT-20 anônimo sem acesso; a gravação interna não é executável por usuários');
  rep := rep || pg_temp.chk((select count(*) from public.crm_conversations c where c.id = c1 and c.channel = 'whatsapp') = 1 and exists (select 1 from pg_constraint where conrelid = 'public.crm_conversations'::regclass and pg_get_constraintdef(oid) like '%whatsapp%phone%email%' and pg_get_constraintdef(oid) not like '%instagram%'), 'AGT-21 o check de canais das conversas NÃO foi alterado (Instagram/Messenger ficam para a Sprint 04+)');

  raise exception 'RELATORIO_N89%', rep;
end $$;
