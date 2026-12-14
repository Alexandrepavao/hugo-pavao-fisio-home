-- NOVO — N61: pacote misto da oferta HEART (migration 226). Transação sempre desfeita. Somente Dev/teste.
--  · a pessoa escolhe quantas sessões de cada tipo; só aceita a soma exata da oferta
--  · a escolha fica no envio, no histórico, no título da oportunidade, nas marcações e no pedido de pagamento
--  · eventos do funil: lead capturado, checkout iniciado e pagamento confirmado (só depois da confirmação)
--  · preço regular, desconto e valor cobrado precisam fechar
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
do $$
declare
  rep text := ''; v_org uuid; v_mgr uuid; v_c public.site_campaigns; v_req uuid := gen_random_uuid(); v_req2 uuid := gen_random_uuid();
  base jsonb; r text; o jsonb; v_id uuid; v_person uuid; v_sub uuid; m jsonb := '{"performance":3,"recovery":5,"reabilitacao":2}';
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select ra.user_id into v_mgr from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id
    where ra.role = 'manager' and ra.revoked_at is null and ua.org_id = v_org and ua.status = 'active' order by ra.user_id limit 1;
  update public.site_campaigns set content = (content - 'checkout_cents' - 'offer_regular_cents' - 'offer_discount_cents')
    || jsonb_build_object('checkout_handle', 'conta-teste', 'offer_sessions', '10', 'offer_regular_cents', 200000, 'offer_discount_cents', 10000, 'checkout_cents', 190000)
   where org_id = v_org and slug = 'heart';
  select * into v_c from public.site_campaigns where org_id = v_org and slug = 'heart';
  base := jsonb_build_object('campaign', 'heart', 'name', 'Visitante Pacote N61', 'phone', '11900006101', 'interests', jsonb_build_array('performance'), 'contact_consent_version', 'site-v1',
    'origin_path', '/go/heart', 'utm', jsonb_build_object('utm_source', 'evento', 'utm_medium', 'qr', 'utm_campaign', 'heart_saude_em_movimento'));

  set local role anon;
  r := pg_temp.err(format('select public.site_lead_submit(%L::jsonb)', (base || jsonb_build_object('request_id', gen_random_uuid(), 'package_mix', '{"performance":3,"recovery":5,"reabilitacao":3}'::jsonb))::text));
  rep := rep || pg_temp.chk(r like '%exatamente 10 sessões%', 'soma diferente de 10 é recusada');
  r := pg_temp.err(format('select public.site_lead_submit(%L::jsonb)', (base || jsonb_build_object('request_id', gen_random_uuid(), 'package_mix', '{"performance":"abc","recovery":5,"reabilitacao":2}'::jsonb))::text));
  rep := rep || pg_temp.chk(r like '%números inteiros%', 'valor que não é número é recusado');
  r := pg_temp.err(format('select public.site_lead_submit(%L::jsonb)', (base || jsonb_build_object('request_id', gen_random_uuid(), 'package_mix', '{"performance":-1,"recovery":8,"reabilitacao":3}'::jsonb))::text));
  rep := rep || pg_temp.chk(r like '%números inteiros%', 'número negativo é recusado');
  perform public.site_lead_submit(base || jsonb_build_object('request_id', v_req, 'package_mix', m));
  reset role;

  select id, person_id into v_sub, v_person from public.site_submissions where request_id = v_req;
  rep := rep || pg_temp.chk((select package_mix = m from public.site_submissions where id = v_sub), 'o pacote fica gravado no envio');
  rep := rep || pg_temp.chk((select count(*) = 1 from public.site_submissions where full_name = 'Visitante Pacote N61'), 'recusas não gravaram envio');
  rep := rep || pg_temp.chk((select crm_status = 'done' from public.site_submissions where id = v_sub), 'o envio foi processado no CRM');
  rep := rep || pg_temp.chk((select count(*) = 1 from public.interactions where person_id = v_person and summary like '%Pacote misto de 10 sessões%avaliação e validação do fisioterapeuta%3 Performance + 5 Recovery + 2 Preventive%'), 'histórico mostra o pacote como preferência inicial');
  rep := rep || pg_temp.chk((select count(*) = 1 from public.opportunities where person_id = v_person and title like '%Pacote 10 sessões (3 Performance + 5 Recovery + 2 Preventive)%'), 'título da oportunidade mostra o pacote');
  rep := rep || pg_temp.chk((select count(*) = 5 from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = v_person
      and t.name in ('evento_heart', 'hp_performance', 'origem_qr', 'pacote_10_sessoes', 'mix_3_performance_5_recovery_2_reabilitacao')), 'as cinco marcações pedidas');
  rep := rep || pg_temp.chk((select count(*) = 1 from public.site_funnel_events where submission_id = v_sub and kind = 'lead_captured' and utm ->> 'utm_medium' = 'qr'), 'evento de lead capturado, com a origem do QR');
  rep := rep || pg_temp.chk((select count(*) = 0 from public.site_funnel_events where submission_id = v_sub and kind in ('checkout_started', 'payment_confirmed')), 'antes do checkout não há checkout nem pagamento');

  -- reenvio com outra distribuição: atualiza o pacote e não repete o evento
  set local role anon;
  perform public.site_lead_submit(base || jsonb_build_object('request_id', v_req2, 'package_mix', '{"performance":5,"recovery":5,"reabilitacao":0}'::jsonb));
  reset role;
  rep := rep || pg_temp.chk((select package_mix = '{"performance":5,"recovery":5,"reabilitacao":0}'::jsonb from public.site_submissions where id = v_sub), 'reenvio atualiza o pacote');
  rep := rep || pg_temp.chk(exists (select 1 from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = v_person and t.name = 'mix_5_performance_5_recovery'), 'marcação do novo pacote (tipo sem sessões não aparece)');
  rep := rep || pg_temp.chk((select count(*) = 1 from public.site_funnel_events where submission_id = v_sub and kind = 'lead_captured'), 'lead capturado conta uma vez');

  -- pagamento: clicar no checkout só inicia; pagar só depois da confirmação
  o := public.site_checkout_order(v_req2); v_id := (o ->> 'order')::uuid;
  rep := rep || pg_temp.chk(o ->> 'amount_cents' = '190000' and o ->> 'description' like '%5 Performance + 5 Recovery%', 'pedido com R$ 1.900,00 e o pacote na descrição');
  rep := rep || pg_temp.chk((select package_mix = '{"performance":5,"recovery":5,"reabilitacao":0}'::jsonb from public.site_checkout_orders where id = v_id), 'o pedido guarda o pacote');
  perform public.site_checkout_order(v_req2);
  rep := rep || pg_temp.chk((select count(*) = 1 from public.site_funnel_events where submission_id = v_sub and kind = 'checkout_started'), 'checkout iniciado conta uma vez');
  rep := rep || pg_temp.chk((select count(*) = 0 from public.site_funnel_events where submission_id = v_sub and kind = 'payment_confirmed'), 'iniciar o checkout não é pagamento');
  r := pg_temp.err(format('select public.site_checkout_confirm(%L,%L,%L,190000,100,%L)', v_id, 't', 's', 'pix'));
  rep := rep || pg_temp.chk(r like '%diferente do pedido%' and (select count(*) = 0 from public.site_funnel_events where submission_id = v_sub and kind = 'payment_confirmed'), 'pagamento recusado não gera evento de pago');
  perform public.site_checkout_confirm(v_id, 'tx-61', 'slug-61', 190000, 190000, 'pix');
  perform public.site_checkout_confirm(v_id, 'tx-61', 'slug-61', 190000, 190000, 'pix');
  rep := rep || pg_temp.chk((select count(*) = 1 and min(amount_cents) = 190000 from public.site_funnel_events where submission_id = v_sub and kind = 'payment_confirmed'), 'pagamento confirmado conta uma vez, com o valor');

  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rep := rep || pg_temp.chk((select count(*) = 3 from public.site_funnel_events where submission_id = v_sub), 'a gestão vê os três eventos');
  o := public.site_campaign_metrics(v_c.id, now() - interval '1 day', now() + interval '1 day');
  rep := rep || pg_temp.chk((o ->> 'leads_captured')::int >= 1 and (o ->> 'checkouts_started')::int >= 1 and (o ->> 'payments_confirmed')::int >= 1 and (o ->> 'paid_cents')::int >= 190000, 'métricas trazem lead, checkout e pagamento');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('checkout_cents', 150000))::text));
  rep := rep || pg_temp.chk(r like '%preço regular menos o desconto%', 'valor cobrado diferente de regular − desconto é recusado');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('offer_discount_cents', 250000, 'checkout_cents', 190000))::text));
  rep := rep || pg_temp.chk(r like '%desconto menor que o preço%', 'desconto maior que o preço é recusado');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('offer_regular_cents', 180000, 'offer_discount_cents', 5000, 'checkout_cents', 175000))::text));
  rep := rep || pg_temp.chk(r is null, 'preço, desconto e total coerentes são aceitos ' || coalesce(r, ''));
  reset role;

  raise exception 'RELATORIO_N61%', rep;
end $$;
