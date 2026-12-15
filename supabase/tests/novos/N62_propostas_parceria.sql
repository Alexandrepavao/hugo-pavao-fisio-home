-- NOVO — N62: propostas de parceria (migration 227). Transação sempre desfeita. Somente Dev/teste.
--  · só gestor, administrativo e comercial criam e listam
--  · o visitante lê apenas a proposta publicada, pelo endereço exato, e não vê a tabela
--  · chaves fora da lista, link sem https e imagem de outra pasta são recusados
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
do $$
declare
  rep text := ''; v_org uuid; v_unit uuid; u_sales uuid := gen_random_uuid(); u_member uuid := gen_random_uuid(); v_id uuid; r text; j jsonb; n int;
  v_data jsonb := '{"draft":true,"location":"Rua de teste","premises":{"students":120},"terms":{"revenue":{"academySharePct":20}},"proposal":{"contractMonths":12},"contact":{"label":"Falar com a HP","url":"https://wa.me/5511900000000"}}';
  v_call text := 'select public.partner_proposal_save(null, %L, %L, %L::jsonb, %L)';
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select id into v_unit from public.units where org_id = v_org order by created_at limit 1;
  insert into auth.users (id, aud, role, email) values (u_sales, 'authenticated', 'authenticated', 'n62s@test.local'), (u_member, 'authenticated', 'authenticated', 'n62m@test.local');
  insert into public.user_accounts (user_id, org_id, person_id) values (u_sales, v_org, null), (u_member, v_org, null);
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_sales, 'sales', null), (v_org, u_member, 'member', null);

  perform set_config('request.jwt.claims', json_build_object('sub', u_member, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := pg_temp.err(format(v_call, 'Parceiro N62', 'parceiro-n62', v_data, null));
  rep := rep || pg_temp.chk(r like '42501%', 'quem não é da equipe comercial não cria');

  perform set_config('request.jwt.claims', json_build_object('sub', u_sales, 'role', 'authenticated')::text, true);
  v_id := public.partner_proposal_save(null, 'Parceiro N62', 'parceiro-n62', v_data);
  select count(*) into n from public.partner_proposals where id = v_id;
  rep := rep || pg_temp.chk(v_id is not null and n = 1, 'comercial cria e enxerga a proposta');
  r := pg_temp.err(format(v_call, 'Outro', 'parceiro-n62', v_data, null));
  rep := rep || pg_temp.chk(r like '23505%', 'endereço repetido é recusado');
  r := pg_temp.err(format(v_call, 'Outro', 'Com Espaço', v_data, null));
  rep := rep || pg_temp.chk(r like '23514%', 'endereço com espaço ou maiúscula é recusado');
  r := pg_temp.err(format(v_call, 'Outro', 'outro-n62', '{"premises":{"staffMonthly":1}}', null));
  rep := rep || pg_temp.chk(r like '22023%', 'custo interno da HP não entra na proposta');
  r := pg_temp.err(format(v_call, 'Outro', 'outro-n62', '{"segredo":1}', null));
  rep := rep || pg_temp.chk(r like '22023%', 'chave desconhecida é recusada');
  r := pg_temp.err(format(v_call, 'Outro', 'outro-n62', '{"contact":{"label":"x","url":"javascript:alert(1)"}}', null));
  rep := rep || pg_temp.chk(r like '22023%', 'link que não começa com https é recusado');
  r := pg_temp.err(format(v_call, 'Outro', 'outro-n62', '{}', gen_random_uuid() || '/' || gen_random_uuid() || '.png'));
  rep := rep || pg_temp.chk(r like '22023%', 'imagem de outra organização é recusada');
  r := pg_temp.err(format('update public.partner_proposals set name = %L where id = %L', 'direto', v_id));
  rep := rep || pg_temp.chk(r like '42501%', 'escrita direta na tabela é recusada');

  set local role anon;
  j := public.partner_proposal_public('parceiro-n62');
  rep := rep || pg_temp.chk(j ->> 'name' = 'Parceiro N62' and j -> 'data' -> 'premises' ->> 'students' = '120', 'visitante lê a proposta publicada pelo endereço');
  rep := rep || pg_temp.chk(not j ?| array['id', 'org_id', 'created_by'], 'a leitura pública não devolve dados internos');
  rep := rep || pg_temp.chk(public.partner_proposal_public('nao-existe') is null, 'endereço desconhecido não devolve nada');
  r := pg_temp.err('select count(*) from public.partner_proposals');
  rep := rep || pg_temp.chk(r like '42501%', 'visitante não lê a tabela');
  r := pg_temp.err(format(v_call, 'Invasor', 'invasor-n62', '{}', null));
  rep := rep || pg_temp.chk(r like '42501%', 'visitante não cria');

  set local role authenticated;
  perform public.partner_proposal_save(v_id, 'Parceiro N62', 'parceiro-n62', v_data, p_published => false);
  set local role anon;
  rep := rep || pg_temp.chk(public.partner_proposal_public('parceiro-n62') is null, 'proposta desativada sai do ar');

  raise exception 'RELATORIO_N62%', rep;
end $$;
