// Sprint 03 (homologação) — auditoria visual da Central de Inteligência Comercial: capturas REAIS das 12 abas (desktop e celular), biblioteca de criativos
// (grade, tabela, detalhe, comparação) e configuração dos alertas (editar, desativar, histórico, restaurar). Banco Dev com dados fictícios "Demo N87/N94"
// criados antes e removidos depois. Nunca produção. As miniaturas fictícias são servidas pelo próprio teste (as imagens reais da Meta não são baixadas).
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { collectErrors, devSql, loginAs, QA } from "../release/helpers-release";
import { CRIAR_DEMO_N87, REMOVER_DEMO_N87 } from "./fixtures-n87";
import { CRIAR_DEMO_N94, REMOVER_DEMO_N94 } from "./fixtures-n94";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });
const DIR = "docs/sprint-03/img-03-homologacao";
const ABAS: [string, string, string][] = [
  ["visao", "01-visao-geral", "biz-visao"], ["funil", "02-funil", "biz-funil"], ["campanhas", "03-campanhas", "biz-nivel-campaign"], ["conjuntos", "04-conjuntos", "biz-nivel-adset"],
  ["anuncios", "05-anuncios", "biz-nivel-ad"], ["criativos", "06-biblioteca-de-criativos", "biz-hier-creative"], ["jornada", "07-jornada-individual", "biz-jornada"], ["atendimento", "08-atendimento", "biz-atendimento"],
  ["agendamentos", "09-agendamentos", "biz-agendamentos"], ["receita", "10-receita-e-retorno", "biz-receita"], ["alertas", "11-alertas", "biz-alertas"], ["configuracoes", "12-configuracoes", "biz-config"],
];
const shot = async (page: Page, name: string, full = true) => {
  mkdirSync(DIR, { recursive: true });
  if (full) { await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); }); await page.waitForTimeout(400); } // carrega as imagens "lazy" antes da captura
  await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: full }); };
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
const ready = async (page: Page) => { await expect(page.getByTestId("biz-central")).toBeVisible(); await expect(page.getByText("Carregando…")).toHaveCount(0, { timeout: 30_000 }); };
// miniaturas fictícias: um quadrado colorido com o número, servido no lugar de qualquer endereço de imagem da Meta
const fakeImages = async (context: BrowserContext) => context.route(/fbcdn\.net\/demo-n94\//, (route) => {
  const n = Number(/demo-n94\/(\d+)/.exec(route.request().url())?.[1] ?? 0); const hue = (n * 47) % 360;
  route.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="hsl(${hue},55%,45%)"/><text x="320" y="360" font-size="160" text-anchor="middle" fill="white" font-family="sans-serif">Demo ${n}</text></svg>` });
});

test.describe.serial("@novos Homologação visual da Central de Inteligência Comercial (Sprint 03)", () => {
  test.setTimeout(240_000);
  test.beforeAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) { await devSql(REMOVER_DEMO_N94).catch(() => null); await devSql(REMOVER_DEMO_N87).catch(() => null); await devSql(CRIAR_DEMO_N87); await devSql(CRIAR_DEMO_N94); } });
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) { await devSql(REMOVER_DEMO_N94).catch(() => null); await devSql(REMOVER_DEMO_N87).catch(() => null); } });

  test("desktop: as 12 abas abrem sem erro, com dados e sem rolagem lateral", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager); await fakeImages(context);
    for (const [aba, nome, tid] of ABAS) {
      await page.goto(`/admin/crm/inteligencia?aba=${aba}`); await ready(page);
      await expect(page.getByTestId(tid).first()).toBeVisible(); await noOverflow(page); await shot(page, `${nome}-desktop`);
    }
    await expect(page.getByRole("tab")).toHaveCount(12);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("biblioteca de criativos: grade, tabela, detalhe e comparação", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager); await fakeImages(context);
    await page.goto("/admin/crm/inteligencia?aba=criativos"); await ready(page);
    await expect(page.getByTestId("biz-creative-grid")).toBeVisible();
    await expect(page.getByText(/Título fictício/).first()).toBeVisible();
    await expect(page.locator("img[src*='demo-n94']").first()).toBeVisible();
    await page.getByRole("button", { name: "Tabela" }).click(); await expect(page.getByTestId("biz-creative-table")).toBeVisible(); await shot(page, "14-criativos-tabela-desktop");
    await page.getByRole("button", { name: "Grade" }).click();
    await page.getByRole("button", { name: /Abrir criativo/ }).first().click();
    await expect(page.getByTestId("biz-creative-detail")).toBeVisible(); await expect(page.getByText("O que não está disponível e por quê")).toBeVisible(); await shot(page, "15-criativo-detalhe-desktop", false);
    await page.keyboard.press("Escape");
    const marcar = page.getByTestId("biz-creative-grid").getByRole("checkbox"); await marcar.nth(0).check(); await marcar.nth(1).check();
    await page.getByRole("button", { name: /Comparar/ }).click(); await expect(page.getByTestId("biz-creative-compare")).toBeVisible(); await shot(page, "16-criativos-comparacao-desktop", false);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("configuração dos alertas: editar, desativar, ver histórico e restaurar os padrões", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    page.on("dialog", (d) => void d.accept());
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=configuracoes"); await ready(page);
    const cfg = page.getByTestId("biz-alert-config"); await expect(cfg).toBeVisible(); await expect(cfg.getByTestId("biz-alert-cfg-rule")).toHaveCount(12);
    await expect(cfg.getByText(/Envio de avisos/)).toBeVisible();
    // começa de um estado conhecido (padrões) e altera duas regras
    const restoreAll = cfg.getByRole("button", { name: "Restaurar todos os padrões" });
    if (await restoreAll.isEnabled()) { await restoreAll.click(); await expect(cfg.getByText(/Padrões restaurados|Já estava/)).toBeVisible(); }
    const r4 = cfg.locator("[data-rule='pico_cac']"); const alta = r4.getByLabel(/Aumento do CAC de mídia: prioridade/);
    await alta.selectOption("baixa"); await r4.getByLabel(/janela de análise/).selectOption("14");
    await r4.getByRole("button", { name: "Salvar regra" }).click(); await expect(cfg.getByText("Regra salva.")).toBeVisible();
    const r8 = cfg.locator("[data-rule='resposta_lenta']"); await r8.getByLabel(/Primeira resposta lenta: ligada|Regra ligada: Primeira resposta lenta/).uncheck();
    await r8.getByRole("button", { name: "Salvar regra" }).click(); await expect(r8.getByText("Desativada")).toBeVisible();
    await expect(r4.getByText("Personalizada")).toBeVisible();
    await expect(page.getByTestId("biz-alert-history")).toContainText("Aumento do CAC de mídia"); await shot(page, "18-config-alertas-editado-desktop");
    // a aba de alertas mostra a regra desativada
    await page.goto("/admin/crm/inteligencia?aba=alertas"); await ready(page);
    await expect(page.getByTestId("biz-regras")).toContainText("Desativada"); await shot(page, "19-alertas-regra-desativada-desktop");
    // restaura
    await page.goto("/admin/crm/inteligencia?aba=configuracoes"); await ready(page);
    await page.getByTestId("biz-alert-config").getByRole("button", { name: "Restaurar todos os padrões" }).click();
    await expect(page.getByTestId("biz-alert-config").getByText("Padrões restaurados.")).toBeVisible();
    await expect(page.getByTestId("biz-alert-config").getByText("Personalizada")).toHaveCount(0);
    await shot(page, "20-config-alertas-restaurado-desktop");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("celular: as 12 abas sem rolagem lateral", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager); await fakeImages(context); await page.setViewportSize({ width: 390, height: 844 });
    for (const [aba, nome, tid] of ABAS) {
      await page.goto(`/admin/crm/inteligencia?aba=${aba}`); await ready(page);
      await expect(page.getByTestId(tid).first()).toBeVisible(); await noOverflow(page); await shot(page, `${nome}-celular`);
    }
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
