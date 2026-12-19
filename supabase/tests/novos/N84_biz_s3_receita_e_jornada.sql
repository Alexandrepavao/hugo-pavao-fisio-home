-- NOVO — N84: Sprint 03.3 RECEITA E JORNADA: classificação (aquisição/reativação/remarketing/renovação/venda adicional), receitas em visões separadas,
-- recorrente por contrato explícito, inadimplência, jornada sem dado clínico, só administrador, isolamento. Organização fictícia (transação desfeita).
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.sale(p_org uuid, p_unit uuid, p_person uuid, p_opp uuid, p_prod uuid, p_cents bigint, p_days_ago int, p_due_days int default null) returns uuid language plpgsql as $$
declare s uuid;
begin
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due)
    values (p_org, p_unit, p_person, p_opp, 'pending', p_cents, p_cents, 1, current_date + coalesce(p_due_days, -p_days_ago)) returning id into s;
  insert into public.sale_items (org_id, sale_id, product_id, description, qty, unit_price_cents, discount_cents) values (p_org, s, p_prod, 'Item', 1, p_cents, 0);
  update public.sales set status = 'confirmed' where id = s;                                                           -- gera parcela e contrato pelas regras reais
  update public.sales set sold_at = now() - make_interval(days => p_days_ago) where id = s;
  return s;
end $$;

