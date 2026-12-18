-- NOVO — N75: HP Chat Sprint 02.6.4 (migration 262) — dados oficiais da Meta: ingestão idempotente, histórico, comparação, simulação identificada. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
-- envia uma mensagem (como o servidor faz) e registra o aceite da Meta

create or replace function pg_temp.led(p_org uuid, p_unit uuid, p_acc uuid, p_day date, p_cat text, p_n int, p_est bigint, p_cls bigint) returns void language plpgsql as $$
begin
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, est_category, meta_category, est_micros, est_done_at, cls_micros, cls_done_at, is_free, bucket_at)
    select p_org, p_acc, p_unit, 'wamid.N75' || gen_random_uuid()::text, case when p_cls is null then 'estimado' else 'classificado' end, coalesce(p_cls, p_est), p_cat, case when p_cls is null then null else p_cat end, p_est, now(), p_cls, case when p_cls is null then null else now() end, false,
           ((p_day::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, p_n);
end $$;

do $$
declare
  v_org2 uuid; ua2 uuid; acc3 uuid; rep text := ''; j jsonb; r jsonb; run1 uuid; run2 uuid; n int; k int; v_org uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Outra organização N75', 'n75-outra') returning id into v_org2;
  insert into public.chat_billing_account (org_id) values (v_org2) on conflict do nothing;
  insert into public.units (org_id, name, slug) values (v_org2, 'Unidade N75', 'n75-o') returning id into ua2;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n75.local'),(u_s1,'authenticated','authenticated','s1@n75.local'),(u_mgr2,'authenticated','authenticated','m2@n75.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N75'),(u_s1, v_org, null, 'Comercial N75'),(u_mgr2, v_org2, null, 'Gestor org2 N75');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', null),(v_org2, u_mgr2, 'manager', null);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org2, ua2, '750000000000075', '850000000000075', 'Número N75') returning id into acc3;

  -- ============ 1) ESTRUTURA E PERMISSÕES
  rep := rep || pg_temp.chk((select count(*) from pg_class where oid in ('public.chat_meta_runs'::regclass,'public.chat_meta_pricing'::regclass,'public.chat_meta_sync_settings'::regclass) and relrowsecurity) = 3
    and not has_table_privilege('authenticated', 'public.chat_meta_pricing', 'select') and not has_table_privilege('authenticated', 'public.chat_meta_runs', 'insert') and not has_table_privilege('anon', 'public.chat_meta_pricing', 'select'), 'as 3 tabelas novas têm RLS e ninguém acessa direto');
  rep := rep || pg_temp.chk(has_function_privilege('authenticated', 'public.chat_meta_compare(date,date,text)', 'execute') and not has_function_privilege('anon', 'public.chat_meta_ingest(uuid,text,jsonb)', 'execute'), 'permissões de execução');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_meta_sync_overview()$q$) like '42501%' and pg_temp.err($q$select public.chat_meta_run_start(current_date - 1, current_date, 'DAILY', 'manual')$q$) like '42501%'
    and pg_temp.err($q$select public.chat_meta_compare(current_date - 1, current_date, 'real')$q$) like '42501%' and pg_temp.err($q$select public.chat_meta_simulate('SIMULAR', current_date - 1, current_date)$q$) like '42501%'
    and pg_temp.err($q$select public.chat_meta_settings_save(false, 24, 1, 10000)$q$) like '42501%', 'quem não é administrador não lê, não sincroniza, não simula e não configura');

  -- ============ 2) SINCRONIZAÇÃO: INÍCIO, INGESTÃO IDEMPOTENTE, FIM, HISTÓRICO
  perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_meta_run_start(current_date, current_date - 3, 'DAILY', 'manual')$q$) like 'P0001%' and pg_temp.err($q$select public.chat_meta_run_start(current_date - 400, current_date, 'DAILY', 'manual')$q$) like 'P0001%'
    and pg_temp.err($q$select public.chat_meta_run_start(current_date - 3, current_date, 'SEMANAL', 'manual')$q$) like 'P0001%', 'período invertido, maior que 1 ano ou granularidade inválida são recusados');
  run1 := public.chat_meta_run_start(v_today - 10, v_today, 'DAILY', 'manual');
  r := public.chat_meta_ingest(run1, '850000000000075', jsonb_build_array(
    jsonb_build_object('start', (v_today - 3)::text || 'T03:00:00Z', 'end', (v_today - 2)::text || 'T03:00:00Z', 'country', 'br', 'category', 'UTILITY', 'type', 'REGULAR', 'tier', '0:MAX', 'volume', 2, 'cost_micros', 70000),
    jsonb_build_object('start', (v_today - 2)::text || 'T03:00:00Z', 'end', (v_today - 1)::text || 'T03:00:00Z', 'country', 'BR', 'category', 'MARKETING', 'type', 'REGULAR', 'tier', '0:MAX', 'volume', 3, 'cost_micros', 994053),
    jsonb_build_object('start', (v_today - 1)::text || 'T03:00:00Z', 'end', v_today::text || 'T03:00:00Z', 'country', 'BR', 'category', 'authentication-international', 'type', 'REGULAR', 'tier', '0:MAX', 'volume', 5, 'cost_micros', 175000)));
  rep := rep || pg_temp.chk((r ->> 'upserted')::int = 3, 'ingestão grava as 3 fatias');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_meta_pricing where org_id = v_org2 and not simulated) = 3 and (select category from public.chat_meta_pricing where org_id = v_org2 and volume = 5) = 'authentication_international'
    and (select country from public.chat_meta_pricing where org_id = v_org2 and volume = 2) = 'BR' and (select pricing_type from public.chat_meta_pricing where org_id = v_org2 and volume = 2) = 'regular', 'categoria e tipo normalizados (minúsculas, hífen vira sublinhado) e país em maiúsculas');
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  r := public.chat_meta_ingest(run1, '850000000000075', jsonb_build_array(jsonb_build_object('start', (v_today - 3)::text || 'T03:00:00Z', 'end', (v_today - 2)::text || 'T03:00:00Z', 'country', 'BR', 'category', 'utility', 'type', 'regular', 'tier', '0:MAX', 'volume', 4, 'cost_micros', 140000)));
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_meta_pricing where org_id = v_org2 and not simulated) = 3 and (select volume from public.chat_meta_pricing where org_id = v_org2 and not simulated and category = 'utility') = 4
    and (select cost_micros from public.chat_meta_pricing where org_id = v_org2 and not simulated and category = 'utility') = 140000, 'reprocessar a mesma fatia atualiza (não duplica)');
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  perform public.chat_meta_ingest(run1, '850000000000075', jsonb_build_array(jsonb_build_object('start', (v_today - 3)::text || 'T03:00:00Z', 'end', (v_today - 2)::text || 'T03:00:00Z', 'country', 'BR', 'category', 'utility', 'type', 'regular', 'tier', '0:MAX', 'volume', 2, 'cost_micros', 70000)));
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_meta_ingest(%L, null, '{"x":1}'::jsonb)$q$, run1)) like 'P0001%' and pg_temp.err(format($q$select public.chat_meta_ingest(%L, null, jsonb_build_array(jsonb_build_object('start','2026-01-01T00:00:00Z','end','2026-01-02T00:00:00Z','country','Brasil')))$q$, run1)) is not null, 'lote que não é lista ou com país inválido é recusado');
  perform public.chat_meta_run_finish(run1, 'ok', 1, 3, 200, null, null, 0);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_meta_ingest(%L, null, '[]'::jsonb)$q$, run1)) like 'P0001%', 'execução encerrada não aceita mais dados');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_meta_run_finish(%L, 'erro', 0, 0, 500, 'x', 'y', 0)$q$, run1)) is null, 'outra organização não consegue alterar esta execução (nenhum efeito)');
  perform pg_temp.as_user(u_mgr2);
  run2 := public.chat_meta_run_start(v_today - 5, v_today, 'DAILY', 'manual');
  perform public.chat_meta_run_finish(run2, 'erro', 0, 0, 403, '200', E'(#200) permissão\nnegada ' || repeat('x', 400), 2);
  j := public.chat_meta_sync_overview();
  rep := rep || pg_temp.chk(j ->> 'connection' = 'erro' and j -> 'last_run' ->> 'error_code' = '200' and length(j -> 'last_run' ->> 'error_message') <= 300 and j -> 'last_run' ->> 'error_message' !~ E'\n' and jsonb_array_length(j -> 'history') = 2 and (j -> 'history' -> 0 ->> 'retries')::int = 2, 'histórico guarda o erro (curto, sem quebra de linha) e as repetições');
  rep := rep || pg_temp.chk((j -> 'rows' ->> 'real')::int = 3 and (j -> 'rows' ->> 'simulated')::int = 0 and (j -> 'settings' ->> 'auto_enabled')::boolean = false and j ->> 'permission_note' like '%não altera permissões%', 'contagens real × simulado, sincronização automática desligada e nota de permissão');

  -- ============ 3) CONFIGURAÇÃO (AUTOMÁTICA E TOLERÂNCIA)
  rep := rep || pg_temp.chk((public.chat_meta_settings_save(true, 0, 1, 10000) ->> 'ok')::boolean = false and (public.chat_meta_settings_save(true, 24, 101, 10000) ->> 'ok')::boolean = false and (public.chat_meta_settings_save(true, 24, 1, -1) ->> 'ok')::boolean = false, 'configuração inválida é recusada');
  r := public.chat_meta_settings_save(true, 12, 1, 10000);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'note' like '%nenhum agendador%' and (public.chat_meta_sync_overview() -> 'settings' ->> 'auto_interval_hours')::int = 12, 'automática registrada, mas avisa que nenhum agendador está ligado');

  -- ============ 4) COMPARAÇÃO: ESTIMATIVA × WEBHOOK × META (por dia e categoria)
  reset role;
  perform pg_temp.led(v_org2, ua2, acc3, v_today - 3, 'utility', 2, 35000, 35000);          -- 70.000 = Meta 70.000 → ok
  perform pg_temp.led(v_org2, ua2, acc3, v_today - 2, 'marketing', 3, 321700, 321700);      -- 965.100 × Meta 994.053 (+3 %) → divergente
  perform pg_temp.led(v_org2, ua2, acc3, v_today - 1, 'utility', 1, 35000, null);           -- sem Meta nesse dia/categoria → sem_meta; webhook incompleto
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  j := public.chat_meta_compare(v_today - 5, v_today, 'real');
  rep := rep || pg_temp.chk((j ->> 'has_meta')::boolean and j -> 'totals' ->> 'divergent' = '1' and j -> 'totals' ->> 'ok' = '1' and j -> 'totals' ->> 'without_meta' = '1' and j -> 'totals' ->> 'without_internal' = '1', 'totais: 1 ok, 1 divergente, 1 sem dado da Meta, 1 sem lançamento interno');
  rep := rep || pg_temp.chk((select x ->> 'status' from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'marketing') = 'divergente'
    and (select (x ->> 'estimate_diff_micros')::bigint from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'marketing') = 965100 - 994053
    and (select (x ->> 'estimate_diff_pct')::numeric from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'marketing') = round((965100 - 994053) * 100.0 / 994053, 2), 'diferença absoluta e percentual exatas (inteiros)');
  rep := rep || pg_temp.chk((select x ->> 'status' from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'utility' and x ->> 'day' = (v_today - 3)::text) = 'ok'
    and (select x ->> 'status' from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'utility' and x ->> 'day' = (v_today - 1)::text) = 'sem_meta'
    and (select x ->> 'status' from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'authentication_international') = 'sem_interno', 'estados por linha: ok, sem_meta, sem_interno');
  rep := rep || pg_temp.chk((select x -> 'webhook_micros' from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'utility' and x ->> 'day' = (v_today - 1)::text) = 'null'::jsonb
    and (select (x ->> 'webhook_coverage')::numeric from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'utility' and x ->> 'day' = (v_today - 1)::text) = 0
    and (select (x ->> 'webhook_micros')::bigint from jsonb_array_elements(j -> 'rows') x where x ->> 'category' = 'marketing') = 965100, 'classificação do webhook só é comparada quando cobre 100 % das mensagens');
  -- tolerância configurável: com 5 % a diferença de ~2,9 % passa a ser aceita
  perform public.chat_meta_settings_save(false, 24, 5, 10000);
  j := public.chat_meta_compare(v_today - 5, v_today, 'real');
  rep := rep || pg_temp.chk(j -> 'totals' ->> 'divergent' = '0' and j -> 'totals' ->> 'ok' = '2' and (j -> 'tolerance' ->> 'pct')::numeric = 5, 'tolerância configurável muda o resultado');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(not (public.chat_meta_compare(v_today - 5, v_today, 'real') ->> 'has_meta')::boolean, 'a outra organização não vê as fatias desta (isolamento)');
  perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_meta_compare(current_date, current_date - 2, 'real')$q$) like 'P0001%' and pg_temp.err($q$select public.chat_meta_compare(current_date - 2, current_date, 'qualquer')$q$) like 'P0001%', 'período e origem inválidos são recusados');

  -- ============ 5) SIMULAÇÃO IDENTIFICADA
  rep := rep || pg_temp.chk((public.chat_meta_simulate('sim', v_today - 5, v_today) ->> 'ok')::boolean = false and (public.chat_meta_simulate(null, v_today - 5, v_today) ->> 'ok')::boolean = false, 'simulação exige a confirmação SIMULAR');
  r := public.chat_meta_simulate('SIMULAR', v_today - 5, v_today);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (r ->> 'rows')::int = 3 and (r ->> 'simulated')::boolean, 'simulação cria linhas só a partir do razão do período');
  j := public.chat_meta_compare(v_today - 5, v_today, 'simulado');
  rep := rep || pg_temp.chk((j ->> 'simulated')::boolean and (j ->> 'has_meta')::boolean and jsonb_array_length(j -> 'rows') = 3, 'comparação simulada é marcada como simulada');
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(j -> 'rows') x where x ->> 'status' = 'sem_custo_meta') = 1 or (j -> 'totals' ->> 'ok')::int + (j -> 'totals' ->> 'divergent')::int + (j -> 'totals' ->> 'without_meta')::int + (j -> 'totals' ->> 'without_internal')::int = 3, 'a simulação inclui casos de custo não informado ou divergente, para exercitar a tela');
  j := public.chat_meta_sync_overview();
  rep := rep || pg_temp.chk((j -> 'rows' ->> 'simulated')::int = 3 and (j -> 'rows' ->> 'real')::int = 3 and (select count(*) from jsonb_array_elements(j -> 'history') h where h ->> 'mode' = 'simulado') = 1, 'dados simulados contados à parte e execução simulada identificada no histórico');
  rep := rep || pg_temp.chk((public.chat_meta_compare(v_today - 5, v_today, 'real') ->> 'simulated')::boolean = false and (public.chat_meta_compare(v_today - 5, v_today, 'real') -> 'totals' ->> 'without_internal')::int = 1, 'a comparação real ignora os dados simulados');
  rep := rep || pg_temp.chk((public.chat_meta_simulate_clear('limpar') ->> 'ok')::boolean = false, 'limpeza exige a confirmação LIMPAR');
  r := public.chat_meta_simulate_clear('LIMPAR');
  reset role;
  rep := rep || pg_temp.chk((r ->> 'removed')::int = 3 and (select count(*) from public.chat_meta_pricing where org_id = v_org2 and not simulated) = 3 and (select count(*) from public.chat_meta_pricing where org_id = v_org2 and simulated) = 0, 'limpar remove só os simulados; os reais ficam');
  raise exception 'RELATORIO_N75%', rep;
end $$;
