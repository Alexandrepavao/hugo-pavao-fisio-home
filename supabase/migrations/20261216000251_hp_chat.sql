-- HP Chat (app Meta "HP Chat", WhatsApp Cloud API oficial) — Sprint 01: central de Conversas passa a RECEBER e ENVIAR pelo WhatsApp.
-- Reaproveita crm_conversations / crm_messages (migration 077); NÃO cria outro CRM e NÃO toca o HP Growth (meta_*).
--
-- Regras que o banco garante (a Edge Function só transporta):
--  * Eventos da Meta são gravados ANTES do HTTP 200 (chat_events_enqueue) e processados depois (chat_events_drain). Chave única por evento = sem duplicidade.
--  * Mensagem recebida: mesma `wamid` nunca entra duas vezes. O contato é procurado SÓ na organização e na unidade da conta (isolamento).
--  * Status (enviada → entregue → lida) só avança: evento fora de ordem não regride (chat_message_status guarda o maior).
--  * Aceite da Graph API = "accepted" (aguardando confirmação). "enviada/entregue/lida" só vêm do webhook de status.
--  * Envio: um clique/retentativa com o mesmo client_request_id nunca gera segunda chamada à Graph API (at-most-once); incerteza vira "falhou — não confirmado".
--  * Janela de 24 h conta SOMENTE mensagens vindas do WhatsApp (last_customer_message_at); fora dela, só modelo de UTILIDADE aprovado e com autorização (opt-in) registrada.
--  * Nenhum segredo no banco: token, App Secret e token de verificação ficam nos Secrets da Edge Function.

-- ---------------------------------------------------------------- contas (número → unidade)
create table public.chat_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  unit_id uuid not null,
  pipeline_id uuid references public.pipelines(id) on delete set null,          -- funil dos contatos novos; nulo = funil de pacientes
  phone_number_id text not null unique check (phone_number_id ~ '^[0-9]{5,30}$'),
  waba_id text not null check (waba_id ~ '^[0-9]{5,30}$'),
  display_phone text check (display_phone is null or length(display_phone) <= 40),
  label text not null default 'HP Chat' check (length(btrim(label)) between 1 and 80),
  is_test boolean not null default true,                                          -- número de teste da Meta
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (unit_id, org_id) references public.units (id, org_id) on delete restrict
);
create index chat_accounts_unit_idx on public.chat_accounts (org_id, unit_id) where active;
create trigger chat_accounts_touch before update on public.chat_accounts for each row execute function private.touch_updated_at();
create trigger audit_chat_accounts after insert or update or delete on public.chat_accounts
  for each row execute function private.audit_row('unit_id','phone_number_id','waba_id','active','is_test','pipeline_id');

-- ---------------------------------------------------------------- permissão de contato por WhatsApp (opt-in / opt-out)
create table public.chat_contact_state (
  person_id uuid primary key references public.people(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  wa_id text check (wa_id is null or wa_id ~ '^[0-9]{8,15}$'),                  -- número como a Meta o entrega (destino preferido do envio)
  opt_in_at timestamptz,
  opt_in_source text check (opt_in_source in ('formulario','pedido_do_contato','presencial','telefone','cadastro','outro')),
  opt_in_note text check (opt_in_note is null or length(opt_in_note) <= 300),
  opt_in_by uuid references auth.users(id) on delete set null,
  opted_out_at timestamptz,
  opted_out_reason text check (opted_out_reason in ('palavra_chave','atendente')),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- modelos de mensagem (espelho dos modelos da Meta; só o necessário para enviar)
create table public.chat_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  account_id uuid not null references public.chat_accounts(id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9_]{1,255}$'),
  language text not null check (language ~ '^[a-z]{2}(_[A-Z]{2})?$'),
  category text not null,
  status text not null,
  body_text text not null check (length(body_text) <= 1100),
  variable_count int not null default 0 check (variable_count between 0 and 10),
  supported boolean not null default false,                                      -- só corpo com variáveis numeradas; sem mídia/botões dinâmicos
  synced_at timestamptz not null default now(),
  unique (account_id, name, language)
);

-- ---------------------------------------------------------------- eventos do webhook (fila + idempotência). Conteúdo mínimo e temporário.
create table public.chat_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique check (length(event_key) between 3 and 200),
  account_id uuid references public.chat_accounts(id) on delete set null,
  kind text not null check (kind in ('message','status')),
  payload jsonb,                                                                  -- extração mínima; vira NULL quando o evento termina ou aos 14 dias
  status text not null default 'pending' check (status in ('pending','processing','done','failed','dead')),
  attempts int not null default 0, next_attempt_at timestamptz not null default now(), claimed_at timestamptz,
  last_error text, received_at timestamptz not null default now(), processed_at timestamptz
);
create index chat_events_queue_idx on public.chat_events (next_attempt_at) where status in ('pending','failed','processing');
create index chat_events_received_idx on public.chat_events (received_at);

