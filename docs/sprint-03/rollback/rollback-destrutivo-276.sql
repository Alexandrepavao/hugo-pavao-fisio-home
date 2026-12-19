-- Sprint 03 (estabilização) · rollback DESTRUTIVO da migration 276 (notificações internas dos alertas comerciais). Restaura biz_alert_config_get (definição da migration 275), apaga as 6 tabelas e as funções criadas
-- e retira biz_alert_notifications e crm_tasks da publicação do Realtime (em produção só há chat_media, crm_conversation_participants, crm_conversations e crm_messages).
-- ATENÇÃO: apaga ocorrências, notificações, histórico e fila de e-mail dos alertas (dados derivados, regeneráveis pela avaliação das regras, exceto observações de "resolvido" e leituras). FAÇA BACKUP antes. Só em Dev/janela autorizada.
begin;
create or replace function public.biz_alert_config_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); cfg jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  cfg := private.biz_alert_cfg(v_org);
  return jsonb_build_object(
    'rules', (select jsonb_agg(jsonb_build_object('rule', x ->> 'rule', 'name', x ->> 'name', 'severity', x ->> 'severity', 'default_priority', x ->> 'priority',
        'when', (private.biz_alert_text(x ->> 'rule', cfg -> (x ->> 'rule') -> 'params'))[1], 'min_sample', (private.biz_alert_text(x ->> 'rule', cfg -> (x ->> 'rule') -> 'params'))[2],
        'enabled', (cfg -> (x ->> 'rule') ->> 'enabled')::boolean, 'priority', cfg -> (x ->> 'rule') ->> 'priority', 'frequency', cfg -> (x ->> 'rule') ->> 'frequency', 'window_days', cfg -> (x ->> 'rule') -> 'window_days',
        'recipients', cfg -> (x ->> 'rule') -> 'recipients', 'is_default', (cfg -> (x ->> 'rule') ->> 'is_default')::boolean,
        'params', (select jsonb_agg(p || jsonb_build_object('value', cfg -> (x ->> 'rule') -> 'params' -> (p ->> 'key')) order by q) from jsonb_array_elements(x -> 'params') with ordinality u(p, q)),
        'updated_at', (select c.updated_at from public.biz_alert_config c where c.org_id = v_org and c.rule = x ->> 'rule'),
        'updated_by', (select ua.display_name from public.biz_alert_config c join public.user_accounts ua on ua.user_id = c.updated_by and ua.org_id = c.org_id where c.org_id = v_org and c.rule = x ->> 'rule')) order by o)
      from jsonb_array_elements(private.biz_alert_catalog()) with ordinality t(x, o)),
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('id', ua.user_id, 'name', ua.display_name) order by ua.display_name), '[]'::jsonb) from public.user_accounts ua
                where ua.org_id = v_org and exists (select 1 from public.role_assignments ra where ra.org_id = v_org and ra.user_id = ua.user_id and ra.role in ('manager', 'ops_admin'))),
    'windows', jsonb_build_array(7, 14, 30, 60, 90),
    'delivery', jsonb_build_object('active', false, 'note', 'Frequência e destinatários ficam salvos, mas o envio de avisos (e-mail ou WhatsApp) ainda não está ligado: por ora os alertas aparecem na Central. Nenhuma mensagem é enviada.'),
    'note', 'Mudar um limite muda só o que a Central mostra. Nenhuma campanha é pausada, nenhum orçamento é alterado e nenhuma mensagem é enviada.');
end $$;
revoke all on function public.biz_alert_config_get() from public, anon;
grant execute on function public.biz_alert_config_get() to authenticated;
do $$ declare t text; begin
  foreach t in array array['biz_alert_notifications', 'crm_tasks'] loop
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then execute format('alter publication supabase_realtime drop table public.%I', t); end if;
  end loop;
end $$;
drop function if exists public.biz_alert_email_set(boolean);
drop function if exists public.biz_alert_resolve(uuid, text);
drop function if exists public.biz_alert_mark_read(uuid[]);
drop function if exists public.biz_alert_occurrence(uuid);
drop function if exists public.biz_alert_occurrences(text, text, integer, integer);
drop function if exists public.biz_alert_inbox(integer);
drop function if exists public.biz_alert_sync(boolean);
drop function if exists private.biz_alert_sync_all();
drop function if exists private.biz_alert_sync_org(uuid, uuid);
drop function if exists private.biz_alert_occ_json(public.biz_alert_occurrences, uuid);
drop function if exists private.biz_alert_event(uuid, uuid, text, uuid, text);
drop function if exists private.biz_alert_tab(text, text);
drop table if exists public.biz_alert_email_outbox;
drop table if exists public.biz_alert_events;
drop table if exists public.biz_alert_notifications;
drop table if exists public.biz_alert_occurrences;
drop table if exists public.biz_alert_sync_state;
drop table if exists public.biz_alert_settings;
commit;
