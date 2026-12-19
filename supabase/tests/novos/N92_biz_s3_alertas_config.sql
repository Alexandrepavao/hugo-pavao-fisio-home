-- NOVO — N92: HOMOLOGAÇÃO — CONFIGURAÇÃO DOS ALERTAS. Limites administráveis por organização (ligar/desligar, %, valor em R$, amostra mínima, janela, prioridade, frequência, destinatários), restauração dos padrões,
-- histórico de mudanças, validação, isolamento e permissões. Padrões = limites originais (regressão em N88). Organização fictícia (transação desfeita); nada é enviado nem alterado nas campanhas.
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
  pc date := current_date - 5; pp date := current_date - 35; a jsonb; c0 jsonb; n_alerts int; h jsonb; k text; er2 text; txt text;
begin
  insert into public.organizations (name, slug) values ('Org N92', 'n92-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N92 outra', 'n92-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N92', 'n92-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n92.local'),(u_ops,'authenticated','authenticated','o@n92.local'),(u_adm2,'authenticated','authenticated','b@n92.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N92'),(u_ops, v_org, null, 'Comercial N92'),(u_adm2, v_org2, null, 'Gestor Outra');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N92', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto N92', 10000, true) returning id into pr1;
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N92', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_ops, 'Fisio N92') returning id into prof;

  -- ===== ALR-00 organização vazia: nenhum alerta, regras sem dados
  set local role authenticated; perform pg_temp.as_user(u_adm2); j := public.biz_alerts(current_date - 29, current_date); reset role;
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'alerts') = 0 and j #>> '{rules,pico_cac,status}' in ('sem_dados', 'amostra_insuficiente') and j #>> '{rules,melhor_retorno,status}' = 'amostra_insuficiente' and not (j ->> 'automatic_actions')::boolean,
    'ALR-00 sem dados nenhum alerta é inventado: regras aparecem como "sem dados" / "amostra insuficiente"');

  -- ===== cenário
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8800000001', 'Conta N92', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120800000000001', 'manual', 'Campanha A N92', 'ACTIVE') returning id into cA;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name, platform_status) values (v_org, mac, '120800000000002', 'manual', 'Campanha B N92', 'ACTIVE') returning id into cB;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cA, '120801000000001', 'Conjunto A N92') returning id into sA;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, cB, '120801000000002', 'Conjunto B N92') returning id into sB;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, cA, sA, '120802000000001', 'Anúncio A N92') returning id into adA;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, cB, sB, '120802000000002', 'Anúncio B N92') returning id into adB;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values
    (v_org, mac, cA, pc, 'api', 'BRL', 'America/Sao_Paulo', 200.0000), (v_org, mac, cB, pc, 'api', 'BRL', 'America/Sao_Paulo', 150.0000), (v_org, mac, cA, pp, 'api', 'BRL', 'America/Sao_Paulo', 100.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, link_clicks) values
    (v_org, mac, 'ad', cA, sA, adA, pc, 'BRL', 200.0000, 5000, 50), (v_org, mac, 'ad', cA, sA, adA, pp, 'BRL', 100.0000, 5000, 100);

  -- grupo L: 20 leads, 1º toque pago na campanha A (25 dias antes) e último na B (12 dias antes); criados há 10 dias, sem resposta, sem contrato
  for i in 1..20 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'L' || i || ' N92') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'L' || i, now() - interval '10 days') returning id into o;
    insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
      (v_org, ua, p, now() - interval '25 days', 'form', 'form:n92a' || i, gen_random_uuid(), 'meta', true, 'medium', cA, sA, adA), (v_org, ua, p, now() - interval '12 days', 'form', 'form:n92b' || i, gen_random_uuid(), 'meta', true, 'medium', cB, sB, adB);
    insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
      values (v_org, ua, prof, p, svc, o, tstzrange(date_trunc('day', now()) - interval '20 days' + make_interval(hours => i), date_trunc('day', now()) - interval '20 days' + make_interval(hours => i, mins => 50)), case when i <= 8 then 'no_show' else 'attended' end);
    if i = 1 then insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel, status, last_message_direction, last_message_at) values (v_org, ua, p, o, 'whatsapp', 'open', 'inbound', now() - interval '2 days'); end if;
  end loop;
  -- grupo M: 20 leads só na campanha A; 12 deles respondidos 3 h depois (mediana lenta)
  for i in 1..20 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'M' || i || ' N92') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at, first_response_at) values (v_org, ua, p, pipe, st, 'M' || i, now() - interval '9 days', case when i <= 12 then now() - interval '9 days' + interval '3 hours' end) returning id into o;
    insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
      (v_org, ua, p, now() - interval '12 days', 'form', 'form:n92m' || i, gen_random_uuid(), 'meta', true, 'medium', cA, sA, adA);
  end loop;
  -- grupo S: 3 vendas com toque pago na campanha B (R$ 100 cada, 100% recebidas) + 3 vendas de clientes sem toque (6 clientes novos no período)
  for i in 1..6 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'S' || i || ' N92') returning id into p;
    o := null;
    if i <= 3 then
      insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'S' || i, now() - interval '8 days') returning id into o;
      update public.opportunities set status = 'won', closed_at = now() - interval '6 days' where id = o;
      insert into public.mkt_touches (org_id, unit_id, person_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id) values
        (v_org, ua, p, now() - interval '9 days', 'form', 'form:n92s' || i, gen_random_uuid(), 'meta', true, 'medium', cB, sB, adB);
    end if;
    s := pg_temp.sale(v_org, ua, p, o, pr1, 10000, 6);
    insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s, p, 1, 1, current_date - 6, date_trunc('month', current_date - 6)::date, 10000, 'paid') returning id into rc;
    insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc, 'payment', 10000, now() - interval '5 days', 'n92-s' || i);
  end loop;
  -- período anterior: 30 leads (12 ganhos) criados há 45 dias, 20 consultas (2 faltas), e 6 clientes novos (vendas há 40 dias)
  for i in 1..30 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Q' || i || ' N92') returning id into p;
    insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, p, pipe, st, 'Q' || i, now() - interval '45 days') returning id into o;
    if i <= 12 then update public.opportunities set status = 'won', closed_at = now() - interval '44 days' where id = o; end if;
    if i <= 20 then insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
      values (v_org, ua, prof, p, svc, o, tstzrange(date_trunc('day', now()) - interval '50 days' + make_interval(hours => i), date_trunc('day', now()) - interval '50 days' + make_interval(hours => i, mins => 50)), case when i <= 2 then 'no_show' else 'attended' end); end if;
  end loop;
  for i in 1..6 loop
    insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'P' || i || ' N92') returning id into p;
    perform pg_temp.sale(v_org, ua, p, null, pr1, 10000, 40);
  end loop;
  perform private.mkt_attribute_opportunity(id) from public.opportunities where org_id = v_org;
  select platform_status into before_status from public.mkt_campaigns where id = cA;

  -- ===== CFG-01 padrões: 12 regras ligadas, sem alteração, limites originais
  set local role authenticated; perform pg_temp.as_user(u_adm);
  c0 := public.biz_alert_config_get();
  rep := rep || pg_temp.chk(jsonb_array_length(c0 -> 'rules') = 12 and not exists (select 1 from jsonb_array_elements(c0 -> 'rules') x where not (x ->> 'enabled')::boolean or not (x ->> 'is_default')::boolean or x -> 'window_days' <> 'null'::jsonb or x ->> 'frequency' <> 'sempre'),
    'CFG-01 sem configuração: 12 regras ligadas, todas nos padrões, sem janela própria e frequência "sempre"');
  rep := rep || pg_temp.chk((select (px ->> 'value')::numeric = 1000 and (px ->> 'def')::numeric = 1000 from jsonb_array_elements((select x -> 'params' from jsonb_array_elements(c0 -> 'rules') x where x ->> 'rule' = 'queda_criativo')) px where px ->> 'key' = 'min_impressions')
    and (select x ->> 'when' like '%CTR caiu 30% ou mais%1.000 impressões%' from jsonb_array_elements(c0 -> 'rules') x where x ->> 'rule' = 'queda_criativo')
    and (select x ->> 'when' like 'Gasto ≥ R$ 50,00%' from jsonb_array_elements(c0 -> 'rules') x where x ->> 'rule' = 'campanha_sem_conversa'), 'CFG-01 os textos "quando dispara" usam os limites efetivos (30%, 1.000 impressões, R$ 50,00)');
  j := public.biz_alerts(current_date - 29, current_date); n_alerts := jsonb_array_length(j -> 'alerts');
  rep := rep || pg_temp.chk(n_alerts >= 8 and not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'priority' is null), 'CFG-02 com os padrões os alertas do cenário disparam e cada um traz prioridade (' || n_alerts || ' alertas)');
  rep := rep || pg_temp.chk((select string_agg(x ->> 'rule', ',') from jsonb_array_elements(j -> 'alerts') x where x ->> 'priority' = 'baixa') like '%melhor_retorno%' and (j #>> '{alerts,0,priority}') = 'alta', 'CFG-02 ordem: prioridade alta primeiro, os positivos/informativos (baixa) por último');

  -- ===== CFG-03 desligar uma regra
  rep := rep || pg_temp.chk((public.biz_alert_config_save('muitos_leads_poucas_vendas', '{"enabled": false}'::jsonb)) = '{"ok": true, "changed": true}'::jsonb, 'CFG-03 desligar a regra "muitos leads e nenhuma venda" grava a mudança');
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'alerts') = n_alerts - 1 and not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'muitos_leads_poucas_vendas') and j #>> '{rules,muitos_leads_poucas_vendas,status}' = 'desativada'
    and j #>> '{rules,queda_criativo,status}' = 'disparada', 'CFG-03 a regra desligada some dos alertas e aparece como "desativada"; as demais continuam iguais');
  perform public.biz_alert_config_save('muitos_leads_poucas_vendas', '{"enabled": true}'::jsonb);

  -- ===== CFG-04 limites: amostra mínima, percentual, valor em R$
  perform public.biz_alert_config_save('muitos_leads_poucas_vendas', '{"params": {"min_leads": 25}}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(j #>> '{rules,muitos_leads_poucas_vendas,status}' = 'amostra_insuficiente' and j #>> '{rules,muitos_leads_poucas_vendas,note}' like '%25 leads%' and not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'muitos_leads_poucas_vendas'),
    'CFG-04 amostra mínima 25 (a campanha tem 20 leads): não dispara e a nota mostra o novo limite');
  perform public.biz_alert_config_save('muitos_leads_poucas_vendas', '{"params": {"min_leads": 5}}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'muitos_leads_poucas_vendas' and (x ->> 'min_sample')::numeric = 5), 'CFG-04 amostra mínima 5: dispara e o alerta registra a amostra mínima efetiva (5)');
  perform public.biz_alert_config_save('queda_criativo', '{"params": {"ctr_drop_pct": 60}}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'queda_criativo') and j #>> '{rules,queda_criativo,status}' = 'ok', 'CFG-05 queda de CTR exigida de 60% (a real é 50%): não dispara');
  perform public.biz_alert_config_save('queda_criativo', '{"params": {"ctr_drop_pct": 40}}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'queda_criativo'), 'CFG-05 queda de CTR exigida de 40%: dispara');
  perform public.biz_alert_config_save('campanha_sem_conversa', '{"params": {"spend_min_brl": 500}}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'campanha_sem_conversa') and j #>> '{rules,campanha_sem_conversa,note}' like '%R$ 500,00%', 'CFG-06 gasto mínimo de R$ 500 (a campanha gastou R$ 200): não dispara e a nota mostra R$ 500,00');
  rep := rep || pg_temp.chk((select x ->> 'when' like 'Gasto ≥ R$ 500,00%' and not (x ->> 'is_default')::boolean from jsonb_array_elements(public.biz_alert_config_get() -> 'rules') x where x ->> 'rule' = 'campanha_sem_conversa')
    and (select x ->> 'when' like 'Gasto ≥ R$ 500,00%' from jsonb_array_elements(public.biz_alert_rules()) x where x ->> 'rule' = 'campanha_sem_conversa'), 'CFG-06 o catálogo de regras e a tela de configuração refletem o novo valor');
  perform public.biz_alert_config_save('resposta_lenta', '{"params": {"median_minutes": 240}}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'resposta_lenta') and j #>> '{rules,resposta_lenta,status}' = 'ok', 'CFG-07 primeira resposta lenta só acima de 240 min (a mediana é 180 min): não dispara');

  -- ===== CFG-08 janela de análise própria
  perform public.biz_alert_config_save('queda_criativo', '{"window_days": 7}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'queda_criativo') and j #>> '{rules,queda_criativo,status}' in ('amostra_insuficiente', 'sem_dados', 'ok')
    and exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'campanha_sem_conversa' or x ->> 'rule' = 'muitos_leads_poucas_vendas'), 'CFG-08 janela de 7 dias para uma regra: ela avalia só os 7 dias (sem as impressões de 5 dias atrás ficam sem amostra) e as outras seguem o período da tela');
  rep := rep || pg_temp.chk((select (x ->> 'window_days')::int = 7 from jsonb_array_elements(public.biz_alert_rules()) x where x ->> 'rule' = 'queda_criativo'), 'CFG-08 a janela aparece no catálogo');
  perform public.biz_alert_config_save('queda_criativo', '{"window_days": 30}'::jsonb);
  j := public.biz_alerts(current_date - 6, current_date);
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'queda_criativo' and (x #>> '{period,from}')::date = current_date - 29), 'CFG-08 janela de 30 dias com a tela em 7 dias: a regra avalia os 30 dias e o alerta informa o período usado');
  perform public.biz_alert_config_save('queda_criativo', '{"window_days": null}'::jsonb);

  -- ===== CFG-09 prioridade, frequência, destinatários
  perform public.biz_alert_config_save('melhor_retorno', '{"priority": "alta"}'::jsonb);
  perform public.biz_alert_config_save('pico_cac', '{"priority": "baixa", "frequency": "semanal"}'::jsonb);
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk((select ord from jsonb_array_elements(j -> 'alerts') with ordinality t(x, ord) where x ->> 'rule' = 'melhor_retorno') < (select ord from jsonb_array_elements(j -> 'alerts') with ordinality t(x, ord) where x ->> 'rule' = 'pico_cac')
    and (select x ->> 'priority' from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'melhor_retorno') = 'alta' and (select x ->> 'priority' from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'pico_cac') = 'baixa', 'CFG-09 prioridade: o alerta positivo passa à frente do CAC rebaixado, ao contrário da ordem original das regras');
  c0 := public.biz_alert_config_save('melhor_retorno', jsonb_build_object('recipients', jsonb_build_array(u_adm::text)));
  rep := rep || pg_temp.chk(c0 ->> 'changed' = 'true'
    and (select x -> 'recipients' = jsonb_build_array(u_adm::text) from jsonb_array_elements(public.biz_alert_config_get() -> 'rules') x where x ->> 'rule' = 'melhor_retorno')
    and (select x ->> 'frequency' = 'semanal' from jsonb_array_elements(public.biz_alert_config_get() -> 'rules') x where x ->> 'rule' = 'pico_cac'), 'CFG-09 frequência e destinatários ficam salvos');
  rep := rep || pg_temp.chk((public.biz_alert_config_get() #>> '{delivery,active}')::boolean and public.biz_alert_config_get() #>> '{delivery,channel}' = 'hub' and not (public.biz_alert_config_get() #>> '{delivery,email_live}')::boolean and public.biz_alert_config_get() #>> '{delivery,note}' ilike '%nenhum e-mail ou WhatsApp é enviado%' and (select count(*) from jsonb_array_elements(public.biz_alert_config_get() -> 'admins')) = 1,
    'CFG-09 (atualizado na migration 276, mudança intencional) a tela declara aviso dentro do Hub ativo e envio de e-mail/WhatsApp NÃO ativo; só o administrador da organização é candidato a destinatário');

  -- ===== CFG-10 histórico
  h := public.biz_alert_config_history();
  rep := rep || pg_temp.chk(jsonb_array_length(h) >= 12 and h #>> '{0,changed_by}' = 'Gestor N92' and h #>> '{0,action}' = 'update' and (h #> '{0,old}') is not null and (h #> '{0,new}') is not null and (h #>> '{0,changed_at}') >= (h #>> '{1,changed_at}'),
    'CFG-10 cada alteração gera histórico (quem, quando, valor antigo e novo), do mais recente ao mais antigo');
  h := public.biz_alert_config_history('queda_criativo');
  rep := rep || pg_temp.chk((select count(*) from jsonb_array_elements(h) x where x ->> 'rule' <> 'queda_criativo') = 0 and jsonb_array_length(h) >= 4
    and exists (select 1 from jsonb_array_elements(h) x where (x #>> '{old,params,ctr_drop_pct}') = '60' and (x #>> '{new,params,ctr_drop_pct}') = '40'), 'CFG-10 histórico filtrado por regra mostra 60% → 40%');
  n_alerts := jsonb_array_length(public.biz_alert_config_history());
  perform public.biz_alert_config_save('queda_criativo', '{"params": {"ctr_drop_pct": 40}, "enabled": true}'::jsonb);
  rep := rep || pg_temp.chk((public.biz_alert_config_save('queda_criativo', '{"params": {"ctr_drop_pct": 40}}'::jsonb)) = '{"ok": true, "changed": false}'::jsonb and jsonb_array_length(public.biz_alert_config_history()) = n_alerts, 'CFG-10 salvar o mesmo valor não muda nada e não polui o histórico');

  -- ===== CFG-11 validação
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"params": {"ctr_drop_pct": 1}}'')'); rep := rep || pg_temp.chk(er like '22023%' and er like '%entre 5 e 95%', 'CFG-11 percentual fora dos limites é recusado com a faixa permitida');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"params": {"ctr_drop_pct": 99}}'')'); rep := rep || pg_temp.chk(er like '22023%', 'CFG-11 percentual acima do máximo é recusado');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"params": {"min_impressions": 100.5}}'')'); rep := rep || pg_temp.chk(er like '%inteiro%', 'CFG-11 amostra com casas decimais é recusada');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"params": {"ctr_drop_pct": "40"}}'')'); rep := rep || pg_temp.chk(er like '%número%', 'CFG-11 texto no lugar de número é recusado');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"params": {"nao_existe": 1}}'')'); rep := rep || pg_temp.chk(er like '%parâmetro desconhecido%', 'CFG-11 parâmetro que a regra não tem é recusado');
  er := pg_temp.err('select public.biz_alert_config_save(''nao_existe'', ''{"enabled": false}'')'); rep := rep || pg_temp.chk(er like '%regra inválida%', 'CFG-11 regra inexistente é recusada');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"limite_magico": 1}'')'); rep := rep || pg_temp.chk(er like '%campo desconhecido%', 'CFG-11 campo desconhecido é recusado');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"priority": "urgente"}'')'); rep := rep || pg_temp.chk(er like '%prioridade inválida%', 'CFG-11 prioridade inválida');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"frequency": "minuto"}'')'); rep := rep || pg_temp.chk(er like '%frequência inválida%', 'CFG-11 frequência inválida');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"window_days": 10}'')'); rep := rep || pg_temp.chk(er like '%janela inválida%', 'CFG-11 janela inválida');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"enabled": "sim"}'')'); rep := rep || pg_temp.chk(er like '%verdadeiro ou falso%', 'CFG-11 "enabled" não booleano');
  er := pg_temp.err(format('select public.biz_alert_config_save(''queda_criativo'', jsonb_build_object(''recipients'', jsonb_build_array(%L)))', u_ops)); rep := rep || pg_temp.chk(er like '%não é administrador%', 'CFG-11 destinatário que não é administrador é recusado');
  er := pg_temp.err(format('select public.biz_alert_config_save(''queda_criativo'', jsonb_build_object(''recipients'', jsonb_build_array(%L)))', u_adm2)); rep := rep || pg_temp.chk(er like '%não é administrador%', 'CFG-11 administrador de OUTRA organização não pode ser destinatário');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"recipients": ["x"]}'')'); rep := rep || pg_temp.chk(er like '%destinatário inválido%', 'CFG-11 destinatário que não é identificador válido');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', null)'); rep := rep || pg_temp.chk(er like '%configuração inválida%', 'CFG-11 configuração vazia');
  rep := rep || pg_temp.chk((select (px ->> 'value')::numeric = 40 from jsonb_array_elements((select x -> 'params' from jsonb_array_elements(public.biz_alert_config_get() -> 'rules') x where x ->> 'rule' = 'queda_criativo')) px where px ->> 'key' = 'ctr_drop_pct'), 'CFG-11 nenhuma tentativa inválida alterou a configuração');

  -- ===== CFG-12 restaurar padrões
  c0 := public.biz_alert_config_reset('queda_criativo');
  rep := rep || pg_temp.chk(c0 = '{"ok": true, "restored": 1}'::jsonb and (select (x ->> 'is_default')::boolean from jsonb_array_elements(public.biz_alert_config_get() -> 'rules') x where x ->> 'rule' = 'queda_criativo')
    and public.biz_alert_config_history('queda_criativo') #>> '{0,action}' = 'reset', 'CFG-12 restaurar os padrões de uma regra volta ao original e registra "reset" no histórico');
  c0 := public.biz_alert_config_reset();
  rep := rep || pg_temp.chk(c0 ->> 'restored' = '5' and not exists (select 1 from jsonb_array_elements(public.biz_alert_config_get() -> 'rules') x where not (x ->> 'is_default')::boolean), 'CFG-12 restaurar tudo devolve as 12 regras aos padrões (5 ainda estavam alteradas)');
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'alerts') >= 8 and exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'muitos_leads_poucas_vendas') and exists (select 1 from jsonb_array_elements(j -> 'alerts') x where x ->> 'rule' = 'queda_criativo'), 'CFG-12 depois de restaurar, os alertas do cenário voltam como no início');
  c0 := public.biz_alert_config_reset();
  rep := rep || pg_temp.chk(c0 ->> 'restored' = '0', 'CFG-12 restaurar sem alterações não faz nada');

  -- ===== CFG-13 desligar tudo
  for k in select x ->> 'rule' from jsonb_array_elements(public.biz_alert_config_get() -> 'rules') x loop perform public.biz_alert_config_save(k, '{"enabled": false}'::jsonb); end loop;
  j := public.biz_alerts(current_date - 29, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'alerts') = 0 and (select count(*) from jsonb_each(j -> 'rules') e where e.value ->> 'status' = 'desativada') = 12 and not (j ->> 'automatic_actions')::boolean, 'CFG-13 com todas as regras desligadas: nenhum alerta e 12 regras "desativadas"; nunca há ação automática');
  perform public.biz_alert_config_reset();
  reset role;

  -- ===== CFG-14 nada na campanha, no orçamento ou em mensagens
  rep := rep || pg_temp.chk((select platform_status is not distinct from before_status from public.mkt_campaigns where id = cA) and (select count(*) = 0 from public.crm_messages where org_id = v_org and direction = 'outbound'), 'CFG-14 configurar alertas não altera campanhas nem envia mensagens');

  -- ===== CFG-15 isolamento e permissões
  set local role authenticated; perform pg_temp.as_user(u_adm2);
  c0 := public.biz_alert_config_get();
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(c0 -> 'rules') x where not (x ->> 'is_default')::boolean) and jsonb_array_length(public.biz_alert_config_history()) = 0, 'CFG-15 outra organização enxerga os próprios padrões e nenhum histórico desta');
  perform public.biz_alert_config_save('queda_criativo', '{"params": {"ctr_drop_pct": 90}}'::jsonb);
  select count(*) into n_alerts from public.biz_alert_config; rep := rep || pg_temp.chk(n_alerts = 1, 'CFG-15 a outra organização só lê a própria configuração (1 linha)');
  reset role;
  rep := rep || pg_temp.chk((select ctr = 40 from (select (params ->> 'ctr_drop_pct')::numeric ctr from public.biz_alert_config where org_id = v_org and rule = 'queda_criativo') s) is not true and not exists (select 1 from public.biz_alert_config where org_id = v_org), 'CFG-15 a configuração da outra organização não vazou para esta (esta voltou aos padrões)');
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err('select public.biz_alert_config_get()'); rep := rep || pg_temp.chk(er like '42501%', 'CFG-16 quem não é administrador não lê a configuração');
  er := pg_temp.err('select public.biz_alert_config_save(''queda_criativo'', ''{"enabled": false}'')'); rep := rep || pg_temp.chk(er like '42501%', 'CFG-16 nem altera');
  er := pg_temp.err('select public.biz_alert_config_reset()'); rep := rep || pg_temp.chk(er like '42501%', 'CFG-16 nem restaura');
  er := pg_temp.err('select public.biz_alert_config_history()'); rep := rep || pg_temp.chk(er like '42501%', 'CFG-16 nem vê o histórico');
  select count(*) into n_alerts from public.biz_alert_config; rep := rep || pg_temp.chk(n_alerts = 0, 'CFG-16 a tabela é ilegível para quem não é administrador');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm);
  er := pg_temp.err(format('insert into public.biz_alert_config (org_id, rule) values (%L, ''pico_cac'')', v_org)); er2 := pg_temp.err('update public.biz_alert_config set enabled = false'); txt := pg_temp.err('delete from public.biz_alert_config_history');
  rep := rep || pg_temp.chk(er is not null and txt is not null, 'CFG-17 ninguém grava direto nas tabelas (só pelas funções); o histórico não se apaga');
  er := pg_temp.err('select private.biz_alert_cfg(''00000000-0000-0000-0000-000000000000'')'); rep := rep || pg_temp.chk(er is not null, 'CFG-17 a leitura interna da configuração não é executável por usuários');
  reset role;
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.biz_alert_config_save(text,jsonb)', 'execute') and not has_function_privilege('anon', 'public.biz_alert_config_get()', 'execute') and not has_function_privilege('authenticated', 'private.biz_alerts_eval(date,date,text,jsonb,jsonb)', 'execute')
    and has_function_privilege('authenticated', 'public.biz_alert_config_reset(text)', 'execute'), 'CFG-17 permissões: anônimo nada; a avaliação interna é fechada; administradores autenticados usam as funções públicas');

  raise exception 'RELATORIO_N92%', rep;
end $$;