-- maior estado já visto de cada mensagem enviada (existe mesmo que o evento chegue ANTES de a mensagem ser registrada)
create table public.chat_message_status (
  provider_message_id text primary key,
  status text not null check (status in ('sent','failed','delivered','read')),
  rank int not null,
  sent_at timestamptz, delivered_at timestamptz, read_at timestamptz, failed_at timestamptz,
  error_code text, error_message text,
  updated_at timestamptz not null default now()
);

alter table public.chat_accounts enable row level security;
alter table public.chat_contact_state enable row level security;
alter table public.chat_templates enable row level security;
alter table public.chat_events enable row level security;
alter table public.chat_message_status enable row level security;
revoke all on public.chat_accounts, public.chat_contact_state, public.chat_templates, public.chat_events, public.chat_message_status from anon, authenticated, public;
-- sem policies de leitura: tudo passa por funções (security definer) que conferem organização, unidade e papel.

-- ---------------------------------------------------------------- crm_conversations / crm_messages: colunas novas (nada é removido)
alter table public.crm_conversations add column last_customer_message_at timestamptz;     -- só o webhook preenche (resposta registrada à mão NÃO abre a janela)

alter table public.crm_messages
  add column provider text check (provider in ('whatsapp_cloud')),
  add column provider_message_id text,
  add column status text check (status in ('queued','sending','accepted','sent','delivered','read','failed','received')),
  add column status_at timestamptz,
  add column error_code text,
  add column error_message text check (error_message is null or length(error_message) <= 400),
  add column message_type text not null default 'text' check (message_type in ('text','template','image','audio','video','document','sticker','location','contacts','interactive','reaction','unsupported')),
  add column template_id uuid references public.chat_templates(id) on delete set null,
  add column template_name text,
  add column client_request_id uuid,
  add column chat_account_id uuid references public.chat_accounts(id) on delete set null;
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.crm_messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%whatsapp_opened%';
  if c is not null then execute format('alter table public.crm_messages drop constraint %I', c); end if;
end $$;
alter table public.crm_messages add constraint crm_messages_delivery_check check (delivery in ('registered','whatsapp_opened','whatsapp_cloud'));
alter table public.crm_messages add constraint crm_messages_provider_coherent check ((delivery = 'whatsapp_cloud') = (provider is not null));
create unique index crm_messages_provider_uq on public.crm_messages (provider_message_id) where provider_message_id is not null;
create unique index crm_messages_request_uq on public.crm_messages (conversation_id, client_request_id) where client_request_id is not null;

-- ---------------------------------------------------------------- auxiliares
-- Variantes do número: o WhatsApp entrega alguns celulares brasileiros SEM o nono dígito (e o cadastro pode tê-lo, ou o contrário).
create or replace function private.chat_phone_variants(p text) returns text[] language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d = '' then return '{}'::text[]; end if;
  if d ~ '^55[1-9][0-9]9[0-9]{8}$' then return array[d, substr(d, 1, 4) || substr(d, 6)]; end if;
  if d ~ '^55[1-9][0-9][6-9][0-9]{7}$' then return array[d, substr(d, 1, 4) || '9' || substr(d, 5)]; end if;
  return array[d];
end $$;

