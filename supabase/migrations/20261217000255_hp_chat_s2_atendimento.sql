-- HP Chat · Sprint 02.2 — Gestão de atendimento: assumir, transferir, devolver à fila, encerrar/reabrir, histórico de responsáveis e controle de concorrência.
-- ADITIVA no esquema: uma tabela nova (crm_conversation_events), duas funções públicas novas (assume/release) e auxiliares privadas. As funções existentes são REDEFINIDAS
-- a partir das definições mais recentes (migration 077 e 253), com as mesmas assinaturas, e os GRANT/REVOKE são repetidos. Nenhum dado é removido ou alterado.
-- Regras novas (decididas pelo responsável):
--  · responder (enviar pelo HP Chat, abrir o WhatsApp registrando, registrar resposta recebida) exige ser participante da conversa; quem NÃO é participante não responde — nem gestor;
--    nota interna continua permitida a gestor sem assumir; conversa SEM responsável é assumida automaticamente por quem responder primeiro (trava de linha: só um vence).
--  · gestor assume uma conversa que está com outra pessoa por crm_conversation_assume(p_conversation, p_expected_owner): se o responsável mudou desde que a tela carregou, nada é feito e a tela é avisada.
--  · toda mudança de responsabilidade fica em crm_conversation_events (somente leitura para a equipe do CRM; escrita só pelas funções).

create table public.crm_conversation_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete restrict,
  unit_id uuid not null references public.units(id) on delete restrict,
  conversation_id uuid not null references public.crm_conversations(id) on delete cascade,
  kind text not null check (kind in ('opened','assumed','auto_assumed','joined','left','added','transferred','released','closed','reopened','status')),
  from_user uuid references auth.users(id) on delete set null,
  to_user uuid references auth.users(id) on delete set null,
  actor_user uuid references auth.users(id) on delete set null,
  note text check (note is null or length(note) <= 300),
  created_at timestamptz not null default clock_timestamp()
);
create index crm_conv_events_conv_idx on public.crm_conversation_events (conversation_id, created_at desc);
alter table public.crm_conversation_events enable row level security;
create policy crm_conv_events_read on public.crm_conversation_events for select to authenticated
  using (private.in_org(org_id) and private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], unit_id));
revoke insert, update, delete, truncate on public.crm_conversation_events from anon, authenticated;
grant select on public.crm_conversation_events to authenticated;

create or replace function private.conv_log(p_conv uuid, p_kind text, p_from uuid, p_to uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.crm_conversation_events (org_id, unit_id, conversation_id, kind, from_user, to_user, actor_user, note)
  select c.org_id, c.unit_id, c.id, p_kind, p_from, p_to, (select auth.uid()), p_note from public.crm_conversations c where c.id = p_conv;
end $$;

-- pode RESPONDER: participante, ou conversa sem responsável (quem responder a assume) para quem tem papel do CRM na unidade
create or replace function private.conv_can_reply(p_conv uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.crm_conversations c
    where c.id = p_conv and c.org_id = private.current_org()
      and private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id)
      and (exists (select 1 from public.crm_conversation_participants cp where cp.conversation_id = c.id and cp.user_id = (select auth.uid()))
           or not exists (select 1 from public.crm_conversation_participants cp where cp.conversation_id = c.id))) $$;

-- trava a conversa e garante quem responde: participante segue; conversa na fila é assumida por quem chegou primeiro; qualquer outro caso é recusado
create or replace function private.conv_claim_for_reply(p_conv uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations;
begin
  select * into c from public.crm_conversations where id = p_conv and org_id = private.current_org() for update;
  if not found or v_me is null or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  if exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and user_id = v_me) then return 'participant'; end if;
  if exists (select 1 from public.crm_conversation_participants where conversation_id = c.id) then
    raise exception 'assuma a conversa antes de responder' using errcode = '42501'; end if;
  insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by) values (c.id, v_me, 'owner', v_me);
  perform private.conv_handoff(c.id, null, v_me, false);
  perform private.conv_log(c.id, 'auto_assumed', null, v_me, 'primeira resposta');
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' assumiu a conversa ao responder.');
  return 'auto_assumed';
