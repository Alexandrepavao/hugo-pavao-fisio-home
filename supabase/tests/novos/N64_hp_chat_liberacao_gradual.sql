-- NOVO — N64: HP Chat (migration 253) — liberação gradual. Transação sempre desfeita. Somente Dev/teste.
--  · conta nova nasce em 'admins': só gestor/administrador operacional envia pelo HP Chat; comercial não vê o compositor novo nem consegue enviar (o banco recusa)
--  · quem recusa não grava nada; o administrador envia normalmente
--  · só administrador muda a liberação; valor inválido é recusado; com 'team' o comercial da unidade passa a enviar
--  · receber NÃO depende da liberação (o webhook grava para qualquer conta ativa)
--  · funções novas não são executáveis por anon
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $$
declare
  v_org uuid; ua uuid; acc uuid; c1 uuid; p1 uuid; r jsonb; n bigint; e text; rep text := '';
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_phy uuid := gen_random_uuid(); PA text := '710000000000001';
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N64', 'n64-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n64.local'),(u_s1,'authenticated','authenticated','s1@n64.local'),(u_phy,'authenticated','authenticated','ph@n64.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N64'),(u_s1, v_org, null, 'Comercial N64'),(u_phy, v_org, null, 'Fisio N64');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua),(v_org, u_phy, 'physio', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, PA, '810000000000001') returning id into acc;           -- sem informar a liberação
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Cliente N64') returning id into p1;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511999990064', true);
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at) values (v_org, ua, p1, 'whatsapp', now() - interval '1 hour') returning id into c1;
  insert into public.crm_conversation_participants (conversation_id, user_id, role) values (c1, u_s1, 'owner');

  -- ============ 1) padrão seguro
  rep := rep || pg_temp.chk((select rollout from public.chat_accounts where id = acc) = 'admins', 'conta nova nasce liberada só para administradores');
  rep := rep || pg_temp.chk(pg_temp.err($q$insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values ((select id from public.organizations where slug='hp-group'), (select id from public.units where slug='n64-a'), '710000000000009', '810000000000001', 'todos')$q$) like '23514%',
    'liberação inválida é recusada pela tabela');

  -- ============ 2) comercial da unidade: não vê o compositor novo e não envia
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_conversation_state(c1);
  rep := rep || pg_temp.chk((r ->> 'enabled')::boolean = false and (r ->> 'restricted')::boolean, 'comercial: estado da conversa vem desabilitado e marcado como restrito (a tela mantém só o WhatsApp manual)');
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'oi do comercial');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean = false and r ->> 'reason' = 'restrito', 'comercial: envio pelo HP Chat é recusado com o motivo "restrito"');
  reset role;
  select count(*) into n from public.crm_messages where conversation_id = c1 and delivery = 'whatsapp_cloud';
  rep := rep || pg_temp.chk(n = 0, 'e nada é gravado quando recusado');

  -- ============ 3) administrador: vê e envia
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_conversation_state(c1);
  rep := rep || pg_temp.chk((r ->> 'enabled')::boolean and r ->> 'rollout' = 'admins', 'administrador: estado habilitado e mostra a liberação atual');
  -- Sprint 02.2: gestor/administrador não responde conversa de outro atendente sem assumir
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_send_prepare(%L, gen_random_uuid(), ''text'', ''x'')', c1)) like '42501%assuma a conversa%', 'administrador: precisa assumir a conversa do atendente antes de enviar');
  perform public.crm_conversation_assume(c1, u_s1);
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'oi do administrador');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'phone_number_id' = PA and r ->> 'to' = '5511999990064', 'administrador: envio é preparado para o número da conta e o telefone do contato');
  r := public.chat_overview();
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(r -> 'accounts') a where a ->> 'phone_number_id' = PA and a ->> 'rollout' = 'admins'), 'visão do administrador lista a liberação de cada conta');

  -- ============ 4) quem muda a liberação
  reset role; set local role authenticated; perform pg_temp.as_user(u_s1);
  e := pg_temp.err(format('select public.chat_account_rollout_set(%L, %L)', acc, 'team'));
  rep := rep || pg_temp.chk(e like '42501%', 'comercial NÃO muda a liberação');
  reset role; set local role authenticated; perform pg_temp.as_user(u_phy);
  e := pg_temp.err(format('select public.chat_account_rollout_set(%L, %L)', acc, 'team'));
  rep := rep || pg_temp.chk(e like '42501%', 'fisioterapeuta NÃO muda a liberação');
  reset role; set local role anon;
  e := pg_temp.err(format('select public.chat_account_rollout_set(%L, %L)', acc, 'team'));
  rep := rep || pg_temp.chk(e like '42501%', 'anônimo NÃO executa a função');
  reset role; set local role authenticated; perform pg_temp.as_user(u_mgr);
  e := pg_temp.err(format('select public.chat_account_rollout_set(%L, %L)', acc, 'todos'));
  rep := rep || pg_temp.chk(e like '%liberação inválida%', 'valor inválido é recusado');
  e := pg_temp.err(format('select public.chat_account_rollout_set(%L, %L)', gen_random_uuid(), 'team'));
  rep := rep || pg_temp.chk(e like '%conta não encontrada%', 'conta inexistente é recusada');
  perform public.chat_account_rollout_set(acc, 'team');
  reset role;
  rep := rep || pg_temp.chk((select rollout from public.chat_accounts where id = acc) = 'team', 'administrador libera a conta para a equipe');
  rep := rep || pg_temp.chk(exists (select 1 from public.audit_log where entity_type = 'chat_accounts' and entity_id = acc::text and lower(action) = 'update' and 'rollout' = any (changed_columns)), 'a mudança de liberação fica na auditoria');

  -- ============ 4b) ativar / desativar só por administrador, sem mexer no resto do cadastro
  reset role; set local role authenticated; perform pg_temp.as_user(u_s1);
  e := pg_temp.err(format('select public.chat_account_active_set(%L, false)', acc));
  rep := rep || pg_temp.chk(e like '42501%', 'comercial NÃO desativa a conta');
  reset role; set local role anon;
  e := pg_temp.err(format('select public.chat_account_active_set(%L, false)', acc));
  rep := rep || pg_temp.chk(e like '42501%', 'anônimo NÃO executa a desativação');
  reset role; set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_account_active_set(acc, false);
  reset role;
  rep := rep || pg_temp.chk((select not active and waba_id = '810000000000001' and rollout = 'team' from public.chat_accounts where id = acc), 'administrador desativa e o resto do cadastro continua igual');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_conversation_state(c1);
  rep := rep || pg_temp.chk((r ->> 'enabled')::boolean = false, 'conta desativada: a conversa volta ao fluxo manual');
  perform public.chat_account_active_set(acc, true);
  reset role;

  -- ============ 5) com a equipe liberada, o comercial envia
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_conversation_state(c1);
  rep := rep || pg_temp.chk((r ->> 'enabled')::boolean and r ->> 'rollout' = 'team', 'liberada: comercial passa a ver o compositor novo');
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'oi liberado');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and not coalesce((r ->> 'duplicate')::boolean, false), 'liberada: comercial envia');
  reset role;

  -- ============ 6) receber não depende da liberação
  update public.chat_accounts set rollout = 'admins' where id = acc;
  r := public.chat_events_enqueue(jsonb_build_array(jsonb_build_object('key', 'm:wamid.N64.1', 'kind', 'message', 'phone_number_id', PA,
    'payload', jsonb_build_object('wamid', 'wamid.N64.1', 'from', '5511999990064', 'ts', (extract(epoch from now())::bigint - 5)::text, 'type', 'text', 'text', 'olá', 'name', null))));
  perform public.chat_events_drain(10);
  select count(*) into n from public.crm_messages where provider_message_id = 'wamid.N64.1' and direction = 'inbound' and conversation_id = c1;
  rep := rep || pg_temp.chk((r ->> 'new')::int = 1 and n = 1, 'conta em "admins" continua RECEBENDO mensagens do contato');
  raise exception E'RELATORIO_N64_HP_CHAT_LIBERACAO (transação desfeita):%', rep;
end $$;
