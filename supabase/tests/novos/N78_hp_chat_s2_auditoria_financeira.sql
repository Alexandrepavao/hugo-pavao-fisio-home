-- NOVO — N78: AUDITORIA FINANCEIRA do HP Chat (migrations 259–263): contagem única, simulados fora do real, desconhecido ≠ gratuito, tarifas com histórico, faturas duplicadas, proposta única, ajustes auditáveis, competência, conversão desligada, nenhum pagamento, DRE intacta. Transação sempre desfeita. Somente Dev/teste.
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

create or replace function pg_temp.led(p_org uuid, p_unit uuid, p_acc uuid, p_day date, p_cat text, p_n int, p_est bigint, p_cls bigint) returns void language plpgsql as $$
begin
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, est_category, meta_category, est_micros, est_done_at, cls_micros, cls_done_at, is_free, bucket_at)
    select p_org, p_acc, p_unit, 'wamid.N76' || gen_random_uuid()::text, case when p_cls is null then 'estimado' else 'classificado' end, coalesce(p_cls, p_est), p_cat, case when p_cls is null then null else p_cat end, p_est, now(), p_cls, case when p_cls is null then null else now() end, false,
           ((p_day::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, p_n);
end $$;

create or replace function pg_temp.inv(p_acc text, p_num text, p_from date, p_to date, p_orig numeric, p_taxes numeric, p_credits numeric, p_adj numeric, p_total numeric, p_cur text default 'BRL', p_fx numeric default null, p_doc jsonb default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('account', p_acc, 'number', p_num, 'period_from', p_from, 'period_to', p_to, 'issue_date', p_to + 1, 'due_date', p_to + 15, 'currency', p_cur, 'original', p_orig, 'taxes', p_taxes, 'credits', p_credits, 'adjustments', p_adj, 'total', p_total,
    'fx_rate', p_fx, 'fx_source', case when p_cur <> 'BRL' then 'Banco Central (PTAX) — teste' end, 'fx_date', case when p_cur <> 'BRL' then p_to end, 'document', p_doc)) $$;
create or replace function pg_temp.st(j jsonb, p date) returns text language sql as $$ select x ->> 'status' from jsonb_array_elements(j) x where (x ->> 'period')::date = p $$;


do $$
declare
  v_org uuid; ua uuid; acc uuid; p1 uuid; p2 uuid; p3 uuid; c1 uuid; c2 uuid; c3 uuid; tpl uuid; rep text := ''; r jsonb; j jsonb; mid uuid; mid2 uuid; inv1 uuid; inv2 uuid; pid uuid;
  u_mgr uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid();
  v_cur date := date_trunc('month', now() at time zone 'America/Sao_Paulo')::date;
  m1 date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '1 month')::date; e1 date; m2 date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '2 month')::date; e2 date; m5 date := (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '5 month')::date;
  n0 bigint; n1 bigint; s0 jsonb; s1 jsonb; dre0 jsonb; dre1 jsonb; fin0 bigint; fin1 bigint; st0 text; snap0 jsonb; snap1 jsonb; rate_n0 int; rate_n1 int; v_micros bigint; er text;
