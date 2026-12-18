-- HP Chat · Sprint 02.4 — Multimídia: imagens, documentos/PDF, vídeos e áudios (envio e recebimento) com armazenamento PRIVADO e controle de consumo.
-- ADITIVA: tabelas novas (chat_media, chat_settings), bucket privado `chat-media`, funções novas e UMA redefinição (private.chat_apply_message: agora registra o arquivo recebido).
-- Decisões do responsável: limite interno de 20 MB por arquivo (respeitando os limites da API oficial por tipo); armazenamento privado com URL temporária; alertas de consumo em 70/85/95 %;
-- SEM plano pago automático (ao chegar em 100 % novos arquivos são recusados com aviso); política de retenção de 90 dias PREPARADA, mas a EXCLUSÃO AUTOMÁTICA FICA DESLIGADA
-- (a coluna media_auto_delete tem CHECK = false: só passa a ser possível com nova migration e autorização expressa). Nenhuma rotina apaga arquivo.

-- ---------- configuração por organização
create table public.chat_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  media_max_bytes bigint not null default 20971520 check (media_max_bytes between 1048576 and 20971520),
  storage_limit_bytes bigint not null default 1073741824 check (storage_limit_bytes >= 104857600),   -- cota do plano do Supabase (Free = 1 GB); o administrador ajusta se o plano mudar
  media_retention_days int not null default 90 check (media_retention_days >= 7),
  media_auto_delete boolean not null default false check (media_auto_delete = false),                 -- exclusão automática DESLIGADA de propósito
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into public.chat_settings (org_id) select id from public.organizations on conflict do nothing;
alter table public.chat_settings enable row level security;
create policy chat_settings_read on public.chat_settings for select to authenticated using (private.in_org(org_id) and private.mkt_admin());
revoke insert, update, delete, truncate on public.chat_settings from anon, authenticated;
grant select on public.chat_settings to authenticated;

-- ---------- arquivos das conversas (metadados; o conteúdo fica no bucket privado)
create table public.chat_media (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  unit_id uuid not null references public.units(id) on delete restrict,
  conversation_id uuid not null references public.crm_conversations(id) on delete cascade,
  message_id uuid references public.crm_messages(id) on delete set null,
  direction text not null check (direction in ('inbound','outbound')),
  media_type text not null check (media_type in ('image','audio','video','document','sticker')),
  mime text not null check (length(mime) <= 100),
  filename text check (filename is null or length(filename) <= 200),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  provider_media_id text,
  sha256 text,
  voice boolean not null default false,
  status text not null default 'pending' check (status in ('pending','downloading','stored','too_large','failed','unsupported')),
  error_text text check (error_text is null or length(error_text) <= 300),
  attempts int not null default 0,
  claimed_at timestamptz,
  storage_path text not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  stored_at timestamptz
);
create index chat_media_conv_idx on public.chat_media (conversation_id, created_at);
create index chat_media_msg_idx on public.chat_media (message_id) where message_id is not null;
create index chat_media_work_idx on public.chat_media (status, created_at) where status in ('pending','downloading');
create unique index chat_media_provider_uq on public.chat_media (provider_media_id) where provider_media_id is not null and direction = 'inbound';
alter table public.chat_media enable row level security;
create policy chat_media_read on public.chat_media for select to authenticated
  using (private.in_org(org_id) and private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], unit_id));
revoke insert, update, delete, truncate on public.chat_media from anon, authenticated;
grant select on public.chat_media to authenticated;

-- ---------- bucket privado (sem URL pública; a tela usa URL temporária) e regras de acesso
insert into storage.buckets (id, name, public, file_size_limit) values ('chat-media', 'chat-media', false, 20971520) on conflict (id) do nothing;
create policy chat_media_obj_read on storage.objects for select to authenticated using (
  bucket_id = 'chat-media' and exists (select 1 from public.chat_media m where m.storage_path = storage.objects.name and m.status = 'stored'
    and private.in_org(m.org_id) and private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], m.unit_id)));
