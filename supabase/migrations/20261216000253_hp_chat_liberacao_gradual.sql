-- HP Chat — liberação gradual: a conta nasce em 'admins' (só gestor/administrador operacional envia pelo HP Chat); um administrador libera para a equipe ('team') depois de validar
-- envio e recebimento. Receber mensagens não muda: o webhook grava para qualquer conta ativa. Nada é removido; funções redefinidas a partir da definição da migration 252 (mesmas assinaturas).

alter table public.chat_accounts add column rollout text not null default 'admins' check (rollout in ('admins', 'team'));
create or replace trigger audit_chat_accounts after insert or update or delete on public.chat_accounts
  for each row execute function private.audit_row('unit_id','phone_number_id','waba_id','active','is_test','pipeline_id','rollout');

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
end $$;

create or replace function public.chat_conversation_state(p_conversation uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.crm_conversations; a public.chat_accounts; cs public.chat_contact_state; v_exp timestamptz;
begin
  select * into c from public.crm_conversations where id = p_conversation and org_id = private.current_org();
  if c.id is null or not private.has_unit_role(array['manager','ops_admin','unit_manager','sales']::public.app_role[], c.unit_id) then raise exception 'sem acesso' using errcode = '42501'; end if;
  select * into a from public.chat_accounts where org_id = c.org_id and unit_id = c.unit_id and active order by created_at, id limit 1;
  if a.id is null or c.channel <> 'whatsapp' then return jsonb_build_object('enabled', false); end if;
  if a.rollout = 'admins' and not private.mkt_admin() then return jsonb_build_object('enabled', false, 'restricted', true); end if;
  select * into cs from public.chat_contact_state where person_id = c.person_id and org_id = c.org_id;
  v_exp := c.last_customer_message_at + interval '24 hours';
  return jsonb_build_object('enabled', true, 'rollout', a.rollout, 'label', a.label, 'is_test', a.is_test, 'window_open', coalesce(v_exp > now(), false), 'window_expires_at', v_exp,
    'opt_in_at', cs.opt_in_at, 'opt_in_source', cs.opt_in_source, 'opted_out_at', cs.opted_out_at, 'opted_out_reason', cs.opted_out_reason,
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'language', t.language, 'body_text', t.body_text, 'variable_count', t.variable_count) order by t.name)
                             from public.chat_templates t where t.account_id = a.id and t.status = 'APPROVED' and upper(t.category) = 'UTILITY' and t.supported), '[]'::jsonb));
end $$;

create or replace function public.chat_overview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'unit_id', a.unit_id, 'unit', u.name, 'phone_number_id', a.phone_number_id, 'waba_id', a.waba_id, 'display_phone', a.display_phone,
        'is_test', a.is_test, 'active', a.active, 'rollout', a.rollout, 'templates', (select count(*) from public.chat_templates t where t.account_id = a.id), 'templates_eligible', (select count(*) from public.chat_templates t where t.account_id = a.id and t.status = 'APPROVED' and upper(t.category) = 'UTILITY' and t.supported)) order by a.created_at)
        from public.chat_accounts a join public.units u on u.id = a.unit_id where a.org_id = v_org), '[]'::jsonb),
    'events', (select jsonb_build_object('pending', count(*) filter (where e.status in ('pending','failed','processing')), 'dead', count(*) filter (where e.status = 'dead'), 'last_received_at', max(e.received_at))
                 from public.chat_events e join public.chat_accounts a on a.id = e.account_id where a.org_id = v_org));
end $$;

create or replace function public.chat_account_rollout_set(p_account uuid, p_rollout text) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores configuram o HP Chat' using errcode = '42501'; end if;
  if p_rollout is null or p_rollout not in ('admins', 'team') then raise exception 'liberação inválida'; end if;
  update public.chat_accounts set rollout = p_rollout where id = p_account and org_id = v_org;
  if not found then raise exception 'conta não encontrada'; end if;
end $$;

-- ativar/desativar sem mexer no resto do cadastro (chat_account_save regravaria funil e demais campos)
create or replace function public.chat_account_active_set(p_account uuid, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores configuram o HP Chat' using errcode = '42501'; end if;
  if p_active is null then raise exception 'informe se a conta fica ativa'; end if;
  update public.chat_accounts set active = p_active where id = p_account and org_id = v_org;
  if not found then raise exception 'conta não encontrada'; end if;
end $$;

-- permissões (repetidas ao redefinir)
revoke all on function public.chat_send_prepare(uuid, uuid, text, text, uuid, jsonb), public.chat_conversation_state(uuid), public.chat_overview(), public.chat_account_rollout_set(uuid, text), public.chat_account_active_set(uuid, boolean) from public, anon;
grant execute on function public.chat_send_prepare(uuid, uuid, text, text, uuid, jsonb), public.chat_conversation_state(uuid), public.chat_overview(), public.chat_account_rollout_set(uuid, text), public.chat_account_active_set(uuid, boolean) to authenticated;
