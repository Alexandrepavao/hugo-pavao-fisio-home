-- NOVO — N21: HP Oportunidades (migrations 160–162): habilitação, carteira, recarga sandbox, webhook (duplicado/fora de ordem/divergente), desbloqueio, CRM privado, revisão, suspensão, chargeback, ajustes, preços e isolamento.
-- Transação sempre desfeita. Somente Dev/teste. A CONCORRÊNCIA REAL (duas conexões na última vaga) é provada por e2e/novos/N53 (Promise.all contra o Dev), não aqui.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
create or replace function pg_temp.own(sql text) returns text language plpgsql security definer as $$ declare r text; begin execute sql into r; return r; end $$;
do $$
declare
  rep text := ''; v_org uuid; v_org2 uuid; j jsonb; n int; v_course uuid; pk uuid; v_ord uuid; v_ref text; v_opp uuid; v_opp2 uuid; v_opp3 uuid; v_auth uuid; v_deal uuid; v_pur uuid; v_rv uuid; v_wallet uuid; c text; v_amt bigint;
  u_mgr uuid := gen_random_uuid(); u_fin uuid := gen_random_uuid(); u_par uuid := gen_random_uuid(); u_alu uuid := gen_random_uuid(); u_both uuid := gen_random_uuid(); u_nohab uuid := gen_random_uuid(); u_b uuid := gen_random_uuid(); u_org2 uuid := gen_random_uuid();
  pe_par uuid; pe_alu uuid; pe_both uuid; pe_nohab uuid; pe_b uuid; pe_org2 uuid; e_par uuid; e_alu uuid; e_both uuid; e_b uuid; e_nohab uuid; k int;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into public.organizations (name, slug) values ('Org N21 B', 'n21-org-b') returning id into v_org2;
  perform private.mkt_seed_org(v_org2);
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_mgr, 'authenticated', 'authenticated', 'mgr@n21.local', now()), (u_fin, 'authenticated', 'authenticated', 'fin@n21.local', now()),
    (u_par, 'authenticated', 'authenticated', 'par@n21.local', now()), (u_alu, 'authenticated', 'authenticated', 'alu@n21.local', now()), (u_both, 'authenticated', 'authenticated', 'both@n21.local', now()),
    (u_nohab, 'authenticated', 'authenticated', 'nohab@n21.local', now()), (u_b, 'authenticated', 'authenticated', 'b@n21.local', now()), (u_org2, 'authenticated', 'authenticated', 'org2@n21.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Parceiro N21'), (v_org, 'Aluno N21'), (v_org, 'Ambos N21'), (v_org, 'SemHab N21'), (v_org, 'Parceiro B N21'), (v_org2, 'Fisio Outra Org N21');
  select id into pe_par from public.people where full_name = 'Parceiro N21' and org_id = v_org order by created_at desc limit 1; select id into pe_alu from public.people where full_name = 'Aluno N21' and org_id = v_org order by created_at desc limit 1;
  select id into pe_both from public.people where full_name = 'Ambos N21' and org_id = v_org order by created_at desc limit 1; select id into pe_nohab from public.people where full_name = 'SemHab N21' and org_id = v_org order by created_at desc limit 1;
  select id into pe_b from public.people where full_name = 'Parceiro B N21' and org_id = v_org order by created_at desc limit 1; select id into pe_org2 from public.people where full_name = 'Fisio Outra Org N21' and org_id = v_org2 limit 1;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor'), (u_fin, v_org, null, 'Fin'), (u_par, v_org, pe_par, 'Par'), (u_alu, v_org, pe_alu, 'Alu'), (u_both, v_org, pe_both, 'Both'), (u_nohab, v_org, pe_nohab, 'Nohab'), (u_b, v_org, pe_b, 'B'), (u_org2, v_org2, pe_org2, 'Org2');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null), (v_org, u_fin, 'finance', null), (v_org, u_par, 'partner', null), (v_org, u_alu, 'member', null), (v_org, u_both, 'partner', null), (v_org, u_both, 'member', null),
    (v_org, u_nohab, 'member', null), (v_org, u_b, 'partner', null), (v_org2, u_org2, 'partner', null);
  insert into public.partner_profiles (person_id, org_id, status, approved_at) values (pe_par, v_org, 'active', now()), (pe_both, v_org, 'active', now()), (pe_b, v_org, 'active', now()), (pe_org2, v_org2, 'active', now());
  insert into public.courses (org_id, title, slug, status) values (v_org, 'Curso N21', 'curso-n21-x', 'published') returning id into v_course;
  insert into public.entitlements (org_id, person_id, course_id, source) values (v_org, pe_alu, v_course, 'manual'), (v_org, pe_both, v_course, 'manual'), (v_org, pe_nohab, v_course, 'manual');
  update public.marketplace_settings set module_enabled = true, sandbox_payments_enabled = false where org_id = v_org;
  update public.marketplace_settings set module_enabled = true where org_id = v_org2;

  -- ---------------- 1. preços, piso, versões imutáveis, travas
  rep := rep || pg_temp.chk((select credit_value_cents from public.credit_price_versions where org_id = v_org and version = 1) = 80 and (select floor_credit_cents from public.credit_price_versions where org_id = v_org and version = 1) = 64, 'preços v1: crédito R$ 0,80 e piso R$ 0,64 (configuração versionada no banco)');
  rep := rep || pg_temp.chk((select array_agg(pv.credits || ':' || pv.price_cents order by pv.credits) from public.credit_package_versions pv where pv.org_id = v_org) = array['500:40000', '1000:80000', '2500:200000', '5000:400000'], 'pacotes iniciais: 500=R$400, 1.000=R$800, 2.500=R$2.000, 5.000=R$4.000');
  rep := rep || pg_temp.chk((select array_agg(t ->> 'credits' order by (t ->> 'credits')::int) from public.credit_price_versions pv, jsonb_array_elements(pv.cost_tiers) t where pv.org_id = v_org and version = 1) = array['150', '225', '300'], 'custos por oportunidade configuráveis: 150/225/300 créditos');
  select id into pk from public.credit_packages where org_id = v_org and code = 'p500';
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.credit_package_versions set price_cents = 1 where package_id = %L', pk)) like '%imutável%', 'versão de pacote é imutável (preço antigo preservado)');
  rep := rep || pg_temp.chk(pg_temp.err(format('insert into public.credit_package_versions (org_id, package_id, price_version_id, version, credits, bonus_credits, price_cents) select %L, %L, id, 9, 500, 100, 30000 from public.credit_price_versions where org_id = %L and version = 1', v_org, pk, v_org)) like '%piso comercial%', 'preço (com bônus) abaixo do piso R$ 0,64/crédito é recusado');
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.marketplace_settings set real_payments_enabled = true where org_id = %L', v_org)) like '%mkt_real_payments_blocked%', 'pagamento REAL fica bloqueado por constraint');
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.marketplace_settings set academy_benefits_enabled = true where org_id = %L', v_org)) like '%mkt_benefits_off%' and pg_temp.err(format('insert into public.credit_benefit_rules (org_id, code, kind, active) values (%L, ''x1'', ''bonus_credits'', true)', v_org)) like '%credit_benefit_rules_off%', 'benefícios da Academy: estrutura existe e está DESLIGADA (não há como ligar sem migration)');

  -- ---------------- 2. elegibilidade ANTES da habilitação
  set local role authenticated; perform pg_temp.as_user(u_alu);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk(j ->> 'enablement_status' = 'none' and (j ->> 'enrollment_active')::boolean and not (j ->> 'can_buy_credits')::boolean and jsonb_array_length(j -> 'checklist') = 3, 'aluno matriculado SEM habilitação: vê checklist (3 itens) e NÃO pode comprar');
  rep := rep || pg_temp.chk(pg_temp.err('select public.credit_order_create(''' || pk || ''', ''k1'')') like '42501%', 'aluno sem habilitação: criar pedido de créditos é recusado no servidor');
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_opp_list()') like '42501%', 'aluno sem habilitação não lista oportunidades');
  -- cadastro profissional + envio
  perform public.mkt_enablement_save('{"council_number":"12345-F","council_uf":"MG","areas":["Ortopedia","Neurologia"],"service_cities":["Belo Horizonte/MG"],"modalities":["presencial","domiciliar"],"availability":["manha"]}'::jsonb);
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_enablement_submit(false)') like '%aceitar os termos%', 'envio exige aceite dos termos');
  perform public.mkt_enablement_submit(true);
  rep := rep || pg_temp.chk(public.mkt_my_status() ->> 'enablement_status' = 'submitted' and not (public.mkt_my_status() ->> 'can_buy_credits')::boolean, 'cadastro enviado fica "em análise": ainda NÃO compra (matrícula não equivale a habilitação)');
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_enablement_save(''{"areas":["Ortopedia"]}''::jsonb)') like '42501%', 'depois do envio, o profissional não edita (revisão da HP)');
  perform pg_temp.as_user(u_mgr);
  select id into e_alu from public.marketplace_enablements where person_id = pe_alu;
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_enablement_decide(%L, ''approve'')', e_alu)) like '%itens pendentes%', 'aprovar exige o checklist completo (registro e identidade conferidos)');
  perform public.mkt_enablement_check_set(e_alu, 'council_registration', 'ok', 'CREFITO conferido'); perform public.mkt_enablement_check_set(e_alu, 'identity', 'ok');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_enablement_check_set(%L, ''terms'', ''ok'')', e_alu)) like '%próprio profissional%', 'o aceite dos termos só o próprio profissional faz');
  perform public.mkt_enablement_decide(e_alu, 'approve', 'ok');
  perform pg_temp.as_user(u_alu);
  rep := rep || pg_temp.chk((public.mkt_my_status() ->> 'can_buy_credits')::boolean, 'aluno habilitado e matriculado: pode comprar');
  perform pg_temp.as_user(u_nohab);
  rep := rep || pg_temp.chk(not (public.mkt_my_status() ->> 'can_buy_credits')::boolean and pg_temp.err('select public.credit_order_create(''' || pk || ''', ''k2'')') like '42501%', 'segundo aluno sem habilitação continua sem comprar');
  perform pg_temp.as_user(u_org2);
  rep := rep || pg_temp.chk(pg_temp.err('select public.credit_order_create(''' || pk || ''', ''k3'')') is not null, 'usuário de OUTRA organização não consegue usar pacote desta organização');
  -- parceiro, ambos e B (habilitados direto pelo admin)
  reset role;
  perform pg_temp.as_user(u_par); set local role authenticated;
  perform public.mkt_enablement_save('{"council_number":"777","council_uf":"MG","areas":["Ortopedia"],"service_cities":["Belo Horizonte/MG"],"modalities":["presencial"],"availability":["tarde"]}'::jsonb); perform public.mkt_enablement_submit(true);
  perform pg_temp.as_user(u_both);
  perform public.mkt_enablement_save('{"council_number":"888","council_uf":"MG","areas":["Ortopedia"],"service_cities":["Belo Horizonte/MG"],"modalities":["presencial"]}'::jsonb); perform public.mkt_enablement_submit(true);
  perform pg_temp.as_user(u_b);
  perform public.mkt_enablement_save('{"council_number":"999","council_uf":"MG","areas":["Neurologia"],"service_cities":["Contagem/MG"],"modalities":["presencial"]}'::jsonb); perform public.mkt_enablement_submit(true);
  perform pg_temp.as_user(u_mgr);
  for e_par in select id from public.marketplace_enablements where person_id in (pe_par, pe_both, pe_b) loop
    perform public.mkt_enablement_check_set(e_par, 'council_registration', 'ok'); perform public.mkt_enablement_check_set(e_par, 'identity', 'ok'); perform public.mkt_enablement_decide(e_par, 'approve');
  end loop;
  select id into e_par from public.marketplace_enablements where person_id = pe_par; select id into e_both from public.marketplace_enablements where person_id = pe_both; select id into e_b from public.marketplace_enablements where person_id = pe_b;
  perform pg_temp.as_user(u_both);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk((j ->> 'partner_active')::boolean and (j ->> 'enrollment_active')::boolean and (j ->> 'can_buy_credits')::boolean, 'pessoa parceira E aluna: uma identidade, elegibilidade considera parceria e matrícula');
  rep := rep || pg_temp.chk((select count(*) from public.marketplace_enablements where person_id = pe_both) = 1, 'uma única habilitação para quem tem os dois perfis');

  -- ---------------- 3. recarga: pedido, sandbox desligado, confirmação autenticada, idempotência
  perform pg_temp.as_user(u_par);
  j := public.credit_order_create(pk, 'chave-par-1'); v_ord := (j ->> 'order_id')::uuid; v_ref := j ->> 'provider_ref';
  rep := rep || pg_temp.chk((j ->> 'amount_cents')::bigint = 40000 and (j ->> 'credits')::bigint = 500 and not (j ->> 'repeated')::boolean, 'pedido criado no servidor com preço do pacote vigente (R$ 400,00 / 500 créditos)');
  rep := rep || pg_temp.chk((public.credit_order_create(pk, 'chave-par-1') ->> 'repeated')::boolean and (select count(*) from public.credit_payment_orders where person_id = pe_par) = 1, 'mesma chave: não duplica pedido');
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits')::bigint = 0 and (public.mkt_my_wallet() ->> 'pending_orders')::int = 1, 'pedido pendente NÃO credita (saldo 0, 1 pagamento pendente)');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_sandbox_pay(%L)', v_ord)) like '42501%', 'sandbox desligado: navegador não consegue "pagar"');
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.credit_wallets set balance_credits = 99999 where person_id = %L', pe_par)) is not null and pg_temp.err(format('insert into public.credit_ledger (org_id, wallet_id, person_id, entry_type, credits, balance_after, idempotency_key) select org_id, id, person_id, ''recharge'', 99999, 99999, ''hack'' from public.credit_wallets where person_id = %L', pe_par)) is not null,
    'o navegador não escreve em carteira nem extrato (sem permissão de tabela)');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_webhook_ingest(''sandbox'', ''e1'', ''payment.confirmed'', %L, now(), 40000, ''BRL'', ''x'')', v_ref)) is not null, 'a entrada do webhook NÃO é chamável pelo navegador (só service_role)');
  reset role;
  -- confirmação autenticada (como a Edge Function, após verificar a assinatura): valor divergente / recebedor errado / moeda errada → rejeitado, nada creditado
  set local role service_role;
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-bad-amount', 'payment.confirmed', v_ref, now(), 100, 'BRL', 'hp-sandbox:' || v_org) ->> 'status' = 'rejected', 'valor divergente do pedido: evento REJEITADO');
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-bad-recv', 'payment.confirmed', v_ref, now(), 40000, 'BRL', 'outro-recebedor') ->> 'status' = 'rejected', 'recebedor divergente: REJEITADO');
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-bad-cur', 'payment.confirmed', v_ref, now(), 40000, 'USD', 'hp-sandbox:' || v_org) ->> 'status' = 'rejected', 'moeda divergente: REJEITADO');
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-noorder', 'payment.confirmed', 'sbx_inexistente', now(), 40000, 'BRL', 'x') ->> 'status' = 'rejected', 'pedido inexistente: REJEITADO');
  rep := rep || pg_temp.chk((select balance_credits from public.credit_wallets where person_id = pe_par) = 0, 'nenhum evento inválido creditou');
  -- fora de ordem: ESTORNO chega ANTES da confirmação → retido
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-refund-early', 'payment.refunded', v_ref, now() + interval '1 minute', 40000, 'BRL', 'hp-sandbox:' || v_org) ->> 'status' = 'held', 'estorno fora de ordem (antes do pagamento): RETIDO');
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-ok', 'payment.confirmed', v_ref, now(), 40000, 'BRL', 'hp-sandbox:' || v_org) ->> 'status' = 'processed', 'confirmação válida: processada');
  rep := rep || pg_temp.chk((select status from public.credit_payment_orders where id = v_ord) = 'refunded' and (select balance_credits from public.credit_wallets where person_id = pe_par) = 0, 'o estorno retido foi aplicado em seguida: crédito entrou e saiu (saldo 0, pedido "refunded")');
  rep := rep || pg_temp.chk((select count(*) from public.credit_ledger where order_id = v_ord) = 2 and (select sum(credits) from public.credit_ledger where order_id = v_ord) = 0, 'extrato: recarga +500 e reversão −500 (nada apagado)');
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-ok', 'payment.confirmed', v_ref, now(), 40000, 'BRL', 'hp-sandbox:' || v_org) ->> 'status' = 'duplicate', 'evento repetido (mesmo id): "duplicate", sem reprocessar');
  reset role;
  -- novo pedido, agora fluxo feliz; webhook repetido com OUTRO id não credita duas vezes
  perform pg_temp.as_user(u_par); set local role authenticated;
  j := public.credit_order_create(pk, 'chave-par-2'); v_ord := (j ->> 'order_id')::uuid; v_ref := j ->> 'provider_ref';
  reset role; set local role service_role;
  perform public.credit_webhook_ingest('sandbox', 'evt-2a', 'payment.confirmed', v_ref, now(), 40000, 'BRL', 'hp-sandbox:' || v_org);
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-2b', 'payment.confirmed', v_ref, now(), 40000, 'BRL', 'hp-sandbox:' || v_org) ->> 'status' = 'ignored', 'segunda confirmação do MESMO pedido com outro id: ignorada');
  rep := rep || pg_temp.chk((select balance_credits from public.credit_wallets where person_id = pe_par) = 500, 'saldo = 500 (creditado UMA vez)');
  rep := rep || pg_temp.chk(public.credit_webhook_ingest('sandbox', 'evt-2c', 'payment.expired', v_ref, now(), null, 'BRL', 'hp-sandbox:' || v_org) ->> 'status' = 'ignored', 'evento "expirado" depois de pago nunca rebaixa o pedido');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.notification_queue where kind = 'credit_recharge' and person_id = pe_par) >= 1, 'confirmação transacional entra na fila de e-mail (Resend)');
  -- sandbox ligado: o botão de teste usa o MESMO caminho
  update public.marketplace_settings set sandbox_payments_enabled = true where org_id = v_org;
  perform pg_temp.as_user(u_both); set local role authenticated;
  j := public.credit_order_create(pk, 'chave-both-1');
  k := (public.credit_sandbox_pay((j ->> 'order_id')::uuid) ->> 'status' = 'processed')::int; c := public.credit_sandbox_pay((j ->> 'order_id')::uuid) ->> 'status';
  rep := rep || pg_temp.chk(k = 1 and c = 'ignored', 'sandbox: paga uma vez; clique repetido é ignorado');
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits')::bigint = 500, 'sandbox: saldo = 500 (sem duplicar)');
  perform pg_temp.as_user(u_alu);
  j := public.credit_order_create((select id from public.credit_packages where org_id = v_org and code = 'p1000'), 'chave-alu-1'); perform public.credit_sandbox_pay((j ->> 'order_id')::uuid);
  perform pg_temp.as_user(u_b);
  j := public.credit_order_create(pk, 'chave-b-1'); perform public.credit_sandbox_pay((j ->> 'order_id')::uuid);
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((select count(*) from public.mkt_wallet_reconcile()) = 0, 'reconciliação: saldo de todas as carteiras = soma do extrato');
  reset role;
  rep := rep || pg_temp.chk(pg_temp.err(format('update public.credit_ledger set credits = 1 where org_id = %L', v_org)) like '%imutável%' and pg_temp.err(format('delete from public.credit_ledger where org_id = %L', v_org)) like '%imutável%', 'extrato é imutável (UPDATE/DELETE recusados, mesmo para o dono)');

  -- ---------------- 4. oportunidades: publicação exige registros; contato protegido
  perform pg_temp.as_user(u_mgr); set local role authenticated;
  v_opp := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","region_label":"Zona Sul","summary":"Dor no joelho","availability_pref":"manhã","publishable":["summary","region","availability"],"cost_tier_code":"basic","max_buyers":2,"contact_name":"Paciente Fictício A","phone":"31999990001","email":"a@demo.local","address_exact":"Rua Exata 10","is_demo":true}'::jsonb);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_set_status(%L, ''published'')', v_opp)) like '%transição inválida%', 'não publica direto: precisa passar por revisão e aprovação');
  perform public.mkt_opp_set_status(v_opp, 'in_review');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_set_status(%L, ''approved'')', v_opp)) like '%registre a revisão%', 'aprovar exige registro de revisão');
  perform public.mkt_opp_set_status(v_opp, 'approved', 'Contato conferido por telefone');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_set_status(%L, ''published'')', v_opp)) like '%autorização vigente%', 'publicar exige AUTORIZAÇÃO registrada do paciente');
  v_auth := public.mkt_opp_authorization_record(v_opp, 'Paciente Fictício A', 'whatsapp', 'protocolo-demo-1', true, 3, now() + interval '30 days');
  perform public.mkt_opp_set_status(v_opp, 'published');
  rep := rep || pg_temp.chk((select status from public.marketplace_opportunities where id = v_opp) = 'published' and (select expires_at from public.marketplace_opportunities where id = v_opp) is not null and (select cost_credits from public.marketplace_opportunities where id = v_opp) = 150, 'publicada com custo 150 créditos e prazo');
  -- um lead do CRM não vira oportunidade sozinho
  rep := rep || pg_temp.chk(not exists (select 1 from public.marketplace_opportunities where source_opportunity_id is not null and org_id = v_org), 'nenhum lead do CRM virou oportunidade vendável automaticamente');
  rep := rep || pg_temp.chk(pg_temp.err('select * from public.marketplace_opportunity_contacts') is not null, 'contato NÃO é consultável por query direta (nem pela gestão)');
  perform pg_temp.as_user(u_par);
  rep := rep || pg_temp.chk(pg_temp.err('select * from public.marketplace_opportunities') is null and (select count(*) from public.marketplace_opportunities) = 0, 'comprador não lê a tabela de oportunidades (só a listagem segura)');
  j := public.mkt_opp_list('{}'::jsonb);
  rep := rep || pg_temp.chk(jsonb_array_length(j) >= 1 and j::text not like '%31999990001%' and j::text not like '%Rua Exata%' and j::text not like '%Fictício%' and j::text not like '%a@demo.local%', 'listagem: sem nome, telefone, e-mail ou endereço exato antes da aquisição');
  rep := rep || pg_temp.chk((select cc ->> 'state' from jsonb_array_elements(j) cc where cc ->> 'id' = v_opp::text) = 'available' and (select (cc ->> 'cost_credits')::int from jsonb_array_elements(j) cc where cc ->> 'id' = v_opp::text) = 150 and (select (cc ->> 'cost_cents')::bigint from jsonb_array_elements(j) cc where cc ->> 'id' = v_opp::text) = 12000 and (select (cc ->> 'max_buyers')::int from jsonb_array_elements(j) cc where cc ->> 'id' = v_opp::text) = 2, 'card: disponível, 150 créditos (R$ 120,00), limite 2');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_get_contact(%L)', v_opp)) like '42501%', 'contato sem aquisição: negado');
  j := public.mkt_opp_detail(v_opp);
  rep := rep || pg_temp.chk((j ->> 'balance_credits')::int = 500 and (j ->> 'balance_after')::int = 350 and j ->> 'notice' like '%não garante contratação%', 'confirmação mostra saldo atual 500, posterior 350 e o aviso');

  -- ---------------- 5. desbloqueio atômico
  perform pg_temp.as_user(u_nohab);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_unlock(%L, ''u-nohab'')', v_opp)) like '42501%', 'sem habilitação: desbloqueio negado no servidor');
  perform pg_temp.as_user(u_b);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_unlock(%L, ''u-b-1'')', v_opp)) like '%incompatível%', 'parceiro de outra área/cidade: oportunidade INCOMPATÍVEL com a habilitação');
  perform pg_temp.as_user(u_par);
  j := public.mkt_opp_unlock(v_opp, 'u-par-1'); v_pur := (j ->> 'purchase_id')::uuid; v_deal := (j ->> 'deal_id')::uuid;
  rep := rep || pg_temp.chk(not (j ->> 'already_done')::boolean and (j ->> 'balance_after')::int = 350 and (public.mkt_my_wallet() ->> 'balance_credits')::int = 350, 'desbloqueio: −150 créditos (500 → 350)');
  j := public.mkt_opp_unlock(v_opp, 'u-par-1b');
  rep := rep || pg_temp.chk((j ->> 'already_done')::boolean and (public.mkt_my_wallet() ->> 'balance_credits')::int = 350 and (select count(*) from public.opportunity_purchases where opportunity_id = v_opp) = 1, 'clique repetido: devolve a aquisição, SEM nova cobrança');
  rep := rep || pg_temp.chk(public.mkt_get_contact(v_opp) ->> 'phone' = '31999990001', 'após a aquisição: contato liberado ao comprador');
  rep := rep || pg_temp.chk((select count(*) from public.marketplace_deals where purchase_id = v_pur) = 1 and (select s.key from public.marketplace_deals d join public.marketplace_deal_stages s on s.id = d.stage_id where d.id = v_deal) = 'acquired', 'CRM: item criado na etapa "Contato adquirido"');
  rep := rep || pg_temp.chk(not exists (select 1 from public.people where full_name = 'Paciente Fictício A') and not exists (select 1 from public.opportunities where title like '%Ortopedia%' and org_id = v_org), 'a compra NÃO cria paciente, pessoa nem oportunidade interna da HP');
  perform public.mkt_deal_move(v_deal, 'conversation'); perform public.mkt_deal_note_add(v_deal, 'Conversei por WhatsApp'); perform public.mkt_deal_task_set(v_deal, 'Ligar na sexta', now() + interval '2 days');
  rep := rep || pg_temp.chk((select s.key from public.marketplace_deals d join public.marketplace_deal_stages s on s.id = d.stage_id where d.id = v_deal) = 'conversation', 'etapa comercial avança');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_deal_move(%L, ''lost'')', v_deal)) like '%motivo da perda%', 'perda exige motivo');
  perform pg_temp.as_user(u_both);
  j := public.mkt_opp_unlock(v_opp, 'u-both-1');
  rep := rep || pg_temp.chk(pg_temp.own(format('select buyers_count::text from public.marketplace_opportunities where id = %L', v_opp)) = '2' and pg_temp.own(format('select status from public.marketplace_opportunities where id = %L', v_opp)) = 'exhausted', 'segundo comprador esgota a oportunidade (limite 2)') ;
  perform pg_temp.as_user(u_alu);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_unlock(%L, ''u-alu-1'')', v_opp)) like '%esgotada%' or pg_temp.err(format('select public.mkt_opp_unlock(%L, ''u-alu-1'')', v_opp)) like '%indisponível%', 'terceiro comprador: bloqueado (limite não ultrapassado)');
  rep := rep || pg_temp.chk((select count(*) from public.marketplace_deals) = 0 and (select count(*) from public.opportunity_purchases) = 0 and pg_temp.err(format('select public.mkt_get_contact(%L)', v_opp)) like '42501%', 'isolamento ENTRE compradores da mesma organização: o aluno não vê CRM, aquisições nem contato dos outros');
  perform pg_temp.as_user(u_par);
  rep := rep || pg_temp.chk((select count(*) from public.marketplace_deals) = 1 and (select count(*) from public.marketplace_deal_events where buyer_person_id = pe_par) >= 3, 'cada comprador vê só o PRÓPRIO CRM e histórico');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((select count(*) from public.marketplace_deals) = 0, 'nem a gestão lê o CRM privado do comprador (notas e conversas)');
  perform pg_temp.as_user(u_org2);
  rep := rep || pg_temp.chk(pg_temp.err('select public.mkt_opp_list()') like '42501%' and pg_temp.err(format('select public.mkt_opp_detail(%L)', v_opp)) is not null, 'outra organização: sem acesso à listagem nem ao detalhe');
  reset role;
  raise exception 'RELATORIO_N21_PARTE1%', rep;
end $$;
