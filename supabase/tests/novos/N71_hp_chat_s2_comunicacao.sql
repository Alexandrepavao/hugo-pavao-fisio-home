-- NOVO — N71: HP Chat Sprint 02.5 (migration 258) — respostas rápidas e citação de mensagens. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; acc uuid; r jsonb; rep text := ''; p1 uuid; p2 uuid; c1 uuid; c2 uuid; q1 uuid; q2 uuid; mo uuid; mi uuid; mn uuid; mx uuid; mo2 uuid; ev public.chat_events; k uuid; mnw uuid; msy uuid; mman uuid;
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_s2 uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid(); u_none uuid := gen_random_uuid(); u_um uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Outra organização N71', 'n71-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N71', 'n71-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n71.local'),(u_s1,'authenticated','authenticated','s1@n71.local'),(u_s2,'authenticated','authenticated','s2@n71.local'),
    (u_mgr2,'authenticated','authenticated','m2@n71.local'),(u_none,'authenticated','authenticated','n@n71.local'),(u_um,'authenticated','authenticated','um@n71.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N71'),(u_s1, v_org, null, 'Comercial Um'),(u_s2, v_org, null, 'Comercial Dois'),
    (u_mgr2, v_org2, null, 'Gestor outra org'),(u_none, v_org, null, 'Sem papel'),(u_um, v_org, null, 'Gerente da unidade');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua),(v_org, u_s2, 'sales', ua),(v_org2, u_mgr2, 'manager', null),(v_org, u_um, 'unit_manager', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values (v_org, ua, '710000000000071', '810000000000071', 'team') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N71') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N71') returning id into p2;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988710001', true),(v_org, p2, 'phone', '+5511988710002', true);
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, 'whatsapp', now(), now(), now()) returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p2, 'whatsapp', now(), now(), now()) returning id into c2;
  insert into public.crm_conversation_participants (conversation_id, user_id, role) values (c1, u_s1, 'owner'),(c2, u_s2, 'owner');

  -- ============ 1) RESPOSTAS RÁPIDAS
  rep := rep || pg_temp.chk((select relrowsecurity from pg_class where oid = 'public.chat_quick_replies'::regclass), 'chat_quick_replies com RLS ligada');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_quick_reply_save(null, 'Boas-vindas', '/Boasvindas', 'Boas-vindas', 'Olá, {nome}! Aqui é {atendente}, da HP Fisioterapia. Como posso ajudar?');
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'gestor cria uma resposta rápida');
  q1 := (r ->> 'id')::uuid;
  rep := rep || pg_temp.chk((select shortcut = 'boasvindas' and category = 'Boas-vindas' and active and org_id = v_org and created_by = u_mgr from public.chat_quick_replies where id = q1), 'atalho é normalizado (sem "/", minúsculo) e fica na organização do gestor');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(public.chat_quick_reply_save(null, 'Agenda', 'boasvindas', 'Outra', 'Texto')  ->> 'reason' = 'atalho_em_uso', 'atalho repetido na organização é recusado');
  rep := rep || pg_temp.chk(public.chat_quick_reply_save(null, 'Agenda', 'Com Espaço', 'x', 'y') ->> 'reason' = 'atalho' and public.chat_quick_reply_save(null, 'Agenda', 'a', 'x', 'y') ->> 'reason' = 'atalho'
    and public.chat_quick_reply_save(null, 'Agenda', 'ação', 'x', 'y') ->> 'reason' = 'atalho', 'atalho inválido (espaço, 1 letra, acento) é recusado com motivo');
  rep := rep || pg_temp.chk(public.chat_quick_reply_save(null, 'Agenda', 'ok1', '', 'y') ->> 'reason' = 'titulo' and public.chat_quick_reply_save(null, 'Agenda', 'ok2', 't', '   ') ->> 'reason' = 'texto'
    and public.chat_quick_reply_save(null, 'Agenda', 'ok3', 't', repeat('a', 1001)) ->> 'reason' = 'texto' and public.chat_quick_reply_save(null, '', 'ok4', 't', 'y') ->> 'reason' = 'categoria', 'título, texto (1000) e categoria vazios/grandes são recusados');
  r := public.chat_quick_reply_save(null, 'Agenda', 'confirmar', 'Confirmar consulta', 'Sua consulta está confirmada para amanhã, {nome}.');
  q2 := (r ->> 'id')::uuid;
  r := public.chat_quick_reply_save(q2, 'Agenda', 'confirmar', 'Confirmar consulta (v2)', 'Sua consulta está confirmada.', false);
  reset role;
  rep := rep || pg_temp.chk((select title = 'Confirmar consulta (v2)' and not active and updated_by = u_mgr from public.chat_quick_replies where id = q2), 'gestor edita e arquiva (active=false); nada é apagado');
  -- permissões
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk((select count(*) from public.chat_quick_replies where org_id = v_org) = 2, 'comercial lê as respostas rápidas da organização');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_quick_reply_save(null, 'X', 'zzz', 't', 'y')$q$) like '42501%', 'comercial NÃO cria resposta rápida');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_quick_reply_save(%L, 'X', 'boasvindas', 't', 'y')$q$, q1)) like '42501%', 'comercial NÃO edita resposta rápida');
  rep := rep || pg_temp.chk(pg_temp.err($q$insert into public.chat_quick_replies (org_id, shortcut, title, body) select org_id, 'hack', 't', 'y' from public.chat_quick_replies limit 1$q$) like '42501%', 'ninguém grava direto na tabela');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_quick_replies set body = 'x'$q$) like '42501%' and pg_temp.err($q$delete from public.chat_quick_replies$q$) like '42501%', 'nem altera nem apaga direto');
  perform pg_temp.as_user(u_um);
  rep := rep || pg_temp.chk((select count(*) from public.chat_quick_replies) = 2 and pg_temp.err($q$select public.chat_quick_reply_save(null, 'X', 'zzz', 't', 'y')$q$) like '42501%', 'gerente de unidade lê, mas só o gestor da organização edita');
  perform pg_temp.as_user(u_none);
  rep := rep || pg_temp.chk((select count(*) from public.chat_quick_replies) = 0 and pg_temp.err($q$select public.chat_quick_reply_save(null, 'X', 'zzz', 't', 'y')$q$) like '42501%', 'usuário sem papel não lê nem edita');
  perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk((select count(*) from public.chat_quick_replies) = 0, 'gestor de OUTRA organização não vê as respostas do HP Group');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_quick_reply_save(%L, 'X', 'boasvindas', 't', 'y')$q$, q1)) like '42501%', 'gestor de outra organização não edita resposta do HP Group');
  r := public.chat_quick_reply_save(null, 'Geral', 'boasvindas', 'Da outra organização', 'Texto');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'o mesmo atalho pode existir em outra organização (unicidade é por organização)');
  reset role;
  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err($q$select count(*) from public.chat_quick_replies$q$) like '42501%', 'sem login: não lê');
  reset role;

  -- ============ 2) CITAÇÃO (resposta a mensagem específica)
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type) values (v_org, ua, c1, 'inbound', 'Posso remarcar?', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N71IN1', 'received', 'text') returning id into mi;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type, author_user_id) values (v_org, ua, c1, 'outbound', 'Claro, qual dia?', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N71OUT1', 'sent', 'text', u_s1) returning id into mo;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, author_user_id) values (v_org, ua, c1, 'note', 'Nota interna', 'registered', u_s1) returning id into mn;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type) values (v_org, ua, c2, 'inbound', 'Outra conversa', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N71IN2', 'received', 'text') returning id into mx;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type, author_user_id) values (v_org, ua, c1, 'outbound', 'Resposta citando', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N71OUT2', 'accepted', 'text', u_s1) returning id into mo2;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider_message_id, author_user_id) select org_id, unit_id, conversation_id, 'outbound', 'a', 'registered', null, u_s1 from public.crm_messages where id = mo returning id into k;
  -- nota interna e aviso do sistema com identificador de WhatsApp forjado (para provar que a direção é o que decide), e mensagem recebida registrada à mão (sem identificador)
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider_message_id, author_user_id) values (v_org, ua, c1, 'note', 'Nota com id forjado', 'registered', 'wamid.N71NOTE', u_s1) returning id into mnw;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider_message_id) values (v_org, ua, c1, 'system', 'Aviso do sistema', 'registered', 'wamid.N71SYS') returning id into msy;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery) values (v_org, ua, c1, 'inbound', 'Resposta registrada à mão', 'registered') returning id into mman;
  rep := rep || pg_temp.chk((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'crm_messages' and column_name = 'reply_to_id') = 1, 'crm_messages ganhou reply_to_id');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_send_reply_context(mo2, mi);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'wamid' = 'wamid.N71IN1', 'autor liga a sua mensagem à original e recebe o identificador do WhatsApp dela');
  rep := rep || pg_temp.chk((select reply_to_id = mi from public.crm_messages where id = mo2), 'a mensagem fica apontando para a original');
  rep := rep || pg_temp.chk(public.chat_send_reply_context(mo2, mo) ->> 'ok' = 'true' and (select reply_to_id = mi from public.crm_messages where id = mo2), 'a citação já definida não é trocada por uma segunda chamada');
  rep := rep || pg_temp.chk(public.chat_send_reply_context(k, mn) ->> 'reason' = 'nota', 'nota interna não pode ser citada');
  rep := rep || pg_temp.chk(public.chat_send_reply_context(k, mnw) ->> 'reason' = 'nota' and public.chat_send_reply_context(k, msy) ->> 'reason' = 'nota', 'nota/aviso NÃO viram citação nem com identificador de WhatsApp forjado');
  rep := rep || pg_temp.chk(public.chat_send_reply_context(k, mman) ->> 'reason' = 'sem_identificador', 'mensagem registrada à mão (sem identificador) não pode ser citada');
  rep := rep || pg_temp.chk((select reply_to_id is null from public.crm_messages where id = k), 'nada foi gravado quando a citação foi recusada');
  rep := rep || pg_temp.chk(public.chat_send_reply_context(k, mx) ->> 'reason' = 'original', 'mensagem de OUTRA conversa não pode ser citada');
  rep := rep || pg_temp.chk(public.chat_send_reply_context(k, k) ->> 'reason' = 'original', 'não cita a si mesma');
  rep := rep || pg_temp.chk(public.chat_send_reply_context(k, gen_random_uuid()) ->> 'reason' = 'original', 'original inexistente é recusado com motivo');
  -- resolução PREVIA (não grava nada): é o que a função do servidor consulta antes de criar a mensagem
  r := public.chat_quote_resolve(c1, mi);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'wamid' = 'wamid.N71IN1', 'resolução: mensagem recebida do contato pode ser citada');
  rep := rep || pg_temp.chk(public.chat_quote_resolve(c1, mo) ->> 'wamid' = 'wamid.N71OUT1', 'resolução: mensagem nossa enviada pode ser citada');
  rep := rep || pg_temp.chk(public.chat_quote_resolve(c1, mn) ->> 'reason' = 'nota' and not (public.chat_quote_resolve(c1, mn) ->> 'ok')::boolean, 'resolução: nota interna é recusada');
  rep := rep || pg_temp.chk(public.chat_quote_resolve(c1, mnw) ->> 'reason' = 'nota' and public.chat_quote_resolve(c1, msy) ->> 'reason' = 'nota', 'resolução: nota/aviso com identificador forjado continuam recusados');
  rep := rep || pg_temp.chk(public.chat_quote_resolve(c1, mman) ->> 'reason' = 'sem_identificador' and public.chat_quote_resolve(c1, k) ->> 'reason' = 'sem_identificador', 'resolução: registrada à mão ou sem identificador é recusada, com mensagem para a pessoa');
  rep := rep || pg_temp.chk(public.chat_quote_resolve(c1, mx) ->> 'reason' = 'original' and public.chat_quote_resolve(c1, gen_random_uuid()) ->> 'reason' = 'original', 'resolução: mensagem de outra conversa ou inexistente é recusada');
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages where reply_to_id is not null and id in (mn, mnw, msy, mman, k)) = 0, 'a resolução não gravou nada');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_quote_resolve(%L, %L)$q$, c2, mx)) like '42501%', 'resolução: quem não participa da conversa não tem acesso');
  perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_send_reply_context(%L, %L)$q$, mo, mi)) like '42501%', 'outro atendente não altera mensagem alheia');
  reset role;
  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_quote_resolve(%L, %L)$q$, c1, mi)) like '42501%', 'resolução sem login: sem acesso');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_send_reply_context(%L, %L)$q$, mo, mi)) like '42501%', 'sem login: sem acesso');
  reset role;
  -- quem lê a conversa vê a citação (leitura por RLS); fora da unidade não
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages where reply_to_id = mi) = 1, 'quem atende lê reply_to_id junto da mensagem');
  perform pg_temp.as_user(u_none);
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages where reply_to_id is not null) = 0, 'sem papel: não lê');
  reset role;

  -- ============ 3) RECEBIMENTO: contato cita uma mensagem nossa
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N71REPLY1', acc, 'message', jsonb_build_object('wamid','wamid.N71REPLY1','from','5511988710001','ts', extract(epoch from now())::bigint::text,'type','text','text','Pode ser terça','reply_to','wamid.N71OUT1')) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select reply_to_id = mo from public.crm_messages where provider_message_id = 'wamid.N71REPLY1'), 'o contato cita a nossa mensagem: a citação é guardada');
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N71REPLY2', acc, 'message', jsonb_build_object('wamid','wamid.N71REPLY2','from','5511988710001','ts', extract(epoch from now())::bigint::text,'type','text','text','Citando algo desconhecido','reply_to','wamid.NAOEXISTE')) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select reply_to_id is null and body = 'Citando algo desconhecido' from public.crm_messages where provider_message_id = 'wamid.N71REPLY2'), 'citação de mensagem desconhecida: a mensagem entra normalmente, sem citação');
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N71REPLY4', acc, 'message', jsonb_build_object('wamid','wamid.N71REPLY4','from','5511988710001','ts', extract(epoch from now())::bigint::text,'type','text','text','Citando nota forjada','reply_to','wamid.N71NOTE')) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select reply_to_id is null and direction = 'inbound' from public.crm_messages where provider_message_id = 'wamid.N71REPLY4'), 'o contato não consegue ligar a resposta a uma nota interna (nem com identificador forjado)');
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N71REPLY3', acc, 'message', jsonb_build_object('wamid','wamid.N71REPLY3','from','5511988710001','ts', extract(epoch from now())::bigint::text,'type','text','text','Citando outra conversa','reply_to','wamid.N71IN2')) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select reply_to_id is null from public.crm_messages where provider_message_id = 'wamid.N71REPLY3'), 'citação de mensagem de OUTRA conversa é ignorada');
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N71PLAIN', acc, 'message', jsonb_build_object('wamid','wamid.N71PLAIN','from','5511988710001','ts', extract(epoch from now())::bigint::text,'type','text','text','Sem citação')) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select reply_to_id is null and direction = 'inbound' from public.crm_messages where provider_message_id = 'wamid.N71PLAIN'), 'mensagem sem citação segue igual');
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages m where m.provider_message_id = 'wamid.N71REPLY1') = 1, 'repetição do mesmo evento não duplica');
  select * into ev from public.chat_events where event_key = 'm:wamid.N71REPLY1'; perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages m where m.provider_message_id = 'wamid.N71REPLY1') = 1, 'reaplicar o evento é idempotente');
  raise exception 'RELATORIO_N71%', rep;
end $$;
