-- Sprint 03 · A2 — REATIVAR a Inteligência Comercial depois do A1. Só devolve o acesso às RPCs da Central.
-- A captura de origem, o identificador de clique e a sincronização automática NÃO são religados sozinhos: ficam desligados até decisão manual.
begin;
grant execute on function public.biz_agent_summary(p_from date, p_to date) to authenticated;
grant execute on function public.biz_alert_rules() to authenticated;
grant execute on function public.biz_alerts(p_from date, p_to date, p_model text, p_filters jsonb) to authenticated;
grant execute on function public.biz_breakdown(p_dim text, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) to authenticated;
grant execute on function public.biz_creative_detail(p_key text, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) to authenticated;
grant execute on function public.biz_creatives(p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) to authenticated;
grant execute on function public.biz_alert_config_get() to authenticated;
grant execute on function public.biz_alert_config_save(p_rule text, p_cfg jsonb) to authenticated;
grant execute on function public.biz_alert_config_reset(p_rule text) to authenticated;
grant execute on function public.biz_alert_config_history(p_rule text, p_limit integer) to authenticated;
grant execute on function public.biz_costs(p_from date, p_to date) to authenticated;
grant execute on function public.biz_ctwa_settings_save(p_origin boolean, p_click_id boolean, p_legal_note text) to authenticated;
grant execute on function public.biz_drilldown(p_level text, p_parent uuid, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) to authenticated;
grant execute on function public.biz_filter_options() to authenticated;
grant execute on function public.biz_identity_audit() to authenticated;
grant execute on function public.biz_journey(p_person uuid) to authenticated;
grant execute on function public.biz_kpis(p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) to authenticated;
grant execute on function public.biz_origin_summary(p_days integer) to authenticated;
grant execute on function public.biz_records(p_kind text, p_from date, p_to date, p_model text, p_filters jsonb, p_limit integer, p_window integer) to authenticated;
grant execute on function public.biz_revenue(p_from date, p_to date) to authenticated;
grant execute on function public.biz_settings_get() to authenticated;
commit;
