-- Sprint 03 · rollback DESTRUTIVO da migration 267. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
begin;
drop function if exists private.biz_cost_daily(p_org uuid, p_from date, p_to date);
drop function if exists private.biz_message_cost_alloc(p_org uuid, p_from date, p_to date);
drop function if exists public.biz_costs(p_from date, p_to date);
commit;
