-- NOVO — N96: ESTABILIZAÇÃO — NOTIFICAÇÕES INTERNAS DOS ALERTAS COMERCIAIS (migration 276). Ocorrências sem duplicar, sino/Central (não lidas, marcar como lida, resolver, evidência, histórico), destinatários,
-- prioridade, frequência, encerramento automático, não reabrir o que foi resolvido enquanto a condição persiste, permissões, isolamento, e-mail preparado e DESLIGADO (fila sem endereço), tempo real.
-- Organização fictícia (transação desfeita); nada é enviado nem alterado nas campanhas.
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
  v_org uuid; v_org2 uuid; ua uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_adm2 uuid := gen_random_uuid(); u_adm_b uuid := gen_random_uuid(); o1 uuid; o2 uuid; o3 uuid; ia jsonb; nn int; nm int; k2 text; rep text := ''; j jsonb; er text; pipe uuid; st uuid; pr1 uuid; svc uuid; prof uuid;
  mac uuid; cA uuid; cB uuid; sA uuid; sB uuid; adA uuid; adB uuid; i int; p uuid; o uuid; s uuid; rc uuid; tA uuid; before_status text; after_status text; before_budget text;
  pc date := current_date - 5; pp date := current_date - 35; a jsonb; c0 jsonb; n_alerts int; h jsonb; k text; er2 text; txt text;
