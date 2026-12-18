-- HP Group Hub · Sprint 03.5 — dados da CENTRAL DE INTELIGÊNCIA COMERCIAL (somente leitura; aditiva; apenas administradores).
--   biz_filter_options()  → listas para os filtros globais
--   biz_drilldown(...)    → conta → campanha → conjunto → anúncio → criativo, um nível por vez (nunca soma níveis), com métricas de mídia e resultado comercial
--   biz_breakdown(...)    → mesma coorte quebrada por atendente / unidade / produto / origem / canal / tipo de paciente
--   biz_records(...)      → registros de origem de cada número (leads, conversas, agendamentos, vendas…) para o "clique no indicador"
-- Reaproveita os fatos da 03.4 (private.biz_opp_facts / biz_sale_facts / biz_media_spend). Dinheiro em micros. Nada é inventado: sem dado = NULO.

-- ---------------------------------------------------------------- filtros
create or replace function public.biz_filter_options() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org();
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  return jsonb_build_object(
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name) from public.units u where u.org_id = v_org), '[]'::jsonb),
    'owners', coalesce((select jsonb_agg(jsonb_build_object('id', a.user_id, 'name', a.display_name) order by a.display_name) from public.user_accounts a where a.org_id = v_org and exists (select 1 from public.opportunities o where o.owner_user_id = a.user_id and o.org_id = v_org)), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from public.products p where p.org_id = v_org and p.active), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name) from public.mkt_campaigns c where c.org_id = v_org), '[]'::jsonb),
    'adsets', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'campaign_id', s.campaign_id) order by s.name) from public.mkt_adsets s where s.org_id = v_org), '[]'::jsonb),
    'ads', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'adset_id', a.adset_id) order by a.name) from public.mkt_ads a where a.org_id = v_org), '[]'::jsonb),
    'platforms', coalesce((select jsonb_agg(distinct ac.platform) from public.mkt_ad_accounts ac where ac.org_id = v_org), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(x.s order by x.s) from (select distinct nullif(btrim(o.source), '') s from public.opportunities o where o.org_id = v_org) x where x.s is not null), '[]'::jsonb),
    'models', jsonb_build_array(
      jsonb_build_object('id', 'last_paid_touch', 'name', 'Último toque pago (padrão)'), jsonb_build_object('id', 'first_paid_touch', 'name', 'Primeiro toque pago'),
      jsonb_build_object('id', 'first_touch', 'name', 'Primeiro toque conhecido'), jsonb_build_object('id', 'last_touch', 'name', 'Último toque conhecido')));
end $$;
revoke all on function public.biz_filter_options() from public, anon;
grant execute on function public.biz_filter_options() to authenticated;