end $$;

-- o novo responsável recebe a oportunidade (se ainda era do anterior ou de ninguém; sempre com p_force) e os lembretes de envio pendentes
create or replace function private.conv_handoff(p_conv uuid, p_from uuid, p_to uuid, p_force boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.crm_conversations;
begin
  select * into c from public.crm_conversations where id = p_conv;
  if c.opportunity_id is not null then
    update public.opportunities set owner_user_id = p_to where id = c.opportunity_id and status = 'open' and (p_force or owner_user_id is null or owner_user_id is not distinct from p_from);
  end if;
  update public.crm_scheduled_messages set assignee_user_id = p_to where conversation_id = c.id and status = 'scheduled' and assignee_user_id is not distinct from p_from;
  update public.crm_tasks t set assignee_user_id = p_to from public.crm_scheduled_messages s
    where s.task_id = t.id and s.conversation_id = c.id and s.status = 'scheduled' and t.done_at is null and p_from is not null;
end $$;

-- ---------- mensagem do CONTATO em conversa encerrada: reabre, volta para a fila e preserva o histórico
-- Vale para qualquer caminho de entrada (webhook do HP Chat e registro manual). O gatilho roda no INSERT da mensagem, antes de o chamador atualizar a conversa.
-- Só remove a participação (quem atendia); mensagens, eventos, ficha, oportunidade e lembretes ficam como estão. Quem atendia consta no histórico (de → fila).
create or replace function private.crm_messages_inbound_reopen() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.crm_conversations; v_owner uuid; v_name text;
begin
  select * into c from public.crm_conversations where id = new.conversation_id for update;
  if c.id is null or c.status <> 'resolved' then return new; end if;
  select user_id into v_owner from public.crm_conversation_participants where conversation_id = c.id and role = 'owner';
  update public.crm_conversations set status = 'open' where id = c.id;
  perform private.conv_log(c.id, 'reopened', null, null, 'nova mensagem do contato');
  if exists (select 1 from public.crm_conversation_participants where conversation_id = c.id) then
    delete from public.crm_conversation_participants where conversation_id = c.id;
    perform private.conv_log(c.id, 'released', v_owner, null, 'voltou para a fila: nova mensagem do contato');
    v_name := case when v_owner is null then null else private.user_label(v_owner) end;
  end if;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery)
  values (c.org_id, c.unit_id, c.id, 'system', 'Nova mensagem do contato: a conversa foi reaberta e voltou para a fila' || coalesce(' (antes com ' || v_name || ')', '') || '.', 'registered');
  return new;
end $$;
drop trigger if exists crm_messages_inbound_reopen on public.crm_messages;
create trigger crm_messages_inbound_reopen after insert on public.crm_messages for each row when (new.direction = 'inbound') execute function private.crm_messages_inbound_reopen();
revoke all on function private.crm_messages_inbound_reopen() from public, anon, authenticated;