create policy chat_media_obj_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'chat-media' and exists (select 1 from public.chat_media m where m.storage_path = storage.objects.name and m.status = 'pending' and m.direction = 'outbound' and m.created_by = (select auth.uid())));

-- ---------- tipos e limites (API oficial do WhatsApp Cloud) + limite interno de 20 MB
-- imagem jpeg/png até 5 MB · vídeo mp4/3gpp até 16 MB · áudio aac/mp4/mpeg/amr/ogg(opus) até 16 MB · documento (pdf, txt, office) até 100 MB → aqui 20 MB
create or replace function private.chat_media_mime(p_mime text) returns text language sql immutable set search_path = '' as $$ select btrim(split_part(lower(coalesce(p_mime, '')), ';', 1)) $$;
create or replace function private.chat_media_kind(p_mime text) returns text language sql immutable set search_path = '' as $$
  select case private.chat_media_mime(p_mime)
    when 'image/jpeg' then 'image' when 'image/png' then 'image'
    when 'video/mp4' then 'video' when 'video/3gpp' then 'video'
    when 'audio/aac' then 'audio' when 'audio/mp4' then 'audio' when 'audio/mpeg' then 'audio' when 'audio/amr' then 'audio' when 'audio/ogg' then 'audio'
    when 'application/pdf' then 'document' when 'text/plain' then 'document' when 'application/msword' then 'document'
    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'document' when 'application/vnd.ms-excel' then 'document'
    when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then 'document' when 'application/vnd.ms-powerpoint' then 'document'
    when 'application/vnd.openxmlformats-officedocument.presentationml.presentation' then 'document' else null end $$;
create or replace function private.chat_media_max(p_type text, p_internal bigint default 20971520) returns bigint language sql immutable set search_path = '' as $$
  select least(p_internal, case p_type when 'image' then 5242880 when 'video' then 16777216 when 'audio' then 16777216 when 'sticker' then 524288 else 104857600 end) $$;
create or replace function private.chat_media_ext(p_mime text) returns text language sql immutable set search_path = '' as $$
  select case private.chat_media_mime(p_mime)
    when 'image/jpeg' then '.jpg' when 'image/png' then '.png' when 'image/webp' then '.webp' when 'video/mp4' then '.mp4' when 'video/3gpp' then '.3gp'
    when 'audio/aac' then '.aac' when 'audio/mp4' then '.m4a' when 'audio/mpeg' then '.mp3' when 'audio/amr' then '.amr' when 'audio/ogg' then '.ogg'
    when 'application/pdf' then '.pdf' when 'text/plain' then '.txt' when 'application/msword' then '.doc'
    when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then '.docx' when 'application/vnd.ms-excel' then '.xls'
    when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then '.xlsx' when 'application/vnd.ms-powerpoint' then '.ppt'
    when 'application/vnd.openxmlformats-officedocument.presentationml.presentation' then '.pptx' else '.bin' end $$;

-- ---------- consumo de armazenamento
create or replace function private.chat_storage_numbers(p_org uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.chat_settings; v_total bigint; v_chat bigint; v_pct numeric;
begin
  select * into s from public.chat_settings where org_id = p_org;
  select coalesce(sum((metadata ->> 'size')::bigint), 0) into v_total from storage.objects;
  select coalesce(sum((metadata ->> 'size')::bigint), 0) into v_chat from storage.objects where bucket_id = 'chat-media';
  v_pct := round(100.0 * v_total / greatest(coalesce(s.storage_limit_bytes, 1073741824), 1), 1);
  return jsonb_build_object('limit_bytes', coalesce(s.storage_limit_bytes, 1073741824), 'used_total_bytes', v_total, 'used_chat_bytes', v_chat, 'percent', v_pct,
    'level', case when v_pct >= 100 then 'full' when v_pct >= 95 then 'p95' when v_pct >= 85 then 'p85' when v_pct >= 70 then 'p70' else 'ok' end,
    'blocked', v_pct >= 100, 'media_max_bytes', coalesce(s.media_max_bytes, 20971520), 'retention_days', coalesce(s.media_retention_days, 90), 'auto_delete', false);
end $$;

create or replace function public.chat_storage_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); n jsonb; s public.chat_settings;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into s from public.chat_settings where org_id = v_org;
  n := private.chat_storage_numbers(v_org);
  return n || jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(status, c) from (select status, count(*) c from public.chat_media where org_id = v_org group by status) x), '{}'::jsonb),
    'by_type', coalesce((select jsonb_agg(jsonb_build_object('type', media_type, 'count', c, 'bytes', b) order by b desc) from
                         (select media_type, count(*) c, coalesce(sum(size_bytes), 0) b from public.chat_media where org_id = v_org and status = 'stored' group by media_type) x), '[]'::jsonb),
    'older_than_retention', (select jsonb_build_object('count', count(*), 'bytes', coalesce(sum(size_bytes), 0)) from public.chat_media
                             where org_id = v_org and status = 'stored' and stored_at < now() - make_interval(days => s.media_retention_days)),
    'pending_uploads_without_send', (select count(*) from public.chat_media where org_id = v_org and direction = 'outbound' and status in ('pending','stored') and message_id is null and created_at < now() - interval '1 day'));