-- Contato pelo telefone: SÓ na organização e na unidade da conta. Nunca devolve pessoa de outra organização/unidade.
create or replace function private.chat_find_person(p_org uuid, p_unit uuid, p_digits text) returns uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.people p
    join public.person_contacts c on c.person_id = p.id and c.org_id = p.org_id
   where p.org_id = p_org and p.unit_id = p_unit and p.merged_into_id is null
     and c.org_id = p_org and c.type in ('phone','whatsapp') and c.normalized = any (private.chat_phone_variants(p_digits))
   order by (select count(*) from public.crm_conversations cc where cc.person_id = p.id and cc.channel = 'whatsapp') desc, p.created_at, p.id
   limit 1 $$;

create or replace function private.chat_status_rank(s text) returns int language sql immutable set search_path = '' as $$
  select case s when 'queued' then 0 when 'sending' then 1 when 'accepted' then 2 when 'sent' then 3 when 'failed' then 4 when 'delivered' then 5 when 'read' then 6 else -1 end $$;

create or replace function private.chat_window_open(p_conv uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select c.last_customer_message_at > now() - interval '24 hours' from public.crm_conversations c where c.id = p_conv), false) $$;

-- ---------------------------------------------------------------- SERVICE ROLE: persistir eventos (chamado ANTES de responder 200 à Meta)
-- p_events: [{key, kind('message'|'status'), phone_number_id, payload}]. Número não cadastrado/inativo → ignorado (nada é gravado).
create or replace function public.chat_events_enqueue(p_events jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e jsonb; v_acc uuid; v_new int := 0; v_dup int := 0; v_ign int := 0; v_id uuid;
begin
  if jsonb_typeof(p_events) <> 'array' then raise exception 'eventos inválidos'; end if;
  for e in select * from jsonb_array_elements(p_events) loop
    select id into v_acc from public.chat_accounts where phone_number_id = e ->> 'phone_number_id' and active;
    if v_acc is null or (e ->> 'kind') not in ('message','status') or coalesce(length(e ->> 'key'), 0) not between 3 and 200 then v_ign := v_ign + 1; continue; end if;
    insert into public.chat_events (event_key, account_id, kind, payload) values (e ->> 'key', v_acc, e ->> 'kind', e -> 'payload')
      on conflict (event_key) do nothing returning id into v_id;
    if v_id is null then v_dup := v_dup + 1; else v_new := v_new + 1; end if;
    v_id := null;
  end loop;
  return jsonb_build_object('new', v_new, 'duplicates', v_dup, 'ignored', v_ign);
end $$;

-- ---------------------------------------------------------------- processamento: mensagem recebida
create or replace function private.chat_apply_message(e public.chat_events) returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.chat_accounts; pl jsonb := e.payload; v_digits text; v_wamid text; v_type text; v_text text; v_name text; v_person uuid; v_conv uuid; v_opp uuid;
  v_pipe uuid; v_stage uuid; v_owner uuid; v_at timestamptz; v_body text; v_new_person boolean := false; v_cs public.crm_conversations;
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
    else case v_type when 'image' then '[imagem recebida — o arquivo não é baixado nesta versão]' when 'audio' then '[áudio recebido — o arquivo não é baixado nesta versão]'
      when 'video' then '[vídeo recebido — o arquivo não é baixado nesta versão]' when 'document' then '[documento recebido — o arquivo não é baixado nesta versão]'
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

-- ---------------------------------------------------------------- processamento: status de entrega (monotônico) e sincronização com a mensagem
create or replace function private.chat_sync_message_status(p_wamid text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.chat_message_status; m public.crm_messages; v_new text;
begin
  select * into s from public.chat_message_status where provider_message_id = p_wamid;
  select * into m from public.crm_messages where provider_message_id = p_wamid and direction = 'outbound' for update;
  if s.provider_message_id is null or m.id is null then return; end if;
  if private.chat_status_rank(s.status) <= private.chat_status_rank(m.status) then return; end if;         -- nunca regride
  v_new := s.status;
  update public.crm_messages set status = v_new, status_at = coalesce(case v_new when 'read' then s.read_at when 'delivered' then s.delivered_at when 'failed' then s.failed_at else s.sent_at end, now()),
    error_code = case when v_new = 'failed' then s.error_code else error_code end, error_message = case when v_new = 'failed' then s.error_message else error_message end where id = m.id;
  -- a primeira confirmação real de envio entra no histórico do lead (último contato / primeira resposta)
  if m.status in ('queued','sending','accepted') and v_new in ('sent','delivered','read') then
    insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary, created_by)
      select c.org_id, c.person_id, c.unit_id, c.opportunity_id, 'whatsapp', 'WhatsApp enviado e confirmado pela Meta: ' || left(m.body, 200), m.author_user_id from public.crm_conversations c where c.id = m.conversation_id;
  end if;
end $$;

create or replace function private.chat_apply_status(e public.chat_events) returns void language plpgsql security definer set search_path = '' as $$
declare pl jsonb := e.payload; v_w text := pl ->> 'wamid'; v_st text := pl ->> 'status'; v_rank int; v_at timestamptz; v_code text; v_msg text;
begin
  if v_w is null or length(v_w) > 200 or v_st not in ('sent','delivered','read','failed') then return; end if;     -- outros estados (ex.: deleted) não interessam
  v_rank := private.chat_status_rank(v_st);
  v_at := least(coalesce(to_timestamp(nullif(pl ->> 'ts', '')::bigint), now()), now());
  v_code := nullif(left(coalesce(pl ->> 'error_code', ''), 20), '');
  v_msg := nullif(left(regexp_replace(coalesce(pl ->> 'error_title', ''), '[[:cntrl:]]', ' ', 'g'), 300), '');
  insert into public.chat_message_status as s (provider_message_id, status, rank, sent_at, delivered_at, read_at, failed_at, error_code, error_message)
    values (v_w, v_st, v_rank, case when v_st = 'sent' then v_at end, case when v_st = 'delivered' then v_at end, case when v_st = 'read' then v_at end,
            case when v_st = 'failed' then v_at end, case when v_st = 'failed' then v_code end, case when v_st = 'failed' then v_msg end)
  on conflict (provider_message_id) do update set
    status = case when excluded.rank > s.rank then excluded.status else s.status end, rank = greatest(s.rank, excluded.rank),
    sent_at = coalesce(s.sent_at, excluded.sent_at), delivered_at = coalesce(s.delivered_at, excluded.delivered_at), read_at = coalesce(s.read_at, excluded.read_at),
    failed_at = coalesce(s.failed_at, excluded.failed_at), error_code = coalesce(s.error_code, excluded.error_code), error_message = coalesce(s.error_message, excluded.error_message),
    updated_at = now();
  perform private.chat_sync_message_status(v_w);
end $$;

-- envios que ficaram presos (função caiu no meio): nunca são reenviados sozinhos
create or replace function private.chat_fail_stuck_sends() returns int language plpgsql security definer set search_path = '' as $$
declare n int := 0; n2 int := 0;
begin
  update public.crm_messages set status = 'failed', status_at = now(), error_code = 'nao_enviada', error_message = 'A mensagem não chegou a ser enviada. Pode tentar de novo.'
   where provider = 'whatsapp_cloud' and direction = 'outbound' and status = 'queued' and created_at < now() - interval '5 minutes';
  get diagnostics n = row_count;
  update public.crm_messages set status = 'failed', status_at = now(), error_code = 'nao_confirmada', error_message = 'Não foi possível confirmar se a mensagem saiu. Confira a conversa no WhatsApp antes de tentar de novo.'
   where provider = 'whatsapp_cloud' and direction = 'outbound' and status = 'sending' and status_at < now() - interval '5 minutes';
  get diagnostics n2 = row_count;
  return n + n2;
end $$;

-- ---------------------------------------------------------------- SERVICE ROLE / agenda: processa a fila de eventos
create or replace function public.chat_events_drain(p_limit int default 50) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.chat_events; v_done int := 0; v_failed int := 0; v_stuck int; v_att int;
begin
  for r in select * from public.chat_events
            where (status in ('pending','failed') and next_attempt_at <= now()) or (status = 'processing' and claimed_at < now() - interval '5 minutes')
            order by received_at limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked loop
    v_att := r.attempts + 1;                                -- contado FORA do bloco: uma falha desfaz o que foi feito dentro dele
    begin
      update public.chat_events set status = 'processing', claimed_at = now(), attempts = v_att where id = r.id returning * into r;
      if r.kind = 'message' then perform private.chat_apply_message(r); else perform private.chat_apply_status(r); end if;
      update public.chat_events set status = 'done', processed_at = now(), payload = null, claimed_at = null, last_error = null where id = r.id;   -- conteúdo bruto some assim que termina
      v_done := v_done + 1;
    exception when others then
      update public.chat_events set status = case when v_att >= 8 then 'dead' else 'failed' end, attempts = v_att, claimed_at = null,
        next_attempt_at = now() + least(interval '6 hours', interval '1 minute' * power(2, v_att)), last_error = left(sqlstate || ': ' || sqlerrm, 300) where id = r.id;
      v_failed := v_failed + 1;
    end;
  end loop;
  v_stuck := private.chat_fail_stuck_sends();
  return jsonb_build_object('done', v_done, 'failed', v_failed, 'stuck_sends', v_stuck);
end $$;

-- retenção: conteúdo bruto some aos 14 dias (mesmo de evento que nunca foi processado); a chave de idempotência fica 30 dias
create or replace function private.chat_events_purge() returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.chat_events set payload = null where payload is not null and received_at < now() - interval '14 days';
  update public.chat_events set status = 'dead' where status in ('pending','failed','processing') and received_at < now() - interval '14 days';
  delete from public.chat_events where received_at < now() - interval '30 days';
  delete from public.chat_message_status where updated_at < now() - interval '60 days';
end $$;
create or replace function private.chat_tick() returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.chat_events where (status in ('pending','failed') and next_attempt_at <= now()) or (status = 'processing' and claimed_at < now() - interval '5 minutes'))
     or exists (select 1 from public.crm_messages where provider = 'whatsapp_cloud' and status in ('queued','sending') and created_at < now() - interval '5 minutes') then
    perform public.chat_events_drain(100);
  end if;