-- ---------- funções existentes, redefinidas (mesmas assinaturas)
create or replace function private.conv_add_message(p_conv uuid, p_direction text, p_body text, p_delivery text, p_author uuid, p_sched uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.crm_conversations; v_id uuid; v_body text := btrim(p_body);
begin
  select * into c from public.crm_conversations where id = p_conv for update;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, author_user_id, scheduled_message_id)
  values (c.org_id, c.unit_id, c.id, p_direction, v_body, p_delivery, p_author, p_sched) returning id into v_id;
  update public.crm_conversations set
    last_message_at = clock_timestamp(), last_message_preview = left(v_body, 160), last_message_direction = p_direction,
    last_inbound_at = case when p_direction = 'inbound' then clock_timestamp() else last_inbound_at end,
    status = case when p_direction in ('inbound','outbound') and status = 'resolved' then 'open' else status end
  where id = c.id;
  -- mensagem do contato em conversa encerrada é tratada pelo gatilho crm_messages_inbound_reopen (reabre, volta para a fila e registra); aqui só a resposta enviada
  if c.status = 'resolved' and p_direction = 'outbound' then perform private.conv_log(c.id, 'reopened', null, null, 'resposta enviada'); end if;
  -- mensagem enviada (e só ela) entra no histórico do lead: atualiza último contato e primeira resposta da oportunidade
  if p_direction = 'outbound' then
    insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary, created_by)
    values (c.org_id, c.person_id, c.unit_id, c.opportunity_id,
            case c.channel when 'phone' then 'call' when 'email' then 'email' else 'whatsapp' end,
            case when p_delivery = 'whatsapp_opened' then 'WhatsApp aberto com a mensagem (sem confirmação de envio): ' else 'Mensagem registrada na conversa: ' end || left(v_body, 200),
            p_author);
  end if;
  return v_id;
end $$;

create or replace function public.crm_conversation_open(p_person uuid, p_opportunity uuid default null, p_channel text default 'whatsapp')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid()); v_unit uuid; v_opp public.opportunities; v_id uuid; v_new boolean := false;
begin
  if v_org is null or v_me is null then raise exception 'sem acesso' using errcode = '42501'; end if;
  if p_channel not in ('whatsapp','phone','email') then raise exception 'canal inválido'; end if;
  if not private.can_write_person(p_person) then raise exception 'sem acesso a esta pessoa' using errcode = '42501'; end if;
  if p_opportunity is not null then
    select * into v_opp from public.opportunities where id = p_opportunity and person_id = p_person and org_id = v_org;
    if not found then raise exception 'oportunidade não pertence à pessoa'; end if;
    if not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], v_opp.unit_id) then raise exception 'sem acesso a esta oportunidade' using errcode = '42501'; end if;
    v_unit := v_opp.unit_id;
  else
    select unit_id into v_unit from public.people where id = p_person;
  end if;
  if v_unit is null then raise exception 'pessoa sem unidade: informe a unidade no cadastro'; end if;
  insert into public.crm_conversations (org_id, unit_id, person_id, opportunity_id, channel, created_by)
  values (v_org, v_unit, p_person, p_opportunity, p_channel, v_me)
  on conflict (org_id, person_id, channel) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.crm_conversations where org_id = v_org and person_id = p_person and channel = p_channel;
    if p_opportunity is not null then update public.crm_conversations set opportunity_id = p_opportunity where id = v_id and opportunity_id is distinct from p_opportunity; end if;
  else
    v_new := true;
  end if;
  if v_new then
    insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by) values (v_id, v_me, 'owner', v_me);
    perform private.conv_system_message(v_id, private.user_label(v_me) || ' abriu a conversa e é a responsável.');
    perform private.conv_log(v_id, 'opened', null, v_me, null);
  end if;
  return v_id;
end $$;

create or replace function public.crm_conversation_post(p_conversation uuid, p_direction text, p_body text, p_whatsapp_opened boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); v_id uuid;
begin
  if p_direction not in ('inbound','outbound','note') then raise exception 'tipo de mensagem inválido'; end if;
  if p_body is null or length(btrim(p_body)) = 0 then raise exception 'escreva a mensagem'; end if;
  if length(p_body) > 4000 then raise exception 'mensagem acima de 4000 caracteres'; end if;
  if p_direction = 'note' then   -- nota interna: participante ou gestor, sem precisar assumir
    if not (private.conv_can_act(p_conversation) or private.conv_can_reply(p_conversation)) then raise exception 'entre na conversa para registrar notas' using errcode = '42501'; end if;
  else                            -- resposta (enviada ou registrada): só quem atende; conversa na fila é assumida por quem responde primeiro
    perform private.conv_claim_for_reply(p_conversation);
  end if;
  v_id := private.conv_add_message(p_conversation, p_direction, p_body,
            case when p_direction = 'outbound' and p_whatsapp_opened then 'whatsapp_opened' else 'registered' end, v_me);
  insert into public.crm_conversation_reads (conversation_id, user_id, last_read_at) values (p_conversation, v_me, clock_timestamp())
    on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  return v_id;