end $$;

create or replace function public.chat_storage_set_limit(p_bytes bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  if p_bytes is null or p_bytes < 104857600 then raise exception 'o limite mínimo é 100 MB'; end if;
  update public.chat_settings set storage_limit_bytes = p_bytes, updated_at = now(), updated_by = (select auth.uid()) where org_id = v_org;
  return private.chat_storage_numbers(v_org);
end $$;

-- ---------- ENVIO: 1) reservar o arquivo (valida tipo, tamanho e cota)  2) a tela envia ao bucket  3) confirmar  4) preparar o envio (função hp-chat)
create or replace function public.chat_media_begin(p_conversation uuid, p_filename text, p_mime text, p_size bigint, p_voice boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; a public.chat_accounts; s public.chat_settings; v_kind text; v_max bigint; n jsonb; v_id uuid := gen_random_uuid(); v_name text; v_path text;
begin
  if v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if c.id is null or not private.conv_can_reply(c.id) then raise exception 'assuma a conversa antes de responder' using errcode = '42501'; end if;
  select * into a from public.chat_accounts where org_id = c.org_id and unit_id = c.unit_id and active order by created_at, id limit 1;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'nao_configurado', 'message', 'O HP Chat não está configurado para a unidade desta conversa.'); end if;
  if a.rollout = 'admins' and not private.mkt_admin() then return jsonb_build_object('ok', false, 'reason', 'restrito', 'message', 'O envio pelo HP Chat está liberado só para administradores neste momento.'); end if;
  v_kind := private.chat_media_kind(p_mime);
  if v_kind is null then return jsonb_build_object('ok', false, 'reason', 'tipo', 'message', 'Este tipo de arquivo não é aceito pelo WhatsApp. Envie imagem (JPG/PNG), vídeo (MP4), áudio (MP3, M4A, AAC, OGG, AMR) ou documento (PDF, Word, Excel, PowerPoint, TXT).'); end if;
  if p_voice and v_kind <> 'audio' then raise exception 'gravação de voz inválida'; end if;
  select * into s from public.chat_settings where org_id = c.org_id;
  v_max := private.chat_media_max(v_kind, coalesce(s.media_max_bytes, 20971520));
  if p_size is null or p_size <= 0 then return jsonb_build_object('ok', false, 'reason', 'vazio', 'message', 'O arquivo está vazio.'); end if;
  if p_size > v_max then return jsonb_build_object('ok', false, 'reason', 'tamanho', 'max_bytes', v_max,
    'message', format('O arquivo tem %s MB e o limite para %s é %s MB.', round(p_size / 1048576.0, 1), case v_kind when 'image' then 'imagem' when 'video' then 'vídeo' when 'audio' then 'áudio' else 'documento' end, round(v_max / 1048576.0, 1))); end if;
  n := private.chat_storage_numbers(c.org_id);
  if (n ->> 'blocked')::boolean or ((n ->> 'used_total_bytes')::bigint + p_size) > (n ->> 'limit_bytes')::bigint then
    return jsonb_build_object('ok', false, 'reason', 'armazenamento', 'message', 'O armazenamento de arquivos está cheio. Avise o administrador (nenhum plano é contratado automaticamente).'); end if;
  v_name := nullif(regexp_replace(left(btrim(coalesce(p_filename, '')), 200), '[\\/[:cntrl:]"<>|:*?]', '_', 'g'), '');
  v_path := c.org_id::text || '/' || c.unit_id::text || '/' || c.id::text || '/' || v_id::text || private.chat_media_ext(p_mime);
  insert into public.chat_media (id, org_id, unit_id, conversation_id, direction, media_type, mime, filename, size_bytes, voice, status, storage_path, created_by)
    values (v_id, c.org_id, c.unit_id, c.id, 'outbound', v_kind, private.chat_media_mime(p_mime), v_name, p_size, coalesce(p_voice, false), 'pending', v_path, v_me);
  return jsonb_build_object('ok', true, 'media_id', v_id, 'path', v_path, 'bucket', 'chat-media', 'media_type', v_kind);
