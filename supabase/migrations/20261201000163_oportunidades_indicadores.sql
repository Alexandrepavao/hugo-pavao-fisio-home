-- HP Group Hub — 163 HP Oportunidades (4/4): indicadores do parceiro e da administração.
-- Regras (valem para os dois):
--   · cada indicador devolve numerador, denominador, período e origem; sem denominador o valor é NULL ("sem dados"), nunca zero inventado;
--   · MODO: 'real' (padrão) lê só o que veio de pagamento real e oportunidade não-demonstração; 'sandbox' lê só simulações. Simulação NUNCA alimenta o modo real;
--   · período = [de, até] por data de BRT; os resultados comerciais usam COORTE: aquisições do período e o que aconteceu com elas até agora;
--   · quem é parceiro E aluno conta UMA vez (classificação por pessoa, não por papel);
--   · receita RECEBIDA (pedidos pagos), créditos DISPONÍVEIS (saldo em circulação = passivo da HP com os compradores) e consumo (base provável de reconhecimento — regra contábil a validar) são medidas separadas.

create or replace function private.mkt_period(p_from date, p_to date, out t0 timestamptz, out t1 timestamptz) language plpgsql immutable set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then raise exception 'período inválido'; end if;
  t0 := (p_from::timestamp at time zone 'America/Sao_Paulo'); t1 := ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo');
end $$;
create or replace function private.mkt_ratio(n numeric, d numeric) returns numeric language sql immutable set search_path = '' as $$ select case when d is null or d = 0 then null else round(n / d, 4) end $$;

create or replace function public.mkt_kpis_partner(p_from date, p_to date, p_mode text default 'real') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org(); t0 timestamptz; t1 timestamptz; v_sb boolean := (p_mode = 'sandbox'); w public.credit_wallets;
  n_acq int; cr_net bigint; cr_refunded bigint; cents_net bigint; n_eval int; n_conv int; n_ref int;
begin
  if p_mode not in ('real', 'sandbox') then raise exception 'modo inválido'; end if;
  select * into t0, t1 from private.mkt_period(p_from, p_to);
  select * into w from public.credit_wallets where org_id = v_org and person_id = v_p;
  with c as (select pu.*, d.id as deal_id, s.kind as stage_kind from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id
              left join public.marketplace_deals d on d.purchase_id = pu.id left join public.marketplace_deal_stages s on s.id = d.stage_id
             where pu.org_id = v_org and pu.buyer_person_id = v_p and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo))
  select count(*) filter (where status = 'completed'), coalesce(sum(credits_charged) filter (where status = 'completed'), 0), coalesce(sum(credits_charged) filter (where status = 'refunded'), 0),
         coalesce(sum(credits_charged * credit_value_cents) filter (where status = 'completed'), 0),
         count(*) filter (where status = 'completed' and exists (select 1 from public.marketplace_deal_events e where e.deal_id = c.deal_id and e.kind = 'stage_changed' and e.to_stage_key in ('eval_scheduled', 'eval_done', 'proposal', 'converted'))),
         count(*) filter (where status = 'completed' and stage_kind = 'won'), count(*) filter (where status = 'refunded')
    into n_acq, cr_net, cr_refunded, cents_net, n_eval, n_conv, n_ref from c;
  return jsonb_build_object('mode', p_mode, 'from', p_from, 'to', p_to, 'basis', 'coorte: aquisições do período e seu andamento até agora',
    'credits_available', case when w.id is null then null else w.balance_credits - w.reserved_credits end,
    'contacts_acquired', n_acq, 'credits_consumed', cr_net, 'credits_refunded', cr_refunded, 'reviews_refunded', n_ref,
    'evaluations_scheduled', n_eval, 'conversions', n_conv,
    'conversion_rate', jsonb_build_object('numerator', n_conv, 'denominator', n_acq, 'value', private.mkt_ratio(n_conv, n_acq)),
    'cost_per_evaluation', jsonb_build_object('numerator_credits', cr_net, 'denominator', n_eval, 'value_credits', private.mkt_ratio(cr_net, n_eval), 'value_cents', private.mkt_ratio(cents_net, n_eval)),
    'cost_per_conversion', jsonb_build_object('numerator_credits', cr_net, 'denominator', n_conv, 'value_credits', private.mkt_ratio(cr_net, n_conv), 'value_cents', private.mkt_ratio(cents_net, n_conv)),
    'has_data', n_acq + n_ref > 0);
end $$;

create or replace function public.mkt_kpis_admin(p_from date, p_to date, p_mode text default 'real') returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.mkt_require_admin(); t0 timestamptz; t1 timestamptz; v_sb boolean := (p_mode = 'sandbox'); r jsonb;
  v_sales bigint; v_sales_n int; v_reversed bigint; v_issued bigint; v_cons bigint; v_cons_cents bigint; v_refund_cr bigint; v_circ bigint; v_circ_cents bigint; v_pub int; v_acq int; v_ttf numeric; v_rev int; v_rev_ok int; v_gen numeric;
