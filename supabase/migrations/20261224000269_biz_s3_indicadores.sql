-- HP Group Hub · Sprint 03.4 — INDICADORES COMERCIAIS (somente leitura; aditiva).
-- Reaproveita o HP Growth: toques (mkt_touches), atribuição padrão "último toque pago, 30 dias" (mkt_attributions), gastos (mkt_spend_daily / mkt_entity_daily), etapas "qualificado" de mkt_settings.
-- NÃO recria o motor de atribuição: só escolhe, por modelo, QUAL toque anterior à oportunidade conta (padrão = o armazenado pelo motor).
-- Cada indicador devolve valor, fórmula, fonte, base (coorte ou evento), tamanho da amostra e estado — nada é inventado: sem dado = NULO + motivo; amostra pequena = sinalizada.
-- Dinheiro em micros (1 real = 1.000.000). ROAS usa SÓ o investimento em mídia no denominador; "receita sobre custos monitorados" é outro indicador.

-- ---------------------------------------------------------------- modelos de atribuição e filtros
create or replace function private.biz_model_ok(p_model text) returns text language sql immutable set search_path = '' as $$
  select case when p_model in ('last_paid_touch', 'first_touch', 'first_paid_touch', 'last_touch') then p_model else 'last_paid_touch' end $$;

create or replace function private.biz_filter_bool(p_f jsonb, p_key text) returns boolean language sql immutable set search_path = '' as $$
  select case when p_f ? p_key and jsonb_typeof(p_f -> p_key) = 'boolean' then (p_f ->> p_key)::boolean end $$;

-- ---------------------------------------------------------------- fatos: oportunidades criadas no período (coorte)
create or replace function private.biz_opp_facts(p_org uuid, p_from date, p_to date, p_model text, p_window int, p_f jsonb)
returns table (opp_id uuid, person_id uuid, unit_id uuid, owner_user_id uuid, created_at timestamptz, source_text text, product_id uuid, touch_id uuid, touch_paid boolean, platform text, campaign_id uuid, adset_id uuid, ad_id uuid,
  has_conv boolean, channel text, responded_at timestamptz, qualified_at timestamptz, scheduled_at timestamptz, attended_at timestamptz, won boolean, sale_micros bigint, received_micros bigint, msg_micros bigint, msg_unknown int, customer_type text, lost boolean)
