-- HP Group Hub — 165 HP Oportunidades: indicadores com SÉRIE no tempo, FUNIS e pontos de atenção (somente leitura; nada grava).
-- Mesmas regras da 163: modo 'real' (padrão) × 'sandbox'; sem base → NULL; numerador/denominador explícitos; período por data de BRT; parceiro+aluno contam uma vez.
-- Série: um ponto por dia/semana/mês dentro do período (primeiro e último pontos recortados no período). "Zero" em um ponto = nenhum evento naquele intervalo.

create or replace function private.mkt_bucket_step(p_bucket text) returns interval language sql immutable set search_path = '' as $$
  select case p_bucket when 'day' then interval '1 day' when 'week' then interval '1 week' when 'month' then interval '1 month' else null end
$$;
revoke all on function private.mkt_bucket_step(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- administração: série
create or replace function public.mkt_kpis_series(p_from date, p_to date, p_mode text default 'real', p_bucket text default 'week') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); t0 timestamptz; t1 timestamptz; v_sb boolean := (p_mode = 'sandbox'); v_step interval := private.mkt_bucket_step(p_bucket);
begin
  if p_mode not in ('real', 'sandbox') or v_step is null then raise exception 'parâmetro inválido'; end if;
  select * into t0, t1 from private.mkt_period(p_from, p_to);
  return coalesce((
    select jsonb_agg(jsonb_build_object('bucket', x.b::date, 'from', x.lo, 'revenue_cents', rv.v, 'orders', rv.n, 'credits_issued', iss.v, 'credits_consumed', con.v, 'acquisitions', ac.v) order by x.b)
    from (select b, greatest((b at time zone 'America/Sao_Paulo'), t0) lo, least(((b + v_step) at time zone 'America/Sao_Paulo'), t1) hi
            from generate_series(date_trunc(p_bucket, p_from::timestamp), p_to::timestamp, v_step) b) x
    cross join lateral (select coalesce(sum(amount_cents), 0)::bigint v, count(*)::int n from public.credit_payment_orders where org_id = v_org and status in ('paid', 'refunded', 'chargeback') and paid_at >= x.lo and paid_at < x.hi and is_sandbox = v_sb) rv
    cross join lateral (select coalesce(sum(credits) filter (where entry_type in ('recharge', 'promo_grant', 'adjustment_credit')), 0)::bigint v from public.credit_ledger where org_id = v_org and created_at >= x.lo and created_at < x.hi and is_sandbox = v_sb) iss
    cross join lateral (select coalesce(-sum(credits) filter (where entry_type = 'consumption'), 0)::bigint v from public.credit_ledger where org_id = v_org and created_at >= x.lo and created_at < x.hi and is_sandbox = v_sb) con
    cross join lateral (select count(*)::int v from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id where pu.org_id = v_org and pu.created_at >= x.lo and pu.created_at < x.hi and pu.is_sandbox = v_sb and (v_sb or not o.is_demo)) ac
  ), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- administração: funis e aproveitamento
create or replace function public.mkt_kpis_funnel(p_from date, p_to date, p_mode text default 'real') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); t0 timestamptz; t1 timestamptz; v_sb boolean := (p_mode = 'sandbox');
  n_sub int; n_app int; n_rech int; n_acq int; n_pub int; n_pub_buy int; n_exh int; v_bsum bigint; v_msum bigint; v_orders int; v_rev bigint; v_iss bigint; v_con bigint; n_eval int; n_conv int; n_buy_all int;
