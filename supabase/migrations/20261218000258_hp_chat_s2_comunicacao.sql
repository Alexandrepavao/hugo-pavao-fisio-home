-- HP Chat · Sprint 02.5 — respostas rápidas (atalho "/"), citação de mensagens.
-- ADITIVA: coluna nova em crm_messages (reply_to_id), tabela nova chat_quick_replies, duas funções novas e UMA redefinição (private.chat_apply_message: guarda a citação recebida).
-- Nenhum DROP/DELETE/TRUNCATE. Respostas rápidas são "arquivadas" (active=false), nunca apagadas.

-- ---------- citação: a mensagem aponta para a mensagem original da MESMA conversa
alter table public.crm_messages add column if not exists reply_to_id uuid references public.crm_messages(id) on delete set null;
create index if not exists crm_messages_reply_idx on public.crm_messages (reply_to_id) where reply_to_id is not null;

-- ---------- respostas rápidas (por organização; editáveis por gestores; leitura para quem atende)
create table public.chat_quick_replies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  category text not null default 'Geral' check (length(btrim(category)) between 1 and 40),
  shortcut text not null check (shortcut ~ '^[a-z0-9][a-z0-9_-]{1,29}$'),
  title text not null check (length(btrim(title)) between 1 and 80),
  body text not null check (length(btrim(body)) between 1 and 1000),
  active boolean not null default true,
  sort integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index chat_quick_replies_shortcut_uq on public.chat_quick_replies (org_id, shortcut);
create index chat_quick_replies_org_idx on public.chat_quick_replies (org_id, category, sort, title);
create trigger chat_quick_replies_touch before update on public.chat_quick_replies for each row execute function private.touch_updated_at();
create trigger audit_chat_quick_replies after insert or update or delete on public.chat_quick_replies
  for each row execute function private.audit_row('category','shortcut','title','active');
alter table public.chat_quick_replies enable row level security;
create policy chat_quick_replies_read on public.chat_quick_replies for select to authenticated
  using (private.in_org(org_id) and private.has_any_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[]));
revoke insert, update, delete, truncate on public.chat_quick_replies from anon, authenticated;
grant select on public.chat_quick_replies to authenticated;

-- criar/editar/arquivar (gestor da organização). p_id nulo = criar.
create or replace function public.chat_quick_reply_save(p_id uuid, p_category text, p_shortcut text, p_title text, p_body text, p_active boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); v_sc text := lower(btrim(coalesce(p_shortcut, ''))); v_id uuid;
begin
  if v_org is null or v_me is null or not private.mkt_admin() then raise exception 'sem acesso' using errcode = '42501'; end if;
  v_sc := regexp_replace(v_sc, '^/+', '');
  if v_sc !~ '^[a-z0-9][a-z0-9_-]{1,29}$' then return jsonb_build_object('ok', false, 'reason', 'atalho', 'message', 'O atalho usa 2 a 30 letras minúsculas sem acento, números, hífen ou sublinhado (ex.: boasvindas).'); end if;
  if length(btrim(coalesce(p_title, ''))) not between 1 and 80 then return jsonb_build_object('ok', false, 'reason', 'titulo', 'message', 'Dê um título de até 80 caracteres.'); end if;
  if length(btrim(coalesce(p_body, ''))) not between 1 and 1000 then return jsonb_build_object('ok', false, 'reason', 'texto', 'message', 'O texto precisa ter de 1 a 1000 caracteres.'); end if;
  if length(btrim(coalesce(p_category, ''))) not between 1 and 40 then return jsonb_build_object('ok', false, 'reason', 'categoria', 'message', 'Escolha uma categoria de até 40 caracteres.'); end if;
  if exists (select 1 from public.chat_quick_replies where org_id = v_org and shortcut = v_sc and id is distinct from p_id) then
    return jsonb_build_object('ok', false, 'reason', 'atalho_em_uso', 'message', 'Já existe uma resposta rápida com este atalho.'); end if;
  if p_id is null then
    insert into public.chat_quick_replies (org_id, category, shortcut, title, body, active, created_by, updated_by)
      values (v_org, btrim(p_category), v_sc, btrim(p_title), btrim(p_body), coalesce(p_active, true), v_me, v_me) returning id into v_id;
  else
    update public.chat_quick_replies set category = btrim(p_category), shortcut = v_sc, title = btrim(p_title), body = btrim(p_body), active = coalesce(p_active, true), updated_by = v_me
      where id = p_id and org_id = v_org returning id into v_id;
    if v_id is null then raise exception 'resposta rápida não encontrada' using errcode = '42501'; end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ---------- citação: liga a mensagem que acaba de ser registrada (de saída, minha) à mensagem original e devolve o identificador do WhatsApp da original (para a Meta mostrar a citação)