-- ---------------------------------------------------------------- drill-down
create or replace function public.biz_drilldown(p_level text, p_parent uuid, p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb, p_window int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); m text := private.biz_model_ok(p_model); f jsonb := coalesce(p_filters, '{}'::jsonb) - 'campaign_id' - 'adset_id' - 'ad_id';
  cur text; ok boolean; rows_j jsonb; unatt int; tot_leads int; v_single boolean := p_from = p_to;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_level not in ('account', 'campaign', 'adset', 'ad', 'creative') then raise exception 'nível inválido'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  if p_window is not null and p_window not between 1 and 365 then raise exception 'janela inválida'; end if;
  select coalesce((select currency from public.chat_billing_account where org_id = v_org), 'BRL') into cur;
  select applicable into ok from private.biz_media_spend(v_org, p_from, p_to, f);
  ok := coalesce(ok, true);

  with ents as (
    select a.id::text k, a.id, a.name, a.platform_status status, a.external_id ext, jsonb_build_object('platform', a.platform, 'currency', a.currency) extra from public.mkt_ad_accounts a where p_level = 'account' and a.org_id = v_org
    union all
    select c.id::text, c.id, c.name, c.platform_status, c.external_id, jsonb_build_object('objective', c.platform_objective, 'account_id', c.account_id) from public.mkt_campaigns c where p_level = 'campaign' and c.org_id = v_org and (p_parent is null or c.account_id = p_parent)
    union all
    select s.id::text, s.id, s.name, s.platform_status, s.external_id, jsonb_build_object('campaign_id', s.campaign_id) from public.mkt_adsets s where p_level = 'adset' and s.org_id = v_org and (p_parent is null or s.campaign_id = p_parent)
    union all
    select a.id::text, a.id, a.name, a.platform_status, a.external_id, jsonb_build_object('adset_id', a.adset_id, 'campaign_id', a.campaign_id, 'creative_ref', a.creative_ref, 'creative_name', a.creative_name) from public.mkt_ads a where p_level = 'ad' and a.org_id = v_org and (p_parent is null or a.adset_id = p_parent)
    union all
    select coalesce(a.creative_ref, 'ad:' || a.id::text), null::uuid, coalesce(max(a.creative_name), max(a.name)), null::text, a.creative_ref,
           jsonb_build_object('ads', count(*), 'ad_ids', jsonb_agg(a.id), 'campaign_ids', jsonb_agg(distinct a.campaign_id), 'has_creative_ref', a.creative_ref is not null,
             'campaigns', (select coalesce(jsonb_agg(distinct c.name), '[]'::jsonb) from public.mkt_campaigns c where c.id = any (array_agg(a.campaign_id))))
      from public.mkt_ads a where p_level = 'creative' and a.org_id = v_org group by coalesce(a.creative_ref, 'ad:' || a.id::text), a.creative_ref),
  sp as (
    select k, round(sum(spend) * 1000000)::bigint spend_micros, sum(impr)::bigint impr, sum(reach)::bigint reach, sum(clk)::bigint clk, count(*)::int n from (
      select s.account_id::text k, s.spend, s.impressions impr, s.reach, s.link_clicks clk from public.mkt_spend_daily s where p_level = 'account' and s.org_id = v_org and s.resolution = 'active' and s.currency = cur and s.day between p_from and p_to
      union all
      select s.campaign_id::text, s.spend, s.impressions, s.reach, s.link_clicks from public.mkt_spend_daily s where p_level = 'campaign' and s.org_id = v_org and s.resolution = 'active' and s.currency = cur and s.day between p_from and p_to
      union all
      select e.adset_id::text, e.spend, e.impressions, e.reach, e.link_clicks from public.mkt_entity_daily e where p_level = 'adset' and e.org_id = v_org and e.level = 'adset' and e.currency = cur and e.day between p_from and p_to
      union all
      select e.ad_id::text, e.spend, e.impressions, e.reach, e.link_clicks from public.mkt_entity_daily e where p_level = 'ad' and e.org_id = v_org and e.level = 'ad' and e.currency = cur and e.day between p_from and p_to
      union all
      select coalesce(a.creative_ref, 'ad:' || a.id::text), e.spend, e.impressions, e.reach, e.link_clicks from public.mkt_entity_daily e join public.mkt_ads a on a.id = e.ad_id
       where p_level = 'creative' and e.org_id = v_org and e.level = 'ad' and e.currency = cur and e.day between p_from and p_to) d group by k),
  fk as (
    select o.*, case p_level when 'account' then (select c.account_id::text from public.mkt_campaigns c where c.id = o.campaign_id) when 'campaign' then o.campaign_id::text when 'adset' then o.adset_id::text when 'ad' then o.ad_id::text
                             when 'creative' then (select coalesce(a.creative_ref, 'ad:' || a.id::text) from public.mkt_ads a where a.id = o.ad_id) end k
      from private.biz_opp_facts(v_org, p_from, p_to, m, p_window, f) o where o.touch_paid),
  fr as (
    select k, count(*)::int leads, count(*) filter (where has_conv)::int conv, count(*) filter (where qualified_at is not null)::int qual, count(*) filter (where scheduled_at is not null)::int sched,
           count(*) filter (where attended_at is not null)::int att, count(*) filter (where won)::int won, count(*) filter (where lost)::int lost, coalesce(sum(msg_micros), 0)::bigint msg, coalesce(sum(msg_unknown), 0)::int msg_unknown,
           percentile_cont(0.5) within group (order by extract(epoch from (responded_at - created_at)) / 3600) filter (where responded_at is not null) resp_h
      from fk group by k),
  sk as (
    select s.*, case p_level when 'account' then (select c.account_id::text from public.mkt_campaigns c where c.id = s.campaign_id) when 'campaign' then s.campaign_id::text when 'adset' then s.adset_id::text when 'ad' then s.ad_id::text
                             when 'creative' then (select coalesce(a.creative_ref, 'ad:' || a.id::text) from public.mkt_ads a where a.id = s.ad_id) end k
      from private.biz_sale_facts(v_org, p_from, p_to, m, p_window, f) s where s.creditable and s.touch_paid),
  sr as (
    select k, count(distinct person_id) filter (where class = 'aquisicao')::int cust, count(*)::int sales_n, coalesce(sum(contracted_micros), 0)::bigint contracted, coalesce(sum(received_micros), 0)::bigint received from sk group by k),
  j as (
    select e.k, e.id, e.name, e.status, e.ext, e.extra, sp.spend_micros, sp.impr, sp.reach, sp.clk, coalesce(sp.n, 0) spend_rows, fr.leads, fr.conv, fr.qual, fr.sched, fr.att, fr.won, fr.lost, fr.msg, fr.msg_unknown, fr.resp_h, sr.cust, sr.sales_n, sr.contracted, sr.received
      from ents e left join sp on sp.k = e.k left join fr on fr.k = e.k left join sr on sr.k = e.k)
  select coalesce(jsonb_agg(jsonb_build_object(
      'key', j.k, 'id', j.id, 'name', j.name, 'status', j.status, 'external_id', j.ext, 'extra', j.extra,
      'spend_micros', case when ok and j.spend_rows > 0 then j.spend_micros end, 'spend_state', case when not ok then 'nao_aplicavel_ao_filtro' when j.spend_rows = 0 then 'sem_dados' else 'ok' end,
      'impressions', case when j.spend_rows > 0 then j.impr end, 'reach_daily_sum', case when j.spend_rows > 0 then j.reach end, 'link_clicks', case when j.spend_rows > 0 then j.clk end,
      'frequency', case when v_single and j.reach > 0 then round(j.impr::numeric / j.reach, 2) end,
      'ctr', case when j.impr > 0 and j.clk is not null then round(j.clk::numeric / j.impr, 4) end,
      'cpc_micros', case when ok and j.clk > 0 and j.spend_rows > 0 then round(j.spend_micros::numeric / j.clk) end,
      'cpm_micros', case when ok and j.impr > 0 and j.spend_rows > 0 then round(j.spend_micros::numeric / j.impr * 1000) end,
      'leads', coalesce(j.leads, 0), 'conversations', coalesce(j.conv, 0), 'qualified', coalesce(j.qual, 0), 'scheduled', coalesce(j.sched, 0), 'attended', coalesce(j.att, 0), 'contracts', coalesce(j.won, 0), 'lost', coalesce(j.lost, 0),
      'message_micros', j.msg, 'message_unknown', coalesce(j.msg_unknown, 0), 'first_response_hours', round(j.resp_h::numeric, 2),
      'new_customers', coalesce(j.cust, 0), 'sales', coalesce(j.sales_n, 0), 'contracted_micros', case when coalesce(j.sales_n, 0) > 0 then j.contracted end, 'received_micros', case when coalesce(j.sales_n, 0) > 0 then j.received end,
      'cpl_micros', case when ok and j.spend_rows > 0 and j.leads > 0 then round(j.spend_micros::numeric / j.leads) end,
      'cost_per_conversation_micros', case when ok and j.spend_rows > 0 and j.conv > 0 then round(j.spend_micros::numeric / j.conv) end,
      'cac_micros', case when ok and j.spend_rows > 0 and j.cust > 0 then round(j.spend_micros::numeric / j.cust) end,
      'roas_contracted', case when ok and j.spend_rows > 0 and j.spend_micros > 0 and j.sales_n > 0 then round(j.contracted::numeric / j.spend_micros, 2) end,
      'roas_received', case when ok and j.spend_rows > 0 and j.spend_micros > 0 and j.sales_n > 0 then round(j.received::numeric / j.spend_micros, 2) end)
      order by coalesce(j.spend_micros, 0) desc, coalesce(j.leads, 0) desc, j.name), '[]'::jsonb)
    into rows_j from j;

  select count(*)::int into tot_leads from private.biz_opp_facts(v_org, p_from, p_to, m, p_window, f);
  select count(*)::int into unatt from private.biz_opp_facts(v_org, p_from, p_to, m, p_window, f) o where not o.touch_paid;
  return jsonb_build_object('level', p_level, 'parent', p_parent, 'model', m, 'period', jsonb_build_object('from', p_from, 'to', p_to), 'currency', cur, 'rows', rows_j,
    'leads_total', tot_leads, 'leads_without_paid_origin', unatt,
    'notes', jsonb_build_array(
      'Cada nível é mostrado sozinho: conjunto e anúncio repetem a mesma verba da campanha, por isso níveis nunca são somados.',
      'Alcance é a soma dos dias e pode repetir pessoas; a frequência só é exibida para um único dia.',
      'Miniatura, texto, título e botão do criativo ainda não são sincronizados; só nome e referência do criativo estão disponíveis.',
      'O drill-down ignora os filtros de campanha/conjunto/anúncio (eles escolhem a linha) e respeita os demais.'),
    'media_applicable', ok);