begin
  if p_mode not in ('real', 'sandbox') then raise exception 'modo inválido'; end if;
  select * into t0, t1 from private.mkt_period(p_from, p_to);
  select count(*) filter (where submitted_at >= t0 and submitted_at < t1), count(*) filter (where decided_at >= t0 and decided_at < t1 and status in ('approved', 'suspended')) into n_sub, n_app from public.marketplace_enablements where org_id = v_org;
  select count(distinct person_id), count(*), coalesce(sum(amount_cents), 0) into n_rech, v_orders, v_rev from public.credit_payment_orders where org_id = v_org and status in ('paid', 'refunded', 'chargeback') and paid_at >= t0 and paid_at < t1 and is_sandbox = v_sb;
  select count(distinct pu.buyer_person_id) into n_acq from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id
   where pu.org_id = v_org and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo);
  select count(*), count(*) filter (where exists (select 1 from public.opportunity_purchases pu where pu.opportunity_id = o.id and pu.status = 'completed' and pu.is_sandbox = v_sb)),
         count(*) filter (where o.status = 'exhausted' or o.buyers_count >= o.max_buyers), coalesce(sum(o.buyers_count), 0), coalesce(sum(o.max_buyers), 0)
    into n_pub, n_pub_buy, n_exh, v_bsum, v_msum from public.marketplace_opportunities o where o.org_id = v_org and o.published_at >= t0 and o.published_at < t1 and (v_sb or not o.is_demo);
  select coalesce(sum(credits) filter (where entry_type in ('recharge', 'promo_grant', 'adjustment_credit')), 0), coalesce(-sum(credits) filter (where entry_type = 'consumption'), 0) into v_iss, v_con
    from public.credit_ledger where org_id = v_org and created_at >= t0 and created_at < t1 and is_sandbox = v_sb;
  select count(*) filter (where exists (select 1 from public.marketplace_deal_events e where e.deal_id = d.id and e.kind = 'stage_changed' and e.to_stage_key in ('eval_scheduled', 'eval_done', 'proposal', 'converted'))),
         count(*) filter (where s.kind = 'won'), count(*) into n_eval, n_conv, n_buy_all
    from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id join public.marketplace_deals d on d.purchase_id = pu.id join public.marketplace_deal_stages s on s.id = d.stage_id
   where pu.org_id = v_org and pu.status = 'completed' and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo);
  return jsonb_build_object('mode', p_mode, 'from', p_from, 'to', p_to,
    'buyer_funnel', jsonb_build_array(
      jsonb_build_object('key', 'submitted', 'label', 'Cadastros enviados', 'count', n_sub),
      jsonb_build_object('key', 'approved', 'label', 'Habilitações aprovadas', 'count', n_app),
      jsonb_build_object('key', 'recharged', 'label', 'Compradores que recarregaram', 'count', n_rech),
      jsonb_build_object('key', 'acquired', 'label', 'Compradores que adquiriram contato', 'count', n_acq)),
    'buyer_funnel_note', 'Cada etapa conta pessoas distintas que chegaram nela DENTRO do período (não é uma coorte única).',
    'opportunity_funnel', jsonb_build_array(
      jsonb_build_object('key', 'published', 'label', 'Publicadas', 'count', n_pub),
      jsonb_build_object('key', 'acquired', 'label', 'Com ao menos 1 aquisição', 'count', n_pub_buy),
      jsonb_build_object('key', 'exhausted', 'label', 'Esgotadas (limite de parceiros)', 'count', n_exh)),
    'occupancy', jsonb_build_object('numerator', v_bsum, 'denominator', v_msum, 'value', private.mkt_ratio(v_bsum, v_msum), 'basis', 'vagas preenchidas ÷ vagas oferecidas, nas oportunidades publicadas no período'),
    'credit_utilization', jsonb_build_object('numerator', v_con, 'denominator', v_iss, 'value', private.mkt_ratio(v_con, v_iss), 'basis', 'créditos consumidos ÷ créditos emitidos no período'),
    'average_recharge', jsonb_build_object('numerator_cents', v_rev, 'denominator', v_orders, 'value_cents', private.mkt_ratio(v_rev, v_orders), 'basis', 'receita recebida ÷ pedidos pagos no período'),
    'conversion', jsonb_build_object('acquired', n_buy_all, 'evaluations', n_eval, 'converted', n_conv, 'evaluation_rate', private.mkt_ratio(n_eval, n_buy_all), 'conversion_rate', private.mkt_ratio(n_conv, n_buy_all)));
end $$;

-- ---------------------------------------------------------------- parceiro: série, funil do CRM e pontos de atenção (só o PRÓPRIO comprador)
create or replace function public.mkt_kpis_partner_series(p_from date, p_to date, p_mode text default 'real', p_bucket text default 'week') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); t0 timestamptz; t1 timestamptz; v_sb boolean := (p_mode = 'sandbox'); v_step interval := private.mkt_bucket_step(p_bucket);
begin
  if p_mode not in ('real', 'sandbox') or v_step is null then raise exception 'parâmetro inválido'; end if;
  select * into t0, t1 from private.mkt_period(p_from, p_to);
  return coalesce((
    select jsonb_agg(jsonb_build_object('bucket', x.b::date, 'acquisitions', ac.v, 'credits_consumed', con.v, 'credits_recharged', rc.v) order by x.b)
    from (select b, greatest((b at time zone 'America/Sao_Paulo'), t0) lo, least(((b + v_step) at time zone 'America/Sao_Paulo'), t1) hi
            from generate_series(date_trunc(p_bucket, p_from::timestamp), p_to::timestamp, v_step) b) x
    cross join lateral (select count(*)::int v from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id where pu.org_id = v_org and pu.buyer_person_id = v_p and pu.status = 'completed' and pu.created_at >= x.lo and pu.created_at < x.hi and pu.is_sandbox = v_sb and (v_sb or not o.is_demo)) ac
    cross join lateral (select coalesce(-sum(credits) filter (where entry_type = 'consumption'), 0)::bigint v from public.credit_ledger where org_id = v_org and person_id = v_p and created_at >= x.lo and created_at < x.hi and is_sandbox = v_sb) con
    cross join lateral (select coalesce(sum(credits) filter (where entry_type = 'recharge'), 0)::bigint v from public.credit_ledger where org_id = v_org and person_id = v_p and created_at >= x.lo and created_at < x.hi and is_sandbox = v_sb) rc
  ), '[]'::jsonb);
