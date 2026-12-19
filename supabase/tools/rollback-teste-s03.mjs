// Teste dos rollbacks 264–277 (Sprint 03) em TRANSAÇÃO DESCARTÁVEL no banco Dev — mesma metodologia do rollback-teste.mjs (259–263).
//   node supabase/tools/rollback-teste-s03.mjs [--gerar]      (--gerar só grava o SQL em supabase/tests/novos/.gerado/ sem executar)
// Lote único: monta cenário com dados fictícios (N82: origem Click-to-WhatsApp + extras: histórico de custos, agentes), registra a "impressão digital" do esquema (funções, colunas, índices, gatilhos,
// políticas, permissões) e dos dados, aplica A1 (desativar sem apagar) e A2 (reativar), roda os rollbacks DESTRUTIVOS 277→264, confere as funções existentes restauradas contra os hashes da PRODUÇÃO,
// reaplica as migrations 264→277 e compara tudo. Termina SEMPRE em erro proposital (RELATORIO_RB3…): nada fica no banco. Só o Dev; recusa COMMIT solto; confere o Dev antes e depois.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DEV = "fsvtzowcwhvwtluwrhnb";                                   // produção (wfqkjrpqkaarpavjheoj) NUNCA é alvo desta ferramenta
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RB = join(ROOT, "docs/sprint-03/rollback");
const MIGDIR = join(ROOT, "supabase/migrations");
const strip = (s) => s.replace(/^\s*(begin|commit);\s*$/gim, "");
const manifest = JSON.parse(readFileSync(join(RB, "manifest.json"), "utf8"));
const LAST = Math.max(...Object.keys(manifest.own).map(Number));
const NUMS = Object.keys(manifest.own).map(Number).sort((a, b) => a - b);        // 264…
const migFile = (n) => readdirSync(MIGDIR).find((f) => new RegExp(`^\\d{8}0*${n}_`).test(f));
// md5(prosrc sem CR) das duas funções EXISTENTES alteradas, lidos da PRODUÇÃO (somente leitura) — baseline do rollback
const PROD_HASH = { "public.chat_billing_meta_set(text,text)": "cc9eeccd4dc72fa25918079ede163594", "private.chat_apply_message(public.chat_events)": "40b9d06de14a65644d6a05c2c45378c1", "public.chat_events_enqueue(jsonb)": "177bb2b944cfbb1cf5361b8a89675c48" };
// md5 do corpo da chat_apply_message na versão da migration 266 (o estado logo depois do rollback da 273): corpo entre $$ … $$ do arquivo, sem CR
const body266 = (() => { const t = readFileSync(join(RB, "rollback-destrutivo-273.sql"), "utf8"); const i = t.indexOf("create or replace function private.chat_apply_message"); const a = t.indexOf("$$", i) + 2; const b = t.indexOf("\nend $$;", a); return t.slice(a, b + 5).replace(/\r/g, ""); })();
const H266_ESPERADO = createHash("md5").update(body266).digest("hex");
const OWN_FNS = [...new Set(Object.values(manifest.own).flat().map((f) => f.split(".")[1]))];
const OWN_TABLES = Object.values(manifest.tables).flat();
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const rbSrc = readFileSync(join(ROOT, "supabase/tools/rollback-teste.mjs"), "utf8");
const FP = rbSrc.slice(rbSrc.indexOf("const FP = `") + 12, rbSrc.indexOf("$f$;`;", rbSrc.indexOf("const FP = `")) + 4);   // mesma impressão digital da Sprint 02
const ALLOWED = `(case when d.kind = 'fn' then d.key ~ '\\y(${OWN_FNS.join("|")}|chat_apply_message|chat_billing_meta_set|chat_events_enqueue)\\y' else d.key ~ '(^|\\.)(${OWN_TABLES.join("|")}|chat_conv_origin_|mkt_touches_kind_check|biz_alert_notif_|biz_alert_occ_|biz_alert_outbox_)' end)`;
const diff = (a, b, extra = "false") => `(select count(*) from ((select * from pg_temp.${a} except select * from pg_temp.${b}) union all (select * from pg_temp.${b} except select * from pg_temp.${a})) d where not (${ALLOWED}) and not (${extra}))`;
const dbg = (nome, a, b) => `insert into pg_temp.rb_out(line) select E'\\n   diferenças ${nome}: ' || coalesce(string_agg(d.kind || ' ' || d.key, ' ; ' order by d.key), '(nenhuma)') from ((select * from pg_temp.${a} except select * from pg_temp.${b}) union all (select * from pg_temp.${b} except select * from pg_temp.${a})) d;`;
const ck = (cond, msg) => `insert into pg_temp.rb_out(line) select pg_temp.chk((${cond}), ${lit(msg)});`;
const hashOf = (sig) => `(select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = ${lit(sig)}::regprocedure)`;
const hashesAreProd = Object.entries(PROD_HASH).map(([s, h]) => `${hashOf(s)} = ${lit(h)}`).join(" and ");
const aclOf = (sig) => `(select p.proacl::text from pg_proc p where p.oid = ${lit(sig)}::regprocedure)`;
// contagens de dados que o rollback NÃO pode tocar
const KEEP = ["people", "opportunities", "mkt_campaigns", "mkt_ads", "mkt_spend_daily", "sales", "receivables", "payments", "crm_conversations", "crm_messages", "chat_events", "chat_accounts", "chat_billing_account", "chat_meta_runs", "chat_meta_pricing", "audit_log", "organizations", "units"];
const cnts = (stage) => `insert into pg_temp.rb_state(k, v) select ${lit("cnt" + stage)}, (select jsonb_object_agg(t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t), false, true, ''))::text[])[1]::bigint) from unnest(array[${KEEP.map(lit).join(",")}]) t where to_regclass('public.' || t) is not null)::text
  union all select ${lit("touch" + stage)}, (select count(*) from public.mkt_touches where kind <> 'click_to_whatsapp')::text union all select ${lit("cost" + stage)}, (select count(*) from public.chat_message_cost where not (level = 'desconhecido' and amount_micros is null and coalesce(est_basis ->> 'historico', '') = 'true'))::text;`;
