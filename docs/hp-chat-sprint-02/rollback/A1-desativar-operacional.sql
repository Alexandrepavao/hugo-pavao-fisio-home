-- ROLLBACK OPERACIONAL (NÃO DESTRUTIVO) — HP Chat Sprint 02.6.1 → 02.7 (migrations 259–263). Gerado e TESTADO em transação descartável do Dev.
-- Objetivo: desativar as funcionalidades novas e restaurar as funções anteriores SEM apagar nenhum dado (faturas, custos, orçamentos, alertas, ajustes, propostas, conciliações e auditoria ficam intactos).
-- Ordem recomendada em produção: (1) reverter o frontend no Netlify para o deploy anterior; (2) reverter a função hp-chat à versão anterior; (3) rodar ESTE arquivo.
-- Para voltar atrás: A2-reativar-operacional.sql (os três desligamentos de configuração NÃO são religados sozinhos).
begin;
-- 1) desliga o que age sozinho (as configurações ficam registradas na auditoria)
update public.chat_recon_settings set conversion_enabled = false, updated_at = now() where conversion_enabled;
update public.chat_meta_sync_settings set auto_enabled = false, updated_at = now() where auto_enabled;
update public.chat_notify_settings set email_enabled = false, updated_at = now() where email_enabled;
-- 2) devolve as duas funções do fluxo de envio/status às definições anteriores à 259: o razão deixa de ser alimentado e nenhum aviso de status vira custo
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
-- 3) fecha o acesso às RPCs novas (as tabelas continuam com RLS e sem acesso direto); nada é apagado
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any(array['chat_costs_overview','chat_costs_breakdown','chat_rates_overview','chat_rates_import','chat_billing_get','chat_billing_save','chat_billing_meta_set','chat_fx_save','chat_budget_get','chat_budget_save','chat_budget_recipients_save','chat_budget_alerts_pending','chat_budget_alert_read','chat_cost_preview','chat_cost_reprocess_unknown','chat_costs_filters','chat_costs_consumption','chat_costs_statement','chat_costs_export_log','chat_budget_scopes_get','chat_budget_scope_save','chat_budget_scope_remove','chat_budget_projection','chat_notify_get','chat_notify_save','chat_notify_simulate','chat_meta_run_start','chat_meta_ingest','chat_meta_run_finish','chat_meta_sync_overview','chat_meta_settings_save','chat_meta_compare','chat_meta_simulate','chat_meta_simulate_clear','chat_recon_settings_get','chat_recon_settings_save','chat_invoice_check','chat_invoice_import','chat_invoice_list','chat_invoice_doc_access','chat_recon_overview','chat_recon_detail','chat_recon_adjust','chat_recon_review','chat_recon_close','chat_recon_reopen','chat_expense_proposal_build','chat_expense_proposals_list','chat_expense_proposal_review','chat_expense_chart_ensure','chat_expense_proposal_convert']) loop
    execute 'revoke all on function ' || r::text || ' from public, anon, authenticated, service_role';
  end loop;
end $rb$;
commit;
