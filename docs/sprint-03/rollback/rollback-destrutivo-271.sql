-- Sprint 03 · rollback DESTRUTIVO da migration 271. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
begin;
drop function if exists private.biz_alert(p_rule text, p_sev text, p_title text, p_entity jsonb, p_indicator text, p_cur numeric, p_prev numeric, p_unit text, p_sample numeric, p_min numeric, p_period jsonb, p_cmp jsonb, p_evidence text[], p_action text);
drop function if exists private.biz_brl(p_micros numeric);
drop function if exists private.biz_pct(p_ratio numeric, p_digits integer);
drop function if exists public.biz_alert_rules();
drop function if exists public.biz_alerts(p_from date, p_to date, p_model text, p_filters jsonb);
commit;