const c = (stage, t) => `coalesce(((select v::jsonb from pg_temp.rb_state where k = ${lit("cnt" + stage)}) ->> ${lit(t)})::bigint, 0)`;
const same = (stage) => `(select count(*) from jsonb_each_text((select v::jsonb from pg_temp.rb_state where k = 'cnt0')) e where e.key <> 'audit_log' and (((select v::jsonb from pg_temp.rb_state where k = ${lit("cnt" + stage)}) ->> e.key)) is distinct from e.value) = 0
  and (select count(*) from public.audit_log) >= ${c(0, "audit_log")} and (select v from pg_temp.rb_state where k = ${lit("touch" + stage)}) = (select v from pg_temp.rb_state where k = 'touch0') and (select v from pg_temp.rb_state where k = ${lit("cost" + stage)}) = (select v from pg_temp.rb_state where k = 'cost0')`;
const goneFns = (n) => `not exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and (p.pronamespace::regnamespace::text || '.' || p.proname) = any(array[${manifest.own[n].map(lit).join(",")}]::text[]))`;
const goneTbl = (n) => (manifest.tables[n] ?? []).map((t) => ` and to_regclass('public.${t}') is null`).join("");
const asAdm = (body) => `do $x$ declare rep text := ''; u_adm uuid := (select v::uuid from pg_temp.rb_state where k = 'adm'); v_org uuid := (select v::uuid from pg_temp.rb_state where k = 'org'); r jsonb; begin
  set local role authenticated; perform pg_temp.as_user(u_adm);
  ${body}
  reset role; insert into pg_temp.rb_out(line) values (rep); end $x$;`;
const mig = (n) => strip(readFileSync(join(MIGDIR, migFile(n)), "utf8"));

