-- Sprint 03 · rollback DESTRUTIVO da migration 264. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
-- Remove: sincronização automática (agendamento horário + funções), verificação de fuso, tabela de fusos da Meta e o histórico "desconhecido" criado pelo preenchimento retroativo
-- (somente linhas ainda marcadas historico=true, sem valor). Restaura chat_billing_meta_set como na migration 259 (igual à produção).
begin;
do $$ begin if exists (select 1 from cron.job where jobname = 'chat-meta-sync-hourly') then perform cron.unschedule('chat-meta-sync-hourly'); end if; end $$;
create or replace function public.chat_billing_meta_set(p_currency text, p_meta_timezone_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); v_me uuid := (select auth.uid());
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then return jsonb_build_object('ok', false, 'reason', 'moeda'); end if;
  insert into public.chat_billing_account (org_id, currency, currency_source, meta_timezone_id, verified_at, verified_by) values (v_org, p_currency, 'meta', left(p_meta_timezone_id, 40), now(), v_me)
  on conflict (org_id) do update set currency = excluded.currency, currency_source = 'meta', meta_timezone_id = coalesce(excluded.meta_timezone_id, public.chat_billing_account.meta_timezone_id), verified_at = now(), verified_by = v_me, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.chat_billing_meta_set(text, text) to authenticated;
delete from public.chat_message_cost where level = 'desconhecido' and amount_micros is null and coalesce(est_basis ->> 'historico', '') = 'true';
drop function if exists private.chat_cost_backfill_history(p_org uuid);
drop function if exists private.chat_meta_sync_tick();
drop function if exists public.chat_billing_timezone_check();
drop function if exists public.chat_billing_timezone_confirm();
drop function if exists public.chat_cost_backfill_history();
drop function if exists public.chat_meta_auto_due();
drop function if exists public.chat_meta_auto_finish(p_org uuid, p_run uuid, p_status text, p_pages integer, p_rows integer, p_http integer, p_code text, p_message text, p_retries integer);
drop function if exists public.chat_meta_auto_ingest(p_org uuid, p_run uuid, p_waba text, p_rows jsonb);
drop function if exists public.chat_meta_auto_start(p_org uuid, p_from date, p_to date);
drop table if exists public.chat_meta_timezones;
commit;
