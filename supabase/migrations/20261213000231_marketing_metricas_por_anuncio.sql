-- Marketing: métricas por ANÚNCIO. A chave única de mkt_entity_daily usava coalesce(adset_id, ad_id) e as linhas de anúncio também guardam o conjunto,
-- então dois anúncios do mesmo conjunto colidiam no mesmo dia ("ON CONFLICT DO UPDATE command cannot affect row a second time") e o nível de anúncio não era gravado.
-- A chave passa a ser o próprio anúncio (ou o conjunto, nas linhas de conjunto). Nenhum dado é apagado: só o índice é recriado.
drop index public.mkt_entity_daily_uq;
create unique index mkt_entity_daily_uq on public.mkt_entity_daily (account_id, level, coalesce(ad_id, adset_id), day);

create or replace function public.mkt_ingest_metrics(p_run uuid, p_level text, p_rows jsonb, p_currency text, p_tz text, p_defs jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare r public.mkt_sync_runs; n int := 0;
begin
  select * into r from public.mkt_sync_runs where id = p_run and status = 'running'; if r.id is null or r.account_id is null then raise exception 'execução inválida'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'moeda ausente na resposta da plataforma'; end if;
  if p_level = 'campaign' then
    insert into public.mkt_spend_daily (org_id, account_id, campaign_id, day, source, currency, tz, spend, impressions, reach, link_clicks, clicks_all, reported_results, reported_actions, metric_defs, api_version, run_id, collected_at)
      select r.org_id, r.account_id, c.id, x.day, 'api', p_currency, p_tz, x.spend, x.impressions, x.reach, x.link_clicks, x.clicks_all, x.reported_results, x.reported_actions, p_defs, r.api_version, p_run, now()
        from jsonb_to_recordset(coalesce(p_rows, '[]')) as x(campaign_external_id text, day date, spend numeric, impressions bigint, reach bigint, link_clicks bigint, clicks_all bigint, reported_results numeric, reported_actions jsonb)
        join public.mkt_campaigns c on c.account_id = r.account_id and c.external_id = x.campaign_external_id
      on conflict (org_id, account_id, campaign_id, day, source) do update set spend = excluded.spend, impressions = excluded.impressions, reach = excluded.reach, link_clicks = excluded.link_clicks, clicks_all = excluded.clicks_all,
        reported_results = excluded.reported_results, reported_actions = excluded.reported_actions, metric_defs = excluded.metric_defs, currency = excluded.currency, tz = excluded.tz, api_version = excluded.api_version,
        run_id = excluded.run_id, collected_at = now();
  elsif p_level in ('adset','ad') then
    insert into public.mkt_entity_daily (org_id, account_id, level, campaign_id, adset_id, ad_id, day, currency, spend, impressions, reach, link_clicks, reported_results, run_id, collected_at)
      select r.org_id, r.account_id, p_level, c.id, case when p_level = 'adset' then s.id else a.adset_id end, case when p_level = 'ad' then a.id end, x.day, p_currency, x.spend, x.impressions, x.reach, x.link_clicks, x.reported_results, p_run, now()
        from jsonb_to_recordset(coalesce(p_rows, '[]')) as x(entity_external_id text, day date, spend numeric, impressions bigint, reach bigint, link_clicks bigint, reported_results numeric)
        left join public.mkt_adsets s on p_level = 'adset' and s.account_id = r.account_id and s.external_id = x.entity_external_id
        left join public.mkt_ads a on p_level = 'ad' and a.account_id = r.account_id and a.external_id = x.entity_external_id
        join public.mkt_campaigns c on c.id = coalesce(s.campaign_id, a.campaign_id)
       where (p_level = 'adset' and s.id is not null) or (p_level = 'ad' and a.id is not null)
      on conflict (account_id, level, coalesce(ad_id, adset_id), day) do update set spend = excluded.spend, impressions = excluded.impressions, reach = excluded.reach, link_clicks = excluded.link_clicks,
        reported_results = excluded.reported_results, currency = excluded.currency, run_id = excluded.run_id, collected_at = now();
  elsif p_level = 'breakdown' then
    insert into public.mkt_breakdown_daily (org_id, account_id, campaign_id, day, kind, value, currency, spend, impressions, link_clicks, run_id, collected_at)
      select r.org_id, r.account_id, c.id, x.day, x.kind, left(x.value, 60), p_currency, x.spend, x.impressions, x.link_clicks, p_run, now()
        from jsonb_to_recordset(coalesce(p_rows, '[]')) as x(campaign_external_id text, day date, kind text, value text, spend numeric, impressions bigint, link_clicks bigint)
        join public.mkt_campaigns c on c.account_id = r.account_id and c.external_id = x.campaign_external_id where x.kind in ('publisher_platform','platform_position','device')
      on conflict (account_id, campaign_id, day, kind, value) do update set spend = excluded.spend, impressions = excluded.impressions, link_clicks = excluded.link_clicks, currency = excluded.currency, run_id = excluded.run_id, collected_at = now();
  else raise exception 'nível inválido'; end if;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.mkt_ingest_metrics(uuid,text,jsonb,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.mkt_ingest_metrics(uuid,text,jsonb,text,text,jsonb) to service_role;