begin
  if p_mode not in ('real', 'sandbox') then raise exception 'modo inválido'; end if;
  select * into t0, t1 from private.mkt_period(p_from, p_to);
  select coalesce(sum(amount_cents) filter (where status in ('paid', 'refunded', 'chargeback')), 0), count(*) filter (where status in ('paid', 'refunded', 'chargeback')), coalesce(sum(amount_cents) filter (where status in ('refunded', 'chargeback')), 0)
    into v_sales, v_sales_n, v_reversed from public.credit_payment_orders where org_id = v_org and paid_at >= t0 and paid_at < t1 and is_sandbox = v_sb;
  select coalesce(sum(credits) filter (where entry_type in ('recharge', 'promo_grant', 'adjustment_credit')), 0), coalesce(-sum(credits) filter (where entry_type = 'consumption'), 0), coalesce(-sum(value_cents * sign(credits)) filter (where entry_type = 'consumption'), 0),
         coalesce(sum(credits) filter (where entry_type = 'opportunity_refund'), 0)
    into v_issued, v_cons, v_cons_cents, v_refund_cr from public.credit_ledger where org_id = v_org and created_at >= t0 and created_at < t1 and is_sandbox = v_sb;
  select coalesce(sum(credits), 0), coalesce(sum(coalesce(value_cents, 0) * sign(credits)), 0) into v_circ, v_circ_cents from public.credit_ledger where org_id = v_org and is_sandbox = v_sb;
  select count(*) into v_pub from public.marketplace_opportunities o where o.org_id = v_org and o.published_at >= t0 and o.published_at < t1 and (v_sb or not o.is_demo);
  select count(*), avg(extract(epoch from (pu.created_at - o.published_at)) / 3600) into v_acq, v_ttf from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id
   where pu.org_id = v_org and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo) and pu.status in ('completed', 'refunded');
  select avg(first_h) into v_ttf from (select min(extract(epoch from (pu.created_at - o.published_at)) / 3600) first_h from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id
    where o.org_id = v_org and o.published_at >= t0 and o.published_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo) group by o.id) x;
  select count(*), count(*) filter (where rr.status = 'approved') into v_rev, v_rev_ok from public.opportunity_review_requests rr join public.opportunity_purchases pu on pu.id = rr.purchase_id
   where rr.org_id = v_org and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb;
  r := jsonb_build_object('mode', p_mode, 'from', p_from, 'to', p_to,
    'revenue_received', jsonb_build_object('cents', v_sales, 'orders', v_sales_n, 'reversed_cents', v_reversed, 'note', 'pagamentos confirmados de recarga no período (não é reconhecimento contábil)'),
    'credits_issued', v_issued, 'credits_consumed', v_cons, 'credits_refunded', v_refund_cr, 'consumed_value_cents', v_cons_cents,
    'credits_in_circulation', jsonb_build_object('credits', v_circ, 'value_cents', v_circ_cents, 'note', 'saldo dos compradores hoje: obrigação com os compradores, ainda não consumido'),
    'opportunities_published', v_pub, 'opportunities_acquired', v_acq,
    'hours_to_first_unlock', jsonb_build_object('value', case when v_ttf is null then null else round(v_ttf::numeric, 1) end, 'basis', 'média, nas oportunidades publicadas no período que já tiveram a 1ª aquisição'),
    'review_rate', jsonb_build_object('numerator', v_rev, 'denominator', v_acq, 'value', private.mkt_ratio(v_rev, v_acq)),
    'refund_rate', jsonb_build_object('numerator', v_rev_ok, 'denominator', v_acq, 'value', private.mkt_ratio(v_rev_ok, v_acq)),
    'capture_cost_and_margin', jsonb_build_object('value', null, 'reason', 'custo de captação não é registrado: margem só quando houver dado completo'),
    'has_data', v_sales_n + v_acq + v_pub > 0 or v_issued <> 0);
  -- conversão por origem (coorte de aquisições do período)
  r := r || jsonb_build_object('conversion_by_origin', coalesce((select jsonb_agg(jsonb_build_object('origin', origin, 'acquired', acq, 'converted', conv, 'rate', private.mkt_ratio(conv, acq)) order by origin)
     from (select o.origin, count(*) filter (where pu.status = 'completed') acq, count(*) filter (where s.kind = 'won' and pu.status = 'completed') conv
             from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id left join public.marketplace_deals d on d.purchase_id = pu.id left join public.marketplace_deal_stages s on s.id = d.stage_id
            where pu.org_id = v_org and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo) group by o.origin) x), '[]'::jsonb));
  -- participação de parceiros e alunos (cada comprador conta UMA vez)
  r := r || jsonb_build_object('buyers_participation', (select jsonb_build_object('partners_only', count(*) filter (where is_p and not is_a), 'academy_only', count(*) filter (where is_a and not is_p), 'both', count(*) filter (where is_a and is_p), 'neither', count(*) filter (where not is_a and not is_p), 'distinct_buyers', count(*))
     from (select pu.buyer_person_id, exists (select 1 from public.partner_profiles pp where pp.person_id = pu.buyer_person_id and pp.status = 'active') is_p,
                  exists (select 1 from public.entitlements en where en.person_id = pu.buyer_person_id) is_a
             from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id
            where pu.org_id = v_org and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo) group by pu.buyer_person_id) b));
  return r;
end $$;
revoke all on function private.mkt_period(date, date), private.mkt_ratio(numeric, numeric) from public, anon, authenticated;
revoke all on function public.mkt_kpis_partner(date, date, text), public.mkt_kpis_admin(date, date, text) from public, anon;
grant execute on function public.mkt_kpis_partner(date, date, text), public.mkt_kpis_admin(date, date, text) to authenticated;
