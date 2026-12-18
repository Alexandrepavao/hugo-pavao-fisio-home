// HP Chat · Homologação final da Sprint 02 — AUDITORIA VISUAL da Central de Custos e da Conciliação (desktop e celular). Banco REAL do Dev (nunca produção).
// Monta um cenário de teste (razão de custos, faturas, ajuste, proposta, orçamentos por unidade/número, dados simulados da Meta, e-mail simulado), tira as capturas de TODAS as abas
// e desfaz tudo no fim (wamid.N79E2E…, faturas N79E2E-…, só linhas criadas por esta execução). Nada é enviado à Meta e nenhum e-mail sai.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { collectErrors, devSql, loginAs, QA, rest, runId, signIn } from "../release/helpers-release";

const DIR = "docs/hp-chat-sprint-02/img-auditoria";
const rows = (sql: string) => devSql(sql) as Promise<Record<string, unknown>[]>;
const spNow = new Date(Date.now() - 3 * 3600e3); const pad = (n: number) => String(n).padStart(2, "0");
const firstOf = (back: number) => new Date(Date.UTC(spNow.getUTCFullYear(), spNow.getUTCMonth() - back, 1));
const lastOf = (back: number) => new Date(Date.UTC(spNow.getUTCFullYear(), spNow.getUTCMonth() - back + 1, 0));
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const MOBILE = { width: 390, height: 844 }; const DESKTOP = { width: 1440, height: 900 };

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: DESKTOP });
test.describe.serial("@novos Auditoria visual da Central de Custos e da Conciliação (Sprint 02 · homologação final)", () => {
  test.setTimeout(420_000);
  const ph = `9${String(Date.now()).slice(-14)}`; const startedAt = new Date().toISOString(); const num = (n: number) => `N79E2E-${runId}-${n}`;
  let orgId = ""; let unitA = ""; let unitB = ""; let acc = ""; let mgrId = ""; let comId = ""; let catExisted = false; const report: string[] = [];
  const org = () => `'${orgId}'`;
  const clean = async () => {
    const q = (s: string) => devSql(`set session_replication_role = replica; ${s}`).catch(() => null);
    if (!orgId) { const u = await rows(`select org_id from public.units where slug = 'sao-paulo'`); orgId = (u[0]?.org_id as string) ?? ""; if (!orgId) return; }
    const inv = `select id from public.chat_invoices where invoice_number like 'N79E2E-${runId}-%'`;
    await q(`delete from public.payables where org_id = ${org()} and description like '%N79E2E-${runId}-%'`);
    await q(`delete from public.chat_expense_proposal_lines where proposal_id in (select id from public.chat_expense_proposals where invoice_id in (${inv}))`);
    await q(`delete from public.chat_expense_proposals where invoice_id in (${inv})`);
    await q(`delete from public.chat_recon_events where recon_id in (select id from public.chat_reconciliations where org_id = ${org()} and period in ('${iso(firstOf(1))}', '${iso(firstOf(2))}')); delete from public.chat_recon_adjustments where recon_id in (select id from public.chat_reconciliations where org_id = ${org()} and period in ('${iso(firstOf(1))}', '${iso(firstOf(2))}'));`);
    await q(`delete from public.chat_reconciliations where org_id = ${org()} and period in ('${iso(firstOf(1))}', '${iso(firstOf(2))}') and updated_at >= '${startedAt}'::timestamptz - interval '1 minute'`);
    await q(`delete from public.chat_invoices where invoice_number like 'N79E2E-${runId}-%'`);
    await q(`delete from public.chat_message_cost where provider_message_id like 'wamid.N79E2E${runId}%'`);
    await q(`delete from public.chat_budget_scope_alerts where org_id = ${org()} and reached_at >= '${startedAt}'::timestamptz - interval '1 minute'`);
    await q(`delete from public.chat_budget_scopes where org_id = ${org()} and valid_from >= '${startedAt}'::timestamptz - interval '1 minute'`);
    await q(`delete from public.chat_notify_outbox where org_id = ${org()} and created_at >= '${startedAt}'::timestamptz - interval '1 minute'`);
    await q(`delete from public.chat_meta_pricing where org_id = ${org()} and simulated and fetched_at >= '${startedAt}'::timestamptz - interval '1 minute'`);
    await q(`delete from public.chat_meta_runs where org_id = ${org()} and mode = 'simulado' and started_at >= '${startedAt}'::timestamptz - interval '1 minute'`);
    await devSql(`delete from public.chat_accounts where phone_number_id = '${ph}'`).catch(() => null);
    if (!catExisted) await devSql(`delete from public.finance_categories where org_id = ${org()} and name = 'Tecnologia e comunicação' and not exists (select 1 from public.payables p where p.category_id = finance_categories.id)`).catch(() => null);
  };
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  const settle = async (page: Page) => { await page.waitForLoadState("networkidle").catch(() => null); await page.waitForTimeout(2600); };      // as barras do gráfico crescem em ~1,5 s: espera terminar antes da captura
  const shot = async (page: Page, vp: "desktop" | "mobile", name: string) => {
    mkdirSync(DIR, { recursive: true }); await settle(page);
    const text = await page.locator("main").innerText().catch(() => ""); const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const bad = /\bNaN\b|undefined|\[object Object\]|Infinity/.test(text); const bars = await page.evaluate(() => [...document.querySelectorAll(".recharts-bar-rectangle")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; }).length); const charts = await page.locator(".recharts-wrapper").count();
    report.push(`${vp} · ${name}: ${bad ? "TEXTO INVÁLIDO" : "ok"} · rolagem lateral ${overflow > 1 ? `SIM (${overflow}px)` : "não"} · gráficos ${charts} (barras visíveis: ${bars})`); if (/^(01-|02-)/.test(name)) expect(bars, `gráficos sem barras em ${vp}/${name}`).toBeGreaterThan(0);
    await page.screenshot({ path: `${DIR}/${vp}-${name}.png`, fullPage: true }); expect(bad, `texto inválido em ${vp}/${name}`).toBe(false); expect(overflow, `rolagem lateral em ${vp}/${name}`).toBeLessThanOrEqual(1);
  };
  const goCentral = async (page: Page, aba: string) => { await page.goto(`/admin/crm/custos?aba=${aba}`); await expect(page.getByTestId("central-custos")).toBeVisible({ timeout: 40_000 }); };
  const goConc = async (page: Page, sec: string) => { await goCentral(page, "conciliacao"); await expect(page.getByTestId("custos-conciliacao")).toBeVisible({ timeout: 30_000 }); await page.getByTestId(`conc-${sec}`).click(); };

  test("fixture: cenário de teste no Dev (razão, faturas, ajuste, proposta, orçamentos, Meta e e-mail simulados)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    await clean();
    const u = (await rows(`select id, org_id from public.units where slug = 'sao-paulo'`))[0]; unitA = u.id as string; orgId = u.org_id as string;
    unitB = ((await rows(`select id from public.units where org_id = '${orgId}' and id <> '${unitA}' and active order by created_at limit 1`))[0]?.id as string) ?? unitA;
    catExisted = (await rows(`select 1 from public.finance_categories where org_id = '${orgId}' and name = 'Tecnologia e comunicação' and kind = 'expense'`)).length > 0;
    const sm = await signIn(QA.manager); const sc = await signIn(QA.comercial); mgrId = sm.user.id; comId = sc.user.id;
    await devSql(`insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout, label) values ('${orgId}', '${unitA}', '${ph}', '9${ph.slice(1)}', 'team', 'Número de teste N79')`);
    acc = (await rows(`select id from public.chat_accounts where phone_number_id = '${ph}'`))[0].id as string;
    const probe = await rows(`select count(*)::int n from public.chat_invoices where org_id = '${orgId}' and competence in ('${iso(firstOf(1))}', '${iso(firstOf(2))}')`); expect(Number(probe[0].n), "o Dev já tem faturas nesses meses").toBe(0);
    // razão do mês corrente: 5 tipos de linha em 12 dias, dois atendentes, duas unidades
    await devSql(`insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, est_category, meta_category, est_micros, est_done_at, cls_micros, cls_done_at, is_free, bucket_at, author_user_id)
      select '${orgId}', '${acc}', case when g % 2 = 0 then '${unitA}'::uuid else '${unitB}'::uuid end, 'wamid.N79E2E${runId}c' || g,
        case g % 5 when 4 then 'desconhecido' when 1 then 'estimado' else 'classificado' end,
        case g % 5 when 0 then 35000 when 1 then 321700 when 2 then 0 when 3 then 321700 else null end,
        case g % 5 when 0 then 'utility' when 1 then 'marketing' when 2 then 'service' when 3 then 'marketing' else null end,
        case when g % 5 in (0, 2, 3) then (case g % 5 when 0 then 'utility' when 2 then 'service' else 'marketing' end) end,
        case g % 5 when 0 then 35000 when 1 then 321700 when 2 then 0 when 3 then 321700 else null end, case when g % 5 <> 4 then now() end,
        case g % 5 when 0 then 35000 when 2 then 0 when 3 then 321700 end, case when g % 5 in (0, 2, 3) then now() end, g % 5 = 2,
        (((now() at time zone 'America/Sao_Paulo')::date - (g % 12))::timestamp + interval '10 hours') at time zone 'America/Sao_Paulo', case when g % 3 = 0 then '${comId}'::uuid else '${mgrId}'::uuid end
      from generate_series(1, 60) g`);
    const past = (back: number, n: number, price: number, k: string) => `insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, level, amount_micros, est_category, meta_category, est_micros, est_done_at, cls_micros, cls_done_at, is_free, bucket_at, author_user_id)
      select '${orgId}', '${acc}', '${unitA}', 'wamid.N79E2E${runId}${k}' || g, 'classificado', ${price}, 'utility', 'utility', ${price}, now(), ${price}, now(), false, ('${iso(new Date(firstOf(back).getTime() + 3 * 864e5))}'::date + interval '12 hours') at time zone 'America/Sao_Paulo', '${mgrId}' from generate_series(1, ${n}) g`;
    await devSql(past(1, 10, 35000, "p")); await devSql(past(2, 3, 321700, "q"));
    // faturas: mês anterior confere; dois meses atrás diverge (e recebe um ajuste justificado parcial)
    const inv = (n: number, back: number, orig: number) => ({ p: { account: `N79-${runId}`, number: num(n), period_from: iso(firstOf(back)), period_to: iso(lastOf(back)), issue_date: iso(new Date(lastOf(back).getTime() + 864e5)), due_date: iso(new Date(lastOf(back).getTime() + 15 * 864e5)), currency: "BRL", original: orig, taxes: 0, credits: 0, adjustments: 0, total: orig } });
    const r1 = await rest(sm, "POST", "rpc/chat_invoice_import", inv(1, 1, 0.35)); expect(r1.body?.ok, JSON.stringify(r1.body)).toBe(true);
    const r2 = await rest(sm, "POST", "rpc/chat_invoice_import", inv(2, 2, 1.2)); expect(r2.body?.ok, JSON.stringify(r2.body)).toBe(true);
    const adj = await rest(sm, "POST", "rpc/chat_recon_adjust", { p_period: iso(firstOf(2)), p_kind: "credito", p_amount_micros: 100000, p_reason: "Crédito promocional informado na fatura (teste N79)" }); expect(adj.body?.ok, JSON.stringify(adj.body)).toBe(true);
    const pr = await rest(sm, "POST", "rpc/chat_expense_proposal_build", { p_invoice: r1.body.invoice_id }); expect(pr.body?.ok, JSON.stringify(pr.body)).toBe(true);
    // orçamentos por unidade e por número (geram alertas), e-mail simulado e Meta simulada
    const b1 = await rest(sm, "POST", "rpc/chat_budget_scope_save", { p_type: "unit", p_scope: unitA, p_amount: 8, p_note: "Orçamento de teste N79" }); expect(b1.body?.ok, JSON.stringify(b1.body)).toBe(true);
    const b2 = await rest(sm, "POST", "rpc/chat_budget_scope_save", { p_type: "account", p_scope: acc, p_amount: 12, p_note: "Orçamento de teste N79" }); expect(b2.body?.ok, JSON.stringify(b2.body)).toBe(true);
    await rest(sm, "POST", "rpc/chat_notify_simulate", {});
    const ms = await rest(sm, "POST", "rpc/chat_meta_simulate", { p_confirm: "SIMULAR", p_from: iso(firstOf(0)), p_to: iso(new Date(Date.UTC(spNow.getUTCFullYear(), spNow.getUTCMonth(), spNow.getUTCDate()))) }); expect(ms.body?.ok, JSON.stringify(ms.body)).toBe(true);
  });

  const CENTRAL: [string, string][] = [["visao", "01-visao-geral"], ["consumo", "02-consumo-graficos"], ["mensagens", "03-extrato-de-mensagens"], ["atendentes", "04-atendentes"], ["unidades", "05-unidades"], ["tarifas", "06-tarifas"], ["orcamentos", "07-orcamento"], ["configuracoes", "08-configuracoes-da-conta"]];
  const CONC: [string, string][] = [["fechamento", "09-conciliacao-fechamento-mensal"], ["faturas", "10-faturas"], ["propostas", "11-propostas-financeiras"], ["meta", "12-integracao-meta"]];
  for (const [vp, size] of [["desktop", DESKTOP], ["mobile", MOBILE]] as const) {
    test(`capturas ${vp}: todas as abas da Central de Custos e da Conciliação`, async ({ page, context }) => {
      test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); await page.setViewportSize(size); const errs = collectErrors(page); await loginAs(context, QA.manager);
      for (const [aba, nome] of CENTRAL) { await goCentral(page, aba); await shot(page, vp, nome); }
      for (const [sec, nome] of CONC) { await goConc(page, sec); if (sec === "fechamento") { const m = page.getByTestId("recon-mes").filter({ has: page.locator("[data-status]") }).first(); await expect(page.getByTestId("recon-fechamento")).toBeVisible(); void m; } await shot(page, vp, nome); }
      // detalhe de um mês com fatura e ajuste (mês divergente) — a tela mais densa
      await goConc(page, "fechamento"); const mes = page.getByTestId("recon-mes").nth(2); await mes.getByTestId("recon-abrir").click(); await expect(page.getByTestId("recon-detalhe")).toBeVisible({ timeout: 20_000 }); await shot(page, vp, "13-conciliacao-detalhe-do-mes");
      expect(errs, errs.join("\n")).toEqual([]);
    });
  }
  test("resumo da auditoria visual", async () => { test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev"); console.log("\n" + report.join("\n")); expect(report.some((l) => l.includes("INVÁLIDO") || l.includes("rolagem lateral SIM"))).toBe(false); });
});
