-- NOVO — N69: HP Chat Sprint 02.4 (migration 257) — arquivos (imagem, documento, vídeo, áudio). Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $$
declare
  v_org uuid; ua uuid; acc uuid; r jsonb; rep text := ''; n int; e text; ev public.chat_events;
  p1 uuid; p2 uuid; p3 uuid; c1 uuid; c2 uuid; c3 uuid; pipe uuid; stg uuid; m1 uuid; m2 uuid; m3 uuid; msg uuid; path1 text; k bigint;
  u_mgr uuid := gen_random_uuid(); u_s1 uuid := gen_random_uuid(); u_s2 uuid := gen_random_uuid(); u_out uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N69', 'n69-a') returning id into ua;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n69.local'),(u_s1,'authenticated','authenticated','s1@n69.local'),(u_s2,'authenticated','authenticated','s2@n69.local'),(u_out,'authenticated','authenticated','o@n69.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N69'),(u_s1, v_org, null, 'Comercial Um N69'),(u_s2, v_org, null, 'Comercial Dois N69'),(u_out, v_org, null, 'Sem papel N69');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_s1, 'sales', ua),(v_org, u_s2, 'sales', ua);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values (v_org, ua, '710000000000069', '810000000000069', 'team') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N69') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Bruno N69') returning id into p2;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Carla N69') returning id into p3;
  insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (v_org, p1, 'phone', '+5511988690001', true),(v_org, p2, 'phone', '+5511988690002', true),(v_org, p3, 'phone', '+5511988690003', true);
  -- c1: com o comercial um, janela ABERTA · c2: com o comercial um, janela FECHADA · c3: na fila
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, 'whatsapp', now() - interval '1 hour', now() - interval '1 hour', now() - interval '1 hour') returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p2, 'whatsapp', now() - interval '3 days', now() - interval '3 days', now() - interval '3 days') returning id into c2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p3, 'whatsapp', now() - interval '2 hours', now() - interval '2 hours', now() - interval '2 hours') returning id into c3;
  insert into public.crm_conversation_participants (conversation_id, user_id, role) values (c1, u_s1, 'owner'),(c2, u_s1, 'owner');

  -- ============ 1) estrutura e regras de base
  rep := rep || pg_temp.chk((select relrowsecurity from pg_class where oid = 'public.chat_media'::regclass) and (select relrowsecurity from pg_class where oid = 'public.chat_settings'::regclass), 'chat_media e chat_settings com RLS ligada');
  rep := rep || pg_temp.chk((select not public and file_size_limit = 20971520 from storage.buckets where id = 'chat-media'), 'bucket chat-media é PRIVADO e limitado a 20 MB');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_settings set media_auto_delete = true$q$) like '23514%', 'exclusão automática de arquivos NÃO pode ser ligada (CHECK no banco)');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_settings set media_max_bytes = 52428800$q$) like '23514%', 'o limite por arquivo não passa de 20 MB');
  rep := rep || pg_temp.chk((select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'chat_media') = 1, 'estado dos arquivos vai ao tempo real');
  rep := rep || pg_temp.chk(private.chat_media_kind('image/png') = 'image' and private.chat_media_kind('image/webp') is null and private.chat_media_kind('audio/ogg; codecs=opus') = 'audio'
    and private.chat_media_kind('text/html') is null and private.chat_media_kind('image/svg+xml') is null and private.chat_media_kind('application/zip') is null, 'tipos aceitos para envio: só os do WhatsApp (nada de html, svg, zip, webp)');
  rep := rep || pg_temp.chk(private.chat_media_max('image') = 5242880 and private.chat_media_max('video') = 16777216 and private.chat_media_max('audio') = 16777216 and private.chat_media_max('document') = 20971520, 'limites: imagem 5 MB, vídeo/áudio 16 MB, documento 20 MB (interno)');

  -- ============ 2) ENVIO: reservar → (subir) → confirmar → preparar
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_media_begin(c1, 'Foto do exame.jpg', 'image/jpeg', 120000, false);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'bucket' = 'chat-media' and (r ->> 'path') like '%' || c1::text || '/%.jpg', 'atendente da conversa reserva o arquivo (caminho dentro da conversa)');
  m1 := (r ->> 'media_id')::uuid; path1 := r ->> 'path';
  rep := rep || pg_temp.chk((select status = 'pending' and direction = 'outbound' and created_by = u_s1 and filename = 'Foto do exame.jpg' from public.chat_media where id = m1), 'arquivo nasce pendente, de saída, do autor');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  rep := rep || pg_temp.chk(public.chat_media_begin(c1, 'grande.jpg', 'image/jpeg', 6291456, false) ->> 'reason' = 'tamanho', 'imagem de 6 MB é recusada (limite da API: 5 MB) com motivo');
  rep := rep || pg_temp.chk(public.chat_media_begin(c1, 'grande.pdf', 'application/pdf', 20971521, false) ->> 'reason' = 'tamanho', 'documento acima de 20 MB é recusado');
  rep := rep || pg_temp.chk(public.chat_media_begin(c1, 'pagina.html', 'text/html', 1000, false) ->> 'reason' = 'tipo', 'tipo não aceito (html) é recusado');
  rep := rep || pg_temp.chk(public.chat_media_begin(c1, 'vazio.pdf', 'application/pdf', 0, false) ->> 'reason' = 'vazio', 'arquivo vazio é recusado');
  rep := rep || pg_temp.chk((public.chat_media_begin(c3, 'x.png', 'image/png', 10, false) ->> 'ok')::boolean, 'conversa da fila: responder (com arquivo) assume, como no texto');
  perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_media_begin(%L, 'x.png', 'image/png', 10, false)$q$, c1)) like '42501%', 'conversa que está com outra pessoa: não reserva arquivo sem assumir');
  perform pg_temp.as_user(u_s1);
  r := public.chat_media_complete(m1);
  reset role;
  rep := rep || pg_temp.chk(r ->> 'reason' = 'nao_enviado', 'confirmar sem o arquivo ter chegado ao armazenamento é recusado');
  -- simula o envio do arquivo para o bucket (a tela faz isso com a sessão do usuário)
  insert into storage.objects (bucket_id, name, metadata) values ('chat-media', path1, jsonb_build_object('size', 120000, 'mimetype', 'image/jpeg'));
  set local role authenticated; perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_media_complete(%L)$q$, m1)) like '42501%', 'outra pessoa não confirma o arquivo alheio');
  perform pg_temp.as_user(u_s1);
  r := public.chat_media_complete(m1);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (select status = 'stored' and size_bytes = 120000 from public.chat_media where id = m1), 'confirmação lê o tamanho REAL do armazenamento e marca como pronto');

  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_send_prepare_media(c1, gen_random_uuid(), m1, 'Resultado do exame');
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'kind' = 'media' and r -> 'media' ->> 'type' = 'image' and r -> 'media' ->> 'path' = path1 and r ->> 'caption' = 'Resultado do exame' and r ->> 'to' = '5511988690001', 'preparar envio: devolve destino, tipo, caminho e legenda');
  msg := (r ->> 'message_id')::uuid;
  rep := rep || pg_temp.chk((select direction = 'outbound' and message_type = 'image' and status = 'queued' and body = 'Resultado do exame' and author_user_id = u_s1 from public.crm_messages where id = msg), 'mensagem registrada na fila (tipo imagem, legenda como texto)');
  rep := rep || pg_temp.chk((select message_id = msg from public.chat_media where id = m1), 'arquivo fica ligado à mensagem');
  rep := rep || pg_temp.chk((select last_message_preview = 'Resultado do exame' from public.crm_conversations where id = c1), 'prévia da conversa usa a legenda');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_send_prepare_media(c1, gen_random_uuid(), m1, null);
  rep := rep || pg_temp.chk(r ->> 'reason' = 'arquivo', 'o mesmo arquivo não é enviado duas vezes com outro identificador');
  reset role;
  select count(*) into n from public.crm_messages where conversation_id = c1 and message_type = 'image'; rep := rep || pg_temp.chk(n = 1, 'continua uma única mensagem de imagem');

  -- identificador repetido (duplo clique) → duplicado, sem nova mensagem
  select client_request_id::text into e from public.crm_messages where id = msg;
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_send_prepare_media(c1, e::uuid, m1, null); reset role;
  rep := rep || pg_temp.chk((r ->> 'duplicate')::boolean, 'mesmo clique repetido: duplicado, nada novo');

  -- áudio: sem legenda; janela fechada: recusa
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_media_begin(c1, 'voz.m4a', 'audio/mp4', 50000, true); m2 := (r ->> 'media_id')::uuid; reset role;
  insert into storage.objects (bucket_id, name, metadata) values ('chat-media', r ->> 'path', jsonb_build_object('size', 50000));
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.chat_media_complete(m2);
  r := public.chat_send_prepare_media(c1, gen_random_uuid(), m2, 'legenda em áudio'); rep := rep || pg_temp.chk(r ->> 'reason' = 'legenda', 'áudio não aceita legenda');
  r := public.chat_send_prepare_media(c1, gen_random_uuid(), m2, null); reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r -> 'media' ->> 'voice' = 'true' and (select body from public.crm_messages where id = (r ->> 'message_id')::uuid) = '[mensagem de voz enviada]', 'mensagem de voz: enviada sem legenda e com rótulo próprio');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_media_begin(c2, 'laudo.pdf', 'application/pdf', 90000, false); m3 := (r ->> 'media_id')::uuid; reset role;
  insert into storage.objects (bucket_id, name, metadata) values ('chat-media', r ->> 'path', jsonb_build_object('size', 90000));
  set local role authenticated; perform pg_temp.as_user(u_s1);
  perform public.chat_media_complete(m3);
  r := public.chat_send_prepare_media(c2, gen_random_uuid(), m3, null); reset role;
  rep := rep || pg_temp.chk(r ->> 'reason' = 'janela_fechada', 'janela de 24 h fechada: arquivo não é enviado (só modelo)');
  rep := rep || pg_temp.chk((select message_id is null from public.chat_media where id = m3), 'e o arquivo continua livre (nenhuma mensagem criada)');

  -- ============ 3) RECEBIMENTO: o aviso da Meta vira mensagem + arquivo pendente
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N69IMG1', acc, 'message', jsonb_build_object('wamid','wamid.N69IMG1','from','5511988690003','ts', extract(epoch from now())::bigint::text,'type','image','text','Veja o exame',
    'media', jsonb_build_object('id','123456780000001','mime','image/jpeg','sha256','abc=','filename',null,'voice',false))) returning * into ev;
  perform private.chat_apply_message(ev);
  select count(*) into n from public.chat_media where provider_media_id = '123456780000001';
  rep := rep || pg_temp.chk(n = 1 and (select status = 'pending' and direction = 'inbound' and media_type = 'image' and mime = 'image/jpeg' and conversation_id = c3 and storage_path like v_org::text || '/' || ua::text || '/' || c3::text || '/%.jpg' from public.chat_media where provider_media_id = '123456780000001'), 'imagem recebida: registro pendente, na conversa certa, caminho previsível');
  rep := rep || pg_temp.chk((select body = 'Veja o exame' and message_type = 'image' and direction = 'inbound' from public.crm_messages where provider_message_id = 'wamid.N69IMG1'), 'legenda vira o texto da mensagem');
  rep := rep || pg_temp.chk((select message_id = (select id from public.crm_messages where provider_message_id = 'wamid.N69IMG1') from public.chat_media where provider_media_id = '123456780000001'), 'arquivo ligado à mensagem recebida');
  perform private.chat_apply_message(ev);
  select count(*) into n from public.chat_media where provider_media_id = '123456780000001'; rep := rep || pg_temp.chk(n = 1, 'o mesmo aviso aplicado de novo não duplica o arquivo');
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N69DOC1', acc, 'message', jsonb_build_object('wamid','wamid.N69DOC1','from','5511988690003','ts', extract(epoch from now())::bigint::text,'type','document','text',null,
    'media', jsonb_build_object('id','123456780000002','mime','application/pdf','filename','laudo.pdf'))) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select body = '[documento recebido]' from public.crm_messages where provider_message_id = 'wamid.N69DOC1') and (select filename = 'laudo.pdf' from public.chat_media where provider_media_id = '123456780000002'), 'documento sem legenda: marcador automático e nome do arquivo guardado');
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N69IMG2', acc, 'message', jsonb_build_object('wamid','wamid.N69IMG2','from','5511988690003','ts', extract(epoch from now())::bigint::text,'type','image','text',null,
    'media', jsonb_build_object('id','../../etc/passwd','mime','image/jpeg'))) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where conversation_id = c3 and direction = 'inbound') = 2, 'identificador de arquivo inválido: nenhum arquivo é registrado');

  -- fila de download: só o servidor
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_media_pending(5)$q$) like '42501%' and pg_temp.err($q$select public.chat_media_quota_ok(null, 1)$q$) like '42501%'
    and pg_temp.err(format($q$select public.chat_media_mark(%L, 'stored')$q$, m1)) like '42501%', 'usuário (mesmo gestor) NÃO executa as funções do servidor de arquivos');
  reset role;
  r := public.chat_media_pending(10);
  rep := rep || pg_temp.chk(jsonb_array_length(r) = 2 and (select count(*) from public.chat_media where status = 'downloading' and direction = 'inbound') = 2, 'o servidor reserva os arquivos pendentes (2) e marca como baixando');
  rep := rep || pg_temp.chk(jsonb_array_length(public.chat_media_pending(10)) = 0, 'reservados não são entregues duas vezes');
  update public.chat_media set claimed_at = now() - interval '10 minutes' where provider_media_id = '123456780000001';
  rep := rep || pg_temp.chk(jsonb_array_length(public.chat_media_pending(10)) = 1, 'reserva esquecida há mais de 5 min volta para a fila (tentativa 2)');
  -- marcar como pronto sem o arquivo no armazenamento → falha honesta
  select id into m1 from public.chat_media where provider_media_id = '123456780000001';
  perform public.chat_media_mark(m1, 'stored', 1000);
  rep := rep || pg_temp.chk((select status = 'failed' and error_text like '%não chegou%' from public.chat_media where id = m1), 'marcar como pronto sem o arquivo no armazenamento vira falha (não finge sucesso)');
  -- tentar de novo (quem lê a conversa)
  set local role authenticated; perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_media_retry(%L)$q$, m1)) is null, 'quem tem papel do CRM na unidade pode pedir para tentar de novo');
  perform pg_temp.as_user(u_out);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_media_retry(%L)$q$, m1)) like '42501%', 'sem papel do CRM: não pode');
  reset role;
  rep := rep || pg_temp.chk((select status = 'pending' and attempts = 0 from public.chat_media where id = m1), 'tentar de novo zera as tentativas e recoloca na fila');
  perform public.chat_media_pending(1);
  insert into storage.objects (bucket_id, name, metadata) select 'chat-media', storage_path, jsonb_build_object('size', 4321) from public.chat_media where id = m1;
  perform public.chat_media_mark(m1, 'stored', 1, null, 'image/jpeg');
  rep := rep || pg_temp.chk((select status = 'stored' and size_bytes = 4321 and stored_at is not null from public.chat_media where id = m1), 'baixado e guardado: usa o tamanho real do armazenamento');
  select id into m2 from public.chat_media where provider_media_id = '123456780000002';
  perform public.chat_media_mark(m2, 'too_large', 25000000, 'Arquivo de 23.8 MB acima do limite de 20 MB.');
  rep := rep || pg_temp.chk((select status = 'too_large' and size_bytes = 25000000 and filename = 'laudo.pdf' from public.chat_media where id = m2), 'arquivo acima do limite: só registra recebimento e metadados (tipo, nome, tamanho)');
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where id = m2 and direction = 'inbound' and status = 'too_large') = 1 and not exists (select 1 from storage.objects where bucket_id = 'chat-media' and name = (select storage_path from public.chat_media where id = m2)), 'e nada foi guardado no armazenamento');

  -- ============ 4) QUEM VÊ O QUÊ
  set local role authenticated; perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where conversation_id = c3 and direction = 'inbound') = 2, 'comercial da unidade lê os arquivos da conversa');
  rep := rep || pg_temp.chk((select count(*) from storage.objects where bucket_id = 'chat-media' and name = (select storage_path from public.chat_media where id = m1)) = 1, '… e o objeto pronto no armazenamento (para gerar o endereço temporário)');
  rep := rep || pg_temp.chk(pg_temp.err($q$insert into public.chat_media (org_id, unit_id, conversation_id, direction, media_type, mime, storage_path) select org_id, unit_id, id, 'outbound', 'image', 'image/png', 'x/y/z.png' from public.crm_conversations limit 1$q$) like '42501%', 'ninguém grava em chat_media direto (só pelas funções)');
  rep := rep || pg_temp.chk(pg_temp.err($q$update public.chat_media set status = 'stored'$q$) like '42501%', 'nem altera');
  perform pg_temp.as_user(u_out);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media) = 0 and (select count(*) from storage.objects where bucket_id = 'chat-media') = 0, 'usuário sem papel do CRM não vê metadados nem objetos');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_storage_overview()$q$) like '42501%', 'consumo de armazenamento: só administrador');
  perform pg_temp.as_user(u_s2);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_storage_overview()$q$) like '42501%' and pg_temp.err($q$select public.chat_storage_set_limit(209715200)$q$) like '42501%', 'comercial também não lê nem muda o consumo');
  reset role;

  -- ============ 5) CONSUMO E ALERTAS (70 / 85 / 95 / cheio) — sem apagar nada
  update public.chat_settings set storage_limit_bytes = 104857600 where org_id = v_org;
  select coalesce(sum((metadata ->> 'size')::bigint), 0) into k from storage.objects;
  insert into storage.objects (bucket_id, name, metadata) values ('chat-media', 'n69/fake-1.bin', jsonb_build_object('size', 75 * 1048576 - k));
  rep := rep || pg_temp.chk(private.chat_storage_numbers(v_org) ->> 'level' = 'p70', 'a ~71% o nível é p70');
  update storage.objects set metadata = jsonb_build_object('size', 90 * 1048576 - k) where name = 'n69/fake-1.bin';
  rep := rep || pg_temp.chk(private.chat_storage_numbers(v_org) ->> 'level' = 'p85', 'a ~86% o nível é p85');
  update storage.objects set metadata = jsonb_build_object('size', 98 * 1048576 - k) where name = 'n69/fake-1.bin';
  rep := rep || pg_temp.chk(private.chat_storage_numbers(v_org) ->> 'level' = 'p95', 'a ~93-98% o nível é p95');
  update storage.objects set metadata = jsonb_build_object('size', 104857600 - k) where name = 'n69/fake-1.bin';
  r := private.chat_storage_numbers(v_org);
  rep := rep || pg_temp.chk(r ->> 'level' = 'full' and (r ->> 'blocked')::boolean and (r ->> 'auto_delete')::boolean = false, 'cheio: bloqueia NOVOS arquivos; exclusão automática segue desligada');
  set local role authenticated; perform pg_temp.as_user(u_s1);
  r := public.chat_media_begin(c1, 'novo.jpg', 'image/jpeg', 1000, false); reset role;
  rep := rep || pg_temp.chk(r ->> 'reason' = 'armazenamento', 'armazenamento cheio: novo envio é recusado com aviso (nenhum plano é contratado)');
  rep := rep || pg_temp.chk(not public.chat_media_quota_ok(v_org, 1), 'o servidor também recusa guardar arquivo recebido quando está cheio');
  rep := rep || pg_temp.chk(exists (select 1 from public.chat_media where id = m1 and status = 'stored') and exists (select 1 from storage.objects where name = (select storage_path from public.chat_media where id = m1)), 'nada foi apagado');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  r := public.chat_storage_overview(); rep := rep || pg_temp.chk(r ->> 'level' = 'full' and r -> 'older_than_retention' ->> 'count' = '0' and (r ->> 'auto_delete')::boolean = false and (r ->> 'retention_days')::int = 90, 'gestor lê o consumo: política de 90 dias preparada, exclusão automática desligada');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_storage_set_limit(1000)$q$) like '%mínimo%', 'limite mínimo de 100 MB');
  r := public.chat_storage_set_limit(2147483648); reset role;
  rep := rep || pg_temp.chk(r ->> 'level' = 'ok' and (r ->> 'limit_bytes')::bigint = 2147483648, 'informar o novo tamanho do plano atualiza os alertas');

  -- ============ 6) o envio de texto e o recebimento de texto seguem iguais (redefinição de chat_apply_message)
  insert into public.chat_events (event_key, account_id, kind, payload) values ('m:wamid.N69TXT1', acc, 'message', jsonb_build_object('wamid','wamid.N69TXT1','from','5511988690003','ts', extract(epoch from now())::bigint::text,'type','text','text','Oi, tudo bem?')) returning * into ev;
  perform private.chat_apply_message(ev);
  rep := rep || pg_temp.chk((select body = 'Oi, tudo bem?' and message_type = 'text' from public.crm_messages where provider_message_id = 'wamid.N69TXT1') and (select count(*) from public.chat_media where conversation_id = c3 and direction = 'inbound') = 2, 'texto recebido: mensagem normal, sem arquivo');

  raise exception E'RELATORIO_N69_HP_CHAT_S2_MULTIMIDIA (transação desfeita):%', rep;
end $$;
