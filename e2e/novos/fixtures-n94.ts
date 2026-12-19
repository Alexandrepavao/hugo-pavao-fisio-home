// Dados FICTÍCIOS (marcados "Demo N94") para a homologação visual da Central de Inteligência Comercial no Dev: criativos com texto/miniatura fictícios,
// vendas parceladas com pagamento e estorno parcial. Soma-se ao "Demo N87" (leads, toques, conversas, agenda). Criados antes e removidos depois.
export const CRIAR_DEMO_N94 = `
do $$
declare v_org uuid; v_unit uuid; v_prod uuid; v_acc uuid; v_acct uuid; n int := 0; r record; s uuid; rc uuid; k int := 0; v_cv record;
begin
  select org_id into v_org from public.user_accounts where display_name ilike 'Gestor QA%' limit 1;
  select id into v_unit from public.units where org_id = v_org order by created_at limit 1;
  select id into v_prod from public.products where org_id = v_org and active order by created_at limit 1;
  -- criativos fictícios (um por criativo dos 6 primeiros anúncios, mesmos que o Demo N87 usa)
  for r in select distinct on (a.creative_ref) a.creative_ref, a.account_id from public.mkt_ads a where a.org_id = v_org and a.creative_ref is not null order by a.creative_ref limit 8 loop
    n := n + 1;
    insert into public.mkt_creatives (org_id, account_id, external_id, name, status, format, thumbnail_url, image_url, video_ref, body, title, description, cta_type, object_type, instagram_permalink_url, ad_created_at)
    values (v_org, r.account_id, r.creative_ref, 'Demo N94 criativo ' || n, case when n = 5 then 'WITH_ISSUES' else 'ACTIVE' end,
            case n % 4 when 0 then 'video' when 1 then 'image' when 2 then 'carousel' else 'dynamic' end,
            'https://scontent.xx.fbcdn.net/demo-n94/' || n || '.jpg', 'https://scontent.xx.fbcdn.net/demo-n94/' || n || '-full.jpg', case when n % 4 = 0 then '9' || lpad(n::text, 14, '0') end,
            'Texto fictício ' || n || ': conheça o atendimento de fisioterapia na sua casa. Agende uma avaliação sem compromisso.', 'Título fictício ' || n, 'Descrição fictícia ' || n,
            case when n % 2 = 0 then 'WHATSAPP_MESSAGE' else 'LEARN_MORE' end, 'SHARE', 'https://www.instagram.com/p/demo-n94-' || n || '/', now() - make_interval(days => 20 + n * 5))
    on conflict (account_id, external_id) do nothing;
  end loop;
  -- vendas fictícias para parte dos leads do Demo N87: R$ 800 a R$ 2.400 em 1 a 3 parcelas; a 1ª paga, uma delas com estorno parcial
  for r in select o.id oid, o.person_id pid from public.opportunities o join public.people p on p.id = o.person_id where o.org_id = v_org and p.full_name like 'Demo N87 %' and o.status = 'open' order by p.full_name loop
    k := k + 1;
    if k % 3 = 1 then
      insert into public.sales (org_id, unit_id, person_id, opportunity_id, status, subtotal_cents, total_cents, installments, first_due)
        values (v_org, v_unit, r.pid, r.oid, 'pending', 80000 + (k % 5) * 40000, 80000 + (k % 5) * 40000, 1 + k % 3, current_date - 3) returning id into s;
      insert into public.sale_items (org_id, sale_id, product_id, description, qty, unit_price_cents, discount_cents) values (v_org, s, v_prod, 'Plano fictício N94', 1, 80000 + (k % 5) * 40000, 0);
      update public.sales set status = 'confirmed' where id = s;
      insert into public.receivables (org_id, unit_id, sale_id, person_id, installment_no, installments_total, due_date, competence_month, amount_cents, status)
        select v_org, v_unit, s, r.pid, g, 1 + k % 3, current_date - 3 + (g - 1) * 30, date_trunc('month', current_date - 3 + (g - 1) * 30)::date, round(total_cents::numeric / (1 + k % 3)), case when g = 1 then 'paid' else 'open' end
          from public.sales, generate_series(1, 1 + k % 3) g where id = s;
      select id into rc from public.receivables where sale_id = s and installment_no = 1;
      insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key)
        select v_org, v_unit, rc, 'payment', amount_cents, now() - interval '1 day', 'demo-n94-' || s::text from public.receivables where id = rc;
      if k % 9 = 1 then insert into public.payments (org_id, unit_id, receivable_id, kind, amount_cents, paid_at, idempotency_key) values (v_org, v_unit, rc, 'refund', 5000, now(), 'demo-n94-r-' || s::text); end if;
      update public.opportunities set status = 'won', closed_at = now() where id = r.oid;
    end if;
  end loop;
  -- custo conhecido de mensagens (R$ 0,035) para algumas conversas, se a organização tem conta do HP Chat
  select id into v_acc from public.chat_accounts where org_id = v_org order by created_at limit 1;
  if v_acc is not null then
    for v_cv in select c.id from public.crm_conversations c join public.people p on p.id = c.person_id where c.org_id = v_org and p.full_name like 'Demo N87 %' limit 12 loop
      insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, conversation_id, level, amount_micros, is_free, currency, bucket_at)
        values (v_org, v_acc, v_unit, 'wamid.DEMON94' || gen_random_uuid()::text, v_cv.id, 'classificado', 35000, false, 'BRL', now() - interval '2 days');
    end loop;
  end if;
end $$;
`;
export const REMOVER_DEMO_N94 = `
delete from public.chat_message_cost where provider_message_id like 'wamid.DEMON94%';
delete from public.payments where idempotency_key like 'demo-n94-%';
delete from public.receivables where sale_id in (select id from public.sales where person_id in (select id from public.people where full_name like 'Demo N87 %'));
delete from public.mkt_sale_attributions where sale_id in (select id from public.sales where person_id in (select id from public.people where full_name like 'Demo N87 %'));
delete from public.sales where person_id in (select id from public.people where full_name like 'Demo N87 %');
delete from public.mkt_creatives where name like 'Demo N94 %';
`;
