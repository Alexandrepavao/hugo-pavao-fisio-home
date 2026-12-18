// Teste dos rollbacks 259–263 (HP Chat Sprint 02.6.1 → 02.7) em TRANSAÇÃO DESCARTÁVEL no banco Dev.
//   node supabase/tools/rollback-teste.mjs [--gerar]      (--gerar só grava o SQL em supabase/tests/novos/.gerado/ sem executar)
// Monta um único lote SQL que: monta um cenário financeiro completo (N76: faturas, ajustes, propostas, conversão, conciliações, fechamento + orçamentos, alertas e dados Meta simulados),
// aplica o rollback OPERACIONAL (A1) e a reativação (A2), roda os rollbacks DESTRUTIVOS na ordem inversa (263→259), reaplica as migrations 259→263 e compara o "esquema" (funções, colunas,
// índices, gatilhos, políticas, permissões) antes e depois. O lote termina SEMPRE em erro proposital (RELATORIO_RB…), o que desfaz tudo: nada fica no banco.
// Segurança: só o projeto Dev; recusa qualquer COMMIT solto; confere o estado do Dev antes e depois.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DEV = "fsvtzowcwhvwtluwrhnb";                                   // produção (wfqkjrpqkaarpavjheoj) NUNCA é alvo desta ferramenta
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RB = join(ROOT, "docs/hp-chat-sprint-02/rollback");
const MIG = (f) => readFileSync(join(ROOT, "supabase/migrations", f), "utf8");
const MIGS = { 259: "20261219000259_hp_chat_s2_custos.sql", 260: "20261220000260_hp_chat_s2_central.sql", 261: "20261221000261_hp_chat_s2_orcamentos.sql", 262: "20261222000262_hp_chat_s2_meta_oficial.sql", 263: "20261223000263_hp_chat_s2_conciliacao.sql" };
const strip = (s) => s.replace(/^\s*(begin|commit);\s*$/gim, "");   // os arquivos de rollback têm begin/commit para uso real; aqui a transação é a do lote
const manifest = JSON.parse(readFileSync(join(RB, "manifest.json"), "utf8"));
const names = [...new Set([...Object.values(manifest.own).flat(), ...Object.values(manifest.tables).flat(), ...manifest.replaced, "chat_fin_docs_read", "chat_fin_docs_insert", "chat_fin_docs_delete"])];
const NAMES_RE = "\\y(" + names.join("|") + ")\\y";
const PREFIX_RE = "(^|\\.)(" + names.join("|") + ")";
const allowedSql = (a = "d") => `(case when ${a}.kind = 'fn' then ${a}.key ~ '${NAMES_RE}' else ${a}.key ~ '${PREFIX_RE}' end)`;
const PROD_HASH = { chat_send_accepted: "888520e848ac44b81ebcf252235deb4b", chat_apply_status: "806c09f20b1a3f6e848ee1e88464363b" };   // md5(prosrc sem CR) lidos da PRODUÇÃO (somente leitura) em 18/12/2026 (a produção guarda quebras de linha CRLF; sem elas o texto é idêntico)
const DATA_TABLES = [...Object.values(manifest.tables).flat()];
const KEEP_TABLES = ["payables", "audit_log", "finance_categories", "cost_centers", "crm_messages", "chat_events", "chat_accounts", "organizations", "units"];

const FP = `create or replace function pg_temp.fp() returns table (kind text, key text, h text) language sql as $f$
  select 'fn', p.pronamespace::regnamespace || '.' || p.oid::regprocedure::text, md5(replace(pg_get_functiondef(p.oid), chr(13), '') || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')) from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prokind in ('f', 'p')
  union all select 'col', c.relname || '.' || a.attname, md5(format_type(a.atttypid, a.atttypmod) || a.attnotnull::text || coalesce(pg_get_expr(d.adbin, d.adrelid), '')) from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
  union all select 'tbl', c.relname, md5(c.relrowsecurity::text || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a), '')) from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'p', 'v')
  union all select 'idx', i.indexname, md5(i.indexdef) from pg_indexes i where i.schemaname in ('public', 'private')
  union all select 'trg', t.tgrelid::regclass || '.' || t.tgname, md5(pg_get_triggerdef(t.oid)) from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
  union all select 'pol', s.schemaname || '.' || s.tablename || '.' || s.policyname, md5(coalesce(s.qual, '') || coalesce(s.with_check, '') || s.cmd || s.roles::text) from pg_policies s where s.schemaname in ('public', 'private', 'storage')
  union all select 'con', c.conrelid::regclass || '.' || c.conname, md5(pg_get_constraintdef(c.oid)) from pg_constraint c where c.connamespace in ('public'::regnamespace, 'private'::regnamespace)
  union all select 'bucket', b.id, md5(b.public::text || coalesce(b.file_size_limit, 0)::text) from storage.buckets b
$f$;`;

