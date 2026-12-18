-- ROLLBACK DESTRUTIVO da migration 263 — HP Chat Sprint 02 (gerado a partir da própria migration e TESTADO em transação descartável do Dev; ver docs/hp-chat-sprint-02/rollback/LEIAME.md).
-- APAGA tabelas e dados criados pela 263. NUNCA executar em produção sem autorização expressa; em produção use primeiro o rollback OPERACIONAL (A1), que preserva tudo.
-- Execute na ordem inversa (263 → 262 → 261 → 260 → 259).
-- Não remove: contas a pagar já convertidas (public.payables), a categoria "Tecnologia e comunicação", centros de custo, auditoria (audit_log) nem o bucket chat-finance-docs
-- (a API do Storage impede apagar objetos/buckets por SQL; esvazie e remova pelo painel, se quiser).

drop policy if exists chat_fin_docs_read on storage.objects;
drop policy if exists chat_fin_docs_insert on storage.objects;
drop policy if exists chat_fin_docs_delete on storage.objects;
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_fin_ok','chat_fin_manager','chat_append_only','chat_doc_in_use','chat_recon_settings_of','chat_recon_row','chat_recon_calc','chat_recon_touch','chat_recon_settings_get','chat_recon_settings_save','chat_invoice_check','chat_invoice_import','chat_invoice_list','chat_invoice_doc_access','chat_recon_overview','chat_recon_detail','chat_recon_adjust','chat_recon_review','chat_recon_close','chat_recon_reopen','chat_proposal_issues','chat_expense_proposal_build','chat_expense_proposals_list','chat_expense_proposal_review','chat_expense_chart_ensure','chat_expense_proposal_convert']) and p.prorettype <> 'trigger'::regtype order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
drop table if exists public.chat_expense_proposal_lines, public.chat_expense_proposals, public.chat_recon_events, public.chat_recon_adjustments, public.chat_reconciliations, public.chat_invoices, public.chat_recon_settings;
do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_fin_ok','chat_fin_manager','chat_append_only','chat_doc_in_use','chat_recon_settings_of','chat_recon_row','chat_recon_calc','chat_recon_touch','chat_recon_settings_get','chat_recon_settings_save','chat_invoice_check','chat_invoice_import','chat_invoice_list','chat_invoice_doc_access','chat_recon_overview','chat_recon_detail','chat_recon_adjust','chat_recon_review','chat_recon_close','chat_recon_reopen','chat_proposal_issues','chat_expense_proposal_build','chat_expense_proposals_list','chat_expense_proposal_review','chat_expense_chart_ensure','chat_expense_proposal_convert']) order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
