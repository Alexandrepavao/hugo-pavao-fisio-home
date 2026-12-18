-- Reversão da migration 263 (HP Chat 02.7 · conciliação financeira). Aditiva: remove só o que ela criou.
-- ATENÇÃO: apaga faturas importadas, ajustes, histórico de conciliação e propostas. Antes, exporte o que precisar.
-- Contas a pagar já CONVERTIDAS a partir de propostas (public.payables) e a categoria "Tecnologia e comunicação" NÃO são removidas por este script (são do financeiro).
-- Os arquivos do bucket chat-finance-docs também não são apagados aqui (apague pelo painel, se quiser).
drop function if exists public.chat_expense_proposal_convert(uuid); drop function if exists public.chat_expense_chart_ensure(); drop function if exists public.chat_expense_proposal_review(uuid, text, text);
drop function if exists public.chat_expense_proposals_list(); drop function if exists public.chat_expense_proposal_build(uuid);
drop function if exists public.chat_recon_reopen(date, text); drop function if exists public.chat_recon_close(date, text); drop function if exists public.chat_recon_review(date, boolean, text); drop function if exists public.chat_recon_adjust(date, text, bigint, text);
drop function if exists public.chat_recon_detail(date); drop function if exists public.chat_recon_overview(int);
drop function if exists public.chat_invoice_doc_access(uuid); drop function if exists public.chat_invoice_list(); drop function if exists public.chat_invoice_import(jsonb); drop function if exists public.chat_invoice_check(text, text, text);
drop function if exists public.chat_recon_settings_save(bigint, numeric, boolean); drop function if exists public.chat_recon_settings_get();
drop function if exists private.chat_proposal_issues(uuid, uuid); drop function if exists private.chat_recon_touch(uuid, date, text, text, jsonb); drop function if exists private.chat_recon_calc(uuid, date);
drop function if exists private.chat_recon_row(uuid, date); drop function if exists private.chat_recon_settings_of(uuid);
drop policy if exists chat_fin_docs_read on storage.objects; drop policy if exists chat_fin_docs_insert on storage.objects; drop policy if exists chat_fin_docs_delete on storage.objects;
drop table if exists public.chat_expense_proposal_lines; drop table if exists public.chat_expense_proposals; drop table if exists public.chat_recon_events; drop table if exists public.chat_recon_adjustments;
drop table if exists public.chat_reconciliations; drop table if exists public.chat_invoices; drop table if exists public.chat_recon_settings;
drop function if exists private.chat_append_only(); drop function if exists private.chat_fin_manager(); drop function if exists private.chat_doc_in_use(text); drop function if exists private.chat_fin_ok();
-- o bucket chat-finance-docs só pode ser removido depois de esvaziado (painel do Supabase).
