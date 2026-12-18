-- NOVO — N93: Sprint 03 (homologação) AUDITORIA DOS INDICADORES COMERCIAIS com cenários fictícios completos.
-- Cenários: lead orgânico, lead de anúncio, lead com várias campanhas, paciente recorrente (renovação), reativação, venda parcelada, venda cancelada, estorno parcial,
-- inadimplência, falta e reagendamento, venda adicional, contrato recorrente cancelado.
-- Cada indicador é conferido (a) contra o valor calculado À MÃO e (b) contra uma consulta SQL INDEPENDENTE que lê só as tabelas-base (sem usar nenhuma função biz_*).
-- Organização fictícia (transação desfeita). Dinheiro: 1 real = 100 centavos = 1.000.000 micros.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.near(a numeric, b numeric, tol numeric default 0.005) returns boolean language sql as $$ select a is not null and b is not null and abs(a - b) <= tol $$;

create or replace function pg_temp.mk_person(o uuid, u uuid, n text) returns uuid language plpgsql as $$ declare i uuid; begin insert into public.people (org_id, unit_id, full_name) values (o, u, n) returning id into i; return i; end $$;
create or replace function pg_temp.mk_opp(o uuid, u uuid, p uuid, pipe uuid, st uuid, t text) returns uuid language plpgsql as $$ declare i uuid; begin insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (o, u, p, pipe, st, t) returning id into i; return i; end $$;
create or replace function pg_temp.mk_touch(o uuid, u uuid, p uuid, days int, c uuid, s uuid, a uuid) returns void language plpgsql as $$
begin insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id, adset_id, ad_id)
  values (o, u, p, null, now() - make_interval(days => days), 'form', 'form:n93:' || gen_random_uuid()::text, gen_random_uuid(), 'meta', true, 'medium', c, s, a); end $$;
-- venda confirmada (1 item); days_ago > 0 = venda anterior ao período
create or replace function pg_temp.mk_sale(o uuid, u uuid, p uuid, opp uuid, prod uuid, cents int, days_ago int, parc int default 1) returns uuid language plpgsql as $$
declare i uuid;
begin
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due, sold_at)
    values (o, u, p, opp, 'pending', cents, cents, parc, current_date - days_ago, case when days_ago > 0 then now() - make_interval(days => days_ago) end) returning id into i;
  insert into public.sale_items (org_id, sale_id, product_id, description, qty, unit_price_cents, discount_cents) values (o, i, prod, 'Item N93', 1, cents, 0);
  update public.sales set status = 'confirmed' where id = i;
  return i;
end $$;
-- parcela; due_offset em dias a partir de hoje (negativo = vencida)
create or replace function pg_temp.mk_rec(o uuid, u uuid, s uuid, p uuid, no int, tot int, due_off int, cents int, st text) returns uuid language plpgsql as $$
declare i uuid;
begin insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status)
  values (o, u, s, p, no, tot, current_date + due_off, date_trunc('month', current_date + due_off)::date, cents, st) returning id into i; return i; end $$;
create or replace function pg_temp.mk_pay(o uuid, u uuid, r uuid, k text, cents int, days_ago int) returns void language plpgsql as $$
begin insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (o, u, r, k, cents, now() - make_interval(days => days_ago), 'n93-' || gen_random_uuid()::text); end $$;
create or replace function pg_temp.mk_appt(o uuid, u uuid, pr uuid, p uuid, sv uuid, opp uuid, hours_ago int, st text) returns void language plpgsql as $$
begin insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status)
  values (o, u, pr, p, sv, opp, tstzrange(now() - make_interval(hours => hours_ago), now() - make_interval(hours => hours_ago) + interval '1 hour'), st); end $$;

do $$
declare
  v_org uuid; v_orgb uuid; ua uuid; ub uuid; u_adm uuid := gen_random_uuid(); u_admb uuid := gen_random_uuid(); rep text := ''; j jsonb; jr jsonb; jc jsonb; pipe uuid; st_new uuid; st_q uuid; lr uuid;
  pipeb uuid; stb uuid; acc uuid; mac uuid; c1 uuid; c2 uuid; as1 uuid; as2 uuid; ad1 uuid; ad2 uuid; macb uuid; cb uuid; asb uuid; adb uuid;
  pr1 uuid; pr2 uuid; svc uuid; prof uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid; p7 uuid; p8 uuid; o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid; o6 uuid; o7 uuid; o8 uuid; cv uuid;
  s1 uuid; s2 uuid; s4 uuid; s4b uuid; s5 uuid; s5b uuid; s6 uuid; s6b uuid; s7 uuid; s8 uuid; r uuid; ct uuid; ct7 uuid;
  pf date := current_date - 30; pt date := current_date;
  -- independentes
  i_leads int; i_media bigint; i_conv int; i_sched int; i_att int; i_won int; i_lost int; i_cust int; i_contr bigint; i_cred bigint; i_recv bigint; i_msg bigint; i_ltv_n int; i_ltv bigint; i_noshow int; i_attall int; i_paidc int;
  media numeric := 1000000000; msg numeric := 100000; mon numeric;
  k record; tmp int; pb uuid; ob uuid;