end $$;
revoke all on function public.biz_drilldown(text, uuid, date, date, text, jsonb, int) from public, anon;
grant execute on function public.biz_drilldown(text, uuid, date, date, text, jsonb, int) to authenticated;

-- ---------------------------------------------------------------- quebra por dimensão (coorte de oportunidades)
create or replace function public.biz_breakdown(p_dim text, p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb, p_window int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); m text := private.biz_model_ok(p_model); f jsonb := coalesce(p_filters, '{}'::jsonb); res jsonb;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_dim not in ('owner', 'unit', 'product', 'source', 'channel', 'customer_type') then raise exception 'dimensão inválida'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  with b as (
    select o.*, case p_dim when 'owner' then o.owner_user_id::text when 'unit' then o.unit_id::text when 'product' then o.product_id::text when 'source' then o.source_text when 'channel' then o.channel when 'customer_type' then o.customer_type end k
      from private.biz_opp_facts(v_org, p_from, p_to, m, p_window, f) o),
  g as (
    select k, count(*)::int leads, count(*) filter (where has_conv)::int conv, count(*) filter (where qualified_at is not null)::int qual, count(*) filter (where scheduled_at is not null)::int sched, count(*) filter (where attended_at is not null)::int att,
           count(*) filter (where won)::int won, count(*) filter (where lost)::int lost, count(*) filter (where responded_at is null)::int no_resp,
           percentile_cont(0.5) within group (order by extract(epoch from (responded_at - created_at)) / 3600) filter (where responded_at is not null) resp_h,
           coalesce(sum(sale_micros), 0)::bigint contracted, coalesce(sum(received_micros), 0)::bigint received, coalesce(sum(msg_micros), 0)::bigint msg
      from b group by k)
  select coalesce(jsonb_agg(jsonb_build_object('key', g.k,
      'name', case p_dim when 'owner' then coalesce((select a.display_name from public.user_accounts a where a.user_id::text = g.k and a.org_id = v_org), 'Sem responsável')
                         when 'unit' then coalesce((select u.name from public.units u where u.id::text = g.k), 'Sem unidade')
                         when 'product' then coalesce((select p.name from public.products p where p.id::text = g.k), 'Sem produto')
                         when 'channel' then case g.k when 'whatsapp' then 'WhatsApp' else 'Outros canais' end
                         when 'customer_type' then case g.k when 'novo' then 'Paciente novo' else 'Paciente de retorno' end
                         else coalesce(g.k, 'Sem origem informada') end,
      'leads', g.leads, 'conversations', g.conv, 'qualified', g.qual, 'scheduled', g.sched, 'attended', g.att, 'contracts', g.won, 'lost', g.lost, 'without_first_response', g.no_resp,
      'first_response_hours', round(g.resp_h::numeric, 2), 'contracted_micros', case when g.contracted > 0 then g.contracted end, 'received_micros', case when g.received > 0 then g.received end, 'message_micros', g.msg,
      'conversion', case when g.leads > 0 then round(g.won::numeric / g.leads, 4) end) order by g.leads desc, g.k), '[]'::jsonb) into res from g;
  return jsonb_build_object('dim', p_dim, 'model', m, 'period', jsonb_build_object('from', p_from, 'to', p_to), 'rows', res,
    'notes', jsonb_build_array('Coorte: oportunidades criadas no período e o que aconteceu com elas depois.', 'Receita = vendas confirmadas ligadas à oportunidade; contratada e recebida são colunas separadas.'));
