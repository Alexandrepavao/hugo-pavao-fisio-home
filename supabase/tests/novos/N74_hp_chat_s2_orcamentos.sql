-- NOVO — N74: HP Chat Sprint 02.6.3 (migration 261) — orçamentos por unidade e número, rótulos dos avisos, projeção, fila de e-mail simulada. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
-- envia uma mensagem (como o servidor faz) e registra o aceite da Meta

create or replace function pg_temp.cost(p_org uuid, p_unit uuid, p_acc uuid, p_micros bigint, p_n int) returns void language plpgsql as $$
begin
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, is_free, bucket_at)
    select p_org, p_acc, p_unit, 'wamid.N74' || gen_random_uuid()::text, 'classificado', p_micros, false, now() from generate_series(1, p_n);
end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; ub uuid; ua2 uuid; acc uuid; acc2 uuid; acc3 uuid; rep text := ''; j jsonb; r jsonb; n int; ob jsonb; d date; v_aid uuid; spent bigint; left_ int; k int;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_mon0 date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid(); u_mgr3 uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Outra organização N74', 'n74-outra') returning id into v_org2;
  insert into public.chat_billing_account (org_id) values (v_org2) on conflict do nothing;
  insert into public.chat_budget_versions (org_id, amount_micros, note) values (v_org2, 500000000, 'inicial');
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N74 A', 'n74-a') returning id into ua;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N74 B', 'n74-b') returning id into ub;
  insert into public.units (org_id, name, slug) values (v_org2, 'Unidade N74 Outra', 'n74-o') returning id into ua2;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n74.local'),(u_s1,'authenticated','authenticated','s1@n74.local'),(u_mgr2,'authenticated','authenticated','m2@n74.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N74'),(u_s1, v_org, null, 'Comercial N74'),(u_mgr2, v_org2, null, 'Gestor outra org');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua),(v_org2, u_mgr2, 'manager', null);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org, ua, '740000000000074', '840000000000074', 'Número N74 A') returning id into acc;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org, ub, '740000000000075', '840000000000075', 'Número N74 B') returning id into acc2;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org2, ua2, '740000000000076', '840000000000076', 'Número outra org') returning id into acc3;
  -- só os destinatários do teste (para contar e-mails na fila sem depender dos administradores reais do Dev)
  delete from public.chat_budget_recipients where org_id = v_org; insert into public.chat_budget_recipients (org_id, user_id) values (v_org, u_mgr);

  -- ============ 1) ESTRUTURA, PERMISSÕES, ISOLAMENTO
  rep := rep || pg_temp.chk((select count(*) from pg_class where oid in ('public.chat_budget_scopes'::regclass,'public.chat_budget_scope_alerts'::regclass,'public.chat_budget_scope_alert_reads'::regclass,'public.chat_notify_settings'::regclass,'public.chat_notify_outbox'::regclass) and relrowsecurity) = 5
    and not has_table_privilege('authenticated', 'public.chat_budget_scopes', 'select') and not has_table_privilege('authenticated', 'public.chat_notify_outbox', 'insert') and not has_table_privilege('anon', 'public.chat_budget_scope_alerts', 'select'), 'as 5 tabelas novas têm RLS e ninguém acessa direto');
  rep := rep || pg_temp.chk(has_function_privilege('authenticated', 'public.chat_budget_projection()', 'execute') and not has_function_privilege('anon', 'public.chat_notify_simulate()', 'execute') and not has_function_privilege('authenticated', 'private.chat_notify_enqueue(uuid,text,uuid,text,integer,text,bigint,bigint)', 'execute'), 'permissões de execução');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_budget_scopes_get()$q$) like '42501%' and pg_temp.err($q$select public.chat_budget_projection()$q$) like '42501%' and pg_temp.err($q$select public.chat_notify_get()$q$) like '42501%'
    and pg_temp.err($q$select public.chat_notify_save(true)$q$) like '42501%' and pg_temp.err($q$select public.chat_notify_simulate()$q$) like '42501%', 'quem não é administrador não vê nem altera nada');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_budget_scope_save('unit', %L, 10, null)$q$, ua)) like '42501%', 'quem não é administrador não cria orçamento por unidade');

  -- ============ 2) ORÇAMENTO POR UNIDADE E POR NÚMERO
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_budget_scope_save('unit', ua, 0, null) ->> 'ok')::boolean = false and (public.chat_budget_scope_save('unit', ua, -3, null) ->> 'ok')::boolean = false and (public.chat_budget_scope_save('unit', ua, 10000001, null) ->> 'ok')::boolean = false
    and (public.chat_budget_scope_save('xx', ua, 10, null) ->> 'ok')::boolean = false and (public.chat_budget_scope_save('unit', ua2, 10, null) ->> 'ok')::boolean = false and (public.chat_budget_scope_save('account', acc3, 10, null) ->> 'ok')::boolean = false
    and (public.chat_budget_scope_save('unit', null, 10, null) ->> 'ok')::boolean = false, 'valor inválido, tipo inválido ou unidade/número de OUTRA organização são recusados');
  r := public.chat_budget_scope_save('unit', ua, 1, 'meta da unidade A');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (public.chat_budget_scope_save('account', acc, 2.5, 'número A') ->> 'ok')::boolean, 'orçamento por unidade e por número gravados');
  j := public.chat_budget_scopes_get();
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'scopes') = 2 and (select (x ->> 'amount_micros')::bigint from jsonb_array_elements(j -> 'scopes') x where x ->> 'scope_type' = 'unit') = 1000000
    and (select (x ->> 'amount_micros')::bigint from jsonb_array_elements(j -> 'scopes') x where x ->> 'scope_type' = 'account') = 2500000 and j -> 'history' -> 0 ->> 'by' = 'Gestor N74', 'leitura traz valores exatos e quem alterou');
  perform public.chat_budget_scope_save('unit', ua, 1.5, 'ajuste');
  j := public.chat_budget_scopes_get();
  rep := rep || pg_temp.chk((select (x ->> 'amount_micros')::bigint from jsonb_array_elements(j -> 'scopes') x where x ->> 'scope_type' = 'unit') = 1500000 and jsonb_array_length(j -> 'history') = 3, 'alterar cria nova versão e preserva o histórico');
  perform public.chat_budget_scope_save('unit', ua, 1, 'volta para R$ 1');
  rep := rep || pg_temp.chk((public.chat_budget_scope_remove('unit', ub, null) ->> 'ok')::boolean = false, 'remover orçamento que não existe é recusado');
  -- jsonb da unidade B (sem orçamento) nunca aparece nos escopos
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(public.chat_budget_scopes_get() -> 'scopes') x where x ->> 'scope_id' = ub::text), 'unidade sem orçamento não aparece como orçada');

  -- ============ 3) ALERTAS POR UNIDADE: 50/75/90/100, UMA VEZ, SÓ DA UNIDADE
  reset role;
  perform pg_temp.cost(v_org, ua, acc, 100000, 6);          -- 0,60 de R$ 1 = 60 %  (unidade A; número A tem R$ 2,50 → 24 %)
  perform private.chat_budget_check(v_org); perform private.chat_budget_check(v_org);
  rep := rep || pg_temp.chk((select array_agg(threshold order by threshold) from public.chat_budget_scope_alerts where org_id = v_org and scope_type = 'unit' and scope_id = ua) = array[50], '60 % da unidade A: só o aviso de 50 %, uma vez (verificar duas vezes não duplica)');
  perform pg_temp.cost(v_org, ua, acc, 100000, 2);          -- 0,80 → 80 %
  perform private.chat_budget_check(v_org);
  perform pg_temp.cost(v_org, ua, acc, 150000, 1);          -- 0,95 → 95 %
  perform private.chat_budget_check(v_org);
  rep := rep || pg_temp.chk((select array_agg(threshold order by threshold) from public.chat_budget_scope_alerts where org_id = v_org and scope_type = 'unit' and scope_id = ua) = array[50,75,90], '80 % e 95 %: avisos de 75 % e 90 %');
  perform pg_temp.cost(v_org, ua, acc, 100000, 1);          -- 1,05 → 105 %
  perform private.chat_budget_check(v_org); perform private.chat_budget_check(v_org);
  rep := rep || pg_temp.chk((select count(*) from public.chat_budget_scope_alerts where org_id = v_org and scope_type = 'unit' and scope_id = ua) = 4 and (select max(percent) from public.chat_budget_scope_alerts where scope_id = ua and threshold = 100) >= 100,
    'passou de 100 %: quatro avisos no total, nenhum duplicado');
  rep := rep || pg_temp.chk(not exists (select 1 from public.chat_budget_scope_alerts where scope_type = 'unit' and scope_id = ub), 'gasto de uma unidade não gera aviso em outra');
  -- número A: R$ 1,05 + ... o gasto total do número A é o mesmo (1,05 de 2,50 = 42 %): nenhum aviso ainda
  rep := rep || pg_temp.chk(not exists (select 1 from public.chat_budget_scope_alerts where scope_type = 'account' and scope_id = acc), 'número A com 42 % do orçamento dele: sem aviso');
  perform pg_temp.cost(v_org, ua, acc, 1500000, 1);         -- número A: 1,05 + 1,50 = 2,55 → 102 %
  perform private.chat_budget_check(v_org);
  rep := rep || pg_temp.chk((select array_agg(threshold order by threshold) from public.chat_budget_scope_alerts where org_id = v_org and scope_type = 'account' and scope_id = acc) = array[50,75,90,100], 'aviso por número: salto direto de 42 % a 102 % gera 50, 75, 90 e 100 em ordem');
  rep := rep || pg_temp.chk((select count(*) from public.chat_budget_scope_alerts where scope_id = ub or scope_id = acc2) = 0, 'unidade B e número B seguem sem avisos');

  -- ============ 4) ROTULOS E AVISOS PENDENTES NO HUB
  rep := rep || pg_temp.chk(private.chat_alert_label(50) = 'acompanhamento' and private.chat_alert_label(75) = 'atenção' and private.chat_alert_label(90) = 'crítico' and private.chat_alert_label(100) = 'atingido' and private.chat_alert_label(60) is null, 'rótulos: acompanhamento, atenção, crítico, atingido');
  select id into v_aid from public.chat_budget_scope_alerts where scope_id = ua and threshold = 50;
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_budget_alerts_pending();
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(j) x where x ->> 'scope' = 'unit' and x ->> 'scope_name' = 'Unidade N74 A') = 4 and (select count(*) from jsonb_array_elements(j) x where x ->> 'scope' = 'account' and x ->> 'scope_name' = 'Número N74 A') = 4
    and (select x ->> 'label' from jsonb_array_elements(j) x where x ->> 'scope' = 'unit' and (x ->> 'threshold')::int = 90) = 'crítico', 'avisos pendentes incluem unidade e número, com nome e rótulo');
  perform public.chat_budget_alert_read((select (x ->> 'id')::uuid from jsonb_array_elements(j) x where x ->> 'scope' = 'unit' and (x ->> 'threshold')::int = 50));
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(public.chat_budget_alerts_pending()) x where x ->> 'scope' = 'unit') = 3, 'marcar como lido tira só aquele aviso da lista');
  perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk(jsonb_array_length(public.chat_budget_scopes_get() -> 'scopes') = 0 and pg_temp.err(format($q$select public.chat_budget_alert_read(%L)$q$, v_aid)) like 'P0001%', 'outra organização não vê orçamentos nem lê avisos desta');

  -- ============ 5) E-MAIL: DESLIGADO POR PADRÃO, FILA SEM DUPLICIDADE, SIMULADO (NADA É ENVIADO)
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_notify_outbox where org_id = v_org) = 0, 'e-mail desligado por padrão: nenhum item na fila mesmo com avisos já emitidos');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_notify_get() ->> 'email_enabled')::boolean = false and public.chat_notify_get() ->> 'delivery' = 'simulada', 'configuração lida: desligado e entrega simulada');
  perform public.chat_notify_save(true);
  reset role;
  perform pg_temp.cost(v_org, ub, acc2, 2000000, 1);        -- unidade B não tem orçamento → nada; criar orçamento para ela agora
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_budget_scope_save('unit', ub, 1, 'unidade B');
  reset role;
  perform private.chat_budget_check(v_org); perform private.chat_budget_check(v_org);
  select count(*) into n from public.chat_notify_outbox where org_id = v_org and alert_scope = 'unit' and alert_id in (select id from public.chat_budget_scope_alerts where scope_id = ub);
  rep := rep || pg_temp.chk(n = 4, 'e-mail ligado: 4 avisos da unidade B (50, 75, 90, 100) entram na fila para o único destinatário, sem repetir ao verificar de novo');
  rep := rep || pg_temp.chk((select count(*) from public.chat_notify_outbox where org_id = v_org) = n and (select count(distinct recipient_user_id) from public.chat_notify_outbox where org_id = v_org) = 1, 'só o destinatário configurado recebe');
  select jsonb_build_object('s', subject, 'b', body, 'st', status) into ob from public.chat_notify_outbox where org_id = v_org and threshold = 90 limit 1;
  rep := rep || pg_temp.chk(ob ->> 's' like '%90 %%(crítico)%Unidade N74 B%' and ob ->> 'b' like '%R$ 2,00%' and ob ->> 'b' like '%R$ 1,00%' and ob ->> 'b' like '%nenhum atendimento é interrompido%' and ob ->> 'st' = 'pendente' and ob ->> 'b' !~ '@', 'assunto com rótulo, texto em reais, sem interromper e sem endereço de e-mail');
  rep := rep || pg_temp.chk(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'chat_notify_outbox' and column_name ~ 'mail_to|address|to_email'), 'a fila não tem coluna de endereço de e-mail');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_notify_simulate();
  rep := rep || pg_temp.chk((r ->> 'simulated')::int = n and (public.chat_notify_simulate() ->> 'simulated')::int = 0, 'simulação marca como simulado e não reprocessa');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_notify_outbox where org_id = v_org and status = 'enviado') = 0 and (select count(*) from public.chat_notify_outbox where org_id = v_org and status = 'simulado') = n, 'nenhum item “enviado”: nada saiu de verdade');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$insert into public.chat_notify_outbox (org_id, alert_scope, alert_id, month_key, threshold, recipient_user_id, subject, body) select org_id, alert_scope, alert_id, month_key, threshold, recipient_user_id, 'x', 'y' from public.chat_notify_outbox limit 1$q$)) like '23505%', 'duplicar o mesmo aviso para a mesma pessoa é impossível (restrição única)');

  -- ============ 6) PROJEÇÃO INTELIGENTE
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  j := public.chat_budget_projection();
  rep := rep || pg_temp.chk((j ->> 'insufficient_history')::boolean and j ->> 'message' like 'Histórico insuficiente%' and j -> 'projected_close_micros' is null, 'sem histórico: mensagem “histórico insuficiente” e nenhuma projeção inventada');
  reset role;
  -- 10 dias completos de R$ 10,00 por dia no passado, nada hoje
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, is_free, bucket_at)
    select v_org2, acc3, ua2, 'wamid.N74P' || g, 'classificado', 10000000, false, (((v_today - g)::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, 10) g;
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  j := public.chat_budget_projection();
  spent := (j ->> 'spent_micros')::bigint; left_ := (j ->> 'days_left')::int;
  rep := rep || pg_temp.chk(not (j ->> 'insufficient_history')::boolean and (j ->> 'pace_recent_micros')::bigint = 10000000 and (j ->> 'balance_micros')::bigint = 500000000 - spent, 'com histórico: ritmo recente de R$ 10,00 por dia e saldo = orçamento − gasto');
  rep := rep || pg_temp.chk((j ->> 'projected_close_micros')::bigint = spent + 10000000 + 10000000 * left_, 'fechamento projetado = gasto + ritmo × (hoje + dias restantes)');
  rep := rep || pg_temp.chk((j ->> 'daily_balance_micros')::bigint = case when left_ > 0 then round((500000000 - spent)::numeric / left_) else 500000000 - spent end, 'saldo médio diário disponível');
  d := v_today + ceil((500000000 - spent)::numeric / 10000000)::int;
  rep := rep || pg_temp.chk((j ->> 'exhaustion_date') is not distinct from case when d <= (v_mon0 + interval '1 month - 1 day')::date then d::text end, 'data estimada de esgotamento (só se cair dentro do mês)');
  rep := rep || pg_temp.chk(j ->> 'risk' = case when ((j ->> 'projected_close_micros')::numeric / 500000000) >= 1 then 'alto' when ((j ->> 'projected_close_micros')::numeric / 500000000) >= 0.85 then 'medio' else 'baixo' end and (j -> 'previous' ->> 'month_micros') is not null, 'risco de estouro coerente com a projeção e comparação com o mês anterior presente');
  reset role;
  -- estourado: orçamento pequeno na outra organização
  insert into public.chat_budget_versions (org_id, amount_micros, note, valid_from) values (v_org2, 1000000, 'pequeno', now() + interval '1 second');
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk(public.chat_budget_projection() ->> 'risk' = 'estourado' and (public.chat_budget_projection() ->> 'exhaustion_date')::date = v_today, 'gasto acima do orçamento: risco “estourado” e esgotamento hoje');
  reset role;
  raise exception 'RELATORIO_N74%', rep;
end $$;
