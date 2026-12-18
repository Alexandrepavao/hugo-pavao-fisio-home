-- NOVO — N80: ENCERRAMENTO da Sprint 02 (migration 264): fuso (ID 25 da Meta ↔ America/Sao_Paulo), histórico sem cobrança = "desconhecido" (nunca R$ 0),
-- sincronização automática dos custos da Meta preparada e DESLIGADA. Organização fictícia, transação desfeita; nada vai à Meta.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; acc uuid; p1 uuid; c1 uuid; rep text := ''; r jsonb; j jsonb; er text; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid();
  m_hist uuid; m_free uuid; n int; run uuid; v_runs int;
begin
  insert into public.organizations (name, slug) values ('Org N80', 'n80-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N80 outra', 'n80-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N80', 'n80-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n80.local'),(u_ops,'authenticated','authenticated','o@n80.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N80'),(u_ops, v_org, null, 'Atendente N80');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '800000000000080', '900000000000080') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N80') returning id into p1;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988800001', true);
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, 'whatsapp', now(), now(), now()) returning id into c1;
  insert into public.chat_billing_account (org_id) values (v_org) on conflict do nothing;

  -- ===== ENC-01 FUSO: o ID 25 da Meta corresponde, na lista oficial, ao fuso operacional
  rep := rep || pg_temp.chk((select iana = 'America/Sao_Paulo' and meta_name = 'TZ_AMERICA_SAO_PAULO' from public.chat_meta_timezones where meta_id = '25'), 'ENC-01 a tabela oficial liga o ID 25 da Meta a America/Sao_Paulo (TZ_AMERICA_SAO_PAULO)');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.chat_billing_timezone_check();
  reset role;
  rep := rep || pg_temp.chk((j ->> 'confirmed')::boolean is false and (j ->> 'matches')::boolean is false, 'ENC-01 sem ID lido da Meta: fuso NÃO confirmado (não se inventa correspondência)');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  r := public.chat_billing_timezone_confirm();
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean is false and r ->> 'reason' = 'sem_correspondencia', 'ENC-01 confirmar sem o ID da Meta é recusado');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  r := public.chat_billing_meta_set('BRL', '25');                                           -- leitura da conta na Meta: moeda BRL, fuso 25
  j := public.chat_billing_timezone_check();
  reset role;
  rep := rep || pg_temp.chk((j ->> 'matches')::boolean and (j ->> 'confirmed')::boolean and j ->> 'iana' = 'America/Sao_Paulo' and (select timezone_source = 'meta' and currency_source = 'meta' from public.chat_billing_account where org_id = v_org),
    'ENC-01 com o ID 25 lido da Meta o fuso passa a "confirmado pela Meta" (fonte meta) e a moeda também');
  update public.chat_billing_account set meta_timezone_id = '99', timezone_source = 'assumida' where org_id = v_org;       -- ID sem correspondência
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.chat_billing_timezone_check(); r := public.chat_billing_timezone_confirm();
  reset role;
  rep := rep || pg_temp.chk((j ->> 'confirmed')::boolean is false and (r ->> 'ok')::boolean is false, 'ENC-01 ID de fuso desconhecido nunca confirma');
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err('select public.chat_billing_timezone_check()');
  reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'ENC-01 atendente não consulta nem confirma o fuso (somente administradores)');

  -- ===== ENC-02 HISTÓRICO SEM COBRANÇA = DESCONHECIDO (valor nulo; jamais R$ 0)
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type, chat_account_id, author_user_id)
    values (v_org, ua, c1, 'outbound', 'Mensagem antiga', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N80HIST1', 'delivered', 'text', acc, u_adm) returning id into m_hist;
  delete from public.chat_message_cost where provider_message_id = 'wamid.N80HIST1';        -- como era antes do livro de custos
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type, chat_account_id, author_user_id)
    values (v_org, ua, c1, 'outbound', 'Falhou', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N80FAIL1', 'failed', 'text', acc, u_adm);
  delete from public.chat_message_cost where provider_message_id = 'wamid.N80FAIL1';
  -- uma linha já existente (gratuidade identificada) não pode ser tocada
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, is_free)
    values (v_org, acc, ua, 'wamid.N80FREE1', 'nao_cobrada', 0, true);
  set local role authenticated; perform pg_temp.as_user(u_adm);
  r := public.chat_cost_backfill_history();
  reset role;
  rep := rep || pg_temp.chk((r ->> 'registered')::int = 1, 'ENC-02 o histórico entregue sem registro vira 1 linha (a mensagem que falhou não gera custo)');
  rep := rep || pg_temp.chk((select level = 'desconhecido' and amount_micros is null and is_free is false and est_basis ->> 'historico' = 'true' from public.chat_message_cost where provider_message_id = 'wamid.N80HIST1'),
    'ENC-02 a mensagem histórica é "custo desconhecido": valor NULO, não gratuita');
  rep := rep || pg_temp.chk((select level = 'nao_cobrada' and amount_micros = 0 and is_free from public.chat_message_cost where provider_message_id = 'wamid.N80FREE1'), 'ENC-02 R$ 0 continua só para gratuidade identificada (linha existente intacta)');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  r := public.chat_cost_backfill_history();
  reset role;
  rep := rep || pg_temp.chk((r ->> 'registered')::int = 0 and (select count(*) from public.chat_message_cost where org_id = v_org) = 2, 'ENC-02 repetir é idempotente (nenhuma linha nova)');
  rep := rep || pg_temp.chk((select coalesce(sum(amount_micros), 0) from public.chat_message_cost where org_id = v_org and level = 'desconhecido') = 0
    and (select count(*) from public.chat_message_cost where org_id = v_org and level = 'desconhecido') = 1, 'ENC-02 o desconhecido aparece na contagem e não soma valor algum');
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err('select public.chat_cost_backfill_history()');
  reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'ENC-02 atendente não executa o registro do histórico');
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where org_id = v_org2) = 0, 'ENC-02 outra organização não é tocada');

  -- ===== ENC-03 SINCRONIZAÇÃO AUTOMÁTICA: preparada e DESLIGADA
  rep := rep || pg_temp.chk((select count(*) = 0 from public.chat_meta_sync_settings where auto_enabled), 'ENC-03 nenhuma organização tem a sincronização automática ligada (padrão desligado)');
  rep := rep || pg_temp.chk(public.chat_meta_auto_due() = '[]'::jsonb, 'ENC-03 nada vencido enquanto estiver desligada');
  rep := rep || pg_temp.chk(public.chat_meta_auto_start(v_org, current_date - 1, current_date) is null, 'ENC-03 desligada, não abre execução');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  er := pg_temp.err('select public.chat_meta_auto_due()');
  reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'ENC-03 as funções de serviço não são chamáveis por usuário (nem administrador)');
  set local role anon;
  er := pg_temp.err('select public.chat_meta_auto_start(''' || v_org || ''', current_date - 1, current_date)');
  reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'ENC-03 nem o papel anônimo');
  rep := rep || pg_temp.chk(has_function_privilege('service_role', 'public.chat_meta_auto_due()', 'execute') and not has_function_privilege('authenticated', 'public.chat_meta_auto_ingest(uuid, uuid, text, jsonb)', 'execute'), 'ENC-03 só o servidor (service_role) executa as funções de sincronização');
  rep := rep || pg_temp.chk(not has_function_privilege('authenticated', 'private.chat_meta_sync_tick()', 'execute') and not has_function_privilege('anon', 'private.chat_meta_sync_tick()', 'execute'), 'ENC-03 o agendador não é exposto');

  insert into public.chat_meta_sync_settings (org_id, auto_enabled, auto_interval_hours) values (v_org, true, 24) on conflict (org_id) do update set auto_enabled = true;
  j := public.chat_meta_auto_due();
  rep := rep || pg_temp.chk(jsonb_array_length(j) = 1 and (j -> 0 ->> 'org_id')::uuid = v_org, 'ENC-03 ligada para a organização de teste: ela (e só ela) fica vencida');
  run := public.chat_meta_auto_start(v_org, current_date - 3, current_date);
  rep := rep || pg_temp.chk(run is not null and (select trigger = 'automatica' and mode = 'real' and requested_by is null and status = 'em_andamento' from public.chat_meta_runs where id = run), 'ENC-03 a execução nasce "automática", real, sem usuário, em andamento');
  er := pg_temp.err(format('select public.chat_meta_auto_start(%L, current_date - 90, current_date)', v_org));
  rep := rep || pg_temp.chk(er is not null, 'ENC-03 período maior que 31 dias é recusado');
  r := public.chat_meta_auto_ingest(v_org, run, '900000000000080', '[{"start":"2026-12-17T03:00:00Z","end":"2026-12-18T03:00:00Z","country":"BR","category":"utility","type":"regular","volume":1,"cost_micros":35000}]'::jsonb);
  r := public.chat_meta_auto_ingest(v_org, run, '900000000000080', '[{"start":"2026-12-17T03:00:00Z","end":"2026-12-18T03:00:00Z","country":"BR","category":"utility","type":"regular","volume":1,"cost_micros":35000}]'::jsonb);
  rep := rep || pg_temp.chk((select count(*) = 1 and bool_and(not simulated) from public.chat_meta_pricing where org_id = v_org), 'ENC-03 ingestão idempotente: a mesma fatia não duplica e entra como dado REAL');
  er := pg_temp.err(format('select public.chat_meta_auto_ingest(%L, %L, ''900000000000080'', ''[]'')', v_org2, run));
  rep := rep || pg_temp.chk(er is not null, 'ENC-03 a execução de uma organização não aceita dados em nome de outra');
  perform public.chat_meta_auto_finish(v_org, run, 'ok', 1, 1, 200, null, null, 0);
  rep := rep || pg_temp.chk((select status = 'ok' and rows_count = 1 and finished_at is not null from public.chat_meta_runs where id = run), 'ENC-03 encerramento registra estado, páginas e linhas');
  rep := rep || pg_temp.chk(public.chat_meta_auto_due() = '[]'::jsonb, 'ENC-03 respeita o intervalo: logo após rodar, não vence de novo');
  perform public.chat_meta_auto_finish(v_org, run, 'erro', 0, 0, 500, 'x', 'tentativa de reabrir', 0);
  rep := rep || pg_temp.chk((select status = 'ok' from public.chat_meta_runs where id = run), 'ENC-03 execução encerrada não é reaberta');
  er := pg_temp.err('select public.chat_meta_auto_finish(''' || v_org || ''', gen_random_uuid(), ''qualquer'', 0, 0, null, null, null, 0)');
  rep := rep || pg_temp.chk(er is not null, 'ENC-03 estado inválido é recusado');
  -- o agendador sem segredo no Vault não faz nada (nem erro)
  update public.chat_meta_runs set started_at = now() - interval '2 days' where id = run;
  er := pg_temp.err('select private.chat_meta_sync_tick()');
  rep := rep || pg_temp.chk(er is null and not exists (select 1 from vault.decrypted_secrets where name in ('chat_sync_url', 'chat_sync_secret')), 'ENC-03 vencida mas sem URL/segredo no Vault: o agendador não dispara nada e não falha');
  rep := rep || pg_temp.chk((select count(*) from cron.job where jobname = 'chat-meta-sync-hourly') = 1, 'ENC-03 há um único job de agenda (de hora em hora)');

  raise exception 'RELATORIO_N80%', rep;
end $$;