end $$;
revoke all on function public.biz_breakdown(text, date, date, text, jsonb, int) from public, anon;
grant execute on function public.biz_breakdown(text, date, date, text, jsonb, int) to authenticated;

-- ---------------------------------------------------------------- registros de origem do número (clique no indicador)
create or replace function public.biz_records(p_kind text, p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb, p_limit int default 100, p_window int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.current_org(); m text := private.biz_model_ok(p_model); f jsonb := coalesce(p_filters, '{}'::jsonb); lim int := least(greatest(coalesce(p_limit, 100), 1), 200); res jsonb; v_total int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_kind not in ('lead', 'conversation', 'qualified', 'scheduled', 'attended', 'won', 'lost', 'paid_lead', 'sale') then raise exception 'tipo inválido'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  if p_kind = 'sale' then
    select count(*)::int into v_total from private.biz_sale_facts(v_org, p_from, p_to, m, p_window, f);
    select coalesce(jsonb_agg(x.r order by x.at desc), '[]'::jsonb) into res from (
      select jsonb_build_object('person_id', s.person_id, 'person', pe.full_name, 'sale_id', s.sale_id, 'at', s.sold_at, 'class', s.class, 'creditable', s.creditable, 'paid_touch', s.touch_paid,
             'campaign', (select c.name from public.mkt_campaigns c where c.id = s.campaign_id), 'contracted_micros', s.contracted_micros, 'received_micros', s.received_micros) r, s.sold_at at
        from private.biz_sale_facts(v_org, p_from, p_to, m, p_window, f) s join public.people pe on pe.id = s.person_id order by s.sold_at desc limit lim) x;
  else
    select count(*)::int into v_total from private.biz_opp_facts(v_org, p_from, p_to, m, p_window, f) o
     where case p_kind when 'conversation' then o.has_conv when 'qualified' then o.qualified_at is not null when 'scheduled' then o.scheduled_at is not null when 'attended' then o.attended_at is not null when 'won' then o.won when 'lost' then o.lost when 'paid_lead' then o.touch_paid else true end;
    select coalesce(jsonb_agg(x.r order by x.at desc), '[]'::jsonb) into res from (
      select jsonb_build_object('person_id', o.person_id, 'person', pe.full_name, 'opportunity_id', o.opp_id, 'at', o.created_at, 'status', op.status, 'stage', (select st.name from public.pipeline_stages st where st.id = op.stage_id),
             'owner', (select a.display_name from public.user_accounts a where a.user_id = o.owner_user_id and a.org_id = v_org), 'paid_touch', o.touch_paid,
             'campaign', (select c.name from public.mkt_campaigns c where c.id = o.campaign_id), 'adset', (select s.name from public.mkt_adsets s where s.id = o.adset_id), 'ad', (select a.name from public.mkt_ads a where a.id = o.ad_id),
             'first_response_hours', case when o.responded_at is not null then round((extract(epoch from (o.responded_at - o.created_at)) / 3600)::numeric, 2) end,
             'contracted_micros', case when o.sale_micros > 0 then o.sale_micros end, 'received_micros', case when o.received_micros > 0 then o.received_micros end) r, o.created_at at
        from private.biz_opp_facts(v_org, p_from, p_to, m, p_window, f) o join public.people pe on pe.id = o.person_id join public.opportunities op on op.id = o.opp_id
       where case p_kind when 'conversation' then o.has_conv when 'qualified' then o.qualified_at is not null when 'scheduled' then o.scheduled_at is not null when 'attended' then o.attended_at is not null when 'won' then o.won when 'lost' then o.lost when 'paid_lead' then o.touch_paid else true end
       order by o.created_at desc limit lim) x;
  end if;
  return jsonb_build_object('kind', p_kind, 'total', v_total, 'shown', jsonb_array_length(res), 'rows', res, 'privacy', 'Somente dados comerciais; nenhuma informação clínica.');
end $$;
revoke all on function public.biz_records(text, date, date, text, jsonb, int, int) from public, anon;
grant execute on function public.biz_records(text, date, date, text, jsonb, int, int) to authenticated;
