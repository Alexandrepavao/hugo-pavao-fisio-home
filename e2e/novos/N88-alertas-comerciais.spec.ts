// Sprint 03.6 — Alertas e recomendações comerciais. Banco REAL do Dev (nunca produção). Somente leitura das funções biz_alerts / biz_alert_rules;
// dados fictícios "Demo N87" criados e removidos pelo próprio teste. Capturas reais em docs/sprint-03/img-03-6.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { collectErrors, devSql, loginAs, QA } from "../release/helpers-release";
import { CRIAR_DEMO_N87, REMOVER_DEMO_N87 } from "./fixtures-n87";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });
const DIR = "docs/sprint-03/img-03-6";
const shot = async (page: Page, name: string) => { mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: true }); };
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
const ready = async (page: Page) => { await expect(page.getByTestId("biz-alertas")).toBeVisible({ timeout: 30_000 }); await expect(page.getByText("Carregando…")).toHaveCount(0, { timeout: 30_000 }); };

test.describe.serial("@novos Alertas comerciais (Sprint 03.6)", () => {
  test.setTimeout(180_000);
  test.beforeAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) { await devSql(REMOVER_DEMO_N87).catch(() => null); await devSql(CRIAR_DEMO_N87); } });
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await devSql(REMOVER_DEMO_N87).catch(() => null); });

  test("gestor: alertas com evidência, ação sugerida e as 12 regras avaliadas, sem ação automática", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=alertas"); await ready(page);
    await expect(page.getByTestId("biz-alertas")).toContainText("Nenhuma campanha foi pausada");
    await expect(page.getByTestId("biz-alertas")).toContainText("não disparam");
    await expect(page.getByTestId("biz-regras").getByRole("listitem")).toHaveCount(12);
    for (const c of await page.getByTestId("biz-alerta").all()) {
      await expect(c).toContainText("Evidência"); await expect(c).toContainText("Ação sugerida"); await expect(c).toContainText("Amostra"); await expect(c).toContainText("Período");
    }
    // nada de botão que altere campanha, orçamento ou envie mensagem
    await expect(page.getByRole("button", { name: /pausar|aumentar orçamento|enviar mensagem|disparar/i })).toHaveCount(0);
    await shot(page, "01-alertas-desktop");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("período curto: regras de comparação não disparam por amostra pequena", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=alertas"); await ready(page);
    await page.getByLabel("Período", { exact: true }).selectOption("hoje"); await ready(page);
    await expect(page.getByTestId("biz-regras")).toContainText(/Amostra insuficiente|Sem dados/);
    await expect(page.getByTestId("biz-alerta").filter({ hasText: "Queda da conversão" })).toHaveCount(0);
  });

  test("somente administradores e celular sem rolagem lateral", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    await loginAs(context, QA.manager); await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/crm/inteligencia?aba=alertas"); await ready(page); await noOverflow(page); await shot(page, "02-alertas-celular");
    const ctx2 = await page.context().browser()!.newContext(); const p2 = await ctx2.newPage();
    await loginAs(ctx2, QA.comercial); await p2.goto("/admin/crm/inteligencia?aba=alertas");
    await expect(p2.getByTestId("biz-alertas")).toHaveCount(0); await ctx2.close();
  });
});