end $$;

create or replace function public.crm_conversation_join(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; v_role text;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if not found or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  if exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and user_id = v_me) then return; end if;
  v_role := case when exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and role = 'owner') then 'collaborator' else 'owner' end;
  insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by) values (c.id, v_me, v_role, v_me);
  perform private.conv_system_message(c.id, private.user_label(v_me) || case v_role when 'owner' then ' assumiu a conversa.' else ' entrou na conversa.' end);
  perform private.conv_log(c.id, case v_role when 'owner' then 'assumed' else 'joined' end, null, v_me, null);
end $$;

create or replace function public.crm_conversation_leave(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; v_role text; v_next uuid;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if not found or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select role into v_role from public.crm_conversation_participants where conversation_id = c.id and user_id = v_me;
  if v_role is null then return; end if;
  delete from public.crm_conversation_participants where conversation_id = c.id and user_id = v_me;
  if v_role = 'owner' then   -- o colaborador mais antigo assume; sem colaborador, a conversa volta para a fila
    select user_id into v_next from public.crm_conversation_participants where conversation_id = c.id order by added_at, user_id limit 1;
    if v_next is not null then update public.crm_conversation_participants set role = 'owner' where conversation_id = c.id and user_id = v_next; end if;
  end if;
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' saiu da conversa.');
  perform private.conv_log(c.id, 'left', v_me, case when v_role = 'owner' then v_next else null end, case when v_role = 'owner' and v_next is null then 'conversa voltou para a fila' else null end);
end $$;

create or replace function public.crm_conversation_add_participant(p_conversation uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if not found or not private.conv_can_act(c.id) then raise exception 'sem permissão para adicionar atendentes' using errcode = '42501'; end if;
  if not private.user_crm_in_unit(p_user, c.unit_id) then raise exception 'o usuário não atende o CRM desta unidade'; end if;
  if exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and user_id = p_user) then return; end if;
  insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by)
  values (c.id, p_user, case when exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and role = 'owner') then 'collaborator' else 'owner' end, v_me);
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' adicionou ' || private.user_label(p_user) || ' à conversa.');
  perform private.conv_log(c.id, 'added', null, p_user, null);
end $$;

create or replace function public.crm_conversation_transfer(p_conversation uuid, p_to uuid, p_keep boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; v_from uuid;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org() for update;
  if not found or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select user_id into v_from from public.crm_conversation_participants where conversation_id = c.id and role = 'owner';
  if not (v_from = v_me or private.has_unit_role(array['manager','ops_admin','unit_manager']::public.app_role[], c.unit_id)) then
    raise exception 'só o responsável ou um gestor transfere a conversa' using errcode = '42501'; end if;
  if not private.user_crm_in_unit(p_to, c.unit_id) then raise exception 'o usuário não atende o CRM desta unidade'; end if;
  if v_from = p_to then return; end if;
  if v_from is not null then
    if p_keep then update public.crm_conversation_participants set role = 'collaborator' where conversation_id = c.id and user_id = v_from;
    else delete from public.crm_conversation_participants where conversation_id = c.id and user_id = v_from; end if;
  end if;
  insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by) values (c.id, p_to, 'owner', v_me)
    on conflict (conversation_id, user_id) do update set role = 'owner';
  if c.opportunity_id is not null then update public.opportunities set owner_user_id = p_to where id = c.opportunity_id and status = 'open'; end if;
  update public.crm_scheduled_messages set assignee_user_id = p_to where conversation_id = c.id and status = 'scheduled' and assignee_user_id is not distinct from v_from;
  update public.crm_tasks t set assignee_user_id = p_to from public.crm_scheduled_messages s
    where s.task_id = t.id and s.conversation_id = c.id and s.status = 'scheduled' and t.done_at is null;
  perform private.conv_log(c.id, 'transferred', v_from, p_to, case when p_keep then 'anterior continua como colaborador' else null end);
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' transferiu a conversa' || coalesce(' de ' || private.user_label(v_from), '') || ' para ' || private.user_label(p_to) || '.');
end $$;

