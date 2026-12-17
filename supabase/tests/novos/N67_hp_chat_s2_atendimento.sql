-- NOVO — N67: HP Chat Sprint 02.2 (migration 255) — gestão de atendimento. Transação sempre desfeita. Somente Dev/teste.
--  · responder exige ser participante; conversa na fila é assumida por quem responde primeiro (só quando o envio vale); gestor NÃO responde sem assumir, mas escreve nota interna
--  · assumir com controle de concorrência (p_expected_owner), devolver à fila, transferir, encerrar/reabrir, entrar/sair — tudo no histórico (crm_conversation_events)
--  · o histórico é só leitura (RLS e sem escrita direta); quem não é do CRM não vê; anon não executa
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
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N67', 'n67-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n67.local'),(u_mgr2,'authenticated','authenticated','m2@n67.local'),(u_s1,'authenticated','authenticated','s1@n67.local'),(u_s2,'authenticated','authenticated','s2@n67.local'),(u_out,'authenticated','authenticated','o@n67.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N67'),(u_mgr2, v_org, null, 'Gestor Dois N67'),(u_s1, v_org, null, 'Comercial Um N67'),(u_s2, v_org, null, 'Comercial Dois N67'),(u_out, v_org, null, 'Sem CRM N67');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_mgr2, 'unit_manager', ua),(v_org, u_s1, 'sales', ua),(v_org, u_s2, 'sales', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values (v_org, ua, '710000000000067', '810000000000067', 'team') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N67') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N67') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Carla N67') returning id into p3;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Diego N67') returning id into p4;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Eva N67') returning id into p5;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988770001', true),(v_org, p2, 'phone', '+5511988770002', true),(v_org, p3, 'phone', '+5511988770003', true),(v_org, p4, 'phone', '+5511988770004', true),(v_org, p5, 'phone', '+5511988770005', true);
  select id into pipe from public.pipelines where org_id = v_org and kind = 'patients' limit 1; select id into stg from public.pipeline_stages where pipeline_id = pipe order by position limit 1;
  insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, title, owner_user_id) values (v_org, ua, p1, pipe, stg, 'Opp N67', u_s1) returning id into o1;
  -- c1: na fila, janela aberta; c2: na fila, janela aberta; c3: na fila, janela FECHADA; c4: com o comercial um; c5: na fila
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, o1, 'whatsapp', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour') returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p2, 'whatsapp', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour') returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p3, 'whatsapp', now() - interval '3 days', now() - interval '3 days', now() - interval '3 days') returning id into c3;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_message_at) values (v_org, ua, p4, 'whatsapp', now() - interval '2 hours', now() - interval '2 hours') returning id into c4;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_message_at) values (v_org, ua, p5, 'whatsapp', now() - interval '2 hours', now() - interval '2 hours') returning id into c5;
  insert into public.crm_conversation_participants (conversation_id, user_id, role) values (c4, u_s1, 'owner');

  -- ============ 1) conversa na fila: responder = assumir (uma vez, quem chegar primeiro)
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.crm_conversation_post(c1, 'outbound', 'Olá! Posso ajudar?', true);
  reset role;
  rep := rep || pg_temp.chk((select user_id from public.crm_conversation_participants where conversation_id = c1 and role = 'owner') = u_s1, 'fila: quem respondeu primeiro virou o responsável');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c1 and kind = 'auto_assumed' and to_user = u_s1 and actor_user = u_s1), 'fila: assunção automática registrada no histórico');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_messages where conversation_id = c1 and direction = 'system' and body like '%assumiu a conversa ao responder%'), 'fila: mensagem de sistema avisa quem assumiu');
  set local role authenticated; perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.crm_conversation_post((select id from public.crm_conversations where person_id = (select id from public.people where full_name = 'Ana N67')), 'outbound', 'eu também', true)$q$) like '42501%assuma a conversa%', 'outro atendente não responde conversa que já tem responsável');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.crm_conversation_post((select id from public.crm_conversations where person_id = (select id from public.people where full_name = 'Ana N67')), 'inbound', 'registro', false)$q$) like '42501%', 'registrar resposta recebida também exige ser participante');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_post(%L, 'outbound', 'gestor sem assumir', true)$q$, c1)) like '42501%assuma a conversa%', 'GESTOR não responde sem assumir (conversa com outro atendente)');
  perform public.crm_conversation_post(c1, 'note', 'nota do gestor sem assumir', false);
  reset role;
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_messages where conversation_id = c1 and direction = 'note' and author_user_id = u_mgr), 'gestor escreve nota interna sem assumir');
  rep := rep || pg_temp.chk(not exists (select 1 from public.crm_conversation_participants where conversation_id = c1 and user_id = u_mgr), 'a nota do gestor não o coloca na conversa');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_send_prepare(%L, gen_random_uuid(), 'text', 'oi')$q$, c1)) like '42501%assuma a conversa%', 'envio pelo HP Chat: gestor também precisa assumir');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'Resposta pelo HP Chat');
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'envio pelo HP Chat: o responsável envia normalmente');

  -- ============ 2) HP Chat na fila: assume só quando o envio vale
  set local role authenticated; perform pg_temp.as_user(u_s2);
  r := public.chat_send_prepare(c3, gen_random_uuid(), 'text', 'fora da janela');
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean is false and r ->> 'reason' = 'janela_fechada', 'janela fechada: envio recusado');
  rep := rep || pg_temp.chk(not exists (select 1 from public.crm_conversation_participants where conversation_id = c3), 'janela fechada: a conversa NÃO foi assumida por um envio que não aconteceu');
  set local role authenticated; perform pg_temp.as_user(u_s2);
  r := public.chat_send_prepare(c2, gen_random_uuid(), 'text', 'primeira resposta pelo HP Chat');
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (select user_id from public.crm_conversation_participants where conversation_id = c2 and role = 'owner') = u_s2, 'fila + HP Chat: o envio válido assume a conversa');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_send_prepare(%L, gen_random_uuid(), 'text', 'furei a fila')$q$, c2)) like '42501%', 'quem chegou depois não envia por cima do responsável');
  reset role;

  -- ============ 3) assumir com controle de concorrência
  set local role authenticated; perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_assume(%L, %L)$q$, c1, u_s1)) like '42501%só um gestor assume%', 'atendente comum NÃO assume conversa de outra pessoa');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.crm_conversation_assume(c1, null);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean is false and r ->> 'reason' = 'mudou' and (r ->> 'owner')::uuid = u_s1, 'gestor com tela desatualizada (esperava fila): nada muda e recebe quem é o responsável');
  rep := rep || pg_temp.chk((select user_id from public.crm_conversation_participants where conversation_id = c1 and role = 'owner') = u_s1, 'o responsável continua o mesmo após a tentativa desatualizada');
  r := public.crm_conversation_assume(c1, u_s1);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'gestor assume a conversa de outra pessoa quando a tela está atualizada');
  reset role;
  rep := rep || pg_temp.chk((select user_id from public.crm_conversation_participants where conversation_id = c1 and role = 'owner') = u_mgr and (select role from public.crm_conversation_participants where conversation_id = c1 and user_id = u_s1) = 'collaborator', 'o gestor virou responsável; o anterior ficou como colaborador');
  rep := rep || pg_temp.chk((select owner_user_id from public.opportunities where id = o1) = u_mgr, 'a oportunidade acompanha o novo responsável');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c1 and kind = 'assumed' and from_user = u_s1 and to_user = u_mgr), 'assunção registrada com de/para no histórico');
  set local role authenticated; perform pg_temp.as_user(u_mgr2);
  r := public.crm_conversation_assume(c1, u_s1);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean is false and (r ->> 'owner')::uuid = u_mgr, 'segundo gestor com tela atrasada: recusado (o primeiro já assumiu)');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.crm_conversation_post(c1, 'outbound', 'colaborador responde', true);
  reset role;
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_messages where conversation_id = c1 and body = 'colaborador responde'), 'colaborador (participante) segue respondendo');

  -- ============ 4) devolver à fila / transferir
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_release(%L)$q$, c1)) like '42501%só o responsável ou um gestor%', 'colaborador não devolve a conversa para a fila');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.crm_conversation_release(c1);
  r := public.crm_conversations_inbox_v2('queue');
  reset role;
  rep := rep || pg_temp.chk(not exists (select 1 from public.crm_conversation_participants where conversation_id = c1), 'devolvida: ninguém atende mais');
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(r) x where x ->> 'id' = c1::text), 'devolvida: aparece na Fila');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c1 and kind = 'released' and from_user = u_mgr), 'devolução registrada no histórico');
  set local role authenticated; perform pg_temp.as_user(u_s2);
  r := public.crm_conversation_assume(c1, null);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (select user_id from public.crm_conversation_participants where conversation_id = c1 and role = 'owner') = u_s2, 'qualquer atendente assume conversa da fila');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.crm_conversation_assume(c1, null);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean is false and r ->> 'reason' = 'mudou', 'dois atendentes na fila: o segundo recebe "mudou" e a conversa fica com o primeiro');
  set local role authenticated; perform pg_temp.as_user(u_s2);
  perform public.crm_conversation_transfer(c1, u_s1, false);
  reset role;
  rep := rep || pg_temp.chk((select user_id from public.crm_conversation_participants where conversation_id = c1 and role = 'owner') = u_s1 and not exists (select 1 from public.crm_conversation_participants where conversation_id = c1 and user_id = u_s2), 'transferência: novo responsável e o anterior sai');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c1 and kind = 'transferred' and from_user = u_s2 and to_user = u_s1), 'transferência registrada no histórico');
  set local role authenticated; perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_transfer(%L, %L, false)$q$, c1, u_s2)) like '42501%', 'quem não é responsável nem gestor não transfere');
  reset role;

  -- ============ 5) encerrar e reabrir
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.crm_conversation_set_status(c1, 'resolved');
  reset role;
  rep := rep || pg_temp.chk((select status from public.crm_conversations where id = c1) = 'resolved' and exists (select 1 from public.crm_conversation_events where conversation_id = c1 and kind = 'closed' and actor_user = u_s1), 'encerrar muda o estado e registra');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.crm_conversation_set_status(c1, 'open');
  perform public.crm_conversation_set_status(c1, 'resolved');
  perform public.crm_conversation_post(c1, 'outbound', 'reabre ao responder', true);
  reset role;
  rep := rep || pg_temp.chk((select status from public.crm_conversations where id = c1) = 'open', 'responder a uma conversa encerrada a reabre');
  rep := rep || pg_temp.chk((select count(*) from public.crm_conversation_events where conversation_id = c1 and kind = 'reopened') = 2, 'reabertura manual e por resposta ficam no histórico (2)');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_set_status(%L, 'xpto')$q$, c1)) like '%estado inválido%', 'estado inválido é recusado');

  -- ============ 6) entrar e sair
  set local role authenticated; perform pg_temp.as_user(u_s2);
  perform public.crm_conversation_join(c4);
  perform public.crm_conversation_leave(c4);
  reset role;
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c4 and kind = 'joined' and to_user = u_s2) and exists (select 1 from public.crm_conversation_events where conversation_id = c4 and kind = 'left' and from_user = u_s2), 'entrar e sair ficam no histórico');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.crm_conversation_leave(c4);
  reset role;
  rep := rep || pg_temp.chk(not exists (select 1 from public.crm_conversation_participants where conversation_id = c4), 'responsável sem colaborador sai: a conversa volta para a fila');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c4 and kind = 'left' and note = 'conversa voltou para a fila'), 'saída que devolve à fila fica anotada');

  -- ============ 6b) mensagem do contato em conversa ENCERRADA: reabre, volta para a fila e preserva o histórico (qualquer caminho de entrada)
  select count(*) into n from public.crm_messages where conversation_id = c2 and direction <> 'system';
  update public.crm_conversations set status = 'resolved' where id = c2;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type)
    values (v_org, ua, c2, 'inbound', 'voltei!', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N67.reabre', 'received', 'text');
  update public.crm_conversations set last_inbound_at = clock_timestamp(), status = case when status = 'resolved' then 'open' else status end where id = c2;   -- o que o webhook faz depois do INSERT
  rep := rep || pg_temp.chk((select status from public.crm_conversations where id = c2) = 'open', 'contato escreveu: conversa encerrada reabriu');
  rep := rep || pg_temp.chk(not exists (select 1 from public.crm_conversation_participants where conversation_id = c2), 'contato escreveu: a conversa voltou para a fila (sem responsável)');
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages where conversation_id = c2 and direction <> 'system') = n + 1, 'contato escreveu: nenhuma mensagem anterior foi apagada (as de antes + a nova)');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c2 and kind = 'reopened' and note = 'nova mensagem do contato') and exists (select 1 from public.crm_conversation_events where conversation_id = c2 and kind = 'released' and from_user = u_s2), 'contato escreveu: reabertura e devolução registradas, com quem atendia');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_conversation_events where conversation_id = c2 and kind = 'auto_assumed' and to_user = u_s2), 'contato escreveu: o histórico anterior de responsáveis continua lá');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_messages where conversation_id = c2 and direction = 'system' and body like 'Nova mensagem do contato: a conversa foi reaberta e voltou para a fila (antes com %'), 'contato escreveu: aviso de sistema na conversa');
  rep := rep || pg_temp.chk((select count(*) from public.crm_conversation_events where conversation_id = c2 and kind = 'reopened') = 1, 'contato escreveu: reabertura registrada uma vez só');
  select count(*) into n from public.crm_conversation_events where conversation_id = c2;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type)
    values (v_org, ua, c2, 'inbound', 'segunda mensagem', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N67.reabre2', 'received', 'text');
  rep := rep || pg_temp.chk((select count(*) from public.crm_conversation_events where conversation_id = c2) = n, 'conversa já aberta: nova mensagem do contato não gera reabertura nem devolução');
  -- registro manual de "resposta recebida" por um atendente em conversa encerrada: mesmo comportamento
  update public.crm_conversations set status = 'resolved' where id = c1;
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.crm_conversation_post(c1, 'inbound', 'o contato respondeu por fora', false);
  reset role;
  rep := rep || pg_temp.chk((select status from public.crm_conversations where id = c1) = 'open' and not exists (select 1 from public.crm_conversation_participants where conversation_id = c1), 'resposta recebida registrada em conversa encerrada: reabre e volta para a fila');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_messages where conversation_id = c1 and body = 'o contato respondeu por fora'), 'resposta recebida registrada: a mensagem foi gravada');

  -- ============ 7) histórico é só leitura e restrito ao CRM
  set local role authenticated; perform pg_temp.as_user(u_s1);
  select count(*) into n from public.crm_conversation_events where conversation_id = c1;
  rep := rep || pg_temp.chk(n >= 6, 'equipe do CRM lê o histórico');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$insert into public.crm_conversation_events (org_id, unit_id, conversation_id, kind) values (%L, %L, %L, 'assumed')$q$, v_org, ua, c1)) like '42501%', 'ninguém grava no histórico direto');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.crm_conversation_events set note = 'x'$q$) like '42501%', 'ninguém altera o histórico');
  rep := rep || pg_temp.chk(pg_temp.err($q$delete from public.crm_conversation_events$q$) like '42501%', 'ninguém apaga o histórico');
  reset role;
  set local role authenticated; perform pg_temp.as_user(u_out);
  select count(*) into n from public.crm_conversation_events;
  rep := rep || pg_temp.chk(n = 0, 'quem não é do CRM não vê o histórico');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_assume(%L, null)$q$, c5)) like '42501%', 'quem não é do CRM não assume');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_post(%L, 'outbound', 'x', true)$q$, c5)) like '42501%', 'quem não é do CRM não responde conversa na fila');
  reset role;
  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_assume(%L, null)$q$, c5)) like '42501%', 'anon não executa assumir');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.crm_conversation_release(%L)$q$, c5)) like '42501%', 'anon não executa devolver');
  reset role;
  raise exception E'RELATORIO_N67_HP_CHAT_S2_ATENDIMENTO (transação desfeita):%', rep;
end $$;
