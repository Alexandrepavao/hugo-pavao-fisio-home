-- Sprint 03 · rollback DESTRUTIVO da migration 272. Apaga o que ela criou e restaura o que ela alterou. FAÇA BACKUP ANTES. Só em Dev/janela autorizada; ordem inversa (272 → 264).
begin;
drop function if exists private.biz_agent_log(p_org uuid, p_conv uuid, p_agent uuid, p_channel text, p_start timestamp with time zone, p_end timestamp with time zone, p_from_agent uuid, p_reason text, p_tok_in integer, p_tok_out integer, p_cost_micros bigint);
drop function if exists public.biz_agent_summary(p_from date, p_to date);
drop table if exists public.biz_agent_activity;
drop table if exists public.biz_agents;
commit;