begin
  insert into public.organizations (name, slug) values ('Org N93', 'n93-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N93 B', 'n93-orgb') returning id into v_orgb;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N93', 'n93-a') returning id into ua;
  insert into public.units (org_id, name, slug) values (v_orgb, 'Unidade N93 B', 'n93-b') returning id into ub;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n93.local'),(u_admb,'authenticated','authenticated','b@n93.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N93'),(u_admb, v_orgb, null, 'Gestor N93 B');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_orgb, u_admb, 'manager', null);
  insert into public.chat_billing_account (org_id) values (v_org), (v_orgb) on conflict do nothing;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '930000000000093', '930000000000094') returning id into acc;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N93', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st_new;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Qualificado', 2, 'open') returning id into st_q;
  insert into public.loss_reasons (org_id, name) values (v_org, 'Preço N93') returning id into lr;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Plano N93', 100000, true) returning id into pr1;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Avulso N93', 25000, true) returning id into pr2;
  insert into public.mkt_settings (org_id, qualified_stage_ids) values (v_org, array[st_q]) on conflict (org_id) do update set qualified_stage_ids = excluded.qualified_stage_ids;

  -- ===== mídia: campanha 1 = R$ 600, campanha 2 = R$ 400 (total R$ 1.000)
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_9300000001', 'Conta N93', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '130500000000001', 'manual', 'Campanha 1 N93') returning id into c1;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '130500000000002', 'manual', 'Campanha 2 N93') returning id into c2;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, c1, '130501000000001', 'Conjunto 1 N93') returning id into as1;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_org, mac, c2, '130501000000002', 'Conjunto 2 N93') returning id into as2;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, c1, as1, '130502000000001', 'Anúncio 1 N93') returning id into ad1;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_org, mac, c2, as2, '130502000000002', 'Anúncio 2 N93') returning id into ad2;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values (v_org, mac, c1, current_date - 3, 'api', 'BRL', 'America/Sao_Paulo', 600.0000), (v_org, mac, c2, current_date - 3, 'api', 'BRL', 'America/Sao_Paulo', 400.0000);

  -- ===== pessoas e oportunidades (todas criadas "agora", dentro do período)
  p1 := pg_temp.mk_person(v_org, ua, 'P1 orgânico'); p2 := pg_temp.mk_person(v_org, ua, 'P2 anúncio parcelado'); p3 := pg_temp.mk_person(v_org, ua, 'P3 duas campanhas'); p4 := pg_temp.mk_person(v_org, ua, 'P4 recorrente');
  p5 := pg_temp.mk_person(v_org, ua, 'P5 reativação'); p6 := pg_temp.mk_person(v_org, ua, 'P6 venda adicional'); p7 := pg_temp.mk_person(v_org, ua, 'P7 cancelado'); p8 := pg_temp.mk_person(v_org, ua, 'P8 inadimplente');
  o1 := pg_temp.mk_opp(v_org, ua, p1, pipe, st_new, 'O1'); o2 := pg_temp.mk_opp(v_org, ua, p2, pipe, st_q, 'O2'); o3 := pg_temp.mk_opp(v_org, ua, p3, pipe, st_q, 'O3'); o4 := pg_temp.mk_opp(v_org, ua, p4, pipe, st_new, 'O4');
  o5 := pg_temp.mk_opp(v_org, ua, p5, pipe, st_q, 'O5'); o6 := pg_temp.mk_opp(v_org, ua, p6, pipe, st_new, 'O6'); o7 := pg_temp.mk_opp(v_org, ua, p7, pipe, st_new, 'O7'); o8 := pg_temp.mk_opp(v_org, ua, p8, pipe, st_q, 'O8');
  update public.opportunities set first_response_at = created_at + interval '1 hour' where id = o2;
  update public.opportunities set first_response_at = created_at + interval '3 hours' where id = o3;
  update public.opportunities set first_response_at = created_at + interval '2 hours' where id = o5;
  update public.opportunities set first_response_at = created_at + interval '5 hours' where id = o8;
  -- toques pagos: P2 c1; P3 c1 (antigo) e c2 (recente); P5 c1; P7 c1; P8 c2. P1, P4 e P6 sem toque pago.
  perform pg_temp.mk_touch(v_org, ua, p2, 5, c1, as1, ad1); perform pg_temp.mk_touch(v_org, ua, p3, 10, c1, as1, ad1); perform pg_temp.mk_touch(v_org, ua, p3, 3, c2, as2, ad2);
  perform pg_temp.mk_touch(v_org, ua, p5, 4, c1, as1, ad1); perform pg_temp.mk_touch(v_org, ua, p7, 6, c1, as1, ad1); perform pg_temp.mk_touch(v_org, ua, p8, 8, c2, as2, ad2);
  perform private.mkt_attribute_opportunity(o1); perform private.mkt_attribute_opportunity(o2); perform private.mkt_attribute_opportunity(o3); perform private.mkt_attribute_opportunity(o4);
  perform private.mkt_attribute_opportunity(o5); perform private.mkt_attribute_opportunity(o6); perform private.mkt_attribute_opportunity(o7); perform private.mkt_attribute_opportunity(o8);

  -- conversas de WhatsApp: P1, P2, P3, P5, P8 (5) e 2 mensagens de R$ 0,05 na conversa de P2
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p1, o1, 'whatsapp'), (v_org, ua, p3, o3, 'whatsapp'), (v_org, ua, p5, o5, 'whatsapp'), (v_org, ua, p8, o8, 'whatsapp');
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p2, o2, 'whatsapp') returning id into cv;
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, conversation_id, level, amount_micros, is_free, currency, bucket_at)
    select v_org, acc, ua, 'wamid.N93' || gen_random_uuid()::text, cv, 'classificado', 50000, false, 'BRL', now() - interval '1 day' from generate_series(1, 2);

  -- agenda: P2, P5, P8 compareceram; P3 reagendou (1) e depois faltou (2)
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N93', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_adm, 'Fisio N93') returning id into prof;
  perform pg_temp.mk_appt(v_org, ua, prof, p2, svc, o2, 24, 'attended'); perform pg_temp.mk_appt(v_org, ua, prof, p5, svc, o5, 48, 'attended'); perform pg_temp.mk_appt(v_org, ua, prof, p8, svc, o8, 72, 'attended');
  perform pg_temp.mk_appt(v_org, ua, prof, p3, svc, o3, 96, 'rescheduled'); perform pg_temp.mk_appt(v_org, ua, prof, p3, svc, o3, 120, 'no_show');

  -- ===== vendas anteriores ao período (não entram no período; definem a classe das vendas novas)
  s4b := pg_temp.mk_sale(v_org, ua, p4, null, pr1, 30000, 40);  r := pg_temp.mk_rec(v_org, ua, s4b, p4, 1, 1, -40, 30000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 30000, 40);
  s5b := pg_temp.mk_sale(v_org, ua, p5, null, pr1, 40000, 300); r := pg_temp.mk_rec(v_org, ua, s5b, p5, 1, 1, -300, 40000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 40000, 300);
  s6b := pg_temp.mk_sale(v_org, ua, p6, null, pr1, 20000, 40);  r := pg_temp.mk_rec(v_org, ua, s6b, p6, 1, 1, -40, 20000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 20000, 40);

  -- ===== vendas do período
  -- S1 P1 orgânico R$ 500 (aquisição sem toque pago), pago
  s1 := pg_temp.mk_sale(v_org, ua, p1, o1, pr1, 50000, 0); r := pg_temp.mk_rec(v_org, ua, s1, p1, 1, 1, -5, 50000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 50000, 0);
  -- S2 P2 anúncio c1 R$ 2.000 em 4 parcelas de R$ 500: 1ª e 2ª pagas, estorno parcial de R$ 200 na 1ª, 3ª vencida em aberto, 4ª a vencer
  s2 := pg_temp.mk_sale(v_org, ua, p2, o2, pr1, 200000, 0, 4);
  r := pg_temp.mk_rec(v_org, ua, s2, p2, 1, 4, -5, 50000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 50000, 0); perform pg_temp.mk_pay(v_org, ua, r, 'refund', 20000, 0);
  r := pg_temp.mk_rec(v_org, ua, s2, p2, 2, 4, -4, 50000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 50000, 0);
  perform pg_temp.mk_rec(v_org, ua, s2, p2, 3, 4, -2, 50000, 'open'); perform pg_temp.mk_rec(v_org, ua, s2, p2, 4, 4, 20, 50000, 'open');
  -- S4 P4 recorrente: mesma compra do plano 40 dias depois → renovação (receita da base)
  s4 := pg_temp.mk_sale(v_org, ua, p4, o4, pr1, 30000, 0); r := pg_temp.mk_rec(v_org, ua, s4, p4, 1, 1, -5, 30000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 30000, 0);
  -- S5 P5 reativação (última compra há 300 dias) com toque pago em c1
  s5 := pg_temp.mk_sale(v_org, ua, p5, o5, pr1, 60000, 0); r := pg_temp.mk_rec(v_org, ua, s5, p5, 1, 1, -5, 60000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 60000, 0);
  -- S6 P6 venda adicional (outro produto)
  s6 := pg_temp.mk_sale(v_org, ua, p6, o6, pr2, 25000, 0); r := pg_temp.mk_rec(v_org, ua, s6, p6, 1, 1, -5, 25000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 25000, 0);
  -- S7 P7 venda cancelada (R$ 700): não conta como contratada, aparece em "cancelada"
  s7 := pg_temp.mk_sale(v_org, ua, p7, o7, pr1, 70000, 0);
  update public.sales set status = 'cancelled', cancelled_at = now() where id = s7;
  -- S8 P8 inadimplente: R$ 900 em 3 parcelas de R$ 300; só a 1ª paga, 2ª vencida, 3ª a vencer (toque pago em c2)
  s8 := pg_temp.mk_sale(v_org, ua, p8, o8, pr1, 90000, 0, 3);
  r := pg_temp.mk_rec(v_org, ua, s8, p8, 1, 3, -6, 30000, 'paid'); perform pg_temp.mk_pay(v_org, ua, r, 'payment', 30000, 0);
  perform pg_temp.mk_rec(v_org, ua, s8, p8, 2, 3, -1, 30000, 'open'); perform pg_temp.mk_rec(v_org, ua, s8, p8, 3, 3, 25, 30000, 'open');
  -- desfechos: ganhas P1, P2, P5, P8; perdida P7
  update public.opportunities set status = 'won', closed_at = now() where id in (o1, o2, o5, o8);
  update public.opportunities set status = 'lost', lost_reason_id = lr, closed_at = now() where id = o7;
  -- contratos recorrentes: P4 ativo (R$ 250/mês líquido); P7 iniciado e cancelado
  insert into public.recurring_contracts (org_id, unit_id, person_id, product_id, billing_period) values (v_org, ua, p4, pr1, 'monthly') returning id into ct;
  insert into public.recurring_contract_changes (contract_id, effective_on, change_type, gross_monthly_cents, discount_monthly_cents) values (ct, current_date - 60, 'start', 30000, 5000);
  insert into public.recurring_contracts (org_id, unit_id, person_id, product_id, billing_period) values (v_org, ua, p7, pr1, 'monthly') returning id into ct7;
  insert into public.recurring_contract_changes (contract_id, effective_on, change_type, gross_monthly_cents, discount_monthly_cents) values (ct7, current_date - 60, 'start', 20000, 0);
  insert into public.recurring_contract_changes (contract_id, effective_on, change_type, reason) values (ct7, current_date - 1, 'cancel', 'Cancelamento N93');

  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_kpis(pf, pt); jr := public.biz_revenue(pf, pt);
  reset role;

  -- ================================================== A) FUNIL: valor à mão e consulta independente
  select count(*) into i_leads from public.opportunities where org_id = v_org and (created_at at time zone 'America/Sao_Paulo')::date between pf and pt;
  select count(*) into i_conv from public.opportunities o where o.org_id = v_org and (o.created_at at time zone 'America/Sao_Paulo')::date between pf and pt and exists (select 1 from public.crm_conversations c where c.person_id = o.person_id and c.channel = 'whatsapp');
  select count(*) into i_sched from public.opportunities o where o.org_id = v_org and exists (select 1 from public.appointments a where a.opportunity_id = o.id);
  select count(*) into i_att from public.opportunities o where o.org_id = v_org and exists (select 1 from public.appointments a where a.opportunity_id = o.id and a.status = 'attended');
  select count(*) filter (where status = 'won'), count(*) filter (where status = 'lost') into i_won, i_lost from public.opportunities where org_id = v_org;
  rep := rep || pg_temp.chk(i_leads = 8 and i_conv = 5 and i_sched = 4 and i_att = 3 and i_won = 4 and i_lost = 1, 'IND-00 consulta independente do funil: 8 leads · 5 conversas · 4 agendados · 3 compareceram · 4 ganhos · 1 perdido');
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = i_leads and (j #>> '{funil,conversas,value}')::int = i_conv and (j #>> '{funil,agendamentos,value}')::int = i_sched and (j #>> '{funil,comparecimentos,value}')::int = i_att
    and (j #>> '{funil,contratos,value}')::int = i_won and (j #>> '{funil,perdidas,value}')::int = i_lost and (j #>> '{funil,qualificados,value}')::int = 4, 'IND-01 biz_kpis.funil = consulta independente (e 4 qualificados pela etapa configurada)');

  -- ================================================== B) MÍDIA E CUSTO POR ETAPA (CPL, conversa, qualificado, agendamento, comparecimento)
  select round(sum(spend) * 1000000)::bigint into i_media from public.mkt_spend_daily where org_id = v_org and resolution = 'active' and day between pf and pt;
  select coalesce(sum(amount_micros), 0) into i_msg from public.chat_message_cost where org_id = v_org;
  rep := rep || pg_temp.chk(i_media = 1000000000 and (j #>> '{custos,midia,value}')::bigint = i_media and (j #>> '{custos,mensagens,value}')::bigint = i_msg and (j #>> '{custos,monitorados,value}')::bigint = i_media + i_msg and i_msg = 100000,
    'IND-02 mídia R$ 1.000 (c1 600 + c2 400, sem somar conjunto/anúncio), mensagens R$ 0,10, custos monitorados R$ 1.000,10');
  rep := rep || pg_temp.chk(pg_temp.near((j #>> '{custo_por_etapa,cpl,value}')::numeric, i_media::numeric / i_leads, 1) and (j #>> '{custo_por_etapa,cpl,value}')::numeric = 125000000, 'IND-03 CPL = mídia ÷ leads = R$ 1.000 ÷ 8 = R$ 125,00');
  rep := rep || pg_temp.chk((j #>> '{custo_por_etapa,custo_por_conversa,value}')::numeric = 200000000 and (j #>> '{custo_por_etapa,custo_por_qualificado,value}')::numeric = 250000000 and (j #>> '{custo_por_etapa,custo_por_agendamento,value}')::numeric = 250000000
    and pg_temp.near((j #>> '{custo_por_etapa,custo_por_comparecimento,value}')::numeric, i_media::numeric / i_att, 1), 'IND-04 custo por conversa R$ 200 (÷5) · qualificado R$ 250 (÷4) · agendamento R$ 250 (÷4) · comparecimento R$ 333,33 (÷3)');

  -- ================================================== C) CLIENTES NOVOS, CAC, RECEITA, ROAS, ROI, LTV, PAYBACK
  select count(distinct s.person_id) into i_cust from public.sales s where s.org_id = v_org and s.status = 'confirmed' and (coalesce(s.sold_at, s.created_at) at time zone 'America/Sao_Paulo')::date between pf and pt
    and not exists (select 1 from public.sales x where x.org_id = v_org and x.person_id = s.person_id and x.status = 'confirmed' and coalesce(x.sold_at, x.created_at) < coalesce(s.sold_at, s.created_at));
  select coalesce(sum(s.total_cents), 0) into i_contr from public.sales s where s.org_id = v_org and s.status = 'confirmed' and (coalesce(s.sold_at, s.created_at) at time zone 'America/Sao_Paulo')::date between pf and pt;
  -- creditável com toque pago: venda do período que é aquisição (sem compra anterior) ou reativação (compra anterior há ≥ 180 dias) E a pessoa tem toque pago até a data da venda
  with v as (
    select s.id, s.person_id, coalesce(s.sold_at, s.created_at) at_, s.total_cents,
           (select max(coalesce(x.sold_at, x.created_at)) from public.sales x where x.org_id = v_org and x.person_id = s.person_id and x.id <> s.id and x.status = 'confirmed' and coalesce(x.sold_at, x.created_at) < coalesce(s.sold_at, s.created_at)) prev
      from public.sales s where s.org_id = v_org and s.status = 'confirmed' and (coalesce(s.sold_at, s.created_at) at time zone 'America/Sao_Paulo')::date between pf and pt)
  select coalesce(sum(v.total_cents), 0), coalesce(sum((select coalesce(sum(case p.kind when 'payment' then p.amount_cents else -p.amount_cents end), 0) from public.receivables rc join public.payments p on p.receivable_id = rc.id where rc.sale_id = v.id)), 0)
    into i_cred, i_recv from v
   where (v.prev is null or v.at_ - v.prev >= interval '180 days') and exists (select 1 from public.mkt_touches t where t.org_id = v_org and t.person_id = v.person_id and t.is_paid and t.touched_at <= v.at_);
  rep := rep || pg_temp.chk(i_cust = 3 and i_contr = 455000 and i_cred = 350000 and i_recv = 170000, 'IND-05 consulta independente: 3 clientes novos · contratada R$ 4.550 · creditável com toque pago R$ 3.500 · recebida líquida dela R$ 1.700');
  rep := rep || pg_temp.chk((j #>> '{aquisicao,clientes_novos,value}')::int = i_cust and (j #>> '{retorno,receita_contratada,value}')::bigint = i_contr * 10000 and (j #>> '{retorno,receita_creditavel_paga,value}')::bigint = i_cred * 10000
    and (j #>> '{retorno,receita_recebida_paga,value}')::bigint = i_recv * 10000, 'IND-06 biz_kpis = consulta independente: clientes novos, contratada, creditável paga e recebida paga');
  rep := rep || pg_temp.chk(pg_temp.near((j #>> '{aquisicao,cac_midia,value}')::numeric, i_media::numeric / i_cust, 1) and pg_temp.near((j #>> '{aquisicao,cac_monitorado,value}')::numeric, (i_media + i_msg)::numeric / i_cust, 1),
    'IND-07 CAC de mídia = R$ 1.000 ÷ 3 = R$ 333,33 e CAC monitorado = R$ 1.000,10 ÷ 3 (não divide por leads nem por vendas)');
  rep := rep || pg_temp.chk(pg_temp.near((j #>> '{retorno,roas_contratado,value}')::numeric, i_cred::numeric * 10000 / i_media, 0.0001) and (j #>> '{retorno,roas_contratado,value}')::numeric = 3.5
    and pg_temp.near((j #>> '{retorno,roas_recebido,value}')::numeric, i_recv::numeric * 10000 / i_media, 0.0001) and (j #>> '{retorno,roas_recebido,value}')::numeric = 1.7, 'IND-08 ROAS contratado = 3.500 ÷ 1.000 = 3,50 · ROAS recebido = 1.700 ÷ 1.000 = 1,70 (só mídia no denominador)');
  mon := i_media + i_msg;
  rep := rep || pg_temp.chk(pg_temp.near((j #>> '{retorno,roi,value}')::numeric, (i_recv * 10000 - mon) / mon, 0.0001) and pg_temp.near((j #>> '{retorno,receita_sobre_custos_monitorados,value}')::numeric, i_recv * 10000 / mon, 0.0001),
    'IND-09 ROI = (recebida − custos monitorados) ÷ custos monitorados ≈ 0,70 · receita sobre custos monitorados = 1.700 ÷ 1.000,10 (indicador separado do ROAS)');
  rep := rep || pg_temp.chk(pg_temp.near((j #>> '{retorno,ticket_medio,value}')::numeric, i_contr::numeric * 10000 / 6, 1), 'IND-10 ticket médio = R$ 4.550 ÷ 6 vendas');
  -- LTV realizado: recebido líquido (todas as vendas) das pessoas adquiridas no período ÷ pessoas
  select count(distinct s.person_id), coalesce(sum(case p.kind when 'payment' then p.amount_cents else -p.amount_cents end), 0) * 10000 into i_ltv_n, i_ltv
    from public.sales s left join public.receivables rc on rc.sale_id = s.id left join public.payments p on p.receivable_id = rc.id
   where s.org_id = v_org and s.status = 'confirmed' and s.person_id in (p1, p2, p8);
  rep := rep || pg_temp.chk(i_ltv_n = 3 and i_ltv = 1600000000 and pg_temp.near((j #>> '{retorno,ltv_realizado,value}')::numeric, i_ltv::numeric / i_ltv_n, 1), 'IND-11 LTV realizado = (R$ 500 + R$ 800 líquido do estorno + R$ 300) ÷ 3 = R$ 533,33; renovação/reativação/adicional de outros clientes não entram');
  rep := rep || pg_temp.chk((j #> '{retorno,payback_meses,value}') = 'null'::jsonb and j #>> '{retorno,payback_meses,state}' = 'sem_dados', 'IND-12 payback NÃO é calculado com só 3 clientes adquiridos (mínimo 10): fica "sem dados", sem inventar');
  rep := rep || pg_temp.chk((j #> '{retorno,ltv_projetado,value}') = 'null'::jsonb and j #>> '{retorno,ltv_projetado,state}' = 'dados_insuficientes', 'IND-13 LTV projetado não é inventado (2 contratos, mínimo 20)');

  -- ================================================== D) CLASSIFICAÇÃO DA RECEITA (sem dupla contagem)
  rep := rep || pg_temp.chk((jr #>> '{contratada,cents}')::bigint = 455000 and (jr #>> '{contratada,by_class,aquisicao}')::bigint = 340000 and (jr #>> '{contratada,by_class,reativacao}')::bigint = 60000
    and (jr #>> '{contratada,by_class,renovacao}')::bigint = 30000 and (jr #>> '{contratada,by_class,venda_adicional}')::bigint = 25000, 'IND-14 contratada R$ 4.550 = aquisição 3.400 + reativação 600 + renovação 300 + venda adicional 250 (cada venda em UMA classe)');
  rep := rep || pg_temp.chk((select sum(value::bigint) from jsonb_each_text(jr #> '{contratada,by_class}')) = (jr #>> '{contratada,cents}')::bigint and (jr #>> '{contratada,creditable_cents}')::bigint = 400000,
    'IND-15 a soma das classes fecha com o total (nada contado duas vezes) e só aquisição + reativação (R$ 4.000) são creditáveis; renovação e adicional são receita da base');
  rep := rep || pg_temp.chk((jr #>> '{cancelada,cents}')::bigint = 70000 and not exists (select 1 from public.sales where id = s7 and status = 'confirmed'), 'IND-16 venda cancelada (R$ 700) fica só em "cancelada": não entra na contratada nem no ROAS');
  rep := rep || pg_temp.chk((jr #>> '{recebida,gross_cents}')::bigint = 295000 and (jr #>> '{recebida,refunds_cents}')::bigint = 20000 and (jr #>> '{recebida,net_cents}')::bigint = 275000, 'IND-17 recebida do período: R$ 2.950 − estorno parcial R$ 200 = R$ 2.750 líquida (as vendas anteriores pagas há > 30 dias ficam fora)');
  rep := rep || pg_temp.chk((jr #>> '{inadimplencia,overdue_cents}')::bigint = 80000 and pg_temp.near((jr #>> '{inadimplencia,rate}')::numeric, 80000.0 / 465000, 0.0001), 'IND-18 inadimplência: vencido em aberto R$ 800 (parcela 3 de P2 + parcela 2 de P8) ÷ R$ 4.650 vencidos = 17,20%');
  rep := rep || pg_temp.chk((jr #>> '{projetada,cents}')::bigint = 80000, 'IND-19 receita projetada (parcelas a vencer): R$ 500 + R$ 300 = R$ 800');
  rep := rep || pg_temp.chk((jr #>> '{recorrente,mrr_end_cents}')::bigint = 25000 and (jr #>> '{recorrente,active_contracts}')::int = 1, 'IND-20 MRR = R$ 250 (contrato de P4 menos desconto); contrato cancelado de P7 não conta');
  rep := rep || pg_temp.chk((jr #>> '{margem_contribuicao,cents}')::bigint = 275000 - 100010 and (jr #>> '{margem_contribuicao,monitored_costs_cents}')::bigint = 100010 and (jr #>> '{margem_contribuicao,partial}')::boolean, 'IND-21 margem de contribuição = recebida líquida R$ 2.750 − custos monitorados R$ 1.000,10 = R$ 1.749,90, marcada como PARCIAL');

  -- ================================================== E) CONVERSÕES, FALTA, REAGENDAMENTO, ATENDIMENTO
  select count(*) filter (where status = 'no_show'), count(*) filter (where status in ('attended', 'no_show')) into i_noshow, i_attall from public.appointments where org_id = v_org and (lower(period) at time zone 'America/Sao_Paulo')::date between pf and pt;
  rep := rep || pg_temp.chk(i_noshow = 1 and i_attall = 4 and pg_temp.near((j #>> '{conversao,no_show,value}')::numeric, i_noshow::numeric / i_attall, 0.0001) and (j #>> '{conversao,no_show,value}')::numeric = 0.25, 'IND-22 no-show = 1 falta ÷ (3 comparecimentos + 1 falta) = 25%; o horário "reagendado" não conta como falta nem como comparecimento');
  rep := rep || pg_temp.chk((j #>> '{conversao,lead_para_contrato,value}')::numeric = 0.5 and (j #>> '{conversao,lead_para_agendamento,value}')::numeric = 0.5 and (j #>> '{conversao,agendamento_para_comparecimento,value}')::numeric = 0.75,
    'IND-23 conversões: lead→contrato 4÷8 = 50% · lead→agendamento 4÷8 = 50% · agendamento→comparecimento 3÷4 = 75% (P3 com 2 horários conta 1 vez)');
  rep := rep || pg_temp.chk((j #>> '{atendimento,primeira_resposta_horas,value}')::numeric = 2.5, 'IND-24 primeira resposta: mediana de 1h, 2h, 3h e 5h = 2,5 h');
  rep := rep || pg_temp.chk((j #> '{conversao,renovacao,value}') = 'null'::jsonb, 'IND-25 taxa de renovação sem base (nenhum pacote vencendo no período) = sem dados, não 0%');

  -- ================================================== F) ATRIBUIÇÃO: lead com duas campanhas, modelos, sem dupla contagem
  set local role authenticated; perform pg_temp.as_user(u_adm);
  jc := public.biz_drilldown('campaign', mac, pf, pt);
  rep := rep || pg_temp.chk((jc ->> 'leads_total')::int = 8 and (jc ->> 'leads_without_paid_origin')::int = 3 and (select sum((x ->> 'leads')::int) from jsonb_array_elements(jc -> 'rows') x) = 5, 'IND-26 último toque pago: P3 (c1 e c2) conta UMA vez, em c2; 5 leads pagos + 3 sem origem paga = 8 (fecha com o total)');
  rep := rep || pg_temp.chk((select (x ->> 'leads')::int from jsonb_array_elements(jc -> 'rows') x where x ->> 'name' = 'Campanha 1 N93') = 3 and (select (x ->> 'leads')::int from jsonb_array_elements(jc -> 'rows') x where x ->> 'name' = 'Campanha 2 N93') = 2
    and (select sum((x ->> 'spend_micros')::bigint) from jsonb_array_elements(jc -> 'rows') x) = i_media, 'IND-27 campanha 1 = 3 leads (P2, P5, P7), campanha 2 = 2 (P3, P8); soma do investimento das campanhas = mídia total');
  jc := public.biz_drilldown('campaign', mac, pf, pt, 'first_paid_touch');
  rep := rep || pg_temp.chk((select (x ->> 'leads')::int from jsonb_array_elements(jc -> 'rows') x where x ->> 'name' = 'Campanha 1 N93') = 4 and (select (x ->> 'leads')::int from jsonb_array_elements(jc -> 'rows') x where x ->> 'name' = 'Campanha 2 N93') = 1
    and (select sum((x ->> 'leads')::int) from jsonb_array_elements(jc -> 'rows') x) = 5, 'IND-28 primeiro toque pago: P3 passa para a campanha 1 (4 × 1) — o total pago continua 5 (o modelo muda a divisão, nunca o total)');
  j := public.biz_kpis(pf, pt, 'last_paid_touch', jsonb_build_object('campaign_id', c1));
  rep := rep || pg_temp.chk((j #>> '{custos,midia,value}')::bigint = 600000000 and (j #>> '{funil,leads,value}')::int = 3 and pg_temp.near((j #>> '{custo_por_etapa,cpl,value}')::numeric, 200000000, 1) and pg_temp.near((j #>> '{aquisicao,cac_midia,value}')::numeric, 600000000, 1)
    and pg_temp.near((j #>> '{retorno,roas_contratado,value}')::numeric, 260000.0 * 10000 / 600000000, 0.0001), 'IND-29 filtro campanha 1: mídia R$ 600 · 3 leads · CPL R$ 200 · CAC R$ 600 (1 cliente novo pago: P2) · ROAS = (2.000 + 600 reativação) ÷ 600');
  j := public.biz_kpis(pf, pt, 'last_paid_touch', jsonb_build_object('campaign_id', c2));
  rep := rep || pg_temp.chk((j #>> '{custos,midia,value}')::bigint = 400000000 and (j #>> '{funil,leads,value}')::int = 2 and (j #>> '{aquisicao,cac_midia,value}')::numeric = 400000000 and pg_temp.near((j #>> '{retorno,roas_contratado,value}')::numeric, 90000.0 * 10000 / 400000000, 0.0001),
    'IND-30 filtro campanha 2: mídia R$ 400 · 2 leads · CAC R$ 400 (P8) · ROAS contratado 900 ÷ 400 = 2,25');
  j := public.biz_kpis(pf, pt, 'last_paid_touch', jsonb_build_object('customer_type', 'retorno'));
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 3 and j #>> '{custos,midia,state}' = 'nao_aplicavel_ao_filtro' and (j #> '{custo_por_etapa,cpl,value}') = 'null'::jsonb, 'IND-31 pacientes recorrentes (P4, P5, P6): 3 leads; CPL não é rateado nem inventado ("não se aplica ao filtro")');
  j := public.biz_kpis(pf, pt, 'last_paid_touch', jsonb_build_object('customer_type', 'novo'));
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 5, 'IND-32 pacientes novos: 5 leads; novos + recorrentes = 8 (sem lead contado em dois grupos)');
  reset role;

  -- ================================================== G) ORGANIZAÇÃO B: 10 clientes novos pagos → payback, LTV/CAC, ROI, ROAS com valor exato
  insert into public.pipelines (org_id, name, kind, active) values (v_orgb, 'Funil B', 'custom', true) returning id into pipeb;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_orgb, pipeb, 'Novo', 1, 'open') returning id into stb;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_orgb, 'service', 'Plano B', 10000, true) returning id into pb;
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_orgb, 'meta', 'manual', 'act_9300000002', 'Conta B', 'BRL', 'America/Sao_Paulo', true) returning id into macb;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_orgb, macb, '130500000000003', 'manual', 'Campanha B') returning id into cb;
  insert into public.mkt_adsets (org_id, account_id, campaign_id, external_id, name) values (v_orgb, macb, cb, '130501000000003', 'Conjunto B') returning id into asb;
  insert into public.mkt_ads (org_id, account_id, campaign_id, adset_id, external_id, name) values (v_orgb, macb, cb, asb, '130502000000003', 'Anúncio B') returning id into adb;
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values (v_orgb, macb, cb, current_date - 3, 'api', 'BRL', 'America/Sao_Paulo', 500.0000);
  for k in 1..10 loop
    declare pp uuid; oo uuid; ss uuid; rr uuid;
    begin
      pp := pg_temp.mk_person(v_orgb, ub, 'Cliente B' || k); oo := pg_temp.mk_opp(v_orgb, ub, pp, pipeb, stb, 'OB' || k);
      perform pg_temp.mk_touch(v_orgb, ub, pp, 2, cb, asb, adb); perform private.mkt_attribute_opportunity(oo);
      ss := pg_temp.mk_sale(v_orgb, ub, pp, oo, pb, 10000, 0); rr := pg_temp.mk_rec(v_orgb, ub, ss, pp, 1, 1, -1, 10000, 'paid'); perform pg_temp.mk_pay(v_orgb, ub, rr, 'payment', 10000, 0);
    end;
  end loop;
  set local role authenticated; perform pg_temp.as_user(u_admb);
  j := public.biz_kpis(pf, pt); jr := public.biz_revenue(pf, pt);
  reset role;
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int = 10 and (j #>> '{aquisicao,clientes_novos,value}')::int = 10 and (j #>> '{aquisicao,cac_midia,value}')::numeric = 50000000 and (j #>> '{custo_por_etapa,cpl,value}')::numeric = 50000000,
    'IND-33 organização B (R$ 500 de mídia, 10 clientes de R$ 100): CPL R$ 50 e CAC R$ 50');
  rep := rep || pg_temp.chk((j #>> '{retorno,roas_contratado,value}')::numeric = 2.0 and (j #>> '{retorno,roas_recebido,value}')::numeric = 2.0 and (j #>> '{retorno,roi,value}')::numeric = 1.0, 'IND-34 ROAS 1.000 ÷ 500 = 2,0 (contratado e recebido) · ROI = (1.000 − 500) ÷ 500 = 1,0 (100%)');
  rep := rep || pg_temp.chk((j #>> '{retorno,ltv_realizado,value}')::numeric = 100000000 and (j #>> '{retorno,ltv_cac,value}')::numeric = 2.0, 'IND-35 LTV realizado R$ 100 · LTV ÷ CAC = 100 ÷ 50 = 2,0');
  rep := rep || pg_temp.chk((j #>> '{retorno,payback_meses,value}')::numeric = 0.5 and j #>> '{retorno,payback_meses,state}' = 'ok', 'IND-36 payback = CAC R$ 50 ÷ (LTV R$ 100 por mês) = 0,5 mês, com 10 clientes (mínimo atingido)');
  rep := rep || pg_temp.chk((jr #>> '{margem_contribuicao,cents}')::bigint = 100000 - 50000 and (jr #>> '{recebida,net_cents}')::bigint = 100000, 'IND-37 margem de contribuição da B = R$ 1.000 − R$ 500 = R$ 500 (e a org A não aparece aqui: isolamento)');
  rep := rep || pg_temp.chk((j #>> '{funil,leads,value}')::int <> 8, 'IND-38 isolamento: a organização B não enxerga os 8 leads da A');

  -- ================================================== H) repetibilidade e somente leitura
  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_kpis(pf, pt); jc := public.biz_kpis(pf, pt);
  reset role;
  rep := rep || pg_temp.chk(j = jc, 'IND-39 repetível: duas leituras seguidas dão exatamente o mesmo resultado (funções só de leitura)');
  rep := rep || pg_temp.chk((select count(*) from public.sales where org_id = v_org) = 10 and (select count(*) from public.payments where org_id = v_org) = 11, 'IND-40 as consultas não alteraram vendas (10) nem pagamentos (11) da organização A');

  raise exception 'RELATORIO_N93%', rep;
end $$;
