-- Sprint 03 · A1 — DESATIVAR a Inteligência Comercial SEM APAGAR NADA (rollback operacional, não destrutivo).
-- • Desliga a captura da origem dos anúncios e do identificador de clique (nada novo é guardado; o que já foi guardado permanece).
-- • Desliga a sincronização automática de custos da Meta.
-- • Fecha (REVOKE) as RPCs da Central para usuários: a rota mostra "sem permissão"; tabelas, histórico, atribuições e custos ficam intactos.
-- • Não altera chat_apply_message nem nenhuma função existente (com a captura desligada ela não grava origem). Reverter: A2.
begin;
update public.biz_commercial_settings set ctwa_origin_enabled = false, ctwa_click_id_enabled = false where ctwa_origin_enabled or ctwa_click_id_enabled;
update public.chat_meta_sync_settings set auto_enabled = false where auto_enabled;
revoke execute on function public.biz_agent_summary(p_from date, p_to date) from authenticated;
revoke execute on function public.biz_alert_rules() from authenticated;
revoke execute on function public.biz_alerts(p_from date, p_to date, p_model text, p_filters jsonb) from authenticated;
revoke execute on function public.biz_breakdown(p_dim text, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) from authenticated;
revoke execute on function public.biz_creative_detail(p_key text, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) from authenticated;
revoke execute on function public.biz_creatives(p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) from authenticated;
revoke execute on function public.biz_alert_config_get() from authenticated;
revoke execute on function public.biz_alert_config_save(p_rule text, p_cfg jsonb) from authenticated;
revoke execute on function public.biz_alert_config_reset(p_rule text) from authenticated;
revoke execute on function public.biz_alert_config_history(p_rule text, p_limit integer) from authenticated;
revoke execute on function public.biz_costs(p_from date, p_to date) from authenticated;
revoke execute on function public.biz_ctwa_settings_save(p_origin boolean, p_click_id boolean, p_legal_note text) from authenticated;
revoke execute on function public.biz_drilldown(p_level text, p_parent uuid, p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) from authenticated;
revoke execute on function public.biz_filter_options() from authenticated;
revoke execute on function public.biz_identity_audit() from authenticated;
revoke execute on function public.biz_journey(p_person uuid) from authenticated;
revoke execute on function public.biz_kpis(p_from date, p_to date, p_model text, p_filters jsonb, p_window integer) from authenticated;
revoke execute on function public.biz_origin_summary(p_days integer) from authenticated;
revoke execute on function public.biz_records(p_kind text, p_from date, p_to date, p_model text, p_filters jsonb, p_limit integer, p_window integer) from authenticated;
revoke execute on function public.biz_revenue(p_from date, p_to date) from authenticated;
revoke execute on function public.biz_settings_get() from authenticated;
revoke execute on function public.biz_alert_sync(p_force boolean) from authenticated;
revoke execute on function public.biz_alert_inbox(p_limit integer) from authenticated;
revoke execute on function public.biz_alert_occurrences(p_status text, p_rule text, p_limit integer, p_offset integer) from authenticated;
revoke execute on function public.biz_alert_occurrence(p_id uuid) from authenticated;
revoke execute on function public.biz_alert_mark_read(p_ids uuid[]) from authenticated;
revoke execute on function public.biz_alert_resolve(p_occurrence uuid, p_note text) from authenticated;
revoke execute on function public.biz_alert_email_set(p_enabled boolean) from authenticated;
commit;
