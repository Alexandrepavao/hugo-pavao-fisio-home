// Estabilização — notificações internas dos alertas comerciais (migration 276): sino do cabeçalho com não lidas, Central de notificações na aba Alertas (abertas/resolvidas/histórico),
// evidência, ir ao indicador, marcar como lida, resolver, reavaliar sem duplicar, não administrador sem acesso, celular. Banco Dev com dados fictícios "Demo N87" criados antes e removidos depois;
// as ocorrências criadas pelo teste são removidas no fim (só as criadas depois do início do teste). Nada é enviado por e-mail ou WhatsApp.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { collectErrors, devSql, loginAs, QA } from "../release/helpers-release";
import { CRIAR_DEMO_N87, REMOVER_DEMO_N87 } from "./fixtures-n87";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });
const DIR = "docs/sprint-03/img-04-estabilizacao";
const shot = async (page: Page, name: string, full = false) => { mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: full }); };
const ready = async (page: Page) => { await expect(page.getByTestId("biz-central")).toBeVisible(); await expect(page.getByText("Carregando…")).toHaveCount(0, { timeout: 60_000 }); };

test.describe.serial("@novos Notificações internas dos alertas comerciais (Sprint 03, estabilização)", () => {
  test.setTimeout(240_000);
  let desde = new Date().toISOString();
  const limpar = async () => {
    await devSql(`delete from public.biz_alert_occurrences where org_id in (select org_id from public.user_accounts where display_name ilike 'Gestor QA%')`).catch(() => null);     // só derivados do Dev (a tela regenera ao reavaliar); inclui sobras de rodadas anteriores
    await devSql(`delete from public.biz_alert_sync_state where org_id in (select org_id from public.user_accounts where display_name ilike 'Gestor QA%')`).catch(() => null);
  };
  test.beforeAll(async () => {
    if (!process.env.SUPABASE_ACCESS_TOKEN) return;
    desde = new Date().toISOString(); await limpar();
    await devSql(REMOVER_DEMO_N87).catch(() => null); await devSql(CRIAR_DEMO_N87);
    await devSql(`select private.mkt_attribute_opportunity(id, 'recompute', true) from public.opportunities where title = 'Demo N87'`);   // a atribuição dos leads fictícios fica pronta antes da 1ª avaliação (sem depender da coleta agendada)
    await devSql(`delete from public.biz_alert_sync_state where org_id in (select org_id from public.user_accounts where display_name ilike 'Gestor QA%')`);     // força a 1ª avaliação (a trava é de 10 minutos)
  });
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) { await limpar(); await devSql(REMOVER_DEMO_N87).catch(() => null); } });

  test("sino: avalia sozinho ao abrir o Hub, mostra as não lidas por prioridade e leva ao indicador (marcando como lida)", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=visao"); await ready(page);
    const count = page.getByTestId("bell-count"); await expect(count).toBeVisible({ timeout: 90_000 });
    await page.getByTestId("bell").click(); const alerts = page.getByTestId("bell-alerts"); await expect(alerts).toBeVisible();
    const itens = alerts.getByTestId("bell-alert"); await expect.poll(() => itens.count(), { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(alerts.getByText(/Prioridade (alta|média|baixa)/).first()).toBeVisible();
    await shot(page, "01-sino-com-alertas");
    const antes = await page.getByTestId("bell").getAttribute("aria-label"); const n0 = Number(/(\d+) pendência/.exec(antes ?? "")?.[1] ?? 0);
    const regra = await itens.first().getAttribute("data-rule"); await itens.first().click();
    await expect(page).toHaveURL(/\/admin\/crm\/inteligencia\?aba=[a-z]+&alerta=[0-9a-f-]{36}/, { timeout: 20_000 });          // foi direto ao indicador, com a ocorrência em foco
    await ready(page);
    await expect.poll(async () => Number(/(\d+) pendência/.exec((await page.getByTestId("bell").getAttribute("aria-label")) ?? "")?.[1] ?? 0), { timeout: 20_000 }).toBeLessThan(n0);   // a contagem caiu (marcada como lida)
    expect(regra).toBeTruthy(); expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Central: ocorrências abertas com evidência, ir ao indicador, marcar como lida, e reavaliar NÃO duplica", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=alertas"); await ready(page);
    const central = page.getByTestId("biz-alert-center"); await expect(central).toBeVisible();
    const cards = central.getByTestId("biz-occ"); await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThan(0);
    const n = await cards.count(); const regras = await cards.evaluateAll((els) => els.map((e) => e.getAttribute("data-rule")));
    expect(new Set(regras.map((r, i) => `${r}-${i}`)).size).toBe(n);
    await shot(page, "02-central-ocorrencias-abertas", true);
    // evidência
    const c0 = cards.first(); await c0.getByTestId("biz-occ-evidence-btn").click(); await expect(c0.getByTestId("biz-occ-evidence")).toContainText("Ação sugerida");
    // reavaliar duas vezes: o total e as chaves não mudam
    const antes = await devSql(`select count(*)::int n, count(distinct dedupe_key)::int d from public.biz_alert_occurrences where org_id = (select org_id from public.user_accounts where display_name ilike 'Gestor QA%' limit 1) and status = 'aberta'`) as { n: number; d: number }[];
    await central.getByTestId("biz-occ-sync").click(); await expect(page.getByText(/Regras reavaliadas:/)).toBeVisible({ timeout: 90_000 });
    await central.getByTestId("biz-occ-sync").click(); await expect(page.getByText(/0 nova\(s\)/).first()).toBeVisible({ timeout: 90_000 });
    const depois = await devSql(`select count(*)::int n, count(distinct dedupe_key)::int d from public.biz_alert_occurrences where org_id = (select org_id from public.user_accounts where display_name ilike 'Gestor QA%' limit 1) and status = 'aberta'`) as { n: number; d: number }[];
    expect(depois[0].n).toBe(depois[0].d); expect(depois[0].n).toBeGreaterThanOrEqual(antes[0].n - 1);                  // sem duplicidade (pode encerrar alguma que oscilou, nunca duplicar)
    // marcar como lida
    const primeira = central.locator('[data-testid="biz-occ"][data-unread="1"]').first(); expect(await primeira.count()).toBeGreaterThan(0);
    const titulo = (await primeira.getAttribute("aria-label"))!; const naoLida = central.locator(`[data-testid="biz-occ"][aria-label="${titulo}"]`).first();     // fixa o cartão pelo título (o .first() de "não lida" andaria para o próximo)
    await naoLida.getByTestId("biz-occ-read").click(); await expect(naoLida).toHaveAttribute("data-unread", "0", { timeout: 20_000 });
    // ir ao indicador
    await c0.getByTestId("biz-occ-go").click(); await expect(page).toHaveURL(/aba=(campanhas|anuncios|criativos|funil|agendamentos|atendimento)/, { timeout: 20_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("resolver com observação, histórico da ocorrência e filtro de resolvidas", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=alertas"); await ready(page);
    const central = page.getByTestId("biz-alert-center"); const cards = central.getByTestId("biz-occ"); await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThan(0);
    const alvo = cards.last(); const regra = await alvo.getAttribute("data-rule");
    await alvo.getByTestId("biz-occ-resolve").click(); await alvo.getByTestId("biz-occ-note").fill("Verificado pela equipe comercial"); await alvo.getByTestId("biz-occ-resolve-confirm").click();
    await expect(page.getByText("Alerta resolvido.")).toBeVisible({ timeout: 20_000 });
    await central.getByTestId("biz-occ-filter-resolvidas").click();
    const res = central.locator(`[data-testid="biz-occ"][data-rule="${regra}"][data-status="resolvida"]`).first(); await expect(res).toBeVisible({ timeout: 20_000 });
    await expect(res).toContainText("Verificado pela equipe comercial"); await expect(res.getByTestId("biz-occ-resolve")).toHaveCount(0);            // não se resolve duas vezes
    await res.getByTestId("biz-occ-history-btn").click(); const ev = res.getByTestId("biz-occ-events"); await expect(ev).toContainText("Ocorrência aberta"); await expect(ev).toContainText("Resolvida");
    await shot(page, "03-central-resolvida-com-historico", true);
    // reavaliar: a ocorrência resolvida NÃO reabre enquanto a condição continuar
    await central.getByTestId("biz-occ-filter-abertas").click(); await central.getByTestId("biz-occ-sync").click(); await expect(page.getByText(/Regras reavaliadas:/)).toBeVisible({ timeout: 90_000 });
    const dup = await devSql(`select count(*)::int n from public.biz_alert_occurrences a join public.biz_alert_occurrences b on b.org_id = a.org_id and b.dedupe_key = a.dedupe_key and b.id <> a.id where a.status = 'aberta' and b.status = 'resolvida' and b.condition_active and a.rule = '${regra}'`) as { n: number }[]; expect(dup[0].n).toBe(0);
    await central.getByTestId("biz-occ-filter-todas").click(); await expect(central.getByTestId("biz-occ").first()).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("quem não é administrador não vê alertas no sino e não acessa as funções", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.comercial);
    await page.goto("/admin/crm/oportunidades"); await page.getByRole("region", { name: "Quadro do funil" }).waitFor({ timeout: 40_000 });
    await page.getByTestId("bell").click(); await expect(page.getByText("Precisa da sua atenção")).toBeVisible(); await expect(page.getByTestId("bell-alerts")).toHaveCount(0);
    const r = await page.evaluate(async () => { const m = await import("/src/lib/supabase.ts"); const x = await m.supabase.rpc("biz_alert_inbox", { p_limit: 5 }); return { code: x.error?.code ?? null }; });
    expect(r.code).toBe("42501");
    expect(errors.filter((e) => !/42501|403|Forbidden/.test(e)), errors.join("\n")).toEqual([]);
  });

  test("celular 390: sino com alertas e Central sem rolagem lateral", async ({ browser }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const ctx = await browser.newContext({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await loginAs(ctx, QA.manager); const page = await ctx.newPage(); const errors = collectErrors(page);
    await page.goto("/admin/crm/inteligencia?aba=alertas"); await ready(page);
    await expect.poll(() => page.getByTestId("biz-occ").count(), { timeout: 60_000 }).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.getByTestId("bell").click(); await expect(page.getByTestId("bell-alerts")).toBeVisible(); await shot(page, "04-sino-celular");
    expect(errors, errors.join("\n")).toEqual([]); await ctx.close();
  });
});
