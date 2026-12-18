-- Reversão da migration 261 (HP Chat 02.6.3). Restaura as funções à definição da 259/260 e remove os objetos novos.
-- ATENÇÃO: apaga o histórico de orçamentos por unidade/número e a fila de e-mail simulada (dados só do Dev nesta etapa). Exporte antes, se precisar.
drop function if exists public.chat_notify_simulate(); drop function if exists public.chat_notify_save(boolean); drop function if exists public.chat_notify_get();
drop function if exists public.chat_budget_projection(); drop function if exists public.chat_budget_scope_remove(text, uuid, text); drop function if exists public.chat_budget_scope_save(text, uuid, numeric, text); drop function if exists public.chat_budget_scopes_get();
-- chat_budget_check, chat_budget_alerts_pending e chat_budget_alert_read: reaplicar as definições de supabase/migrations/20261219000259_hp_chat_s2_custos.sql
drop function if exists private.chat_notify_enqueue(uuid, text, uuid, text, int, text, bigint, bigint); drop function if exists private.chat_budget_scope_current(uuid); drop function if exists private.chat_alert_label(int);
drop table if exists public.chat_notify_outbox; drop table if exists public.chat_notify_settings; drop table if exists public.chat_budget_scope_alert_reads; drop table if exists public.chat_budget_scope_alerts; drop table if exists public.chat_budget_scopes;
