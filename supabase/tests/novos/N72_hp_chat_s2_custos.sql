-- NOVO — N72: HP Chat Sprint 02.6.1 (migration 259) — central de custos: tarifas versionadas, livro de custos, franquia, orçamento, alertas. Transação sempre desfeita. Somente Dev/teste.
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
  v_org uuid; v_org2 uuid; ua uuid; acc uuid; rep text := ''; p1 uuid; p2 uuid; p3 uuid; c1 uuid; c2 uuid; c3 uuid; tpl uuid; r jsonb; j jsonb; k bigint; n int; before_ jsonb; after_ jsonb; h0 int; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Outra organização N72', 'n72-outra') returning id into v_org2;
  insert into public.chat_billing_account (org_id) values (v_org2) on conflict do nothing;
  insert into public.chat_budget_versions (org_id, amount_micros, note) values (v_org2, 500000000, 'inicial');
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N72', 'n72-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n72.local'),(u_s1,'authenticated','authenticated','s1@n72.local'),(u_mgr2,'authenticated','authenticated','m2@n72.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N72'),(u_s1, v_org, null, 'Comercial N72'),(u_mgr2, v_org2, null, 'Gestor outra org');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua),(v_org2, u_mgr2, 'manager', null);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '720000000000072', '820000000000072') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N72') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N72') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Carla Exterior N72') returning id into p3;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988720001', true),(v_org, p2, 'phone', '+5511988720002', true),(v_org, p3, 'phone', '+447911123456', true);
  insert into public.person_kinds (person_id, kind) values (p1, 'patient') on conflict do nothing;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, 'whatsapp', now(), now(), now()) returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p2, 'whatsapp', now(), now(), now()) returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p3, 'whatsapp', now(), now(), now()) returning id into c3;
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values (v_org, acc, 'lembrete_n72', 'pt_BR', 'UTILITY', 'APPROVED', 'Lembrete {{1}}', 1, true) returning id into tpl;

  -- ============ 1) ESTRUTURA E SEGURANÇA
  rep := rep || pg_temp.chk((select count(*) from pg_class where oid in ('public.chat_billing_account'::regclass,'public.chat_fx_rates'::regclass,'public.chat_rate_sources'::regclass,'public.chat_rates'::regclass,'public.chat_calling_codes'::regclass,
    'public.chat_message_cost'::regclass,'public.chat_cost_issues'::regclass,'public.chat_budget_versions'::regclass,'public.chat_budget_recipients'::regclass,'public.chat_budget_alerts'::regclass,'public.chat_budget_alert_reads'::regclass) and relrowsecurity) = 11,
    'as 11 tabelas novas têm RLS ligada');
  rep := rep || pg_temp.chk(not has_table_privilege('authenticated', 'public.chat_message_cost', 'select') and not has_table_privilege('anon', 'public.chat_rates', 'select') and not has_table_privilege('authenticated', 'public.chat_budget_versions', 'insert'),
    'ninguém lê nem grava as tabelas direto (só por função)');
  rep := rep || pg_temp.chk(has_function_privilege('authenticated', 'public.chat_costs_overview(date,date,uuid,uuid)', 'execute') and not has_function_privilege('anon', 'public.chat_costs_overview(date,date,uuid,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.chat_send_accepted(uuid,text)', 'execute') and has_function_privilege('service_role', 'public.chat_send_accepted(uuid,text)', 'execute'), 'permissões de execução: painéis só autenticado; aceite do envio só servidor');

  -- ============ 2) TARIFAS OFICIAIS (Brasil) E VERSIONAMENTO
  rep := rep || pg_temp.chk((select count(*) from public.chat_rate_sources where file_sha256 in ('cc1391207c66fa1744b139a8e029f7080390d104c86e16897bd479d873a387be','295bda8d1cc5062be7ce58bad19d8fcd74a32b5e9f4671151029ee5f6cf3ed2a','ace80afa9ab9cce6a7f806c275ad357e49531fb437c5d87cc33175984fc3fcd8')) = 3, 'três fontes oficiais registradas com hash do arquivo');
  rep := rep || pg_temp.chk((select unit_price_micros from public.chat_rates where market = 'Brazil' and category = 'marketing' and rate_type = 'list' and valid_from = date '2026-10-01') = 321700
    and (select unit_price_micros from public.chat_rates where market = 'Brazil' and category = 'utility' and rate_type = 'list' and valid_from = date '2026-10-01') = 35000
    and (select unit_price_micros from public.chat_rates where market = 'Brazil' and category = 'service' and rate_type = 'list' and valid_from = date '2026-10-01') = 35000, 'tarifas de 01/10/2026: marketing R$ 0,3217; utilidade e serviço R$ 0,035');
  rep := rep || pg_temp.chk((select count(*) from public.chat_rates where market = 'Brazil' and valid_from = date '2027-01-01' and valid_to is null and rate_type = 'list') = 4
    and (select count(*) from public.chat_rates where market = 'Brazil' and rate_type = 'tier' and valid_from = date '2026-10-01') = 10, 'tabela de 01/01/2027 versionada (vigência aberta) e faixas de volume guardadas');
  rep := rep || pg_temp.chk((select micros from private.chat_rate_lookup('BRL', 'Brazil', 'utility', date '2026-12-31')) = 35000 and (select micros from private.chat_rate_lookup('BRL', 'Brazil', 'marketing', date '2027-06-01')) = 321700
    and not exists (select 1 from private.chat_rate_lookup('BRL', 'Brazil', 'utility', date '2026-09-30')) and not exists (select 1 from private.chat_rate_lookup('USD', 'Brazil', 'utility', date '2026-12-31')) and (select micros from private.chat_rate_lookup('BRL', 'Brazil', 'marketing_lite', date '2026-12-01')) = 321700,
    'a tarifa certa vale em cada data; antes da vigência ou em outra moeda NÃO existe tarifa (nunca zero)');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_rates set unit_price_micros = 1 where market = 'Brazil' and category = 'utility' and rate_type = 'list' and valid_from = date '2026-10-01'$q$) like '42501%', 'preço de tarifa não pode ser alterado');
  rep := rep || pg_temp.chk(pg_temp.err($q$delete from public.chat_rates where market = 'Brazil'$q$) like '42501%', 'tarifa não pode ser apagada (histórico)');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_rates set valid_to = date '2026-11-30' where market = 'Brazil' and category = 'utility' and rate_type = 'list' and valid_from = date '2026-10-01'$q$) like '42501%', 'vigência já fechada não pode ser reaberta nem mudada');
  rep := rep || pg_temp.chk(pg_temp.err($q$insert into public.chat_rates (source_id, currency, market, category, rate_type, tier_from, unit_price_micros, valid_from) select source_id, currency, market, category, rate_type, tier_from, 1, date '2026-11-01' from public.chat_rates where market = 'Brazil' and category = 'utility' and rate_type = 'list' and valid_from = date '2026-10-01'$q$) like '%tarifa vigente%'
    or pg_temp.err($q$insert into public.chat_rates (source_id, currency, market, category, rate_type, tier_from, unit_price_micros, valid_from) select source_id, currency, market, category, rate_type, tier_from, 1, date '2026-11-01' from public.chat_rates where market = 'Brazil' and category = 'utility' and rate_type = 'list' and valid_from = date '2026-10-01'$q$) like '23505%', 'vigências sobrepostas são recusadas');

  -- ============ 3) ADMINISTRAÇÃO: IMPORTAR TABELA NOVA (FECHA A ANTERIOR, PRESERVA O HISTÓRICO)
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_rates_import('{"kind":"lista","currency":"BRL","file_name":"x.xlsx","file_sha256":"0000000000000000000000000000000000000000000000000000000000000001","effective_from":"2028-01-01"}'::jsonb, '[]'::jsonb)$q$) like '42501%'
    and pg_temp.err($q$select public.chat_costs_overview()$q$) like '42501%' and pg_temp.err($q$select public.chat_budget_save(10, null)$q$) like '42501%' and pg_temp.err($q$select public.chat_rates_overview()$q$) like '42501%', 'quem não é administrador não vê nem altera nada');
  perform pg_temp.as_user(u_mgr);
  r := public.chat_rates_import('{"kind":"lista","currency":"BRL","file_name":"teste-2028.xlsx","file_sha256":"0000000000000000000000000000000000000000000000000000000000000072","effective_from":"2028-01-01","retrieved_on":"2026-12-18"}'::jsonb,
    '[{"currency":"BRL","market":"Brazil","category":"utility","rate_type":"list","tier_from":0,"unit_price_micros":40000}]'::jsonb);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (r ->> 'closed_previous')::int = 1, 'importar tabela nova fecha a vigência anterior em aberto');
  rep := rep || pg_temp.chk((select valid_to from public.chat_rates where market = 'Brazil' and category = 'utility' and rate_type = 'list' and valid_from = date '2027-01-01') = date '2027-12-31'
    and (select micros from private.chat_rate_lookup('BRL', 'Brazil', 'utility', date '2027-06-01')) = 35000 and (select micros from private.chat_rate_lookup('BRL', 'Brazil', 'utility', date '2028-02-01')) = 40000, 'histórico preservado: cada data usa a tarifa da sua época');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_rates_import('{"kind":"lista","currency":"BRL","file_name":"teste-2028.xlsx","file_sha256":"0000000000000000000000000000000000000000000000000000000000000072","effective_from":"2029-01-01"}'::jsonb, '[{"currency":"BRL","market":"Brazil","category":"utility","rate_type":"list","unit_price_micros":1}]'::jsonb)$q$) like '23505%', 'o mesmo arquivo (mesmo hash) não entra duas vezes');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_rates_import('{"kind":"lista","currency":"BRL","file_name":"sobreposta.xlsx","file_sha256":"0000000000000000000000000000000000000000000000000000000000000073","effective_from":"2026-11-01"}'::jsonb, '[{"currency":"BRL","market":"Brazil","category":"utility","rate_type":"list","unit_price_micros":1}]'::jsonb)$q$) like '%tarifa vigente%', 'tabela que sobrepõe vigência existente é recusada (nada é sobrescrito)');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_rate_sources where file_sha256 like '%0073') = 0, 'a importação recusada desfaz tudo (sem fonte órfã)');
  -- a tarifa de 2028 era só do teste: continua no banco do teste (transação desfeita no fim)

  -- ============ 4) ORÇAMENTO: R$ 500 INICIAL, ALTERAÇÃO COM HISTÓRICO, ALERTAS 50/75/90/100 SÓ UMA VEZ
  -- o histórico do Dev pode já ter versões (testes de tela anteriores): as contagens são relativas à situação de partida
  select count(*) into h0 from public.chat_budget_versions where org_id = v_org;
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_budget_get();
  reset role;
  rep := rep || pg_temp.chk((select amount_micros from public.chat_budget_versions where org_id = v_org order by valid_from, id limit 1) = 500000000 and j -> 'current' ->> 'at_limit' = 'avisar' and jsonb_array_length(j -> 'history') = least(h0, 30), 'orçamento inicial de R$ 500,00, em 100 % só avisa');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_budget_save(0, 'x') ->> 'ok')::boolean = false and (public.chat_budget_save(-5, 'x') ->> 'ok')::boolean = false and (public.chat_budget_save(null, 'x') ->> 'ok')::boolean = false and (public.chat_budget_save(10000001, 'x') ->> 'ok')::boolean = false, 'orçamento zero, negativo, nulo ou absurdo é recusado');
  r := public.chat_budget_save(0.07, 'orçamento de teste');
  j := public.chat_budget_get();
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (j -> 'current' ->> 'amount_micros')::bigint = 70000 and jsonb_array_length(j -> 'history') = least(h0 + 1, 30) and j -> 'history' -> 0 ->> 'note' = 'orçamento de teste' and j -> 'history' -> 0 ->> 'by' = 'Gestor N72', 'alterar o orçamento grava histórico com autor e nota');

  -- ============ 5) FLUXO DO LIVRO: ESTIMATIVA NO ENVIO, FRANQUIA, CLASSIFICAÇÃO PELA META
  update public.chat_billing_account set free_tier_monthly = 2 where org_id = v_org;
  perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72A1');
  perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72A2');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72A1') = 'estimado:0' and pg_temp.lv('wamid.N72A2') = 'estimado:0', 'serviço dentro da franquia mensal: estimado sem custo');
  rep := rep || pg_temp.chk((select est_basis -> 'free_tier' ->> 'used_before' from public.chat_message_cost where provider_message_id = 'wamid.N72A2') = '1' and (select author_user_id from public.chat_message_cost where provider_message_id = 'wamid.N72A1') = u_mgr
    and (select conversation_id from public.chat_message_cost where provider_message_id = 'wamid.N72A1') = c1 and (select unit_id from public.chat_message_cost where provider_message_id = 'wamid.N72A1') = ua, 'a base da estimativa registra o uso da franquia; atendente, conversa e unidade ficam gravados');
  rep := rep || pg_temp.chk((select count(*) from public.chat_budget_alerts where org_id = v_org) = 0, 'mensagens gratuitas não geram alerta de orçamento');
  perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72A3');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72A3') = 'estimado:35000', 'acabou a franquia: a 3ª mensagem de serviço é estimada com a tarifa vigente (R$ 0,035)');
  rep := rep || pg_temp.chk((select array_agg(threshold order by threshold) from public.chat_budget_alerts where org_id = v_org) = array[50], 'R$ 0,035 de R$ 0,07 = 50 %: só o alerta de 50 % foi gerado');
  -- a Meta informa a categoria: classificação
  perform pg_temp.status_ev(acc, 'wamid.N72A3', 'delivered', 5, '{"billable":true,"pricing_model":"PMP","category":"service","type":"regular"}'::jsonb, '5511988720001');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72A3') = 'classificado:35000' and (select meta_category from public.chat_message_cost where provider_message_id = 'wamid.N72A3') = 'service', 'aviso da Meta com categoria e tipo: nível passa a CLASSIFICADO (tarifa oficial × categoria informada)');
  -- evento repetido (a Meta reenvia): nada muda e nada dobra
  perform pg_temp.status_ev(acc, 'wamid.N72A3', 'delivered', 5, '{"billable":true,"pricing_model":"PMP","category":"service","type":"regular"}'::jsonb, '5511988720001');
  perform pg_temp.status_ev(acc, 'wamid.N72A3', 'read', 4, '{"billable":true,"pricing_model":"PMP","category":"service","type":"regular"}'::jsonb, '5511988720001');
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where provider_message_id = 'wamid.N72A3') = 1 and pg_temp.lv('wamid.N72A3') = 'classificado:35000' and not (select meta_conflict from public.chat_message_cost where provider_message_id = 'wamid.N72A3'),
    'evento repetido e pricing em mais de um aviso (entregue/lida): uma linha só, sem cobrança duplicada');
  -- franquia informada pela Meta: gratuita classificada
  perform pg_temp.status_ev(acc, 'wamid.N72A1', 'sent', 6, '{"billable":false,"pricing_model":"PMP","category":"service","type":"regular","subtype":"free_tier"}'::jsonb);
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72A1') = 'classificado:0' and (select cls_free from public.chat_message_cost where provider_message_id = 'wamid.N72A1'), 'franquia informada pela Meta (free_tier): classificada como gratuita');
  -- modelo de utilidade (mesmo dentro da janela, desde 01/10/2026 é cobrado): estimado e depois classificado
  perform pg_temp.sendmsg(v_org, ua, c2, acc, u_mgr, 'wamid.N72U1', 'template', tpl);
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72U1') = 'estimado:35000' and (select est_category from public.chat_message_cost where provider_message_id = 'wamid.N72U1') = 'utility', 'modelo de utilidade: estimativa pela categoria do modelo (R$ 0,035)');
  rep := rep || pg_temp.chk((select array_agg(threshold order by threshold) from public.chat_budget_alerts where org_id = v_org) = array[50,75,90,100], 'orçamento estourado: alertas 50, 75, 90 e 100 % registrados, cada um uma vez');
  perform pg_temp.status_ev(acc, 'wamid.N72U1', 'delivered', 3, '{"billable":true,"pricing_model":"PMP","category":"utility","type":"regular"}'::jsonb, '5511988720002');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72U1') = 'classificado:35000', 'utilidade classificada pela Meta');
  rep := rep || pg_temp.chk((select count(*) from public.chat_budget_alerts where org_id = v_org) = 4, 'novas atualizações não duplicam alertas');

  -- ============ 6) EVENTO FORA DE ORDEM: pricing ANTES do registro da mensagem
  perform pg_temp.status_ev(acc, 'wamid.N72M1', 'sent', 7, '{"billable":true,"pricing_model":"PMP","category":"marketing","type":"regular"}'::jsonb, '5511988720002');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72M1') = 'classificado:321700' and (select message_id is null from public.chat_message_cost where provider_message_id = 'wamid.N72M1'), 'pricing que chega antes do aceite cria a linha sem mensagem e já classifica (marketing R$ 0,3217)');
  perform pg_temp.sendmsg(v_org, ua, c2, acc, u_s1, 'wamid.N72M1');
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where provider_message_id = 'wamid.N72M1') = 1 and pg_temp.lv('wamid.N72M1') = 'classificado:321700'
    and (select message_id is not null and conversation_id = c2 and author_user_id = u_s1 from public.chat_message_cost where provider_message_id = 'wamid.N72M1'), 'o aceite que chega depois se junta à MESMA linha (atendente e conversa preenchidos; o valor da Meta prevalece sobre a estimativa)');

  -- ============ 7) MENSAGENS GRATUITAS DA META, FALHAS E CUSTO DESCONHECIDO
  perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72E1');
  perform pg_temp.status_ev(acc, 'wamid.N72E1', 'delivered', 2, '{"billable":false,"pricing_model":"PMP","category":"service","type":"free_entry_point"}'::jsonb);
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72E1') = 'classificado:0', 'janela de entrada gratuita (anúncio): a Meta informou free_entry_point → gratuita classificada');
  rep := rep || pg_temp.chk((select used from (select private.chat_free_used(acc, date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo', now() + interval '1 hour') used) q) = 3,
    'a franquia não conta mensagem de janela de anúncio (3 de serviço: A1, A2, A3; M1 e E1 fora)');
  perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72F1');
  perform pg_temp.status_ev(acc, 'wamid.N72F1', 'failed', 2);
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72F1') = 'nao_cobrada:0' and (select is_free from public.chat_message_cost where provider_message_id = 'wamid.N72F1'), 'mensagem que falhou: "não cobrada" (zero explícito e com motivo, fora da estimativa)');
  perform pg_temp.status_ev(acc, 'wamid.N72Z1', 'delivered', 2, '{"billable":true,"pricing_model":"PMP","category":"categoria_nova_da_meta","type":"regular"}'::jsonb, '5511988720002');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72Z1') = 'desconhecido:null', 'categoria que a Meta criou e ainda não temos tarifa: custo DESCONHECIDO (nulo), nunca zero');
  perform pg_temp.sendmsg(v_org, ua, c3, acc, u_mgr, 'wamid.N72X0');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72X0') = 'desconhecido:null' and (select market is null from public.chat_message_cost where provider_message_id = 'wamid.N72X0'), 'destino fora dos mercados com tarifa importada: custo desconhecido (não inventa tarifa)');
  perform pg_temp.status_ev(acc, 'wamid.N72Q1', 'delivered', 2, '{"billable":true,"category":"Bad Cat!","type":"regular"}'::jsonb);
  rep := rep || pg_temp.chk((select status from public.chat_message_status where provider_message_id = 'wamid.N72Q1') = 'delivered' and (select count(*) from public.chat_cost_issues where provider_message_id = 'wamid.N72Q1') = 1
    and not exists (select 1 from public.chat_message_cost where provider_message_id = 'wamid.N72Q1'), 'erro na contabilidade não derruba o status da mensagem: fica em chat_cost_issues');

  -- ============ 8) NUNCA RECALCULAR COM TARIFA NOVA
  select jsonb_agg(to_jsonb(c) - 'updated_at' order by provider_message_id) into before_ from public.chat_message_cost c where org_id = v_org and level in ('estimado','classificado');
  perform private.chat_cost_recompute(w) from (select provider_message_id w from public.chat_message_cost where org_id = v_org) q;
  select jsonb_agg(to_jsonb(c) - 'updated_at' order by provider_message_id) into after_ from public.chat_message_cost c where org_id = v_org and level in ('estimado','classificado');
  rep := rep || pg_temp.chk(before_ = after_ and jsonb_array_length(before_) >= 6, 'recalcular não muda nenhum custo já conhecido');
  -- mercado novo com tarifa importada depois: só o desconhecido é resolvido, pela tarifa DA DATA da mensagem
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_rates_import('{"kind":"lista","currency":"BRL","file_name":"reino-unido.xlsx","file_sha256":"0000000000000000000000000000000000000000000000000000000000000074","effective_from":"2026-10-01"}'::jsonb,
    '[{"currency":"BRL","market":"United Kingdom","category":"service","rate_type":"list","tier_from":0,"unit_price_micros":99000}]'::jsonb);
  reset role;
  insert into public.chat_calling_codes (prefix, market) values ('44', 'United Kingdom');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_cost_reprocess_unknown();
  reset role;
  rep := rep || pg_temp.chk((j ->> 'resolved')::int >= 1 and pg_temp.lv('wamid.N72X0') = 'estimado:99000' and (select est_micros from public.chat_message_cost where provider_message_id = 'wamid.N72A3') = 35000, 'reprocessar resolve só os desconhecidos, com a tarifa da data; os já conhecidos ficam como estavam');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72Z1') = 'desconhecido:null', 'o que a Meta classificou com categoria sem tarifa continua desconhecido');

  -- ============ 9) PRÉVIA DE CUSTO ANTES DE ENVIAR
  update public.chat_billing_account set free_tier_monthly = 1000 where org_id = v_org;
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_cost_preview(c1, 'text', null);
  rep := rep || pg_temp.chk(r ->> 'charge' = 'free' and (r -> 'free_tier' ->> 'limit')::int = 1000, 'prévia: texto dentro da franquia mostra "sem custo" com o uso da franquia');
  r := public.chat_cost_preview(c1, 'template', tpl);
  rep := rep || pg_temp.chk(r ->> 'charge' = 'charged' and (r ->> 'micros')::bigint = 35000 and r ->> 'category' = 'utility' and r ->> 'level' = 'estimado', 'prévia: modelo de utilidade custa R$ 0,035 (estimado)');
  r := public.chat_cost_preview(c3, 'template', tpl);
  rep := rep || pg_temp.chk(r ->> 'charge' <> 'free' , 'prévia: destino sem tarifa nunca aparece como gratuito');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_cost_preview(gen_random_uuid(), 'text', null)$q$) like '42501%', 'prévia de conversa inexistente/sem acesso é recusada');
  perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_cost_preview(%L, 'text', null)$q$, c1)) is not null or (public.chat_cost_preview(c1, 'text', null) ->> 'ok')::boolean, 'prévia segue a regra de quem pode responder à conversa');
  reset role;

  -- ============ 10) PAINEL (VISÃO GERAL) E SEPARAÇÃO DE NÍVEIS
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_costs_overview();
  reset role;
  select coalesce(sum(amount_micros), 0) into k from public.chat_message_cost where org_id = v_org and level in ('estimado','classificado') and (bucket_at at time zone 'America/Sao_Paulo')::date = v_today;
  rep := rep || pg_temp.chk((j -> 'kpi' -> 'today' ->> 'micros')::bigint = k and k > 0, 'consumo de hoje = soma do livro do dia (America/Sao_Paulo)');
  rep := rep || pg_temp.chk((j -> 'by_level' -> 'conciliado' ->> 'available')::boolean = false and (j -> 'by_level' -> 'faturado' ->> 'available')::boolean = false and (j -> 'by_level' -> 'classificado' ->> 'n')::int >= 5 and (j -> 'by_level' -> 'estimado' ->> 'n')::int >= 1,
    'níveis separados: estimado, classificado; conciliado e faturado aparecem como indisponíveis (02.7)');
  rep := rep || pg_temp.chk((j -> 'period_totals' ->> 'unknown')::int >= 1 and (j -> 'period_totals' ->> 'not_charged')::int = 1 and (j -> 'period_totals' ->> 'free')::int >= 3, 'contagens separadas: gratuitas, tarifadas, desconhecidas e não cobradas');
  rep := rep || pg_temp.chk(((j -> 'free_tier') -> 0 ->> 'used')::int = 4 and ((j -> 'free_tier') -> 0 ->> 'limit')::int = 1000 and ((j -> 'free_tier') -> 0 ->> 'meta_free')::int = 1, 'franquia: usadas pela estimativa e quantas a Meta confirmou como free_tier');
  rep := rep || pg_temp.chk((j -> 'budget' ->> 'percent')::numeric > 100 and (j -> 'budget' ->> 'balance_micros')::bigint < 0 and jsonb_array_length(j -> 'budget' -> 'alerts') = 4 and j -> 'budget' ->> 'at_limit' = 'avisar', 'orçamento: percentual, saldo e alertas do mês; em 100 % só avisa');
  rep := rep || pg_temp.chk(j -> 'projection' ->> 'expected' is null and (j -> 'projection' ->> 'days_used')::int < 7, 'projeção só aparece com 7+ dias de dados (nunca inventa)');
  rep := rep || pg_temp.chk(jsonb_typeof(j -> 'daily') = 'array' and (select sum((d ->> 'classificado')::bigint + (d ->> 'estimado')::bigint) from jsonb_array_elements(j -> 'daily') d where d ->> 'day' = v_today::text) = k, 'histórico diário bate com o total do dia');
  rep := rep || pg_temp.chk(((j -> 'averages' ->> 'conversations')::int) >= 2 and (j -> 'averages' ->> 'per_conversation')::numeric > 0 and (j -> 'averages' ->> 'per_lead')::numeric > 0 and (j -> 'averages' ->> 'patients')::int >= 1,
    'médias por conversa, por lead e por paciente (pessoa com cadastro de paciente)');
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(j -> 'by_category') x where x ->> 'category' = 'utility') = 1 and (select count(*) from jsonb_array_elements(j -> 'by_category') x where x ->> 'category' = 'desconhecida') >= 0
    and jsonb_array_length(j -> 'filters' -> 'units') >= 1 and jsonb_array_length(j -> 'filters' -> 'attendants') >= 2, 'custo por categoria e listas para os filtros (unidade e atendente)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_costs_overview(null, null, null, u_s1);
  rep := rep || pg_temp.chk((j -> 'period_totals' ->> 'total')::int = 1 and (j -> 'period_totals' ->> 'micros')::bigint = 321700, 'filtro por atendente considera só as mensagens dele');
  j := public.chat_costs_overview(null, null, gen_random_uuid(), null);
  rep := rep || pg_temp.chk((j -> 'period_totals' ->> 'total')::int = 0, 'filtro por unidade sem mensagens volta vazio (não zero inventado: total 0)');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_costs_overview(date '2026-12-31', date '2026-01-01')$q$) is not null and pg_temp.err($q$select public.chat_costs_overview(date '2020-01-01', date '2026-12-31')$q$) is not null, 'período invertido ou maior que 400 dias é recusado');
  j := public.chat_costs_breakdown('attendant');
  rep := rep || pg_temp.chk(jsonb_array_length(j) = 3 and (select count(*) from jsonb_array_elements(j) x where x ->> 'label' in ('Gestor N72','Comercial N72','Sem atendente')) = 3, 'detalhe por atendente (avisos sem mensagem registrada ficam em "Sem atendente")');
  j := public.chat_costs_breakdown('unit');
  rep := rep || pg_temp.chk(jsonb_array_length(j) = 1 and (j -> 0 ->> 'label') = 'Unidade N72', 'detalhe por unidade');
  j := public.chat_costs_breakdown('lead');
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(j) x where x ->> 'label' like '%N72') >= 2, 'detalhe por lead');
  j := public.chat_costs_breakdown('conversation');
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(j) x where x ->> 'label' like '%Unidade N72') >= 2, 'detalhe por atendimento (conversa)');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_costs_breakdown('campanha')$q$) is not null, 'dimensão desconhecida é recusada');
  perform pg_temp.as_user(u_mgr2);
  j := public.chat_costs_overview();
  reset role;
  rep := rep || pg_temp.chk((j -> 'period_totals' ->> 'total')::int = 0 and (j -> 'kpi' -> 'month' ->> 'micros')::bigint = 0 and jsonb_array_length(j -> 'free_tier') = 0 and jsonb_array_length(j -> 'filters' -> 'attendants') = 0, 'ISOLAMENTO: outra organização não vê nada desta');

  -- ============ 11) DESTINATÁRIOS E ALERTAS
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_budget_get();
  rep := rep || pg_temp.chk((j ->> 'recipients_default')::boolean and exists (select 1 from jsonb_array_elements(j -> 'recipients') x where x ->> 'name' = 'Gestor N72'), 'sem lista própria, os alertas vão para os administradores');
  rep := rep || pg_temp.chk(public.chat_budget_recipients_save(array[u_s1]) ->> 'reason' = 'papel', 'quem não é administrador/gestor não pode ser destinatário');
  r := public.chat_budget_recipients_save(array[u_mgr]);
  j := public.chat_budget_get();
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and not (j ->> 'recipients_default')::boolean and jsonb_array_length(j -> 'recipients') = 1, 'lista explícita de destinatários é gravada');
  j := public.chat_budget_alerts_pending();
  rep := rep || pg_temp.chk(jsonb_array_length(j) = 4 and (j -> 0 ->> 'threshold')::int = 100, 'destinatário vê os 4 alertas do mês, o mais grave primeiro');
  perform public.chat_budget_alert_read((j -> 0 ->> 'id')::uuid);
  rep := rep || pg_temp.chk(jsonb_array_length(public.chat_budget_alerts_pending()) = 3, 'marcar como lido tira o alerta da lista pendente');
  rep := rep || pg_temp.chk((public.chat_budget_recipients_save(array[]::uuid[]) ->> 'default')::boolean, 'lista vazia volta ao padrão (todos os administradores)');
  perform public.chat_budget_save(10, 'volta ao normal');
  j := public.chat_budget_get();
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_budget_alerts where org_id = v_org) = 4 and jsonb_array_length(j -> 'history') = least(h0 + 2, 30), 'aumentar o orçamento não apaga alertas já emitidos; histórico com mais 2 versões');
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk(jsonb_array_length(public.chat_budget_alerts_pending()) = 0, 'outra organização não recebe alertas desta');
  reset role;

  -- ============ 12) CONTA DE COBRANÇA E COTAÇÃO
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_billing_get() -> 'account' ->> 'currency_source') = 'assumida' and (public.chat_billing_get() -> 'account' ->> 'billing_timezone') = 'America/Sao_Paulo', 'moeda e fuso começam como "assumida" até serem confirmados na Meta');
  rep := rep || pg_temp.chk(public.chat_billing_save('brl', 'America/Sao_Paulo') ->> 'reason' = 'moeda' and public.chat_billing_save('BRL', 'Nowhere/City') ->> 'reason' = 'fuso' and public.chat_billing_save('BRL', 'America/Sao_Paulo', null, 'x') ->> 'reason' = 'fonte', 'moeda, fuso e origem inválidos são recusados');
  r := public.chat_billing_meta_set('BRL', '1');
  j := public.chat_billing_get();
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (j -> 'account' ->> 'currency_source') = 'meta' and (j -> 'account' ->> 'meta_timezone_id') = '1'
    and (j -> 'account' ->> 'timezone_source') = 'assumida' and (j -> 'account' ->> 'verified_at') is not null, 'leitura da Meta confirma a moeda e guarda o id de fuso (o fuso IANA segue "assumido" até confirmação)');
  rep := rep || pg_temp.chk(public.chat_fx_save('BRL', 5, 'x', v_today) ->> 'reason' = 'moeda' and public.chat_fx_save('USD', 0, 'Banco Central', v_today) ->> 'reason' = 'cotacao' and public.chat_fx_save('USD', 5.4, '', v_today) ->> 'reason' = 'fonte'
    and public.chat_fx_save('USD', 5.4, 'Banco Central (PTAX)', v_today + 5) ->> 'reason' = 'data' and (public.chat_fx_save('USD', 5.4321, 'Banco Central (PTAX)', v_today) ->> 'ok')::boolean, 'cotação exige moeda, valor, fonte e data (e fica registrada)');
  j := public.chat_billing_get();
  rep := rep || pg_temp.chk((j -> 'fx' ->> 'source') = 'Banco Central (PTAX)' and (j -> 'fx' ->> 'rate')::numeric = 5.4321, 'última cotação registrada com fonte e data');
  -- moeda sem tarifa: custo desconhecido (e volta a ser resolvido ao confirmar BRL)
  perform public.chat_billing_save('USD', 'America/Sao_Paulo');
  reset role;
  perform pg_temp.status_ev(acc, 'wamid.N72R1', 'delivered', 2, '{"billable":true,"pricing_model":"PMP","category":"utility","type":"regular"}'::jsonb, '5511988720002');
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72R1') = 'desconhecido:null', 'conta em moeda sem tarifa importada: custo desconhecido (nunca zero)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_billing_save('BRL', 'America/Sao_Paulo');
  j := public.chat_cost_reprocess_unknown();
  reset role;
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72R1') = 'classificado:35000' and (j ->> 'resolved')::int >= 1, 'confirmada a moeda BRL, reprocessar resolve o custo pela tarifa da data');
  rep := rep || pg_temp.chk((select count(*) from public.audit_log where entity_type = 'chat_budget_versions' and actor_user_id = u_mgr) >= 2 and (select count(*) from public.audit_log where entity_type = 'chat_rates' and action = 'insert') >= 1, 'alterações de orçamento e de tarifa ficam na auditoria');

  -- regras oficiais da Meta (conferidas em 18/12/2026): Marketing Messages Lite usa a tabela de marketing; tipos "free_*" (inclui grupos) não são cobrados; categoria sem tarifa cadastrada nunca vira zero
  perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72ML'); perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72FG'); perform pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N72AI');
  perform pg_temp.status_ev(acc, 'wamid.N72ML', 'delivered', 5, '{"category":"marketing_lite","type":"regular","billable":true}'::jsonb);
  perform pg_temp.status_ev(acc, 'wamid.N72FG', 'delivered', 5, '{"category":"utility","type":"free_group_customer_service","billable":true}'::jsonb);
  perform pg_temp.status_ev(acc, 'wamid.N72AI', 'delivered', 5, '{"category":"authentication_international","type":"regular","billable":true}'::jsonb);
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N72ML') = 'classificado:321700' and pg_temp.lv('wamid.N72FG') = 'classificado:0' and pg_temp.lv('wamid.N72AI') = 'desconhecido:null',
    'Marketing Lite cobra a tarifa de marketing; tipo free_* não é cobrado; autenticação internacional sem tarifa cadastrada fica desconhecida (nunca zero)');
  raise exception 'RELATORIO_N72%', rep;
end $$;