end $$;

create or replace function public.chat_media_complete(p_media uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); m public.chat_media; v_size bigint; s public.chat_settings; v_max bigint;
begin
  if v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into m from public.chat_media where id = p_media for update;
  if m.id is null or m.created_by is distinct from v_me or m.direction <> 'outbound' then raise exception 'sem acesso' using errcode = '42501'; end if;
  if m.status = 'stored' then return jsonb_build_object('ok', true, 'media_id', m.id); end if;
  if m.status <> 'pending' then return jsonb_build_object('ok', false, 'reason', 'estado', 'message', 'Este arquivo não pode mais ser confirmado.'); end if;
  select (metadata ->> 'size')::bigint into v_size from storage.objects where bucket_id = 'chat-media' and name = m.storage_path;
  if v_size is null then return jsonb_build_object('ok', false, 'reason', 'nao_enviado', 'message', 'O arquivo não chegou ao armazenamento. Tente anexar de novo.'); end if;
  select * into s from public.chat_settings where org_id = m.org_id; v_max := private.chat_media_max(m.media_type, coalesce(s.media_max_bytes, 20971520));
  if v_size > v_max then update public.chat_media set status = 'failed', error_text = 'maior que o limite', size_bytes = v_size where id = m.id;
    return jsonb_build_object('ok', false, 'reason', 'tamanho', 'message', 'O arquivo enviado é maior que o limite permitido.'); end if;
  update public.chat_media set status = 'stored', size_bytes = v_size, stored_at = now() where id = m.id;
  return jsonb_build_object('ok', true, 'media_id', m.id);
end $$;

create or replace function public.chat_send_prepare_media(p_conversation uuid, p_request uuid, p_media uuid, p_caption text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid()); c public.crm_conversations; a public.chat_accounts; cs public.chat_contact_state; m public.crm_messages; md public.chat_media;
  v_to text; v_cap text := nullif(btrim(coalesce(p_caption, '')), ''); v_body text; v_id uuid;