end $$;
revoke all on function private.chat_tick(), private.chat_events_purge(), private.chat_fail_stuck_sends() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from cron.job where jobname = 'chat-events-drain') then perform cron.unschedule('chat-events-drain'); end if;
  perform cron.schedule('chat-events-drain', '* * * * *', 'select private.chat_tick()');
  if exists (select 1 from cron.job where jobname = 'chat-events-purge') then perform cron.unschedule('chat-events-purge'); end if;
  perform cron.schedule('chat-events-purge', '30 6 * * *', 'select private.chat_events_purge()');
end $$;

-- ---------------------------------------------------------------- ENVIO: preparar (com o JWT do atendente), iniciar, aceitar, falhar
-- Devolve {ok:false, reason, message} para bloqueios de negócio (janela, opt-in, descadastro…) e levanta exceção só para falta de permissão.
create or replace function public.chat_send_prepare(p_conversation uuid, p_request uuid, p_kind text, p_text text default null, p_template uuid default null, p_vars jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid()); c public.crm_conversations; a public.chat_accounts; cs public.chat_contact_state; t public.chat_templates; m public.crm_messages;
  v_to text; v_body text; v_win boolean; v_vars text[] := '{}'; i int; v text; v_id uuid;
begin
  if v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  if p_request is null then raise exception 'identificador da solicitação ausente'; end if;
  if p_kind not in ('text','template') then raise exception 'tipo de envio inválido'; end if;
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if c.id is null or not private.conv_can_act(c.id) then raise exception 'entre na conversa para responder' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('chat_send:' || c.id::text, 0));

  select * into m from public.crm_messages where conversation_id = c.id and client_request_id = p_request;
  if m.id is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'message_id', m.id, 'status', m.status); end if;   -- mesmo clique/retentativa: nada novo
  if c.channel <> 'whatsapp' then return jsonb_build_object('ok', false, 'reason', 'canal', 'message', 'Esta conversa não é de WhatsApp.'); end if;
  select * into a from public.chat_accounts where org_id = c.org_id and unit_id = c.unit_id and active order by created_at, id limit 1;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'nao_configurado', 'message', 'O HP Chat não está configurado para a unidade desta conversa.'); end if;
  select * into cs from public.chat_contact_state where person_id = c.person_id and org_id = c.org_id;
  if cs.opted_out_at is not null then return jsonb_build_object('ok', false, 'reason', 'descadastrado', 'message', 'Este contato pediu para não receber mensagens por WhatsApp.'); end if;
  v_win := private.chat_window_open(c.id);

  if p_kind = 'text' then
    v_body := btrim(coalesce(p_text, ''));
    if v_body = '' then raise exception 'escreva a mensagem'; end if;
    if length(v_body) > 4000 then raise exception 'mensagem acima de 4000 caracteres'; end if;
    if not v_win then return jsonb_build_object('ok', false, 'reason', 'janela_fechada', 'message', 'A janela de 24 horas está fechada: só é possível enviar um modelo aprovado.'); end if;
    -- clique repetido com outro identificador: mesma pessoa, mesmo texto, nos últimos 10 s
    select * into m from public.crm_messages where conversation_id = c.id and direction = 'outbound' and provider = 'whatsapp_cloud' and author_user_id = v_me and body = v_body
       and message_type = 'text' and status <> 'failed' and created_at > now() - interval '10 seconds' order by created_at desc limit 1;
    if m.id is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'message_id', m.id, 'status', m.status); end if;
  else
    select * into t from public.chat_templates where id = p_template and account_id = a.id and org_id = c.org_id;
    if t.id is null then return jsonb_build_object('ok', false, 'reason', 'modelo', 'message', 'Modelo não encontrado para esta conta.'); end if;
    if t.status <> 'APPROVED' or upper(t.category) <> 'UTILITY' or not t.supported then
      return jsonb_build_object('ok', false, 'reason', 'modelo', 'message', 'Só modelos aprovados, de utilidade e sem recursos não suportados podem ser enviados.'); end if;
    if not v_win and (cs.opt_in_at is null) then
      return jsonb_build_object('ok', false, 'reason', 'sem_autorizacao', 'message', 'Registre a autorização do contato para receber mensagens por WhatsApp antes de iniciar a conversa com um modelo.'); end if;
    if jsonb_typeof(coalesce(p_vars, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_vars, '[]'::jsonb)) <> t.variable_count then
      return jsonb_build_object('ok', false, 'reason', 'variaveis', 'message', format('Este modelo precisa de %s variável(is).', t.variable_count)); end if;
    v_body := t.body_text;
    for i in 1..t.variable_count loop
      v := btrim(p_vars ->> (i - 1));
      if v is null or v = '' or length(v) > 200 or v ~ '[\r\n\t]' then return jsonb_build_object('ok', false, 'reason', 'variaveis', 'message', format('A variável %s está vazia, longa demais ou tem quebra de linha.', i)); end if;
      v_vars := v_vars || v; v_body := replace(v_body, '{{' || i || '}}', v);
    end loop;
  end if;

  v_to := coalesce(cs.wa_id, (select pc.normalized from public.person_contacts pc where pc.person_id = c.person_id and pc.org_id = c.org_id and pc.type in ('whatsapp','phone')
                                order by (pc.type = 'whatsapp') desc, pc.is_primary desc, pc.created_at limit 1));
  if v_to is null or v_to !~ '^[0-9]{8,15}$' then return jsonb_build_object('ok', false, 'reason', 'sem_telefone', 'message', 'Esta pessoa não tem telefone válido cadastrado.'); end if;

  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, template_id, template_name, client_request_id, chat_account_id, author_user_id)
    values (c.org_id, c.unit_id, c.id, 'outbound', v_body, 'whatsapp_cloud', 'whatsapp_cloud', 'queued', now(), case p_kind when 'text' then 'text' else 'template' end,
            t.id, t.name, p_request, a.id, v_me) returning id into v_id;
  update public.crm_conversations set last_message_at = clock_timestamp(), last_message_preview = left(v_body, 160), last_message_direction = 'outbound' where id = c.id;
  insert into public.crm_conversation_reads (conversation_id, user_id, last_read_at) values (c.id, v_me, clock_timestamp())
    on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  return jsonb_build_object('ok', true, 'duplicate', false, 'message_id', v_id, 'to', v_to, 'phone_number_id', a.phone_number_id, 'kind', p_kind, 'text', v_body,
    'template_name', t.name, 'language', t.language, 'variables', to_jsonb(v_vars));
