-- Sprint 03 · rollback DESTRUTIVO da migration 270. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
begin;
drop function if exists public.biz_breakdown(p_dim text, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer);
drop function if exists public.biz_drilldown(p_level text, p_parent uuid, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer);
drop function if exists public.biz_filter_options();
drop function if exists public.biz_records(p_kind text, p_from date, p_to date, p_model text, p_filters jsonb, p_limit integer, p_window integer);
commit;
