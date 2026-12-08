-- RELEASE — S41: revisão do conteúdo da Academy (migration 209): só gestores leem aulas e sugestões; escrita de sugestão só por função; anônimo e aluno não veem nada.
-- Transação sempre desfeita. Somente Dev/teste. Usa uma aula fictícia.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.headers', '{}', true); end $$;
do $$
declare
  v_org uuid; rep text := ''; n int; v_id uuid; v_nome text;
  u_ges uuid := gen_random_uuid(); u_alu uuid := gen_random_uuid(); p_ges uuid; p_alu uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into auth.users (id, aud, role, email) select x, 'authenticated', 'authenticated', x::text || '@s41.local' from unnest(array[u_ges, u_alu]) x;
  insert into public.people (org_id, full_name) values (v_org, 'Gestora S41') returning id into p_ges;
  insert into public.people (org_id, full_name) values (v_org, 'Aluno S41') returning id into p_alu;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_ges, v_org, p_ges, 'Gestora S41'), (u_alu, v_org, p_alu, 'Aluno S41');
  insert into public.role_assignments (org_id, user_id, role) values (v_org, u_ges, 'manager'), (v_org, u_alu, 'member');
  insert into public.academy_review_docs (org_id, code, track, module, position, title, tabs) values (v_org, 'S41.1', 'care', 1, 1, 'Aula S41', '[["Roteiro","<p>texto</p>"]]');

  set local role authenticated;
  perform pg_temp.as_user(u_ges);
  select count(*) into n from public.academy_review_docs where code = 'S41.1'; rep := rep || pg_temp.chk(n = 1, 'gestor lê a aula em revisão');
  v_id := public.academy_review_note_add('S41.1', 'Roteiro', '  Trocar o exemplo da abertura.  ');
  select author_name into v_nome from public.academy_review_notes where id = v_id and body = 'Trocar o exemplo da abertura.'; rep := rep || pg_temp.chk(v_nome = 'Gestora S41', 'sugestão gravada com o nome de quem escreveu');
  perform public.academy_review_note_done(v_id, true);
  select count(*) into n from public.academy_review_notes where id = v_id and done_at is not null and done_by_name = 'Gestora S41'; rep := rep || pg_temp.chk(n = 1, 'gestor marca como resolvida');
  perform public.academy_review_note_done(v_id, false);
  select count(*) into n from public.academy_review_notes where id = v_id and done_at is null and done_by_name is null; rep := rep || pg_temp.chk(n = 1, 'e pode reabrir');
  rep := rep || pg_temp.chk(pg_temp.err('select public.academy_review_note_add(''S41.1'', ''Roteiro'', ''a'')') like '%escreva a sugestão%', 'sugestão vazia é recusada');
  rep := rep || pg_temp.chk(pg_temp.err('select public.academy_review_note_add(''NAO.EXISTE'', ''Roteiro'', ''texto'')') like '%aula não encontrada%', 'aula inexistente é recusada');
  rep := rep || pg_temp.chk(pg_temp.err(format('insert into public.academy_review_notes (org_id, doc_code, tab, body, author_name) values (%L, ''S41.1'', ''x'', ''direto'', ''x'')', v_org)) like '42501%', 'nem o gestor grava direto na tabela');
  rep := rep || pg_temp.chk(pg_temp.err('update public.academy_review_docs set title = ''x'' where code = ''S41.1''') like '42501%', 'o conteúdo não é alterado pela tela');

  perform pg_temp.as_user(u_alu);
  select count(*) into n from public.academy_review_docs; rep := rep || pg_temp.chk(n = 0, 'aluno NÃO lê o conteúdo (nem gabaritos)');
  select count(*) into n from public.academy_review_notes; rep := rep || pg_temp.chk(n = 0, 'aluno NÃO lê as sugestões');
  rep := rep || pg_temp.chk(pg_temp.err('select public.academy_review_note_add(''S41.1'', ''Roteiro'', ''texto'')') like '42501%', 'aluno NÃO registra sugestão');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.academy_review_note_done(%L, true)', v_id)) like '42501%', 'aluno NÃO resolve sugestão');

  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err('select count(*) from public.academy_review_docs') like '42501%', 'anônimo não acessa o conteúdo');
  rep := rep || pg_temp.chk(pg_temp.err('select public.academy_review_note_add(''S41.1'', ''Roteiro'', ''texto'')') like '42501%', 'anônimo não registra sugestão');
  reset role;
  raise exception 'RELATORIO_S41%', rep;
end $$;