end $$;

-- o ÚNICO caminho para chamar a Graph API: só quem transita queued → sending pode enviar (at-most-once)
create or replace function public.chat_send_begin(p_message uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.crm_messages set status = 'sending', status_at = now() where id = p_message and provider = 'whatsapp_cloud' and direction = 'outbound' and status = 'queued';
  get diagnostics n = row_count; return n = 1;
end $$;
create or replace function public.chat_send_accepted(p_message uuid, p_wamid text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_wamid is null or length(p_wamid) not between 5 and 200 then raise exception 'identificador da Meta inválido'; end if;
  update public.crm_messages set status = 'accepted', status_at = now(), provider_message_id = p_wamid where id = p_message and status = 'sending';
  perform private.chat_sync_message_status(p_wamid);      -- o status pode ter chegado ANTES de este registro
end $$;
create or replace function public.chat_send_failed(p_message uuid, p_code text, p_text text) returns void language sql security definer set search_path = '' as $$
  update public.crm_messages set status = 'failed', status_at = now(), error_code = left(coalesce(p_code, 'erro'), 20), error_message = left(coalesce(p_text, 'Falha no envio.'), 400)
   where id = p_message and provider = 'whatsapp_cloud' and status in ('queued','sending') $$;

-- ---------------------------------------------------------------- tela: estado da conversa (janela, autorização, modelos) — só quem lê a conversa da unidade
create or replace function public.chat_conversation_state(p_conversation uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.crm_conversations; a public.chat_accounts; cs public.chat_contact_state; v_exp timestamptz;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if c.id is null or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into a from public.chat_accounts where org_id = c.org_id and unit_id = c.unit_id and active order by created_at, id limit 1;
  if a.id is null or c.channel <> 'whatsapp' then return jsonb_build_object('enabled', false); end if;
  select * into cs from public.chat_contact_state where person_id = c.person_id and org_id = c.org_id;
  v_exp := c.last_customer_message_at + interval '24 hours';
  return jsonb_build_object('enabled', true, 'label', a.label, 'is_test', a.is_test, 'window_open', coalesce(v_exp > now(), false), 'window_expires_at', v_exp,
    'opt_in_at', cs.opt_in_at, 'opt_in_source', cs.opt_in_source, 'opted_out_at', cs.opted_out_at, 'opted_out_reason', cs.opted_out_reason,
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'language', t.language, 'body_text', t.body_text, 'variable_count', t.variable_count) order by t.name)
                             from public.chat_templates t where t.account_id = a.id and t.status = 'APPROVED' and upper(t.category) = 'UTILITY' and t.supported), '[]'::jsonb));
