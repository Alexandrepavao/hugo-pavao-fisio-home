-- HP Group Hub — 240 HP Oportunidades: aluno da Academy também pelo acesso POR PRODUTO (`academy_access`, migration 190).
-- A Academy passou a liberar cursos por produto além da matrícula por curso; sem isto, quem comprasse um produto era tratado como "sem matrícula".
-- "Aluno da Academy" = matrícula vigente em curso publicado OU produto ativo (não revogado, não suspenso, dentro da validade). Nada mais muda:
-- a habilitação profissional aprovada continua obrigatória para comprar e adquirir.

create or replace function private.mkt_eligibility(p_person uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.marketplace_enablements; s public.marketplace_settings; v_org uuid; v_partner boolean; v_enrolled boolean; v_enrolled_ever boolean; v_reasons text[] := '{}'; v_ok boolean;
begin
  select org_id into v_org from public.people where id = p_person;
  select * into s from public.marketplace_settings where org_id = v_org;
  select * into e from public.marketplace_enablements where org_id = v_org and person_id = p_person;
  v_partner := exists (select 1 from public.partner_profiles pp where pp.person_id = p_person and pp.status = 'active');
  v_enrolled := exists (select 1 from public.entitlements en join public.courses c on c.id = en.course_id and c.status = 'published'
                         where en.person_id = p_person and en.revoked_at is null and en.valid_from <= now() and (en.valid_until is null or en.valid_until > now()))
    or exists (select 1 from public.academy_access a where a.person_id = p_person and a.revoked_at is null and a.suspended_at is null and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now()));
  v_enrolled_ever := exists (select 1 from public.entitlements en where en.person_id = p_person) or exists (select 1 from public.academy_access a where a.person_id = p_person);
  if s.org_id is null or not s.module_enabled then v_reasons := array_append(v_reasons, 'module_disabled'::text); end if;
  if e.id is null then v_reasons := array_append(v_reasons, 'no_enablement'::text);
  elsif e.status in ('draft', 'submitted') then v_reasons := array_append(v_reasons, 'enablement_pending'::text);
  elsif e.status = 'rejected' then v_reasons := array_append(v_reasons, 'enablement_rejected'::text);
  elsif e.status = 'suspended' then v_reasons := array_append(v_reasons, 'suspended'::text); end if;
  if e.acquisition_blocked then v_reasons := array_append(v_reasons, 'acquisition_blocked'::text); end if;
  if not (v_partner or v_enrolled) then v_reasons := array_append(v_reasons, 'no_partnership_or_enrollment'::text); end if;
  v_ok := coalesce(array_length(v_reasons, 1), 0) = 0;
  return jsonb_build_object('person_id', p_person, 'org_id', v_org, 'partner_active', v_partner, 'enrollment_active', v_enrolled, 'enrolled_ever', v_enrolled_ever,
    'enablement_id', e.id, 'enablement_status', coalesce(e.status, 'none'), 'can_buy_credits', v_ok, 'can_acquire', v_ok, 'reasons', to_jsonb(v_reasons),
    'academy_benefit', false);                                    -- benefício educacional: estrutura existe, desligada
end $$;
revoke all on function private.mkt_eligibility(uuid) from public, anon, authenticated;

-- indicadores: participação conta o aluno pelas duas formas de acesso (única mudança na função)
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
                  (exists (select 1 from public.entitlements en where en.person_id = pu.buyer_person_id) or exists (select 1 from public.academy_access a where a.person_id = pu.buyer_person_id)) is_a
             from public.opportunity_purchases pu join public.marketplace_opportunities o on o.id = pu.opportunity_id
            where pu.org_id = v_org and pu.created_at >= t0 and pu.created_at < t1 and pu.is_sandbox = v_sb and (v_sb or not o.is_demo) group by pu.buyer_person_id) b));
  return r;
end $$;
revoke all on function public.mkt_kpis_admin(date, date, text) from public, anon;
grant execute on function public.mkt_kpis_admin(date, date, text) to authenticated;
