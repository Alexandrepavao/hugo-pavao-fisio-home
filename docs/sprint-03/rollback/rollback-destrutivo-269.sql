-- Sprint 03 · rollback DESTRUTIVO da migration 269. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
begin;
drop function if exists private.biz_filter_bool(p_f jsonb, p_key text);
drop function if exists private.biz_k(p_value numeric, p_unit text, p_formula text, p_source text, p_n numeric, p_min integer, p_state text, p_note text, p_basis text);
drop function if exists private.biz_media_spend(p_org uuid, p_from date, p_to date, p_f jsonb);
drop function if exists private.biz_model_ok(p_model text);
drop function if exists private.biz_opp_facts(p_org uuid, p_from date, p_to date, p_model text, p_window integer, p_f jsonb);
drop function if exists private.biz_sale_facts(p_org uuid, p_from date, p_to date, p_model text, p_window integer, p_f jsonb);
drop function if exists public.biz_kpis(p_from date, p_to date, p_model text, p_filters jsonb, p_window integer);
commit;
