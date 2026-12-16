-- NOVO — N26: HP Oportunidades — o fisioterapeuta vale como parceiro (migration 250); habilitação, módulo e papéis vencidos continuam valendo. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
do $$
declare rep text := ''; v_org uuid; u_f uuid := gen_random_uuid(); u_p uuid := gen_random_uuid(); pe_f uuid; pe_p uuid; j jsonb; ra uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_f, 'authenticated', 'authenticated', 'f@n26.local', now()), (u_p, 'authenticated', 'authenticated', 'p@n26.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Fisio N26') returning id into pe_f;
  insert into public.people (org_id, full_name) values (v_org, 'Paciente N26') returning id into pe_p;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_f, v_org, pe_f, 'F'), (u_p, v_org, pe_p, 'P');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_f, 'physio', null) returning id into ra;
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_p, 'member', null);
  update public.marketplace_settings set module_enabled = true where org_id = v_org;
  insert into public.marketplace_enablements (org_id, person_id, status, council_number, council_uf, areas, service_cities, modalities, decided_at)
    values (v_org, pe_f, 'approved', '1', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now()),
           (v_org, pe_p, 'approved', '2', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now());

  set local role authenticated; perform pg_temp.as_user(u_f);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk((j ->> 'can_buy_credits')::boolean and (j ->> 'can_acquire')::boolean and (j ->> 'partner_active')::boolean, 'fisioterapeuta habilitado: vale como parceiro e pode comprar e adquirir, sem segundo cadastro');
  perform pg_temp.as_user(u_p);
  rep := rep || pg_temp.chk(not (public.mkt_my_status() ->> 'can_buy_credits')::boolean, 'paciente habilitado, sem parceria, matrícula nem papel de fisioterapeuta: continua sem poder comprar');
  reset role; update public.marketplace_enablements set status = 'submitted' where org_id = v_org and person_id = pe_f;
  set local role authenticated; perform pg_temp.as_user(u_f);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk(not (j ->> 'can_buy_credits')::boolean and (j -> 'reasons') ? 'enablement_pending', 'fisioterapeuta sem habilitação aprovada: não compra (a habilitação continua obrigatória)');
  reset role; update public.marketplace_enablements set status = 'approved' where org_id = v_org and person_id = pe_f; update public.marketplace_settings set module_enabled = false where org_id = v_org;
  set local role authenticated; perform pg_temp.as_user(u_f);
  rep := rep || pg_temp.chk(not (public.mkt_my_status() ->> 'can_buy_credits')::boolean, 'módulo desligado: fisioterapeuta também não compra');
  reset role; update public.marketplace_settings set module_enabled = true where org_id = v_org; update public.role_assignments set revoked_at = now() where id = ra;
  set local role authenticated; perform pg_temp.as_user(u_f);
  rep := rep || pg_temp.chk(not (public.mkt_my_status() ->> 'can_buy_credits')::boolean, 'papel de fisioterapeuta revogado: deixa de valer como parceiro');
  raise exception 'RELATORIO_N26%', rep;
end $$;
