-- NOVO — N85: Sprint 03.4 INDICADORES COMERCIAIS: funil, custos por etapa, CAC, ROAS só com mídia no denominador, indicador separado sobre custos monitorados, ROI,
-- modelos de atribuição, filtros (campanha/conjunto/anúncio/atendente), amostra pequena, "sem dados" ≠ zero, só administrador, isolamento. Organização fictícia (transação desfeita).
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; acc uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_adm2 uuid := gen_random_uuid(); rep text := ''; j jsonb; er text; pipe uuid; st_new uuid; st_q uuid;
  mac uuid; c1 uuid; ads1 uuid; ad1 uuid; pr1 uuid; p1 uuid; p2 uuid; p3 uuid; p4 uuid; o1 uuid; o2 uuid; o3 uuid; o4 uuid; cv1 uuid; cv2 uuid; t1 uuid; t0 uuid; svc uuid; prof uuid; s1 uuid; rc uuid; lr uuid;
  d0 date := current_date - 2;
begin
  insert into public.organizations (name, slug) values ('Org N85', 'n85-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N85 outra', 'n85-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N85', 'n85-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n85.local'),(u_ops,'authenticated','authenticated','o@n85.local'),(u_adm2,'authenticated','authenticated','b@n85.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N85'),(u_ops, v_org, null, 'Comercial N85'),(u_adm2, v_org2, null, 'Gestor Outra');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '850000000000085', '950000000000085') returning id into acc;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N85', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st_new;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Qualificado', 2, 'open') returning id into st_q;
  insert into public.loss_reasons (org_id, name) values (v_org, 'Preço N85') returning id into lr;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto N85', 100000, true) returning id into pr1;

  -- ===== KPI-00 organização sem nada: nenhum zero inventado
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_kpis(d0 - 10, current_date); reset role;
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 0 and j #>> '{funil,qualificados,state}' = 'nao_configurado' and (j #> '{custo_por_etapa,cpl,value}') = 'null'::jsonb and (j #> '{retorno,roas_contratado,value}') = 'null'::jsonb
    and (j #> '{retorno,receita_contratada,value}') = 'null'::jsonb and j #>> '{custo_por_etapa,cpl,state}' = 'sem_dados', 'KPI-00 sem dados: contagem 0, razões e dinheiro NULOS ("sem dados"), "qualificado" = não configurado');

  insert into public.mkt_settings (org_id, qualified_stage_ids) values (v_org, array[st_q]) on conflict (org_id) do update set qualified_stage_ids = excluded.qualified_stage_ids;
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8500000001', 'Conta N85', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120500000000001', 'manual', 'Campanha N85') returning id into c1;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, c1, '120501000000001', 'Conjunto N85') returning id into ads1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, c1, ads1, '120502000000001', 'Anúncio N85') returning id into ad1;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values (v_org, mac, c1, d0, 'api', 'BRL', 'America/Sao_Paulo', 200.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, day, currency, spend) values (v_org, mac, 'adset', c1, ads1, d0, 'BRL', 120.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend) values (v_org, mac, 'ad', c1, ads1, ad1, d0, 'BRL', 120.0000);

  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N85') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N85') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Clara N85') returning id into p3;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Davi N85') returning id into p4;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, owner_user_id, first_response_at) values (v_org, ua, p1, pipe, st_q, 'Opp 1', u_ops, null) returning id into o1;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p2, pipe, st_q, 'Opp 2') returning id into o2;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p3, pipe, st_new, 'Opp 3 orgânica') returning id into o3;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p4, pipe, st_new, 'Opp 4 perdida') returning id into o4;
  update public.opportunities set status = 'lost', lost_reason_id = lr, closed_at = now() where id = o4;
  update public.opportunities set first_response_at = created_at + interval '1 hour' where id = o1;
  -- toques: Ana teve um toque ORGÂNICO antes e um PAGO depois; Bruno e Davi, pago; Clara, nenhum
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis)
    values (v_org, ua, p1, null, now() - interval '6 days', 'form', 'form:n85-org', gen_random_uuid(), 'meta', false, null) returning id into t0;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
    values (v_org, ua, p1, null, now() - interval '1 day', 'form', 'form:n85', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1) returning id into t1;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
    values (v_org, ua, p2, null, now() - interval '1 day', 'form', 'form:n85b', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1),
           (v_org, ua, p4, null, now() - interval '1 day', 'form', 'form:n85d', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1);
  -- conversas (Ana e Bruno) e mensagens: 3 × R$ 0,035 de Ana
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p1, o1, 'whatsapp') returning id into cv1;
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p2, o2, 'whatsapp') returning id into cv2;
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, conversation_id, level, amount_micros, is_free, currency, bucket_at)
    select v_org, acc, ua, 'wamid.N85' || gen_random_uuid()::text, cv1, 'classificado', 35000, false, 'BRL', ((d0::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, 3);
  -- agenda: Ana compareceu, Bruno faltou
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N85', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_ops, 'Fisio N85') returning id into prof;
  insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status) values (v_org, ua, prof, p1, svc, o1, tstzrange(now() - interval '1 day', now() - interval '1 day' + interval '1 hour'), 'attended');
  insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status) values (v_org, ua, prof, p2, svc, o2, tstzrange(now() - interval '12 hours', now() - interval '11 hours'), 'no_show');
  -- venda de Ana: R$ 1.000 contratada, R$ 600 recebida
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due) values (v_org, ua, p1, o1, 'pending', 100000, 100000, 1, current_date) returning id into s1;
  insert into public.sale_items (org_id, sale_id, product_id, description, qty, unit_price_cents, discount_cents) values (v_org, s1, pr1, 'Plano', 1, 100000, 0);
  update public.sales set status = 'confirmed' where id = s1;
  update public.opportunities set status = 'won', closed_at = now() where id = o1;
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s1, p1, 1, 1, current_date, date_trunc('month', current_date)::date, 100000, 'partial') returning id into rc;
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc, 'payment', 60000, now(), 'n85-p1');
  perform private.mkt_attribute_opportunity(o1); perform private.mkt_attribute_opportunity(o2); perform private.mkt_attribute_opportunity(o3); perform private.mkt_attribute_opportunity(o4);

  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_kpis(d0 - 10, current_date); reset role;
  -- ===== funil
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 4 and (j #>> '{funil,conversas,value}')::int = 2 and (j #>> '{funil,qualificados,value}')::int = 2 and (j #>> '{funil,agendamentos,value}')::int = 2
    and (j #>> '{funil,comparecimentos,value}')::int = 1 and (j #>> '{funil,contratos,value}')::int = 1 and (j #>> '{funil,perdidas,value}')::int = 1, 'KPI-01 funil: 4 leads · 2 conversas · 2 qualificados · 2 agendamentos · 1 comparecimento · 1 contrato · 1 perdida');
  -- ===== custos
  rep := rep || pg_temp.chk((j #>> '{custos,midia,value}')::bigint = 200000000 and j #>> '{custos,midia,state}' = 'ok' and (j #>> '{custos,mensagens,value}')::bigint = 105000 and (j #>> '{custos,monitorados,value}')::bigint = 200105000,
    'KPI-02 mídia R$ 200 (conjunto/anúncio NÃO somam de novo), mensagens R$ 0,105, monitorados R$ 200,105');
  rep := rep || pg_temp.chk((j #>> '{custo_por_etapa,cpl,value}')::numeric = 50000000 and (j #>> '{custo_por_etapa,custo_por_conversa,value}')::numeric = 100000000 and (j #>> '{custo_por_etapa,custo_por_qualificado,value}')::numeric = 100000000
    and (j #>> '{custo_por_etapa,custo_por_agendamento,value}')::numeric = 100000000 and (j #>> '{custo_por_etapa,custo_por_comparecimento,value}')::numeric = 200000000, 'KPI-03 CPL R$ 50 · conversa R$ 100 · qualificado R$ 100 · agendamento R$ 100 · comparecimento R$ 200');
  rep := rep || pg_temp.chk(j #>> '{custo_por_etapa,cpl,state}' = 'amostra_pequena' and (j #>> '{custo_por_etapa,cpl,n}')::int = 4, 'KPI-04 amostra pequena é sinalizada (4 leads < mínimo 5), mas o valor aparece');
  -- ===== aquisição e retorno
  rep := rep || pg_temp.chk((j #>> '{aquisicao,clientes_novos,value}')::int = 1 and (j #>> '{aquisicao,cac_midia,value}')::numeric = 200000000 and (j #>> '{aquisicao,cac_monitorado,value}')::numeric = 200105000, 'KPI-05 CAC de mídia R$ 200 e CAC monitorado R$ 200,105 (1 cliente novo)');
  rep := rep || pg_temp.chk(j #>> '{aquisicao,cac_completo,state}' = 'incompleto' and (j #> '{aquisicao,cac_completo,value}') = 'null'::jsonb, 'KPI-06 CAC completo NÃO é exibido (nem todas as categorias de custo são monitoradas)');
  rep := rep || pg_temp.chk((j #>> '{retorno,receita_contratada,value}')::bigint = 1000000000 and (j #>> '{retorno,receita_recebida_paga,value}')::bigint = 600000000, 'KPI-07 contratada R$ 1.000 e recebida R$ 600 (separadas, não somadas)');
  rep := rep || pg_temp.chk((j #>> '{retorno,roas_contratado,value}')::numeric = 5.0 and (j #>> '{retorno,roas_recebido,value}')::numeric = 3.0, 'KPI-08 ROAS = receita ÷ SÓ a mídia (1.000 ÷ 200 = 5,0 contratado · 600 ÷ 200 = 3,0 recebido)');
  rep := rep || pg_temp.chk(round((j #>> '{retorno,receita_sobre_custos_monitorados,value}')::numeric, 3) = round(600000000::numeric / 200105000, 3) and (j #>> '{retorno,receita_sobre_custos_monitorados,value}')::numeric <> (j #>> '{retorno,roas_recebido,value}')::numeric,
    'KPI-09 "receita sobre custos monitorados" é outro indicador (600 ÷ 200,105) e difere do ROAS');
  rep := rep || pg_temp.chk(round((j #>> '{retorno,roi,value}')::numeric, 3) = round((600000000::numeric - 200105000) / 200105000, 3), 'KPI-10 ROI = (recebida − custos monitorados) ÷ custos monitorados');
  rep := rep || pg_temp.chk(j #>> '{retorno,roas_contratado,formula}' ilike '%MÍDIA%' and (j #>> '{retorno,roas_contratado,source}') is not null and (j #>> '{retorno,roas_contratado,basis}') is not null, 'KPI-11 cada indicador traz fórmula, fonte e base (evento/coorte)');
  rep := rep || pg_temp.chk(j #>> '{retorno,ltv_projetado,state}' = 'dados_insuficientes' and (j #> '{retorno,ltv_projetado,value}') = 'null'::jsonb, 'KPI-12 LTV projetado não é inventado sem base mínima de contratos recorrentes');
  rep := rep || pg_temp.chk((j #>> '{retorno,ltv_realizado,value}')::numeric = 600000000 and (j #>> '{retorno,ticket_medio,value}')::numeric = 1000000000, 'KPI-13 LTV realizado = recebido líquido por cliente adquirido (R$ 600); ticket médio R$ 1.000');
  rep := rep || pg_temp.chk((j #>> '{conversao,lead_para_contrato,value}')::numeric = 0.25 and (j #>> '{conversao,agendamento_para_comparecimento,value}')::numeric = 0.5 and (j #>> '{conversao,no_show,value}')::numeric = 0.5, 'KPI-14 conversões: lead→contrato 25% · agendamento→comparecimento 50% · no-show 50%');
  rep := rep || pg_temp.chk((j #>> '{atendimento,primeira_resposta_horas,value}')::numeric = 1.00, 'KPI-15 primeira resposta: mediana de 1 hora');

  -- ===== modelos de atribuição: no 1º toque a Ana (toque orgânico anterior) sai da campanha; os demais modelos preservam
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_kpis(d0 - 10, current_date, 'first_touch', jsonb_build_object('campaign_id', c1));
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 2 and j ->> 'model' = 'first_touch', 'KPI-16 modelo "primeiro toque" + campanha: Ana (1º toque orgânico) fica fora → 2 leads (Bruno e Davi)');
  j := public.biz_kpis(d0 - 10, current_date, 'first_paid_touch', jsonb_build_object('campaign_id', c1));
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 3, 'KPI-17 modelo "primeiro toque pago": os 3 leads com toque pago voltam para a campanha');
  j := public.biz_kpis(d0 - 10, current_date, 'modelo-invalido', jsonb_build_object('campaign_id', c1));
  rep := rep || pg_temp.chk(j ->> 'model' = 'last_paid_touch' and (j #>> '{funil,leads,value}')::int = 3, 'KPI-18 modelo desconhecido volta ao padrão (último toque pago, 30 dias)');
  j := public.biz_kpis(d0 - 10, current_date, 'last_paid_touch', jsonb_build_object('campaign_id', c1), 1);
  rep := rep || pg_temp.chk((j #>> '{window_days}')::int = 1 and (j #>> '{funil,leads,value}')::int = 3, 'KPI-19 janela personalizável (1 dia) é aplicada e informada');

  -- ===== filtros
  j := public.biz_kpis(d0 - 10, current_date, 'last_paid_touch', jsonb_build_object('ad_id', ad1));
  rep := rep || pg_temp.chk((j #>> '{custos,midia,value}')::bigint = 120000000 and j ->> 'media_scope' = 'anúncio' and (j #>> '{funil,leads,value}')::int = 3, 'KPI-20 filtro por anúncio: mídia R$ 120 (nível do anúncio, sem somar campanha/conjunto) e 3 leads');
  j := public.biz_kpis(d0 - 10, current_date, 'last_paid_touch', jsonb_build_object('adset_id', ads1));
  rep := rep || pg_temp.chk((j #>> '{custos,midia,value}')::bigint = 120000000 and j ->> 'media_scope' = 'conjunto', 'KPI-21 filtro por conjunto: mídia R$ 120');
  j := public.biz_kpis(d0 - 10, current_date, 'last_paid_touch', jsonb_build_object('owner', u_ops));
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 1 and j #>> '{custos,midia,state}' = 'nao_aplicavel_ao_filtro' and (j #> '{custos,midia,value}') = 'null'::jsonb and (j #> '{custo_por_etapa,cpl,value}') = 'null'::jsonb and (j #> '{retorno,roas_contratado,value}') = 'null'::jsonb,
    'KPI-22 filtro por atendente: a verba não é dividida por atendente → mídia, CPL e ROAS "não se aplicam ao filtro" (nada é rateado nem inventado)');
  j := public.biz_kpis(d0 - 10, current_date, 'last_paid_touch', jsonb_build_object('paid', false));
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 1, 'KPI-23 filtro "somente orgânico": 1 lead (Clara)');
  j := public.biz_kpis(d0 - 10, current_date, 'last_paid_touch', jsonb_build_object('channel', 'whatsapp'));
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 2, 'KPI-24 filtro por canal (WhatsApp): 2 leads');
  j := public.biz_kpis(current_date - 400, current_date - 390);
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 0 and (j #> '{custo_por_etapa,cpl,value}') = 'null'::jsonb and (j #> '{retorno,receita_contratada,value}') = 'null'::jsonb and (j #> '{conversao,lead_para_contrato,value}') = 'null'::jsonb, 'KPI-25 período sem movimento: 0 leads e todas as razões/receitas NULAS, nunca zero');
  j := public.biz_kpis(d0 - 10, current_date, 'first_touch', jsonb_build_object('owner', u_ops));
  rep := rep || pg_temp.chk((j #>> '{retorno,receita_contratada,value}')::bigint = 1000000000 and j #>> '{retorno,roas_contratado,state}' = 'sem_origem_paga' and (j #> '{retorno,roas_contratado,value}') = 'null'::jsonb
    and j #>> '{retorno,receita_creditavel_paga,state}' = 'sem_origem_paga' and (j #> '{retorno,roi,value}') = 'null'::jsonb and j #>> '{retorno,roi,state}' = 'sem_origem_paga',
    'KPI-31 há venda, mas nenhum lead/venda de origem paga: ROAS, ROI e receita creditável ficam "sem origem paga" (nunca 0,00× nem −100%); a contratada total continua visível');
  reset role;

  -- ===== segurança e isolamento
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err(format('select public.biz_kpis(%L::date, %L::date)', d0 - 10, current_date)); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'KPI-26 quem não é administrador não vê indicadores (42501)');
  set local role authenticated; perform pg_temp.as_user(u_adm);
  er := pg_temp.err(format('select public.biz_kpis(%L::date, %L::date)', current_date, current_date - 5));
  rep := rep || pg_temp.chk(er is not null and er like '%período inválido%', 'KPI-27 período invertido é recusado');
  er := pg_temp.err(format('select public.biz_kpis(%L::date, %L::date, ''last_paid_touch'', ''{}''::jsonb, 0)', d0, current_date));
  rep := rep || pg_temp.chk(er is not null and er like '%janela inválida%', 'KPI-28 janela inválida é recusada');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm2); j := public.biz_kpis(d0 - 10, current_date); reset role;
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 0 and coalesce((j #>> '{custos,midia,value}')::numeric, 0) = 0 and (j #>> '{custos,midia,state}') = 'sem_dados', 'KPI-29 outra organização: não enxerga leads nem a mídia desta');
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.biz_kpis(date,date,text,jsonb,integer)', 'execute') and has_function_privilege('authenticated', 'public.biz_kpis(date,date,text,jsonb,integer)', 'execute')
    and not has_function_privilege('authenticated', 'private.biz_opp_facts(uuid,date,date,text,integer,jsonb)', 'execute'), 'KPI-30 anônimo sem acesso; funções de fatos são internas (não executáveis pelo cliente)');

  raise exception 'RELATORIO_N85%', rep;
end $$;