language sql stable security definer set search_path = '' as $$
  with st as (select coalesce((select attribution_window_days from public.mkt_settings where org_id = p_org), 30) win, coalesce((select qualified_stage_ids from public.mkt_settings where org_id = p_org), '{}') q),
  o as (select o.* from public.opportunities o where o.org_id = p_org and (o.created_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
  t as (
    select o.id oid, x.id tid, x.is_paid, x.platform, x.campaign_id, x.adset_id, x.ad_id
      from o cross join st
      left join lateral (
        select tt.* from public.mkt_touches tt
         where tt.org_id = p_org and (tt.opportunity_id = o.id or tt.person_id = o.person_id) and tt.touched_at <= o.created_at
           and (p_model in ('last_touch', 'first_touch') or tt.is_paid)
           and (p_model = 'first_touch' or tt.touched_at >= o.created_at - make_interval(days => coalesce(p_window, st.win)))
         order by case when p_model in ('last_paid_touch', 'last_touch') then tt.touched_at end desc nulls last, case when p_model in ('first_touch', 'first_paid_touch') then tt.touched_at end asc nulls last, tt.created_at desc, tt.id desc limit 1) x on true),
  f as (
    select o.id opp_id, o.person_id, o.unit_id, o.owner_user_id, o.created_at, nullif(btrim(coalesce(o.source, '')), '') source_text, o.product_id,
           case when p_model = 'last_paid_touch' and p_window is null then (select a.touch_id from public.mkt_attributions a where a.opportunity_id = o.id and a.outcome = 'attributed') else t.tid end touch_id,
           t.is_paid, t.platform, t.campaign_id, t.adset_id, t.ad_id,
           exists (select 1 from public.crm_conversations c where c.org_id = p_org and c.person_id = o.person_id and c.channel = 'whatsapp') has_conv, o.first_response_at responded_at,
           coalesce((select min(e.created_at) from public.opportunity_events e where e.opportunity_id = o.id and e.to_stage_id = any (st.q)), case when o.stage_id = any (st.q) then o.created_at end) qualified_at,
           (select min(a.created_at) from public.appointments a where a.org_id = p_org and a.person_id = o.person_id and (a.opportunity_id = o.id or (a.opportunity_id is null and a.created_at >= o.created_at))) scheduled_at,
           (select min(lower(a.period)) from public.appointments a where a.org_id = p_org and a.person_id = o.person_id and a.status = 'attended' and (a.opportunity_id = o.id or (a.opportunity_id is null and a.created_at >= o.created_at))) attended_at,
           o.status = 'won' won, o.status = 'lost' lost,
           coalesce((select sum(s.total_cents) from public.sales s where s.opportunity_id = o.id and s.status = 'confirmed'), 0)::bigint * 10000 sale_micros,
           coalesce((select sum(case p.kind when 'payment' then p.amount_cents when 'refund' then -p.amount_cents else 0 end) from public.sales s join public.receivables r on r.sale_id = s.id join public.payments p on p.receivable_id = r.id
                      where s.opportunity_id = o.id and s.status = 'confirmed'), 0)::bigint * 10000 received_micros,
           coalesce((select sum(c.amount_micros) from public.chat_message_cost c join public.crm_conversations cv on cv.id = c.conversation_id where c.org_id = p_org and cv.person_id = o.person_id and cv.channel = 'whatsapp'
                      and (c.bucket_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint msg_micros,
           (select count(*) from public.chat_message_cost c join public.crm_conversations cv on cv.id = c.conversation_id where c.org_id = p_org and cv.person_id = o.person_id and cv.channel = 'whatsapp' and c.amount_micros is null
                      and (c.bucket_at at time zone 'America/Sao_Paulo')::date between p_from and p_to)::int msg_unknown,
           case when exists (select 1 from public.sales s where s.org_id = p_org and s.person_id = o.person_id and s.status = 'confirmed' and coalesce(s.sold_at, s.created_at) < o.created_at) then 'retorno' else 'novo' end customer_type
      from o cross join st left join t on t.oid = o.id)
  select f.opp_id, f.person_id, f.unit_id, f.owner_user_id, f.created_at, f.source_text, f.product_id, f.touch_id, coalesce(f.is_paid, false), f.platform, f.campaign_id, f.adset_id, f.ad_id,
         f.has_conv, case when f.has_conv then 'whatsapp' else 'outros' end, f.responded_at, f.qualified_at, f.scheduled_at, f.attended_at, f.won, f.sale_micros, f.received_micros, f.msg_micros, f.msg_unknown, f.customer_type, f.lost
    from f
   where (nullif(p_f ->> 'unit', '') is null or f.unit_id = (p_f ->> 'unit')::uuid)
     and (nullif(p_f ->> 'owner', '') is null or f.owner_user_id = (p_f ->> 'owner')::uuid)
     and (nullif(p_f ->> 'product_id', '') is null or f.product_id = (p_f ->> 'product_id')::uuid)
     and (nullif(p_f ->> 'campaign_id', '') is null or f.campaign_id = (p_f ->> 'campaign_id')::uuid)
     and (nullif(p_f ->> 'adset_id', '') is null or f.adset_id = (p_f ->> 'adset_id')::uuid)
     and (nullif(p_f ->> 'ad_id', '') is null or f.ad_id = (p_f ->> 'ad_id')::uuid)
     and (nullif(p_f ->> 'platform', '') is null or f.platform = p_f ->> 'platform')
     and (nullif(p_f ->> 'customer_type', '') is null or f.customer_type = p_f ->> 'customer_type')
     and (nullif(p_f ->> 'channel', '') is null or (case when f.has_conv then 'whatsapp' else 'outros' end) = p_f ->> 'channel')
     and (nullif(p_f ->> 'source', '') is null or f.source_text = p_f ->> 'source')
     and (private.biz_filter_bool(p_f, 'paid') is null or coalesce(f.is_paid, false) = private.biz_filter_bool(p_f, 'paid'))
$$;
revoke all on function private.biz_opp_facts(uuid, date, date, text, int, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- fatos: vendas confirmadas no período (por data da venda)
create or replace function private.biz_sale_facts(p_org uuid, p_from date, p_to date, p_model text, p_window int, p_f jsonb)
returns table (sale_id uuid, person_id uuid, opp_id uuid, sold_at timestamptz, class text, creditable boolean, touch_paid boolean, platform text, campaign_id uuid, adset_id uuid, ad_id uuid, contracted_micros bigint, received_micros bigint, product_id uuid, unit_id uuid)
language sql stable security definer set search_path = '' as $$
  with st as (select coalesce((select attribution_window_days from public.mkt_settings where org_id = p_org), 30) win),
  s0 as (select s.*, coalesce(s.sold_at, s.created_at) sat from public.sales s where s.org_id = p_org and s.status = 'confirmed' and (coalesce(s.sold_at, s.created_at) at time zone 'America/Sao_Paulo')::date between p_from and p_to),
  s1 as (select s0.*, coalesce(s0.opportunity_id, (select o.id from public.opportunities o where o.org_id = p_org and o.person_id = s0.person_id and o.created_at <= s0.sat order by o.created_at desc, o.id desc limit 1)) oid from s0),
  s2 as (
    select s1.*, o.created_at ocreated, x.is_paid, x.platform, x.campaign_id, x.adset_id, x.ad_id
      from s1 cross join st left join public.opportunities o on o.id = s1.oid
      left join lateral (
        select tt.* from public.mkt_touches tt
         where o.id is not null and tt.org_id = p_org and (tt.opportunity_id = o.id or tt.person_id = o.person_id) and tt.touched_at <= s1.sat
           and (p_model in ('last_touch', 'first_touch') or tt.is_paid)
           and (p_model = 'first_touch' or tt.touched_at >= o.created_at - make_interval(days => coalesce(p_window, st.win)))
         order by case when p_model in ('last_paid_touch', 'last_touch') then tt.touched_at end desc nulls last, case when p_model in ('first_touch', 'first_paid_touch') then tt.touched_at end asc nulls last, tt.created_at desc, tt.id desc limit 1) x on true)
  select s2.id, s2.person_id, s2.oid, s2.sat, private.biz_sale_class(s2.id), private.biz_class_creditable(private.biz_sale_class(s2.id)), coalesce(s2.is_paid, false), s2.platform, s2.campaign_id, s2.adset_id, s2.ad_id,
         (s2.total_cents * 10000)::bigint,
         (coalesce((select sum(case p.kind when 'payment' then p.amount_cents when 'refund' then -p.amount_cents else 0 end) from public.receivables r join public.payments p on p.receivable_id = r.id where r.sale_id = s2.id), 0) * 10000)::bigint,
         (select si.product_id from public.sale_items si where si.sale_id = s2.id order by si.unit_price_cents desc limit 1), s2.unit_id
    from s2
   where (nullif(p_f ->> 'unit', '') is null or s2.unit_id = (p_f ->> 'unit')::uuid)
     and (nullif(p_f ->> 'campaign_id', '') is null or s2.campaign_id = (p_f ->> 'campaign_id')::uuid)
     and (nullif(p_f ->> 'adset_id', '') is null or s2.adset_id = (p_f ->> 'adset_id')::uuid)
     and (nullif(p_f ->> 'ad_id', '') is null or s2.ad_id = (p_f ->> 'ad_id')::uuid)
     and (nullif(p_f ->> 'platform', '') is null or s2.platform = p_f ->> 'platform')
     and (nullif(p_f ->> 'product_id', '') is null or exists (select 1 from public.sale_items si where si.sale_id = s2.id and si.product_id = (p_f ->> 'product_id')::uuid))
     and (nullif(p_f ->> 'customer_type', '') is null or (case when private.biz_sale_class(s2.id) = 'aquisicao' then 'novo' else 'retorno' end) = p_f ->> 'customer_type')
     and (private.biz_filter_bool(p_f, 'paid') is null or coalesce(s2.is_paid, false) = private.biz_filter_bool(p_f, 'paid'))
$$;
revoke all on function private.biz_sale_facts(uuid, date, date, text, int, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- gasto de mídia (micros) respeitando o filtro; NULO quando o filtro não se aplica à verba
create or replace function private.biz_media_spend(p_org uuid, p_from date, p_to date, p_f jsonb) returns table (spend_micros bigint, rows_n int, applicable boolean, scope text)
language sql stable security definer set search_path = '' as $$
  with b as (select coalesce((select currency from public.chat_billing_account where org_id = p_org), 'BRL') cur),
  na as (select (nullif(p_f ->> 'owner', '') is not null or nullif(p_f ->> 'channel', '') is not null or nullif(p_f ->> 'source', '') is not null or nullif(p_f ->> 'customer_type', '') is not null
                 or nullif(p_f ->> 'product_id', '') is not null or nullif(p_f ->> 'unit', '') is not null or coalesce(private.biz_filter_bool(p_f, 'paid') = false, false)) not_applicable),
  lvl as (select case when nullif(p_f ->> 'ad_id', '') is not null then 'ad' when nullif(p_f ->> 'adset_id', '') is not null then 'adset' end l)
  select case when na.not_applicable then null else coalesce(x.s, 0) end, coalesce(x.n, 0), not na.not_applicable,
         case when na.not_applicable then 'filtro não se aplica à verba de mídia' when lvl.l = 'ad' then 'anúncio' when lvl.l = 'adset' then 'conjunto' when nullif(p_f ->> 'campaign_id', '') is not null then 'campanha' else 'toda a conta' end
    from na cross join lvl cross join b
    left join lateral (
      select round(sum(d.spend) * 1000000)::bigint s, count(*)::int n from (
        select e.spend from public.mkt_entity_daily e join public.mkt_ad_accounts ac on ac.id = e.account_id
         where lvl.l is not null and e.org_id = p_org and e.level = lvl.l and e.day between p_from and p_to and e.currency = b.cur
           and (lvl.l <> 'ad' or e.ad_id = (p_f ->> 'ad_id')::uuid) and (lvl.l <> 'adset' or e.adset_id = (p_f ->> 'adset_id')::uuid) and (nullif(p_f ->> 'platform', '') is null or ac.platform = p_f ->> 'platform')
        union all
        select s.spend from public.mkt_spend_daily s join public.mkt_ad_accounts ac on ac.id = s.account_id
         where lvl.l is null and s.org_id = p_org and s.resolution = 'active' and s.day between p_from and p_to and s.currency = b.cur
           and (nullif(p_f ->> 'campaign_id', '') is null or s.campaign_id = (p_f ->> 'campaign_id')::uuid) and (nullif(p_f ->> 'platform', '') is null or ac.platform = p_f ->> 'platform')) d) x on true
$$;
revoke all on function private.biz_media_spend(uuid, date, date, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- um indicador (valor + metadados)
create or replace function private.biz_k(p_value numeric, p_unit text, p_formula text, p_source text, p_n numeric default null, p_min int default 5, p_state text default null, p_note text default null, p_basis text default 'evento')
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('value', p_value, 'unit', p_unit, 'formula', p_formula, 'source', p_source, 'basis', p_basis, 'n', p_n,
    'state', coalesce(p_state, case when p_value is null then 'sem_dados' when p_n is not null and p_n < p_min then 'amostra_pequena' else 'ok' end),
    'min_sample', p_min, 'note', p_note) $$;

-- ---------------------------------------------------------------- INDICADORES
create or replace function public.biz_kpis(p_from date, p_to date, p_model text default 'last_paid_touch', p_filters jsonb default '{}'::jsonb, p_window int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid := private.current_org(); m text := private.biz_model_ok(p_model); f jsonb := coalesce(p_filters, '{}'::jsonb); v_win int := p_window;
  leads int; conv int; qual int; sched int; att int; won int; lost int; cust int; ret int; sales_n int; media bigint; media_rows int; media_ok boolean; media_scope text; msg bigint; msg_unknown int; v_unfiltered boolean;
  rev_cp bigint; rev_rp bigint; rev_all bigint; paid_cust int; paid_leads int; paid_sales int; v_np text; q_set boolean; cac_media numeric; cac_mon numeric; costs_mon bigint; noshow int; att_all int;
  resp numeric; sched_h numeric; close_d numeric; ltv_real numeric; ltv_n int; months numeric; payback numeric; churn_den int; churn_n int; ltv_proj numeric; mrr_end bigint; contracts int; ren_n int; ren_den int;
begin
  if v_org is null or not private.mkt_admin() then raise exception 'apenas administradores' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 731 then raise exception 'período inválido'; end if;
  if p_window is not null and p_window not between 1 and 365 then raise exception 'janela inválida'; end if;
  v_unfiltered := not exists (select 1 from jsonb_object_keys(f) k where nullif(f ->> k, '') is not null);

  select count(*)::int, count(*) filter (where x.has_conv)::int, count(*) filter (where x.qualified_at is not null)::int, count(*) filter (where x.scheduled_at is not null)::int, count(*) filter (where x.attended_at is not null)::int,
         count(*) filter (where x.won)::int, count(*) filter (where x.lost)::int, count(*) filter (where x.customer_type = 'novo')::int, count(*) filter (where x.customer_type = 'retorno')::int,
         coalesce(sum(x.msg_micros), 0)::bigint, coalesce(sum(x.msg_unknown), 0)::int,
         percentile_cont(0.5) within group (order by extract(epoch from (x.responded_at - x.created_at)) / 3600) filter (where x.responded_at is not null),
         percentile_cont(0.5) within group (order by extract(epoch from (x.scheduled_at - x.created_at)) / 3600) filter (where x.scheduled_at is not null),
         percentile_cont(0.5) within group (order by extract(epoch from (x.scheduled_at - x.created_at)) / 86400) filter (where x.won and x.scheduled_at is not null),
         count(*) filter (where x.touch_paid)::int
    into leads, conv, qual, sched, att, won, lost, cust, ret, msg, msg_unknown, resp, sched_h, close_d, paid_leads from private.biz_opp_facts(v_org, p_from, p_to, m, v_win, f) x;
  q_set := coalesce(array_length((select qualified_stage_ids from public.mkt_settings where org_id = v_org), 1), 0) > 0;
  select spend_micros, rows_n, applicable, scope into media, media_rows, media_ok, media_scope from private.biz_media_spend(v_org, p_from, p_to, f);
  -- mensagens sem filtro: o total do HP Chat no período (inclui conversas de leads de outros períodos); com filtro: só as conversas dos leads filtrados
  if v_unfiltered then
    select coalesce(sum(amount_micros) filter (where category = 'mensagens'), 0), coalesce(sum(unknown_items) filter (where category = 'mensagens'), 0)::int into msg, msg_unknown from private.biz_cost_daily(v_org, p_from, p_to);
  end if;

  select count(distinct y.person_id) filter (where y.class = 'aquisicao')::int, count(*)::int, coalesce(sum(y.contracted_micros), 0)::bigint,
         coalesce(sum(y.contracted_micros) filter (where y.creditable and y.touch_paid), 0)::bigint, coalesce(sum(y.received_micros) filter (where y.creditable and y.touch_paid), 0)::bigint,
         count(distinct y.person_id) filter (where y.class = 'aquisicao' and y.touch_paid)::int, count(*) filter (where y.creditable and y.touch_paid)::int
    into cust, sales_n, rev_all, rev_cp, rev_rp, paid_cust, paid_sales from private.biz_sale_facts(v_org, p_from, p_to, m, v_win, f) y;
  select count(*) filter (where status = 'no_show')::int, count(*) filter (where status in ('attended', 'no_show'))::int into noshow, att_all from public.appointments
   where org_id = v_org and (lower(period) at time zone 'America/Sao_Paulo')::date between p_from and p_to and (nullif(f ->> 'unit', '') is null or unit_id = (f ->> 'unit')::uuid);

  -- sem NENHUM lead nem venda de origem paga, o retorno do anúncio não pode ser medido: o indicador fica "sem origem paga" (e não R$ 0 ou 0,00×, que acusariam anúncio sem resultado)
  v_np := case when paid_leads = 0 and paid_sales = 0 then 'sem_origem_paga' end;
  costs_mon := case when media is null then null else media + coalesce(msg, 0) end;
  -- CAC: com filtro de campanha/conjunto/anúncio usa os clientes de aquisição vindos de toque pago do filtro; sem filtro, todos os clientes novos do período
  cac_media := case when not media_ok or media is null then null when v_unfiltered then media::numeric / nullif(cust, 0) else media::numeric / nullif(paid_cust, 0) end;
  cac_mon := case when costs_mon is null then null when v_unfiltered then costs_mon::numeric / nullif(cust, 0) else costs_mon::numeric / nullif(paid_cust, 0) end;

  -- LTV realizado: recebido líquido, até hoje, de todas as vendas (inclui renovações e vendas adicionais) das pessoas adquiridas no período
  select count(distinct a.person_id)::int, coalesce(sum(case p.kind when 'payment' then p.amount_cents when 'refund' then -p.amount_cents else 0 end), 0)::numeric * 10000
    into ltv_n, ltv_real from (select distinct x.person_id from private.biz_sale_facts(v_org, p_from, p_to, m, v_win, f) x where x.class = 'aquisicao') a
    join public.sales s on s.person_id = a.person_id and s.org_id = v_org and s.status = 'confirmed' left join public.receivables r on r.sale_id = s.id left join public.payments p on p.receivable_id = r.id;
  ltv_real := case when ltv_n > 0 then ltv_real / ltv_n end;
  select coalesce(sum(m2.monthly_cents), 0)::bigint, count(*)::int into mrr_end, contracts from private.contract_state_at(p_to) m2 join public.recurring_contracts c on c.id = m2.contract_id where c.org_id = v_org and m2.status = 'active';
  select count(*)::int, count(*) filter (where m3.status = 'cancelled')::int into churn_den, churn_n from private.contract_state_at(p_to) m3 join public.recurring_contracts c on c.id = m3.contract_id where c.org_id = v_org;
  -- LTV projetado: só com base mínima (≥ 20 contratos, ≥ 3 meses de histórico e algum cancelamento); ARPU mensal ÷ taxa mensal de cancelamento
  select extract(epoch from (now() - min(ch.effective_on)::timestamptz)) / 2592000 into months from public.recurring_contract_changes ch join public.recurring_contracts c on c.id = ch.contract_id where c.org_id = v_org;
  ltv_proj := case when churn_den >= 20 and coalesce(months, 0) >= 3 and churn_n > 0 and contracts > 0 then ((mrr_end::numeric / contracts) * 10000) / ((churn_n::numeric / churn_den) / months) end;
  -- payback (meses): CAC com custos monitorados ÷ recebido líquido médio mensal por cliente adquirido (estimado)
  payback := case when cac_mon is not null and ltv_n >= 10 and ltv_real > 0 then cac_mon / (ltv_real / greatest(coalesce(months, 1), 1)) end;
  select count(distinct s.person_id)::int into ren_n from public.sales s where s.org_id = v_org and s.status = 'confirmed' and (coalesce(s.sold_at, s.created_at) at time zone 'America/Sao_Paulo')::date between p_from and p_to and private.biz_sale_class(s.id) = 'renovacao';
  select count(distinct cp.person_id)::int into ren_den from public.client_packages cp where cp.org_id = v_org and cp.valid_until between p_from and p_to;

  return jsonb_build_object('period', jsonb_build_object('from', p_from, 'to', p_to), 'model', m, 'window_days', coalesce(v_win, (select attribution_window_days from public.mkt_settings where org_id = v_org), 30),
    'filters', f, 'media_scope', media_scope, 'currency', 'BRL', 'note', 'Dinheiro em micros (1 real = 1.000.000).',
    'funil', jsonb_build_object(
      'leads', private.biz_k(leads, 'n', 'Oportunidades criadas no período (coorte)', 'opportunities', leads, 1, null, null, 'coorte'),
      'conversas', private.biz_k(conv, 'n', 'Leads com conversa de WhatsApp', 'crm_conversations', leads, 1, null, null, 'coorte'),
      'qualificados', private.biz_k(case when q_set then qual end, 'n', 'Leads que passaram por etapa “qualificado”', 'mkt_settings.qualified_stage_ids + opportunity_events', leads, 1, case when not q_set then 'nao_configurado' end, case when not q_set then 'Defina em Marketing quais etapas significam “qualificado”.' end, 'coorte'),
      'agendamentos', private.biz_k(sched, 'n', 'Leads com agendamento', 'appointments', leads, 1, null, null, 'coorte'),
      'comparecimentos', private.biz_k(att, 'n', 'Leads que compareceram', 'appointments (attended)', leads, 1, null, null, 'coorte'),
      'contratos', private.biz_k(won, 'n', 'Oportunidades ganhas', 'opportunities (won)', leads, 1, null, null, 'coorte'),
      'perdidas', private.biz_k(lost, 'n', 'Oportunidades perdidas', 'opportunities (lost)', leads, 1, null, null, 'coorte')),
    'custos', jsonb_build_object(
      'midia', private.biz_k(media, 'micros', 'Gasto em mídia no período (campanha/conjunto/anúncio conforme o filtro)', 'mkt_spend_daily / mkt_entity_daily', media_rows, 1, case when not media_ok then 'nao_aplicavel_ao_filtro' when media_rows = 0 then 'sem_dados' end,
        case when not media_ok then 'O filtro escolhido não se aplica à verba de mídia (a verba não é dividida por atendente, canal, produto ou tipo de paciente).' end),
      'mensagens', private.biz_k(msg, 'micros', 'Custo conhecido das mensagens do WhatsApp (desconhecidas são contadas à parte)', 'chat_message_cost', 1, 1, case when not exists (select 1 from public.chat_message_cost where org_id = v_org) then 'sem_dados' end,
        case when msg_unknown > 0 then msg_unknown || ' mensagem(ns) sem custo conhecido não entram na soma.' end),
      'monitorados', private.biz_k(costs_mon, 'micros', 'Mídia + mensagens (categorias monitoradas)', 'mídia + chat_message_cost', 1, 1, null, 'Parcial: IA e outros custos comerciais ainda não são monitorados.')),
    'custo_por_etapa', jsonb_build_object(
      'cpl', private.biz_k(case when media_ok and leads > 0 then media::numeric / leads end, 'micros', 'Mídia ÷ leads', 'mídia, oportunidades', leads, 5, case when not media_ok then 'nao_aplicavel_ao_filtro' end),
      'custo_por_conversa', private.biz_k(case when media_ok and conv > 0 then media::numeric / conv end, 'micros', 'Mídia ÷ leads com conversa', 'mídia, conversas', conv, 5, case when not media_ok then 'nao_aplicavel_ao_filtro' end),
      'custo_por_qualificado', private.biz_k(case when q_set and media_ok and qual > 0 then media::numeric / qual end, 'micros', 'Mídia ÷ leads qualificados', 'mídia, etapas', qual, 5, case when not q_set then 'nao_configurado' when not media_ok then 'nao_aplicavel_ao_filtro' end),
      'custo_por_agendamento', private.biz_k(case when media_ok and sched > 0 then media::numeric / sched end, 'micros', 'Mídia ÷ leads com agendamento', 'mídia, agenda', sched, 5, case when not media_ok then 'nao_aplicavel_ao_filtro' end),
      'custo_por_comparecimento', private.biz_k(case when media_ok and att > 0 then media::numeric / att end, 'micros', 'Mídia ÷ leads que compareceram', 'mídia, agenda', att, 5, case when not media_ok then 'nao_aplicavel_ao_filtro' end)),
    'aquisicao', jsonb_build_object(
      'clientes_novos', private.biz_k(cust, 'n', 'Pessoas com a 1ª compra (aquisição) no período', 'sales + biz_sale_class', cust, 1),
      'cac_midia', private.biz_k(cac_media, 'micros', case when v_unfiltered then 'Mídia ÷ clientes novos do período' else 'Mídia do filtro ÷ clientes novos vindos de toque pago do filtro' end, 'mídia, vendas', case when v_unfiltered then cust else paid_cust end, 5, case when not media_ok then 'nao_aplicavel_ao_filtro' end),
      'cac_monitorado', private.biz_k(cac_mon, 'micros', 'Mídia + mensagens ÷ clientes novos', 'mídia, chat_message_cost, vendas', case when v_unfiltered then cust else paid_cust end, 5, case when not media_ok then 'nao_aplicavel_ao_filtro' end, 'Parcial: IA e outros custos comerciais não monitorados.'),
      'cac_completo', private.biz_k(null, 'micros', 'Todos os custos comerciais ÷ clientes novos', 'todas as categorias de custo', null, 5, 'incompleto', 'Só é exibido quando TODAS as categorias de custo estiverem monitoradas (hoje: mídia e mensagens).')),
    'retorno', jsonb_build_object(
      'receita_contratada', private.biz_k(case when sales_n > 0 then rev_all end, 'micros', 'Vendas confirmadas no período', 'sales', sales_n, 1),
      'receita_creditavel_paga', private.biz_k(case when sales_n > 0 and v_np is null then rev_cp end, 'micros', 'Contratada creditável (aquisição, reativação, remarketing) com toque pago', 'sales + biz_sale_class + toques', sales_n, 1, v_np, coalesce(case when v_np is not null then 'Sem lead ou venda de origem paga identificada no período.' end, 'Renovações e vendas adicionais são receita da base e não entram.')),
      'receita_recebida_paga', private.biz_k(case when sales_n > 0 and v_np is null then rev_rp end, 'micros', 'Recebida líquida até hoje das vendas acima', 'payments', sales_n, 1, v_np, case when v_np is not null then 'Sem lead ou venda de origem paga identificada no período.' end),
      'roas_contratado', private.biz_k(case when media_ok and media > 0 and sales_n > 0 and v_np is null then rev_cp::numeric / media end, 'x', 'Receita contratada creditável com toque pago ÷ investimento em MÍDIA', 'sales, mídia', sales_n, 5, coalesce(v_np, case when not media_ok then 'nao_aplicavel_ao_filtro' end), 'Denominador: somente mídia.'),
      'roas_recebido', private.biz_k(case when media_ok and media > 0 and sales_n > 0 and v_np is null then rev_rp::numeric / media end, 'x', 'Receita recebida líquida creditável com toque pago ÷ investimento em MÍDIA', 'payments, mídia', sales_n, 5, coalesce(v_np, case when not media_ok then 'nao_aplicavel_ao_filtro' end), 'Denominador: somente mídia.'),
      'receita_sobre_custos_monitorados', private.biz_k(case when costs_mon > 0 and sales_n > 0 and v_np is null then rev_rp::numeric / costs_mon end, 'x', 'Receita recebida líquida creditável com toque pago ÷ (mídia + mensagens)', 'payments, mídia, chat_message_cost', sales_n, 5, coalesce(v_np, case when not media_ok then 'nao_aplicavel_ao_filtro' end), 'Indicador SEPARADO do ROAS: o denominador inclui custos de mensagens.'),
      'roi', private.biz_k(case when costs_mon > 0 and sales_n > 0 and v_np is null then (rev_rp - costs_mon)::numeric / costs_mon end, 'razão', '(Recebida líquida creditável com toque pago − custos monitorados) ÷ custos monitorados', 'payments, mídia, chat_message_cost', sales_n, 5, coalesce(v_np, case when not media_ok then 'nao_aplicavel_ao_filtro' end), 'Parcial: IA e outros custos não monitorados.'),
      'ticket_medio', private.biz_k(case when sales_n > 0 then rev_all::numeric / sales_n end, 'micros', 'Contratada ÷ número de vendas', 'sales', sales_n, 5),
      'ltv_realizado', private.biz_k(ltv_real, 'micros', 'Recebido líquido até hoje de TODAS as vendas das pessoas adquiridas no período ÷ número de pessoas', 'sales, payments', ltv_n, 10, null, 'Inclui renovações e vendas adicionais (receita da base). Cresce com o tempo.'),
      'ltv_projetado', private.biz_k(ltv_proj, 'micros', 'MRR médio por contrato ÷ taxa mensal de cancelamento', 'recurring_contracts', churn_den, 20, case when ltv_proj is null then 'dados_insuficientes' end, 'Exige ≥ 20 contratos, ≥ 3 meses de histórico e ao menos um cancelamento.'),
      'ltv_cac', private.biz_k(case when ltv_real is not null and cac_mon > 0 then ltv_real / cac_mon end, 'x', 'LTV realizado ÷ CAC monitorado', 'ltv, cac', ltv_n, 10, null, 'Parcial: CAC monitorado não inclui IA e outros custos.'),
      'payback_meses', private.biz_k(payback, 'meses', 'CAC monitorado ÷ recebido líquido médio mensal por cliente adquirido', 'cac, payments', ltv_n, 10, null, 'Estimativa.')),
    'conversao', jsonb_build_object(
      'lead_para_contrato', private.biz_k(case when leads > 0 then round(won::numeric / leads, 4) end, 'razão', 'Contratos ÷ leads (coorte)', 'opportunities', leads, 20, null, null, 'coorte'),
      'lead_para_agendamento', private.biz_k(case when leads > 0 then round(sched::numeric / leads, 4) end, 'razão', 'Agendamentos ÷ leads (coorte)', 'appointments', leads, 20, null, null, 'coorte'),
      'agendamento_para_comparecimento', private.biz_k(case when sched > 0 then round(att::numeric / sched, 4) end, 'razão', 'Comparecimentos ÷ agendamentos (coorte)', 'appointments', sched, 20, null, null, 'coorte'),
      'no_show', private.biz_k(case when att_all > 0 then round(noshow::numeric / att_all, 4) end, 'razão', 'Faltas ÷ (comparecimentos + faltas) no período', 'appointments', att_all, 20),
      'renovacao', private.biz_k(case when ren_den > 0 then round(ren_n::numeric / ren_den, 4) end, 'razão', 'Pessoas com venda de renovação ÷ pessoas cujo pacote terminou no período', 'sales, client_packages', ren_den, 10, null, 'Estimativa: o fim do pacote é o gatilho da renovação.')),
    'atendimento', jsonb_build_object(
      'primeira_resposta_horas', private.biz_k(round(resp::numeric, 2), 'horas', 'Mediana do tempo até a primeira resposta', 'opportunities', leads, 10, null, null, 'coorte'),
      'tempo_ate_agendar_horas', private.biz_k(round(sched_h::numeric, 2), 'horas', 'Mediana do tempo até o primeiro agendamento', 'appointments', sched, 10, null, null, 'coorte'),
      'tempo_ate_fechar_dias', private.biz_k(round(close_d::numeric, 2), 'dias', 'Mediana do tempo do lead até o agendamento, entre os contratos', 'appointments, opportunities', won, 10, null, null, 'coorte')));
end $$;
revoke all on function public.biz_kpis(date, date, text, jsonb, int) from public, anon;
grant execute on function public.biz_kpis(date, date, text, jsonb, int) to authenticated;
