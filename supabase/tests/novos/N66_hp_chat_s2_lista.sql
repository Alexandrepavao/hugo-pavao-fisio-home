-- NOVO — N66: HP Chat Sprint 02.1 (migration 254) — lista da Central. Transação sempre desfeita. Somente Dev/teste.
--  · estado real da última mensagem (delivery/status/tipo) vem na lista: é o que corrige o "WhatsApp aberto:" para mensagens enviadas pela API
--  · busca por nome, por telefone (só dígitos, ≥ 3) e pela prévia; sem busca a lista mostra só conversas ativas; com busca, também as encerradas
--  · filtro de não lidas, cursor "carregar mais" (p_before), escopos mine/queue/all, validação de entradas
--  · contadores das abas respeitam a RLS (quem não é do CRM vê zero e lista vazia); anon não executa; a função antiga continua igual
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $$
declare
  v_org uuid; ua uuid; acc uuid; c1 uuid; c2 uuid; c3 uuid; c4 uuid; p1 uuid; p2 uuid; p3 uuid; p4 uuid; r jsonb; n int; rep text := '';
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_out uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N66', 'n66-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n66.local'),(u_s1,'authenticated','authenticated','s1@n66.local'),(u_out,'authenticated','authenticated','o@n66.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N66'),(u_s1, v_org, null, 'Comercial N66'),(u_out, v_org, null, 'Sem CRM N66');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id) values (v_org, ua, '710000000000066', '810000000000066') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana Lima N66') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno Souza N66') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Carla Dias N66') returning id into p3;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Diego Melo N66') returning id into p4;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988776655', true),(v_org, p2, 'phone', '+5511977665544', true),(v_org, p3, 'phone', '+5511966554433', true),(v_org, p4, 'phone', '+5511955443322', true);

  -- c1: minha (comercial), última mensagem enviada pela API e já lida; c2: na fila, com mensagem nova do contato; c3: encerrada; c4: minha, última enviada manualmente (WhatsApp aberto)
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, status, last_message_at, last_message_preview, last_message_direction, last_inbound_at)
    values (v_org, ua, p1, 'whatsapp', 'open', now() - interval '1 hour', 'Perfeito, te espero terça', 'outbound', now() - interval '3 hours') returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, status, last_message_at, last_message_preview, last_message_direction, last_inbound_at)
    values (v_org, ua, p2, 'whatsapp', 'open', now() - interval '30 minutes', 'Qual o valor da avaliação?', 'inbound', now() - interval '30 minutes') returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, status, last_message_at, last_message_preview, last_message_direction)
    values (v_org, ua, p3, 'whatsapp', 'resolved', now() - interval '2 days', 'Obrigada!', 'inbound') returning id into c3;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, status, last_message_at, last_message_preview, last_message_direction)
    values (v_org, ua, p4, 'whatsapp', 'open', now() - interval '3 hours', 'Combinado', 'outbound') returning id into c4;
  insert into public.crm_conversation_participants (conversation_id, user_id, role) values (c1, u_s1, 'owner'),(c4, u_s1, 'owner');
  insert into public.crm_conversation_reads (conversation_id, user_id, last_read_at) values (c1, u_s1, now());
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, author_user_id, chat_account_id, created_at)
    values (v_org, ua, c1, 'inbound', 'Pode ser terça?', 'whatsapp_cloud', 'whatsapp_cloud', 'received', now() - interval '3 hours', 'text', null, acc, now() - interval '3 hours'),
           (v_org, ua, c1, 'outbound', 'Perfeito, te espero terça', 'whatsapp_cloud', 'whatsapp_cloud', 'read', now() - interval '1 hour', 'text', u_s1, acc, now() - interval '1 hour'),
           (v_org, ua, c1, 'note', 'nota interna depois da última mensagem real', 'registered', null, null, null, 'text', u_s1, null, now() - interval '50 minutes');
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, chat_account_id, created_at)
    values (v_org, ua, c2, 'inbound', 'Qual o valor da avaliação?', 'whatsapp_cloud', 'whatsapp_cloud', 'received', now() - interval '30 minutes', 'text', acc, now() - interval '30 minutes');
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, created_at, author_user_id)
    values (v_org, ua, c4, 'outbound', 'Combinado', 'whatsapp_opened', now() - interval '3 hours', u_s1);

  -- ============ 1) comercial da unidade
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.crm_conversations_inbox_v2('mine', null, null, false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 2 and (r -> 0 ->> 'id') = c1::text and (r -> 1 ->> 'id') = c4::text, 'Minhas: 2 conversas, da mais recente para a mais antiga');
  rep := rep || pg_temp.chk((r -> 0 ->> 'last_message_delivery') = 'whatsapp_cloud' and (r -> 0 ->> 'last_message_status') = 'read' and (r -> 0 ->> 'last_message_type') = 'text',
    'a última mensagem REAL (ignora nota interna) vem com delivery=whatsapp_cloud e status=read: a tela mostra "Você:" com ✓✓ lido, não "WhatsApp aberto"');
  rep := rep || pg_temp.chk((r -> 1 ->> 'last_message_delivery') = 'whatsapp_opened', 'a conversa de envio manual segue marcada como whatsapp_opened');
  r := public.crm_conversations_inbox_v2('queue', null, null, false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 1 and (r -> 0 ->> 'id') = c2::text and (r -> 0 ->> 'unread')::boolean, 'Fila: só a conversa sem atendente (e não encerrada), marcada como não lida');
  r := public.crm_conversations_inbox_v2('all', null, null, false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 3 and not exists (select 1 from jsonb_array_elements(r) e where e ->> 'status' = 'resolved'), 'Todas: só ativas por padrão (a encerrada não aparece)');
  r := public.crm_conversations_inbox_v2('all', 'resolved', null, false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 1 and (r -> 0 ->> 'id') = c3::text, 'Encerradas: p_status = resolved');
  r := public.crm_conversations_inbox_v2('all', null, 'carla', false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 1 and (r -> 0 ->> 'id') = c3::text, 'a busca por nome encontra também conversa encerrada');
  r := public.crm_conversations_inbox_v2('all', null, '(11) 97766-5544', false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 1 and (r -> 0 ->> 'id') = c2::text, 'busca por telefone formatado (só dígitos são comparados)');
  r := public.crm_conversations_inbox_v2('all', null, '665544', false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 2, 'busca por trecho do telefone: 977665544 e 966554433 contêm 665544 (c2 e c3)');
  r := public.crm_conversations_inbox_v2('all', null, '55', false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 0, 'menos de 3 dígitos não casa telefone (evita lista inteira por engano)');
  r := public.crm_conversations_inbox_v2('all', null, 'valor da avaliação', false, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 1 and (r -> 0 ->> 'id') = c2::text, 'a busca ainda procura na prévia da última mensagem');
  r := public.crm_conversations_inbox_v2('all', null, null, true, null, 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 1 and (r -> 0 ->> 'id') = c2::text, 'filtro Não lidas: só a conversa com mensagem do contato ainda não lida');
  r := public.crm_conversations_inbox_v2('all', null, null, false, now() - interval '45 minutes', 50);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 2 and (r -> 0 ->> 'id') = c1::text, 'cursor p_before: devolve só as conversas mais antigas que o corte (carregar mais)');
  r := public.crm_conversations_inbox_v2('all', null, null, false, null, 50);
  rep := rep || pg_temp.chk((select (e ->> 'unread_count')::int from jsonb_array_elements(r) e where e ->> 'id' = c2::text) = 1 and (select (e ->> 'unread_count')::int from jsonb_array_elements(r) e where e ->> 'id' = c1::text) = 0,
    'unread_count: 1 mensagem do contato ainda não lida na fila, 0 na conversa já lida');
  r := public.crm_conversations_inbox_v2('all', null, null, false, null, 1);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 1 and (r -> 0 ->> 'id') = c2::text, 'p_limit limita a página (a mais recente primeiro)');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.crm_conversations_inbox_v2('todas')$q$) like '%escopo inválido%', 'escopo inválido é recusado');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.crm_conversations_inbox_v2('all', 'xpto')$q$) like '%estado inválido%', 'estado inválido é recusado');
  r := public.crm_conversations_counts();
  rep := rep || pg_temp.chk((r ->> 'mine')::int = 2 and (r ->> 'queue')::int = 1 and (r ->> 'unread')::int = 1, 'contadores das abas: Minhas 2, Fila 1, Não lidas 1');
  rep := rep || pg_temp.chk(jsonb_array_length(public.crm_conversations_inbox('all', null, null, 50)) = 4, 'a função ANTIGA continua igual (4 conversas, inclusive a encerrada)');
  reset role;

  -- ============ 2) quem não é do CRM não vê nada (RLS)
  set local role authenticated; perform pg_temp.as_user(u_out);
  rep := rep || pg_temp.chk(jsonb_array_length(public.crm_conversations_inbox_v2('all', null, null, false, null, 50)) = 0, 'usuário sem papel de CRM: lista vazia');
  r := public.crm_conversations_counts();
  rep := rep || pg_temp.chk((r ->> 'mine')::int = 0 and (r ->> 'queue')::int = 0 and (r ->> 'unread')::int = 0, 'usuário sem papel de CRM: contadores zerados');
  reset role;

  -- ============ 3) anon não executa
  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.crm_conversations_inbox_v2('all')$q$) like '42501%', 'anon não executa a lista');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.crm_conversations_counts()$q$) like '42501%', 'anon não executa os contadores');
  reset role;
  raise exception E'RELATORIO_N66_HP_CHAT_S2_LISTA (transação desfeita):%', rep;
end $$;
