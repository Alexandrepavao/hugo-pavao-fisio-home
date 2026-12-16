-- NOVO — N27: HP Oportunidades — salvar a habilitação com papel de fisioterapeuta POR UNIDADE (migration 251). Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
do $$
declare rep text := ''; v_org uuid; v_unit uuid; u_f uuid := gen_random_uuid(); u_x uuid := gen_random_uuid(); pe_f uuid; pe_x uuid; ra uuid; ok boolean; st text;
begin
  select id into v_org from public.organizations where slug = 'hp-group'; select id into v_unit from public.units where org_id = v_org limit 1;
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_f, 'authenticated', 'authenticated', 'f@n27.local', now()), (u_x, 'authenticated', 'authenticated', 'x@n27.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Fisio unidade N27') returning id into pe_f;
  insert into public.people (org_id, full_name) values (v_org, 'Sem papel N27') returning id into pe_x;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_f, v_org, pe_f, 'F'), (u_x, v_org, pe_x, 'X');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_f, 'physio', v_unit) returning id into ra;     -- papel POR UNIDADE
  update public.marketplace_settings set module_enabled = true where org_id = v_org;
  set local role authenticated; perform pg_temp.as_user(u_f);
  perform public.mkt_enablement_save('{"council_number":"1","council_uf":"MG","areas":["Ortopedia"],"service_cities":["Belo Horizonte/MG"],"modalities":["presencial"]}'::jsonb);
  select status into st from public.marketplace_enablements where person_id = pe_f;
  rep := rep || pg_temp.chk(st = 'draft', 'fisioterapeuta com papel por unidade consegue salvar a habilitação (rascunho)');
  perform pg_temp.as_user(u_x); ok := true;
  begin perform public.mkt_enablement_save('{"council_number":"2","council_uf":"MG"}'::jsonb); ok := false; exception when others then ok := sqlstate = '42501'; end;
  rep := rep || pg_temp.chk(ok, 'pessoa sem papel, matrícula ou parceria continua recusada (42501)');
  reset role; update public.role_assignments set revoked_at = now() where id = ra; delete from public.marketplace_enablements where person_id = pe_f;
  set local role authenticated; perform pg_temp.as_user(u_f); ok := true;
  begin perform public.mkt_enablement_save('{"council_number":"1","council_uf":"MG"}'::jsonb); ok := false; exception when others then ok := sqlstate = '42501'; end;
  rep := rep || pg_temp.chk(ok, 'papel de fisioterapeuta revogado: recusado');
  raise exception 'RELATORIO_N27%', rep;
end $$;
