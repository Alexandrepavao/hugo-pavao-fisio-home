-- NOVO — N76: HP Chat Sprint 02.7 (migration 263) — conciliação financeira: faturas, motor de estados, ajustes, fechamento e propostas de lançamento. Transação sempre desfeita. Somente Dev/teste.
create or replace function pg_temp.chk(ok boolean, msg text) returns text language sql as $$ select format(E'\n[%s] %s', case when coalesce(ok, false) then 'OK' else 'FALHA' end, msg) $$;
create or replace function pg_temp.err(sql text) returns text language plpgsql as $$ begin execute sql; return null; exception when others then return sqlstate || ': ' || sqlerrm; end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
-- envia uma mensagem (como o servidor faz) e registra o aceite da Meta

create or replace function pg_temp.led(p_org uuid, p_unit uuid, p_acc uuid, p_day date, p_cat text, p_n int, p_est bigint, p_cls bigint) returns void language plpgsql as $$
begin
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, est_category, meta_category, est_micros, est_done_at, cls_micros, cls_done_at, is_free, bucket_at)
    select p_org, p_acc, p_unit, 'wamid.N76' || gen_random_uuid()::text, case when p_cls is null then 'estimado' else 'classificado' end, coalesce(p_cls, p_est), p_cat, case when p_cls is null then null else p_cat end, p_est, now(), p_cls, case when p_cls is null then null else now() end, false,
           ((p_day::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo') from generate_series(1, p_n);
end $$;

create or replace function pg_temp.inv(p_acc text, p_num text, p_from date, p_to date, p_orig numeric, p_taxes numeric, p_credits numeric, p_adj numeric, p_total numeric, p_cur text default 'BRL', p_fx numeric default null, p_doc jsonb default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('account', p_acc, 'number', p_num, 'period_from', p_from, 'period_to', p_to, 'issue_date', p_to + 1, 'due_date', p_to + 15, 'currency', p_cur, 'original', p_orig, 'taxes', p_taxes, 'credits', p_credits, 'adjustments', p_adj, 'total', p_total,
    'fx_rate', p_fx, 'fx_source', case when p_cur <> 'BRL' then 'Banco Central (PTAX) — teste' end, 'fx_date', case when p_cur <> 'BRL' then p_to end, 'document', p_doc)) $$;
create or replace function pg_temp.st(j jsonb, p date) returns text language sql as $$ select x ->> 'status' from jsonb_array_elements(j) x where (x ->> 'period')::date = p $$;

do $$
declare
  v_org uuid; v_org2 uuid; uA uuid; uB uuid; acA uuid; acB uuid; rep text := ''; j jsonb; r jsonb; d jsonb; pid uuid; pid3 uuid; inv1 uuid; inv2 uuid; inv3 uuid; inv4 uuid; inv5 uuid; k uuid;
  u_mgr uuid := gen_random_uuid(); u_ops uuid := gen_random_uuid(); u_sales uuid := gen_random_uuid(); u_fin uuid := gen_random_uuid(); u_mgr2 uuid := gen_random_uuid();
  v_cur date := date_trunc('month', now() at time zone 'America/Sao_Paulo')::date;
  m1 date := (v_cur - interval '1 month')::date; m2 date := (v_cur - interval '2 month')::date; m3 date := (v_cur - interval '3 month')::date; m4 date := (v_cur - interval '4 month')::date; m6 date := (v_cur - interval '6 month')::date;
  st1 text; st2 text; e1 date; e2 date; e3 date; e4 date; e6 date; sha text := repeat('ab', 32); sha2 text := repeat('cd', 32); doc_path text;
begin
  e1 := (m1 + interval '1 month - 1 day')::date; e2 := (m2 + interval '1 month - 1 day')::date; e3 := (m3 + interval '1 month - 1 day')::date; e4 := (m4 + interval '1 month - 1 day')::date; e6 := (m6 + interval '1 month - 1 day')::date;
  insert into public.organizations (name, slug) values ('Org N76', 'n76-org') returning id into v_org; insert into public.organizations (name, slug) values ('Outra org N76', 'n76-outra') returning id into v_org2;
  insert into public.chat_billing_account (org_id) values (v_org), (v_org2) on conflict do nothing;
  insert into public.units (org_id, name, slug) values (v_org, 'Unidade N76A', 'n76-a') returning id into uA; insert into public.units (org_id, name, slug) values (v_org, 'Unidade N76B', 'n76-b') returning id into uB;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org, uA, '760000000000001', '860000000000001', 'Número N76 A') returning id into acA;
  insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, label) values (v_org, uB, '760000000000002', '860000000000001', 'Número N76 B') returning id into acB;
  insert into auth.users (id, aud, role, email) values (u_mgr,'authenticated','authenticated','m@n76.local'),(u_ops,'authenticated','authenticated','o@n76.local'),(u_sales,'authenticated','authenticated','s@n76.local'),(u_fin,'authenticated','authenticated','f@n76.local'),(u_mgr2,'authenticated','authenticated','m2@n76.local');
  insert into public.user_accounts (user_id, org_id, person_id, display_name) values (u_mgr, v_org, null, 'Gestor N76'),(u_ops, v_org, null, 'Operações N76'),(u_sales, v_org, null, 'Comercial N76'),(u_fin, v_org, null, 'Financeiro N76'),(u_mgr2, v_org2, null, 'Gestor org2 N76');
  insert into public.role_assignments (org_id, user_id, role, unit_id) values (v_org, u_mgr, 'manager', null),(v_org, u_ops, 'ops_admin', null),(v_org, u_sales, 'sales', null),(v_org, u_fin, 'finance', null),(v_org2, u_mgr2, 'manager', null);
  -- razão do mês anterior (m1): 14 mensagens; 13 classificadas e 1 só estimada
  perform pg_temp.led(v_org, uA, acA, m1 + 4, 'utility', 10, 35000, 35000); perform pg_temp.led(v_org, uB, acB, m1 + 11, 'marketing', 3, 321700, 321700); perform pg_temp.led(v_org, uA, acA, m1 + 19, 'marketing', 1, 321700, null);
  perform pg_temp.led(v_org, uA, acA, m2 + 2, 'marketing', 1, 321700, 321700);
  perform pg_temp.led(v_org, uA, acA, m3 + 4, 'utility', 2, 35000, 35000); perform pg_temp.led(v_org, uB, acB, m3 + 19, 'utility', 5, 35000, 35000);

  -- ============ 1) ESTRUTURA, PERMISSÕES E ISOLAMENTO
  rep := rep || pg_temp.chk((select count(*) from pg_class where oid in ('public.chat_recon_settings'::regclass,'public.chat_invoices'::regclass,'public.chat_reconciliations'::regclass,'public.chat_recon_adjustments'::regclass,'public.chat_recon_events'::regclass,'public.chat_expense_proposals'::regclass,'public.chat_expense_proposal_lines'::regclass) and relrowsecurity) = 7
    and not has_table_privilege('authenticated', 'public.chat_invoices', 'select') and not has_table_privilege('authenticated', 'public.chat_reconciliations', 'insert') and not has_table_privilege('anon', 'public.chat_expense_proposals', 'select'), 'as 7 tabelas têm RLS e ninguém acessa direto');
  rep := rep || pg_temp.chk(not has_function_privilege('anon', 'public.chat_invoice_import(jsonb)', 'execute') and has_function_privilege('authenticated', 'public.chat_recon_overview(int)', 'execute') and not has_function_privilege('authenticated', 'private.chat_recon_calc(uuid,date)', 'execute'), 'permissões de execução (o cálculo interno não é exposto)');
  rep := rep || pg_temp.chk((select not b.public and b.file_size_limit = 10485760 from storage.buckets b where b.id = 'chat-finance-docs') and (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'chat_fin_docs_%') = 3, 'bucket de documentos é privado, com limite de 10 MB e 3 políticas');
  set local role authenticated;
  perform pg_temp.as_user(u_sales);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_recon_overview(3)$q$) like '42501%' and pg_temp.err($q$select public.chat_invoice_list()$q$) like '42501%' and pg_temp.err($q$select public.chat_expense_proposals_list()$q$) like '42501%'
    and pg_temp.err(format($q$select public.chat_invoice_import(%L)$q$, pg_temp.inv('X', 'N1', m1, e1, 1, 0, 0, 0, 1))) like '42501%' and pg_temp.err($q$select public.chat_recon_settings_get()$q$) like '42501%', 'comercial não acessa a conciliação');
  perform pg_temp.as_user(u_fin);
  rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_recon_overview(3)$q$) like '42501%' and pg_temp.err($q$select public.chat_recon_close(current_date, 'x')$q$) like '42501%' and pg_temp.err($q$select public.chat_expense_proposal_convert(gen_random_uuid())$q$) like '42501%',
    'papel de financeiro, sem ser administrador do HP Chat, também não acessa (o HP Chat continua restrito a administradores)');

  -- ============ 2) ESTADOS DO MÊS ANTES DA FATURA
  perform pg_temp.as_user(u_mgr); j := public.chat_recon_overview(12);
  rep := rep || pg_temp.chk(jsonb_array_length(j) = 12 and (j -> 0 ->> 'period')::date = v_cur and pg_temp.st(j, v_cur) = 'aguardando_dados' and pg_temp.st(j, m1) = 'aguardando_fatura' and pg_temp.st(j, m2) = 'aguardando_fatura' and pg_temp.st(j, m4) = 'aguardando_dados',
    'mês atual sem dados = aguardando dados; meses passados com consumo e sem fatura = aguardando fatura');
  rep := rep || pg_temp.chk((select (x ->> 'estimate_micros')::bigint = 1636800 and (x ->> 'classified_micros')::bigint = 1315100 and (x -> 'classified_coverage_pct')::numeric = 92.9 and x -> 'pending' ->> 0 like 'Mês encerrado sem fatura%' from jsonb_array_elements(j) x where (x ->> 'period')::date = m1),
    'valores do mês 1 (estimado, classificado, cobertura) e pendência “sem fatura”');
  reset role; perform pg_temp.led(v_org, uA, acA, (now() at time zone 'America/Sao_Paulo')::date, 'marketing', 1, 321700, null);
  set local role authenticated; perform pg_temp.as_user(u_mgr); rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(2), v_cur) = 'estimado', 'mês atual só com estimativa = estimado');
  reset role; update public.chat_message_cost set cls_micros = 321700, cls_done_at = now(), level = 'classificado' where org_id = v_org and cls_done_at is null and bucket_at >= (v_cur::timestamp at time zone 'America/Sao_Paulo');
  set local role authenticated; perform pg_temp.as_user(u_mgr); rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(2), v_cur) = 'classificado', 'tudo classificado pela Meta = classificado');
  reset role; insert into public.chat_meta_pricing (org_id, simulated, granularity, start_at, end_at, country, category, pricing_type, volume, cost_micros)
    values (v_org, false, 'DAILY', (((now() at time zone 'America/Sao_Paulo')::date)::timestamp + interval '12 hours') at time zone 'America/Sao_Paulo', (((now() at time zone 'America/Sao_Paulo')::date)::timestamp + interval '13 hours') at time zone 'America/Sao_Paulo', 'BR', 'marketing', 'regular', 1, null);
  set local role authenticated; perform pg_temp.as_user(u_mgr); rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(2), v_cur) = 'classificado', 'custo da Meta incompleto (nulo) não confere o mês');
  reset role; update public.chat_meta_pricing set cost_micros = 321700 where org_id = v_org; set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(2), v_cur) = 'conferido_analytics', 'custo da Meta dentro da tolerância da estimativa = conferido com analytics');

  -- ============ 3) IMPORTAÇÃO DE FATURAS: validações, duplicidade, câmbio, arredondamento, documento
  r := public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-001', m1, e1, 1.70, 0.17, 0.05, 0, 1.82)); inv1 := (r ->> 'invoice_id')::uuid;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (r ->> 'competence')::date = m1 and r ->> 'status' = 'conciliado', 'fatura em reais, mês inteiro e dentro da tolerância → conciliado');
  reset role; rep := rep || pg_temp.chk((select original_brl_micros = 1700000 and credits_brl_micros = 50000 and taxes_brl_micros = 170000 and net_brl_micros = 1650000 and total_brl_micros = 1820000 and fx_rate = 1 from public.chat_invoices where id = inv1),
    'composição em micros inteiros: original 1,70 − créditos 0,05 = líquido 1,65; com impostos 1,82');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_recon_detail(m1) -> 'calc';
  rep := rep || pg_temp.chk((j -> 'invoices' ->> 'net_micros')::bigint = 1650000 and (j -> 'window' ->> 'reference_micros')::bigint = 1636800 and (j ->> 'remaining_micros')::bigint = 13200 and (j ->> 'tolerance_micros')::bigint = 50000 and (j ->> 'within_tolerance')::boolean
    and (j -> 'invoices' ->> 'covered_days')::int = (j -> 'invoices' ->> 'days')::int and not (j -> 'invoices' ->> 'partial')::boolean, 'diferença restante de 0,0132 dentro da tolerância de 0,05; todos os dias cobertos');
  rep := rep || pg_temp.chk((public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-001', m1, e1, 1.70, 0.17, 0.05, 0, 1.82)) ->> 'reason') = 'duplicada' and (public.chat_invoice_import(pg_temp.inv(' ba-n76 ', 'inv-n76-001', m1, e1, 9, 0, 0, 0, 9)) ->> 'reason') = 'duplicada',
    'importar de novo a mesma fatura (ou com caixa/espaços diferentes) é recusado');
  rep := rep || pg_temp.chk((public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-X1', m1, e2, 1, 0, 0, 0, 1)) ->> 'reason') = 'periodo' and (public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-X2', m1, e1, 1, 0, 0, 0, 2)) ->> 'reason') = 'total'
    and (public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-X3', m1, e1, 1, 0, 0, 0, 1, 'USD')) ->> 'reason') = 'cambio' and (public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV N76', m1, e1, 1, 0, 0, 0, 1)) ->> 'reason') = 'identificacao'
    and (public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-X4', m1, e1, 1, 0, -1, 0, 0)) ->> 'reason') = 'valor' and (public.chat_invoice_import('{"number":"A1"}'::jsonb) ->> 'reason') in ('formato', 'identificacao'),
    'período em dois meses, total que não confere, moeda sem câmbio, número inválido, crédito negativo e dados incompletos são recusados');
  rep := rep || pg_temp.chk(jsonb_array_length(public.chat_invoice_list()) = 1, 'nada foi gravado pelas tentativas recusadas');
  r := public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-002', m2, e2, 2.00, 0, 0, 0, 2.00)); inv2 := (r ->> 'invoice_id')::uuid; rep := rep || pg_temp.chk(r ->> 'status' = 'divergente', 'consumo de 0,3217 contra fatura de 2,00 = divergente');
  r := public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-003', m3, m3 + 14, 0.07, 0, 0, 0, 0.07)); inv3 := (r ->> 'invoice_id')::uuid; j := public.chat_recon_detail(m3) -> 'calc';
  rep := rep || pg_temp.chk(r ->> 'status' = 'parcialmente_conciliado' and (j -> 'invoices' ->> 'covered_days')::int = 15 and (j -> 'window' ->> 'reference_micros')::bigint = 70000 and (j -> 'window' ->> 'messages')::int = 2 and (j ->> 'remaining_micros')::bigint = 0 and (j -> 'ledger' ->> 'messages')::int = 7,
    'fatura de 15 dias: compara só as mensagens da janela (2 de 7) e fica parcialmente conciliada');
  r := public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-004', m4, e4, 0.333333, 0, 0, 0, 0.333333, 'USD', 5.1234)); inv4 := (r ->> 'invoice_id')::uuid;
  reset role; rep := rep || pg_temp.chk((select original_brl_micros = 1707798 and fx_rate = 5.1234 and fx_source is not null and total_micros = 333333 and currency = 'USD' from public.chat_invoices where id = inv4),
    'dólar: 0,333333 × 5,1234 = 1.707.798 micros (arredondado uma vez e congelado, com a fonte do câmbio)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-X5', m4, e4, 1.0000005, 0, 0, 0, 1.000001)) ->> 'ok')::boolean, 'valor com 7 casas decimais é aceito e arredondado para micros inteiros');
  reset role; rep := rep || pg_temp.chk((select original_micros = 1000001 from public.chat_invoices where invoice_number = 'INV-N76-X5'), 'sem erro de ponto flutuante (1,0000005 → 1.000.001)');
  doc_path := v_org::text || '/n76-fatura.pdf'; insert into storage.objects (bucket_id, name) values ('chat-finance-docs', doc_path);
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-005', m6, e6, 0.5, 0, 0, 0, 0.5, 'BRL', null, jsonb_build_object('path', v_org::text || '/nao-existe.pdf', 'sha256', sha))) ->> 'reason') = 'documento'
    and (public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-005', m6, e6, 0.5, 0, 0, 0, 0.5, 'BRL', null, jsonb_build_object('path', v_org2::text || '/n76-fatura.pdf', 'sha256', sha))) ->> 'reason') = 'documento', 'documento inexistente ou de outra organização é recusado');
  r := public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-005', m6, e6, 0.5, 0, 0, 0, 0.5, 'BRL', null, jsonb_build_object('path', doc_path, 'sha256', sha, 'name', 'fatura.pdf', 'size', 1234, 'mime', 'application/pdf'))); inv5 := (r ->> 'invoice_id')::uuid;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'fatura com documento é importada');
  rep := rep || pg_temp.chk((public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-006', m6, e6, 0.5, 0, 0, 0, 0.5, 'BRL', null, jsonb_build_object('path', doc_path, 'sha256', sha))) ->> 'reason') = 'duplicada'
    and (public.chat_invoice_check('OUTRA', 'ZZZ', sha) ->> 'by') = 'documento' and not (public.chat_invoice_check('OUTRA', 'ZZZ', sha2) ->> 'duplicate')::boolean, 'o mesmo documento (pelo SHA-256) não entra duas vezes, mesmo com outro número');
  -- políticas do bucket privado: gestor grava e lê na pasta da própria organização; outra organização e papéis sem permissão não
  perform pg_temp.as_user(u_mgr);
  st1 := pg_temp.err(format($q$insert into storage.objects (bucket_id, name) values ('chat-finance-docs', %L)$q$, v_org::text || '/politica-ok.pdf'));
  st2 := pg_temp.err(format($q$insert into storage.objects (bucket_id, name) values ('chat-finance-docs', %L)$q$, v_org2::text || '/politica-fora.pdf'));
  rep := rep || pg_temp.chk(st1 is null and st2 like '42501%' and exists (select 1 from storage.objects where bucket_id = 'chat-finance-docs' and name = v_org::text || '/politica-ok.pdf'), 'bucket privado: gestor grava e lê na pasta da própria organização e não grava na de outra');
  perform pg_temp.as_user(u_sales);
  rep := rep || pg_temp.chk(pg_temp.err(format($q$insert into storage.objects (bucket_id, name) values ('chat-finance-docs', %L)$q$, v_org::text || '/politica-comercial.pdf')) like '42501%' and not exists (select 1 from storage.objects where bucket_id = 'chat-finance-docs'), 'bucket privado: comercial não grava nem enxerga documentos');
  perform pg_temp.as_user(u_mgr2);
  rep := rep || pg_temp.chk(not exists (select 1 from storage.objects where bucket_id = 'chat-finance-docs' and name like v_org::text || '/%'), 'bucket privado: outra organização não enxerga os documentos');
  perform pg_temp.as_user(u_mgr);
  r := public.chat_invoice_doc_access(inv5);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'path' = doc_path and (public.chat_invoice_doc_access(inv1) ->> 'reason') = 'sem_documento', 'acesso ao documento devolve só o caminho (a assinatura temporária sai do bucket privado); fatura sem documento avisa');
  reset role; rep := rep || pg_temp.chk((select count(*) from public.audit_log where org_id = v_org and action = 'document_view' and entity_id = inv5::text) = 1 and (select count(*) from public.audit_log where org_id = v_org and entity_id = inv1::text) >= 1, 'abrir documento e importar fatura ficam na auditoria');
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where org_id = v_org and level not in ('estimado','classificado','nao_cobrada','desconhecido')) = 0, 'o razão continua só com os níveis estimado e classificado (nenhum valor individual marcado como faturado)');

  -- ============ 4) TOLERÂNCIA CONFIGURÁVEL
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_recon_settings_save(-1, 1, null) ->> 'ok')::boolean = false and (public.chat_recon_settings_save(1, 101, null) ->> 'ok')::boolean = false and public.chat_recon_settings_get() ->> 'conversion_enabled' = 'false', 'tolerância inválida é recusada; a conversão nasce desligada');
  perform public.chat_recon_settings_save(0, 0, null); rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(12), m1) = 'divergente', 'tolerância zero: a diferença de 0,0132 passa a ser divergente');
  perform public.chat_recon_settings_save(50000, 0.5, null); rep := rep || pg_temp.chk(pg_temp.st(public.chat_recon_overview(12), m1) = 'conciliado', 'tolerância padrão: volta a conciliado');

  -- ============ 5) PROPOSTA DE LANÇAMENTO (mês 1 conciliado): rateio exato, pendências, revisão humana, conversão controlada
  r := public.chat_expense_proposal_build(inv1); pid := (r ->> 'proposal_id')::uuid;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (r ->> 'amount_cents')::int = 182 and (r ->> 'lines')::int = 2, 'proposta: R$ 1,82 em centavos, rateada em 2 unidades');
  j := public.chat_expense_proposals_list();
  rep := rep || pg_temp.chk((select (x -> 'lines' -> 0 ->> 'amount_cents')::int = 75 and (x -> 'lines' -> 1 ->> 'amount_cents')::int = 107 and x ->> 'supplier' = 'Meta Platforms' and x ->> 'category' = 'Tecnologia e comunicação' and x ->> 'subcategory' = 'WhatsApp Business API'
      and x ->> 'status' = 'rascunho' and x ->> 'description' like '%INV-N76-001%' and x -> 'lines' -> 0 ->> 'cost_center' = 'HP Chat · Unidade N76A' from jsonb_array_elements(j) x where x ->> 'invoice_number' = 'INV-N76-001'),
    'rateio 75 + 107 = 182 (a sobra vai para a maior fração); fornecedor, categoria e subcategoria preenchidos; centro de custo por unidade');
  rep := rep || pg_temp.chk((select count(*) filter (where i ->> 'severity' = 'bloqueante' and i ->> 'code' = 'categoria') = 1 and count(*) filter (where i ->> 'severity' = 'bloqueante' and i ->> 'code' = 'conversao_desligada') = 1 and count(*) filter (where i ->> 'code' = 'centro_de_custo') = 2
      and count(*) filter (where i ->> 'code' = 'subcategoria') = 1 and count(*) filter (where i ->> 'code' = 'conciliacao') = 0 from jsonb_array_elements(j) x, jsonb_array_elements(x -> 'issues') i where x ->> 'invoice_number' = 'INV-N76-001'),
    'validação contra o plano de contas: categoria ausente e conversão desligada bloqueiam; subcategoria e centros de custo ausentes só avisam');
  rep := rep || pg_temp.chk((public.chat_expense_proposal_convert(pid) ->> 'reason') = 'nao_aprovada', 'sem aprovação humana não converte');
  rep := rep || pg_temp.chk((public.chat_expense_proposal_review(pid, 'devolver', '') ->> 'reason') = 'justificativa' and (public.chat_expense_proposal_review(pid, 'xxx', '') ->> 'reason') = 'acao', 'devolver exige motivo; ação inválida é recusada');
  rep := rep || pg_temp.chk((public.chat_expense_proposal_review(pid, 'aprovar', 'Conferido com a fatura') ->> 'ok')::boolean and (public.chat_expense_proposal_convert(pid) ->> 'reason') in ('desligada', 'pendencias'), 'aprovada, mas a conversão desligada e a categoria ausente impedem o lançamento');
  perform pg_temp.as_user(u_ops);
  rep := rep || pg_temp.chk((public.chat_expense_chart_ensure() ->> 'reason') = 'permissao' and (public.chat_recon_settings_save(50000, 0.5, true) ->> 'reason') = 'permissao' and (public.chat_recon_settings_save(50000, 0.5, false) ->> 'ok')::boolean,
    'administrador de operações não cria categoria nem liga a conversão (mas ajusta a tolerância)');
  perform pg_temp.as_user(u_mgr); r := public.chat_expense_chart_ensure(); rep := rep || pg_temp.chk((r ->> 'created')::boolean and not (public.chat_expense_chart_ensure() ->> 'created')::boolean, 'o gestor cria a categoria uma única vez');
  reset role; rep := rep || pg_temp.chk((select kind = 'expense' and dre_classification is null from public.finance_categories where org_id = v_org and name = 'Tecnologia e comunicação'), 'categoria criada como despesa, SEM classificação na DRE (a classificação é decisão do financeiro; criar a categoria não altera nenhum relatório)');
  insert into public.cost_centers (org_id, name) values (v_org, 'HP Chat · Unidade N76A'); set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_expense_proposal_convert(pid) ->> 'reason') = 'desligada', 'com tudo certo, a conversão ainda depende de estar ligada');
  perform public.chat_recon_settings_save(50000, 0.5, true);
  r := public.chat_expense_proposal_convert(pid);
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (r ->> 'payables')::int = 2 and r ->> 'note' like '%Nenhum pagamento%', 'convertida em 2 contas a pagar (uma por unidade)');
  reset role; rep := rep || pg_temp.chk((select count(*) = 2 and sum(amount_cents) = 182 and bool_and(status = 'open') and bool_and(supplier = 'Meta Platforms') and bool_and(competence_month = m1) and bool_and(business_line = 'shared') and bool_and(paid_at is null)
      and count(*) filter (where cost_center_id is not null) = 1 and bool_and(description like '%WhatsApp Business API%') from public.payables where org_id = v_org), 'contas EM ABERTO, soma 1,82, competência do mês da fatura, só uma com centro de custo (a outra foi avisada)');
  rep := rep || pg_temp.chk((select count(*) from public.payables where org_id = v_org and status <> 'open') = 0, 'nada foi pago nem cancelado (a DRE por caixa só lê contas pagas, então não muda)');
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_expense_proposal_convert(pid) ->> 'reason') = 'ja_convertida' and (public.chat_expense_proposal_build(inv1) ->> 'reason') = 'ja_existe' and (public.chat_expense_proposal_review(pid, 'descartar', 'tentativa') ->> 'reason') = 'convertida',
    'converter de novo, refazer ou descartar uma proposta convertida é recusado (sem duplicar lançamento)');
  reset role; rep := rep || pg_temp.chk((select count(*) from public.payables where org_id = v_org) = 2 and pg_temp.err(format($q$insert into public.chat_expense_proposals (org_id, invoice_id, period, description, amount_cents) values (%L, %L, %L, 'duplicada de teste', 1)$q$, v_org, inv1, m1)) like '23505%',
    'o banco também impede uma segunda proposta para a mesma fatura');
  set local role authenticated; perform pg_temp.as_user(u_mgr); r := public.chat_expense_proposal_build(inv3); pid3 := (r ->> 'proposal_id')::uuid;
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and (r ->> 'amount_cents')::int = 7 and (r ->> 'lines')::int = 1, 'fatura parcial: proposta de 0,07 rateada só pela janela da fatura (1 unidade)');
  perform public.chat_expense_proposal_review(pid3, 'aprovar', 'teste'); r := public.chat_expense_proposal_convert(pid3);
  rep := rep || pg_temp.chk(r ->> 'reason' = 'pendencias' and exists (select 1 from jsonb_array_elements(r -> 'issues') i where i ->> 'code' = 'conciliacao'), 'mês parcialmente conciliado: a conversão é bloqueada pela conciliação');
  reset role; rep := rep || pg_temp.chk((select count(*) from public.payables where org_id = v_org) = 2, 'nenhuma conta a mais foi criada');

  -- ============ 6) AJUSTES, REVISÃO, FECHAMENTO E REABERTURA (mês 2 divergente; mês 1 conciliado)
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_recon_adjust(v_cur, 'outro', 100, 'mês sem fatura') ->> 'reason') = 'sem_fatura', 'não se ajusta mês sem fatura');
  rep := rep || pg_temp.chk((public.chat_recon_adjust(m2, 'outro', 100, 'xx') ->> 'reason') = 'dados' and (public.chat_recon_adjust(m2, 'outro', 0, 'sem valor aqui') ->> 'reason') = 'dados' and (public.chat_recon_adjust(m2, 'inexistente', 100, 'tipo inválido') ->> 'reason') = 'dados', 'ajuste exige tipo, valor e justificativa');
  rep := rep || pg_temp.chk((public.chat_recon_close(m2, '') ->> 'reason') = 'estado' and (public.chat_recon_close(m2, 'curta') ->> 'reason') = 'estado' and (public.chat_recon_close(v_cur, 'mês ainda em andamento aqui') ->> 'reason') = 'estado', 'divergente não fecha sem justificativa escrita; mês fora de conciliado/divergente não fecha');
  r := public.chat_recon_review(m2, true, 'Conferindo com a Meta'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'status' = 'em_revisao' and pg_temp.st(public.chat_recon_overview(12), m2) = 'em_revisao', 'colocar em revisão muda o estado');
  r := public.chat_recon_review(m2, false, 'Revisão concluída'); rep := rep || pg_temp.chk(r ->> 'status' = 'divergente', 'sair da revisão volta ao estado calculado');
  r := public.chat_recon_adjust(m2, 'outro', 1000000, 'Mensagens de teste fora do HP Chat'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'status' = 'divergente' and (r ->> 'remaining_micros')::bigint = 678300, 'ajuste parcial reduz a diferença, que continua acima da tolerância');
  r := public.chat_recon_adjust(m2, 'credito', 678300, 'Crédito promocional da Meta não lançado'); rep := rep || pg_temp.chk(r ->> 'status' = 'conciliado' and (r ->> 'remaining_micros')::bigint = 0, 'ajustes justificados fecham a diferença: conciliado');
  d := public.chat_recon_detail(m2);
  rep := rep || pg_temp.chk(jsonb_array_length(d -> 'adjustments') = 2 and d -> 'adjustments' -> 0 ->> 'reason' like 'Mensagens de teste%' and d -> 'adjustments' -> 0 ->> 'by' = 'Gestor N76' and exists (select 1 from jsonb_array_elements(d -> 'events') e where e ->> 'event' = 'ajuste')
      and exists (select 1 from jsonb_array_elements(d -> 'events') e where e ->> 'event' = 'revisao'), 'o histórico mostra quem ajustou, quando e por quê');
  reset role; rep := rep || pg_temp.chk(pg_temp.err(format($q$update public.chat_recon_adjustments set amount_micros = 1 where org_id = %L$q$, v_org)) like 'P0001%' and pg_temp.err(format($q$delete from public.chat_recon_events where org_id = %L$q$, v_org)) like 'P0001%'
      and pg_temp.err(format($q$update public.chat_invoices set total_micros = 1 where id = %L$q$, inv1)) like 'P0001%' and pg_temp.err(format($q$delete from public.chat_invoices where id = %L$q$, inv1)) like 'P0001%', 'ajustes, eventos e faturas são registros históricos: não se altera nem se apaga');
  set local role authenticated; perform pg_temp.as_user(u_mgr); r := public.chat_recon_close(m1, 'Conferido com a fatura INV-N76-001');
  rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'status' = 'conciliado', 'mês conciliado fecha com retrato gravado');
  reset role; perform pg_temp.led(v_org, uB, acB, m1 + 24, 'utility', 1, 35000, 35000); set local role authenticated; perform pg_temp.as_user(u_mgr);
  j := public.chat_recon_overview(12);
  rep := rep || pg_temp.chk((select (x ->> 'estimate_micros')::bigint = 1636800 and (x ->> 'closed')::boolean and x ->> 'closed_by' = 'Gestor N76' and (x ->> 'status') = 'conciliado' from jsonb_array_elements(j) x where (x ->> 'period')::date = m1), 'mês fechado continua mostrando o retrato (mensagens novas não reescrevem o passado)');
  rep := rep || pg_temp.chk((public.chat_recon_adjust(m1, 'outro', 100, 'tentativa em mês fechado') ->> 'reason') = 'fechado' and (public.chat_recon_review(m1, true, 'x') ->> 'reason') = 'fechado' and (public.chat_recon_close(m1, 'de novo') ->> 'reason') = 'fechado', 'mês fechado não aceita ajuste, revisão nem novo fechamento');
  perform pg_temp.as_user(u_ops); rep := rep || pg_temp.chk((public.chat_recon_reopen(m1, 'Preciso corrigir um lançamento') ->> 'reason') = 'permissao', 'administrador de operações não reabre mês fechado');
  perform pg_temp.as_user(u_mgr);
  rep := rep || pg_temp.chk((public.chat_recon_reopen(m1, 'curto') ->> 'reason') = 'justificativa' and (public.chat_recon_reopen(m3, 'Preciso corrigir um lançamento') ->> 'reason') = 'aberto', 'reabertura exige justificativa e mês fechado');
  r := public.chat_recon_reopen(m1, 'Mensagem nova do dia 25 precisa entrar'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'o gestor reabre com justificativa');
  d := public.chat_recon_detail(m1);
  rep := rep || pg_temp.chk((d -> 'calc' -> 'ledger' ->> 'estimate_micros')::bigint = 1671800 and not (d -> 'calc' ->> 'closed')::boolean and exists (select 1 from jsonb_array_elements(d -> 'events') e where e ->> 'event' = 'fechada')
      and exists (select 1 from jsonb_array_elements(d -> 'events') e where e ->> 'event' = 'reaberta' and e ->> 'note' like 'Mensagem nova%'), 'reaberto: recalcula com a mensagem nova e o histórico guarda o fechamento e a reabertura');
  reset role; rep := rep || pg_temp.chk((select reopened_count = 1 and closed_at is null and snapshot is null from public.chat_reconciliations where org_id = v_org and period = m1) and (select details -> 'snapshot_before' is not null from public.chat_recon_events where org_id = v_org and event = 'reaberta' limit 1),
    'contador de reaberturas e retrato anterior preservado no histórico');
  set local role authenticated; perform pg_temp.as_user(u_mgr); r := public.chat_recon_close(m1, 'Fechado de novo'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'fecha novamente');
  r := public.chat_recon_close(m4, 'Diferença de câmbio e de consumo explicada à parte'); rep := rep || pg_temp.chk((r ->> 'ok')::boolean and r ->> 'status' = 'divergente', 'divergente fecha com justificativa e o estado final fica registrado como divergente');

  -- ============ 7) ISOLAMENTO ENTRE ORGANIZAÇÕES
  perform pg_temp.as_user(u_mgr2); j := public.chat_recon_overview(12);
  rep := rep || pg_temp.chk((select count(*) filter (where x ->> 'status' = 'aguardando_dados') = 12 from jsonb_array_elements(j) x) and jsonb_array_length(public.chat_invoice_list()) = 0 and jsonb_array_length(public.chat_expense_proposals_list()) = 0, 'outra organização não vê faturas, propostas nem consumo desta');
  rep := rep || pg_temp.chk(not (public.chat_invoice_check('BA-N76', 'INV-N76-001', sha) ->> 'duplicate')::boolean and (public.chat_invoice_doc_access(inv5) ->> 'reason') = 'sem_documento' and (public.chat_expense_proposal_convert(pid) ->> 'reason') = 'inexistente'
      and (public.chat_expense_proposal_review(pid, 'aprovar', 'x') ->> 'reason') = 'inexistente' and (public.chat_recon_settings_get() ->> 'conversion_enabled') = 'false', 'duplicidade, documento, proposta e configuração não vazam entre organizações');
  r := public.chat_invoice_import(pg_temp.inv('BA-N76', 'INV-N76-001', m1, e1, 3, 0, 0, 0, 3)); rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'a mesma numeração em outra organização é permitida (a unicidade é por organização)');
  reset role;
  rep := rep || pg_temp.chk((select count(*) from public.chat_message_cost where org_id = v_org and level in ('faturado','conciliado')) = 0, 'nenhuma mensagem individual foi marcada como faturada ou conciliada');
  raise exception 'RELATORIO_N76%', rep;
end $$;
