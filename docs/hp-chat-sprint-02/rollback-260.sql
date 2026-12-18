-- Reversão da migration 260 (HP Chat 02.6.2). Só remove funções novas de leitura; nenhuma tabela nem dado é afetado.
drop function if exists public.chat_costs_export_log(jsonb, int);
drop function if exists public.chat_costs_statement(jsonb, int, int);
drop function if exists public.chat_costs_consumption(jsonb);
drop function if exists public.chat_costs_filters();
drop function if exists private.chat_cost_amt(uuid, jsonb, date, date);
drop function if exists private.chat_cost_delivery(text, uuid);
drop function if exists private.chat_cost_rows(uuid, jsonb);