end $$;

-- autorização (opt-in) ou descadastro registrado pelo atendente
create or replace function public.chat_opt_in_set(p_person uuid, p_granted boolean, p_source text default null, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_org uuid := private.current_org();
begin
  if v_me is null or not private.can_write_person(p_person) then raise exception 'sem acesso a esta pessoa' using errcode = '42501'; end if;
  if p_granted then
    if p_source is null or p_source not in ('formulario','pedido_do_contato','presencial','telefone','cadastro','outro') then raise exception 'informe como a autorização foi obtida'; end if;
    insert into public.chat_contact_state (person_id, org_id, opt_in_at, opt_in_source, opt_in_note, opt_in_by) values (p_person, v_org, now(), p_source, nullif(left(btrim(coalesce(p_note, '')), 300), ''), v_me)
      on conflict (person_id) do update set opt_in_at = now(), opt_in_source = excluded.opt_in_source, opt_in_note = excluded.opt_in_note, opt_in_by = v_me, opted_out_at = null, opted_out_reason = null, updated_at = now();
  else
    insert into public.chat_contact_state (person_id, org_id, opted_out_at, opted_out_reason) values (p_person, v_org, now(), 'atendente')
      on conflict (person_id) do update set opted_out_at = now(), opted_out_reason = 'atendente', updated_at = now();
  end if;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, author_user_id)
    select c.org_id, c.unit_id, c.id, 'system', private.user_label(v_me) || case when p_granted then ' registrou a autorização do contato para receber mensagens por WhatsApp.' else ' registrou que o contato não quer receber mensagens por WhatsApp.' end, 'registered', v_me
      from public.crm_conversations c where c.person_id = p_person and c.org_id = v_org and c.channel = 'whatsapp';
