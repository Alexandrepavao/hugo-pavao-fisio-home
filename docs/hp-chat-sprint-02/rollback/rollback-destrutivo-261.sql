-- ROLLBACK DESTRUTIVO da migration 261 — HP Chat Sprint 02 (gerado a partir da própria migration e TESTADO em transação descartável do Dev; ver docs/hp-chat-sprint-02/rollback/LEIAME.md).
-- APAGA tabelas e dados criados pela 261. NUNCA executar em produção sem autorização expressa; em produção use primeiro o rollback OPERACIONAL (A1), que preserva tudo.
-- Execute na ordem inversa (263 → 262 → 261 → 260 → 259).
-- Apaga os orçamentos por unidade/número, seus alertas e a fila de e-mail simulada. Devolve chat_budget_check / chat_budget_alerts_pending / chat_budget_alert_read à definição da 259.

do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_alert_label','chat_budget_scope_current','chat_notify_enqueue','chat_budget_scopes_get','chat_budget_scope_save','chat_budget_scope_remove','chat_budget_projection','chat_notify_get','chat_notify_save','chat_notify_simulate']) and p.prorettype <> 'trigger'::regtype order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
drop table if exists public.chat_notify_outbox, public.chat_notify_settings, public.chat_budget_scope_alert_reads, public.chat_budget_scope_alerts, public.chat_budget_scopes;
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_alert_label','chat_budget_scope_current','chat_notify_enqueue','chat_budget_scopes_get','chat_budget_scope_save','chat_budget_scope_remove','chat_budget_projection','chat_notify_get','chat_notify_save','chat_notify_simulate']) order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
-- redefinições da 259 (a 261 as havia substituído)
create or replace function private.chat_budget_check(p_org uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_budget bigint; v_spent bigint; v_pct numeric; t int; v_from timestamptz; v_key text;
begin
  select b.amount_micros into v_budget from public.chat_budget_versions b where b.org_id = p_org order by b.valid_from desc, b.id desc limit 1;
  if v_budget is null then return; end if;
  v_from := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_key := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');
  select coalesce(sum(c.amount_micros), 0) into v_spent from public.chat_message_cost c where c.org_id = p_org and c.bucket_at >= v_from and c.level in ('estimado','classificado');
  v_pct := v_spent * 100.0 / v_budget;
  foreach t in array array[50, 75, 90, 100] loop
    if v_pct >= t then
      insert into public.chat_budget_alerts (org_id, month_key, threshold, spent_micros, budget_micros, percent) values (p_org, v_key, t, v_spent, v_budget, round(v_pct, 2)) on conflict do nothing;
    end if;
  end loop;
end $$;
create or replace function public.chat_budget_alerts_pending() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if not exists (select 1 from private.chat_budget_recipient_ids(v_org) x where x.user_id = v_me) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'threshold', a.threshold, 'percent', a.percent, 'spent_micros', a.spent_micros, 'budget_micros', a.budget_micros, 'reached_at', a.reached_at, 'month', a.month_key) order by a.threshold desc)
                     from public.chat_budget_alerts a where a.org_id = v_org and a.month_key = to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM')
                      and not exists (select 1 from public.chat_budget_alert_reads rd where rd.alert_id = a.id and rd.user_id = v_me)), '[]'::jsonb);
end $$;
create or replace function public.chat_budget_alert_read(p_alert uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if not exists (select 1 from public.chat_budget_alerts where id = p_alert and org_id = v_org) then raise exception 'alerta não encontrado'; end if;
  insert into public.chat_budget_alert_reads (alert_id, user_id) values (p_alert, v_me) on conflict do nothing;
end $$;