const ck = (cond, msg) => `insert into pg_temp.rb_out(line) select pg_temp.chk((${cond}), ${lit(msg)});`;
const lit = (s) => "'" + s.replace(/'/g, "''") + "'";
const asMgr = (body) => `do $x$ declare rep text := ''; v_mgr uuid := (select v::uuid from pg_temp.rb_state where k = 'mgr'); v_org uuid := (select v::uuid from pg_temp.rb_state where k = 'org'); r jsonb; begin
  set local role authenticated; perform pg_temp.as_user(v_mgr);
  ${body}
  reset role; insert into pg_temp.rb_out(line) values (rep); end $x$;`;
const cnts = (stage) => `insert into pg_temp.rb_state(k, v) select ${lit("cnt" + stage)}, (select jsonb_object_agg(t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t), false, true, '')))[1]::text::bigint)
  from unnest(array[${[...DATA_TABLES, ...KEEP_TABLES].map(lit).join(",")}]) t where to_regclass('public.' || t) is not null)::text;`;
const cnt = (stage, t) => `coalesce(((select v::jsonb from pg_temp.rb_state where k = ${lit("cnt" + stage)}) ->> ${lit(t)})::bigint, 0)`;
const diffAllowed = (a, b, extra = "false") => `(select count(*) from ((select * from pg_temp.${a} except select * from pg_temp.${b}) union all (select * from pg_temp.${b} except select * from pg_temp.${a})) d where not (${allowedSql('d')} or ${extra}))`;
const dbg = (nome, a, b) => `insert into pg_temp.rb_out(line) select E'\\n   diferenças ${nome}: ' || coalesce(string_agg(d.kind || ' ' || d.key, ' ; ' order by d.key) filter (where true), '') from ((select * from pg_temp.${a} except select * from pg_temp.${b}) union all (select * from pg_temp.${b} except select * from pg_temp.${a})) d where not ${allowedSql('d')} or ${lit(nome)} like 'exato%' having count(*) > 0;`;
const gone = (n) => {
  const fns = manifest.own[n], tb = manifest.tables[n];
  return `not exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) and p.proname = any(array[${fns.map(lit).join(",")}])) and not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any(array[${tb.map(lit).join(",")}]::text[]))`;
};
const preserved = (stage, who) => `${cnt(0, "payables")} = (select count(*) from public.payables) and (select count(*) from public.audit_log) >= ${cnt(0, "audit_log")} and (select count(*) from public.finance_categories where name = 'Tecnologia e comunicação') >= 1
    and ${cnt(0, "crm_messages")} = (select count(*) from public.crm_messages) and ${cnt(0, "chat_events")} = (select count(*) from public.chat_events) and ${cnt(0, "chat_accounts")} = (select count(*) from public.chat_accounts)`;
const hashOk = `(select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = 'public.chat_send_accepted(uuid,text)'::regprocedure and p.prosecdef and p.proconfig = array['search_path=""']) = '${PROD_HASH.chat_send_accepted}' and (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname = 'chat_apply_status' and p.prosecdef and p.proconfig = array['search_path=""']) = '${PROD_HASH.chat_apply_status}'`;

export function montar() {
  const n76 = readFileSync(join(ROOT, "supabase/tests/novos/N76_hp_chat_s2_conciliacao.sql"), "utf8").replace(/\r\n/g, "\n");
  const fim = "  raise exception 'RELATORIO_N76%', rep;\nend $$;";
  if (!n76.includes(fim)) throw new Error("final do N76 mudou: ajuste o gerador");
  const extras = `
  -- ===== extras do cenário de rollback: orçamentos por unidade/número, alertas, e-mail, Meta (simulada), tudo como gestor
  set local role authenticated; perform pg_temp.as_user(u_mgr);
  perform public.chat_notify_save(true);
  perform public.chat_budget_scope_save('unit', uA, 0.50, 'RB'); perform public.chat_budget_scope_save('account', acA, 0.40, 'RB');
  perform public.chat_notify_simulate();
  perform public.chat_meta_simulate('SIMULAR', m1, m1 + 5); perform public.chat_meta_settings_save(true, 12, 1, 10000);
  perform public.chat_recon_settings_save(50000, 0.5, true);
  reset role;
  perform private.chat_budget_check(v_org);
  insert into pg_temp.rb_out(line) values (rep);
  insert into pg_temp.rb_state(k, v) values ('org', v_org::text), ('mgr', u_mgr::text), ('uA', uA::text), ('acA', acA::text), ('inv1', inv1::text), ('m1', m1::text), ('e1', e1::text);
end $$;`;
  const parts = [];
  parts.push(`create temp table rb_state (k text primary key, v text); create temp table rb_out (n serial, line text);`);
  parts.push(FP);
  parts.push(`create temp table fp0 as select * from pg_temp.fp();`);
  parts.push(n76.replace(fim, () => extras));
  parts.push(cnts(0));
  // ---- S0
  parts.push(ck(`(select count(*) from pg_temp.rb_out where line like '%[FALHA]%') = 0`, 'cenário-base (N76) sem nenhuma falha'));
  for (const [t, min, msg] of [["chat_invoices", 5, "faturas cadastradas"], ["chat_message_cost", 10, "custos no razão"], ["chat_budget_scopes", 2, "orçamentos por unidade/número"], ["chat_budget_scope_alerts", 1, "alertas de orçamento"], ["chat_notify_outbox", 1, "e-mails simulados na fila"],
    ["chat_recon_adjustments", 1, "ajustes financeiros"], ["chat_expense_proposals", 2, "propostas de despesa"], ["chat_expense_proposal_lines", 1, "linhas de proposta"], ["chat_reconciliations", 2, "conciliações"], ["chat_recon_events", 2, "eventos de conciliação"], ["chat_meta_pricing", 1, "dados Meta simulados"], ["chat_meta_runs", 1, "execuções Meta"]])
    parts.push(ck(`${cnt(0, t)} >= ${min}`, `cenário tem ${msg} (${t} ≥ ${min})`));
  parts.push(ck(`${cnt(0, "payables")} >= 2 and (select count(*) from public.audit_log where entity_type like 'chat_%') >= 5`, 'cenário tem contas a pagar convertidas e histórico de auditoria do HP Chat'));
  parts.push(`create temp table fp_s0 as select * from pg_temp.fp();`);

  // ---- S1: rollback operacional
  parts.push("-- ===== A1 desativar (operacional)\n" + strip(readFileSync(join(RB, "A1-desativar-operacional.sql"), "utf8")));
  parts.push(cnts(1));
  parts.push(`create temp table fp_s1 as select * from pg_temp.fp();`);
  parts.push(ck(`(select count(*) from pg_temp.rb_state s1, pg_temp.rb_state s0, jsonb_each_text(s0.v::jsonb) e where s0.k = 'cnt0' and s1.k = 'cnt1' and (s1.v::jsonb ->> e.key) is distinct from e.value and e.key <> 'audit_log') = 0 and (select count(*) from public.audit_log) >= ${cnt(0, "audit_log")}`, 'A1: nenhum dado foi apagado (todas as tabelas com a mesma contagem; a auditoria só cresce)'));
  parts.push(ck(`not exists (select 1 from public.chat_recon_settings where conversion_enabled) and not exists (select 1 from public.chat_meta_sync_settings where auto_enabled) and not exists (select 1 from public.chat_notify_settings where email_enabled)`, 'A1: conversão financeira, sincronização automática e e-mail ficam desligados'));
  parts.push(ck(hashOk, 'A1: chat_send_accepted e chat_apply_status voltam EXATAMENTE às definições de produção anteriores (md5 igual)'));
  parts.push(ck(`${diffAllowed("fp0", "fp_s1")} = 0`, 'A1: nenhum objeto fora do HP Chat 02.6/02.7 foi alterado (esquema idêntico ao anterior, exceto as permissões das RPCs novas e as duas funções restauradas)'));
  parts.push(asMgr(`rep := rep || pg_temp.chk(pg_temp.err($q$select public.chat_recon_overview(3)$q$) like '42501%' and pg_temp.err($q$select public.chat_costs_overview()$q$) like '42501%' and pg_temp.err($q$select public.chat_invoice_import('{}'::jsonb)$q$) like '42501%'
      and pg_temp.err($q$select public.chat_expense_proposal_convert(gen_random_uuid())$q$) like '42501%' and pg_temp.err($q$select public.chat_budget_scopes_get()$q$) like '42501%' and pg_temp.err($q$select public.chat_meta_sync_overview()$q$) like '42501%', 'A1: as RPCs novas ficam fechadas (42501) para o gestor — a funcionalidade está desativada, os dados continuam guardados');`));
  parts.push(ck(`not exists (select 1 from pg_proc p where p.proname = 'chat_send_accepted' and p.prosrc ilike '%chat_cost_register%') and not exists (select 1 from pg_proc p where p.proname = 'chat_apply_status' and p.pronamespace = 'private'::regnamespace and p.prosrc ilike '%chat_cost_%')`, 'A1: o fluxo de envio/status não toca mais o razão de custos (nenhuma mensagem nova gera custo)'));
  parts.push(ck(`has_function_privilege('service_role', 'public.chat_send_accepted(uuid,text)', 'execute') and not has_function_privilege('authenticated', 'public.chat_send_accepted(uuid,text)', 'execute')`, 'A1: o envio continua funcionando (service_role mantém EXECUTE em chat_send_accepted)'));

  // ---- S2: reativação
  parts.push("-- ===== A2 reativar (operacional)\n" + strip(readFileSync(join(RB, "A2-reativar-operacional.sql"), "utf8")));
  parts.push(`create temp table fp_s2 as select * from pg_temp.fp();`);
  parts.push(dbg('exato A2', 'fp0', 'fp_s2'));
  parts.push(ck(`(select count(*) from ((select * from pg_temp.fp0 except select * from pg_temp.fp_s2) union all (select * from pg_temp.fp_s2 except select * from pg_temp.fp0))d) = 0`, 'A2: depois de reativar, o esquema e as permissões ficam IDÊNTICOS ao original (funções, colunas, índices, gatilhos, políticas)'));
  parts.push(asMgr(`rep := rep || pg_temp.chk(jsonb_array_length(public.chat_recon_overview(3)) = 3 and (public.chat_costs_overview() ->> 'ok') is distinct from 'false' and jsonb_array_length(public.chat_invoice_list()) >= 5, 'A2: o gestor volta a ver Conciliação, Custos e as faturas já cadastradas (nenhum dado se perdeu)');
    rep := rep || pg_temp.chk(not (public.chat_recon_settings_get() ->> 'conversion_enabled')::boolean, 'A2: a conversão em contas a pagar NÃO é religada sozinha');`));
  parts.push(ck(`not exists (select 1 from public.chat_recon_settings where conversion_enabled) and not exists (select 1 from public.chat_notify_settings where email_enabled)`, 'A2: os desligamentos de configuração permanecem até decisão manual'));

  // ---- S3: rollback destrutivo, ordem inversa, com verificação a cada etapa
  parts.push(`update public.chat_recon_settings set conversion_enabled = true; update public.chat_meta_sync_settings set auto_enabled = true; update public.chat_notify_settings set email_enabled = true;`);
  const later = { 263: asMgr(`rep := rep || pg_temp.chk(public.chat_meta_sync_overview() is not null and public.chat_budget_scopes_get() is not null and public.chat_costs_overview() is not null, 'após o rollback 263: Meta (262), orçamentos (261) e custos (259) continuam funcionando');`),
    262: asMgr(`rep := rep || pg_temp.chk(public.chat_budget_scopes_get() is not null and public.chat_costs_overview() is not null and public.chat_costs_filters() is not null, 'após o rollback 262: orçamentos (261), Central (260) e custos (259) continuam funcionando');`),
    261: `select private.chat_budget_check((select v::uuid from pg_temp.rb_state where k = 'org'));\n` + asMgr(`rep := rep || pg_temp.chk(public.chat_budget_get() is not null and public.chat_costs_overview() is not null and public.chat_costs_consumption('{}'::jsonb) is not null and jsonb_typeof(public.chat_budget_alerts_pending()) is not null, 'após o rollback 261: orçamento global, alertas (versão da 259), Central (260) e custos continuam funcionando');`),
    260: asMgr(`rep := rep || pg_temp.chk(public.chat_budget_get() is not null and public.chat_costs_overview() is not null and public.chat_billing_get() is not null, 'após o rollback 260: custos, orçamento e faturamento (259) continuam funcionando');`),
    259: null };
  for (const n of [263, 262, 261, 260, 259]) {
    parts.push(`-- ===== rollback destrutivo ${n}\n` + strip(readFileSync(join(RB, `rollback-destrutivo-${n}.sql`), "utf8")));
    parts.push(ck(gone(n), `rollback ${n}: todas as tabelas e funções criadas pela ${n} foram removidas`));
    parts.push(ck(preserved(0, n), `rollback ${n}: contas a pagar convertidas, categoria, auditoria, mensagens, eventos e números continuam intactos`));
    if (later[n]) parts.push(later[n]);
  }
  parts.push(`create temp table fp_s3 as select * from pg_temp.fp();`);
  parts.push(dbg('rollback completo', 'fp0', 'fp_s3'));
  parts.push(ck(hashOk, 'após o rollback 259: chat_send_accepted e chat_apply_status idênticos às definições de produção (md5)'));
  parts.push(ck(`${diffAllowed("fp0", "fp_s3", `d.key ~ '(chat_send_accepted|chat_apply_status)'`)} = 0`, 'rollback completo: nada fora do HP Chat 02.6/02.7 foi alterado (a diferença para o original é só o que as migrations 259–263 criaram)'));
  parts.push(ck(`not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any(array[${DATA_TABLES.map(lit).join(",")}])) and (select count(*) from pg_temp.fp_s3 f where f.kind = 'fn' and f.key ~ ${lit("\\y(" + Object.values(manifest.own).flat().join("|") + ")\\y")}) = 0`, 'rollback completo: as 36 tabelas novas e todas as funções novas sumiram'));

  // ---- S4: reaplicação completa das migrations
  for (const n of [259, 260, 261, 262, 263]) parts.push(`-- ===== reaplica a migration ${n}\n` + MIG(MIGS[n]));
  parts.push(`create temp table fp_s4 as select * from pg_temp.fp();`);
  parts.push(dbg('exato reaplicação', 'fp0', 'fp_s4'));
  parts.push(ck(`(select count(*) from ((select * from pg_temp.fp0 except select * from pg_temp.fp_s4) union all (select * from pg_temp.fp_s4 except select * from pg_temp.fp0))d) = 0`, 'reaplicação 259→263: o esquema fica IDÊNTICO ao original (todas as funções, colunas, índices, gatilhos, políticas e permissões)'));
  parts.push(ck(`${preserved(0, "re")} and (select count(*) from public.chat_budget_versions) >= 1 and (select count(*) from public.chat_calling_codes where prefix = '55') = 1`, 'reaplicação: dados preexistentes preservados e valores iniciais (orçamento, código 55) recriados'));
  parts.push(`do $x$ declare rep text := ''; v_mgr uuid; v_org uuid; r jsonb; v_m1 date := (select v::date from pg_temp.rb_state where k = 'm1'); v_e1 date := (select v::date from pg_temp.rb_state where k = 'e1'); begin
    v_org := (select v::uuid from pg_temp.rb_state where k = 'org'); v_mgr := (select v::uuid from pg_temp.rb_state where k = 'mgr');
    insert into public.chat_billing_account (org_id) values (v_org) on conflict do nothing; insert into public.chat_budget_versions (org_id, amount_micros, currency, note) values (v_org, 500000000, 'BRL', 'RB') on conflict do nothing;
    set local role authenticated; perform pg_temp.as_user(v_mgr);
    r := public.chat_invoice_import(pg_temp.inv('BA-RB', 'INV-RB-NOVA', v_m1, v_e1, 1, 0, 0, 0, 1));
    rep := rep || pg_temp.chk((r ->> 'ok')::boolean, 'reaplicação: importar fatura volta a funcionar');
    rep := rep || pg_temp.chk(jsonb_array_length(public.chat_recon_overview(3)) = 3 and public.chat_costs_overview() is not null and public.chat_budget_scopes_get() is not null and public.chat_meta_sync_overview() is not null and jsonb_typeof(public.chat_expense_proposals_list()) = 'array', 'reaplicação: Conciliação, Custos, Orçamentos e Meta respondem');
    reset role; insert into pg_temp.rb_out(line) values (rep); end $x$;`);
  parts.push(`do $x$ begin raise exception 'RELATORIO_RB%', (select string_agg(line, '' order by n) from pg_temp.rb_out); end $x$;`);
  return parts.join("\n\n");
}

const sql = montar();
if (/^\s*commit\b|^\s*rollback\b|^\s*begin\s*;/im.test(sql.replace(/\$\w*\$[\s\S]*?\$\w*\$/g, ""))) throw new Error("o lote contém begin/commit/rollback soltos: recusado");
mkdirSync(join(ROOT, "supabase/tests/novos/.gerado"), { recursive: true });
writeFileSync(join(ROOT, "supabase/tests/novos/.gerado/rollback-teste.sql"), sql);
if (process.argv.includes("--gerar")) { console.log("SQL gravado (", sql.length, "bytes )"); process.exit(0); }

const tok = process.env.SUPABASE_ACCESS_TOKEN; if (!tok) throw new Error("SUPABASE_ACCESS_TOKEN ausente (variável do usuário)");
const q = async (query) => (await (await fetch(`https://api.supabase.com/v1/projects/${DEV}/database/query`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify({ query }) })).text());
const estado = async () => q(`select (select md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), '|' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)) as fns,
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r') as tabelas, (select count(*) from public.chat_invoices) as faturas, (select count(*) from public.chat_message_cost) as custos, (select count(*) from public.payables) as contas, (select count(*) from public.audit_log) as auditoria,
  (select count(*) from public.chat_expense_proposals) as propostas, (select count(*) from public.chat_budget_scopes) as orcamentos`);