begin
  insert into public.organizations (name, slug) values ('Org N96', 'n96-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N96 outra', 'n96-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N96', 'n96-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n96.local'),(u_ops,'authenticated','authenticated','o@n96.local'),(u_adm2,'authenticated','authenticated','b@n96.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N96'),(u_ops, v_org, null, 'Comercial N96'),(u_adm2, v_org2, null, 'Gestor Outra');
  insert into auth.users (id, aud, role, email) values (u_adm_b,'authenticated','authenticated','ab@n96.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm_b, v_org, null, 'Gestor B N96');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm_b, 'ops_admin', null), (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N96', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto N96', 10000, true) returning id into pr1;
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N96', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_ops, 'Fisio N96') returning id into prof;

  -- ===== ALR-00 organização vazia: nenhum alerta, regras sem dados
  set local role authenticated; perform pg_temp.as_user(u_adm2); j := public.biz_alerts(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'alerts') = 0 and j #>> '{rules,pico_cac,status}' in ('sem_dados', 'amostra_insuficiente') and j #>> '{rules,melhor_retorno,status}' = 'amostra_insuficiente' and not (j ->> 'automatic_actions')::boolean,
    'ALR-00 sem dados nenhum alerta é inventado: regras aparecem como "sem dados" / "amostra insuficiente"');

  -- ===== cenário
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8800000001', 'Conta N96', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120800000000001', 'manual', 'Campanha A N96', 'ACTIVE') returning id into cA;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120800000000002', 'manual', 'Campanha B N96', 'ACTIVE') returning id into cB;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cA, '120801000000001', 'Conjunto A N96') returning id into sA;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cB, '120801000000002', 'Conjunto B N96') returning id into sB;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, cA, sA, '120802000000001', 'Anúncio A N96') returning id into adA;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, cB, sB, '120802000000002', 'Anúncio B N96') returning id into adB;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values
    (v_org, mac, cA, pc, 'api', 'BRL', 'America/Sao_Paulo', 200.0000), (v_org, mac, cB, pc, 'api', 'BRL', 'America/Sao_Paulo', 150.0000), (v_org, mac, cA, pp, 'api', 'BRL', 'America/Sao_Paulo', 100.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, link_clicks) values
    (v_org, mac, 'ad', cA, sA, adA, pc, 'BRL', 200.0000, 5000, 50), (v_org, mac, 'ad', cA, sA, adA, pp, 'BRL', 100.0000, 5000, 100);

  -- grupo L: 20 leads, 1º toque pago na campanha A (25 dias antes) e último na B (12 dias antes); criados há 10 dias, sem resposta, sem contrato
  for i in 1..20 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'L' || i || ' N96') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'L' || i, now() - interval '10 days') returning id into o;
    insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
      (v_org, ua, p, now() - interval '25 days', 'form', 'form:n96a' || i, gen_random_uuid(), 'meta', true, 'medium', cA, sA, adA), (v_org, ua, p, now() - interval '12 days', 'form', 'form:n96b' || i, gen_random_uuid(), 'meta', true, 'medium', cB, sB, adB);
    insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
      values (v_org, ua, prof, p, svc, o, tstzrange(date_trunc('day', now()) - interval '20 days' + make_interval(hours => i), date_trunc('day', now()) - interval '20 days' + make_interval(hours => i, mins => 50)), case when i <= 8 then 'no_show' else 'attended' end);
    if i = 1 then insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel, status, last_message_direction, last_message_at) values (v_org, ua, p, o, 'whatsapp', 'open', 'inbound', now() - interval '2 days'); end if;
  end loop;
  -- grupo M: 20 leads só na campanha A; 12 deles respondidos 3 h depois (mediana lenta)
  for i in 1..20 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'M' || i || ' N96') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at, first_response_at) values (v_org, ua, p, pipe, st, 'M' || i, now() - interval '9 days', case when i <= 12 then now() - interval '9 days' + interval '3 hours' end) returning id into o;
    insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
      (v_org, ua, p, now() - interval '12 days', 'form', 'form:n96m' || i, gen_random_uuid(), 'meta', true, 'medium', cA, sA, adA);
  end loop;
  -- grupo S: 3 vendas com toque pago na campanha B (R$ 100 cada, 100% recebidas) + 3 vendas de clientes sem toque (6 clientes novos no período)
  for i in 1..6 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'S' || i || ' N96') returning id into p;
    o := null;
    if i <= 3 then
      insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'S' || i, now() - interval '8 days') returning id into o;
      update public.opportunities set status = 'won', closed_at = now() - interval '6 days' where id = o;
      insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
        (v_org, ua, p, now() - interval '9 days', 'form', 'form:n96s' || i, gen_random_uuid(), 'meta', true, 'medium', cB, sB, adB);
    end if;
    s := pg_temp.sale(v_org, ua, p, o, pr1, 10000, 6);
    insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s, p, 1, 1, current_date - 6, date_trunc('month', current_date - 6)::date, 10000, 'paid') returning id into rc;
    insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc, 'payment', 10000, now() - interval '5 days', 'n96-s' || i);
  end loop;
  -- período anterior: 30 leads (12 ganhos) criados há 45 dias, 20 consultas (2 faltas), e 6 clientes novos (vendas há 40 dias)
  for i in 1..30 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Q' || i || ' N96') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'Q' || i, now() - interval '45 days') returning id into o;
    if i <= 12 then update public.opportunities set status = 'won', closed_at = now() - interval '44 days' where id = o; end if;
    if i <= 20 then insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
      values (v_org, ua, prof, p, svc, o, tstzrange(date_trunc('day', now()) - interval '50 days' + make_interval(hours => i), date_trunc('day', now()) - interval '50 days' + make_interval(hours => i, mins => 50)), case when i <= 2 then 'no_show' else 'attended' end); end if;
  end loop;
  for i in 1..6 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'P' || i || ' N96') returning id into p;
    perform pg_temp.sale(v_org, ua, p, null, pr1, 10000, 40);
  end loop;
  perform private.mkt_attribute_opportunity(id) from public.opportunities where org_id = v_org;
  select platform_status into before_status from public.mkt_campaigns where id = cA;

  -- ===== destinatários escolhidos antes da 1ª avaliação: "alta_no_show" só para o segundo administrador
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_alert_config_save('alta_no_show', jsonb_build_object('recipients', jsonb_build_array(u_adm_b::text)));
  reset role;

  -- ===== NOT-00 organização sem alertas
  set local role authenticated; perform pg_temp.as_user(u_adm2);
  j := public.biz_alert_sync(true);
  rep := rep || pg_temp.chk((j ->> 'ran')::boolean and (j ->> 'opened')::int = 0 and (j ->> 'notifications')::int = 0 and (public.biz_alert_inbox() ->> 'unread')::int = 0, 'NOT-00 organização sem alertas: a avaliação roda, nada é aberto, nenhuma notificação');
  reset role;

  -- ===== NOT-01 primeira avaliação: uma ocorrência por situação, notificação para os destinatários certos
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_alert_sync(true); nn := (j ->> 'opened')::int;
  reset role;
  rep := rep || pg_temp.chk((j ->> 'ran')::boolean and nn >= 8 and (j ->> 'evaluated')::int = nn and (j ->> 'notified')::int = nn, 'NOT-01 cada alerta do cenário vira UMA ocorrência (' || nn || ') e é notificado');
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_occurrences where org_id = v_org) = nn and (select count(distinct dedupe_key) from public.biz_alert_occurrences where org_id = v_org) = nn, 'NOT-01 sem duplicidade: chaves distintas');
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_notifications where org_id = v_org and user_id = u_adm_b) = nn
    and (select count(*) from public.biz_alert_notifications n join public.biz_alert_occurrences o on o.id = n.occurrence_id where n.user_id = u_adm and o.rule = 'alta_no_show') = 0
    and (select count(*) from public.biz_alert_notifications n join public.biz_alert_occurrences o on o.id = n.occurrence_id where n.user_id = u_adm and o.rule <> 'alta_no_show') = nn - (select count(*) from public.biz_alert_occurrences where org_id = v_org and rule = 'alta_no_show')
    and (select count(*) from public.biz_alert_notifications where user_id = u_ops) = 0, 'NOT-01 destinatários: "alta_no_show" só para quem foi escolhido; as demais regras, todos os administradores; quem não é administrador não recebe');
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_events where org_id = v_org and kind = 'aberta') = nn and (select count(*) from public.biz_alert_events where org_id = v_org and kind = 'notificada') = nn, 'NOT-01 histórico: eventos "aberta" e "notificada" para cada ocorrência');
  set local role authenticated; perform pg_temp.as_user(u_adm); ia := public.biz_alert_inbox(50);
  rep := rep || pg_temp.chk((ia ->> 'unread')::int = (select count(*) from public.biz_alert_notifications where user_id = u_adm and read_at is null) and (ia ->> 'open')::int = nn and jsonb_array_length(ia -> 'items') = (ia ->> 'unread')::int
    and ia #>> '{items,0,priority}' = 'alta' and jsonb_array_length(ia #> '{items,0,evidence}') >= 1 and (ia #>> '{items,0,action}') is not null and (ia #>> '{items,0,tab}') is not null, 'NOT-01 sino: contagem de não lidas, abertas, ordem por prioridade, com evidência, ação sugerida e aba do indicador');
  rep := rep || pg_temp.chk((select x ->> 'tab' from jsonb_array_elements(ia -> 'items') x where x ->> 'rule' = 'leads_sem_atendimento') = 'atendimento' and not exists (select 1 from jsonb_array_elements(ia -> 'items') x where x ->> 'rule' = 'alta_no_show'),
    'NOT-01 cada alerta leva à aba certa (leads sem atendimento → Atendimento) e o sino de quem não é destinatário não mostra "alta_no_show"');
  reset role;

  -- ===== NOT-02 atualizar a página NÃO gera alerta novo para a mesma ocorrência
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_alert_sync(false);
  rep := rep || pg_temp.chk(not (j ->> 'ran')::boolean, 'NOT-02 avaliação repetida em menos de 10 minutos é ignorada (não reavalia)');
  j := public.biz_alert_sync(true);
  reset role;
  rep := rep || pg_temp.chk((j ->> 'opened')::int = 0 and (j ->> 'updated')::int = nn and (j ->> 'notified')::int = 0 and (j ->> 'notifications')::int = 0, 'NOT-02 nova avaliação forçada: 0 ocorrências abertas, ' || nn || ' atualizadas, 0 notificações');
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_occurrences where org_id = v_org) = nn and (select min(seen_count) from public.biz_alert_occurrences where org_id = v_org) = 2 and (select count(*) from public.biz_alert_notifications where org_id = v_org and user_id = u_adm_b) = nn
    and (select count(*) from public.biz_alert_events where org_id = v_org and kind = 'aberta') = nn, 'NOT-02 o total não muda, a ocorrência só registra "vista de novo" (contagem 2) e nenhum evento novo de abertura');

  -- ===== NOT-03 permissões e isolamento
  set local role authenticated; perform pg_temp.as_user(u_ops);
  rep := rep || pg_temp.chk(pg_temp.err('select public.biz_alert_sync(true)') like '42501%' and pg_temp.err('select public.biz_alert_inbox()') like '42501%' and pg_temp.err('select public.biz_alert_occurrences()') like '42501%' and pg_temp.err('select public.biz_alert_mark_read()') like '42501%'
    and pg_temp.err('select public.biz_alert_email_set(true)') like '42501%' and pg_temp.err(format('select public.biz_alert_resolve(%L)', (select id from public.biz_alert_occurrences where org_id = v_org limit 1))) like '42501%', 'NOT-03 comercial (não administrador) não avalia, não lê, não marca e não resolve alertas');
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_occurrences) = 0 and (select count(*) from public.biz_alert_notifications) = 0 and (select count(*) from public.biz_alert_events) = 0 and (select count(*) from public.biz_alert_settings) = 0, 'NOT-03 tabelas ilegíveis para quem não é administrador');
  reset role;
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.biz_alert_sync(boolean)', 'execute') and not has_function_privilege('anon', 'public.biz_alert_inbox(int)', 'execute') and not has_function_privilege('anon', 'public.biz_alert_resolve(uuid,text)', 'execute')
    and not has_function_privilege('anon', 'public.biz_alert_mark_read(uuid[])', 'execute') and not has_function_privilege('authenticated', 'private.biz_alert_sync_org(uuid,uuid)', 'execute') and not has_function_privilege('authenticated', 'private.biz_alert_sync_all()', 'execute')
    and has_function_privilege('authenticated', 'public.biz_alert_inbox(int)', 'execute'), 'NOT-03 permissões de execução: anônimo nada; a sincronização interna é fechada; administradores usam as funções públicas');
  set local role authenticated; perform pg_temp.as_user(u_adm2);
  rep := rep || pg_temp.chk((public.biz_alert_occurrences('todas') ->> 'total')::int = 0 and pg_temp.err(format('select public.biz_alert_occurrence(%L)', (select id from public.biz_alert_occurrences where org_id = v_org limit 1))) like '02000%'
    and pg_temp.err(format('select public.biz_alert_resolve(%L)', (select id from public.biz_alert_occurrences where org_id = v_org limit 1))) like '02000%' and (select count(*) from public.biz_alert_occurrences) = 0, 'NOT-03 administrador de OUTRA organização não vê nem resolve ocorrências desta');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm_b);
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_notifications) = nn and (select count(distinct user_id) from public.biz_alert_notifications) = 1, 'NOT-03 cada administrador lê só as PRÓPRIAS notificações');
  rep := rep || pg_temp.chk(pg_temp.err('delete from public.biz_alert_notifications') is not null and pg_temp.err('update public.biz_alert_occurrences set status = ''resolvida''') is not null and pg_temp.err('insert into public.biz_alert_events (org_id, occurrence_id, kind) values (gen_random_uuid(), gen_random_uuid(), ''lida'')') is not null,
    'NOT-03 ninguém grava direto nas tabelas (só pelas funções)');
  reset role;

  -- ===== NOT-04 marcar como lida
  set local role authenticated; perform pg_temp.as_user(u_adm);
  ia := public.biz_alert_inbox(50); o1 := (ia #>> '{items,0,id}')::uuid; nm := (ia ->> 'unread')::int;
  j := public.biz_alert_mark_read(array[o1]);
  rep := rep || pg_temp.chk((j ->> 'marked')::int = 1 and (public.biz_alert_inbox() ->> 'unread')::int = nm - 1 and (public.biz_alert_mark_read(array[o1]) ->> 'marked')::int = 0, 'NOT-04 marcar uma como lida reduz a contagem em 1; marcar de novo não faz nada');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_events where occurrence_id = o1 and kind = 'lida' and user_id = u_adm) = 1 and (select count(*) from public.biz_alert_notifications where occurrence_id = o1 and user_id = u_adm_b and read_at is null) in (0, 1)
    and (select count(*) from public.biz_alert_notifications where occurrence_id = o1 and user_id = u_adm and read_at is not null) = 1, 'NOT-04 a leitura é de quem leu e fica no histórico');
  set local role authenticated; perform pg_temp.as_user(u_adm_b); nm := (public.biz_alert_inbox() ->> 'unread')::int; reset role;
  rep := rep || pg_temp.chk(nm = nn - (select count(*) from public.biz_alert_notifications where user_id = u_adm_b and read_at is not null), 'NOT-04 a leitura de um administrador não marca a do outro');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_alert_mark_read();
  rep := rep || pg_temp.chk((public.biz_alert_inbox() ->> 'unread')::int = 0 and jsonb_array_length(public.biz_alert_inbox() -> 'items') = 0 and (public.biz_alert_inbox() ->> 'open')::int = nn, 'NOT-04 "marcar todas como lidas": não lidas = 0, mas as ocorrências continuam abertas');
  reset role;

  -- ===== NOT-05 resolver, evidência e histórico
  select id into o2 from public.biz_alert_occurrences where org_id = v_org and rule = 'conversas_sem_retorno' and status = 'aberta';
  set local role authenticated; perform pg_temp.as_user(u_adm);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.biz_alert_resolve(%L, %L)', o2, repeat('x', 501))) like '22023%', 'NOT-05 a observação aceita até 500 caracteres');
  j := public.biz_alert_resolve(o2, 'Retomamos o contato com os clientes');
  ia := public.biz_alert_occurrence(o2);
  rep := rep || pg_temp.chk((j ->> 'ok')::boolean and ia ->> 'status' = 'resolvida' and ia ->> 'resolved_note' = 'Retomamos o contato com os clientes' and ia ->> 'resolved_by' = 'Gestor N96' and jsonb_array_length(ia -> 'evidence') >= 1
    and (select string_agg(e ->> 'kind', ',' order by ord) from jsonb_array_elements(ia -> 'events') with ordinality t(e, ord)) = 'aberta,notificada,lida,resolvida', 'NOT-05 resolver registra quem, quando e a observação; a evidência continua consultável e o histórico mostra aberta → notificada → lida → resolvida');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.biz_alert_resolve(%L)', o2)) like '22023%', 'NOT-05 resolver duas vezes é recusado');
  rep := rep || pg_temp.chk((public.biz_alert_occurrences('abertas') ->> 'total')::int = nn - 1 and (public.biz_alert_occurrences('resolvidas') ->> 'total')::int = 1 and (public.biz_alert_occurrences('todas') ->> 'total')::int = nn
    and (public.biz_alert_occurrences('todas', 'conversas_sem_retorno') ->> 'total')::int = 1 and pg_temp.err('select public.biz_alert_occurrences(''x'')') like '22023%' and pg_temp.err('select public.biz_alert_occurrences(''todas'', ''regra_que_nao_existe'')') like '22023%', 'NOT-05 histórico: filtros por situação e por regra; valores inválidos são recusados');
  rep := rep || pg_temp.chk((public.biz_alert_inbox() ->> 'open')::int = nn - 1, 'NOT-05 o sino conta só ocorrências abertas');
  reset role;

  -- ===== NOT-06 o que foi resolvido à mão NÃO reabre enquanto a condição persistir
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alert_sync(true); reset role;
  rep := rep || pg_temp.chk((j ->> 'opened')::int = 0 and (select status from public.biz_alert_occurrences where id = o2) = 'resolvida' and (select count(*) from public.biz_alert_occurrences where org_id = v_org) = nn, 'NOT-06 resolvida à mão e condição ainda presente: não reabre nem duplica');

  -- ===== NOT-07 encerramento automático (2 avaliações seguidas sem a condição)
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_alert_config_save('leads_sem_atendimento', jsonb_build_object('enabled', false));
  j := public.biz_alert_sync(true);
  reset role;
  rep := rep || pg_temp.chk((j ->> 'closed')::int = 0 and (select status from public.biz_alert_occurrences where org_id = v_org and rule = 'leads_sem_atendimento') = 'aberta', 'NOT-07 1ª avaliação sem a condição: ainda aberta (evita abrir e fechar por oscilação)');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alert_sync(true); reset role;
  rep := rep || pg_temp.chk((j ->> 'closed')::int = 1 and (select status from public.biz_alert_occurrences where org_id = v_org and rule = 'leads_sem_atendimento') = 'encerrada' and (select count(*) from public.biz_alert_events e join public.biz_alert_occurrences o on o.id = e.occurrence_id
      where o.org_id = v_org and o.rule = 'leads_sem_atendimento' and e.kind = 'encerrada') = 1, 'NOT-07 2ª avaliação sem a condição: encerrada automaticamente, com evento no histórico');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alert_config_save('leads_sem_atendimento', jsonb_build_object('enabled', true)); j := public.biz_alert_sync(true); reset role;
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_occurrences where org_id = v_org and rule = 'leads_sem_atendimento') = 2 and (select count(*) from public.biz_alert_occurrences where org_id = v_org and rule = 'leads_sem_atendimento' and status = 'aberta') = 1,
    'NOT-07 quando a condição volta depois de encerrada, abre uma ocorrência NOVA (a antiga fica no histórico)');

  -- ===== NOT-08 prioridade configurada
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_alert_config_save('alta_no_show', jsonb_build_object('priority', 'baixa')); j := public.biz_alert_sync(true); reset role;
  rep := rep || pg_temp.chk((select priority from public.biz_alert_occurrences where org_id = v_org and rule = 'alta_no_show' and status = 'aberta') = 'baixa', 'NOT-08 a prioridade configurada na regra passa para a ocorrência');

  -- ===== NOT-09 frequência: nova ocorrência da MESMA regra dentro do intervalo fica registrada, mas a notificação espera; e e-mail DESLIGADO não enfileira nada
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_email_outbox where org_id = v_org) = 0 and not coalesce((select email_enabled from public.biz_alert_settings where org_id = v_org), false), 'NOT-09 e-mail desligado por padrão: nenhuma linha na fila de e-mail');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_alert_config_save('conversas_sem_retorno', jsonb_build_object('frequency', 'diaria', 'enabled', false)); j := public.biz_alert_sync(true);
  rep := rep || pg_temp.chk((select condition_active from public.biz_alert_occurrences where id = o2) = false, 'NOT-09 com a regra desligada, a condição da ocorrência resolvida é marcada como encerrada (pode reabrir depois)');
  rep := rep || pg_temp.chk(pg_temp.err('select public.biz_alert_email_set(null)') like '22023%', 'NOT-09 configuração de e-mail recusa valor inválido');
  j := public.biz_alert_email_set(true);
  j := public.biz_alert_config_save('conversas_sem_retorno', jsonb_build_object('enabled', true)); j := public.biz_alert_sync(true);
  reset role;
  select id into o3 from public.biz_alert_occurrences where org_id = v_org and rule = 'conversas_sem_retorno' and status = 'aberta';
  rep := rep || pg_temp.chk(o3 is not null and o3 <> o2 and (select notified_at from public.biz_alert_occurrences where id = o3) is null and (select count(*) from public.biz_alert_notifications where occurrence_id = o3) = 0 and (select count(*) from public.biz_alert_email_outbox where occurrence_id = o3) = 0,
    'NOT-09 frequência "diária": a nova ocorrência da mesma regra foi registrada, mas a notificação espera o intervalo (nenhuma notificação nem e-mail ainda)');
  update public.biz_alert_occurrences set notified_at = now() - interval '2 days' where id = o2;
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alert_sync(true); reset role;
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_notifications where occurrence_id = o3) = 2 and (select notified_at from public.biz_alert_occurrences where id = o3) is not null, 'NOT-09 passado o intervalo, a ocorrência é notificada aos 2 administradores');
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_email_outbox where org_id = v_org) = 2 and not exists (select 1 from public.biz_alert_email_outbox where org_id = v_org and (status <> 'pendente' or channel <> 'email' or body like '%@%' or subject like '%@%'))
    and (select body like '%Ação sugerida:%' from public.biz_alert_email_outbox where occurrence_id = o3 limit 1), 'NOT-09 com o e-mail ligado só ENFILEIRA (pendente, 2 destinatários), sem endereço no texto; nada é enviado');
  rep := rep || pg_temp.chk(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'biz_alert_email_outbox' and (column_name ilike '%mail%' and column_name not in ('recipient_user_id') or column_name ilike '%address%' or column_name ilike 'to%')), 'NOT-09 a fila de e-mail não tem coluna de endereço (o endereço é resolvido só no envio real, fora do banco)');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alert_sync(true); reset role;
  rep := rep || pg_temp.chk((select count(*) from public.biz_alert_email_outbox where org_id = v_org) = 2 and (select count(*) from public.biz_alert_notifications where occurrence_id = o3) = 2, 'NOT-09 reavaliar não duplica notificações nem e-mails na fila');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alert_config_get(); reset role;
  rep := rep || pg_temp.chk((j #>> '{delivery,active}')::boolean and (j #>> '{delivery,email_enabled}')::boolean and not (j #>> '{delivery,email_live}')::boolean and j #>> '{delivery,note}' ilike '%nenhum e-mail%', 'NOT-09 a configuração informa: aviso no Hub ativo, e-mail só na fila, envio real desligado');

  -- ===== NOT-10 sincronização interna, tempo real e segurança
  rep := rep || pg_temp.chk((private.biz_alert_sync_org(v_org, u_adm) ->> 'ran')::boolean and pg_temp.err(format('select private.biz_alert_sync_org(%L, %L)', v_org, u_ops)) like '42501%' and pg_temp.err(format('select private.biz_alert_sync_org(%L, %L)', v_org, u_adm2)) like '42501%',
    'NOT-10 a sincronização interna roda com um administrador da organização e recusa quem não é administrador dela');
  rep := rep || pg_temp.chk((select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('biz_alert_notifications', 'crm_tasks')) = 2, 'NOT-10 notificações dos alertas e tarefas do CRM estão no tempo real (o RLS decide quem recebe)');
  rep := rep || pg_temp.chk((select platform_status from public.mkt_campaigns where id = cA) = before_status, 'NOT-10 a campanha continua como estava (nenhuma ação automática)');

  raise exception 'RELATORIO_N96%', rep;
end $$;
