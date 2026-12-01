-- NOVO — N22: HP Oportunidades — revisão/estorno em créditos, suspensão, matrícula vencida, chargeback, ajustes compensatórios, expiração/retirada, indicadores e benefícios desligados. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', u::text, true); end $$;
create or replace function pg_temp.own(sql text) returns text language plpgsql security definer as $$ declare r text; begin execute sql into r; return r; end $$;
do $$
declare
  rep text := ''; v_opp3 uuid; v_org uuid; j jsonb; v_course uuid; v_ent uuid; pk uuid; v_ord uuid; v_ref text; v_opp uuid; v_opp2 uuid; v_pur uuid; v_rv uuid; v_deal uuid; v_cb uuid; v_w uuid; e1 uuid; e2 uuid; bal0 bigint; v_led bigint;
  u_mgr uuid := gen_random_uuid(); u_fin uuid := gen_random_uuid(); u_a uuid := gen_random_uuid(); u_b uuid := gen_random_uuid(); pe_a uuid; pe_b uuid;
begin
  select id into v_org from public.organizations where slug = 'hp-group';
  insert into auth.users (id, aud, role, email, email_confirmed_at) values (u_mgr, 'authenticated', 'authenticated', 'mgr@n22.local', now()), (u_fin, 'authenticated', 'authenticated', 'fin@n22.local', now()),
    (u_a, 'authenticated', 'authenticated', 'a@n22.local', now()), (u_b, 'authenticated', 'authenticated', 'b@n22.local', now());
  insert into public.people (org_id, full_name) values (v_org, 'Parceiro A N22'), (v_org, 'Aluno B N22');
  select id into pe_a from public.people where full_name = 'Parceiro A N22' and org_id = v_org order by created_at desc limit 1; select id into pe_b from public.people where full_name = 'Aluno B N22' and org_id = v_org order by created_at desc limit 1;
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'G'), (u_fin, v_org, null, 'F'), (u_a, v_org, pe_a, 'A'), (u_b, v_org, pe_b, 'B');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null), (v_org, u_fin, 'finance', null), (v_org, u_a, 'partner', null), (v_org, u_b, 'member', null);
  insert into public.partner_profiles (person_id, org_id, status, approved_at) values (pe_a, v_org, 'active', now());
  insert into public.courses (org_id, title, slug, status) values (v_org, 'Curso N22', 'curso-n22-x', 'published') returning id into v_course;
  insert into public.entitlements (org_id, person_id, course_id, source) values (v_org, pe_b, v_course, 'manual') returning id into v_ent;
  update public.marketplace_settings set module_enabled = true, sandbox_payments_enabled = true where org_id = v_org;
  select id into pk from public.credit_packages where org_id = v_org and code = 'p500';
  insert into public.marketplace_enablements (org_id, person_id, status, council_number, council_uf, areas, service_cities, modalities, decided_at) values
    (v_org, pe_a, 'approved', '1', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now()), (v_org, pe_b, 'approved', '2', 'MG', array['Ortopedia'], array['Belo Horizonte/MG'], array['presencial'], now());
  select id into e1 from public.marketplace_enablements where person_id = pe_a; select id into e2 from public.marketplace_enablements where person_id = pe_b;

  -- opp1 (150 créditos, 3 compradores) e opp2 (300 créditos, exclusiva)
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  v_opp := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","publishable":["region"],"region_label":"Centro","cost_tier_code":"basic","contact_name":"Contato Demo 1","phone":"31988880001","is_demo":true}'::jsonb);
  perform public.mkt_opp_authorization_record(v_opp, 'Demo', 'form', 'proto-1', true, 3, null); perform public.mkt_opp_set_status(v_opp, 'in_review'); perform public.mkt_opp_set_status(v_opp, 'approved', 'conferido'); perform public.mkt_opp_set_status(v_opp, 'published');
  v_opp2 := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","cost_tier_code":"premium","max_buyers":1,"contact_name":"Contato Demo 2","phone":"31988880002","is_demo":true}'::jsonb);
  perform public.mkt_opp_authorization_record(v_opp2, 'Demo', 'form', 'proto-2', true, 1, null); perform public.mkt_opp_set_status(v_opp2, 'in_review'); perform public.mkt_opp_set_status(v_opp2, 'approved', 'conferido'); perform public.mkt_opp_set_status(v_opp2, 'published');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_set_status(%L, ''published'')', v_opp)) like '%transição inválida%', 'transição inválida (publicada → publicada) é recusada');
  v_opp3 := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","cost_tier_code":"basic","contact_name":"Contato Demo 3","phone":"31988880003","is_demo":true}'::jsonb);
  perform public.mkt_opp_authorization_record(v_opp3, 'Demo', 'form', 'proto-3', true, 3, null); perform public.mkt_opp_set_status(v_opp3, 'in_review'); perform public.mkt_opp_set_status(v_opp3, 'approved', 'conferido'); perform public.mkt_opp_set_status(v_opp3, 'published');
  -- sem autorização vigente por limite: authorization max_partners < max_buyers
  v_cb := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","cost_tier_code":"basic","max_buyers":3,"contact_name":"X","phone":"31977770000"}'::jsonb);
  perform public.mkt_opp_authorization_record(v_cb, 'Demo', 'form', 'p', true, 1, null); perform public.mkt_opp_set_status(v_cb, 'in_review'); perform public.mkt_opp_set_status(v_cb, 'approved', 'ok');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_set_status(%L, ''published'')', v_cb)) like '%autorização vigente%', 'autorização com limite de parceiros MENOR que o da oportunidade não permite publicar');

  -- compra: A recarrega 500 (sandbox) e desbloqueia opp1
  perform pg_temp.as_user(u_a);
  j := public.credit_order_create(pk, 'n22-a-1'); perform public.credit_sandbox_pay((j ->> 'order_id')::uuid); v_ord := (j ->> 'order_id')::uuid;
  j := public.mkt_opp_unlock(v_opp, 'n22-u1'); v_pur := (j ->> 'purchase_id')::uuid; v_deal := (j ->> 'deal_id')::uuid;
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits')::int = 350, 'A: recarga 500 − custo 150 = 350');

  -- ---------------- revisão em créditos
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_review_request(%L, ''nao_fechou'', ''não fechou'')', v_pur)) like '%não previsto%', 'ausência de fechamento NÃO é motivo de revisão (critério fora da política)');
  v_rv := public.mkt_review_request(v_pur, 'wrong_contact', 'telefone não existe');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_review_request(%L, ''duplicate'', ''x'')', v_pur)) like '%já existe uma solicitação%', 'uma solicitação por aquisição');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_review_resolve(%L, true, ''ok'')', v_rv)) like '%sem permissão%', 'comprador não decide a própria revisão');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_review_resolve(%L, true, '' '')', v_rv)) like '%justificativa%', 'decisão exige justificativa');
  j := public.mkt_review_resolve(v_rv, true, 'Telefone confirmado como inexistente');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits')::int = 500 and pg_temp.err(format('select public.mkt_get_contact(%L)', v_opp)) like '42501%', 'estorno aprovado: +150 créditos (lançamento próprio no extrato) e acesso ao contato REVOGADO');
  rep := rep || pg_temp.chk((select count(*) from public.credit_ledger where entry_type = 'opportunity_refund' and related_ledger_id is not null) = 1 and (select count(*) from public.credit_ledger where entry_type = 'consumption') = 1, 'extrato preserva a compra e o estorno como lançamentos distintos (nada editado)');
  rep := rep || pg_temp.chk(pg_temp.own(format('select buyers_count::text from public.marketplace_opportunities where id = %L', v_opp)) = '0' and (select s.key from public.marketplace_deals d join public.marketplace_deal_stages s on s.id = d.stage_id where d.id = v_deal) = 'lost', 'vaga reaberta e item do CRM encerrado como "estornado"');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_unlock(%L, ''n22-u1-again'')', v_opp)) like '%estornado%', 'contato estornado não pode ser comprado de novo pelo mesmo comprador');

  -- ---------------- exclusiva: B (aluno) compra opp2 (300) depois de recarregar 500
  perform pg_temp.as_user(u_b);
  j := public.credit_order_create(pk, 'n22-b-1'); perform public.credit_sandbox_pay((j ->> 'order_id')::uuid);
  j := public.mkt_opp_unlock(v_opp2, 'n22-u2');
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits')::int = 200 and pg_temp.own(format('select status from public.marketplace_opportunities where id = %L', v_opp2)) = 'exhausted', 'exclusiva: 1 comprador esgota; aluno habilitado compra e usa');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_unlock(%L, ''n22-u3'')', v_opp2)) is not null, 'exclusiva já vendida: segundo comprador bloqueado');

  -- ---------------- matrícula vencida: saldo preservado, novas compras/aquisições bloqueadas
  reset role; update public.entitlements set valid_until = now() - interval '1 day', valid_from = now() - interval '10 days' where id = v_ent;
  set local role authenticated; perform pg_temp.as_user(u_b);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk(not (j ->> 'enrollment_active')::boolean and not (j ->> 'can_buy_credits')::boolean and j -> 'reasons' ? 'no_partnership_or_enrollment', 'matrícula vencida (sem parceria): não compra nem adquire mais');
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits')::int = 200 and (select count(*) from public.credit_ledger) >= 2, 'matrícula vencida: saldo e extrato PRESERVADOS');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.credit_order_create(%L, ''n22-b-2'')', pk)) like '42501%', 'matrícula vencida: nova recarga recusada');
  rep := rep || pg_temp.chk(public.mkt_my_deals() -> 0 ->> 'has_access' = 'true' and public.mkt_get_contact(v_opp2) ->> 'phone' = '31988880002', 'o que já foi adquirido segue acessível após o vencimento da matrícula');

  -- ---------------- suspensão: bloqueia novas aquisições, preserva saldo/histórico, mostra motivo e canal
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_enablement_suspend(%L, ''Registro vencido'', '''')', e1)) like '%canal%', 'suspensão exige motivo E canal de resolução');
  perform public.mkt_enablement_suspend(e1, 'Registro profissional com pendência', 'parcerias@hpfisioterapia.com.br');
  perform pg_temp.as_user(u_a);
  j := public.mkt_my_status();
  rep := rep || pg_temp.chk(j ->> 'enablement_status' = 'suspended' and j -> 'enablement' ->> 'suspended_reason' like 'Registro%' and j -> 'enablement' ->> 'resolution_channel' like '%@%' and not (j ->> 'can_acquire')::boolean, 'suspenso: motivo e canal visíveis; NOVAS aquisições bloqueadas');
  rep := rep || pg_temp.chk((public.mkt_my_wallet() ->> 'balance_credits')::int = 500 and pg_temp.err(format('select public.mkt_opp_unlock(%L, ''n22-susp'')', v_opp3)) like '42501%' and pg_temp.err(format('select public.credit_order_create(%L, ''n22-susp2'')', pk)) like '42501%', 'suspenso: saldo preservado; compra e desbloqueio recusados');
  perform pg_temp.as_user(u_mgr); perform public.mkt_enablement_reinstate(e1);
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk((public.mkt_my_status() ->> 'can_acquire')::boolean, 'reativada: volta a poder adquirir');

  -- ---------------- reembolso financeiro, chargeback e ajustes (permissão específica)
  select id into v_w from public.credit_wallets where person_id = pe_a;
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_wallet_adjust(%L, 50, ''cortesia'', ''adj-1'')', v_w)) like '%permissão financeira%', 'gestor SEM a permissão financeira não ajusta saldo');
  perform public.mkt_permission_set(u_fin, true);
  perform pg_temp.as_user(u_fin);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_wallet_adjust(%L, 50, '' '', ''adj-2'')', v_w)) like '%motivo%', 'ajuste exige motivo');
  v_led := public.mkt_wallet_adjust(v_w, 50, 'Compensação por indisponibilidade do pagamento', 'adj-3');
  rep := rep || pg_temp.chk(public.mkt_wallet_adjust(v_w, 50, 'Compensação por indisponibilidade do pagamento', 'adj-3') = v_led and pg_temp.own(format('select balance_credits::text from public.credit_wallets where id = %L', v_w)) = '550', 'ajuste: lançamento compensatório com motivo e autor; repetir a chave não duplica (saldo 550)');
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_wallet_adjust(%L, -99999, ''teste'', ''adj-4'')', v_w)) like '%saldo insuficiente%', 'ajuste nunca deixa o saldo negativo');
  perform pg_temp.as_user(u_mgr); perform public.mkt_permission_set(u_fin, false); perform pg_temp.as_user(u_fin);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_wallet_adjust(%L, 5, ''x'', ''adj-5'')', v_w)) like '%permissão financeira%', 'permissão revogada: ajuste volta a ser negado');
  perform pg_temp.as_user(u_mgr); perform public.mkt_permission_set(u_fin, true); perform pg_temp.as_user(u_fin);
  -- chargeback após consumo: pedido v_ord (500) — A tem 550 → debita 500 (sobra) e bloqueia
  reset role; set local role service_role;
  j := public.credit_webhook_ingest('sandbox', 'n22-cb', 'payment.chargeback', (select provider_ref from public.credit_payment_orders where id = v_ord), now(), 40000, 'BRL', 'hp-sandbox:' || v_org);
  reset role;
  rep := rep || pg_temp.chk(j ->> 'status' = 'processed' and (select acquisition_blocked from public.marketplace_enablements where id = e1) and (select balance_credits from public.credit_wallets where id = v_w) = 50, 'chargeback: débito dos créditos da recarga (550 − 500 = 50), ocorrência registrada e NOVAS aquisições bloqueadas');
  rep := rep || pg_temp.chk((select kind || ':' || shortfall_credits from public.credit_chargebacks where order_id = v_ord) = 'chargeback:0' and (select count(*) from public.credit_ledger where entry_type = 'chargeback') = 1, 'ocorrência de chargeback no tratamento administrativo; histórico preservado');
  set local role authenticated; perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(not (public.mkt_my_status() ->> 'can_acquire')::boolean and pg_temp.err(format('select public.mkt_opp_unlock(%L, ''n22-cbk'')', v_opp3)) like '42501%', 'bloqueado por chargeback: não adquire; saldo e histórico ficam');
  perform pg_temp.as_user(u_fin); perform public.mkt_chargeback_resolve((select id from public.credit_chargebacks where order_id = v_ord), 'Cobrança regularizada com o comprador', true);
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk((public.mkt_my_status() ->> 'can_acquire')::boolean, 'chargeback tratado: bloqueio removido por decisão administrativa');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((select count(*) from public.mkt_wallet_reconcile()) = 0, 'reconciliação: 0 divergências depois de estornos, ajustes e chargeback');

  -- ---------------- expiração e retirada
  v_cb := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","cost_tier_code":"basic","contact_name":"Y","phone":"31977771111","is_demo":true}'::jsonb);
  perform public.mkt_opp_authorization_record(v_cb, 'Demo', 'form', 'p3', true, 3, null); perform public.mkt_opp_set_status(v_cb, 'in_review'); perform public.mkt_opp_set_status(v_cb, 'approved', 'ok'); perform public.mkt_opp_set_status(v_cb, 'published');
  reset role; update public.marketplace_opportunities set expires_at = now() - interval '1 minute' where id = v_cb;
  set local role authenticated; perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_unlock(%L, ''n22-exp'')', v_cb)) like '%encerrada%', 'oportunidade vencida: desbloqueio recusado');
  perform pg_temp.as_user(u_mgr); rep := rep || pg_temp.chk(public.mkt_opp_expire_due() >= 1, 'rotina de expiração encerra as vencidas');
  v_opp2 := public.mkt_opp_save(null, '{"area":"Ortopedia","modality":"presencial","city":"Belo Horizonte","state":"MG","cost_tier_code":"basic","contact_name":"Z","phone":"31977772222","is_demo":true}'::jsonb);
  v_pur := public.mkt_opp_authorization_record(v_opp2, 'Demo', 'form', 'p4', true, 3, null); perform public.mkt_opp_set_status(v_opp2, 'in_review'); perform public.mkt_opp_set_status(v_opp2, 'approved', 'ok'); perform public.mkt_opp_set_status(v_opp2, 'published');
  perform public.mkt_opp_authorization_revoke(v_pur, 'Paciente retirou a autorização');
  rep := rep || pg_temp.chk(pg_temp.own(format('select status from public.marketplace_opportunities where id = %L', v_opp2)) = 'withdrawn', 'autorização revogada: oportunidade retirada automaticamente');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_opp_unlock(%L, ''n22-wd'')', v_opp2)) is not null, 'retirada: não é mais adquirível');

  -- ---------------- indicadores: sem inventar, sandbox separado
  perform pg_temp.as_user(u_a);
  j := public.mkt_kpis_partner(current_date - 30, current_date, 'real');
  rep := rep || pg_temp.chk(not (j ->> 'has_data')::boolean and j -> 'conversion_rate' -> 'value' = 'null'::jsonb and j -> 'cost_per_conversion' -> 'value_credits' = 'null'::jsonb, 'modo REAL sem dados: has_data=false e taxas = null (nunca zero inventado)');
  j := public.mkt_kpis_partner(current_date - 30, current_date, 'sandbox');
  rep := rep || pg_temp.chk((j ->> 'contacts_acquired')::int = 0 and (j ->> 'reviews_refunded')::int = 1 and (j -> 'conversion_rate' ->> 'denominator')::int = 0 and j -> 'conversion_rate' -> 'value' = 'null'::jsonb, 'sandbox: 0 aquisições líquidas, 1 estornada; taxa de conversão null (denominador 0)');
  perform pg_temp.as_user(u_mgr);
  j := public.mkt_kpis_admin(current_date - 30, current_date, 'real');
  rep := rep || pg_temp.chk(not (j ->> 'has_data')::boolean and (j -> 'revenue_received' ->> 'cents')::bigint = 0 and (j -> 'credits_in_circulation' ->> 'credits')::bigint = 0, 'admin em modo real: simulações NÃO alimentam receita nem saldo em circulação');
  j := public.mkt_kpis_admin(current_date - 30, current_date, 'sandbox');
  rep := rep || pg_temp.chk((j -> 'revenue_received' ->> 'cents')::bigint >= 80000 and (j -> 'buyers_participation' ->> 'both')::int = 0 and j -> 'capture_cost_and_margin' -> 'value' = 'null'::jsonb and (j -> 'review_rate' ->> 'numerator')::int = 1, 'admin em modo sandbox: receita simulada, revisão 1, margem/captação = null (sem dado completo)');
  perform pg_temp.as_user(u_a);
  rep := rep || pg_temp.chk(pg_temp.err(format('select public.mkt_kpis_admin(current_date - 30, current_date)')) like '%sem permissão%', 'comprador não lê indicadores administrativos');
  raise exception 'RELATORIO_N22%', rep;
end $$;
