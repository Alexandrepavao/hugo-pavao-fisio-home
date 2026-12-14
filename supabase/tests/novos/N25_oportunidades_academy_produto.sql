-- NOVO — N25: HP Oportunidades — aluno pelo acesso POR PRODUTO da Academy (migration 240). Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
do $$
declare rep text := ''; v_org uuid; u_a uuid := gen_random_uuid(); pe uuid; j jsonb; acc uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_a, 'authenticated', 'authenticated', 'a@n25.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Aluno N25') returning id into pe;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_a, v_org, pe, 'A');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_a, 'member', null);
  update public.marketplace_settings set module_enabled = true where org_id = v_org;
  insert into public.marketplace_enablements (org_id, person_id, status, council_number, council_uf, areas, service_cities, modalities, decided_at)
    values (v_org, pe, 'approved', '1', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now());

  set local role authenticated; perform pg_temp.as_user(u_a);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk(not (j ->> 'enrollment_active')::boolean and not (j ->> 'can_buy_credits')::boolean, 'habilitado, mas sem matrícula, sem produto e sem parceria: não compra');
  reset role;
  insert into public.academy_access (org_id, person_id, area, source) values (v_org, pe, 'clinica', 'manual') returning id into acc;
  set local role authenticated; perform pg_temp.as_user(u_a);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk((j ->> 'enrollment_active')::boolean and (j ->> 'can_buy_credits')::boolean and (j ->> 'can_acquire')::boolean, 'com produto ativo da Academy: é aluno e pode comprar e adquirir');
  reset role; update public.academy_access set suspended_at = now(), suspended_reason = 'teste' where id = acc;
  set local role authenticated; perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(not (public.mkt_my_status() ->> 'can_buy_credits')::boolean, 'produto suspenso: deixa de valer');
  reset role; update public.academy_access set suspended_at = null, suspended_reason = null, valid_from = now() - interval '10 days', valid_until = now() - interval '1 day' where id = acc;
  set local role authenticated; perform pg_temp.as_user(u_a);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk(not (j ->> 'can_buy_credits')::boolean and (j ->> 'enrolled_ever')::boolean, 'produto vencido: não compra (mas consta que já foi aluno)');
  reset role; update public.academy_access set valid_until = null, revoked_at = now(), revoked_reason = 'teste' where id = acc;
  set local role authenticated; perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(not (public.mkt_my_status() ->> 'can_buy_credits')::boolean, 'produto revogado: não compra');
  raise exception 'RELATORIO_N25%', rep;
end $$;
