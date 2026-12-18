-- ROLLBACK DESTRUTIVO da migration 260 — HP Chat Sprint 02 (gerado a partir da própria migration e TESTADO em transação descartável do Dev; ver docs/hp-chat-sprint-02/rollback/LEIAME.md).
-- APAGA tabelas e dados criados pela 260. NUNCA executar em produção sem autorização expressa; em produção use primeiro o rollback OPERACIONAL (A1), que preserva tudo.
-- Execute na ordem inversa (263 → 262 → 261 → 260 → 259).
-- Só remove funções de leitura da Central; nenhuma tabela nem dado é afetado.

do $rb$
declare r regprocedure;
begin
  for r in select p.oid::regprocedure from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname = any(array['chat_cost_rows','chat_cost_delivery','chat_costs_filters','chat_costs_consumption','chat_cost_amt','chat_costs_statement','chat_costs_export_log']) order by p.oid desc loop
    execute 'drop function ' || r::text;   -- sem CASCADE de propósito: se algo ainda depender, o erro aparece
  end loop;
end $rb$;
