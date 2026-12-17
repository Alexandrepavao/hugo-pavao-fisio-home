-- NOVO — N57: HP Chat (migration 252; a liberação gradual da 253 tem o teste N64 — aqui as contas de teste já nascem liberadas para a equipe) — WhatsApp Cloud API na central de Conversas. Transação sempre desfeita. Somente Dev/teste.
--  · isolamento: contato procurado SÓ na organização e na unidade da conta (inclui variação do nono dígito)
--  · eventos: persistidos com chave única, sem duplicidade, conteúdo bruto some ao terminar, retentativa até "dead", retenção de 14 dias
--  · status fora de ordem não regride; aceite da Meta = "accepted" (nunca "enviada"); evento de status que chega antes da mensagem é aplicado depois
--  · envio: mesmo clique/retentativa não duplica; janela de 24 h só conta mensagem vinda do WhatsApp; modelo só de utilidade, aprovado e com opt-in fora da janela
--  · permissões: participante/gestor da unidade; funções de servidor e tabelas internas inacessíveis a authenticated/anon
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create or replace function pg_temp.ev_m(pn text, wamid text, frm text, txt text, ts bigint default (extract(epoch from now())::bigint - 10), nm text default null, typ text default 'text') returns jsonb language sql as $$
  select jsonb_build_object('key', 'm:' || wamid, 'kind', 'message', 'phone_number_id', pn, 'payload', jsonb_build_object('wamid', wamid, 'from', frm, 'ts', ts::text, 'type', typ, 'text', txt, 'name', nm)) $$;
create or replace function pg_temp.ev_s(pn text, wamid text, st text, ts bigint default (extract(epoch from now())::bigint - 5), code text default null, title text default null) returns jsonb language sql as $$
  select jsonb_build_object('key', 's:' || wamid || ':' || st || ':' || ts, 'kind', 'status', 'phone_number_id', pn, 'payload', jsonb_build_object('wamid', wamid, 'status', st, 'ts', ts::text, 'error_code', code, 'error_title', title)) $$;
