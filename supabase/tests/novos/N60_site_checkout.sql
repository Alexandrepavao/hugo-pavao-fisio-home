-- NOVO — N60: pedido de pagamento da condição do evento (migration 225). Transação sempre desfeita. Somente Dev/teste.
--  · valor e InfiniteTag vêm da campanha; só quem enviou o formulário com Performance ou Care gera pedido
--  · confirmação só com o valor certo, uma vez; registra no histórico, marca e cria a tarefa de venda
--  · visitante e usuário logado não chamam as funções de pagamento
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
do $$
declare
  rep text := ''; v_org uuid; v_mgr uuid; v_c public.site_campaigns; s public.site_submissions; v_req uuid := gen_random_uuid(); v_req2 uuid := gen_random_uuid(); v_req3 uuid := gen_random_uuid();
  base jsonb; r text; o jsonb; o2 jsonb; v_id uuid; v_person uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  select ra.user_id into v_mgr from public.role_assignments ra join public.user_accounts ua on ua.user_id = ra.user_id
    where ra.role = 'manager' and ra.revoked_at is null and ua.org_id = v_org and ua.status = 'active' order by ra.user_id limit 1;
  select * into v_c from public.site_campaigns where org_id = v_org and slug = 'heart';
  base := jsonb_build_object('campaign', 'heart', 'name', 'Visitante Pagamento N60', 'phone', '11900006001', 'interests', jsonb_build_array('performance'), 'contact_consent_version', 'site-v1', 'origin_path', '/go/heart');
  -- sem o preço regular/desconto da migration 226: este teste cobre só o pedido; a regra de preço é do N61
  update public.site_campaigns set content = (content - 'checkout_cents' - 'offer_regular_cents' - 'offer_discount_cents') || jsonb_build_object('checkout_handle', 'conta-teste') where id = v_c.id;
  select * into v_c from public.site_campaigns where id = v_c.id;

  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  perform public.site_lead_submit(base || jsonb_build_object('request_id', v_req));
  perform public.site_lead_submit(base || jsonb_build_object('request_id', v_req3, 'name', 'Visitante Grupo N60', 'phone', '11900006002', 'interests', jsonb_build_array('group')));
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.site_checkout_order(%L)', v_req)) like '42501%', 'visitante não cria pedido direto no banco');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.site_checkout_confirm(%L,%L,%L,1,1,%L)', gen_random_uuid(), 'a', 'b', 'pix')) like '42501%', 'visitante não confirma pagamento');
  reset role;
  rep := rep || pg_temp.chk(public.site_checkout_order(v_req) ->> 'status' = 'not_configured', 'sem valor cadastrado não há pagamento');
  update public.site_campaigns set content = content || jsonb_build_object('checkout_cents', 90000) where id = v_c.id;
  o := public.site_checkout_order(v_req); v_id := (o ->> 'order')::uuid;
  rep := rep || pg_temp.chk(o ->> 'status' = 'pending' and o ->> 'amount_cents' = '90000' and o ->> 'handle' = 'conta-teste' and o ->> 'description' like 'HP%10 sessões%', 'pedido com valor e conta da campanha');
  perform public.site_checkout_attach(v_id, 'https://checkout.exemplo.invalid/abc');
  o2 := public.site_checkout_order(v_req);
  rep := rep || pg_temp.chk(o2 ->> 'order' = v_id::text and o2 ->> 'checkout_url' = 'https://checkout.exemplo.invalid/abc', 'clicar de novo reaproveita o mesmo pedido');
  rep := rep || pg_temp.chk(public.site_checkout_order(v_req3) ->> 'status' = 'not_found' and public.site_checkout_order(gen_random_uuid()) ->> 'status' = 'not_found', 'sem Performance/Care ou sem envio não há pedido');

  -- a mesma pessoa reenvia no mesmo dia: o identificador novo continua valendo
  set local role anon;
  perform public.site_lead_submit(base || jsonb_build_object('request_id', v_req2));
  reset role;
  rep := rep || pg_temp.chk(public.site_checkout_order(v_req2) ->> 'order' = v_id::text, 'reenvio mantém o acesso ao pedido');

  rep := rep || pg_temp.chk(pg_temp.err(format('select public.site_checkout_confirm(%L,%L,%L,90000,100,%L)', v_id, 't', 's', 'pix')) like '%diferente do pedido%', 'valor pago menor é recusado');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.site_checkout_confirm(%L,%L,%L,100,100,%L)', v_id, 't', 's', 'pix')) like '%diferente do pedido%', 'valor diferente é recusado');
  perform public.site_checkout_confirm(v_id, 'tx-1', 'slug-1', 90000, 90000, 'pix');
  perform public.site_checkout_confirm(v_id, 'tx-1', 'slug-1', 90000, 90000, 'pix');
  select person_id into v_person from public.site_submissions where request_id = v_req2;
  rep := rep || pg_temp.chk((select status = 'paid' and paid_at is not null from public.site_checkout_orders where id = v_id), 'pedido pago');
  rep := rep || pg_temp.chk((select count(*) = 1 and min(summary) like '%R$ 900,00 (Pix)%' from public.interactions where person_id = v_person and summary like 'Pagamento confirmado%'), 'histórico uma vez, com o valor');
  rep := rep || pg_temp.chk((select count(*) = 1 from public.crm_tasks where person_id = v_person and kind = 'payment' and dedupe_key = 'pay:' || v_id), 'uma tarefa para registrar a venda');
  rep := rep || pg_temp.chk(exists (select 1 from public.person_tags pt join public.tags t on t.id = pt.tag_id where pt.person_id = v_person and t.name = 'pagamento_online'), 'marcação de pagamento');
  rep := rep || pg_temp.chk((select array_agg(kind::text) from public.person_kinds where person_id = v_person) = array['lead'], 'pagar não ativa paciente');

  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rep := rep || pg_temp.chk((select count(*) from public.site_checkout_orders where id = v_id) = 1, 'a gestão vê o pedido');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('checkout_handle', '$Conta Errada'))::text));
  rep := rep || pg_temp.chk(r like '%InfiniteTag%', 'InfiniteTag com $ ou espaço é recusada');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('checkout_cents', 50))::text));
  rep := rep || pg_temp.chk(r like '%Valor do pagamento%', 'valor abaixo do mínimo é recusado');
  r := pg_temp.err(format('select public.site_campaign_save(%L::jsonb)', jsonb_build_object('id', v_c.id, 'content', v_c.content || jsonb_build_object('checkout_handle', 'conta-teste', 'checkout_cents', 90000))::text));
  rep := rep || pg_temp.chk(r is null, 'conta e valor válidos são aceitos ' || coalesce(r, ''));
  reset role;

  raise exception 'RELATORIO_N60%', rep;
end $$;
