-- HP Chat · Sprint 02.3 — Tempo real e notificações.
-- ADITIVA: publica no Realtime do Supabase (já incluso no plano, sem custo extra) as três tabelas da central, para a tela receber mensagens, mudanças de estado/entrega/leitura
-- e atribuições sem recarregar. O Realtime respeita as políticas de RLS de cada tabela: cada pessoa só recebe o que já pode ler. Nenhum dado é alterado.
-- Também corrige o texto do aviso de sistema ao assumir uma conversa da fila ("assumiu a conversa de Usuário" → "assumiu a conversa").
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise exception 'publicação supabase_realtime não existe neste banco';
  end if;
  foreach t in array array['crm_messages', 'crm_conversations', 'crm_conversation_participants'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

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
  perform private.conv_system_message(c.id, private.user_label(v_me) || ' assumiu a conversa' || case when v_owner is null then '' else ' de ' || private.user_label(v_owner) end || '.');
  return jsonb_build_object('ok', true, 'previous_owner', v_owner);
end $$;
revoke all on function public.crm_conversation_assume(uuid, uuid) from public, anon;
grant execute on function public.crm_conversation_assume(uuid, uuid) to authenticated;
