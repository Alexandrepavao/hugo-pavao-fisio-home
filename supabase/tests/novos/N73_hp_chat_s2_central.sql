-- NOVO — N73: HP Chat Sprint 02.6.2 (migration 260) — Central de Custos: filtros, consumo, extrato sem texto, exportação auditada, isolamento. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
-- envia uma mensagem (como o servidor faz) e registra o aceite da Meta
create or replace function pg_temp.sendmsg(p_org uuid, p_unit uuid, p_conv uuid, p_acc uuid, p_user uuid, p_wamid text, p_type text default 'text', p_tpl uuid default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, message_type, template_id, chat_account_id, author_user_id)
    values (p_org, p_unit, p_conv, 'outbound', 'Teste de custo', 'whatsapp_cloud', 'whatsapp_cloud', 'sending', p_type, p_tpl, p_acc, p_user) returning id into v;
  perform public.chat_send_accepted(v, p_wamid); return v;
end $$;
-- aviso de status da Meta (com ou sem pricing) aplicado como o processador da fila faz
create or replace function pg_temp.status_ev(p_acc uuid, p_wamid text, p_status text, p_off int, p_pricing jsonb default null, p_recipient text default null) returns void language plpgsql as $$
declare e public.chat_events; pl jsonb; v_ts bigint := extract(epoch from now())::bigint - p_off;
begin
  pl := jsonb_build_object('wamid', p_wamid, 'status', p_status, 'ts', v_ts::text) || case when p_pricing is null then '{}'::jsonb else jsonb_build_object('pricing', p_pricing) end || case when p_recipient is null then '{}'::jsonb else jsonb_build_object('recipient', p_recipient) end;
  insert into public.chat_events (event_key, account_id, kind, payload) values ('s:' || p_wamid || ':' || p_status || ':' || v_ts, p_acc, 'status', pl) on conflict (event_key) do update set payload = excluded.payload returning * into e;
  perform private.chat_apply_status(e);