begin
  if v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  if p_request is null then raise exception 'identificador da solicitação ausente'; end if;
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if c.id is null or not private.conv_can_reply(c.id) then raise exception 'assuma a conversa antes de responder' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('chat_send:' || c.id::text, 0));
  select * into m from public.crm_messages where conversation_id = c.id and client_request_id = p_request;
  if m.id is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'message_id', m.id, 'status', m.status); end if;
  if c.channel <> 'whatsapp' then return jsonb_build_object('ok', false, 'reason', 'canal', 'message', 'Esta conversa não é de WhatsApp.'); end if;
  select * into a from public.chat_accounts where org_id = c.org_id and unit_id = c.unit_id and active order by created_at, id limit 1;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'nao_configurado', 'message', 'O HP Chat não está configurado para a unidade desta conversa.'); end if;
  if a.rollout = 'admins' and not private.mkt_admin() then return jsonb_build_object('ok', false, 'reason', 'restrito', 'message', 'O envio pelo HP Chat está liberado só para administradores neste momento.'); end if;
  select * into cs from public.chat_contact_state where person_id = c.person_id and org_id = c.org_id;
  if cs.opted_out_at is not null then return jsonb_build_object('ok', false, 'reason', 'descadastrado', 'message', 'Este contato pediu para não receber mensagens por WhatsApp.'); end if;
  if not private.chat_window_open(c.id) then return jsonb_build_object('ok', false, 'reason', 'janela_fechada', 'message', 'A janela de 24 horas está fechada: arquivos só podem ser enviados dentro dela (fora dela, só modelo aprovado).'); end if;
  select * into md from public.chat_media where id = p_media and conversation_id = c.id and direction = 'outbound' and created_by = v_me for update;
  if md.id is null or md.status <> 'stored' or md.message_id is not null then return jsonb_build_object('ok', false, 'reason', 'arquivo', 'message', 'O arquivo não está pronto ou já foi enviado. Anexe de novo.'); end if;
  if v_cap is not null and (md.media_type = 'audio' or length(v_cap) > 1024) then
    return jsonb_build_object('ok', false, 'reason', 'legenda', 'message', case when md.media_type = 'audio' then 'Áudio não aceita legenda.' else 'A legenda passa de 1024 caracteres.' end); end if;
  v_to := coalesce(cs.wa_id, (select pc.normalized from public.person_contacts pc where pc.person_id = c.person_id and pc.org_id = c.org_id and pc.type in ('whatsapp','phone')
                                order by (pc.type = 'whatsapp') desc, pc.is_primary desc, pc.created_at limit 1));
  if v_to is null or v_to !~ '^[0-9]{8,15}$' then return jsonb_build_object('ok', false, 'reason', 'sem_telefone', 'message', 'Esta pessoa não tem telefone válido cadastrado.'); end if;
  perform private.conv_claim_for_reply(c.id);
  v_body := coalesce(v_cap, case md.media_type when 'image' then '[imagem enviada]' when 'video' then '[vídeo enviado]' when 'audio' then case when md.voice then '[mensagem de voz enviada]' else '[áudio enviado]' end
                                                else '[documento enviado' || coalesce(': ' || md.filename, '') || ']' end);
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, client_request_id, chat_account_id, author_user_id)
    values (c.org_id, c.unit_id, c.id, 'outbound', v_body, 'whatsapp_cloud', 'whatsapp_cloud', 'queued', now(), md.media_type, p_request, a.id, v_me) returning id into v_id;
  update public.chat_media set message_id = v_id where id = md.id;
  update public.crm_conversations set last_message_at = clock_timestamp(), last_message_preview = left(v_body, 160), last_message_direction = 'outbound' where id = c.id;
  insert into public.crm_conversation_reads (conversation_id, user_id, last_read_at) values (c.id, v_me, clock_timestamp())
    on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  return jsonb_build_object('ok', true, 'duplicate', false, 'message_id', v_id, 'to', v_to, 'phone_number_id', a.phone_number_id, 'kind', 'media', 'caption', v_cap,
    'media', jsonb_build_object('id', md.id, 'type', md.media_type, 'mime', md.mime, 'filename', md.filename, 'path', md.storage_path, 'size', md.size_bytes, 'voice', md.voice));
end $$;

-- ---------- RECEBIMENTO: a função hp-chat (service role) baixa da Meta e guarda no bucket
create or replace function public.chat_media_pending(p_limit int default 10) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  with c as (
    select id from public.chat_media where direction = 'inbound' and attempts < 3
      and (status = 'pending' or (status = 'downloading' and claimed_at < now() - interval '5 minutes'))
    order by created_at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update skip locked),
  u as (
    update public.chat_media m set status = 'downloading', claimed_at = now(), attempts = m.attempts + 1 from c where m.id = c.id
    returning m.id, m.media_type, m.mime, m.provider_media_id, m.storage_path, m.org_id)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'type', u.media_type, 'mime', u.mime, 'provider_media_id', u.provider_media_id, 'path', u.storage_path, 'org_id', u.org_id)), '[]'::jsonb) into r from u;
  return r;
