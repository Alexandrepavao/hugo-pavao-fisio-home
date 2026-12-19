-- NOVO — N81: Sprint 03.0 AUDITORIA DE DADOS E IDENTIDADE. Organização fictícia (transação desfeita): conta ligações, telefone repetido, vendas atribuídas ou não,
-- recebido líquido, isolamento por organização, só administrador, nada de dado pessoal na resposta.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; u_adm uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); rep text := ''; j jsonb; j2 jsonb; er text;
  p1 uuid; p2 uuid; p3 uuid; pipe uuid; st_new uuid; st_won uuid; o1 uuid; o2 uuid; o3 uuid; s1 uuid; s2 uuid; s3 uuid; rc uuid; pr uuid;
begin
  insert into public.organizations (name, slug) values ('Org N81', 'n81-org') returning id into v_org;
  insert into public.organizations (name, slug) values ('Org N81 outra', 'n81-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N81', 'n81-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_adm,'authenticated','authenticated','a@n81.local'),(u_ops,'authenticated','authenticated','o@n81.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_adm, v_org, null, 'Gestor N81'),(u_ops, v_org, null, 'Comercial N81');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_adm, 'manager', null),(v_org, u_ops, 'sales', ua);
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana Auditoria N81') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno Auditoria N81') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Carla Auditoria N81') returning id into p3;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988810001', true),(v_org, p2, 'phone', '+5511988810001', true),(v_org, p3, 'phone', '+5511988810003', true),(v_org, p1, 'email', 'ana@n81.local', false);
  insert into public.pipelines (org_id, name, kind) values (v_org, 'Funil N81', 'custom') returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo', 1, 'open') returning id into st_new;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Ganha', 2, 'won') returning id into st_won;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, source, campaign) values (v_org, ua, p1, pipe, st_new, 'Opp 1 N81', 'Instagram', 'Joelho') returning id into o1;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title) values (v_org, ua, p2, pipe, st_new, 'Opp 2 N81') returning id into o2;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, source) values (v_org, ua, p3, pipe, st_new, 'Opp 3 N81', 'Indicação') returning id into o3;
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (v_org, ua, p1, o1, 'whatsapp'),(v_org, ua, p2, null, 'whatsapp');
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due) values (v_org, ua, p1, o1, 'confirmed', 100000, 100000, 1, current_date) returning id into s1;
  insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due) values (v_org, ua, p3, o3, 'confirmed', 40000, 40000, 1, current_date) returning id into s2;
  insert into public.sales (org_id, unit_id, person_id, status, subtotal_cents, total_cents, installments, first_due) values (v_org, ua, p2, 'confirmed', 25000, 25000, 1, current_date) returning id into s3;
  insert into public.mkt_sale_attributions (sale_id, org_id, unit_id, person_id, opportunity_id, link_basis, outcome, touch_id, customer_type, sold_at) values
    (s1, v_org, ua, p1, o1, 'sale_opportunity', 'attributed', null, 'new', now()), (s2, v_org, ua, p3, o3, 'sale_opportunity', 'organic', null, 'new', now()), (s3, v_org, ua, p2, null, 'none', 'no_opportunity', null, 'repeat', now())
    on conflict (sale_id) do update set outcome = excluded.outcome, customer_type = excluded.customer_type, link_basis = excluded.link_basis, opportunity_id = excluded.opportunity_id;   -- a rotina já calcula na venda; aqui fixamos os 3 casos
  insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status) values (v_org, ua, s1, p1, 1, 1, current_date - 10, date_trunc('month', current_date)::date, 100000, 'open') returning id into rc;
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, ua, rc, 'payment', 60000, now(), 'n81-p1') returning id into pr;
  insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key, refund_of) values (v_org, ua, rc, 'refund', 10000, now(), 'n81-r1', pr);
  insert into public.people (org_id, unit_id, full_name) values (v_org2, null, 'Pessoa de outra organização') on conflict do nothing;

  set local role authenticated; perform pg_temp.as_user(u_adm);
  j := public.biz_identity_audit();
  reset role;
  rep := rep || pg_temp.chk((j #>> '{pessoas,ativas}')::int = 3 and (j #>> '{pessoas,com_telefone_normalizado}')::int = 3 and (j #>> '{pessoas,com_email}')::int = 1, 'AUD-01 pessoas: 3 ativas, 3 com telefone, 1 com e-mail (outra organização não entra)');
  rep := rep || pg_temp.chk((j #>> '{pessoas,telefones_repetidos_entre_pessoas}')::int = 1 and (j #>> '{pessoas,pessoas_em_telefone_repetido}')::int = 2, 'AUD-02 o mesmo telefone em 2 pessoas é detectado (1 telefone, 2 pessoas)');
  rep := rep || pg_temp.chk((j #>> '{conversas_whatsapp,total}')::int = 2 and (j #>> '{conversas_whatsapp,com_pessoa}')::int = 2 and (j #>> '{conversas_whatsapp,com_oportunidade}')::int = 1 and (j #>> '{conversas_whatsapp,com_origem_de_anuncio}')::int = 0, 'AUD-03 conversas: 2, ambas com pessoa, 1 com oportunidade, nenhuma com origem de anúncio (ainda não capturada)');
  rep := rep || pg_temp.chk((j #>> '{oportunidades,total}')::int = 3 and (j #>> '{oportunidades,com_origem_texto}')::int = 2 and (j #>> '{oportunidades,com_campanha_texto}')::int = 1 and (j #>> '{oportunidades,com_atribuicao_calculada}')::int + (j #>> '{oportunidades,sem_atribuicao_calculada}')::int = 3, 'AUD-04 oportunidades: 3, 2 com origem em texto, 1 com campanha em texto; com + sem atribuição calculada = total');
  rep := rep || pg_temp.chk((j #>> '{vendas,confirmadas}')::int = 3 and (j #>> '{vendas,valor_total_cents}')::bigint = 165000 and (j #>> '{vendas,com_oportunidade}')::int = 2, 'AUD-05 vendas: 3 confirmadas, R$ 1.650,00, 2 ligadas a oportunidade');
  rep := rep || pg_temp.chk((j #>> '{vendas,valor_atribuido_a_anuncio_pago_cents}')::bigint = 100000 and (j #>> '{vendas,valor_organico_cents}')::bigint = 40000 and (j #>> '{vendas,valor_sem_oportunidade_cents}')::bigint = 25000, 'AUD-06 receita por situação: anúncio R$ 1.000, orgânica R$ 400, sem oportunidade R$ 250 (soma = total)');
  rep := rep || pg_temp.chk((j #>> '{vendas,novas}')::int = 2 and (j #>> '{vendas,recorrentes}')::int = 1, 'AUD-07 cliente novo × recorrente contado');
  rep := rep || pg_temp.chk((j #>> '{recebimento,recebido_liquido_cents}')::bigint = 50000 and (j #>> '{recebimento,estornos_cents}')::bigint = 10000 and (j #>> '{recebimento,vencidas_cents}')::bigint = 100000, 'AUD-08 recebido líquido = pagamentos − estornos (R$ 500); vencidas R$ 1.000 (a parcela segue aberta)');
  rep := rep || pg_temp.chk(not (j::text ilike '%auditoria n81%') and not (j::text ilike '%ana@n81%') and not (j::text ilike '%5511988810001%'), 'AUD-09 a resposta não traz nome, e-mail nem telefone (só números)');
  set local role authenticated; perform pg_temp.as_user(u_ops);
  er := pg_temp.err('select public.biz_identity_audit()');
  reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'AUD-10 quem não é administrador não executa a auditoria');
  set local role anon; er := pg_temp.err('select public.biz_identity_audit()'); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'AUD-10 nem o papel anônimo');
  rep := rep || pg_temp.chk(pg_temp.err('select private.biz_identity_audit(''' || v_org || ''')') is null, 'AUD-11 (controle) a função interna existe para o servidor');
  set local role authenticated; perform pg_temp.as_user(u_adm); er := pg_temp.err('select private.biz_identity_audit(''' || v_org || ''')'); reset role;
  rep := rep || pg_temp.chk(er like '42501%', 'AUD-11 mas o usuário autenticado não chama a interna diretamente');
  j2 := private.biz_identity_audit(v_org2);
  rep := rep || pg_temp.chk((j2 #>> '{pessoas,ativas}')::int = 1 and (j2 #>> '{vendas,confirmadas}')::int = 0 and (j2 #>> '{oportunidades,total}')::int = 0, 'AUD-12 isolamento: a outra organização só vê o que é dela');
  raise exception 'RELATORIO_N81%', rep;
end $$;