end $$;
create or replace function pg_temp.lv(p_wamid text) returns text language sql as $$ select level || ':' || coalesce(amount_micros::text, 'null') from public.chat_message_cost where provider_message_id = p_wamid $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; ub uuid; acc uuid; acc2 uuid; rep text := ''; p1 uuid; p2 uuid; p3 uuid; c1 uuid; c2 uuid; c3 uuid; tpl uuid; j jsonb; s jsonb; k int;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_mon0 date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid(); u_att uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Outra organização N73', 'n73-outra') returning id into v_org2;
  insert into public.chat_billing_account (org_id) values (v_org2) on conflict do nothing;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N73 A', 'n73-a') returning id into ua;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N73 B', 'n73-b') returning id into ub;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n73.local'),(u_s1,'authenticated','authenticated','s1@n73.local'),(u_mgr2,'authenticated','authenticated','m2@n73.local'),(u_att,'authenticated','authenticated','a@n73.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N73'),(u_s1, v_org, null, 'Comercial N73'),(u_mgr2, v_org2, null, 'Gestor outra org'),(u_att, v_org, null, 'Atendente N73');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua),(v_org2, u_mgr2, 'manager', null),(v_org, u_att, 'sales', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org, ua, '730000000000073', '830000000000073', 'Número A') returning id into acc;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org, ub, '730000000000074', '830000000000074', 'Número B') returning id into acc2;
  insert into public.people (org_id, unit_id, full_name, origin) values (v_org, ua, 'Ana Souza N73', 'instagram') returning id into p1;
  insert into public.people (org_id, unit_id, full_name, origin) values (v_org, ua, 'Bruno Lima N73', 'indicacao') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ub, 'Carla Dias N73') returning id into p3;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988730001', true),(v_org, p2, 'phone', '+5511988730002', true),(v_org, p3, 'phone', '+5511988730003', true);
  insert into public.person_kinds (person_id, kind) values (p1, 'patient') on conflict do nothing;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, 'whatsapp', now(), now(), now()) returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p2, 'whatsapp', now(), now(), now()) returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ub, p3, 'whatsapp', now(), now(), now()) returning id into c3;
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values (v_org, acc, 'lembrete_n73', 'pt_BR', 'UTILITY', 'APPROVED', 'Lembrete {{1}}', 1, true) returning id into tpl;

  -- mensagens: A1 serviço entregue (franquia) · A2 utilidade classificada e lida · A3 marketing classificada · A4 falhou · B1 serviço em outro número/unidade/atendente · S1 sem classificação (estimada)
  perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N73A1'); perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N73A2', 'template', tpl);
  perform pg_temp.sendmsg(v_org, ua, c2, acc, u_att, 'wamid.N73A3', 'template', tpl); perform pg_temp.sendmsg(v_org, ua, c2, acc, u_att, 'wamid.N73A4');
  perform pg_temp.sendmsg(v_org, ub, c3, acc2, u_mgr, 'wamid.N73B1'); perform pg_temp.sendmsg(v_org, ua, c1, acc, u_att, 'wamid.N73S1');
  perform pg_temp.status_ev(acc, 'wamid.N73A1', 'delivered', 50, '{"category":"service","type":"regular","billable":true,"subtype":"free_tier"}'::jsonb, '5511988730001');
  perform pg_temp.status_ev(acc, 'wamid.N73A2', 'delivered', 50, '{"category":"utility","type":"regular","billable":true}'::jsonb, '5511988730001'); perform pg_temp.status_ev(acc, 'wamid.N73A2', 'read', 40);
  perform pg_temp.status_ev(acc, 'wamid.N73A3', 'delivered', 50, '{"category":"marketing","type":"regular","billable":true}'::jsonb, '5511988730002');
  perform pg_temp.status_ev(acc, 'wamid.N73A4', 'failed', 50);
  perform pg_temp.status_ev(acc2, 'wamid.N73B1', 'delivered', 50, '{"category":"service","type":"regular","billable":true}'::jsonb, '5511988730003');
  -- datas: tudo no mês corrente; A2 e A3 no dia 1 (para testar período), o resto hoje
  update public.chat_message_cost set bucket_at = (v_mon0::timestamp at time zone 'America/Sao_Paulo') + interval '10 hours' where provider_message_id in ('wamid.N73A2','wamid.N73A3');
  update public.chat_message_cost set bucket_at = ((v_today - 40)::timestamp at time zone 'America/Sao_Paulo') + interval '14 hours' where provider_message_id = 'wamid.N73S1';

  -- ============ 1) PERMISSÕES E ISOLAMENTO
  rep := rep || pg_temp.chk(has_function_privilege('authenticated', 'public.chat_costs_consumption(jsonb)', 'execute') and not has_function_privilege('anon', 'public.chat_costs_statement(jsonb,integer,integer)', 'execute')
    and not has_function_privilege('authenticated', 'private.chat_cost_rows(uuid,jsonb)', 'execute'), 'consumo e extrato só para autenticado; o filtro interno não é público');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_costs_consumption('{}'::jsonb)$q$) like '42501%' and pg_temp.err($q$select public.chat_costs_statement('{}'::jsonb)$q$) like '42501%'
    and pg_temp.err($q$select public.chat_costs_filters()$q$) like '42501%' and pg_temp.err($q$select public.chat_costs_export_log('{}'::jsonb, 1)$q$) like '42501%', 'quem não é administrador não vê consumo, extrato, filtros nem exporta');
  perform pg_temp.as_user(u_mgr2);
  s := public.chat_costs_statement(jsonb_build_object('from', v_today - 60, 'to', v_today)); j := public.chat_costs_consumption(jsonb_build_object('from', v_today - 60, 'to', v_today));
  rep := rep || pg_temp.chk((s ->> 'total')::int = 0 and (j -> 'current' ->> 'total')::int = 0, 'isolamento: a outra organização não enxerga nenhuma linha');
  perform pg_temp.as_user(u_mgr);

  -- ============ 2) FILTROS
  s := public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today));
  rep := rep || pg_temp.chk((s ->> 'total')::int = 5, 'mês corrente: 5 mensagens (a de 40 dias atrás fica de fora)');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_today - 60, 'to', v_today)) ->> 'total')::int = 6, 'período personalizado de 60 dias inclui a antiga');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'unit', ub)) ->> 'total')::int = 1 and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'account', acc)) ->> 'total')::int = 4,
    'filtro por unidade e por número de WhatsApp');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'user', u_att)) ->> 'total')::int = 2, 'filtro por atendente');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'category', 'utility')) ->> 'total')::int = 1 and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'category', 'service')) ->> 'total')::int = 3 and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'category', 'marketing')) ->> 'total')::int = 1, 'filtro por categoria (a da Meta, senão a estimada)');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'charge', 'charged')) ->> 'total')::int = 3 and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'charge', 'free')) ->> 'total')::int = 1
    and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'charge', 'not_charged')) ->> 'total')::int = 1, 'filtro por tipo de cobrança: tarifada, gratuita e não cobrada');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'status', 'read')) ->> 'total')::int = 1 and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'status', 'failed')) ->> 'total')::int = 1, 'filtro por estado da entrega');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'origin', 'instagram')) ->> 'total')::int = 2 and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'origin', '__sem')) ->> 'total')::int = 1,
    'filtro por origem no CRM (inclui “sem origem”)');
  rep := rep || pg_temp.chk((public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'category', 'utility; drop table x')) ->> 'total')::int = 0, 'valor estranho no filtro não casa com nada (e não quebra)');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_costs_statement('{"from":"2025-01-01","to":"2026-12-31"}'::jsonb)$q$) like 'P0001%' and pg_temp.err($q$select public.chat_costs_consumption('{"from":"2026-12-10","to":"2026-12-01"}'::jsonb)$q$) like 'P0001%', 'período inválido ou maior que 400 dias é recusado');
  j := public.chat_costs_filters();
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'accounts') >= 2 and j -> 'origins' @> '"instagram"'::jsonb and j -> 'attendants' @> jsonb_build_array(jsonb_build_object('id', u_att, 'name', 'Atendente N73')), 'lista de filtros: números, origens e atendentes');

  -- ============ 3) EXTRATO: SEM TEXTO, CONTATO MÍNIMO, DADOS DA TARIFA
  s := public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'category', 'utility'));
  rep := rep || pg_temp.chk(s -> 'rows' -> 0 ->> 'wamid' = 'wamid.N73A2' and s -> 'rows' -> 0 ->> 'contact' = 'Ana N. · …0001' and s -> 'rows' -> 0 ->> 'attendant' = 'Gestor N73' and s -> 'rows' -> 0 ->> 'unit' = 'Unidade N73 A', 'contato abreviado (nome + inicial + últimos 4 dígitos), atendente e unidade');
  rep := rep || pg_temp.chk(not (s -> 'rows' -> 0 ? 'body') and not (s -> 'rows' -> 0 ? 'text') and not (s -> 'rows' -> 0 ? 'phone') and (s::text !~* 'Teste de custo'), 'nenhum texto de mensagem nem telefone completo no extrato');
  rep := rep || pg_temp.chk((s -> 'rows' -> 0 ->> 'rate_micros')::bigint = 35000 and (s -> 'rows' -> 0 ->> 'amount_micros')::bigint = 35000 and s -> 'rows' -> 0 ->> 'charge' = 'tarifada' and s -> 'rows' -> 0 ->> 'status' = 'read'
    and s -> 'rows' -> 0 ->> 'info_source' like 'webhook%' and s -> 'rows' -> 0 ->> 'reconciliation' = 'nao_conciliado' and s -> 'rows' -> 0 ->> 'rate_source' is not null and s -> 'rows' -> 0 ->> 'level' = 'classificado', 'tarifa aplicada, fonte, valor, estado e conciliação (ainda não conciliado)');
  s := public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today, 'charge', 'free'));
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(s -> 'rows') x where x ->> 'free_reason' is not null) = 1, 'cobrança gratuita informa o motivo');
  s := public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today), 2, 0);
  rep := rep || pg_temp.chk(jsonb_array_length(s -> 'rows') = 2 and (s ->> 'total')::int = 5 and (public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today), 2, 4) -> 'rows' ->> 0) is not null
    and jsonb_array_length(public.chat_costs_statement(jsonb_build_object('from', v_mon0, 'to', v_today), 2, 5) -> 'rows') = 0, 'paginação: página de 2 linhas e total de 5');

  -- ============ 4) CONSUMO
  j := public.chat_costs_consumption(jsonb_build_object('from', v_mon0, 'to', v_today));
  rep := rep || pg_temp.chk((j -> 'current' ->> 'total')::int = 5 and (j -> 'current' ->> 'micros')::bigint = 391700, 'consumo do mês: total e valor em micros (sem ponto flutuante)');
  rep := rep || pg_temp.chk((j -> 'current' ->> 'delivered')::int = 4 and (j -> 'current' ->> 'read')::int = 1 and (j -> 'current' ->> 'failed')::int = 1, 'entregues, lidas e falhas contadas à parte');
  rep := rep || pg_temp.chk((j -> 'current' ->> 'charged')::int = 3 and (j -> 'current' ->> 'free')::int = 1 and (j -> 'current' ->> 'not_charged')::int = 1, 'cobradas, gratuitas e não cobradas');
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'by_hour') = 24 and jsonb_array_length(j -> 'by_weekday') = 7 and jsonb_typeof(j -> 'by_category') = 'array' and jsonb_typeof(j -> 'kpi' -> 'd30') = 'object', 'horas (24), dias da semana (7), categorias e indicadores de calendário');
  rep := rep || pg_temp.chk((j -> 'month_cumulative' -> 'series' -> -1 ->> 'cumulative')::bigint = (j -> 'current' ->> 'micros')::bigint and (j -> 'month_cumulative' ->> 'budget_micros')::bigint > 0
    and (j -> 'month_cumulative' -> 'series' -> -1 ->> 'pace') is not null, 'acumulado do mês fecha com o total e traz o ritmo do orçamento');
  rep := rep || pg_temp.chk((j ->> 'average_per_charged')::bigint = 130567 and (j ->> 'average_per_conversation') is not null, 'médias: por mensagem tarifada e por conversa');
  j := public.chat_costs_consumption(jsonb_build_object('from', v_today - 60, 'to', v_today - 41));
  rep := rep || pg_temp.chk((j -> 'current' ->> 'total')::int = 0 and (j ->> 'average_per_charged') is null and (j ->> 'average_per_day')::bigint = 0, 'sem dados no período: médias por mensagem ficam vazias (não são zero inventado)');
  j := public.chat_costs_consumption(jsonb_build_object('from', v_today - 49, 'to', v_today - 40));
  rep := rep || pg_temp.chk((j -> 'current' ->> 'total')::int = 1 and (j -> 'current' ->> 'micros') is not null, 'período antigo traz a mensagem de 40 dias atrás');
  j := public.chat_costs_consumption(jsonb_build_object('from', v_today - 4, 'to', v_today));
  rep := rep || pg_temp.chk((j -> 'previous' ->> 'to')::date = v_today - 5 and (j -> 'previous' ->> 'from')::date = v_today - 9 and (j -> 'prev' ->> 'total') is not null, 'período anterior de mesmo tamanho para comparação');

  -- ============ 5) EXPORTAÇÃO AUDITADA
  perform public.chat_costs_export_log(jsonb_build_object('from', v_mon0, 'to', v_today, 'unit', ua), 4);
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.audit_log where entity_type = 'chat_costs_statement' and action = 'export' and actor_user_id = u_mgr and (new_values ->> 'rows')::int = 4) = 1
    and (select (new_values -> 'filters' ->> 'unit') from public.audit_log where entity_type = 'chat_costs_statement' and actor_user_id = u_mgr order by id desc limit 1) = ua::text, 'a exportação fica registrada (quem, quando, filtros, quantidade) sem conteúdo');
  raise exception 'RELATORIO_N73%', rep;
end $$;