const antes = await estado();
console.log("Dev antes :", antes);
const t0 = Date.now();
const res = await q(sql);
let msg = ""; try { msg = JSON.parse(res).message ?? res; } catch { msg = res; }
const ok = (msg.match(/\[OK\]/g) ?? []).length, falhas = [...msg.matchAll(/\[FALHA\][^\n]*/g)].map((m) => m[0].slice(0, 300));
const i = msg.indexOf("RELATORIO_RB");
console.log(i >= 0 ? msg.slice(i + 12).trim() : "SEM RELATÓRIO — erro do lote:\n" + msg.slice(0, 1500));
if (i >= 0) writeFileSync(join(RB, "ultimo-relatorio-teste.txt"), `Teste de rollback 259–263 em transação descartável do Dev — ${new Date().toISOString().slice(0, 10)}\nOK=${ok} FALHA=${falhas.length}\n` + msg.slice(i + 12).trim().replace(/\nCONTEXT:[\s\S]*$/, "") + "\n");
console.log(`\nOK=${ok} FALHA=${falhas.length}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const depois = await estado();
console.log("Dev depois:", depois);
const igual = antes === depois;
console.log(igual ? "Dev IDÊNTICO antes e depois (a transação foi desfeita)." : "ATENÇÃO: o estado do Dev mudou!");
process.exit(i >= 0 && falhas.length === 0 && igual ? 0 : 1);
