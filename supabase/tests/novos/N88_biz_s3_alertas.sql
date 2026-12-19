-- NOVO — N88: Sprint 03.6 ALERTAS E RECOMENDAÇÕES: cada regra dispara com evidência/período/indicador/comparação/amostra/ação, regras sem amostra NÃO disparam,
-- nada é alterado automaticamente (campanhas, orçamentos, mensagens), só administrador, isolamento. Organização fictícia (transação desfeita).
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
  v_org uuid; v_org2 uuid; ua uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_adm2 uuid := gen_random_uuid(); rep text := ''; j jsonb; er text; pipe uuid; st uuid; pr1 uuid; svc uuid; prof uuid;
  mac uuid; cA uuid; cB uuid; sA uuid; sB uuid; adA uuid; adB uuid; i int; p uuid; o uuid; s uuid; rc uuid; tA uuid; before_status text; after_status text; before_budget text;
  pc date := current_date - 5; pp date := current_date - 35; a jsonb;
begin
  insert into public.organizations (name, slug) values ('Org N88', 'n88-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N88 outra', 'n88-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N88', 'n88-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n88.local'),(u_ops,'authenticated','authenticated','o@n88.local'),(u_adm2,'authenticated','authenticated','b@n88.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N88'),(u_ops, v_org, null, 'Comercial N88'),(u_adm2, v_org2, null, 'Gestor Outra');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N88', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto N88', 10000, true) returning id into pr1;
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N88', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_ops, 'Fisio N88') returning id into prof;

  -- ===== ALR-00 organização vazia: nenhum alerta, regras sem dados
  set local role authenticated; perform pg_temp.as_user(u_adm2); j := public.biz_alerts(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'alerts') = 0 and j #>> '{rules,pico_cac,status}' in ('sem_dados', 'amostra_insuficiente') and j #>> '{rules,melhor_retorno,status}' = 'amostra_insuficiente' and not (j ->> 'automatic_actions')::boolean,
    'ALR-00 sem dados nenhum alerta é inventado: regras aparecem como "sem dados" / "amostra insuficiente"');

  -- ===== cenário
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8800000001', 'Conta N88', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120800000000001', 'manual', 'Campanha A N88', 'ACTIVE') returning id into cA;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120800000000002', 'manual', 'Campanha B N88', 'ACTIVE') returning id into cB;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cA, '120801000000001', 'Conjunto A N88') returning id into sA;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cB, '120801000000002', 'Conjunto B N88') returning id into sB;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, cA, sA, '120802000000001', 'Anúncio A N88') returning id into adA;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, cB, sB, '120802000000002', 'Anúncio B N88') returning id into adB;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values
    (v_org, mac, cA, pc, 'api', 'BRL', 'America/Sao_Paulo', 200.0000), (v_org, mac, cB, pc, 'api', 'BRL', 'America/Sao_Paulo', 150.0000), (v_org, mac, cA, pp, 'api', 'BRL', 'America/Sao_Paulo', 100.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, link_clicks) values
    (v_org, mac, 'ad', cA, sA, adA, pc, 'BRL', 200.0000, 5000, 50), (v_org, mac, 'ad', cA, sA, adA, pp, 'BRL', 100.0000, 5000, 100);

  -- grupo L: 20 leads, 1º toque pago na campanha A (25 dias antes) e último na B (12 dias antes); criados há 10 dias, sem resposta, sem contrato
  for i in 1..20 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'L' || i || ' N88') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'L' || i, now() - interval '10 days') returning id into o;
    insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
      (v_org, ua, p, now() - interval '25 days', 'form', 'form:n88a' || i, gen_random_uuid(), 'meta', true, 'medium', cA, sA, adA), (v_org, ua, p, now() - interval '12 days', 'form', 'form:n88b' || i, gen_random_uuid(), 'meta', true, 'medium', cB, sB, adB);
    insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
      values (v_org, ua, prof, p, svc, o, tstzrange(date_trunc('day', now()) - interval '20 days' + make_interval(hours => i), date_trunc('day', now()) - interval '20 days' + make_interval(hours => i, mins => 50)), case when i <= 8 then 'no_show' else 'attended' end);
    if i = 1 then insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel, status, last_message_direction, last_message_at) values (v_org, ua, p, o, 'whatsapp', 'open', 'inbound', now() - interval '2 days'); end if;
  end loop;
  -- grupo M: 20 leads só na campanha A; 12 deles respondidos 3 h depois (mediana lenta)
  for i in 1..20 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'M' || i || ' N88') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at, first_response_at) values (v_org, ua, p, pipe, st, 'M' || i, now() - interval '9 days', case when i <= 12 then now() - interval '9 days' + interval '3 hours' end) returning id into o;
    insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
      (v_org, ua, p, now() - interval '12 days', 'form', 'form:n88m' || i, gen_random_uuid(), 'meta', true, 'medium', cA, sA, adA);
  end loop;
  -- grupo S: 3 vendas com toque pago na campanha B (R$ 100 cada, 100% recebidas) + 3 vendas de clientes sem toque (6 clientes novos no período)
  for i in 1..6 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'S' || i || ' N88') returning id into p;
    o := null;
    if i <= 3 then
      insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'S' || i, now() - interval '8 days') returning id into o;
      update public.opportunities set status = 'won', closed_at = now() - interval '6 days' where id = o;
      insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
        (v_org, ua, p, now() - interval '9 days', 'form', 'form:n88s' || i, gen_random_uuid(), 'meta', true, 'medium', cB, sB, adB);
    end if;
    s := pg_temp.sale(v_org, ua, p, o, pr1, 10000, 6);
    insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s, p, 1, 1, current_date - 6, date_trunc('month', current_date - 6)::date, 10000, 'paid') returning id into rc;
    insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc, 'payment', 10000, now() - interval '5 days', 'n88-s' || i);
  end loop;
  -- período anterior: 30 leads (12 ganhos) criados há 45 dias, 20 consultas (2 faltas), e 6 clientes novos (vendas há 40 dias)
  for i in 1..30 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Q' || i || ' N88') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'Q' || i, now() - interval '45 days') returning id into o;
    if i <= 12 then update public.opportunities set status = 'won', closed_at = now() - interval '44 days' where id = o; end if;
    if i <= 20 then insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
      values (v_org, ua, prof, p, svc, o, tstzrange(date_trunc('day', now()) - interval '50 days' + make_interval(hours => i), date_trunc('day', now()) - interval '50 days' + make_interval(hours => i, mins => 50)), case when i <= 2 then 'no_show' else 'attended' end); end if;
  end loop;
  for i in 1..6 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'P' || i || ' N88') returning id into p;
    perform pg_temp.sale(v_org, ua, p, null, pr1, 10000, 40);
  end loop;
  perform private.mkt_attribute_opportunity(id) from public.opportunities where org_id = v_org;
  select platform_status into before_status from public.mkt_campaigns where id = cA;

  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alerts(current_date - 29, current_date); reset role;
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'campanha_sem_conversa' and x #>> '{entity,name}' = 'Campanha A N88');
  rep := rep || pg_temp.chk(a is not null and a ->> 'severity' = 'info' and (a -> 'evidence')::text like '%R$ 200,00%' and (a ->> 'sample')::numeric = 200000000, 'ALR-01 campanha A: gasto R$ 200,00 e nenhuma conversa → alerta com evidência, severidade "info" (há leads)');
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'muitos_leads_poucas_vendas' and x #>> '{entity,name}' = 'Campanha A N88') and not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'muitos_leads_poucas_vendas' and x #>> '{entity,name}' = 'Campanha B N88'),
    'ALR-02 muitos leads e nenhum contrato: dispara na A (20 leads, 0 contratos) e não na B (que tem contratos)');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'queda_criativo');
  rep := rep || pg_temp.chk(a is not null and (a ->> 'current')::numeric = 0.01 and (a ->> 'previous')::numeric = 0.02 and a #>> '{entity,name}' = 'Anúncio A N88' and a -> 'comparison_period' is not null, 'ALR-03 queda de CTR (2,00% → 1,00%) com 5.000 impressões nos dois períodos, mostra o período de comparação');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'pico_cac');
  rep := rep || pg_temp.chk(a is not null and round((a ->> 'current')::numeric) = round(350000000::numeric / 6) and round((a ->> 'previous')::numeric) = round(100000000::numeric / 6) and (a ->> 'sample')::int = 6, 'ALR-04 CAC de mídia R$ 58,33 contra R$ 16,67 (6 clientes novos em cada período)');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'queda_conversao');
  rep := rep || pg_temp.chk(a is not null and (a ->> 'previous')::numeric = 0.4 and (a ->> 'current')::numeric < 0.1, 'ALR-05 conversão lead → contrato caiu de 40% para menos de 10%');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'alta_no_show');
  rep := rep || pg_temp.chk(a is not null and (a ->> 'current')::numeric = 0.4 and (a ->> 'previous')::numeric = 0.1, 'ALR-06 no-show de 10% para 40% (20 atendimentos em cada período)');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'leads_sem_atendimento');
  rep := rep || pg_temp.chk(a is not null and (a ->> 'current')::int >= 20, 'ALR-07 leads em aberto há mais de 24 h sem primeira resposta');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'resposta_lenta');
  rep := rep || pg_temp.chk(a is not null and (a ->> 'current')::numeric >= 2.9 and (a ->> 'sample')::int >= 10, 'ALR-08 mediana da primeira resposta de 3 h (12 leads respondidos)');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'conversas_sem_retorno');
  rep := rep || pg_temp.chk(a is not null and (a ->> 'current')::int = 1, 'ALR-09 uma conversa aberta com o cliente falando por último há 2 dias');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'melhor_retorno');
  rep := rep || pg_temp.chk(a is not null and a ->> 'severity' = 'positivo' and a #>> '{entity,name}' = 'Campanha B N88' and (a ->> 'current')::numeric = 2.00, 'ALR-10 melhor retorno: campanha B, ROAS recebido 2,00× (R$ 300 ÷ R$ 150 de mídia)');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'gargalo_funil');
  rep := rep || pg_temp.chk(a is not null and a ->> 'severity' = 'info' and (a ->> 'sample')::int >= 20, 'ALR-11 gargalo do funil identificado só com amostra de 20 ou mais na etapa de origem');
  a := (select x from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'divergencia_atribuicao');
  rep := rep || pg_temp.chk(a is not null and (a ->> 'current')::numeric >= 0.15, 'ALR-12 modelos de atribuição divergem (20 leads mudam de campanha entre último e primeiro toque pago)');
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where jsonb_array_length(x -> 'evidence') = 0 or nullif(x ->> 'action', '') is null or x -> 'period' is null or x ->> 'indicator' is null or x -> 'sample' is null),
    'ALR-13 todo alerta traz evidência, ação sugerida, período, indicador e amostra');
  rep := rep || pg_temp.chk((select count(*) from jsonb_each(j -> 'rules')) = 12 and not exists (select 1 from jsonb_each(j -> 'rules') e where e.value ->> 'status' not in ('disparada', 'ok', 'amostra_insuficiente', 'sem_dados')), 'ALR-14 as 12 regras informam o próprio estado (disparada / ok / amostra insuficiente / sem dados)');
  select platform_status into after_status from public.mkt_campaigns where id = cA;
  rep := rep || pg_temp.chk(before_status = after_status and not (j ->> 'automatic_actions')::boolean and j ->> 'note' ilike '%nenhuma campanha foi pausada%', 'ALR-15 nada é alterado automaticamente: a campanha segue ativa e o resultado declara "sem ações automáticas"');

  -- amostra pequena não dispara: janela de 3 dias
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alerts(current_date - 2, current_date); reset role;
  rep := rep || pg_temp.chk(j #>> '{rules,queda_conversao,status}' in ('amostra_insuficiente', 'sem_dados') and j #>> '{rules,pico_cac,status}' in ('amostra_insuficiente', 'sem_dados') and not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' in ('queda_conversao', 'pico_cac', 'alta_no_show', 'queda_criativo')),
    'ALR-16 janela de 3 dias: regras de comparação ficam "amostra insuficiente" ou "sem dados" e NÃO disparam');

  -- catálogo, segurança e isolamento
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_alert_rules(); reset role;
  rep := rep || pg_temp.chk(jsonb_array_length(j) = 12 and not exists (select 1 from jsonb_array_elements(j) x where nullif(x ->> 'when', '') is null or nullif(x ->> 'min_sample', '') is null), 'ALR-17 catálogo de 12 regras, cada uma com a condição e a amostra mínima escritas');
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err(format('select public.biz_alerts(%L::date, %L::date)', current_date - 29, current_date)); rep := rep || pg_temp.chk(er like '42501%', 'ALR-18 quem não é administrador não vê os alertas');
  er := pg_temp.err('select public.biz_alert_rules()'); rep := rep || pg_temp.chk(er like '42501%', 'ALR-19 nem o catálogo de regras');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm);
  er := pg_temp.err(format('select public.biz_alerts(%L::date, %L::date)', current_date, current_date - 3)); rep := rep || pg_temp.chk(er like '%período inválido%', 'ALR-20 período invertido é recusado');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm2); j := public.biz_alerts(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'alerts') = 0, 'ALR-21 outra organização não recebe alertas desta');
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.biz_alerts(date,date,text,jsonb)', 'execute') and not has_function_privilege('anon', 'public.biz_alert_rules()', 'execute') and not has_function_privilege('authenticated', 'private.biz_alert(text,text,text,jsonb,text,numeric,numeric,text,numeric,numeric,jsonb,jsonb,text[],text)', 'execute'), 'ALR-22 anônimo sem acesso; o montador de alertas é interno');

  raise exception 'RELATORIO_N88%', rep;
end $$;
