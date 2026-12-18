-- REATIVAÇÃO após o rollback operacional A1 (não destrutiva). Reaplica as definições das funções de envio/status da migration 259 e devolve o acesso às RPCs.
-- NÃO religa conversão em contas a pagar, sincronização automática nem e-mail: isso continua sendo decisão manual (telas de Conciliação, Integração Meta e Orçamento).
begin;
create or replace function public.chat_send_accepted(p_message uuid, p_wamid text) returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_wamid is null or length(p_wamid) not between 5 and 200 then raise exception 'identificador da Meta inválido'; end if;
  update public.crm_messages set status = 'accepted', status_at = now(), provider_message_id = p_wamid where id = p_message and status = 'sending';
  get diagnostics n = row_count;
  perform private.chat_sync_message_status(p_wamid);      -- o status pode ter chegado ANTES de este registro
  if n = 1 then
    begin perform private.chat_cost_register(p_message, p_wamid);
    exception when others then perform private.chat_cost_issue((select org_id from public.crm_messages where id = p_message), p_wamid, 'registro', sqlstate, sqlerrm); end;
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
  -- custos: nunca atrapalha o status; o erro fica em chat_cost_issues
  begin
    perform private.chat_cost_apply_pricing(e);
    perform private.chat_cost_recompute(v_w);
  exception when others then
    perform private.chat_cost_issue((select a.org_id from public.chat_accounts a where a.id = e.account_id), v_w, 'status', sqlstate, sqlerrm);
  end;
end $$;
revoke all on function public.chat_send_accepted(uuid, text) from public, anon, authenticated;
grant execute on function public.chat_send_accepted(uuid, text) to service_role;
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any(array['chat_costs_overview','chat_costs_breakdown','chat_rates_overview','chat_rates_import','chat_billing_get','chat_billing_save','chat_billing_meta_set','chat_fx_save','chat_budget_get','chat_budget_save','chat_budget_recipients_save','chat_budget_alerts_pending','chat_budget_alert_read','chat_cost_preview','chat_cost_reprocess_unknown','chat_costs_filters','chat_costs_consumption','chat_costs_statement','chat_costs_export_log','chat_budget_scopes_get','chat_budget_scope_save','chat_budget_scope_remove','chat_budget_projection','chat_notify_get','chat_notify_save','chat_notify_simulate','chat_meta_run_start','chat_meta_ingest','chat_meta_run_finish','chat_meta_sync_overview','chat_meta_settings_save','chat_meta_compare','chat_meta_simulate','chat_meta_simulate_clear','chat_recon_settings_get','chat_recon_settings_save','chat_invoice_check','chat_invoice_import','chat_invoice_list','chat_invoice_doc_access','chat_recon_overview','chat_recon_detail','chat_recon_adjust','chat_recon_review','chat_recon_close','chat_recon_reopen','chat_expense_proposal_build','chat_expense_proposals_list','chat_expense_proposal_review','chat_expense_chart_ensure','chat_expense_proposal_convert']) loop
    execute 'revoke all on function ' || r::text || ' from public, anon';
    if (select p.proname from pg_proc p where p.oid = r) = any(array['chat_billing_get','chat_billing_meta_set','chat_billing_save','chat_budget_alert_read','chat_budget_alerts_pending','chat_budget_get','chat_budget_projection','chat_budget_recipients_save','chat_budget_save','chat_budget_scope_remove','chat_budget_scope_save','chat_budget_scopes_get','chat_cost_preview','chat_cost_reprocess_unknown','chat_costs_breakdown','chat_costs_consumption','chat_costs_export_log','chat_costs_filters','chat_costs_overview','chat_costs_statement','chat_expense_chart_ensure','chat_expense_proposal_build','chat_expense_proposal_convert','chat_expense_proposal_review','chat_expense_proposals_list','chat_fx_save','chat_invoice_check','chat_invoice_doc_access','chat_invoice_import','chat_invoice_list','chat_meta_compare','chat_meta_ingest','chat_meta_run_finish','chat_meta_run_start','chat_meta_settings_save','chat_meta_simulate','chat_meta_simulate_clear','chat_meta_sync_overview','chat_notify_get','chat_notify_save','chat_notify_simulate','chat_rates_import','chat_rates_overview','chat_recon_adjust','chat_recon_close','chat_recon_detail','chat_recon_overview','chat_recon_reopen','chat_recon_review','chat_recon_settings_get','chat_recon_settings_save']) then execute 'grant execute on function ' || r::text || ' to authenticated'; end if;
    if (select p.proname from pg_proc p where p.oid = r) = any(array['chat_billing_get','chat_billing_meta_set','chat_billing_save','chat_budget_alert_read','chat_budget_alerts_pending','chat_budget_get','chat_budget_projection','chat_budget_recipients_save','chat_budget_save','chat_budget_scope_remove','chat_budget_scope_save','chat_budget_scopes_get','chat_cost_preview','chat_cost_reprocess_unknown','chat_costs_breakdown','chat_costs_consumption','chat_costs_export_log','chat_costs_filters','chat_costs_overview','chat_costs_statement','chat_expense_chart_ensure','chat_expense_proposal_build','chat_expense_proposal_convert','chat_expense_proposal_review','chat_expense_proposals_list','chat_fx_save','chat_invoice_check','chat_invoice_doc_access','chat_invoice_import','chat_invoice_list','chat_meta_compare','chat_meta_ingest','chat_meta_run_finish','chat_meta_run_start','chat_meta_settings_save','chat_meta_simulate','chat_meta_simulate_clear','chat_meta_sync_overview','chat_notify_get','chat_notify_save','chat_notify_simulate','chat_rates_import','chat_rates_overview','chat_recon_adjust','chat_recon_close','chat_recon_detail','chat_recon_overview','chat_recon_reopen','chat_recon_review','chat_recon_settings_get','chat_recon_settings_save']) then execute 'grant execute on function ' || r::text || ' to service_role'; end if;
  end loop;
end $rb$;
commit;