export function montar() {
  const n82 = readFileSync(join(ROOT, "supabase/tests/novos/N82_biz_s3_origem_conversas.sql"), "utf8").replace(/\r\n/g, "\n");
  const fim = "  raise exception 'RELATORIO_N82%', rep;\nend $$;";
  if (!n82.includes(fim)) throw new Error("final do N82 mudou: ajuste o gerador");
  const extras = `
  -- ===== extras do cenário de rollback: histórico de custos anterior ao registro, agentes, atividade e configuração
  update public.biz_commercial_settings set ctwa_origin_enabled = true where org_id = v_org;
  select id into conv from public.crm_conversations where org_id = v_org order by created_at limit 1;
  insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type, chat_account_id, author_user_id)
    values (v_org, ua, conv, 'outbound', 'Mensagem antiga RB3', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.RB3HIST1', 'delivered', 'text', acc, u_adm);
  delete from public.chat_message_cost where provider_message_id = 'wamid.RB3HIST1';
  perform private.chat_cost_backfill_history(v_org);
  insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, is_free) values (v_org, acc, ua, 'wamid.RB3FREE1', 'nao_cobrada', 0, true);
  declare g1 uuid; g2 uuid; begin
    insert into public.biz_agents (org_id, kind, display_name, user_id) values (v_org, 'human', 'Atendente RB3', u_ops) returning id into g1;
    insert into public.biz_agents (org_id, kind, display_name, provider, model_label) values (v_org, 'ai', 'Agente RB3', 'ficticio', 'ficticio') returning id into g2;
    perform private.biz_agent_log(v_org, conv, g2, 'whatsapp', now() - interval '2 hours', now() - interval '1 hour', null, null, 100, 50, 1000);
    perform private.biz_agent_log(v_org, conv, g1, 'whatsapp', now() - interval '1 hour', null, g2, 'repasse', null, null, null);
  end;
  perform public.mkt_creatives_ingest(mac, '[{"external_id":"123456789012","name":"Criativo RB3","format":"image","title":"Título RB3"}]'::jsonb);
  perform private.biz_alert_sync_org(v_org, u_adm);                                    -- notificações dos alertas (276): o rollback também precisa conviver com ocorrências existentes
  insert into pg_temp.rb_state(k, v) values ('org', v_org::text), ('adm', u_adm::text);
  insert into pg_temp.rb_out(line) values (rep);
end $$;`;
  const p = [];
  p.push(`create temp table rb_state (k text primary key, v text); create temp table rb_out (n serial, line text);`);
  p.push(FP);
  p.push(`create temp table fp0 as select * from pg_temp.fp();`);
  p.push(`insert into pg_temp.rb_state(k, v) select 'cron0', (select count(*) from cron.job where jobname = 'chat-meta-sync-hourly')::text;`);
  p.push(n82.replace(fim, () => extras));
  p.push(cnts(0));
  p.push(ck(`(select count(*) from pg_temp.rb_out where line like '%[FALHA]%') = 0`, 'cenário-base (N82) sem nenhuma falha'));
  p.push(ck(`(select count(*) from public.chat_conversation_origin) >= 1 and (select count(*) from public.mkt_touches where kind = 'click_to_whatsapp') >= 1 and (select count(*) from public.biz_agent_activity) = 2 and (select count(*) from public.mkt_creatives) = 1 and (select count(*) from public.chat_message_cost where est_basis ->> 'historico' = 'true') >= 1 and (select count(*) from public.biz_commercial_settings) >= 2`, 'cenário tem origens CTWA, toques CTWA, agentes/atividade, custo histórico "desconhecido" e configurações'));
  p.push(ck(`${hashOf("private.chat_apply_message(public.chat_events)")} is distinct from ${lit(PROD_HASH["private.chat_apply_message(public.chat_events)"])} and ${hashOf("public.chat_billing_meta_set(text,text)")} is distinct from ${lit(PROD_HASH["public.chat_billing_meta_set(text,text)"])} and ${hashOf("public.chat_events_enqueue(jsonb)")} is distinct from ${lit(PROD_HASH["public.chat_events_enqueue(jsonb)"])}`, 'ponto de partida: as três funções existentes alteradas (chat_apply_message, chat_billing_meta_set e chat_events_enqueue) AINDA DIFEREM da produção'));
  p.push(`create temp table fp_s0 as select * from pg_temp.fp(); insert into pg_temp.rb_state(k, v) select 'h266', ${hashOf("private.chat_apply_message(public.chat_events)")} union all select 'h264', ${hashOf("public.chat_billing_meta_set(text,text)")} union all select 'h273', ${hashOf("public.chat_events_enqueue(jsonb)")};`);

  // ---- A1 desativar (operacional, sem apagar)
  p.push("-- ===== A1 desativar (operacional)\n" + strip(readFileSync(join(RB, "A1-desativar-operacional.sql"), "utf8")));
  p.push(cnts(1));
  p.push(`create temp table fp_s1 as select * from pg_temp.fp();`);
  p.push(ck(same(1) + ` and (select count(*) from public.chat_conversation_origin) >= 1 and (select count(*) from public.biz_agent_activity) = 2 and (select count(*) from public.chat_message_cost where est_basis ->> 'historico' = 'true') >= 1`, 'A1: nenhum dado foi apagado (origens, toques, atribuições, custos, histórico, agentes e contagens idênticas)'));
  p.push(ck(`not exists (select 1 from public.biz_commercial_settings where ctwa_origin_enabled or ctwa_click_id_enabled) and not exists (select 1 from public.chat_meta_sync_settings where auto_enabled)`, 'A1: captura de origem, identificador de clique e sincronização automática ficam DESLIGADOS'));
  p.push(ck(`${hashOf("private.chat_apply_message(public.chat_events)")} = (select v from pg_temp.rb_state where k = 'h266') and ${hashOf("public.chat_billing_meta_set(text,text)")} = (select v from pg_temp.rb_state where k = 'h264') and ${hashOf("public.chat_events_enqueue(jsonb)")} = (select v from pg_temp.rb_state where k = 'h273')`, 'A1: não altera nenhuma função existente (chat_apply_message, chat_billing_meta_set e chat_events_enqueue idênticas)'));
  p.push(ck(`${diff("fp_s0", "fp_s1")} = 0 and (select count(*) from ((select * from pg_temp.fp_s0 except select * from pg_temp.fp_s1) union all (select * from pg_temp.fp_s1 except select * from pg_temp.fp_s0)) d where d.kind <> 'fn') = 0`, 'A1: a única diferença de esquema são as permissões das RPCs da Central (nenhuma coluna, índice, gatilho ou política mudou)'));
  p.push(asAdm(`rep := rep || pg_temp.chk(pg_temp.err($q$select public.biz_kpis(current_date - 29, current_date)$q$) like '42501%' and pg_temp.err($q$select public.biz_alerts(current_date - 29, current_date)$q$) like '42501%' and pg_temp.err($q$select public.biz_settings_get()$q$) like '42501%' and pg_temp.err($q$select public.biz_agent_summary(current_date - 29, current_date)$q$) like '42501%', 'A1: o administrador não consegue mais abrir a Central (RPCs fechadas, 42501)');
    rep := rep || pg_temp.chk(public.chat_costs_overview() is not null, 'A1: o HP Chat (Central de Custos, 02.6) segue funcionando');`));
  // ---- A2 reativar
  p.push("-- ===== A2 reativar (operacional)\n" + strip(readFileSync(join(RB, "A2-reativar-operacional.sql"), "utf8")));
  p.push(`create temp table fp_s2 as select * from pg_temp.fp();`);
  p.push(dbg("A2 × original", "fp0", "fp_s2"));
  p.push(ck(`(select count(*) from ((select * from pg_temp.fp_s0 except select * from pg_temp.fp_s2) union all (select * from pg_temp.fp_s2 except select * from pg_temp.fp_s0)) d) = 0`, 'A2: depois de reativar, esquema e permissões ficam IDÊNTICOS ao estado anterior ao A1'));
  p.push(asAdm(`rep := rep || pg_temp.chk(public.biz_kpis(current_date - 29, current_date) is not null and public.biz_alerts(current_date - 29, current_date) is not null and (public.biz_settings_get() ->> 'ctwa_origin_enabled')::boolean = false, 'A2: a Central volta a abrir; a captura de origem NÃO foi religada sozinha');`));

  // ---- rollback destrutivo, ordem inversa
  p.push(`update public.biz_commercial_settings set ctwa_origin_enabled = true where org_id = (select v::uuid from pg_temp.rb_state where k = 'org');`);
  p.push(cnts(2));
  const nums = [...NUMS].sort((a, b) => b - a);
  for (const n of nums) {
    p.push(`-- ===== rollback destrutivo ${n}\n` + strip(readFileSync(join(RB, `rollback-destrutivo-${n}.sql`), "utf8")));
    p.push(ck(goneFns(n) + goneTbl(n), `rollback ${n}: todas as funções${(manifest.tables[n] ?? []).length ? " e tabelas" : ""} criadas pela ${n} foram removidas`));
    if (n === 277) {
      p.push(ck(`(select prosrc not like '%meta_access%' and prosrc not like '%delivery%' from pg_proc where oid = 'public.biz_creatives(date,date,text,jsonb,int)'::regprocedure)`, 'rollback 277: biz_creatives volta à definição da 274 (sem entrega por criativo nem estado de acesso da Meta)'));
    }
    if (n === 276) {
      p.push(ck(`(select prosrc not like '%email_live%' from pg_proc where oid = 'public.biz_alert_config_get()'::regprocedure) and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('biz_alert_notifications', 'crm_tasks'))`, 'rollback 276: biz_alert_config_get volta à definição da 275 e o Realtime volta a ter só as tabelas de produção (sem crm_tasks nem notificações)'));
    }
    if (n === 275) {
      p.push(ck(`(select prosrc not like '%biz_alert_cfg%' and prosrc not like '%biz_alerts_eval%' from pg_proc where oid = 'public.biz_alerts(date,date,text,jsonb)'::regprocedure) and (select prosrc not like '%biz_alert_cfg%' from pg_proc where oid = 'public.biz_alert_rules()'::regprocedure)`, 'rollback 275: biz_alerts e biz_alert_rules voltam às definições da 271 (limites fixos, sem leitura de configuração)'));
    }
    if (n === 273) {
      p.push(ck(`${hashOf("public.chat_events_enqueue(jsonb)")} = ${lit(PROD_HASH["public.chat_events_enqueue(jsonb)"])} and ${aclOf("public.chat_events_enqueue(jsonb)")} = '{postgres=X/postgres,service_role=X/postgres}' and ${hashOf("private.chat_apply_message(public.chat_events)")} = ${lit(H266_ESPERADO)}`, 'rollback 273: chat_events_enqueue volta EXATAMENTE à produção (md5 e permissões) e chat_apply_message volta à versão da 266 (md5 do corpo igual ao arquivo)'));
    }
    if (n === 266) {
      p.push(ck(`${hashOf("private.chat_apply_message(public.chat_events)")} = ${lit(PROD_HASH["private.chat_apply_message(public.chat_events)"])} and ${aclOf("private.chat_apply_message(public.chat_events)")} = '{postgres=X/postgres}'`, 'rollback 266: private.chat_apply_message volta EXATAMENTE à definição de produção (md5 e permissões iguais)'));
      p.push(ck(`(select pg_get_constraintdef(oid) from pg_constraint where conname = 'mkt_touches_kind_check') like '%form%quiz%lead_ad%' and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'mkt_touches_kind_check') not like '%click_to_whatsapp%' and not exists (select 1 from public.mkt_touches where kind = 'click_to_whatsapp')`, 'rollback 266: mkt_touches_kind_check restaurada (sem click_to_whatsapp) e nenhum toque CTWA restou'));
      p.push(ck(`not exists (select 1 from public.mkt_attributions where touch_id is not null and touch_id not in (select id from public.mkt_touches)) and not exists (select 1 from public.mkt_sale_attributions where touch_id is not null and touch_id not in (select id from public.mkt_touches))`, 'rollback 266: nenhuma atribuição ficou apontando para toque inexistente'));
    }
    if (n === 264) {
      p.push(ck(`${hashOf("public.chat_billing_meta_set(text,text)")} = ${lit(PROD_HASH["public.chat_billing_meta_set(text,text)"])} and ${aclOf("public.chat_billing_meta_set(text,text)")} like '%authenticated=X%'`, 'rollback 264: public.chat_billing_meta_set volta EXATAMENTE à definição de produção (md5 e permissão)'));
      p.push(ck(`(select count(*) from cron.job where jobname = 'chat-meta-sync-hourly') = 0 and not exists (select 1 from public.chat_message_cost where est_basis ->> 'historico' = 'true' and level = 'desconhecido' and amount_micros is null)`, 'rollback 264: agendamento horário removido e histórico "desconhecido" criado pela 264 apagado'));
      p.push(ck(`exists (select 1 from public.chat_message_cost where provider_message_id = 'wamid.RB3FREE1' and is_free and amount_micros = 0)`, 'rollback 264: a linha de gratuidade identificada (R$ 0) NÃO foi tocada'));
    }
    p.push(`insert into pg_temp.rb_state(k, v) select 'cnt_r${n}', 'x';`);
  }
  p.push(cnts(3));
  p.push(`create temp table fp_s3 as select * from pg_temp.fp();`);
  p.push(dbg("rollback completo × original", "fp0", "fp_s3"));
  p.push(ck(`${diff("fp0", "fp_s3")} = 0`, 'rollback completo: NADA fora do que a Sprint 03 criou foi alterado (funções, colunas, índices, gatilhos, políticas e permissões iguais ao original)'));
  p.push(ck(`${hashesAreProd}`, 'rollback completo: as duas funções existentes alteradas ficam IDÊNTICAS às da produção (md5)'));
  p.push(ck(`(select count(*) from jsonb_each_text((select v::jsonb from pg_temp.rb_state where k = 'cnt0')) e where e.key <> 'audit_log' and (((select v::jsonb from pg_temp.rb_state where k = 'cnt3') ->> e.key)) is distinct from e.value) = 0 and (select v from pg_temp.rb_state where k = 'touch3') = (select v from pg_temp.rb_state where k = 'touch0') and (select v from pg_temp.rb_state where k = 'cost3') = (select v from pg_temp.rb_state where k = 'cost0')`, 'rollback completo: dados anteriores à Sprint 03 preservados (pessoas, oportunidades, vendas, recebíveis, mensagens, custos reais, toques de formulário, auditoria)'));
  p.push(ck(`(select count(*) from public.audit_log) >= ${c(0, "audit_log")}`, 'rollback completo: o histórico de auditoria não perdeu linhas'));
  p.push(ck(`${OWN_TABLES.map((t) => `to_regclass('public.${t}') is null`).join(" and ")} and (select count(*) from cron.job where jobname = 'chat-meta-sync-hourly') = 0`, 'rollback completo: nenhuma tabela da Sprint 03 e nenhum agendamento restou'));
  p.push(asAdm(`rep := rep || pg_temp.chk(public.chat_costs_overview() is not null and public.chat_budget_get() is not null, 'rollback completo: o HP Chat (custos e orçamento da Sprint 02) segue funcionando');`));

  // ---- reaplicação 264→272
  for (const n of NUMS) p.push(`-- ===== reaplica a migration ${n}\n` + mig(n));
  p.push(`create temp table fp_s4 as select * from pg_temp.fp();`);
  p.push(dbg("reaplicação × original", "fp_s0", "fp_s4"));
  p.push(ck(`(select count(*) from ((select * from pg_temp.fp_s0 except select * from pg_temp.fp_s4) union all (select * from pg_temp.fp_s4 except select * from pg_temp.fp_s0)) d) = 0`, `reaplicação 264→${LAST}: o esquema fica IDÊNTICO ao do cenário original (funções, colunas, índices, gatilhos, políticas e permissões)`));
  p.push(ck(`${hashOf("private.chat_apply_message(public.chat_events)")} = (select v from pg_temp.rb_state where k = 'h266') and ${hashOf("public.chat_billing_meta_set(text,text)")} = (select v from pg_temp.rb_state where k = 'h264')`, 'reaplicação: chat_apply_message e chat_billing_meta_set idênticas às do cenário original'));
  p.push(ck(`(select count(*) from cron.job where jobname = 'chat-meta-sync-hourly') = (select v::int from pg_temp.rb_state where k = 'cron0')`, 'reaplicação: o agendamento horário volta ao estado original'));
  p.push(ck(`(select count(*) from public.biz_commercial_settings) = (select count(*) from public.organizations) and not exists (select 1 from public.biz_commercial_settings where ctwa_origin_enabled or ctwa_click_id_enabled)`, 'reaplicação: uma configuração por organização, com a captura DESLIGADA por padrão'));
  p.push(cnts(4));
  p.push(ck(`(select count(*) from jsonb_each_text((select v::jsonb from pg_temp.rb_state where k = 'cnt0')) e where e.key <> 'audit_log' and (((select v::jsonb from pg_temp.rb_state where k = 'cnt4') ->> e.key)) is distinct from e.value) = 0 and (select v from pg_temp.rb_state where k = 'touch4') = (select v from pg_temp.rb_state where k = 'touch0') and (select v from pg_temp.rb_state where k = 'cost4') = (select v from pg_temp.rb_state where k = 'cost0')`, 'reaplicação: dados preexistentes continuam preservados (contagens idênticas)'));
  p.push(asAdm(`rep := rep || pg_temp.chk(public.biz_kpis(current_date - 29, current_date) is not null and public.biz_alerts(current_date - 29, current_date) is not null and public.biz_agent_summary(current_date - 29, current_date) is not null and public.biz_settings_get() is not null, 'reaplicação: a Central (KPIs, alertas, agentes, configuração) volta a funcionar');`));
  p.push(`do $x$ begin raise exception 'RELATORIO_RB3%', (select string_agg(line, '' order by n) from pg_temp.rb_out); end $x$;`);
  return p.join("\n\n");
}

