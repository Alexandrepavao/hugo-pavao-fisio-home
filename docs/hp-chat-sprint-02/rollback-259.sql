-- ROLLBACK da migration 259 (HP Chat Sprint 02.6.1 — Central de Custos e Consumo). NÃO é migration: só roda com autorização.
-- PASSO 1 (reversão funcional, SEM apagar nada): devolve public.chat_send_accepted e private.chat_apply_status às definições de PRODUÇÃO anteriores à 259
-- (copiadas de pg_get_functiondef da produção em 18/12/2026; hashes md5 3ac1e7f779fe1b4a01e24f9557f4f7a5 e d5f8f894147d6e433461c6b2f8e86544). Depois disso o razão de custos deixa de ser alimentado e nenhum aviso de status é interpretado para custo.
-- As tabelas chat_billing_account, chat_rates, chat_message_cost, chat_budget_*, as funções chat_cost*/chat_budget*/chat_rates* e o histórico FICAM (aditivos e inofensivos); o frontend volta ao deploy anterior
-- no Netlify e a função hp-chat à versão anterior (chat-publicar-funcao.mjs com o arquivo antigo do Git).
-- PASSO 2 (somente com autorização expressa, NUNCA automático): remover o módulo de custos por completo. Está comentado de propósito, pois apaga o histórico de custos e tarifas.
begin;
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
commit;

-- PASSO 2 (NÃO executar sem autorização): 
-- drop function if exists public.chat_costs_overview(date, date, uuid, uuid), public.chat_costs_breakdown(text, date, date, uuid, uuid), public.chat_rates_overview(), public.chat_rates_import(jsonb, jsonb),
--   public.chat_billing_get(), public.chat_billing_save(text, text, text, text), public.chat_billing_meta_set(text, text), public.chat_fx_save(text, numeric, text, date),
--   public.chat_budget_get(), public.chat_budget_save(numeric, text), public.chat_budget_recipients_save(uuid[]), public.chat_budget_alerts_pending(), public.chat_budget_alert_read(uuid),
--   public.chat_cost_preview(uuid, text, uuid), public.chat_cost_reprocess_unknown();
-- drop table if exists public.chat_budget_alert_reads, public.chat_budget_alerts, public.chat_budget_recipients, public.chat_budget_versions, public.chat_cost_issues, public.chat_message_cost,
--   public.chat_rates, public.chat_rate_sources, public.chat_calling_codes, public.chat_fx_rates, public.chat_billing_account cascade;
-- (as funções private.chat_billing, chat_market_of, chat_dest_digits, chat_rate_lookup, chat_free_used, chat_cost_*, chat_budget_* também seriam removidas)