create or replace function public.crm_conversation_set_status(p_conversation uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('open','pending','resolved') then raise exception 'estado inválido'; end if;
  if not private.conv_can_act(p_conversation) then raise exception 'entre na conversa para alterar o estado' using errcode = '42501'; end if;
  perform 1 from public.crm_conversations where id = p_conversation for update;
  if not exists (select 1 from public.crm_conversations where id = p_conversation and status <> p_status) then return; end if;
  update public.crm_conversations set status = p_status where id = p_conversation and status <> p_status;
  perform private.conv_log(p_conversation, case p_status when 'resolved' then 'closed' when 'open' then 'reopened' else 'status' end, null, null, case p_status when 'pending' then 'aguardando retorno' else null end);
  perform private.conv_system_message(p_conversation, private.user_label((select auth.uid())) || ' marcou a conversa como ' || case p_status when 'open' then 'aberta' when 'pending' then 'aguardando retorno' else 'resolvida' end || '.');
end $$;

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
  if c.id is null or not private.conv_can_reply(c.id) then raise exception 'assuma a conversa antes de responder' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('chat_send:' || c.id::text, 0));

  select * into m from public.crm_messages where conversation_id = c.id and client_request_id = p_request;
  if m.id is not null then return jsonb_build_object('ok', true, 'duplicate', true, 'message_id', m.id, 'status', m.status); end if;   -- mesmo clique/retentativa: nada novo
  if c.channel <> 'whatsapp' then return jsonb_build_object('ok', false, 'reason', 'canal', 'message', 'Esta conversa não é de WhatsApp.'); end if;
  select * into a from public.chat_accounts where org_id = c.org_id and unit_id = c.unit_id and active order by created_at, id limit 1;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'nao_configurado', 'message', 'O HP Chat não está configurado para a unidade desta conversa.'); end if;
  -- liberação gradual: enquanto a conta estiver em 'admins', só gestor/administrador operacional envia pelo HP Chat (os demais seguem com o WhatsApp manual)
  if a.rollout = 'admins' and not private.mkt_admin() then return jsonb_build_object('ok', false, 'reason', 'restrito', 'message', 'O envio pelo HP Chat está liberado só para administradores neste momento. Use o WhatsApp manual.'); end if;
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

  perform private.conv_claim_for_reply(c.id);   -- responde = assume (se estava na fila); se outra pessoa assumiu no meio do caminho, recusa
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, template_id, template_name, client_request_id, chat_account_id, author_user_id)
    values (c.org_id, c.unit_id, c.id, 'outbound', v_body, 'whatsapp_cloud', 'whatsapp_cloud', 'queued', now(), case p_kind when 'text' then 'text' else 'template' end,
            t.id, t.name, p_request, a.id, v_me) returning id into v_id;
  update public.crm_conversations set last_message_at = clock_timestamp(), last_message_preview = left(v_body, 160), last_message_direction = 'outbound' where id = c.id;
  insert into public.crm_conversation_reads (conversation_id, user_id, last_read_at) values (c.id, v_me, clock_timestamp())
    on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  return jsonb_build_object('ok', true, 'duplicate', false, 'message_id', v_id, 'to', v_to, 'phone_number_id', a.phone_number_id, 'kind', p_kind, 'text', v_body,
    'template_name', t.name, 'language', t.language, 'variables', to_jsonb(v_vars));
end $$;

