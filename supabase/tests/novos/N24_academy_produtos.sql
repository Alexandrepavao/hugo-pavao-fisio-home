-- NOVO — N24: HP Academy — acesso por produto, situação, posição, Minha clínica, acompanhamento, vitrine e interesse (migration 190). Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
do $$
declare
  rep text := ''; v_org uuid; j jsonb; n int; e text;
  u_mgr uuid := gen_random_uuid(); u_a uuid := gen_random_uuid(); u_b uuid := gen_random_uuid(); pe_a uuid; pe_b uuid;
  c_cli uuid; c_ges uuid; c_off uuid; l_cli uuid; l_ges uuid; v_acc uuid; v_acm uuid; v_task uuid; v_step uuid; v_name text := 'Interessado N24 ' || substr(gen_random_uuid()::text, 1, 8);
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_mgr, 'authenticated', 'authenticated', 'mgr@n24.local', now()), (u_a, 'authenticated', 'authenticated', 'a@n24.local', now()), (u_b, 'authenticated', 'authenticated', 'b@n24.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Parceira A N24') returning id into pe_a;
  insert into public.people (org_id, full_name) values (v_org, 'Paciente B N24') returning id into pe_b;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'G'), (u_a, v_org, pe_a, 'A'), (u_b, v_org, pe_b, 'B');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null), (v_org, u_a, 'partner', null), (v_org, u_b, 'member', null);
  insert into public.courses (org_id, title, slug, status, area, landing) values (v_org, 'Clínica N24', 'n24-clinica', 'published', 'clinica', true) returning id into c_cli;
  insert into public.courses (org_id, title, slug, status, area) values (v_org, 'Gestão N24', 'n24-gestao', 'published', 'gestao') returning id into c_ges;
  insert into public.courses (org_id, title, slug, status, area, landing) values (v_org, 'Rascunho N24', 'n24-rascunho', 'draft', 'clinica', true) returning id into c_off;
  insert into public.lessons (org_id, course_id, title, kind, body, position, published) values (v_org, c_cli, 'Aula C', 'text', 'x', 1, true) returning id into l_cli;
  insert into public.lessons (org_id, course_id, title, kind, body, position, published) values (v_org, c_ges, 'Aula G', 'text', 'x', 1, true) returning id into l_ges;
  select s.id into v_step from public.academy_clinic_steps s where s.org_id = v_org order by s.position limit 1;
  update public.academy_clinic_steps set published = true where id = v_step;
  select id into v_task from public.academy_clinic_tasks where step_id = v_step order by position limit 1;
  insert into public.academy_mentoring_items (org_id, title) values (v_org, 'Encontro N24');

  set local role authenticated;
  -- sem nada contratado
  perform pg_temp.as_user(u_a);
  j := public.academy_my_access();
  rep := rep || pg_temp.chk(j ->> 'state' = 'none' and (select count(*) from public.courses where id in (c_cli, c_ges)) = 0, 'parceiro sem contratação: situação "none" e nenhum curso legível');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.academy_grant(%L, %L, null, %L)', pe_a, 'clinica', 'eu mesmo')) like '42501%', 'ninguém concede acesso a si mesmo');
  rep := rep || pg_temp.chk(pg_temp.err(format('insert into public.academy_access (org_id, person_id, area, source) values (%L, %L, %L, %L)', v_org, pe_a, 'clinica', 'manual')) like '42501%', 'escrita direta na tabela de acesso é negada');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.lesson_position(%L, 10)', l_cli)) like '42501%' and pg_temp.err(format('select public.academy_clinic_set(%L, true)', v_task)) like '42501%', 'sem acesso: não grava posição nem tarefa');

  -- gestor concede a Clínica
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.academy_grant(%L, %L, null, %L)', pe_a, 'clinica', '  ')) is not null, 'liberação sem motivo é recusada');
  v_acc := public.academy_grant(pe_a, 'clinica', now() + interval '30 days', 'teste N24');
  rep := rep || pg_temp.chk(public.academy_grant(pe_a, 'clinica', now() + interval '60 days', 'renovação') = v_acc, 'repetir a liberação manual atualiza a mesma linha');
  perform pg_temp.as_user(u_a);
  j := public.academy_my_access();
  rep := rep || pg_temp.chk(j ->> 'state' = 'active' and (select count(*) from public.courses where id in (c_cli, c_ges, c_off)) = 1 and (select count(*) from public.lessons where course_id = c_ges) = 0,
    'com a Clínica: lê o curso clínico publicado, nunca o de Gestão nem o rascunho');
  perform public.lesson_position(l_cli, 42); perform public.lesson_position(l_cli);
  rep := rep || pg_temp.chk((select position_seconds = 42 and completed_at is null from public.lesson_progress where lesson_id = l_cli and person_id = pe_a), 'posição salva; reabrir não zera e não conclui');
  perform public.lesson_complete(l_cli);
  rep := rep || pg_temp.chk((select position_seconds = 42 and completed_at is not null from public.lesson_progress where lesson_id = l_cli and person_id = pe_a), 'concluir não mexe na posição');
  rep := rep || pg_temp.chk((select count(*) from public.academy_clinic_steps) = 0 and (select count(*) from public.academy_mentoring_items where title = 'Encontro N24') = 0, 'só Clínica: não vê Minha clínica nem acompanhamento');

  -- suspender / reativar / revogar / expirar
  perform pg_temp.as_user(u_mgr); perform public.academy_access_change(v_acc, 'suspend', 'pagamento pendente');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(public.academy_my_access() ->> 'state' = 'suspended' and (select count(*) from public.courses where id = c_cli) = 0, 'suspenso: situação "suspended" e conteúdo fechado');
  perform pg_temp.as_user(u_mgr); perform public.academy_access_change(v_acc, 'resume', 'regularizado');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(public.academy_my_access() ->> 'state' = 'active', 'reativado volta a abrir');
  reset role; update public.academy_access set valid_from = now() - interval '2 days', valid_until = now() - interval '1 day' where id = v_acc; set local role authenticated;
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(public.academy_my_access() ->> 'state' = 'expired' and (select count(*) from public.courses where id = c_cli) = 0, 'vencido: situação "expired" e conteúdo fechado');
  perform pg_temp.as_user(u_mgr); perform public.academy_access_change(v_acc, 'revoke', 'fim do teste');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.academy_access_change(%L, %L, %L)', v_acc, 'resume', 'x')) is not null, 'revogado não reativa');

  -- Gestão + acompanhamento
  perform public.academy_grant(pe_a, 'gestao', null, 'teste'); v_acm := public.academy_grant(pe_a, 'acompanhamento', null, 'teste');
  perform pg_temp.as_user(u_a);
  perform public.academy_clinic_set(v_task, true);
  rep := rep || pg_temp.chk((select count(*) from public.academy_clinic_steps) = 1 and (select count(*) from public.academy_clinic_done where task_id = v_task) = 1, 'Gestão: vê só etapa publicada (rascunhos não) e marca tarefa');
  rep := rep || pg_temp.chk((select count(*) from public.academy_mentoring_items where title = 'Encontro N24') = 1, 'com acompanhamento: vê a atividade cadastrada');
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.academy_clinic_steps set published = true where org_id = %L', v_org)) is null and (select count(*) from public.academy_clinic_steps) = 1, 'aluno não publica etapa');

  -- paciente (só "member", sem contratação): nada
  perform pg_temp.as_user(u_b);
  rep := rep || pg_temp.chk(public.academy_my_access() ->> 'state' = 'none' and (select count(*) from public.academy_access) = 0 and (select count(*) from public.courses where id in (c_cli, c_ges)) = 0 and (select count(*) from public.academy_clinic_done) = 0,
    'paciente não vê acesso, curso nem tarefa de outra pessoa');

  -- anônimo: só a vitrine e o formulário
  reset role; set local role anon; perform set_config('request.jwt.claims', '{"role":"anon"}', true); perform set_config('request.jwt.claim.sub', '', true);
  j := public.academy_showcase();
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(j) x where x ->> 'slug' = 'n24-clinica') and not exists (select 1 from jsonb_array_elements(j) x where x ->> 'slug' in ('n24-gestao', 'n24-rascunho')),
    'vitrine: só publicado E marcado para a página');
  rep := rep || pg_temp.chk(pg_temp.err('select 1 from public.courses') like '42501%' and pg_temp.err('select 1 from public.academy_interests') like '42501%' and pg_temp.err('select public.academy_my_access()') like '42501%', 'anônimo não lê tabelas nem a situação');
  j := public.academy_interest(v_name, 'n24-interesse@exemplo.test', '(31) 98888-7766', 'gestao', 'autonomo', 'nao_parceiro', 'pretendo', 'v1', '/academy', null, '{"utm_campaign":"n24"}', null);
  perform public.academy_interest(v_name, 'n24-interesse@exemplo.test', '(31) 98888-7766', 'gestao', 'autonomo', 'nao_parceiro', 'pretendo', 'v1', '/academy', null, '{}', null);
  perform public.academy_interest('Robô', 'robo@exemplo.test', '(31) 97777-6655', 'gestao', 'autonomo', 'nao_parceiro', 'pretendo', 'v1', null, null, '{}', 'preenchido');
  rep := rep || pg_temp.chk(j = '{"ok": true}'::jsonb, 'formulário público responde só "ok" (não revela se a pessoa já existe)');
  rep := rep || pg_temp.chk(pg_temp.err('select public.academy_interest(''X Y'', ''x@y.com'', ''(31) 90000-0000'', ''outro'', ''autonomo'', ''parceiro'', ''tenho'', ''v1'')') is not null
    and pg_temp.err('select public.academy_interest(''X Y'', ''x@y.com'', ''(31) 90000-0000'', ''gestao'', ''autonomo'', ''parceiro'', ''tenho'', '''')') is not null, 'opção inválida ou sem autorização de contato é recusada');
  reset role;
  select count(*) into n from public.academy_interests where full_name = v_name;
  rep := rep || pg_temp.chk(n = 1 and not exists (select 1 from public.academy_interests where email = 'robo@exemplo.test'), 'repetição no dia não duplica; honeypot não grava');
  rep := rep || pg_temp.chk(exists (select 1 from public.academy_interests i join public.opportunities o on o.id = i.opportunity_id join public.pipelines p on p.id = o.pipeline_id
      where i.full_name = v_name and p.kind = 'education' and o.status = 'open' and o.campaign = 'n24')
    and exists (select 1 from public.crm_tasks t join public.academy_interests i on t.person_id = i.person_id where i.full_name = v_name and t.kind = 'first_contact'), 'interesse vira oportunidade no funil da Academy, com UTM e tarefa de contato');
  rep := rep || pg_temp.chk(not exists (select 1 from public.entitlements en join public.academy_interests i on i.person_id = en.person_id where i.full_name = v_name)
    and not exists (select 1 from public.academy_access a join public.academy_interests i on i.person_id = a.person_id where i.full_name = v_name), 'interesse não concede acesso');
  rep := rep || pg_temp.chk((select count(*) from public.audit_log where entity_type = 'academy_access' and entity_id = v_acc::text and action in ('academy_grant', 'academy_suspend', 'academy_resume', 'academy_revoke')) >= 4, 'liberar, suspender, reativar e revogar ficam na auditoria');
  rep := rep || pg_temp.chk(private.is_reserved_slug('aluno'), '"aluno" é endereço reservado');
  raise exception 'RELATORIO_N24 %', rep;
end $$;