end $$;

create or replace function public.mkt_kpis_partner_overview(p_from date, p_to date, p_mode text default 'real') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); t0 timestamptz; t1 timestamptz; v_sb boolean := (p_mode = 'sandbox'); v_overdue int; v_stalled int; v_reviews int; v_pending int; v_funnel jsonb; v_next jsonb;
begin
  if p_mode not in ('real', 'sandbox') then raise exception 'modo inválido'; end if;
  select * into t0, t1 from private.mkt_period(p_from, p_to);
  -- atenção: situação de HOJE (não depende do período), só itens abertos e com acesso ativo
  select count(*) filter (where d.next_task_due_at is not null and d.next_task_due_at < now()), count(*) filter (where d.stage_changed_at < now() - interval '7 days')
    into v_overdue, v_stalled from public.marketplace_deals d join public.marketplace_deal_stages s on s.id = d.stage_id join public.opportunity_purchases pu on pu.id = d.purchase_id
   where d.org_id = v_org and d.buyer_person_id = v_p and s.kind = 'open' and pu.status = 'completed';
  select count(*) into v_reviews from public.opportunity_review_requests where org_id = v_org and buyer_person_id = v_p and status = 'open';
  select count(*) into v_pending from public.credit_payment_orders where org_id = v_org and person_id = v_p and status = 'pending' and expires_at > now();
  select (select jsonb_build_object('deal_id', d.id, 'title', d.title, 'task', d.next_task_title, 'due', d.next_task_due_at) from public.marketplace_deals d join public.marketplace_deal_stages s on s.id = d.stage_id
           where d.org_id = v_org and d.buyer_person_id = v_p and s.kind = 'open' and d.next_task_due_at is not null order by d.next_task_due_at limit 1) into v_next;
  -- funil do CRM (coorte: aquisições do período): "chegou a" cada etapa = maior posição já alcançada (perdido não conta como avanço)
  with c as (
    select d.id, greatest(1, coalesce((select max(s2.position) from public.marketplace_deal_events e join public.marketplace_deal_stages s2 on s2.org_id = v_org and s2.key = e.to_stage_key
                                         where e.deal_id = d.id and e.kind in ('created', 'stage_changed') and s2.kind <> 'lost'), 1)) as maxpos
      from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id join public.marketplace_deals d on d.purchase_id = pu.id
     where pu.org_id = v_org and pu.buyer_person_id = v_p and pu.status = 'completed' and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo))
  select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'label', s.name, 'position', s.position, 'count', (select count(*) from c where c.maxpos >= s.position)) order by s.position), '[]'::jsonb) into v_funnel
    from public.marketplace_deal_stages s where s.org_id = v_org and s.kind <> 'lost' and s.active;
  return jsonb_build_object('mode', p_mode, 'from', p_from, 'to', p_to, 'funnel', v_funnel, 'funnel_note', 'Contatos do período que já chegaram a cada etapa (um contato que avançou conta nas etapas anteriores).',
    'attention', jsonb_build_object('tasks_overdue', v_overdue, 'stalled_7d', v_stalled, 'reviews_open', v_reviews, 'orders_pending', v_pending, 'next_task', v_next));
end $$;

revoke all on function public.mkt_kpis_series(date, date, text, text), public.mkt_kpis_funnel(date, date, text), public.mkt_kpis_partner_series(date, date, text, text), public.mkt_kpis_partner_overview(date, date, text) from public, anon;
grant execute on function public.mkt_kpis_series(date, date, text, text), public.mkt_kpis_funnel(date, date, text), public.mkt_kpis_partner_series(date, date, text, text), public.mkt_kpis_partner_overview(date, date, text) to authenticated;
