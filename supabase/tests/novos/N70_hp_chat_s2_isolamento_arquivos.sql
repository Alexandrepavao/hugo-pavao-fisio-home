-- NOVO — N70: HP Chat 02.4 — ISOLAMENTO dos arquivos entre usuários, unidades e organizações (metadados e objetos do bucket privado). Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
do $$
declare
  v_org uuid; v_org2 uuid; ua uuid; ub uuid; uc uuid; acc uuid; r jsonb; rep text := ''; p1 uuid; p2 uuid; c1 uuid; c2 uuid; m1 uuid; m2 uuid; pa text; pb text; n int; e1 text; e2 text; lim0 bigint;
  u_sa uuid := gen_random_uuid(); u_sa2 uuid := gen_random_uuid(); u_sb uuid := gen_random_uuid(); u_phy uuid := gen_random_uuid(); u_mgr uuid := gen_random_uuid(); u_um uuid := gen_random_uuid();
  u_mgr2 uuid := gen_random_uuid(); u_none uuid := gen_random_uuid();
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Outra organização N70', 'n70-outra') returning id into v_org2;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade A N70', 'n70-a') returning id into ua;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade B N70', 'n70-b') returning id into ub;
  insert into public.units (org_id, name, slug) values (v_org2, 'Unidade C N70', 'n70-c') returning id into uc;
  insert into auth.users (id, aud, role, email) values (u_sa,'authenticated','authenticated','sa@n70.local'),(u_sa2,'authenticated','authenticated','sa2@n70.local'),(u_sb,'authenticated','authenticated','sb@n70.local'),(u_phy,'authenticated','authenticated','phy@n70.local'),
    (u_mgr,'authenticated','authenticated','m@n70.local'),(u_um,'authenticated','authenticated','um@n70.local'),(u_mgr2,'authenticated','authenticated','m2@n70.local'),(u_none,'authenticated','authenticated','none@n70.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_sa, v_org, null, 'Comercial A'),(u_sa2, v_org, null, 'Comercial A2'),(u_sb, v_org, null, 'Comercial B'),(u_phy, v_org, null, 'Fisio A'),
    (u_mgr, v_org, null, 'Gestor'),(u_um, v_org, null, 'Gerente da unidade A'),(u_mgr2, v_org2, null, 'Gestor da outra organização'),(u_none, v_org, null, 'Sem papel');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_sa, 'sales', ua),(v_org, u_sa2, 'sales', ua),(v_org, u_sb, 'sales', ub),(v_org, u_phy, 'physio', ua),(v_org, u_mgr, 'manager', null),(v_org, u_um, 'unit_manager', ua),(v_org2, u_mgr2, 'manager', null);
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) values (v_org, ua, '710000000000070', '810000000000070', 'team') returning id into acc;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ua, 'Ana N70') returning id into p1;
  insert into public.people (org_id, unit_id, full_name) values (v_org, ub, 'Bruno N70') returning id into p2;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ua, p1, 'whatsapp', now(), now(), now()) returning id into c1;
  insert into public.crm_conversations (org_id, unit_id, person_id, channel, last_customer_message_at, last_inbound_at, last_message_at) values (v_org, ub, p2, 'whatsapp', now(), now(), now()) returning id into c2;
  insert into public.crm_conversation_participants (conversation_id, user_id, role) values (c1, u_sa, 'owner');

  select storage_limit_bytes into lim0 from public.chat_settings where org_id = v_org;
  -- um arquivo PRONTO em cada unidade (como o servidor deixa depois de baixar/guardar)
  pa := v_org::text || '/' || ua::text || '/' || c1::text || '/' || gen_random_uuid()::text || '.pdf'; pb := v_org::text || '/' || ub::text || '/' || c2::text || '/' || gen_random_uuid()::text || '.pdf';
  insert into public.chat_media (org_id, unit_id, conversation_id, direction, media_type, mime, filename, size_bytes, storage_path, status) values (v_org, ua, c1, 'inbound', 'document', 'application/pdf', 'a.pdf', 1000, pa, 'stored') returning id into m1;
  insert into public.chat_media (org_id, unit_id, conversation_id, direction, media_type, mime, filename, size_bytes, storage_path, status) values (v_org, ub, c2, 'inbound', 'document', 'application/pdf', 'b.pdf', 1000, pb, 'stored') returning id into m2;
  insert into storage.objects (bucket_id, name, metadata) values ('chat-media', pa, jsonb_build_object('size', 1000, 'mimetype', 'application/pdf')),('chat-media', pb, jsonb_build_object('size', 1000, 'mimetype', 'application/pdf'));

  -- ============ MESMA unidade: vê só o que é da sua unidade
  set local role authenticated; perform pg_temp.as_user(u_sa);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where id = m1) = 1 and (select count(*) from storage.objects where bucket_id = 'chat-media' and name = pa) = 1, 'comercial da unidade A lê o arquivo e o objeto da unidade A');
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where id = m2) = 0 and (select count(*) from storage.objects where bucket_id = 'chat-media' and name = pb) = 0, 'comercial da unidade A NÃO vê arquivo nem objeto da unidade B (mesma organização)');
  perform pg_temp.as_user(u_sb);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where id = m1) = 0 and (select count(*) from storage.objects where bucket_id = 'chat-media' and name = pa) = 0, 'comercial da unidade B NÃO vê arquivo nem objeto da unidade A');
  rep := rep || pg_temp.chk((select count(*) from public.chat_media) = 1 and (select count(*) from storage.objects where bucket_id = 'chat-media') = 1, 'comercial da unidade B vê exatamente 1 arquivo e 1 objeto (o seu)');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_media_begin(%L, 'x.png', 'image/png', 10, false)$q$, c1)) like '42501%', 'comercial da unidade B não reserva arquivo em conversa da unidade A');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_media_retry(%L)$q$, m1)) like '42501%', 'comercial da unidade B não pede nova tentativa de arquivo da unidade A');
  -- ============ fisioterapeuta e usuário sem papel do CRM
  perform pg_temp.as_user(u_phy);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media) = 0 and (select count(*) from storage.objects where bucket_id = 'chat-media') = 0, 'fisioterapeuta não vê arquivo de conversa (nem metadados, nem objeto)');
  perform pg_temp.as_user(u_none);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media) = 0 and (select count(*) from storage.objects where bucket_id = 'chat-media') = 0, 'usuário sem papel não vê nada');
  -- ============ OUTRA ORGANIZAÇÃO (mesmo sendo gestor da sua)
  perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media) = 0 and (select count(*) from storage.objects where bucket_id = 'chat-media') = 0, 'gestor de OUTRA organização não vê arquivo nem objeto');
  rep := rep || pg_temp.chk(pg_temp.err(format($q$select public.chat_media_begin(%L, 'x.png', 'image/png', 10, false)$q$, c1)) like '42501%', 'gestor de outra organização não reserva arquivo em conversa alheia');
  r := public.chat_storage_overview();
  rep := rep || pg_temp.chk(coalesce((r ->> 'used_bytes')::bigint, 0) = 0 and coalesce((r ->> 'chat_bytes')::bigint, 0) = 0, 'consumo de armazenamento da outra organização não inclui os arquivos do HP Group');
  e1 := pg_temp.err($q$select public.chat_storage_set_limit(209715200)$q$);
  reset role;
  rep := rep || pg_temp.chk((select storage_limit_bytes from public.chat_settings where org_id = v_org) is not distinct from lim0, 'o limite de armazenamento do HP Group NÃO é alterado por gestor de outra organização');
  -- ============ gestão: quem tem papel na unidade ou na organização vê
  set local role authenticated; perform pg_temp.as_user(u_um);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where id = m1) = 1 and (select count(*) from public.chat_media where id = m2) = 0, 'gerente da unidade A vê A e não B');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((select count(*) from public.chat_media where id in (m1, m2)) = 2 and (select count(*) from storage.objects where bucket_id = 'chat-media' and name in (pa, pb)) = 2, 'gestor da organização (todas as unidades) vê A e B');
  reset role;
  -- ============ ENVIO: o objeto reservado é só de quem reservou
  set local role authenticated; perform pg_temp.as_user(u_sa);
  r := public.chat_media_begin(c1, 'foto.jpg', 'image/jpeg', 100, false);
  reset role;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'comercial A reserva um arquivo de saída na sua conversa');
  set local role authenticated; perform pg_temp.as_user(u_sa2);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$insert into storage.objects (bucket_id, name, owner) values ('chat-media', %L, %L)$q$, r ->> 'path', u_sa2)) like '42501%', 'outro colega NÃO grava no caminho reservado por alguém');
  perform pg_temp.as_user(u_sb);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$insert into storage.objects (bucket_id, name, owner) values ('chat-media', %L, %L)$q$, r ->> 'path', u_sb)) like '42501%', 'usuário de outra unidade NÃO grava no caminho reservado');
  rep := rep || pg_temp.chk(pg_temp.err($q$insert into storage.objects (bucket_id, name, owner) values ('chat-media', 'qualquer/caminho.bin', null)$q$) like '42501%', 'ninguém grava caminho que não foi reservado pelo servidor');
  perform pg_temp.as_user(u_sa);
  e1 := pg_temp.err(format($q$delete from storage.objects where bucket_id = 'chat-media' and name = %L$q$, pa));
  e2 := pg_temp.err(format($q$update storage.objects set name = 'roubado.pdf' where bucket_id = 'chat-media' and name = %L$q$, pa));
  reset role;
  rep := rep || pg_temp.chk(exists (select 1 from storage.objects where bucket_id = 'chat-media' and name = pa), 'comercial que LÊ o objeto não consegue apagá-lo (sem política de exclusão): ele continua lá');
  rep := rep || pg_temp.chk(not exists (select 1 from storage.objects where bucket_id = 'chat-media' and name = 'roubado.pdf'), 'comercial não consegue renomear/mover objeto');
  -- ============ SEM LOGIN (anon): nada
  set local role anon;
  rep := rep || pg_temp.chk(pg_temp.err($q$select count(*) from public.chat_media$q$) like '42501%', 'sem login: não lê a tabela de arquivos');
  rep := rep || pg_temp.chk((select count(*) from storage.objects where bucket_id = 'chat-media') = 0, 'sem login: não lê objetos do bucket');
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_storage_overview()$q$) like '42501%', 'sem login: sem consumo');
  reset role;
  rep := rep || pg_temp.chk((select not public from storage.buckets where id = 'chat-media'), 'bucket segue privado (sem URL pública permanente)');
  rep := rep || pg_temp.chk((select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'chat_media_obj_%' and cmd in ('DELETE','UPDATE')) = 0, 'não existe política de apagar/alterar objeto do bucket para usuários');
  raise exception 'RELATORIO_N70%', rep;
end $$;
