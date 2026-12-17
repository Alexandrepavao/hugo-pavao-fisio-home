-- ROLLBACK da migration 255 (HP Chat Sprint 02.2). NÃO é migration: só roda com autorização (contém DROP).
-- Restaura as 9 funções com as definições que estavam em PRODUÇÃO antes da 255 (lidas em 17/12/2026 por pg_get_functiondef) e remove os objetos novos.
-- Os GRANT/REVOKE existentes são preservados pelo CREATE OR REPLACE. Mensagens, contatos, participantes e histórico de oportunidades NÃO são tocados;
-- o histórico de responsáveis (crm_conversation_events) é removido junto com a tabela (faça backup antes se quiser guardá-lo).
begin;

CREATE OR REPLACE FUNCTION public.chat_send_prepare(p_conversation uuid, p_request uuid, p_kind text, p_text text DEFAULT NULL::text, p_template uuid DEFAULT NULL::uuid, p_vars jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, status_at, message_type, template_id, template_name, client_request_id, chat_account_id, author_user_id)
    values (c.org_id, c.unit_id, c.id, 'outbound', v_body, 'whatsapp_cloud', 'whatsapp_cloud', 'queued', now(), case p_kind when 'text' then 'text' else 'template' end,
            t.id, t.name, p_request, a.id, v_me) returning id into v_id;
  update public.crm_conversations set last_message_at = clock_timestamp(), last_message_preview = left(v_body, 160), last_message_direction = 'outbound' where id = c.id;
  insert into public.crm_conversation_reads (conversation_id, user_id, last_read_at) values (c.id, v_me, clock_timestamp())
    on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  return jsonb_build_object('ok', true, 'duplicate', false, 'message_id', v_id, 'to', v_to, 'phone_number_id', a.phone_number_id, 'kind', p_kind, 'text', v_body,
    'template_name', t.name, 'language', t.language, 'variables', to_jsonb(v_vars));
end $function$;

CREATE OR REPLACE FUNCTION public.crm_conversation_add_participant(p_conversation uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me uuid := (select auth.uid()); c public.crm_conversations;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if not found or not private.conv_can_act(c.id) then raise exception 'sem permissão para adicionar atendentes' using errcode = '42501'; end if;
  if not private.user_crm_in_unit(p_user, c.unit_id) then raise exception 'o usuário não atende o CRM desta unidade'; end if;
  if exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and user_id = p_user) then return; end if;
  insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by)
  values (c.id, p_user, case when exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and role = 'owner') then 'collaborator' else 'owner' end, v_me);
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' adicionou ' || private.user_label(p_user) || ' à conversa.');
end $function$;

CREATE OR REPLACE FUNCTION public.crm_conversation_join(p_conversation uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; v_role text;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if not found or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  if exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and user_id = v_me) then return; end if;
  v_role := case when exists (select 1 from public.crm_conversation_participants where conversation_id = c.id and role = 'owner') then 'collaborator' else 'owner' end;
  insert into public.crm_conversation_participants (conversation_id, user_id, role, added_by) values (c.id, v_me, v_role, v_me);
  perform private.conv_system_message(c.id, private.user_label(v_me) || case v_role when 'owner' then ' assumiu a conversa.' else ' entrou na conversa.' end);
end $function$;

CREATE OR REPLACE FUNCTION public.crm_conversation_leave(p_conversation uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.crm_conversation_open(p_person uuid, p_opportunity uuid DEFAULT NULL::uuid, p_channel text DEFAULT 'whatsapp'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  end if;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.crm_conversation_post(p_conversation uuid, p_direction text, p_body text, p_whatsapp_opened boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me uuid := (select auth.uid()); v_id uuid;
begin
  if p_direction not in ('inbound','outbound','note') then raise exception 'tipo de mensagem inválido'; end if;
  if p_body is null or length(btrim(p_body)) = 0 then raise exception 'escreva a mensagem'; end if;
  if length(p_body) > 4000 then raise exception 'mensagem acima de 4000 caracteres'; end if;
  if not private.conv_can_act(p_conversation) then raise exception 'entre na conversa para responder' using errcode = '42501'; end if;
  v_id := private.conv_add_message(p_conversation, p_direction, p_body,
            case when p_direction = 'outbound' and p_whatsapp_opened then 'whatsapp_opened' else 'registered' end, v_me);
  insert into public.crm_conversation_reads (conversation_id, user_id, last_read_at) values (p_conversation, v_me, clock_timestamp())
    on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.crm_conversation_set_status(p_conversation uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_status not in ('open','pending','resolved') then raise exception 'estado inválido'; end if;
  if not private.conv_can_act(p_conversation) then raise exception 'entre na conversa para alterar o estado' using errcode = '42501'; end if;
  update public.crm_conversations set status = p_status where id = p_conversation and status <> p_status;
  perform private.conv_system_message(p_conversation, private.user_label((select auth.uid())) || ' marcou a conversa como ' || case p_status when 'open' then 'aberta' when 'pending' then 'aguardando retorno' else 'resolvida' end || '.');
end $function$;

CREATE OR REPLACE FUNCTION public.crm_conversation_transfer(p_conversation uuid, p_to uuid, p_keep boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me uuid := (select auth.uid()); c public.crm_conversations; v_from uuid;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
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
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' transferiu a conversa' || coalesce(' de ' || private.user_label(v_from), '') || ' para ' || private.user_label(p_to) || '.');
end $function$;

CREATE OR REPLACE FUNCTION private.conv_add_message(p_conv uuid, p_direction text, p_body text, p_delivery text, p_author uuid, p_sched uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- mensagem enviada (e só ela) entra no histórico do lead: atualiza último contato e primeira resposta da oportunidade
  if p_direction = 'outbound' then
    insert into public.interactions (org_id, person_id, unit_id, opportunity_id, channel, summary, created_by)
    values (c.org_id, c.person_id, c.unit_id, c.opportunity_id,
            case c.channel when 'phone' then 'call' when 'email' then 'email' else 'whatsapp' end,
            case when p_delivery = 'whatsapp_opened' then 'WhatsApp aberto com a mensagem (sem confirmação de envio): ' else 'Mensagem registrada na conversa: ' end || left(v_body, 200),
            p_author);
  end if;
  return v_id;
end $function$;

drop trigger if exists crm_messages_inbound_reopen on public.crm_messages;
drop function if exists private.crm_messages_inbound_reopen();
drop function if exists public.crm_conversation_assume(uuid, uuid);
drop function if exists public.crm_conversation_release(uuid);
drop function if exists private.conv_claim_for_reply(uuid);
drop function if exists private.conv_can_reply(uuid);
drop function if exists private.conv_handoff(uuid, uuid, uuid, boolean);
drop function if exists private.conv_log(uuid, text, uuid, uuid, text);
drop table if exists public.crm_conversation_events;

commit;
