-- ROLLBACK DESTRUTIVO da migration 259 — HP Chat Sprint 02 (gerado a partir da própria migration e TESTADO em transação descartável do Dev; ver docs/hp-chat-sprint-02/rollback/LEIAME.md).
-- APAGA tabelas e dados criados pela 259. NUNCA executar em produção sem autorização expressa; em produção use primeiro o rollback OPERACIONAL (A1), que preserva tudo.
-- Execute na ordem inversa (263 → 262 → 261 → 260 → 259).
-- Antes de tudo devolve public.chat_send_accepted e private.chat_apply_status às definições de PRODUÇÃO anteriores à 259 (md5 do pg_get_functiondef: 3ac1e7f779fe1b4a01e24f9557f4f7a5 e d5f8f894147d6e433461c6b2f8e86544).
-- Apaga o razão de custos, as tarifas, os orçamentos e os alertas.

CREATE OR REPLACE FUNCTION public.chat_send_accepted(p_message uuid, p_wamid text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_wamid is null or length(p_wamid) not between 5 and 200 then raise exception 'identificador da Meta inválido'; end if;
  update public.crm_messages set status = 'accepted', status_at = now(), provider_message_id = p_wamid where id = p_message and status = 'sending';
  perform private.chat_sync_message_status(p_wamid);      -- o status pode ter chegado ANTES de este registro
end $function$;
CREATE OR REPLACE FUNCTION private.chat_apply_status(e chat_events)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
grant execute on function public.chat_send_accepted(uuid, text) to service_role;
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_rates_guard','chat_billing','chat_market_of','chat_dest_digits','chat_rate_lookup','chat_free_used','chat_cost_issue','chat_budget_check','chat_cost_recompute','chat_cost_register','chat_cost_apply_pricing','chat_cost_sum','chat_costs_overview','chat_costs_breakdown','chat_rates_overview','chat_rates_import','chat_billing_get','chat_billing_save','chat_billing_meta_set','chat_fx_save','chat_budget_recipient_ids','chat_budget_get','chat_budget_save','chat_budget_recipients_save','chat_budget_alerts_pending','chat_budget_alert_read','chat_cost_preview','chat_cost_reprocess_unknown']) and p.prorettype <> 'trigger'::regtype order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
drop table if exists public.chat_budget_alert_reads, public.chat_budget_alerts, public.chat_budget_recipients, public.chat_budget_versions, public.chat_cost_issues, public.chat_message_cost,
  public.chat_rates, public.chat_rate_sources, public.chat_calling_codes, public.chat_fx_rates, public.chat_billing_account cascade;
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_rates_guard','chat_billing','chat_market_of','chat_dest_digits','chat_rate_lookup','chat_free_used','chat_cost_issue','chat_budget_check','chat_cost_recompute','chat_cost_register','chat_cost_apply_pricing','chat_cost_sum','chat_costs_overview','chat_costs_breakdown','chat_rates_overview','chat_rates_import','chat_billing_get','chat_billing_save','chat_billing_meta_set','chat_fx_save','chat_budget_recipient_ids','chat_budget_get','chat_budget_save','chat_budget_recipients_save','chat_budget_alerts_pending','chat_budget_alert_read','chat_cost_preview','chat_cost_reprocess_unknown']) order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