end $$;

-- ---------------------------------------------------------------- administração (gestor/administrador operacional)
create or replace function public.chat_account_save(p_unit uuid, p_phone_number_id text, p_waba_id text, p_display text default null, p_pipeline uuid default null, p_test boolean default true, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_id uuid;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores configuram o HP Chat' using errcode = '42501'; end if;
  if not exists (select 1 from public.units where id = p_unit and org_id = v_org) then raise exception 'unidade inválida'; end if;
  if p_pipeline is not null and not exists (select 1 from public.pipelines where id = p_pipeline and org_id = v_org) then raise exception 'funil inválido'; end if;
  if exists (select 1 from public.chat_accounts where phone_number_id = p_phone_number_id and org_id <> v_org) then raise exception 'este número já pertence a outra organização'; end if;
  insert into public.chat_accounts (org_id, unit_id, pipeline_id, phone_number_id, waba_id, display_phone, is_test, active, created_by)
    values (v_org, p_unit, p_pipeline, btrim(p_phone_number_id), btrim(p_waba_id), nullif(btrim(coalesce(p_display, '')), ''), coalesce(p_test, true), coalesce(p_active, true), (select auth.uid()))
  on conflict (phone_number_id) do update set unit_id = excluded.unit_id, pipeline_id = excluded.pipeline_id, waba_id = excluded.waba_id, display_phone = excluded.display_phone,
    is_test = excluded.is_test, active = excluded.active
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.chat_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'unit_id', a.unit_id, 'unit', u.name, 'phone_number_id', a.phone_number_id, 'waba_id', a.waba_id, 'display_phone', a.display_phone,
        'is_test', a.is_test, 'active', a.active, 'templates', (select count(*) from public.chat_templates t where t.account_id = a.id), 'templates_eligible', (select count(*) from public.chat_templates t where t.account_id = a.id and t.status = 'APPROVED' and upper(t.category) = 'UTILITY' and t.supported)) order by a.created_at)
        from public.chat_accounts a join public.units u on u.id = a.unit_id where a.org_id = v_org), '[]'::jsonb),
    'events', (select jsonb_build_object('pending', count(*) filter (where e.status in ('pending','failed','processing')), 'dead', count(*) filter (where e.status = 'dead'), 'last_received_at', max(e.received_at))
                 from public.chat_events e join public.chat_accounts a on a.id = e.account_id where a.org_id = v_org));
