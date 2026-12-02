-- HP Group Hub — 164 HP Oportunidades: leitura do EXTRATO e dos PEDIDOS do próprio comprador (por função, restrita à própria carteira — a gestão também é compradora às vezes e não deve ver o de todos aqui).
create or replace function public.mkt_my_ledger(p_limit int default 200) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org();
begin
  return coalesce((select jsonb_agg(x order by x.id desc) from (
    select l.id, l.created_at, l.entry_type, l.credits, l.balance_after, l.reason, l.order_id, l.purchase_id, l.review_id, l.is_sandbox, l.value_cents,
           o.package_name, o.amount_cents as order_amount_cents, o.status as order_status,
           case when pu.id is not null then mo.area || ' · ' || mo.city || '/' || mo.state end as opportunity_label, pu.status as purchase_status
      from public.credit_ledger l
      left join public.credit_payment_orders o on o.id = l.order_id
      left join public.opportunity_purchases pu on pu.id = l.purchase_id
      left join public.marketplace_opportunities mo on mo.id = pu.opportunity_id
     where l.org_id = v_org and l.person_id = v_p order by l.id desc limit greatest(1, least(p_limit, 500))) x), '[]'::jsonb);
end $$;
create or replace function public.mkt_my_orders() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_p uuid := private.mkt_me(); v_org uuid := private.current_org();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'created_at', o.created_at, 'status', o.status, 'package_name', o.package_name, 'credits', o.credits, 'bonus_credits', o.bonus_credits,
      'amount_cents', o.amount_cents, 'expires_at', o.expires_at, 'paid_at', o.paid_at, 'is_sandbox', o.is_sandbox, 'expired', o.status = 'pending' and o.expires_at <= now()) order by o.created_at desc)
    from (select * from public.credit_payment_orders where org_id = v_org and person_id = v_p order by created_at desc limit 100) o), '[]'::jsonb);
end $$;
revoke all on function public.mkt_my_ledger(int), public.mkt_my_orders() from public, anon;
grant execute on function public.mkt_my_ledger(int), public.mkt_my_orders() to authenticated;
