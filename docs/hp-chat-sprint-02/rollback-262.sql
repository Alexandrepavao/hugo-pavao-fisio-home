-- Reversão da migration 262 (HP Chat 02.6.4 · dados oficiais da Meta). Aditiva: remove só o que ela criou.
-- ATENÇÃO: apaga os dados lidos da Meta e o histórico de sincronizações guardados nestas tabelas (podem ser lidos de novo com "Sincronizar").
drop function if exists public.chat_meta_simulate_clear(text); drop function if exists public.chat_meta_simulate(text, date, date); drop function if exists public.chat_meta_compare(date, date, text);
drop function if exists public.chat_meta_settings_save(boolean, int, numeric, bigint); drop function if exists public.chat_meta_sync_overview();
drop function if exists public.chat_meta_run_finish(uuid, text, int, int, int, text, text, int); drop function if exists public.chat_meta_ingest(uuid, text, jsonb); drop function if exists public.chat_meta_run_start(date, date, text, text);
drop table if exists public.chat_meta_sync_settings; drop table if exists public.chat_meta_pricing; drop table if exists public.chat_meta_runs;