const sql = montar();
if (/^\s*commit\b|^\s*rollback\b|^\s*begin\s*;/im.test(sql.replace(/\$\w*\$[\s\S]*?\$\w*\$/g, ""))) throw new Error("o lote contém begin/commit/rollback soltos: recusado");
mkdirSync(join(ROOT, "supabase/tests/novos/.gerado"), { recursive: true });
writeFileSync(join(ROOT, "supabase/tests/novos/.gerado/rollback-teste-s03.sql"), sql);
if (process.argv.includes("--gerar")) { console.log("SQL gravado (", sql.length, "bytes ) — último rollback:", LAST); process.exit(0); }

const tok = process.env.SUPABASE_ACCESS_TOKEN; if (!tok) throw new Error("SUPABASE_ACCESS_TOKEN ausente (variável do usuário)");
const q = async (query) => (await (await fetch(`https://api.supabase.com/v1/projects/${DEV}/database/query`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify({ query }) })).text());
const estado = async () => q(`select (select md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text,''), '|' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace)) as fns,
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r') as tabelas, (select count(*) from public.people) as pessoas, (select count(*) from public.opportunities) as oportunidades, (select count(*) from public.mkt_touches) as toques,
  (select count(*) from public.chat_message_cost) as custos, (select count(*) from public.audit_log) as auditoria, (select count(*) from cron.job) as agendamentos, (select count(*) from public.organizations) as organizacoes`);