end $$;

-- ---------------------------------------------------------------- SERVICE ROLE: espelho dos modelos (conta → org conferida pelo próprio banco)
create or replace function public.chat_templates_sync(p_account uuid, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.chat_accounts; r jsonb; n int := 0;
begin
  select * into a from public.chat_accounts where id = p_account;
  if a.id is null then raise exception 'conta não encontrada'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'modelos inválidos'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported, synced_at)
      values (a.org_id, a.id, r ->> 'name', r ->> 'language', upper(coalesce(r ->> 'category', '')), upper(coalesce(r ->> 'status', '')), left(coalesce(r ->> 'body_text', ''), 1100),
              least(coalesce((r ->> 'variable_count')::int, 0), 10), coalesce((r ->> 'supported')::boolean, false), now())
    on conflict (account_id, name, language) do update set category = excluded.category, status = excluded.status, body_text = excluded.body_text,
      variable_count = excluded.variable_count, supported = excluded.supported, synced_at = now();
    n := n + 1;
  end loop;
  delete from public.chat_templates where account_id = a.id and synced_at < now() and not exists (select 1 from public.crm_messages m where m.template_id = chat_templates.id);
  return jsonb_build_object('synced', n);
end $$;

-- ---------------------------------------------------------------- permissões de execução
do $$
declare f text;
begin
  foreach f in array array['public.chat_events_enqueue(jsonb)', 'public.chat_events_drain(int)', 'public.chat_send_begin(uuid)', 'public.chat_send_accepted(uuid, text)',
                           'public.chat_send_failed(uuid, text, text)', 'public.chat_templates_sync(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['public.chat_send_prepare(uuid, uuid, text, text, uuid, jsonb)', 'public.chat_conversation_state(uuid)', 'public.chat_opt_in_set(uuid, boolean, text, text)',
                           'public.chat_account_save(uuid, text, text, text, uuid, boolean, boolean)', 'public.chat_overview()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
