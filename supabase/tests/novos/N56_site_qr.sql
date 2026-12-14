-- NOVO — N56: endereços permanentes de QR (/go, migration 221). Transação sempre desfeita. Somente Dev/teste.
--  · destino restrito ao próprio site e a hpfisioterapia.com.br; só gestor/administrativo grava
--  · o visitante resolve o endereço (com UTMs e ponto), conta só o total por dia e não lê as tabelas
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
do $$
declare rep text := ''; v_org uuid; v_mgr uuid; v_id uuid; r jsonb; n int; bad text;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select ra.user_id into v_mgr from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id
    where ra.role = 'manager' and ra.revoked_at is null and ua.org_id = v_org and ua.status = 'active' order by ra.user_id limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);

  set local role authenticated;
  foreach bad in array array['https://exemplo.com/x', '//exemplo.com', 'javascript:alert(1)', 'https://hpfisioterapia.com.br.exemplo.com/x',
                             'https://exemplo.com/.hpfisioterapia.com.br', 'https://x@hpfisioterapia.com.br', '/\exemplo.com', 'http://hpfisioterapia.com.br'] loop
    rep := rep || pg_temp.chk(pg_temp.err(format('select public.site_go_save(%L::jsonb)', jsonb_build_object('code', 'n56-mau', 'label', 'Mau', 'destination', bad)::text)) is not null,
      'destino recusado: ' || bad);
  end loop;
  v_id := public.site_go_save(jsonb_build_object('code', 'n56-qr', 'label', 'QR teste', 'destination', '/eventos/heart',
    'utm_source', 'heart', 'utm_medium', 'qr', 'utm_campaign', 'heart_evento', 'utm_content', 'qr_principal', 'link_code', 'qr-principal'));
  reset role;

  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  r := public.site_go_resolve('N56-QR');
  rep := rep || pg_temp.chk(r ->> 'url' = '/eventos/heart?utm_source=heart&utm_medium=qr&utm_campaign=heart_evento&utm_content=qr_principal&p=qr-principal', 'destino com UTMs e ponto');
  perform public.site_go_resolve('n56-qr');
  perform public.site_go_resolve('n56-qr', false);
  rep := rep || pg_temp.chk(public.site_go_resolve('nao-existe') ->> 'status' = 'not_found', 'código desconhecido');
  rep := rep || pg_temp.chk(pg_temp.err('select count(*) from public.site_go_links') like '42501%' and pg_temp.err('select count(*) from public.site_go_hits') like '42501%', 'visitante não lê as tabelas');
  rep := rep || pg_temp.chk(pg_temp.err('select public.site_go_save(''{"code":"x1","label":"xx","destination":"/"}''::jsonb)') like '42501%', 'visitante não grava');
  reset role;
  select sum(hits) into n from public.site_go_hits where go_id = v_id;
  rep := rep || pg_temp.chk(n = 2, 'conta só os acessos de verdade (2)');

  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.site_go_save(jsonb_build_object('id', v_id, 'destination', 'https://performance.hpfisioterapia.com.br/eventos/heart'));
  rep := rep || pg_temp.chk((public.site_go_resolve('n56-qr', false) ->> 'url') like 'https://performance.hpfisioterapia.com.br/eventos/heart?utm_source=heart%', 'destino trocado sem mudar o endereço impresso');
  perform public.site_go_save(jsonb_build_object('id', v_id, 'active', false));
  rep := rep || pg_temp.chk(public.site_go_resolve('n56-qr') ->> 'status' = 'not_found', 'desativado não redireciona');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.site_go_links;
  rep := rep || pg_temp.chk(n = 0 and pg_temp.err(format('select public.site_go_save(%L::jsonb)', jsonb_build_object('id', v_id, 'destination', '/')::text)) like '42501%', 'de fora da organização não lê nem grava');
  reset role;

  raise exception 'RELATORIO_N56%', rep;
end $$;