const antes = await estado();
console.log("Dev antes :", antes);
const t0 = Date.now();
const res = await q(sql);
let msg = ""; try { msg = JSON.parse(res).message ?? res; } catch { msg = res; }
const ok = (msg.match(/\[OK\]/g) ?? []).length, falhas = [...msg.matchAll(/\[FALHA\][^\n]*/g)].map((m) => m[0].slice(0, 300));
const i = msg.indexOf("RELATORIO_RB3");
console.log(i >= 0 ? msg.slice(i + 13).trim() : "SEM RELATÓRIO — erro do lote:\n" + msg.slice(0, 2500));
if (i >= 0) writeFileSync(join(RB, "ultimo-relatorio-teste.txt"), `Teste de rollback 264–${LAST} em transação descartável do Dev — ${new Date().toISOString().slice(0, 10)}\nOK=${ok} FALHA=${falhas.length}\n` + msg.slice(i + 13).trim().replace(/\nCONTEXT:[\s\S]*$/, "") + "\n");
console.log(`\nOK=${ok} FALHA=${falhas.length}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const depois = await estado();
console.log("Dev depois:", depois);
const igual = antes === depois;
console.log(igual ? "Dev IDÊNTICO antes e depois (a transação foi desfeita)." : "ATENÇÃO: o estado do Dev mudou!");
process.exit(i >= 0 && falhas.length === 0 && igual ? 0 : 1);