end $$;

create or replace function public.chat_media_quota_ok(p_org uuid, p_size bigint) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare n jsonb := private.chat_storage_numbers(p_org);
begin return not (n ->> 'blocked')::boolean and ((n ->> 'used_total_bytes')::bigint + coalesce(p_size, 0)) <= (n ->> 'limit_bytes')::bigint; end $$;

create or replace function public.chat_media_mark(p_media uuid, p_status text, p_size bigint default null, p_error text default null, p_mime text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare m public.chat_media; v_size bigint;
begin
  if p_status not in ('stored','too_large','failed','unsupported') then raise exception 'estado inválido'; end if;
  select * into m from public.chat_media where id = p_media for update;
  if m.id is null then return false; end if;
  if p_status = 'stored' then
    select (metadata ->> 'size')::bigint into v_size from storage.objects where bucket_id = 'chat-media' and name = m.storage_path;
    if v_size is null then p_status := 'failed'; p_error := 'o arquivo não chegou ao armazenamento'; else p_size := v_size; end if;
  end if;
  update public.chat_media set status = p_status, size_bytes = coalesce(p_size, size_bytes), error_text = left(p_error, 300), claimed_at = null,
    mime = coalesce(nullif(private.chat_media_mime(p_mime), ''), mime), stored_at = case when p_status = 'stored' then now() else stored_at end where id = m.id;
  return true;
end $$;

-- tentar de novo (quem lê a conversa): só arquivo recebido que falhou; zera as tentativas
create or replace function public.chat_media_retry(p_media uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.chat_media;
begin
  select * into m from public.chat_media where id = p_media and org_id = private.current_org() for update;
  if m.id is null or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], m.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  if m.direction <> 'inbound' or m.status <> 'failed' then return jsonb_build_object('ok', false, 'reason', 'estado', 'message', 'Só é possível tentar de novo um arquivo recebido que falhou.'); end if;
  update public.chat_media set status = 'pending', attempts = 0, error_text = null, claimed_at = null where id = m.id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- recebimento registra o arquivo (redefinição: mesma assinatura da migration 252)
create or replace function private.chat_apply_message(e public.chat_events) returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.chat_accounts; pl jsonb := e.payload; v_digits text; v_wamid text; v_type text; v_text text; v_name text; v_person uuid; v_conv uuid; v_opp uuid;
  v_pipe uuid; v_stage uuid; v_owner uuid; v_at timestamptz; v_body text; v_new_person boolean := false; v_cs public.crm_conversations; v_msg uuid; v_mid uuid; v_media jsonb := pl -> 'media'; v_mime text;
begin
  select * into a from public.chat_accounts where id = e.account_id;
  if a.id is null or not a.active then raise exception 'conta inativa ou removida'; end if;
  v_wamid := pl ->> 'wamid'; v_digits := regexp_replace(coalesce(pl ->> 'from', ''), '\D', '', 'g');
  if v_wamid is null or length(v_wamid) > 200 or length(v_digits) not between 8 and 15 then raise exception 'mensagem sem identificador ou remetente válido'; end if;
  if exists (select 1 from public.crm_messages where provider_message_id = v_wamid) then return; end if;           -- repetição (outro caminho de entrega)
  v_type := coalesce(pl ->> 'type', 'unsupported');
  v_type := case when v_type in ('text','image','audio','video','document','sticker','location','contacts','interactive','reaction') then v_type else 'unsupported' end;
  v_text := nullif(btrim(left(coalesce(pl ->> 'text', ''), 4000)), '');
  v_body := case when v_type = 'text' and v_text is not null then v_text
    when v_type in ('image','audio','video','document') and v_text is not null then v_text                   -- legenda do arquivo
    else case v_type when 'image' then '[imagem recebida]' when 'audio' then '[áudio recebido]'
      when 'video' then '[vídeo recebido]' when 'document' then '[documento recebido]'
      when 'sticker' then '[figurinha recebida]' when 'location' then '[localização recebida]' when 'contacts' then '[contato recebido]'
      when 'interactive' then coalesce('[resposta: ' || left(v_text, 200) || ']', '[resposta a botão recebida]') when 'reaction' then '[reação recebida]' else '[mensagem de tipo não suportado]' end end;
  v_at := least(coalesce(to_timestamp(nullif(pl ->> 'ts', '')::bigint), clock_timestamp()), clock_timestamp());

  v_person := private.chat_find_person(a.org_id, a.unit_id, v_digits);
  if v_person is null then
    v_name := nullif(btrim(regexp_replace(left(coalesce(pl ->> 'name', ''), 120), '[[:cntrl:]<>]', '', 'g')), '');
    if v_name is not null and length(v_name) < 2 then v_name := null; end if;
    insert into public.people (org_id, unit_id, full_name) values (a.org_id, a.unit_id, coalesce(v_name, 'WhatsApp ' || right(v_digits, 4))) returning id into v_person;
    insert into public.person_contacts (org_id, person_id, type, value, is_primary) values (a.org_id, v_person, 'phone', '+' || v_digits, true);
    insert into public.person_kinds (person_id, kind) values (v_person, 'lead') on conflict do nothing;
    v_new_person := true;
  end if;

  select * into v_cs from public.crm_conversations where org_id = a.org_id and person_id = v_person and channel = 'whatsapp' for update;
  v_conv := v_cs.id;
  if v_conv is null then
    select o.id into v_opp from public.opportunities o where o.org_id = a.org_id and o.unit_id = a.unit_id and o.person_id = v_person and o.status = 'open' order by o.created_at desc limit 1;
    if v_opp is null and v_new_person then
      v_pipe := coalesce((select id from public.pipelines where id = a.pipeline_id and org_id = a.org_id and active),
                         (select id from public.pipelines where org_id = a.org_id and kind = 'patients' and active order by created_at limit 1));
      select id into v_stage from public.pipeline_stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
      if v_pipe is not null and v_stage is not null then
        v_owner := private.pick_owner(a.org_id, a.unit_id);
        insert into public.opportunities (org_id, unit_id, person_id, pipeline_id, stage_id, owner_user_id, title, source)
          values (a.org_id, a.unit_id, v_person, v_pipe, v_stage, v_owner, left('WhatsApp — ' || (select full_name from public.people where id = v_person), 200), 'WhatsApp') returning id into v_opp;
        insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary)
          values (a.org_id, v_person, a.unit_id, v_opp, 'system', 'Primeiro contato recebido pelo WhatsApp (HP Chat).');
        if v_owner is not null then
          insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, kind, title, due_at, dedupe_key)
            values (a.org_id, a.unit_id, v_opp, v_person, v_owner, 'first_contact', left('Responder contato do WhatsApp — ' || (select full_name from public.people where id = v_person), 200), now() + interval '1 hour', 'chat:' || v_opp)
            on conflict do nothing;
        end if;
      end if;
    end if;
    insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel) values (a.org_id, a.unit_id, v_person, v_opp, 'whatsapp')
      on conflict (org_id, person_id, channel) do nothing returning id into v_conv;
    if v_conv is null then select id into v_conv from public.crm_conversations where org_id = a.org_id and person_id = v_person and channel = 'whatsapp'; end if;
  end if;

  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, status_at, message_type, chat_account_id, created_at)
    select c.org_id, c.unit_id, c.id, 'inbound', v_body, 'whatsapp_cloud', 'whatsapp_cloud', v_wamid, 'received', v_at, v_type, a.id, v_at from public.crm_conversations c where c.id = v_conv;
  -- arquivo recebido (imagem, áudio, vídeo, documento, figurinha): registra os metadados e deixa PENDENTE; a função hp-chat baixa e guarda no armazenamento privado
  if v_type in ('image','audio','video','document','sticker') and jsonb_typeof(v_media) = 'object' and (v_media ->> 'id') ~ '^[0-9]{5,40}$' then
    select id into v_msg from public.crm_messages where provider_message_id = v_wamid;
    v_mid := gen_random_uuid(); v_mime := lower(left(coalesce(nullif(v_media ->> 'mime', ''), 'application/octet-stream'), 100));
    insert into public.chat_media (id, org_id, unit_id, conversation_id, message_id, direction, media_type, mime, filename, provider_media_id, sha256, voice, status, storage_path)
      values (v_mid, a.org_id, a.unit_id, v_conv, v_msg, 'inbound', v_type, v_mime, nullif(left(btrim(coalesce(v_media ->> 'filename', '')), 200), ''), v_media ->> 'id',
              nullif(left(coalesce(v_media ->> 'sha256', ''), 100), ''), coalesce((v_media ->> 'voice')::boolean, false), 'pending',
              a.org_id::text || '/' || a.unit_id::text || '/' || v_conv::text || '/' || v_mid::text || private.chat_media_ext(v_mime))
      on conflict do nothing;
  end if;
  update public.crm_conversations set
    last_message_at = case when last_message_at is null or v_at >= last_message_at then v_at else last_message_at end,
    last_message_preview = case when last_message_at is null or v_at >= last_message_at then left(v_body, 160) else last_message_preview end,
    last_message_direction = case when last_message_at is null or v_at >= last_message_at then 'inbound' else last_message_direction end,
    last_inbound_at = greatest(coalesce(last_inbound_at, v_at), v_at),
    last_customer_message_at = greatest(coalesce(last_customer_message_at, v_at), v_at),
    status = case when status = 'resolved' then 'open' else status end
   where id = v_conv;

  insert into public.chat_contact_state (person_id, org_id, wa_id) values (v_person, a.org_id, v_digits)
    on conflict (person_id) do update set wa_id = excluded.wa_id, updated_at = now();
  -- pedido de descadastro (mensagem inteira = palavra-chave): para de receber mensagens iniciadas pela empresa
  if v_type = 'text' and upper(btrim(coalesce(v_text, ''))) in ('PARAR','STOP','SAIR','DESCADASTRAR') then
    update public.chat_contact_state set opted_out_at = now(), opted_out_reason = 'palavra_chave', updated_at = now() where person_id = v_person;
    insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery)
      select c.org_id, c.unit_id, c.id, 'system', 'O contato pediu para não receber mensagens (palavra-chave). Envios iniciados pela empresa ficam bloqueados.', 'registered' from public.crm_conversations c where c.id = v_conv;
  end if;
