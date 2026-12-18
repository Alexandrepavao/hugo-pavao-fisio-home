-- Sprint 03 · rollback DESTRUTIVO da migration 268. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
begin;
drop function if exists private.biz_class_creditable(p_class text);
drop function if exists private.biz_sale_class(p_sale uuid, p_reactivation_days integer);
drop function if exists public.biz_journey(p_person uuid);
drop function if exists public.biz_revenue(p_from date, p_to date);
commit;
