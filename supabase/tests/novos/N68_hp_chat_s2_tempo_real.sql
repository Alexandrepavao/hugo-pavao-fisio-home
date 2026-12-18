-- NOVO — N68: HP Chat Sprint 02.3 (migration 256) — tempo real. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $$
declare
  v_org uuid; ua uuid; acc uuid; r jsonb; rep text := ''; n int; e text;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; c1 uuid; c2 uuid; c3 uuid; c4 uuid; c5 uuid; o1 uuid; pipe uuid; stg uuid;
  u_mgr uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_s2 uuid := gen_random_uuid(); u_out uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N68', 'n68-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n68.local'),(u_mgr2,'authenticated','authenticated','m2@n68.local'),(u_s1,'authenticated','authenticated','s1@n68.local'),(u_s2,'authenticated','authenticated','s2@n68.local'),(u_out,'authenticated','authenticated','o@n68.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N68'),(u_mgr2, v_org, null, 'Gestor Dois N68'),(u_s1, v_org, null, 'Comercial Um N68'),(u_s2, v_org, null, 'Comercial Dois N68'),(u_out, v_org, null, 'Sem CRM N68');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_mgr2, 'unit_manager', ua),(v_org, u_s1, 'sales', ua),(v_org, u_s2, 'sales', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values (v_org, ua, '710000000000068', '810000000000068', 'team') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N68') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N68') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Carla N68') returning id into p3;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Diego N68') returning id into p4;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Eva N68') returning id into p5;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988770001', true),(v_org, p2, 'phone', '+5511988770002', true),(v_org, p3, 'phone', '+5511988770003', true),(v_org, p4, 'phone', '+5511988770004', true),(v_org, p5, 'phone', '+5511988770005', true);
  select id into pipe from public.pipelines where org_id = v_org and kind = 'patients' limit 1; select id into stg from public.pipeline_stages where pipeline_id = pipe order by position limit 1;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, owner_user_id) values (v_org, ua, p1, pipe, stg, 'Opp N68', u_s1) returning id into o1;
  -- c1: na fila, janela aberta; c2: na fila, janela aberta; c3: na fila, janela FECHADA; c4: com o comercial um; c5: na fila
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, o1, 'whatsapp', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour') returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p2, 'whatsapp', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour') returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p3, 'whatsapp', now() - interval '3 days', now() - interval '3 days', now() - interval '3 days') returning id into c3;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_message_at) values (v_org, ua, p4, 'whatsapp', now() - interval '2 hours', now() - interval '2 hours') returning id into c4;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_message_at) values (v_org, ua, p5, 'whatsapp', now() - interval '2 hours', now() - interval '2 hours') returning id into c5;
  insert into public.crm_conversation_participants (conversation_id, user_id, role) values (c4, u_s1, 'owner');

  -- ============ 1) o Realtime publica as três tabelas da central (e só elas, entre as da central)
  rep := rep || pg_temp.chk((select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('crm_messages','crm_conversations','crm_conversation_participants')) = 3, 'supabase_realtime publica crm_messages, crm_conversations e crm_conversation_participants');
  rep := rep || pg_temp.chk(not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('crm_conversation_events','chat_accounts','chat_events','chat_secrets')), 'tabelas de histórico, contas e eventos brutos NÃO vão para o Realtime');
  rep := rep || pg_temp.chk((select relrowsecurity from pg_class where oid = 'public.crm_messages'::regclass) and (select relrowsecurity from pg_class where oid = 'public.crm_conversations'::regclass) and (select relrowsecurity from pg_class where oid = 'public.crm_conversation_participants'::regclass), 'as três tabelas publicadas têm RLS ligado (o Realtime só entrega o que a pessoa já pode ler)');
  -- ============ 2) aviso de sistema ao assumir conversa da fila não cita "Usuário"
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.crm_conversation_assume(c5, null);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'atendente assume conversa da fila');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_messages where conversation_id = c5 and direction = 'system' and body = 'Comercial Um N68 assumiu a conversa.'), 'aviso de sistema: "Fulano assumiu a conversa." (sem "de Usuário")');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.crm_conversation_assume(c5, u_s1);
  reset role;
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_messages where conversation_id = c5 and direction = 'system' and body = 'Gestor N68 assumiu a conversa de Comercial Um N68.'), 'aviso de sistema ao tomar de alguém continua citando quem tinha');
  -- ============ 3) quem não pode ler a conversa continua sem ler (base do filtro do Realtime)
  set local role authenticated; perform pg_temp.as_user(u_out);
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages where conversation_id = c5) = 0 and (select count(*) from public.crm_conversations where id = c5) = 0, 'usuário sem papel de CRM não lê mensagens nem conversas (não recebe eventos)');
  reset role;
  raise exception E'RELATORIO_N68_HP_CHAT_S2_TEMPO_REAL (transação desfeita):%', rep;
end $$;