do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); rep text := ''; j jsonb; er text; pipe uuid; st uuid; pa uuid; pb uuid; pr1 uuid; pr2 uuid; o_a uuid; o_b uuid;
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid; s6 uuid; rc1 uuid; rc2 uuid; rc3 uuid; pay1 uuid; mac uuid; camp uuid; tt uuid; ct uuid; conv uuid; jr jsonb; kinds text; svc uuid; prof uuid;
begin
  insert into public.organizations (name, slug) values ('Org N84', 'n84-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N84 outra', 'n84-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N84', 'n84-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n84.local'),(u_ops,'authenticated','authenticated','o@n84.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N84'),(u_ops, v_org, null, 'Comercial N84');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua);
  insert into public.chat_billing_account (org_id) values (v_org) on conflict do nothing;
  insert into public.pipelines (org_id, name, kind, active) values (v_org, 'Funil N84', 'custom', true) returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto 1 N84', 10000, true) returning id into pr1;
  insert into public.products (org_id, kind, name, price_cents, active) values (v_org, 'service', 'Produto 2 N84', 20000, true) returning id into pr2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N84') returning id into pa;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N84') returning id into pb;

  -- ===== REV-00 sem nenhuma venda/pagamento/contrato: nada de zero inventado
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_revenue(current_date - 30, current_date); reset role;
  rep := rep || pg_temp.chk(not (j ->> 'has_data')::boolean and (j #> '{contratada,cents}') = 'null'::jsonb and (j #> '{recebida,net_cents}') = 'null'::jsonb and (j #> '{recorrente,mrr_end_cents}') = 'null'::jsonb,
    'REV-00 organização sem vendas, pagamentos nem contratos: todos os valores NULOS ("sem dados"), nunca zero');

  -- ===== vendas: Ana (aquisição → renovação → venda adicional → reativação) e Bruno (aquisição → remarketing)
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, pa, pipe, st, 'Opp Ana', now() - interval '410 days') returning id into o_a;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, created_at) values (v_org, ua, pb, pipe, st, 'Opp Bruno', now() - interval '210 days') returning id into o_b;
  s1 := pg_temp.sale(v_org, ua, pa, o_a, pr1, 10000, 400);
  s2 := pg_temp.sale(v_org, ua, pa, null, pr1, 10000, 300);
  s3 := pg_temp.sale(v_org, ua, pa, null, pr2, 20000, 250);
  s4 := pg_temp.sale(v_org, ua, pa, null, pr1, 10000, 20);
  s5 := pg_temp.sale(v_org, ua, pb, o_b, pr1, 10000, 100);
  insert into public.mkt_ad_accounts (org_id, platform, origin, external_id, name, currency, timezone, selected) values (v_org, 'meta', 'manual', 'act_8400000001', 'Conta N84', 'BRL', 'America/Sao_Paulo', true) returning id into mac;
  insert into public.mkt_campaigns (org_id, account_id, external_id, origin, name) values (v_org, mac, '120400000000001', 'manual', 'Campanha Retorno N84') returning id into camp;
  insert into public.mkt_touches (org_id, unit_id, person_id, opportunity_id, touched_at, kind, source_ref, record_id, platform, is_paid, paid_basis, campaign_id) values (v_org, ua, pb, null, now() - interval '8 days', 'form', 'form:n84', gen_random_uuid(), 'meta', true, 'medium', camp) returning id into tt;
  s6 := pg_temp.sale(v_org, ua, pb, null, pr1, 10000, 5, 20);
  insert into public.mkt_sale_attributions (sale_id, org_id, unit_id, person_id, opportunity_id, link_basis, outcome, touch_id, customer_type, sold_at) values (s6, v_org, ua, pb, o_b, 'person_latest_opportunity', 'attributed', tt, 'repeat', now() - interval '5 days')
    on conflict (sale_id) do update set outcome = 'attributed', touch_id = tt, customer_type = 'repeat';
  rep := rep || pg_temp.chk(private.biz_sale_class(s1) = 'aquisicao' and private.biz_sale_class(s5) = 'aquisicao', 'REV-01 primeira venda de cada pessoa = aquisição');
  rep := rep || pg_temp.chk(private.biz_sale_class(s2) = 'renovacao', 'REV-02 mesmo produto, dentro da janela = renovação');
  rep := rep || pg_temp.chk(private.biz_sale_class(s3) = 'venda_adicional', 'REV-03 produto diferente = venda adicional');
  rep := rep || pg_temp.chk(private.biz_sale_class(s4) = 'reativacao', 'REV-04 cliente parado há ≥ 180 dias que volta a comprar = reativação');
  rep := rep || pg_temp.chk(private.biz_sale_class(s6) = 'remarketing', 'REV-05 cliente que compra de novo depois de ser alcançado por campanha paga posterior à 1ª compra = remarketing');
  rep := rep || pg_temp.chk(private.biz_sale_class(gen_random_uuid()) is null and (select private.biz_sale_class(s1)) is not null, 'REV-05 venda inexistente → nulo');
  rep := rep || pg_temp.chk(private.biz_class_creditable('aquisicao') and private.biz_class_creditable('reativacao') and private.biz_class_creditable('remarketing') and not private.biz_class_creditable('renovacao') and not private.biz_class_creditable('venda_adicional'),
    'REV-06 só aquisição, reativação e remarketing podem ser creditadas a campanha (renovação e venda adicional = receita da base)');

  -- ===== parcelas, pagamentos, estorno e inadimplência
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s4, pa, 1, 1, current_date - 15, date_trunc('month', current_date - 15)::date, 10000, 'partial') returning id into rc1;
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s6, pb, 1, 1, current_date + 20, date_trunc('month', current_date + 20)::date, 10000, 'open') returning id into rc2;
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s5, pb, 1, 1, current_date - 100, date_trunc('month', current_date - 100)::date, 10000, 'paid') returning id into rc3;
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values
    (v_org, ua, s1, pa, 1, 1, current_date - 399, date_trunc('month', current_date - 399)::date, 10000, 'paid'), (v_org, ua, s2, pa, 1, 1, current_date - 299, date_trunc('month', current_date - 299)::date, 10000, 'paid'),
    (v_org, ua, s3, pa, 1, 1, current_date - 249, date_trunc('month', current_date - 249)::date, 20000, 'paid');
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc1, 'payment', 4000, now() - interval '10 days', 'n84-p1') returning id into pay1;
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key, refund_of) values (v_org, ua, rc1, 'refund', 500, now() - interval '9 days', 'n84-r1', pay1);
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc3, 'payment', 10000, now() - interval '99 days', 'n84-p3');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_revenue(current_date - 30, current_date); reset role;
  rep := rep || pg_temp.chk((j #>> '{contratada,cents}')::bigint = 10000 + 10000, 'REV-07 contratada no período (30 dias) = vendas confirmadas nos últimos 30 dias (R$ 100 + R$ 100)');
  rep := rep || pg_temp.chk((j #>> '{contratada,by_class,reativacao}')::bigint = 10000 and (j #>> '{contratada,by_class,remarketing}')::bigint = 10000 and (j #>> '{contratada,creditable_cents}')::bigint = 20000, 'REV-07 por classe: reativação R$ 100 e remarketing R$ 100, ambas creditáveis');
  rep := rep || pg_temp.chk((j #>> '{recebida,gross_cents}')::bigint = 4000 and (j #>> '{recebida,refunds_cents}')::bigint = 500 and (j #>> '{recebida,net_cents}')::bigint = 3500, 'REV-08 recebida: R$ 40 pagos − R$ 5 estornados = R$ 35 (o pagamento de 99 dias atrás fica fora do período)');
  rep := rep || pg_temp.chk((j #>> '{estornos,cents}')::bigint = 500, 'REV-08 estornos mostrados à parte');
  rep := rep || pg_temp.chk((j #>> '{contratada,cents}')::bigint <> (j #>> '{recebida,net_cents}')::bigint and j #>> '{contratada,definition}' like '%NÃO é dinheiro recebido%', 'REV-09 contratada e recebida são medidas distintas (e dizem o que são)');
  rep := rep || pg_temp.chk((j #>> '{projetada,cents}')::bigint = 10000, 'REV-10 projetada = parcelas a vencer em aberto (R$ 100)');
  rep := rep || pg_temp.chk((j #>> '{inadimplencia,overdue_cents}')::bigint = 10000 - (4000 - 500) and (j #>> '{inadimplencia,rate}')::numeric = round(6500::numeric / 60000, 4), 'REV-11 inadimplência: parcela vencida R$ 100 − R$ 35 já pago líquido = R$ 65 em atraso; taxa = 65 ÷ R$ 600 (todas as parcelas já vencidas)');
  rep := rep || pg_temp.chk((j #>> '{competencia,cents}')::bigint >= 10000, 'REV-12 competência lê o mês da parcela, pagas ou não');

  -- ===== recorrente por contrato explícito
  insert into public.recurring_contracts (org_id, unit_id, person_id, product_id, billing_period) values (v_org, ua, pa, pr1, 'monthly') returning id into ct;
  insert into public.recurring_contract_changes (contract_id, effective_on, change_type, gross_monthly_cents, discount_monthly_cents) values (ct, current_date - 60, 'start', 30000, 5000);
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_revenue(current_date - 30, current_date); reset role;
  rep := rep || pg_temp.chk((j #>> '{recorrente,mrr_end_cents}')::bigint = 25000 and (j #>> '{recorrente,arr_cents}')::bigint = 300000 and (j #>> '{recorrente,mrr_start_cents}')::bigint = 25000 and (j #>> '{recorrente,active_contracts}')::int = 1, 'REV-13 MRR = valor mensal líquido (R$ 300 − R$ 50 = R$ 250); ARR = 12 × MRR');
  insert into public.recurring_contract_changes (contract_id, effective_on, change_type, reason) values (ct, current_date - 1, 'cancel', 'Teste de cancelamento N84');
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_revenue(current_date - 30, current_date); reset role;
  rep := rep || pg_temp.chk((j #>> '{recorrente,mrr_end_cents}')::bigint = 0 and (j #>> '{recorrente,mrr_start_cents}')::bigint = 25000, 'REV-13 contrato cancelado sai do MRR final (e continua no inicial)');

  -- ===== margem de contribuição (parcial)
  insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend) values (v_org, mac, camp, current_date - 3, 'api', 'BRL', 'America/Sao_Paulo', 10.0000);
  set local role authenticated; perform pg_temp.as_user(u_adm); j := public.biz_revenue(current_date - 30, current_date); reset role;
  rep := rep || pg_temp.chk((j #>> '{margem_contribuicao,cents}')::bigint = 3500 - 1000 and (j #>> '{margem_contribuicao,monitored_costs_cents}')::bigint = 1000 and (j #>> '{margem_contribuicao,partial}')::boolean, 'REV-14 margem = recebida líquida (R$ 35) − custos monitorados (R$ 10) = R$ 25, e marcada como PARCIAL (IA e outros custos não monitorados)');

  -- ===== jornada
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, pb, o_b, 'whatsapp') returning id into conv;
  update public.opportunities set first_response_at = created_at + interval '2 hours', owner_user_id = u_ops where id = o_b;
  insert into public.services (org_id, name, duration_min, price_cents) values (v_org, 'Serviço N84', 60, 10000) returning id into svc;
  insert into public.professionals (org_id, user_id, display_name) values (v_org, u_ops, 'Fisio N84') returning id into prof;
  insert into public.appointments (org_id, unit_id, professional_id, person_id, service_id, opportunity_id, period, status) values (v_org, ua, prof, pb, svc, o_b, tstzrange(now() - interval '195 days', now() - interval '195 days' + interval '1 hour'), 'attended');
  set local role authenticated; perform pg_temp.as_user(u_adm); jr := public.biz_journey(pb); reset role;
  select string_agg(distinct e ->> 'kind', ',') into kinds from jsonb_array_elements(jr -> 'events') e;
  rep := rep || pg_temp.chk(kinds like '%toque_pago%' and kinds like '%entrada_whatsapp%' and kinds like '%oportunidade%' and kinds like '%primeira_resposta%' and kinds like '%agendamento%' and kinds like '%comparecimento%' and kinds like '%venda%' and kinds like '%pagamento%' and kinds like '%proposta%',
    'JOR-01 a linha do tempo reúne toque pago, entrada no WhatsApp, oportunidade, primeira resposta, agendamento, comparecimento, proposta, venda e pagamento');
  rep := rep || pg_temp.chk((select bool_and((x ->> 'at') >= lag_at) from (select e as x, lag(e ->> 'at', 1, '0000') over (order by ord) lag_at from jsonb_array_elements(jr -> 'events') with ordinality t(e, ord)) q), 'JOR-02 eventos em ordem cronológica');
  rep := rep || pg_temp.chk((jr #>> '{metrics,first_response_hours}')::numeric = 2 and (jr #>> '{metrics,owners}') like '%Comercial N84%', 'JOR-03 tempo até a primeira resposta (2 h) e responsável por etapa');
  rep := rep || pg_temp.chk((jr #>> '{metrics,first_attendance_days}')::numeric = 15 and (jr #>> '{metrics,first_payment_days}') is not null, 'JOR-03 tempo até o primeiro atendimento (15 dias) e até o primeiro pagamento');
  rep := rep || pg_temp.chk(jsonb_array_length(jr #> '{metrics,origin_history}') = 1 and (jr #>> '{metrics,origin_history,0,campanha}') = 'Campanha Retorno N84', 'JOR-04 histórico de origem (toques) com a campanha');
  rep := rep || pg_temp.chk((jr #>> '{metrics,revenue,contracted_cents}')::bigint = 20000 and (jr #>> '{metrics,revenue,received_net_cents}')::bigint = 10000, 'JOR-05 receita da pessoa: contratada R$ 200; recebida líquida R$ 100 (medidas separadas)');
  rep := rep || pg_temp.chk(not (jr::text ilike '%clínica secreta%') and jr ->> 'privacy' like 'Sem dados clínicos%' and not (jr::text ilike '%notes%'), 'JOR-06 nenhum dado clínico na resposta');
  set local role authenticated; perform pg_temp.as_user(u_ops); er := pg_temp.err(format('select public.biz_journey(%L)', pb)); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'SEG-01 quem não é administrador não vê a jornada');
  set local role authenticated; perform pg_temp.as_user(u_ops); er := pg_temp.err('select public.biz_revenue(current_date - 5, current_date)'); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'SEG-01 nem a receita');
  set local role authenticated; perform pg_temp.as_user(u_adm); er := pg_temp.err(format('select public.biz_journey(%L)', (select id from public.people where org_id <> v_org limit 1))); reset role;
  rep := rep || pg_temp.chk(er like '%não encontrada%', 'SEG-02 pessoa de outra organização: "não encontrada" (isolamento)');
  set local role authenticated; perform pg_temp.as_user(u_adm); er := pg_temp.err('select public.biz_revenue(current_date, current_date - 1)'); reset role;
  rep := rep || pg_temp.chk(er is not null, 'SEG-03 período invertido é recusado');
  raise exception 'RELATORIO_N84%', rep;
end $$;
