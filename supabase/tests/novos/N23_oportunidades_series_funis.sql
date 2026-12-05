-- NOVO — N23: HP Oportunidades — séries, funis e pontos de atenção dos indicadores (migration 165). Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
do $$
declare
  rep text := ''; v_org uuid; j jsonb; pk uuid; v_o1 uuid; v_o2 uuid; v_o3 uuid; d1 uuid; d2 uuid; d3 uuid; n int; s jsonb;
  u_mgr uuid := gen_random_uuid(); u_a uuid := gen_random_uuid(); u_b uuid := gen_random_uuid(); pe_a uuid; pe_b uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_mgr, 'authenticated', 'authenticated', 'mgr@n23.local', now()), (u_a, 'authenticated', 'authenticated', 'a@n23.local', now()), (u_b, 'authenticated', 'authenticated', 'b@n23.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Parceiro A N23'), (v_org, 'Parceiro B N23');
  select id into pe_a from public.people where full_name = 'Parceiro A N23' and org_id = v_org order by created_at desc limit 1; select id into pe_b from public.people where full_name = 'Parceiro B N23' and org_id = v_org order by created_at desc limit 1;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'G'), (u_a, v_org, pe_a, 'A'), (u_b, v_org, pe_b, 'B');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null), (v_org, u_a, 'partner', null), (v_org, u_b, 'partner', null);
  insert into public.partner_profiles (person_id, org_id, status, approved_at) values (pe_a, v_org, 'active', now()), (pe_b, v_org, 'active', now());
  update public.marketplace_settings set module_enabled = true, sandbox_payments_enabled = true where org_id = v_org;
  select id into pk from public.credit_packages where org_id = v_org and code = 'p500';
  insert into public.marketplace_enablements (org_id, person_id, status, council_number, council_uf, areas, service_cities, modalities, submitted_at, decided_at) values
    (v_org, pe_a, 'approved', '1', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now(), now()), (v_org, pe_b, 'approved', '2', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now(), now());

  set local role authenticated; perform pg_temp.as_user(u_mgr);
  for n in 1..3 loop
    v_o1 := public.mkt_opp_save(null, format('{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","cost_tier_code":"basic","max_buyers":2,"contact_name":"N23 %s","phone":"3195550000%s","is_demo":true}', n, n)::jsonb);
    perform public.mkt_opp_authorization_record(v_o1, 'Demo', 'form', 'n23-' || n, true, 3, null); perform public.mkt_opp_set_status(v_o1, 'in_review'); perform public.mkt_opp_set_status(v_o1, 'approved', 'ok'); perform public.mkt_opp_set_status(v_o1, 'published');
    if n = 1 then v_o2 := v_o1; elsif n = 2 then v_o3 := v_o1; end if;
    if n = 3 then j := to_jsonb(v_o1); end if;
  end loop;
  -- A recarrega e adquire 3 contatos; B adquire 1 (mesma oportunidade 1, esgotando-a: limite 2)
  perform pg_temp.as_user(u_a);
  perform public.credit_sandbox_pay((public.credit_order_create(pk, 'n23-a-1') ->> 'order_id')::uuid);
  perform public.mkt_opp_unlock(v_o2, 'n23-a-u1'); perform public.mkt_opp_unlock(v_o3, 'n23-a-u2'); perform public.mkt_opp_unlock((j #>> '{}')::uuid, 'n23-a-u3');
  select deal_id into d1 from jsonb_to_recordset(public.mkt_my_deals()) as x(deal_id uuid, opportunity_id uuid) where opportunity_id = v_o2;
  select deal_id into d2 from jsonb_to_recordset(public.mkt_my_deals()) as x(deal_id uuid, opportunity_id uuid) where opportunity_id = v_o3;
  select deal_id into d3 from jsonb_to_recordset(public.mkt_my_deals()) as x(deal_id uuid, opportunity_id uuid) where opportunity_id = (j #>> '{}')::uuid;
  perform public.mkt_deal_move(d1, 'conversation'); perform public.mkt_deal_move(d1, 'eval_scheduled'); perform public.mkt_deal_move(d1, 'converted', '{"value_cents":120000}');
  perform public.mkt_deal_move(d2, 'attempt'); perform public.mkt_deal_move(d2, 'lost', '{"lost_reason":"sem interesse"}');
  perform public.mkt_deal_task_set(d3, 'Ligar de novo', now() - interval '1 hour');
  perform pg_temp.as_user(u_b);
  perform public.credit_sandbox_pay((public.credit_order_create(pk, 'n23-b-1') ->> 'order_id')::uuid);
  perform public.mkt_opp_unlock(v_o2, 'n23-b-u1');

  -- ---------------- parceiro A: funil do CRM (coorte), atenção e série
  perform pg_temp.as_user(u_a);
  j := public.mkt_kpis_partner_overview(current_date - 7, current_date, 'sandbox');
  select jsonb_object_agg(x ->> 'key', (x ->> 'count')::int) into s from jsonb_array_elements(j -> 'funnel') x;
  rep := rep || pg_temp.chk((s ->> 'acquired')::int = 3 and (s ->> 'attempt')::int = 2 and (s ->> 'conversation')::int = 1 and (s ->> 'eval_scheduled')::int = 1 and (s ->> 'converted')::int = 1 and (s ->> 'proposal')::int = 1,
    'funil do CRM (3 contatos): chegaram a tentativa=2, conversa=1, avaliação agendada=1, convertido=1; "perdido" depois de tentativa NÃO conta como avanço');
  rep := rep || pg_temp.chk(not exists (select 1 from jsonb_array_elements(j -> 'funnel') x where x ->> 'key' = 'lost'), 'o funil não inclui a etapa "perdido"');
  rep := rep || pg_temp.chk((select bool_and(c <= p) from (select (x ->> 'count')::int c, coalesce(lag((x ->> 'count')::int) over (order by (x ->> 'position')::int), (x ->> 'count')::int) p from jsonb_array_elements(j -> 'funnel') x) t), 'o funil nunca cresce de uma etapa para a seguinte');
  rep := rep || pg_temp.chk((j -> 'attention' ->> 'tasks_overdue')::int = 1 and (j -> 'attention' ->> 'orders_pending')::int = 0 and j -> 'attention' -> 'next_task' ->> 'task' = 'Ligar de novo', 'atenção: 1 tarefa atrasada, nenhum pagamento pendente, próxima tarefa identificada');
  s := public.mkt_kpis_partner_series(current_date - 7, current_date, 'sandbox', 'day');
  rep := rep || pg_temp.chk(jsonb_array_length(s) = 8 and (select sum((x ->> 'acquisitions')::int) from jsonb_array_elements(s) x) = 3 and (select sum((x ->> 'credits_consumed')::int) from jsonb_array_elements(s) x) = 450 and (select sum((x ->> 'credits_recharged')::int) from jsonb_array_elements(s) x) = 500, 'série diária do parceiro: 8 pontos; 3 aquisições, 450 créditos consumidos, 500 recarregados (soma da série = totais)');
  perform pg_temp.as_user(u_b);
  rep := rep || pg_temp.chk((select sum((x ->> 'acquisitions')::int) from jsonb_array_elements(public.mkt_kpis_partner_series(current_date - 7, current_date, 'sandbox', 'week')) x) = 1, 'o outro parceiro só enxerga a PRÓPRIA série (1 aquisição)');
  rep := rep || pg_temp.chk((select sum((x ->> 'acquisitions')::int) from jsonb_array_elements(public.mkt_kpis_partner_series(current_date - 7, current_date, 'real', 'week')) x) = 0 and (public.mkt_kpis_partner_overview(current_date - 7, current_date, 'real') -> 'funnel' -> 0 ->> 'count')::int = 0, 'modo REAL não lê as simulações (série e funil vazios)');
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_kpis_series(current_date - 7, current_date, ''sandbox'', ''day'')') like '%sem permissão%' and pg_temp.err('select public.mkt_kpis_funnel(current_date - 7, current_date, ''sandbox'')') like '%sem permissão%', 'comprador não lê série nem funil da administração');
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_kpis_partner_series(current_date - 7, current_date, ''sandbox'', ''hora'')') like '%parâmetro inválido%' and pg_temp.err('select public.mkt_kpis_partner_series(current_date, current_date - 1, ''sandbox'', ''day'')') like '%período inválido%', 'parâmetros inválidos (intervalo, período) são recusados');

  -- ---------------- administração
  perform pg_temp.as_user(u_mgr);
  s := public.mkt_kpis_series(current_date - 7, current_date, 'sandbox', 'day');
  rep := rep || pg_temp.chk(jsonb_array_length(s) = 8 and (select sum((x ->> 'acquisitions')::int) from jsonb_array_elements(s) x) >= 4 and (select sum((x ->> 'revenue_cents')::bigint) from jsonb_array_elements(s) x) >= 80000, 'série diária da administração: 8 pontos; receita simulada ≥ R$ 800 e ≥ 4 aquisições');
  j := public.mkt_kpis_series(current_date - 90, current_date, 'sandbox', 'week');
  rep := rep || pg_temp.chk((select sum((x ->> 'revenue_cents')::bigint) from jsonb_array_elements(j) x) = (public.mkt_kpis_admin(current_date - 90, current_date, 'sandbox') -> 'revenue_received' ->> 'cents')::bigint, 'a soma da série semanal é IGUAL à receita do indicador (sem perder nem duplicar pontos nas bordas)');
  j := public.mkt_kpis_funnel(current_date - 7, current_date, 'sandbox');
  rep := rep || pg_temp.chk((j -> 'occupancy' ->> 'denominator')::int >= 6 and (j -> 'occupancy' ->> 'numerator')::int >= 4 and (j -> 'occupancy' ->> 'value') is not null, 'ocupação das vagas: vagas preenchidas ÷ oferecidas, com numerador e denominador');
  rep := rep || pg_temp.chk((j -> 'credit_utilization' ->> 'denominator')::int >= 1000 and (j -> 'average_recharge' ->> 'value_cents')::numeric > 0, 'aproveitamento dos créditos e ticket médio calculados da base real do banco');
  rep := rep || pg_temp.chk((select (x ->> 'count')::int from jsonb_array_elements(j -> 'buyer_funnel') x where x ->> 'key' = 'acquired') >= 2 and (select (x ->> 'count')::int from jsonb_array_elements(j -> 'opportunity_funnel') x where x ->> 'key' = 'exhausted') >= 1, 'funil de compradores e de oportunidades (esgotada contada)');
  j := public.mkt_kpis_funnel(current_date - 7, current_date, 'real');
  rep := rep || pg_temp.chk((j -> 'occupancy' ->> 'denominator')::int = 0 and (j -> 'occupancy' -> 'value') = 'null'::jsonb and (j -> 'average_recharge' -> 'value_cents') = 'null'::jsonb and (j -> 'conversion' -> 'conversion_rate') = 'null'::jsonb, 'modo REAL sem dados: taxas = null (nunca zero inventado)');
  raise exception 'RELATORIO_N23%', rep;
end $$;