-- Confere a citação ANTES de criar a mensagem: só mensagens de WhatsApp (recebidas ou enviadas) da MESMA conversa, com identificador da Meta.
-- Nota interna, aviso do sistema ou mensagem sem identificador NUNCA viram citação para o paciente. Não grava nada.
create or replace function public.chat_quote_resolve(p_conversation uuid, p_reply_to uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; q public.crm_messages;
begin
  if v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if c.id is null or not private.conv_can_reply(c.id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into q from public.crm_messages where id = p_reply_to and conversation_id = c.id;
  if q.id is null then return jsonb_build_object('ok', false, 'reason', 'original', 'message', 'A mensagem original não foi encontrada nesta conversa.'); end if;
  if q.direction not in ('inbound', 'outbound') then return jsonb_build_object('ok', false, 'reason', 'nota', 'message', 'Notas internas e avisos do sistema não podem ser citados em mensagem para o paciente.'); end if;
  if q.provider_message_id is null or q.provider_message_id !~ '^[A-Za-z0-9._=+/-]{5,200}$' then
    return jsonb_build_object('ok', false, 'reason', 'sem_identificador', 'message', 'Esta mensagem não tem o identificador do WhatsApp (foi registrada à mão ou não chegou a sair), então não dá para citá-la no WhatsApp do paciente.');
  end if;
  return jsonb_build_object('ok', true, 'wamid', q.provider_message_id);
end $$;

-- Grava a citação na mensagem de saída (só o autor, uma vez), depois que a função montou o pedido à Meta COM o contexto. Mesmas travas da resolução.
create or replace function public.chat_send_reply_context(p_message uuid, p_reply_to uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); m public.crm_messages; q public.crm_messages;
begin
  if v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into m from public.crm_messages where id = p_message and direction = 'outbound' and author_user_id = v_me;
  if m.id is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into q from public.crm_messages where id = p_reply_to and conversation_id = m.conversation_id;
  if q.id is null or q.id = m.id then return jsonb_build_object('ok', false, 'reason', 'original'); end if;
  if q.direction not in ('inbound', 'outbound') then return jsonb_build_object('ok', false, 'reason', 'nota'); end if;
  if q.provider_message_id is null or q.provider_message_id !~ '^[A-Za-z0-9._=+/-]{5,200}$' then return jsonb_build_object('ok', false, 'reason', 'sem_identificador'); end if;
  update public.crm_messages set reply_to_id = q.id where id = m.id and reply_to_id is null;
  return jsonb_build_object('ok', true, 'wamid', q.provider_message_id);
end $$;

-- ---------- recebimento: guarda a citação feita pelo contato (a Meta manda o identificador da mensagem citada)
create or replace function private.chat_apply_message(e public.chat_events) returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.chat_accounts; pl jsonb := e.payload; v_digits text; v_wamid text; v_type text; v_text text; v_name text; v_person uuid; v_conv uuid; v_opp uuid;
  v_pipe uuid; v_stage uuid; v_owner uuid; v_at timestamptz; v_body text; v_new_person boolean := false; v_cs public.crm_conversations; v_msg uuid; v_mid uuid; v_media jsonb := pl -> 'media'; v_mime text; v_reply uuid;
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

  -- citação feita pelo contato: só vale se a mensagem citada é desta mesma conversa
  v_reply := (select m.id from public.crm_messages m where m.conversation_id = v_conv and m.direction in ('inbound', 'outbound') and m.provider_message_id = nullif(left(coalesce(pl ->> 'reply_to', ''), 200), '') limit 1);
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, status_at, message_type, chat_account_id, created_at, reply_to_id)
    select c.org_id, c.unit_id, c.id, 'inbound', v_body, 'whatsapp_cloud', 'whatsapp_cloud', v_wamid, 'received', v_at, v_type, a.id, v_at, v_reply from public.crm_conversations c where c.id = v_conv;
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

-- ---------- permissões
revoke all on function public.chat_quick_reply_save(uuid, text, text, text, text, boolean), public.chat_send_reply_context(uuid, uuid), public.chat_quote_resolve(uuid, uuid) from public, anon;
grant execute on function public.chat_quick_reply_save(uuid, text, text, text, text, boolean), public.chat_send_reply_context(uuid, uuid), public.chat_quote_resolve(uuid, uuid) to authenticated;
revoke all on function private.chat_apply_message(public.chat_events) from public, anon, authenticated;