-- assumir: gestor assume conversa de outra pessoa (o responsável anterior vira colaborador); qualquer pessoa do CRM assume conversa na fila.
-- p_expected_owner = o responsável que a tela viu; se mudou, devolve ok=false/reason='mudou' e NADA é alterado (controle de concorrência).
create or replace function public.crm_conversation_assume(p_conversation uuid, p_expected_owner uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; v_owner uuid;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org() for update;
  if not found or v_me is null or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select user_id into v_owner from public.crm_conversation_participants where conversation_id = c.id and role = 'owner';
  if v_owner = v_me then return jsonb_build_object('ok', true, 'already', true); end if;
  if v_owner is distinct from p_expected_owner then
    return jsonb_build_object('ok', false, 'reason', 'mudou', 'owner', v_owner, 'owner_name', case when v_owner is null then null else private.user_label(v_owner) end);
  end if;
  if v_owner is not null then
    if not private.has_unit_role(array['manager','ops_admin','unit_manager']::public.app_role[], c.unit_id) then raise exception 'só um gestor assume uma conversa que está com outra pessoa' using errcode = '42501'; end if;
    update public.crm_conversation_participants set role = 'collaborator' where conversation_id = c.id and user_id = v_owner;
  end if;
  insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by) values (c.id, v_me, 'owner', v_me)
    on conflict (conversation_id, user_id) do update set role = 'owner';
  perform private.conv_handoff(c.id, v_owner, v_me, false);
  perform private.conv_log(c.id, 'assumed', v_owner, v_me, case when v_owner is not null then 'anterior continua como colaborador' else null end);
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' assumiu a conversa' || coalesce(' de ' || private.user_label(v_owner), '') || '.');
  return jsonb_build_object('ok', true, 'previous_owner', v_owner);
end $$;

-- devolver à fila: o responsável (ou gestor) tira a conversa de todos os atendentes; ela volta a aparecer em "Fila" para qualquer pessoa assumir
create or replace function public.crm_conversation_release(p_conversation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; v_owner uuid;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org() for update;
  if not found or v_me is null or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select user_id into v_owner from public.crm_conversation_participants where conversation_id = c.id and role = 'owner';
  if not exists (select 1 from public.crm_conversation_participants where conversation_id = c.id) then return; end if;
  if not (v_owner = v_me or private.has_unit_role(array['manager','ops_admin','unit_manager']::public.app_role[], c.unit_id)) then raise exception 'só o responsável ou um gestor devolve a conversa para a fila' using errcode = '42501'; end if;
  delete from public.crm_conversation_participants where conversation_id = c.id;
  perform private.conv_log(c.id, 'released', v_owner, null, null);
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' devolveu a conversa para a fila.');
end $$;

-- permissões (repetidas ao redefinir)
revoke all on function private.conv_log(uuid, text, uuid, uuid, text), private.conv_can_reply(uuid), private.conv_claim_for_reply(uuid), private.conv_handoff(uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.crm_conversation_assume(uuid, uuid), public.crm_conversation_release(uuid) from public, anon;
grant execute on function public.crm_conversation_assume(uuid, uuid), public.crm_conversation_release(uuid) to authenticated;
revoke all on function public.crm_conversation_open(uuid, uuid, text), public.crm_conversation_post(uuid, text, text, boolean), public.crm_conversation_join(uuid), public.crm_conversation_leave(uuid),
  public.crm_conversation_add_participant(uuid, uuid), public.crm_conversation_transfer(uuid, uuid, boolean), public.crm_conversation_set_status(uuid, text),
  public.chat_send_prepare(uuid, uuid, text, text, uuid, jsonb) from public, anon;
grant execute on function public.crm_conversation_open(uuid, uuid, text), public.crm_conversation_post(uuid, text, text, boolean), public.crm_conversation_join(uuid), public.crm_conversation_leave(uuid),
  public.crm_conversation_add_participant(uuid, uuid), public.crm_conversation_transfer(uuid, uuid, boolean), public.crm_conversation_set_status(uuid, text),
  public.chat_send_prepare(uuid, uuid, text, text, uuid, jsonb) to authenticated;