end $$;

-- tempo real também para o estado dos arquivos (baixando → pronto)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_media') then
    alter publication supabase_realtime add table public.chat_media;
  end if;
end $$;

-- ---------- permissões
revoke all on function private.chat_media_mime(text), private.chat_media_kind(text), private.chat_media_max(text, bigint), private.chat_media_ext(text), private.chat_storage_numbers(uuid) from public, anon, authenticated;
revoke all on function private.chat_apply_message(public.chat_events) from public, anon, authenticated;
revoke all on function public.chat_storage_overview(), public.chat_storage_set_limit(bigint), public.chat_media_begin(uuid, text, text, bigint, boolean), public.chat_media_complete(uuid),
  public.chat_send_prepare_media(uuid, uuid, uuid, text), public.chat_media_retry(uuid) from public, anon;
grant execute on function public.chat_storage_overview(), public.chat_storage_set_limit(bigint), public.chat_media_begin(uuid, text, text, bigint, boolean), public.chat_media_complete(uuid),
  public.chat_send_prepare_media(uuid, uuid, uuid, text), public.chat_media_retry(uuid) to authenticated;
-- só a função hp-chat (service role) usa estas três
revoke all on function public.chat_media_pending(int), public.chat_media_mark(uuid, text, bigint, text, text), public.chat_media_quota_ok(uuid, bigint) from public, anon, authenticated;
grant execute on function public.chat_media_pending(int), public.chat_media_mark(uuid, text, bigint, text, text), public.chat_media_quota_ok(uuid, bigint) to service_role;