do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; ub uuid; uo uuid; pipe uuid; stg uuid; accA uuid; accB uuid; accO uuid;
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_s2 uuid := gen_random_uuid(); u_s3 uuid := gen_random_uuid(); u_phy uuid := gen_random_uuid();
  PA text := '700000000000001'; PB text := '700000000000002'; PO text := '700000000000003';
  p_a uuid; p_b uuid; p_o uuid; p_9 uuid; p_new uuid; p_nin uuid; p_bonly uuid; v_t timestamptz; c1 uuid; c_nin uuid; c_new uuid; r jsonb; r2 jsonb; n bigint; n2 bigint; j jsonb; x record;
  t_ok uuid; t_mkt uuid; t_pend uuid; t_uns uuid; t_two uuid; m1 uuid; m2 uuid; m3 uuid; m4 uuid; m_q uuid; m_s uuid; req uuid; rep text := ''; w text; st text; t0 bigint := extract(epoch from now())::bigint;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Outra organização N57', 'outra-org-n57') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade A (N57)', 'n57-a') returning id into ua;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade B (N57)', 'n57-b') returning id into ub;
  insert into public.units (org_id, name, slug) values (v_org2, 'Unidade Outra Org (N57)', 'n57-o') returning id into uo;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n57.local'),(u_s1,'authenticated','authenticated','s1@n57.local'),(u_s2,'authenticated','authenticated','s2@n57.local'),
    (u_s3,'authenticated','authenticated','s3@n57.local'),(u_phy,'authenticated','authenticated','ph@n57.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N57'),(u_s1, v_org, null, 'Comercial Um'),(u_s2, v_org, null, 'Comercial Dois'),
    (u_s3, v_org, null, 'Comercial B'),(u_phy, v_org, null, 'Fisio N57');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua),(v_org, u_s2, 'sales', ua),(v_org, u_s3, 'sales', ub),(v_org, u_phy, 'physio', ua);
  insert into public.pipelines (org_id, name, kind) values (v_org, 'Pacientes N57', 'patients') returning id into pipe;
  insert into public.pipeline_stages (org_id, pipeline_id, name, position, kind) values (v_org, pipe, 'Novo contato', 1, 'open') returning id into stg;
  insert into public.chat_accounts (org_id, unit_id, pipeline_id, phone_number_id, waba_id, display_phone, rollout) values (v_org, ua, pipe, PA, '800000000000001', '+1 555 000 0001', 'team') returning id into accA;
  insert into public.chat_accounts (org_id, unit_id, pipeline_id, phone_number_id, waba_id, rollout) values (v_org, ub, pipe, PB, '800000000000001', 'team') returning id into accB;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values (v_org2, uo, PO, '800000000000009', 'team') returning id into accO;

  -- o MESMO número cadastrado em unidade A, unidade B e outra organização; e um cadastro com 9º dígito (o WhatsApp entrega sem ele)
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana da Unidade A') returning id into p_a;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ub, 'Ana da Unidade B') returning id into p_b;
  insert into public.people (org_id, unit_id, full_name) values (v_org2, uo, 'Ana de Outra Org') returning id into p_o;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Nove da Unidade A') returning id into p_9;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Sem Janela A') returning id into p_nin;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p_a, 'phone', '(11) 98888-0001', true),(v_org, p_b, 'phone', '(11) 98888-0001', true),
    (v_org2, p_o, 'phone', '(11) 98888-0001', true),(v_org, p_9, 'phone', '(11) 97777-0003', true),(v_org, p_nin, 'phone', '(11) 96666-0005', true);
  -- modelos
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values
    (v_org, accA, 'confirmacao', 'pt_BR', 'UTILITY', 'APPROVED', 'Olá {{1}}, seu atendimento está confirmado.', 1, true) returning id into t_ok;
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values
    (v_org, accA, 'promocao', 'pt_BR', 'MARKETING', 'APPROVED', 'Oferta {{1}}', 1, true) returning id into t_mkt;
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values
    (v_org, accA, 'em_analise', 'pt_BR', 'UTILITY', 'PENDING', 'Olá {{1}}', 1, true) returning id into t_pend;
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values
    (v_org, accA, 'com_midia', 'pt_BR', 'UTILITY', 'APPROVED', 'Olá {{1}}', 1, false) returning id into t_uns;
  insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported) values
    (v_org, accA, 'duas_variaveis', 'pt_BR', 'UTILITY', 'APPROVED', 'Olá {{1}}, às {{2}}.', 2, true) returning id into t_two;

  -- ============ 1) isolamento do contato por telefone (organização e unidade)
  r := public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-IN1', '5511988880001', 'Olá, quero marcar uma avaliação', t0 - 60, 'Ana WhatsApp')));
  rep := rep || pg_temp.chk((r ->> 'new')::int = 1, 'evento de mensagem gravado');
  perform public.chat_events_drain(100);
  select id into c1 from public.crm_conversations where person_id = p_a and channel = 'whatsapp';
  rep := rep || pg_temp.chk(c1 is not null, 'mensagem do número X na conta da unidade A liga à pessoa da unidade A');
  select count(*) into n from public.crm_conversations where person_id in (p_b, p_o); rep := rep || pg_temp.chk(n = 0, 'o MESMO número cadastrado na unidade B e em outra organização NÃO recebe conversa');
  select count(*) into n from public.people p join public.person_contacts c on c.person_id = p.id where p.unit_id = ua and p.org_id = v_org and c.normalized = '5511988880001'; rep := rep || pg_temp.chk(n = 1, 'não criou pessoa duplicada na unidade A');
  select count(*) into n from public.crm_messages where conversation_id = c1 and direction = 'inbound' and delivery = 'whatsapp_cloud' and status = 'received'; rep := rep || pg_temp.chk(n = 1, 'mensagem recebida gravada como "recebida pelo WhatsApp"');
  r := public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PB, 'wamid.N57-IN2', '5511988880001', 'Oi pela unidade B')));
  perform public.chat_events_drain(100);
  select count(*) into n from public.crm_conversations where person_id = p_b; rep := rep || pg_temp.chk(n = 1, 'na conta da unidade B o mesmo número liga à pessoa da unidade B');
  select count(*) into n from public.crm_conversations where person_id = p_a; rep := rep || pg_temp.chk(n = 1, 'a conversa da unidade A continua uma só');
  -- número que só existe em outra unidade/organização → pessoa NOVA na unidade da conta
  insert into public.people (org_id, unit_id, full_name) values (v_org, ub, 'So na B') returning id into p_bonly;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p_bonly, 'phone', '(21) 96666-0009', true);
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-IN3', '5521966660009', 'Contato novo da A', t0 - 50, 'Contato Novo')));
  perform public.chat_events_drain(100);
  select count(*) into n from public.crm_conversations where person_id = p_bonly; rep := rep || pg_temp.chk(n = 0, 'número que existe só na unidade B NÃO é ligado à pessoa da B quando chega pela conta da A');
  select p.id into p_new from public.people p join public.person_contacts c on c.person_id = p.id where p.unit_id = ua and c.normalized = '5521966660009';
  rep := rep || pg_temp.chk(p_new is not null and (select full_name from public.people where id = p_new) = 'Contato Novo', 'cria pessoa nova na unidade da conta, com o nome do perfil do WhatsApp');
  select id into c_new from public.crm_conversations where person_id = p_new;
  rep := rep || pg_temp.chk(c_new is not null and not exists (select 1 from public.crm_conversation_participants where conversation_id = c_new), 'contato novo entra na FILA (sem responsável)');
  rep := rep || pg_temp.chk(exists (select 1 from public.person_kinds where person_id = p_new and kind = 'lead'), 'contato novo vira lead');
  rep := rep || pg_temp.chk(exists (select 1 from public.opportunities where person_id = p_new and source = 'WhatsApp' and unit_id = ua and pipeline_id = pipe), 'lead ganha oportunidade (origem WhatsApp) no funil da conta');
  rep := rep || pg_temp.chk(exists (select 1 from public.crm_tasks where person_id = p_new and kind = 'first_contact'), 'tarefa de primeiro contato criada para o responsável sugerido');
  -- 9º dígito
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-IN4', '551177770003', 'Sem o nono dígito')));
  perform public.chat_events_drain(100);
  select count(*) into n from public.crm_conversations where person_id = p_9; rep := rep || pg_temp.chk(n = 1, 'número entregue SEM o 9º dígito liga ao cadastro COM o 9º dígito (mesma unidade)');
  select count(*) into n from public.people where unit_id = ua and full_name like 'WhatsApp %'; rep := rep || pg_temp.chk(n = 0, 'e não cria pessoa duplicada');

  -- ============ 2) duplicidade e retenção de eventos
  r := public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-IN1', '5511988880001', 'Olá, quero marcar uma avaliação')));
  rep := rep || pg_temp.chk((r ->> 'duplicates')::int = 1 and (r ->> 'new')::int = 0, 'mesmo evento reenviado pela Meta é contado como duplicado');
  -- mesma wamid por outra chave de evento: o processamento também não duplica
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:forcado-N57', accA, 'message', pg_temp.ev_m(PA, 'wamid.N57-IN1', '5511988880001', 'dup') -> 'payload');
  perform public.chat_events_drain(100);
  select count(*) into n from public.crm_messages where provider_message_id = 'wamid.N57-IN1'; rep := rep || pg_temp.chk(n = 1, 'a mesma wamid nunca entra duas vezes (índice único + checagem)');
  select count(*) into n from public.chat_events where status = 'done' and payload is not null; rep := rep || pg_temp.chk(n = 0, 'conteúdo bruto do evento é apagado assim que ele termina');
  rep := rep || pg_temp.chk((select count(*) from public.chat_events where event_key = 'm:wamid.N57-IN1' and status = 'done') = 1, 'a chave do evento fica (idempotência) mesmo sem o conteúdo');
  r := public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m('999999999999999', 'wamid.N57-X1', '5511988880001', 'número desconhecido')));
  rep := rep || pg_temp.chk((r ->> 'ignored')::int = 1 and not exists (select 1 from public.chat_events where event_key = 'm:wamid.N57-X1'), 'evento de número não cadastrado é ignorado e não é gravado');
  -- evento com defeito: tenta de novo com espera e termina em "dead" sem travar a fila
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-BAD', 'abc', 'x')));
  perform public.chat_events_drain(100);
  select * into x from public.chat_events where event_key = 'm:wamid.N57-BAD';
  rep := rep || pg_temp.chk(x.status = 'failed' and x.attempts = 1 and x.payload is not null and x.next_attempt_at > now(), 'evento defeituoso fica "failed" com espera para nova tentativa (e mantém o conteúdo para reprocessar)');
  perform public.chat_events_drain(100); select attempts into n from public.chat_events where event_key = 'm:wamid.N57-BAD'; rep := rep || pg_temp.chk(n = 1, 'antes do prazo, a fila não tenta de novo');
  for n in 1..9 loop update public.chat_events set next_attempt_at = now() where event_key = 'm:wamid.N57-BAD' and status = 'failed'; perform public.chat_events_drain(100); end loop;
  select * into x from public.chat_events where event_key = 'm:wamid.N57-BAD'; rep := rep || pg_temp.chk(x.status = 'dead' and x.attempts = 8, 'depois de 8 tentativas o evento vira "dead"');
  update public.chat_events set received_at = now() - interval '15 days' where event_key = 'm:wamid.N57-BAD'; perform private.chat_events_purge();
  select * into x from public.chat_events where event_key = 'm:wamid.N57-BAD'; rep := rep || pg_temp.chk(x.payload is null and x.status = 'dead', 'aos 14 dias o conteúdo bruto é apagado, mesmo de evento nunca processado');
  update public.chat_events set received_at = now() - interval '31 days' where event_key = 'm:wamid.N57-BAD'; perform private.chat_events_purge();
  rep := rep || pg_temp.chk(not exists (select 1 from public.chat_events where event_key = 'm:wamid.N57-BAD'), 'aos 30 dias a própria chave é removida');

  -- ============ 3) janela de 24 h: só mensagem vinda do WhatsApp conta
  select last_customer_message_at into v_t from public.crm_conversations where id = c1; rep := rep || pg_temp.chk(v_t is not null and private.chat_window_open(c1), 'mensagem recebida abre a janela de 24 h');
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-OLD', '5511988880001', 'mensagem mais antiga que chegou depois', t0 - 3600)));
  perform public.chat_events_drain(100);
  rep := rep || pg_temp.chk((select last_message_preview from public.crm_conversations where id = c1) = 'Olá, quero marcar uma avaliação', 'mensagem antiga que chega fora de ordem não troca a prévia da conversa');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  c_nin := public.crm_conversation_open(p_nin, null); perform public.crm_conversation_join(c1);
  perform public.crm_conversation_post(c_nin, 'inbound', 'resposta registrada à mão', false);
  rep := rep || pg_temp.chk((select last_customer_message_at from public.crm_conversations where id = c_nin) is null and not private.chat_window_open(c_nin), 'resposta registrada à mão NÃO abre a janela de 24 h');
  perform public.crm_conversation_post(c_nin, 'outbound', 'wa.me manual', true);
  rep := rep || pg_temp.chk((select delivery from public.crm_messages where conversation_id = c_nin and body = 'wa.me manual') = 'whatsapp_opened', 'o fluxo manual wa.me continua funcionando e continua "WhatsApp aberto, sem confirmação"');
  r := public.chat_send_prepare(c_nin, gen_random_uuid(), 'text', 'texto livre fora da janela');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean = false and r ->> 'reason' = 'janela_fechada', 'texto livre fora da janela é bloqueado pelo banco');
  select count(*) into n from public.crm_messages where conversation_id = c_nin and delivery = 'whatsapp_cloud'; rep := rep || pg_temp.chk(n = 0, 'e nada é gravado quando bloqueado');

  -- ============ 4) opt-in e modelos fora da janela
  r := public.chat_send_prepare(c_nin, gen_random_uuid(), 'template', null, t_ok, '["Bia"]');
  rep := rep || pg_temp.chk(r ->> 'reason' = 'sem_autorizacao', 'modelo de utilidade fora da janela SEM opt-in registrado é bloqueado');
  perform public.chat_opt_in_set(p_nin, true, 'presencial', 'combinado na recepção');
  r := public.chat_send_prepare(c_nin, gen_random_uuid(), 'template', null, t_mkt, '["x"]'); rep := rep || pg_temp.chk(r ->> 'reason' = 'modelo', 'modelo de MARKETING é recusado mesmo com opt-in');
  r := public.chat_send_prepare(c_nin, gen_random_uuid(), 'template', null, t_pend, '["x"]'); rep := rep || pg_temp.chk(r ->> 'reason' = 'modelo', 'modelo não aprovado é recusado');
  r := public.chat_send_prepare(c_nin, gen_random_uuid(), 'template', null, t_uns, '["x"]'); rep := rep || pg_temp.chk(r ->> 'reason' = 'modelo', 'modelo com recurso não suportado é recusado');
  r := public.chat_send_prepare(c_nin, gen_random_uuid(), 'template', null, t_two, '["só uma"]'); rep := rep || pg_temp.chk(r ->> 'reason' = 'variaveis', 'quantidade errada de variáveis é recusada');
  r := public.chat_send_prepare(c_nin, gen_random_uuid(), 'template', null, t_ok, '["a\nb"]'); rep := rep || pg_temp.chk(r ->> 'reason' = 'variaveis', 'variável com quebra de linha é recusada');
  req := gen_random_uuid(); r := public.chat_send_prepare(c_nin, req, 'template', null, t_ok, '["Bia"]');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'to' = '5511966660005' and r ->> 'phone_number_id' = PA and r ->> 'template_name' = 'confirmacao' and r ->> 'text' = 'Olá Bia, seu atendimento está confirmado.', 'com opt-in, modelo de utilidade é preparado com o texto renderizado e o destino do cadastro');
  select * into x from public.crm_messages where id = (r ->> 'message_id')::uuid;
  rep := rep || pg_temp.chk(x.status = 'queued' and x.message_type = 'template' and x.direction = 'outbound' and x.author_user_id = u_s1, 'a mensagem nasce "na fila", sem declarar envio');
  -- dentro da janela, o modelo não exige opt-in explícito
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'template', null, t_ok, '["Ana"]'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'dentro da janela o modelo é permitido sem opt-in explícito (o contato escreveu primeiro)');
  reset role;

  -- ============ 5) descadastro por palavra-chave
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-STOP', '5511988880001', ' parar ', t0 - 30)));
  perform public.chat_events_drain(100);
  rep := rep || pg_temp.chk((select opted_out_at is not null from public.chat_contact_state where person_id = p_a), 'palavra-chave PARAR registra o descadastro');
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-CANC', '5511988880001', 'quero cancelar minha consulta de quinta', t0 - 20)));
  perform public.chat_events_drain(100);
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-CANC2', '5511988880001', 'cancelar', t0 - 19)));
  perform public.chat_events_drain(100);
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages where conversation_id = c1 and direction = 'system' and body like '%palavra-chave%') = 1, 'frase com "cancelar" não é tratada como descadastro (só a mensagem inteira PARAR/STOP/SAIR)');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.crm_conversation_join(c1);
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'resposta'); rep := rep || pg_temp.chk(r ->> 'reason' = 'descadastrado', 'contato descadastrado: texto bloqueado');
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'template', null, t_ok, '["Ana"]'); rep := rep || pg_temp.chk(r ->> 'reason' = 'descadastrado', 'contato descadastrado: modelo bloqueado');
  perform public.chat_opt_in_set(p_a, true, 'pedido_do_contato', 'pediu para voltar');
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'bem-vinda de volta'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'nova autorização registrada pelo atendente reativa o envio');
  reset role;

  -- ============ 6) envio: sem duplicidade e sem "enviada" prematura
  set local role authenticated; perform pg_temp.as_user(u_s1);
  req := gen_random_uuid(); r := public.chat_send_prepare(c1, req, 'text', 'Olá, tudo bem?'); m1 := (r ->> 'message_id')::uuid;
  r2 := public.chat_send_prepare(c1, req, 'text', 'Olá, tudo bem?');
  rep := rep || pg_temp.chk((r2 ->> 'duplicate')::boolean and (r2 ->> 'message_id')::uuid = m1, 'mesmo clique/retentativa (mesmo request_id) devolve a mesma mensagem');
  r2 := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'Olá, tudo bem?');
  rep := rep || pg_temp.chk((r2 ->> 'duplicate')::boolean and (r2 ->> 'message_id')::uuid = m1, 'mesmo texto, mesma pessoa, em 10 s, com outro identificador: também não duplica');
  select count(*) into n from public.crm_messages where conversation_id = c1 and body = 'Olá, tudo bem?'; rep := rep || pg_temp.chk(n = 1, 'só UMA mensagem foi criada');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_send_begin(%L)', m1)) like '42501%', 'atendente não consegue iniciar o envio (só o servidor)');
  reset role;
  rep := rep || pg_temp.chk(public.chat_send_begin(m1) and not public.chat_send_begin(m1), 'só UMA chamada assume o envio (queued → sending); a segunda recebe "não"');
  perform public.chat_send_accepted(m1, 'wamid.N57-OUT1');
  select * into x from public.crm_messages where id = m1;
  rep := rep || pg_temp.chk(x.status = 'accepted' and x.provider_message_id = 'wamid.N57-OUT1', 'aceite da Graph API = "accepted" (aguardando confirmação), NÃO "enviada"');
  rep := rep || pg_temp.chk(not exists (select 1 from public.interactions where person_id = p_a and channel = 'whatsapp' and summary like 'WhatsApp enviado e confirmado%'), 'e ainda não entra no histórico do lead como enviada');

  -- ============ 7) status fora de ordem: nunca regride
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_s(PA, 'wamid.N57-OUT1', 'read', t0 + 30), pg_temp.ev_s(PA, 'wamid.N57-OUT1', 'delivered', t0 + 20), pg_temp.ev_s(PA, 'wamid.N57-OUT1', 'sent', t0 + 10)));
  perform public.chat_events_drain(100);
  select * into x from public.crm_messages where id = m1; rep := rep || pg_temp.chk(x.status = 'read', 'lida chegou ANTES de entregue e enviada: a mensagem continua "lida"');
  select * into x from public.chat_message_status where provider_message_id = 'wamid.N57-OUT1';
  rep := rep || pg_temp.chk(x.sent_at is not null and x.delivered_at is not null and x.read_at is not null, 'os horários de cada etapa ficam registrados mesmo fora de ordem');
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_s(PA, 'wamid.N57-OUT1', 'failed', t0 + 40, '131026', 'Message undeliverable')));
  perform public.chat_events_drain(100);
  select * into x from public.crm_messages where id = m1; rep := rep || pg_temp.chk(x.status = 'read' and x.error_code is null, 'falha atrasada não derruba uma mensagem já lida');
  rep := rep || pg_temp.chk((select count(*) from public.interactions where person_id = p_a and channel = 'whatsapp' and summary like 'WhatsApp enviado e confirmado%') = 1, 'a confirmação entra UMA vez no histórico do lead (último contato)');
  -- falhou depois de enviada → falha prevalece sobre "sent" atrasado
  set local role authenticated; perform pg_temp.as_user(u_s1); r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'segunda mensagem'); m2 := (r ->> 'message_id')::uuid; reset role;
  perform public.chat_send_begin(m2); perform public.chat_send_accepted(m2, 'wamid.N57-OUT2');
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_s(PA, 'wamid.N57-OUT2', 'failed', t0 + 50, '131026', 'Message undeliverable'), pg_temp.ev_s(PA, 'wamid.N57-OUT2', 'sent', t0 + 45)));
  perform public.chat_events_drain(100);
  select * into x from public.crm_messages where id = m2; rep := rep || pg_temp.chk(x.status = 'failed' and x.error_code = '131026', 'falha mais nova que "enviada" prevalece, com o código da Meta');
  -- status que chega ANTES de a mensagem ser registrada
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_s(PA, 'wamid.N57-EARLY', 'sent', t0 + 60), pg_temp.ev_s(PA, 'wamid.N57-EARLY', 'delivered', t0 + 61)));
  perform public.chat_events_drain(100);
  set local role authenticated; perform pg_temp.as_user(u_s1); r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'terceira mensagem'); m3 := (r ->> 'message_id')::uuid; reset role;
  perform public.chat_send_begin(m3); perform public.chat_send_accepted(m3, 'wamid.N57-EARLY');
  select status into st from public.crm_messages where id = m3; rep := rep || pg_temp.chk(st = 'delivered', 'status que chegou antes do registro da mensagem é aplicado quando o aceite é gravado');
  -- falhas do envio
  set local role authenticated; perform pg_temp.as_user(u_s1); r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'quarta mensagem'); m4 := (r ->> 'message_id')::uuid; reset role;
  perform public.chat_send_begin(m4); perform public.chat_send_failed(m4, '131030', 'Número fora da lista de testes.');
  select * into x from public.crm_messages where id = m4; rep := rep || pg_temp.chk(x.status = 'failed' and x.error_code = '131030', 'recusa da Meta marca a mensagem como "falhou" com o motivo');
  perform public.chat_send_accepted(m4, 'wamid.N57-LATE'); select status into st from public.crm_messages where id = m4; rep := rep || pg_temp.chk(st = 'failed', 'uma falha registrada não é revertida por um aceite tardio');

  -- ============ 8) envios presos
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, author_user_id, chat_account_id, created_at)
    values (v_org, ua, c1, 'outbound', 'presa na fila', 'whatsapp_cloud', 'whatsapp_cloud', 'queued', now() - interval '10 minutes', 'text', u_s1, accA, now() - interval '10 minutes') returning id into m_q;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, author_user_id, chat_account_id, created_at)
    values (v_org, ua, c1, 'outbound', 'presa enviando', 'whatsapp_cloud', 'whatsapp_cloud', 'sending', now() - interval '10 minutes', 'text', u_s1, accA, now() - interval '10 minutes') returning id into m_s;
  perform public.chat_events_drain(10);
  rep := rep || pg_temp.chk((select error_code from public.crm_messages where id = m_q) = 'nao_enviada' and (select error_code from public.crm_messages where id = m_s) = 'nao_confirmada', 'envio preso vira "falhou" (na fila = não enviada; enviando = não confirmada) e NUNCA é reenviado sozinho');

  -- ============ 9) permissões
  set local role authenticated; perform pg_temp.as_user(u_s3);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_send_prepare(%L, gen_random_uuid(), ''text'', ''x'')', c1)) like '42501%', 'comercial de OUTRA unidade não envia na conversa');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_conversation_state(%L)', c1)) like '42501%', 'nem consulta janela/modelos da conversa');
  select count(*) into n from public.crm_messages where conversation_id = c1; rep := rep || pg_temp.chk(n = 0, 'e não lê as mensagens (RLS)');
  perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_send_prepare(%L, gen_random_uuid(), ''text'', ''x'')', c1)) like '42501%', 'comercial da unidade que NÃO está na conversa precisa entrar nela antes de enviar');
  perform pg_temp.as_user(u_phy);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_send_prepare(%L, gen_random_uuid(), ''text'', ''x'')', c1)) like '42501%', 'fisioterapeuta não envia pelo CRM');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_conversation_state(%L)', c1)) like '42501%', 'fisioterapeuta não vê estado da conversa do CRM');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_send_prepare(%L, gen_random_uuid(), ''text'', ''x'')', c1)) like '42501%assuma a conversa%', 'gestor não envia em conversa de atendente sem assumir (Sprint 02.2)');
  perform public.crm_conversation_assume(c1, (select user_id from public.crm_conversation_participants where conversation_id = c1 and role = 'owner'));
  r := public.chat_send_prepare(c1, gen_random_uuid(), 'text', 'resposta do gestor'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'gestor envia em conversa da unidade depois de assumir');
  perform pg_temp.as_user(u_s1);
  j := public.chat_conversation_state(c1);
  rep := rep || pg_temp.chk((j ->> 'enabled')::boolean and (j ->> 'window_open')::boolean is not null and jsonb_array_length(j -> 'templates') = 2 and (j -> 'templates') @> '[{"name":"confirmacao"}]'::jsonb and not ((j -> 'templates') @> '[{"name":"promocao"}]'::jsonb),
    'estado da conversa lista só modelos aprovados, de utilidade e suportados');
  rep := rep || pg_temp.chk(pg_temp.err('select count(*) from public.chat_events') like '42501%', 'authenticated não lê a fila de eventos');
  rep := rep || pg_temp.chk(pg_temp.err('select count(*) from public.chat_accounts') like '42501%' and pg_temp.err('select count(*) from public.chat_message_status') like '42501%' and pg_temp.err('select count(*) from public.chat_templates') like '42501%' and pg_temp.err('select count(*) from public.chat_contact_state') like '42501%', 'nem contas, status, modelos ou permissões de contato (tudo via funções)');
  foreach st in array array['public.chat_events_enqueue(''[]''::jsonb)', 'public.chat_events_drain(1)', 'public.chat_send_accepted(gen_random_uuid(), ''wamid.x12345'')', 'public.chat_send_failed(gen_random_uuid(), ''x'', ''y'')', 'public.chat_templates_sync(gen_random_uuid(), ''[]''::jsonb)'] loop
    rep := rep || pg_temp.chk(pg_temp.err('select ' || st) like '42501%', 'authenticated não executa função de servidor: ' || split_part(st, '(', 1));
  end loop;
  reset role; set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err('select public.chat_events_enqueue(''[]''::jsonb)') like '42501%' and pg_temp.err(format('select public.chat_send_prepare(%L, gen_random_uuid(), ''text'', ''x'')', c1)) like '42501%' and pg_temp.err('select public.chat_overview()') like '42501%', 'anônimo não executa nenhuma função do HP Chat');
  reset role;

  -- ============ 10) administração
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_account_save(%L, ''700000000000010'', ''800000000000001'')', ua)) like '42501%', 'comercial não cadastra conta do HP Chat');
  rep := rep || pg_temp.chk(pg_temp.err('select public.chat_overview()') like '42501%', 'nem vê a visão geral');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(public.chat_account_save(ua, '700000000000010', '800000000000001', '+1 555 000 0010', pipe, true, true) is not null, 'gestor cadastra conta (número → unidade)');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_account_save(%L, ''700000000000011'', ''800000000000001'')', uo)) like '%unidade inválida%', 'unidade de outra organização é recusada');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.chat_account_save(%L, %L, ''800000000000001'')', ua, PO)) like '%outra organização%', 'número já cadastrado por outra organização é recusado');
  j := public.chat_overview(); rep := rep || pg_temp.chk(jsonb_array_length(j -> 'accounts') >= 3 and not (j::text like '%wamid%'), 'visão geral lista contas da organização, sem conteúdo de mensagens');
  reset role;

  -- ============ 11) fila, não lidas e reabertura
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(exists (select 1 from jsonb_array_elements(public.crm_conversations_inbox('queue')) e where (e ->> 'id')::uuid = c_new), 'contato novo aparece na aba "Fila" da caixa de entrada');
  perform public.crm_conversation_mark_read(c1); perform public.crm_conversation_set_status(c1, 'resolved');
  reset role;
  perform public.chat_events_enqueue(jsonb_build_array(pg_temp.ev_m(PA, 'wamid.N57-AGAIN', '5511988880001', 'Voltei, pode me ajudar?', t0 + 100)));
  perform public.chat_events_drain(100);
  rep := rep || pg_temp.chk((select status from public.crm_conversations where id = c1) = 'open', 'mensagem nova reabre conversa resolvida');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(public.crm_conversations_unread() >= 1 and exists (select 1 from jsonb_array_elements(public.crm_conversations_inbox('mine')) e where (e ->> 'id')::uuid = c1 and (e ->> 'unread')::boolean), 'mensagem recebida conta como não lida para quem está na conversa');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.crm_messages where conversation_id = c1 and delivery in ('registered','whatsapp_opened') and direction = 'system') >= 1, 'a trilha de sistema da conversa existente foi preservada');

  raise exception E'RELATORIO_N57_HP_CHAT (transação desfeita):%', rep;
end $$;