begin
  e1 := (m1 + interval '1 month - 1 day')::date; e2 := (m2 + interval '1 month - 1 day')::date;
  insert into public.organizations (name, slug) values ('Org N78', 'n78-org') returning id into v_org;
  insert into public.chat_billing_account (org_id, free_tier_monthly) values (v_org, 0) on conflict (org_id) do update set free_tier_monthly = 0;
  insert into public.chat_budget_versions (org_id, amount_micros, note) values (v_org, 500000000, 'inicial');
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N78', 'n78-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n78.local'),(u_ops,'authenticated','authenticated','o@n78.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N78'),(u_ops, v_org, null, 'Operações N78');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_ops, 'ops_admin', null);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '780000000000078', '880000000000078') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N78') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N78') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Carla Exterior N78') returning id into p3;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988780001', true),(v_org, p2, 'phone', '+5511988780002', true),(v_org, p3, 'phone', '+447911780003', true);
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, 'whatsapp', now(), now(), now()) returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p2, 'whatsapp', now(), now(), now()) returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p3, 'whatsapp', now(), now(), now()) returning id into c3;
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values (v_org, acc, 'lembrete_n78', 'pt_BR', 'UTILITY', 'APPROVED', 'Lembrete {{1}}', 1, true) returning id into tpl;
  select count(*) into n0 from public.chat_rates where market = 'Brazil' and category = 'utility' and rate_type = 'list';
  rep := rep || pg_temp.chk(n0 >= 1, 'AUD-00 pré-condição: o Dev tem a tabela oficial de tarifas importada (em produção ela precisa ser importada na aba Tarifas; sem ela tudo seria “desconhecido”)');

  -- ===== AUD-01 NENHUMA MENSAGEM CONTABILIZADA DUAS VEZES
  mid := pg_temp.sendmsg(v_org, ua, c1, acc, u_mgr, 'wamid.N78A1', 'template', tpl);
  perform public.chat_send_accepted(mid, 'wamid.N78A1');                                  -- o aceite chega de novo (reenvio)
  perform private.chat_cost_register(mid, 'wamid.N78A1'); perform private.chat_cost_register(mid, 'wamid.N78A1'); perform private.chat_cost_recompute('wamid.N78A1');
  perform pg_temp.status_ev(acc, 'wamid.N78A1', 'sent', 9, '{"billable":true,"pricing_model":"PMP","category":"utility","type":"regular"}'::jsonb, '5511988780001');
  perform pg_temp.status_ev(acc, 'wamid.N78A1', 'delivered', 8, '{"billable":true,"pricing_model":"PMP","category":"utility","type":"regular"}'::jsonb, '5511988780001');
  perform pg_temp.status_ev(acc, 'wamid.N78A1', 'delivered', 8, '{"billable":true,"pricing_model":"PMP","category":"utility","type":"regular"}'::jsonb, '5511988780001');
  perform pg_temp.status_ev(acc, 'wamid.N78A1', 'read', 7, '{"billable":true,"pricing_model":"PMP","category":"utility","type":"regular"}'::jsonb, '5511988780001');
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where provider_message_id = 'wamid.N78A1') = 1 and pg_temp.lv('wamid.N78A1') = 'classificado:' || (select unit_price_micros from public.chat_rates where market = 'Brazil' and category = 'utility' and rate_type = 'list' and tier_from = 0 and valid_from <= current_date and (valid_to is null or valid_to >= current_date) limit 1),
    'AUD-01 aceite repetido, registro repetido, recálculo e avisos entregue/lida em duplicata: UMA linha no razão, com o mesmo valor');
  er := pg_temp.err(format($q$insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, message_type, chat_account_id, author_user_id) values (%L, %L, %L, 'outbound', 'outra', 'whatsapp_cloud', 'whatsapp_cloud', 'sending', 'text', %L, %L)$q$, v_org, ua, c1, acc, u_mgr));
  select id into mid2 from public.crm_messages where org_id = v_org and body = 'outra' and status = 'sending';
  perform pg_temp.err(format($q$select public.chat_send_accepted(%L, 'wamid.N78A1')$q$, mid2));      -- mesmo identificador da Meta para outra mensagem
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where provider_message_id = 'wamid.N78A1') = 1 and (select message_id from public.chat_message_cost where provider_message_id = 'wamid.N78A1') = mid, 'AUD-01 o mesmo identificador da Meta usado de novo não cria segunda linha nem troca a mensagem dona do custo');
  perform pg_temp.sendmsg(v_org, ua, c2, acc, u_mgr, 'wamid.N78A2');
  rep := rep || pg_temp.chk((private.chat_cost_sum(v_org, v_cur, (now() at time zone 'America/Sao_Paulo')::date, null, null) ->> 'total')::int = (select count(*) from public.chat_message_cost where org_id = v_org and bucket_at >= (v_cur::timestamp at time zone 'America/Sao_Paulo')), 'AUD-01 o total do mês é exatamente o número de linhas do razão (nenhuma contagem paralela)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_costs_statement('{}'::jsonb);
  reset role;
  rep := rep || pg_temp.chk((j ->> 'total')::int = (private.chat_cost_sum(v_org, v_cur, (now() at time zone 'America/Sao_Paulo')::date, null, null) ->> 'total')::int and jsonb_array_length(j -> 'rows') = (j ->> 'total')::int, 'AUD-01 o extrato (tela) tem o mesmo número de linhas que o resumo e o razão');
  rep := rep || pg_temp.chk((select count(*) from public.chat_cost_issues where org_id = v_org) = 0, 'AUD-01 nenhum erro de contabilidade registrado nas repetições');

  -- ===== AUD-03 CUSTO DESCONHECIDO NUNCA APARECE COMO GRATUITO
  perform pg_temp.sendmsg(v_org, ua, c3, acc, u_mgr, 'wamid.N78U1', 'template', tpl);          -- destino do Reino Unido, sem mercado/tarifa importados
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N78U1') = 'desconhecido:null' and (select amount_micros is null and not coalesce(is_free, false) from public.chat_message_cost where provider_message_id = 'wamid.N78U1'), 'AUD-03 sem tarifa: nível “desconhecido” com valor NULO (não 0) e não marcado como gratuito');
  s0 := private.chat_cost_sum(v_org, v_cur, (now() at time zone 'America/Sao_Paulo')::date, null, null);
  rep := rep || pg_temp.chk((s0 ->> 'unknown')::int = 1 and (s0 ->> 'free')::int = 0, 'AUD-03 o resumo conta 1 desconhecido e 0 gratuitas (desconhecido não entra em “gratuito”)');
  rep := rep || pg_temp.chk((private.chat_recon_calc(v_org, v_cur) -> 'ledger' ->> 'unknown_messages')::int = 1 and exists (select 1 from jsonb_array_elements_text(private.chat_recon_calc(v_org, v_cur) -> 'pending') x where x like '%custo desconhecido%'), 'AUD-03 a conciliação mostra a pendência “custo desconhecido” em vez de somar zero');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_cost_preview(c3, 'template', tpl);
  reset role;
  rep := rep || pg_temp.chk(j ->> 'charge' = 'unknown' and (j -> 'micros') is null, 'AUD-03 a prévia antes de enviar também diz “desconhecido” (não “grátis”)');

  -- ===== AUD-04 ALTERAÇÕES TARIFÁRIAS PRESERVAM O HISTÓRICO
  insert into public.chat_calling_codes (prefix, market) values ('44', 'United Kingdom');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_rates_import('{"kind":"lista","currency":"BRL","file_name":"uk-n78-a.xlsx","file_sha256":"0000000000000000000000000000000000000000000000000000000000000078","effective_from":"2026-10-01"}'::jsonb,
    '[{"currency":"BRL","market":"United Kingdom","category":"utility","rate_type":"list","tier_from":0,"unit_price_micros":99000}]'::jsonb);
  reset role;
  perform pg_temp.sendmsg(v_org, ua, c3, acc, u_mgr, 'wamid.N78U2', 'template', tpl);
  select count(*) into rate_n0 from public.chat_rates where market = 'United Kingdom';
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N78U2') = 'estimado:99000', 'AUD-04 mensagem enviada com a tarifa vigente (R$ 0,099)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_rates_import('{"kind":"lista","currency":"BRL","file_name":"uk-n78-b.xlsx","file_sha256":"0000000000000000000000000000000000000000000000000000000000000079","effective_from":"2026-12-20"}'::jsonb,
    '[{"currency":"BRL","market":"United Kingdom","category":"utility","rate_type":"list","tier_from":0,"unit_price_micros":150000}]'::jsonb);
  reset role;
  perform private.chat_cost_recompute('wamid.N78U2');
  select count(*) into rate_n1 from public.chat_rates where market = 'United Kingdom';
  rep := rep || pg_temp.chk(pg_temp.lv('wamid.N78U2') = 'estimado:99000' and rate_n1 = rate_n0 + 1, 'AUD-04 nova tarifa não reescreve o custo já gravado nem apaga a tarifa antiga (uma versão a mais)');
  rep := rep || pg_temp.chk((select micros from private.chat_rate_lookup('BRL', 'United Kingdom', 'utility', date '2026-12-19')) = 99000 and (select unit_price_micros from public.chat_rates where market = 'United Kingdom' and valid_from = date '2026-10-01') = 99000
    and (select valid_to from public.chat_rates where market = 'United Kingdom' and valid_from = date '2026-10-01') = date '2026-12-19', 'AUD-04 a consulta por data devolve a tarifa da época (12/19 = 0,099) e a antiga só teve a vigência fechada');
  rep := rep || pg_temp.chk((select micros from private.chat_rate_lookup('BRL', 'United Kingdom', 'utility', date '2026-12-20')) = 150000, 'AUD-04 a partir da nova data vale a nova tarifa (0,150)');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_rates set unit_price_micros = 1 where market = 'United Kingdom'$q$) like '42501%' and pg_temp.err($q$delete from public.chat_rates where market = 'United Kingdom'$q$) like '42501%'
    and pg_temp.err($q$insert into public.chat_rates (source_id, currency, market, category, rate_type, tier_from, unit_price_micros, valid_from) select source_id, currency, market, category, rate_type, tier_from, 1, date '2026-11-01' from public.chat_rates where market = 'United Kingdom' limit 1$q$) like '%tarifa vigente%', 'AUD-04 tarifa não se altera nem se apaga, e uma nova versão sobreposta é recusada');

  -- ===== AUD-02 DADOS SIMULADOS NUNCA ENTRAM NOS VALORES REAIS
  perform pg_temp.led(v_org, ua, acc, m5 + 4, 'utility', 4, 35000, 35000);
  s0 := private.chat_recon_calc(v_org, m5); n0 := (select count(*) from public.chat_message_cost where org_id = v_org);
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_meta_simulate('SIMULAR', m5, (m5 + interval '1 month - 1 day')::date);
  reset role;
  s1 := private.chat_recon_calc(v_org, m5);
  rep := rep || pg_temp.chk((select count(*) from public.chat_meta_pricing where org_id = v_org and simulated) > 0 and not exists (select 1 from public.chat_meta_pricing where org_id = v_org and not simulated) and (select count(*) from public.chat_message_cost where org_id = v_org) = n0,
    'AUD-02 dados simulados existem, estão marcados como simulados e não criam nem mudam linhas do razão');
  rep := rep || pg_temp.chk(s1 -> 'meta' = s0 -> 'meta' and (s1 -> 'meta' ->> 'rows')::int = 0 and s1 ->> 'status' = s0 ->> 'status' and s1 -> 'ledger' = s0 -> 'ledger', 'AUD-02 a conciliação do mês ignora a Meta simulada (mesma leitura da Meta, mesmo estado, mesmo razão)');
  insert into public.chat_meta_pricing (org_id, simulated, granularity, start_at, end_at, country, category, pricing_type, volume, cost_micros)
    values (v_org, false, 'DAILY', ((m5 + 6)::timestamp + interval '1 hour') at time zone 'America/Sao_Paulo', ((m5 + 7)::timestamp) at time zone 'America/Sao_Paulo', 'BR', 'utility', 'regular', 4, 140000);
  s1 := private.chat_recon_calc(v_org, m5);
  rep := rep || pg_temp.chk((s1 -> 'meta' ->> 'rows')::int = 1 and (s1 -> 'meta' ->> 'cost_micros')::bigint = 140000, 'AUD-02 já uma linha REAL da Meta entra na conciliação (e só ela: a simulada continua de fora)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_meta_compare(m5, (m5 + interval '1 month - 1 day')::date, 'simulado'); r := public.chat_meta_compare(m5, (m5 + interval '1 month - 1 day')::date, 'real');
  rep := rep || pg_temp.chk((j ->> 'simulated')::boolean and (j ->> 'source') = 'simulado' and not (r ->> 'simulated')::boolean and (r ->> 'has_meta')::boolean, 'AUD-02 a comparação simulada vem identificada como simulada e nunca se mistura com a comparação real');
  reset role;

  -- ===== ITENS DA FATURA (5–10): mês anterior conciliado com uma fatura
  perform pg_temp.led(v_org, ua, acc, m1 + 4, 'utility', 10, 35000, 35000);
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  dre0 := public.dre_report(m1::timestamptz, (e1 + 1)::timestamptz);
  reset role;
  select coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint), 0) into fin0 from information_schema.tables where table_schema = 'public' and table_name ~ '(payment|cash|bank_tx|ledger_entr)' and table_name not like 'chat_%' and table_type = 'BASE TABLE';
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_invoice_import(pg_temp.inv('BA-N78', 'INV-N78-001', m1, e1, 0.35, 0, 0, 0, 0.35)); inv1 := (r ->> 'invoice_id')::uuid;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'AUD-05 fatura nova é aceita');
  rep := rep || pg_temp.chk((public.chat_invoice_import(pg_temp.inv('BA-N78', 'INV-N78-001', m1, e1, 0.35, 0, 0, 0, 0.35)) ->> 'reason') = 'duplicada' and (public.chat_invoice_import(pg_temp.inv(' ba-n78 ', 'inv-n78-001', m1, e1, 0.35, 0, 0, 0, 0.35)) ->> 'reason') = 'duplicada'
    and (public.chat_invoice_check('BA-N78', 'INV-N78-001', repeat('0', 64)) ->> 'duplicate')::boolean, 'AUD-05 fatura duplicada (mesma numeração, mesmo com caixa/espaços diferentes) é recusada, e a checagem prévia avisa');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_invoices where org_id = v_org) = 1 and pg_temp.err(format($q$insert into public.chat_invoices (org_id, billing_account, invoice_number, competence, period_from, period_to, currency, original_micros, total_micros, original_brl_micros, taxes_brl_micros, credits_brl_micros, adjustments_brl_micros, net_brl_micros, total_brl_micros) values (%L, 'BA-N78', 'INV-N78-001', %L, %L, %L, 'BRL', 1, 1, 1, 0, 0, 0, 1, 1)$q$, v_org, m1, m1, e1)) like '23505%',
    'AUD-05 o banco também recusa a segunda fatura de mesma numeração (restrição de unicidade)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(3), m1) = 'conciliado', 'AUD-08 fatura igual ao razão do mês de competência: conciliado');
  -- proposta e conversão
  rep := rep || pg_temp.chk(not (public.chat_recon_settings_get() ->> 'conversion_enabled')::boolean, 'AUD-10 a conversão financeira nasce DESLIGADA');
  r := public.chat_expense_proposal_build(inv1); pid := (r ->> 'proposal_id')::uuid; perform public.chat_expense_proposal_review(pid, 'aprovar', 'Conferido');
  perform public.chat_expense_chart_ensure();
  reset role; insert into public.cost_centers (org_id, name) values (v_org, 'HP Chat · Unidade N78'); set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_expense_proposal_convert(pid) ->> 'reason') = 'desligada', 'AUD-10 com a conversão desligada, nem uma proposta aprovada vira conta a pagar');
  reset role; rep := rep || pg_temp.chk((select count(*) from public.payables where org_id = v_org) = 0, 'AUD-10 nenhuma conta a pagar foi criada');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_recon_settings_save(50000, 0.5, true);
  r := public.chat_expense_proposal_convert(pid);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (r ->> 'payables')::int = 1, 'AUD-06 (decisão humana) ligada a conversão, a proposta aprovada gera UMA conta a pagar');
  rep := rep || pg_temp.chk((public.chat_expense_proposal_convert(pid) ->> 'reason') = 'ja_convertida' and (public.chat_expense_proposal_convert(pid) ->> 'reason') = 'ja_convertida' and (public.chat_expense_proposal_build(inv1) ->> 'reason') = 'ja_existe', 'AUD-06 converter de novo ou refazer a proposta é recusado');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.payables where org_id = v_org) = 1 and pg_temp.err(format($q$insert into public.chat_expense_proposals (org_id, invoice_id, period, description, amount_cents) values (%L, %L, %L, 'segunda', 1)$q$, v_org, inv1, m1)) like '23505%',
    'AUD-06 a mesma proposta não gera duas contas a pagar (uma conta; o banco impede uma segunda proposta da mesma fatura)');
  rep := rep || pg_temp.chk((select bool_and(status = 'open' and paid_at is null) and count(*) = 1 from public.payables where org_id = v_org), 'AUD-11 a conta criada está em ABERTO, sem data de pagamento: nenhum pagamento automático');
  select coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint), 0) into fin1 from information_schema.tables where table_schema = 'public' and table_name ~ '(payment|cash|bank_tx|ledger_entr)' and table_name not like 'chat_%' and table_type = 'BASE TABLE';
  rep := rep || pg_temp.chk(fin1 = fin0, 'AUD-11 nenhuma linha foi criada em tabelas de pagamentos/caixa');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  dre1 := public.dre_report(m1::timestamptz, (e1 + 1)::timestamptz);
  reset role;
  rep := rep || pg_temp.chk(regexp_replace(regexp_replace(dre0::text, '"available": (true|false)', '"available": x', 'g'), '"value": null', '"value": 0', 'g') = regexp_replace(regexp_replace(dre1::text, '"available": (true|false)', '"available": x', 'g'), '"value": null', '"value": 0', 'g'),
    'AUD-12 nenhum VALOR da DRE muda com a conversão (contas em aberto não entram; a DRE só soma o que foi pago). Única diferença possível: a linha “despesas totais” passa de indisponível para R$ 0,00, porque a DRE considera que existe dado de despesa assim que há qualquer conta a pagar (regra da própria DRE, vale também para conta lançada à mão)');
  rep := rep || pg_temp.chk((dre0 -> 'resultado_caixa_cents') = (dre1 -> 'resultado_caixa_cents') and (dre0 -> 'despesas_por_categoria') = (dre1 -> 'despesas_por_categoria') and (dre0 -> 'receita_caixa_cents') = (dre1 -> 'receita_caixa_cents'), 'AUD-12 resultado de caixa, receita e despesas por categoria idênticos antes e depois');

  -- ===== AUD-07 AJUSTES COM HISTÓRICO AUDITÁVEL / AUD-08 COMPETÊNCIA
  perform pg_temp.led(v_org, ua, acc, m2 + 3, 'utility', 3, 321700, 321700);
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_invoice_import(pg_temp.inv('BA-N78', 'INV-N78-002', m2, e2, 1.20, 0, 0, 0, 1.20)); inv2 := (r ->> 'invoice_id')::uuid;
  rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(4), m2) = 'divergente', 'AUD-07 mês com fatura diferente do razão: divergente');
  rep := rep || pg_temp.chk((public.chat_recon_adjust(m2, 'credito', 235000, '') ->> 'reason') = 'justificativa' or (public.chat_recon_adjust(m2, 'credito', 235000, '') ->> 'ok')::boolean is false, 'AUD-07 ajuste sem justificativa é recusado');
  r := public.chat_recon_adjust(m2, 'credito', 235000, 'Crédito promocional informado pela Meta na fatura');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'AUD-07 ajuste justificado é aceito');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_recon_adjustments a join public.chat_reconciliations rc on rc.id = a.recon_id where rc.org_id = v_org and rc.period = m2 and a.reason like 'Crédito promocional%' and a.created_by = u_mgr and a.created_at is not null) = 1
    and (select count(*) from public.chat_recon_events e join public.chat_reconciliations rc on rc.id = e.recon_id where rc.org_id = v_org and rc.period = m2) >= 1, 'AUD-07 o ajuste guarda autor, data, motivo e valor, e o evento de conciliação fica registrado');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_recon_adjustments set amount_micros = 1$q$) like '%histórico%' and pg_temp.err($q$delete from public.chat_recon_adjustments$q$) like '%histórico%' and pg_temp.err($q$update public.chat_recon_events set note = 'x'$q$) is not null and pg_temp.err($q$delete from public.chat_invoices$q$) is not null,
    'AUD-07 ajustes, eventos e faturas não podem ser editados nem apagados (histórico imutável)');
  rep := rep || pg_temp.chk((select count(*) from public.audit_log where org_id = v_org and entity_type = 'chat_recon_adjustments') >= 1 and (select count(*) from public.audit_log where org_id = v_org and entity_type = 'chat_invoices') >= 2, 'AUD-07 ajustes e faturas também aparecem na auditoria geral do Hub (audit_log)');
  -- competência: mensagens na virada do mês caem no mês certo (fuso de São Paulo)
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, est_category, est_micros, est_done_at, is_free, bucket_at)
    values (v_org, acc, ua, 'wamid.N78E1', 'estimado', 10000, 'utility', 10000, now(), false, ((v_cur::timestamp - interval '30 minutes') at time zone 'America/Sao_Paulo')),
           (v_org, acc, ua, 'wamid.N78E2', 'estimado', 20000, 'utility', 20000, now(), false, ((v_cur::timestamp + interval '30 minutes') at time zone 'America/Sao_Paulo'));
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where org_id = v_org and provider_message_id = 'wamid.N78E1' and bucket_at < (v_cur::timestamp at time zone 'America/Sao_Paulo')) = 1
    and (private.chat_recon_calc(v_org, m1) -> 'ledger' ->> 'messages')::int = 11 and (private.chat_recon_calc(v_org, v_cur) -> 'ledger' ->> 'estimate_micros')::bigint >= 20000,
    'AUD-08 23:30 do último dia entra no mês anterior e 00:30 do primeiro dia entra no mês novo (fuso America/Sao_Paulo)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_recon_close(m1, 'Fechamento N78');
  reset role;
  perform pg_temp.led(v_org, ua, acc, m1 + 9, 'utility', 5, 35000, 35000);               -- mensagem tardia do mês já fechado
  snap1 := private.chat_recon_calc(v_org, m1);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (snap1 ->> 'closed')::boolean and (snap1 -> 'ledger' ->> 'messages')::int = 11, 'AUD-08 mês fechado mantém o retrato da época: mensagem tardia não muda o fechamento');
  rep := rep || pg_temp.chk((select competence = m1 from public.chat_invoices where id = inv1), 'AUD-08 a fatura pertence à competência do seu período');
  rep := rep || pg_temp.chk((select competence_month = m1 from public.payables where org_id = v_org limit 1), 'AUD-08 a conta a pagar nasce com a competência do mês da fatura (não do mês da conversão)');

  raise exception 'RELATORIO_N78%', rep;
end $$;
