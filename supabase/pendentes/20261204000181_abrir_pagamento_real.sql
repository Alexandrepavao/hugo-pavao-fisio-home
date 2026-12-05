-- PENDENTE — NÃO É MIGRATION (está fora de supabase/migrations de propósito: o `promover` e o `migrar:producao` não a enxergam).
-- Abre a trava do pagamento REAL (InfinitePay) no HP Oportunidades. Só aplicar por ORDEM EXPRESSA DO DONO, depois do teste real de R$ 1,00 e com:
--   1) Edge Function `credits-infinitepay` publicada no painel do Supabase e os segredos definidos (docs/hp-oportunidades.md §7);
--   2) handle da HP configurado em Política e acessos (o handle vai SEM o "$");
--   3) política comercial validada e backup antes (produção está no plano Free).
-- Depois de aplicar, ligar `real_payments_enabled` por UPDATE conferido (não existe botão na tela, de propósito). Para FECHAR de novo: voltar a função para `select false`.
create or replace function private.mkt_real_payments_open() returns boolean language sql stable set search_path = '' as $$ select true $$;
