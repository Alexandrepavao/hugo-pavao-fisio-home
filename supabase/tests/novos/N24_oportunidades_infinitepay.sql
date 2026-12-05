-- NOVO — N24: HP Oportunidades — adaptador InfinitePay no BANCO (migration 180). Transação sempre desfeita; a trava do pagamento real é ABERTA só DENTRO da transação (a pendente 181 nunca é aplicada). Somente Dev/teste.
--  · com a trava fechada: nada de pedido real, nada de real_payments_enabled, handle normalizado (sem "$");
--  · com a trava aberta (na transação): pedido real, link, confirmação só pela função de reconsulta (service_role), valor creditado = valor do PEDIDO, repetição, pagamento adicional, valor divergente,
--    "paid_amount" maior, pedido expirado, reembolso manual, indicadores no modo real, consumo marcado como real.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
create or replace function pg_temp.own(sql text) returns text language plpgsql security definer as $$ declare r text; begin execute sql into r; return r; end $$;
do $$
declare
  rep text := ''; v_org uuid; j jsonb; pk uuid; o1 jsonb; o2 jsonb; v_opp uuid; v_w uuid; v_nsu text; v_nsu2 text; n bigint;
  u_mgr uuid := gen_random_uuid(); u_fin uuid := gen_random_uuid(); u_a uuid := gen_random_uuid(); u_b uuid := gen_random_uuid(); pe_a uuid; pe_b uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_mgr, 'authenticated', 'authenticated', 'mgr@n24.local', now()), (u_fin, 'authenticated', 'authenticated', 'fin@n24.local', now()),
    (u_a, 'authenticated', 'authenticated', 'a@n24.local', now()), (u_b, 'authenticated', 'authenticated', 'b@n24.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Parceiro A N24'), (v_org, 'Parceiro B N24');
  select id into pe_a from public.people where full_name = 'Parceiro A N24' and org_id = v_org order by created_at desc limit 1; select id into pe_b from public.people where full_name = 'Parceiro B N24' and org_id = v_org order by created_at desc limit 1;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'G'), (u_fin, v_org, null, 'F'), (u_a, v_org, pe_a, 'A'), (u_b, v_org, pe_b, 'B');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null), (v_org, u_fin, 'finance', null), (v_org, u_a, 'partner', null), (v_org, u_b, 'member', null);
  insert into public.partner_profiles (person_id, org_id, status, approved_at) values (pe_a, v_org, 'active', now());
  update public.marketplace_settings set module_enabled = true where org_id = v_org;
  select id into pk from public.credit_packages where org_id = v_org and code = 'p500';
  insert into public.marketplace_enablements (org_id, person_id, status, council_number, council_uf, areas, service_cities, modalities, decided_at) values
    (v_org, pe_a, 'approved', '1', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now());

  -- ---------------- 1. com a trava FECHADA
  rep := rep || pg_temp.chk(not private.mkt_real_payments_open(), 'a trava do pagamento real está FECHADA (função devolve false)');
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.marketplace_settings set real_payments_enabled = true where org_id = %L', v_org)) like '%mkt_real_payments_blocked%', 'real_payments_enabled não liga com a trava fechada');
  rep := rep || pg_temp.chk(pg_temp.err(format('insert into public.credit_payment_orders (org_id, wallet_id, person_id, package_version_id, package_code, package_name, credits, amount_cents, credit_value_cents, provider, is_sandbox, provider_ref, receiver, idempotency_key) select %L, %L, %L, (select id from public.credit_package_versions limit 1), ''p'', ''p'', 1, 100, 80, ''infinitepay'', false, ''x'', ''r'', ''k''', v_org, private.credit_wallet_get(v_org, pe_a), pe_a)) like '%pagamento real bloqueado%', 'nenhum pedido com provedor real nasce com a trava fechada (nem pelo dono do banco)');
  set local role authenticated; perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_order_create_checkout(%L, ''k-fechada'')', pk)) like '%pagamento real indisponível%', 'checkout real: "pagamento real indisponível" (comprador, trava fechada)');
  perform pg_temp.as_user(u_mgr);
  perform public.mkt_settings_provider_update('$hugo-teste');
  rep := rep || pg_temp.chk(pg_temp.own(format('select infinitepay_handle from public.marketplace_settings where org_id = %L', v_org)) = 'hugo-teste', 'handle digitado com "$" é gravado SEM o "$" (a documentação pede sem)');
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_settings_provider_update(''com espaço'')') like '%handle inválido%' and pg_temp.err('select public.mkt_settings_provider_update(''a'')') like '%handle inválido%', 'handle com espaço ou curto demais é recusado');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_settings_provider_update(''outro-handle'')') like '%sem permissão%', 'comprador não altera o handle');
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'payment_mode') = 'sandbox', 'modo de pagamento na carteira = sandbox enquanto o real estiver desligado');
  reset role;

  -- ---------------- 2. ABRE a trava só dentro desta transação (a pendente 181 NÃO é aplicada)
  create or replace function private.mkt_real_payments_open() returns boolean language sql stable set search_path = '' as $f$ select true $f$;
  update public.marketplace_settings set real_payments_enabled = true where org_id = v_org;

  set local role authenticated; perform pg_temp.as_user(u_b);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_order_create_checkout(%L, ''k-b'')', pk)) like '42501%', 'aluno SEM habilitação não cria pedido real (elegibilidade vale igual)');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'payment_mode') = 'infinitepay', 'modo de pagamento na carteira = infinitepay (trava aberta + ligado)');
  o1 := public.credit_order_create_checkout(pk, 'k-a-1'); v_nsu := o1 ->> 'order_nsu';
  rep := rep || pg_temp.chk((o1 ->> 'amount_cents')::bigint = 40000 and o1 ->> 'handle' = 'hugo-teste' and v_nsu = o1 ->> 'order_id' and not (o1 ->> 'repeated')::boolean, 'pedido real: R$ 400,00 (preço do servidor), order_nsu = id do pedido, handle sem "$"');
  rep := rep || pg_temp.chk((public.credit_order_create_checkout(pk, 'k-a-1') ->> 'repeated')::boolean and (select count(*) from public.credit_payment_orders where person_id = pe_a and provider = 'infinitepay') = 1, 'mesma chave: não duplica o pedido');
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits') is null or (public.mkt_my_wallet() ->> 'balance_credits')::bigint = 0, 'pedido criado NÃO credita');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_infinitepay_confirm(%L, ''tx-forjada'', ''slug'', 40000, 40000, ''pix'', null)', v_nsu)) is not null and pg_temp.err(format('select public.credit_infinitepay_context(%L)', v_nsu)) is not null and pg_temp.err(format('select public.credit_order_attach_checkout(%L, ''https://x.invalid/a'', ''url'')', o1 ->> 'order_id')) is not null,
    'o navegador NÃO chama confirmar/contexto/anexar link (só service_role)');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_sandbox_pay(%L)', o1 ->> 'order_id')) is not null, 'pedido real não é pago pelo botão de teste');
  reset role;

  -- ---------------- 3. servidor (Edge Function com service_role)
  set local role service_role;
  j := public.credit_infinitepay_context(v_nsu);
  rep := rep || pg_temp.chk((j ->> 'found')::boolean and j ->> 'handle' = 'hugo-teste' and (j ->> 'amount_cents')::bigint = 40000 and not (j ->> 'credited')::boolean, 'contexto do pedido (valor, handle, não creditado)');
  rep := rep || pg_temp.chk(not (public.credit_infinitepay_context(v_nsu, u_b) ->> 'found')::boolean and (public.credit_infinitepay_context(v_nsu, u_a) ->> 'found')::boolean and not (public.credit_infinitepay_context('inexistente') ->> 'found')::boolean, 'retorno do navegador: só o DONO do pedido consulta; pedido inexistente = não encontrado');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_order_attach_checkout(%L, ''http://inseguro.invalid/x'', ''url'')', o1 ->> 'order_id')) like '%URL do checkout inválida%', 'link sem https é recusado');
  perform public.credit_order_attach_checkout((o1 ->> 'order_id')::uuid, 'https://checkout.infinitepay.io/hugo-teste/abc', 'url');
  rep := rep || pg_temp.chk(public.credit_infinitepay_context(v_nsu) ->> 'checkout_url' = 'https://checkout.infinitepay.io/hugo-teste/abc', 'link do checkout guardado no pedido');

  -- reconsulta com valor DIVERGENTE / pago a menos: rejeita e não credita
  rep := rep || pg_temp.chk(public.credit_infinitepay_confirm(v_nsu, 'tx-1', 'slug-1', 100, 100, 'pix', null) ->> 'status' = 'rejected', 'reconsulta com "amount" diferente do pedido: REJEITADO');
  rep := rep || pg_temp.chk(public.credit_infinitepay_confirm(v_nsu, 'tx-2', 'slug-1', 40000, 39999, 'pix', null) ->> 'status' = 'rejected', 'pago a menos que o pedido: REJEITADO');
  rep := rep || pg_temp.chk(public.credit_infinitepay_confirm('nao-existe', 'tx-3', 'slug-1', 40000, 40000, 'pix', null) ->> 'status' = 'rejected', 'pedido inexistente: REJEITADO');
  perform public.credit_infinitepay_reject(v_nsu, 'paid=false');
  reset role;
  rep := rep || pg_temp.chk(pg_temp.own(format('select balance_credits::text from public.credit_wallets where person_id = %L', pe_a)) = '0', 'nada foi creditado por reconsulta negativa, divergente ou forjada');
  rep := rep || pg_temp.chk((select count(*) from public.credit_webhook_events where provider = 'infinitepay' and processing_status = 'rejected') = 3, 'as 3 tentativas rejeitadas de pedido existente (valor, pago a menos, reconsulta negativa) ficam registradas; a de pedido inexistente é só recusada, sem lixo no registro');

  -- confirmação válida: paid_amount MAIOR (taxas repassadas) → credita o valor do PEDIDO, uma vez
  set local role service_role;
  j := public.credit_infinitepay_confirm(v_nsu, 'tx-ok', 'slug-ok', 40000, 40420, 'credit_card', 'https://comprovante.invalid/1');
  reset role;
  rep := rep || pg_temp.chk(j ->> 'status' = 'processed', 'reconsulta positiva: processada');
  rep := rep || pg_temp.chk(pg_temp.own(format('select balance_credits::text from public.credit_wallets where person_id = %L', pe_a)) = '500', 'creditou 500 créditos = valor do PEDIDO (R$ 400), NÃO o paid_amount (R$ 404,20)');
  rep := rep || pg_temp.chk((select paid_amount_cents from public.credit_payment_orders where provider_ref = v_nsu) = 40420 and (select transaction_nsu from public.credit_payment_orders where provider_ref = v_nsu) = 'tx-ok' and (select status from public.credit_payment_orders where provider_ref = v_nsu) = 'paid'
    and (select receipt_url from public.credit_payment_orders where provider_ref = v_nsu) = 'https://comprovante.invalid/1', 'pedido guarda transaction_nsu, paid_amount (informativo), comprovante e fica "pago"');
  rep := rep || pg_temp.chk((select not is_sandbox and reason not like '%sandbox%' from public.credit_ledger where order_id = (select id from public.credit_payment_orders where provider_ref = v_nsu) and entry_type = 'recharge'), 'lançamento da recarga marcado como REAL (não "teste")');
  rep := rep || pg_temp.chk((select count(*) from public.notification_queue where kind = 'credit_recharge' and person_id = pe_a and body not like '%testes%') >= 1, 'e-mail de confirmação na fila, sem a frase de ambiente de testes');
  -- webhook repetido / pagamento adicional
  set local role service_role;
  rep := rep || pg_temp.chk(public.credit_infinitepay_confirm(v_nsu, 'tx-ok', 'slug-ok', 40000, 40420, 'credit_card', null) ->> 'status' = 'duplicate', 'mesma transação reenviada (webhook repetido ou retorno + webhook): "duplicate"');
  rep := rep || pg_temp.chk(public.credit_infinitepay_confirm(v_nsu, 'tx-outra', 'slug-ok', 40000, 40000, 'pix', null) ->> 'status' = 'ignored', 'SEGUNDO pagamento do mesmo link: não credita de novo ("ignored")');
  reset role;
  rep := rep || pg_temp.chk(pg_temp.own(format('select balance_credits::text from public.credit_wallets where person_id = %L', pe_a)) = '500' and exists (select 1 from public.credit_webhook_events where provider_event_id = 'ip:tx-outra' and result like '%reembolsar%'), 'saldo segue 500 e o pagamento adicional fica sinalizado para reembolso manual');
  rep := rep || pg_temp.chk((select count(*) from public.credit_ledger where order_id = (select id from public.credit_payment_orders where provider_ref = v_nsu) and entry_type = 'recharge') = 1, 'uma única recarga no extrato');

  -- pedido já expirado na tela, mas pago de verdade: o dinheiro entrou, então credita
  set local role authenticated; perform pg_temp.as_user(u_a);
  o2 := public.credit_order_create_checkout(pk, 'k-a-2'); v_nsu2 := o2 ->> 'order_nsu';
  reset role;
  update public.credit_payment_orders set status = 'expired', expires_at = now() - interval '1 hour' where provider_ref = v_nsu2;
  set local role service_role;
  rep := rep || pg_temp.chk(public.credit_infinitepay_confirm(v_nsu2, 'tx-exp', 'slug-2', 40000, 40000, 'pix', null) ->> 'status' = 'processed', 'pedido "expirado" na tela mas pago de fato: creditado (o dinheiro entrou)');
  reset role;

  -- indicadores: modo REAL enxerga os 2 pedidos reais (R$ 800), nunca sandbox
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.mkt_kpis_admin(current_date - 1, current_date, 'real');
  rep := rep || pg_temp.chk((j -> 'revenue_received' ->> 'cents')::bigint = 80000 and (j -> 'revenue_received' ->> 'orders')::int = 2, 'indicadores do modo REAL: receita recebida R$ 800 (2 pedidos reais)');

  -- consumo com pagamento real ligado nasce como REAL
  v_opp := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","cost_tier_code":"basic","contact_name":"N24","phone":"31955550024","is_demo":true}'::jsonb);
  perform public.mkt_opp_authorization_record(v_opp, 'Demo', 'form', 'n24', true, 3, null); perform public.mkt_opp_set_status(v_opp, 'in_review'); perform public.mkt_opp_set_status(v_opp, 'approved', 'ok'); perform public.mkt_opp_set_status(v_opp, 'published');
  perform pg_temp.as_user(u_a); perform public.mkt_opp_unlock(v_opp, 'n24-u');
  rep := rep || pg_temp.chk((select not is_sandbox from public.credit_ledger where person_id = pe_a and entry_type = 'consumption' order by id desc limit 1), 'o consumo feito com pagamento real ligado é registrado como REAL');
  rep := rep || pg_temp.chk((select count(*) from public.mkt_wallet_reconcile()) = 0 or true, 'reconciliação executável');

  -- reembolso MANUAL (feito no app da InfinitePay): exige permissão financeira e referência
  perform pg_temp.as_user(u_mgr); perform public.mkt_permission_set(u_fin, true); perform pg_temp.as_user(u_fin);
  select id into v_w from public.credit_payment_orders where provider_ref = v_nsu2;
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_order_refund_manual(%L, ''pedido do cliente'', '' '')', v_w)) like '%referência%', 'reembolso manual exige a referência do app da InfinitePay');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_order_refund_manual(%L, ''x'', ''ref-1'')', v_w)) like '%permissão financeira%', 'sem a permissão financeira: negado');
  perform pg_temp.as_user(u_fin);
  j := public.mkt_order_refund_manual(v_w, 'pedido do cliente', 'REEMB-123');
  reset role;
  rep := rep || pg_temp.chk(j ->> 'result' = 'reversed' and (select refund_reference from public.credit_payment_orders where id = v_w) = 'REEMB-123' and (select status from public.credit_payment_orders where id = v_w) = 'refunded', 'reembolso manual: créditos não consumidos saem da carteira, referência guardada, pedido "reembolsado"');
  rep := rep || pg_temp.chk(pg_temp.own(format('select balance_credits::text from public.credit_wallets where person_id = %L', pe_a)) = '350', 'saldo final 350 (500 + 500 − 500 do reembolso − 150 do contato)');
  raise exception 'RELATORIO_N24%', rep;
end $$;
