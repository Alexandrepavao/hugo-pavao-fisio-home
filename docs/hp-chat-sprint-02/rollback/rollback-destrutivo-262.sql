-- ROLLBACK DESTRUTIVO da migration 262 — HP Chat Sprint 02 (gerado a partir da própria migration e TESTADO em transação descartável do Dev; ver docs/hp-chat-sprint-02/rollback/LEIAME.md).
-- APAGA tabelas e dados criados pela 262. NUNCA executar em produção sem autorização expressa; em produção use primeiro o rollback OPERACIONAL (A1), que preserva tudo.
-- Execute na ordem inversa (263 → 262 → 261 → 260 → 259).
-- Apaga os dados lidos da Meta e o histórico de sincronizações (podem ser lidos de novo com "Sincronizar").

do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_meta_run_start','chat_meta_ingest','chat_meta_run_finish','chat_meta_sync_overview','chat_meta_settings_save','chat_meta_compare','chat_meta_simulate','chat_meta_simulate_clear']) and p.prorettype <> 'trigger'::regtype order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
drop table if exists public.chat_meta_sync_settings, public.chat_meta_pricing, public.chat_meta_runs;
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_meta_run_start','chat_meta_ingest','chat_meta_run_finish','chat_meta_sync_overview','chat_meta_settings_save','chat_meta_compare','chat_meta_simulate','chat_meta_simulate_clear']) order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
