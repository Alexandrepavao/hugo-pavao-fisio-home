-- NOVO — N86: Sprint 03.5 CENTRAL DE INTELIGÊNCIA COMERCIAL (dados): drill-down conta→campanha→conjunto→anúncio→criativo sem somar níveis, quebra por atendente/produto/canal,
-- registros de origem de cada número, filtros, só administrador, isolamento. Organização fictícia (transação desfeita).
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; acc uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_adm2 uuid := gen_random_uuid(); rep text := ''; j jsonb; er text; pipe uuid; st_new uuid; st_q uuid;
  mac uuid; c1 uuid; ads1 uuid; ad1 uuid; ad2 uuid; pr1 uuid; p1 uuid; p2 uuid; p3 uuid; p4 uuid; o1 uuid; o2 uuid; o3 uuid; o4 uuid; cv1 uuid; cv2 uuid; t1 uuid; t0 uuid; svc uuid; prof uuid; s1 uuid; rc uuid; lr uuid;
  d0 date := current_date - 2;
begin
  insert into public.organizations (name, slug) values ('Org N86', 'n86-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N86 outra', 'n86-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N86', 'n86-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n86.local'),(u_ops,'authenticated','authenticated','o@n86.local'),(u_adm2,'authenticated','authenticated','b@n86.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N86'),(u_ops, v_org, null, 'Comercial N86'),(u_adm2, v_org2, null, 'Gestor Outra');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua),(v_org2, u_adm2, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '860000000000086', '960000000000086') returning id into acc;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N86', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st_new;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Qualificado', 2, 'open') returning id into st_q;
  insert into public.loss_reasons (org_id, name) values (v_org, 'Preço N86') returning id into lr;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto N86', 100000, true) returning id into pr1;

  insert into public.mkt_settings (org_id, qualified_stage_ids) values (v_org, array[st_q]) on conflict (org_id) do update set qualified_stage_ids = excluded.qualified_stage_ids;
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8600000001', 'Conta N86', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120600000000001', 'manual', 'Campanha N86') returning id into c1;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, c1, '120601000000001', 'Conjunto N86') returning id into ads1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, c1, ads1, '120602000000001', 'Anúncio N86') returning id into ad1;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values (v_org, mac, c1, d0, 'api', 'BRL', 'America/Sao_Paulo', 200.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, day, currency, spend) values (v_org, mac, 'adset', c1, ads1, d0, 'BRL', 120.0000);
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend) values (v_org, mac, 'ad', c1, ads1, ad1, d0, 'BRL', 120.0000);

  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N86') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N86') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Clara N86') returning id into p3;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Davi N86') returning id into p4;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, owner_user_id, first_response_at) values (v_org, ua, p1, pipe, st_q, 'Opp 1', u_ops, null) returning id into o1;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p2, pipe, st_q, 'Opp 2') returning id into o2;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p3, pipe, st_new, 'Opp 3 orgânica') returning id into o3;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p4, pipe, st_new, 'Opp 4 perdida') returning id into o4;
  update public.opportunities set status = 'lost', lost_reason_id = lr, closed_at = now() where id = o4;
  update public.opportunities set first_response_at = created_at + interval '1 hour' where id = o1;
  -- toques: Ana teve um toque ORGÂNICO antes e um PAGO depois; Bruno e Davi, pago; Clara, nenhum
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis)
    values (v_org, ua, p1, null, now() - interval '6 days', 'form', 'form:n86-org', gen_random_uuid(), 'meta', false, null) returning id into t0;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
    values (v_org, ua, p1, null, now() - interval '1 day', 'form', 'form:n86', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1) returning id into t1;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
    values (v_org, ua, p2, null, now() - interval '1 day', 'form', 'form:n86b', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1),
           (v_org, ua, p4, null, now() - interval '1 day', 'form', 'form:n86d', gen_random_uuid(), 'meta', true, 'medium', c1, ads1, ad1);
  -- conversas (Ana e Bruno) e mensagens: 3 × R$ 0,035 de Ana
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p1, o1, 'whatsapp') returning id into cv1;
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p2, o2, 'whatsapp') returning id into cv2;
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, conversation_id, level, amount_micros, is_free, currency, bucket_at)
    select v_org, acc, ua, 'wamid.N86' || gen_random_uuid()::text, cv1, 'classificado', 35000, false, 'BRL', ((d0::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, 3);
  -- agenda: Ana compareceu, Bruno faltou
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N86', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_ops, 'Fisio N86') returning id into prof;
  insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status) values (v_org, ua, prof, p1, svc, o1, tstzrange(now() - interval '1 day', now() - interval '1 day' + interval '1 hour'), 'attended');
  insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status) values (v_org, ua, prof, p2, svc, o2, tstzrange(now() - interval '12 hours', now() - interval '11 hours'), 'no_show');
  -- venda de Ana: R$ 1.000 contratada, R$ 600 recebida
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due) values (v_org, ua, p1, o1, 'pending', 100000, 100000, 1, current_date) returning id into s1;
  insert into public.sale_items (org_id, sale_id, product_id, description, qty, unit_price_cents, discount_cents) values (v_org, s1, pr1, 'Plano', 1, 100000, 0);
  update public.sales set status = 'confirmed' where id = s1;
  update public.opportunities set status = 'won', closed_at = now() where id = o1;
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s1, p1, 1, 1, current_date, date_trunc('month', current_date)::date, 100000, 'partial') returning id into rc;
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc, 'payment', 60000, now(), 'n86-p1');
  perform private.mkt_attribute_opportunity(o1); perform private.mkt_attribute_opportunity(o2); perform private.mkt_attribute_opportunity(o3); perform private.mkt_attribute_opportunity(o4);

  -- criativo: dois anúncios com o MESMO criativo (a verba do anúncio não pode ser contada duas vezes no criativo)
  update public.mkt_ads set creative_ref = 'cr_n86_1', creative_name = 'Criativo N86' where id = ad1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name, creative_ref, creative_name) values (v_org, mac, c1, ads1, '120602000000002', 'Anúncio N86 B', 'cr_n86_1', 'Criativo N86') returning id into ad2;
  insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend) values (v_org, mac, 'ad', c1, ads1, ad2, d0, 'BRL', 30.0000);

  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_drilldown('account', null, d0 - 10, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 1 and (j #>> '{rows,0,spend_micros}')::bigint = 200000000 and (j #>> '{rows,0,leads}')::int = 3 and (j #>> '{rows,0,name}') = 'Conta N86', 'CEN-01 conta: mídia R$ 200 e 3 leads com origem paga');
  j := public.biz_drilldown('campaign', mac, d0 - 10, current_date);
  rep := rep || pg_temp.chk((j #>> '{rows,0,spend_micros}')::bigint = 200000000 and (j #>> '{rows,0,leads}')::int = 3 and (j #>> '{rows,0,conversations}')::int = 2 and (j #>> '{rows,0,contracts}')::int = 1 and (j #>> '{rows,0,new_customers}')::int = 1
    and (j #>> '{rows,0,contracted_micros}')::bigint = 1000000000 and (j #>> '{rows,0,received_micros}')::bigint = 600000000, 'CEN-02 campanha: investimento, leads, conversas, contrato, receita contratada R$ 1.000 e recebida R$ 600');
  rep := rep || pg_temp.chk((j #>> '{rows,0,cpl_micros}')::numeric = round(200000000::numeric / 3) and (j #>> '{rows,0,cac_micros}')::numeric = 200000000 and (j #>> '{rows,0,roas_contracted}')::numeric = 5.00 and (j #>> '{rows,0,roas_received}')::numeric = 3.00,
    'CEN-03 campanha: CPL, CAC (R$ 200) e ROAS 5,00 / 3,00 (só mídia no denominador)');
  rep := rep || pg_temp.chk((j ->> 'leads_without_paid_origin')::int = 1 and (j ->> 'leads_total')::int = 4, 'CEN-04 o lead orgânico aparece fora das linhas pagas (1 de 4): totais fecham');
  j := public.biz_drilldown('adset', c1, d0 - 10, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 1 and (j #>> '{rows,0,spend_micros}')::bigint = 120000000 and (j #>> '{rows,0,leads}')::int = 3, 'CEN-05 conjunto: R$ 120 (nível próprio, não soma a campanha)');
  j := public.biz_drilldown('ad', ads1, d0 - 10, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 2 and (select sum((r ->> 'spend_micros')::bigint) from jsonb_array_elements(j -> 'rows') r) = 150000000 and (select sum((r ->> 'leads')::int) from jsonb_array_elements(j -> 'rows') r) = 3,
    'CEN-06 anúncios: R$ 120 + R$ 30 e 3 leads distribuídos sem duplicar');
  j := public.biz_drilldown('creative', null, d0 - 10, current_date);
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 1 and (j #>> '{rows,0,spend_micros}')::bigint = 150000000 and (j #>> '{rows,0,extra,ads}')::int = 2 and (j #>> '{rows,0,leads}')::int = 3 and j #>> '{rows,0,name}' = 'Criativo N86',
    'CEN-07 criativo consolida os 2 anúncios: R$ 150 uma única vez, 3 leads, 2 anúncios');
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements_text(j -> 'notes') n where n ilike '%miniatura%'), 'CEN-08 limitação do criativo (miniatura/texto não sincronizados) é informada, nada é inventado');
  j := public.biz_drilldown('ad', ads1, d0 - 10, current_date, 'last_paid_touch', jsonb_build_object('owner', u_ops));
  rep := rep || pg_temp.chk((j #>> '{rows,0,spend_state}') = 'nao_aplicavel_ao_filtro' and (j #> '{rows,0,spend_micros}') = 'null'::jsonb and (j #> '{rows,0,cpl_micros}') = 'null'::jsonb and (j ->> 'media_applicable') = 'false',
    'CEN-09 filtro por atendente: verba "não se aplica" (sem rateio inventado)');
  j := public.biz_drilldown('campaign', mac, d0 + 5, current_date + 5);
  rep := rep || pg_temp.chk((j #> '{rows,0,spend_micros}') = 'null'::jsonb and j #>> '{rows,0,spend_state}' = 'sem_dados' and (j #>> '{rows,0,leads}')::int = 0 and (j #> '{rows,0,roas_contracted}') = 'null'::jsonb, 'CEN-10 campanha sem gasto no período: "sem dados", nunca R$ 0');
  j := public.biz_drilldown('campaign', mac, d0, d0);
  rep := rep || pg_temp.chk((j #> '{rows,0,frequency}') = 'null'::jsonb, 'CEN-11 frequência não é exibida sem alcance diário confiável');

  -- ===== quebra por dimensão
  j := public.biz_breakdown('owner', d0 - 10, current_date);
  rep := rep || pg_temp.chk((select (r ->> 'leads')::int from jsonb_array_elements(j -> 'rows') r where r ->> 'name' = 'Comercial N86') = 1 and (select (r ->> 'leads')::int from jsonb_array_elements(j -> 'rows') r where r ->> 'name' = 'Sem responsável') = 3, 'CEN-12 por atendente: Comercial N86 tem 1 lead e 3 estão sem responsável');
  j := public.biz_breakdown('channel', d0 - 10, current_date);
  rep := rep || pg_temp.chk((select (r ->> 'leads')::int from jsonb_array_elements(j -> 'rows') r where r ->> 'name' = 'WhatsApp') = 2 and (select (r ->> 'leads')::int from jsonb_array_elements(j -> 'rows') r where r ->> 'name' = 'Outros canais') = 2, 'CEN-13 por canal: WhatsApp 2 · outros 2');
  j := public.biz_breakdown('customer_type', d0 - 10, current_date);
  rep := rep || pg_temp.chk((select sum((r ->> 'leads')::int) from jsonb_array_elements(j -> 'rows') r) = 4, 'CEN-14 por tipo de paciente: soma fecha com os 4 leads');

  -- ===== registros de origem
  j := public.biz_records('lead', d0 - 10, current_date);
  rep := rep || pg_temp.chk((j ->> 'total')::int = 4 and (j ->> 'shown')::int = 4 and not (j::text ilike '%diagn%'), 'CEN-15 registros: 4 leads, sem nenhum dado clínico');
  j := public.biz_records('attended', d0 - 10, current_date);
  rep := rep || pg_temp.chk((j ->> 'total')::int = 1 and j #>> '{rows,0,person}' = 'Ana N86' and (j #>> '{rows,0,contracted_micros}')::bigint = 1000000000, 'CEN-16 registros de comparecimento: Ana, com a receita contratada ligada');
  j := public.biz_records('sale', d0 - 10, current_date);
  rep := rep || pg_temp.chk((j ->> 'total')::int = 1 and j #>> '{rows,0,class}' = 'aquisicao' and (j #>> '{rows,0,creditable}')::boolean, 'CEN-17 registros de venda: classe "aquisição", creditável');
  j := public.biz_records('lost', d0 - 10, current_date);
  rep := rep || pg_temp.chk((j ->> 'total')::int = 1 and j #>> '{rows,0,person}' = 'Davi N86', 'CEN-18 registros de perdidas: Davi');
  j := public.biz_records('lead', d0 - 10, current_date, 'last_paid_touch', '{}'::jsonb, 2);
  rep := rep || pg_temp.chk((j ->> 'total')::int = 4 and (j ->> 'shown')::int = 2, 'CEN-19 limite de linhas respeita o pedido e informa o total');
  j := public.biz_filter_options();
  rep := rep || pg_temp.chk(jsonb_array_length(j -> 'campaigns') = 1 and jsonb_array_length(j -> 'ads') = 2 and jsonb_array_length(j -> 'models') = 4 and jsonb_array_length(j -> 'units') = 1, 'CEN-20 opções dos filtros globais da organização');
  reset role;

  -- ===== segurança
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err(format('select public.biz_drilldown(''campaign'', null, %L::date, %L::date)', d0, current_date)); rep := rep || pg_temp.chk(er like '42501%', 'CEN-21 atendente sem papel de administrador não vê o drill-down');
  er := pg_temp.err(format('select public.biz_records(''lead'', %L::date, %L::date)', d0, current_date)); rep := rep || pg_temp.chk(er like '42501%', 'CEN-22 nem os registros de origem');
  er := pg_temp.err('select public.biz_filter_options()'); rep := rep || pg_temp.chk(er like '42501%', 'CEN-23 nem as opções de filtro');
  er := pg_temp.err(format('select public.biz_breakdown(''owner'', %L::date, %L::date)', d0, current_date)); rep := rep || pg_temp.chk(er like '42501%', 'CEN-24 nem a quebra por atendente');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm);
  er := pg_temp.err(format('select public.biz_drilldown(''conta'', null, %L::date, %L::date)', d0, current_date)); rep := rep || pg_temp.chk(er like '%nível inválido%', 'CEN-25 nível inválido é recusado');
  er := pg_temp.err(format('select public.biz_breakdown(''paciente'', %L::date, %L::date)', d0, current_date)); rep := rep || pg_temp.chk(er like '%dimensão inválida%', 'CEN-26 dimensão inválida é recusada');
  er := pg_temp.err(format('select public.biz_records(''x'', %L::date, %L::date)', d0, current_date)); rep := rep || pg_temp.chk(er like '%tipo inválido%', 'CEN-27 tipo inválido é recusado');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_adm2);
  j := public.biz_drilldown('campaign', null, d0 - 10, current_date); rep := rep || pg_temp.chk(jsonb_array_length(j -> 'rows') = 0 and (j ->> 'leads_total')::int = 0, 'CEN-28 outra organização não enxerga campanhas nem leads desta');
  j := public.biz_records('lead', d0 - 10, current_date); rep := rep || pg_temp.chk((j ->> 'total')::int = 0, 'CEN-29 nem registros');
  j := public.biz_filter_options(); rep := rep || pg_temp.chk(jsonb_array_length(j -> 'campaigns') = 0 and jsonb_array_length(j -> 'units') = 0, 'CEN-30 nem as opções de filtro');
  reset role;
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.biz_drilldown(text,uuid,date,date,text,jsonb,integer)', 'execute') and not has_function_privilege('anon', 'public.biz_records(text,date,date,text,jsonb,integer,integer)', 'execute'), 'CEN-31 anônimo sem acesso');

  raise exception 'RELATORIO_N86%', rep;
end $$;
