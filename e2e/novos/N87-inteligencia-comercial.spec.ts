// Sprint 03.5 — Central de Inteligência Comercial. Banco REAL do Dev (nunca produção). Somente leitura: nada é criado nem alterado,
// exceto a leitura das funções biz_* pelo gestor. Capturas de tela reais (desktop e celular) em docs/sprint-03/img-03-5.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { collectErrors, devSql, loginAs, QA } from "../release/helpers-release";
import { CRIAR_DEMO_N87, REMOVER_DEMO_N87 } from "./fixtures-n87";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });
const DIR = "docs/sprint-03/img-03-5";
const shot = async (page: Page, name: string, full = true) => { mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: full }); };
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).click();
const ready = async (page: Page) => { await expect(page.getByTestId("biz-central")).toBeVisible(); await expect(page.getByText("Carregando…")).toHaveCount(0, { timeout: 30_000 }); };

test.describe.serial("@novos Central de Inteligência Comercial (Sprint 03.5)", () => {
  test.setTimeout(180_000);
  // dados fictícios no Dev para que as capturas mostrem números reais (removidos ao final); sem token, o teste roda só com o que já existe
  test.beforeAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) { await devSql(REMOVER_DEMO_N87).catch(() => null); await devSql(CRIAR_DEMO_N87); } });
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await devSql(REMOVER_DEMO_N87).catch(() => null); });

  test("gestor: visão geral com fórmulas, comparação e registros de origem", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia"); await ready(page);
    await expect(page.getByRole("heading", { name: "Inteligência comercial" }).first()).toBeVisible();
    await expect(page.getByTestId("biz-visao")).toBeVisible();
    await expect(page.getByText("ROAS contratado (só mídia)")).toBeVisible();
    await expect(page.getByText("Receita sobre custos monitorados")).toBeVisible();
    await expect(page.getByTestId("biz-contexto")).toContainText("Último toque pago");
    await expect(page.getByRole("tab")).toHaveCount(12);
    await shot(page, "01-visao-geral-desktop");
    // clique no indicador abre os registros que o compõem
    await page.getByRole("button", { name: /Leads/ }).first().click();
    await expect(page.getByTestId("biz-records")).toBeVisible(); await expect(page.getByTestId("biz-records")).toContainText("Somente dados comerciais");
    await shot(page, "02-registros-de-origem", false);
    await page.keyboard.press("Escape");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("funil, drill-down campanha → conjunto → anúncio e criativos", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=funil"); await ready(page);
    await expect(page.getByTestId("biz-funil")).toBeVisible(); await expect(page.getByRole("heading", { name: /Custo por etapa/ })).toBeVisible();
    await shot(page, "03-funil-desktop");
    await tab(page, "Campanhas"); await ready(page);
    await expect(page.getByTestId("biz-nivel-campaign")).toBeVisible(); await shot(page, "04-campanhas-desktop");
    const drill = page.getByTestId("biz-nivel-campaign").getByRole("button", { name: /Conjuntos/ }).first();
    if (await drill.count()) {
      await drill.click(); await ready(page);
      await expect(page.getByTestId("biz-nivel-adset")).toBeVisible(); await expect(page.getByRole("navigation", { name: "Caminho do drill-down" })).toBeVisible();
      await shot(page, "05-conjuntos-desktop");
      const ads = page.getByTestId("biz-nivel-adset").getByRole("button", { name: /Anúncios/ }).first();
      if (await ads.count()) { await ads.click(); await ready(page); await expect(page.getByTestId("biz-nivel-ad")).toBeVisible(); await shot(page, "06-anuncios-desktop"); }
    }
    await tab(page, "Criativos"); await ready(page);
    await expect(page.getByTestId("biz-nivel-creative")).toBeVisible(); await expect(page.getByText(/Miniatura, vídeo\/imagem, texto, título e botão ainda não são sincronizados/)).toBeVisible();
    await shot(page, "07-criativos-desktop");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("atendimento, agendamentos, receita e retorno, jornada e configurações", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia?aba=atendimento"); await ready(page);
    await expect(page.getByTestId("biz-atendimento")).toBeVisible(); await expect(page.getByTestId("biz-quebra-owner")).toBeVisible(); await shot(page, "08-atendimento-desktop");
    await tab(page, "Agendamentos"); await ready(page); await expect(page.getByTestId("biz-agendamentos")).toBeVisible(); await expect(page.getByTestId("biz-quebra-unit")).toBeVisible();
    await tab(page, "Receita e retorno"); await ready(page); await expect(page.getByTestId("biz-receita")).toBeVisible();
    await expect(page.getByText("Visões da receita — não se somam")).toBeVisible(); await expect(page.getByText("ROAS contratado (só mídia)")).toBeVisible(); await shot(page, "09-receita-desktop");
    await tab(page, "Jornada do paciente"); await expect(page.getByTestId("biz-jornada")).toBeVisible();
    const busca = page.getByLabel("Buscar paciente ou lead pelo nome"); await busca.fill("Demo N87"); await page.waitForTimeout(1500);
    if (!(await page.getByRole("listbox", { name: "Resultados" }).count())) { await busca.fill("an"); await page.waitForTimeout(1500); }
    const first = page.getByRole("listbox", { name: "Resultados" }).getByRole("button").first();
    if (await first.count()) { await first.click(); await expect(page.getByTestId("biz-timeline").or(page.getByText("Sem eventos comerciais registrados para esta pessoa."))).toBeVisible({ timeout: 20_000 }); await expect(page.getByText("Sem dados clínicos")).toBeVisible(); }
    await shot(page, "10-jornada-desktop");
    await tab(page, "Configurações"); await expect(page.getByTestId("biz-config")).toBeVisible(); await expect(page.getByText(/Clicar num anúncio não é consentimento/)).toBeVisible(); await shot(page, "11-configuracoes-desktop");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("filtros globais: modelo de atribuição, atendente (verba não se aplica) e limpar", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    await loginAs(context, QA.manager);
    await page.goto("/admin/crm/inteligencia"); await ready(page);
    await page.getByLabel("Modelo de atribuição").selectOption("first_touch"); await ready(page);
    await expect(page.getByTestId("biz-contexto")).toContainText("Primeiro toque conhecido");
    await page.getByRole("button", { name: /Filtros/ }).click();
    const owner = page.getByLabel("Atendente"); const opts = await owner.locator("option").count();
    if (opts > 1) { await owner.selectOption({ index: 1 }); await ready(page); await expect(page.getByText(/não se aplica ao filtro/).first()).toBeVisible(); await shot(page, "12-filtro-atendente", false); }
    await page.getByLabel("Origem", { exact: true }).selectOption("1"); await ready(page);
    await page.getByRole("button", { name: /Limpar filtros/ }).click(); await ready(page);
    await expect(page.getByRole("button", { name: /Filtros$/ })).toBeVisible();
  });

  test("somente administradores: comercial não acessa a Central", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    await loginAs(context, QA.comercial);
    await page.goto("/admin/crm/inteligencia");
    await expect(page.getByTestId("biz-central")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Inteligência comercial" })).toHaveCount(0);
  });

  test("celular: sem rolagem lateral e tabelas viram cartões", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD, "precisa da senha de QA do Dev");
    await loginAs(context, QA.manager); await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/crm/inteligencia"); await ready(page); await noOverflow(page); await shot(page, "13-visao-geral-celular");
    await page.goto("/admin/crm/inteligencia?aba=campanhas"); await ready(page); await noOverflow(page);
    await expect(page.getByTestId("biz-nivel-campaign").getByRole("list", { name: "Campanhas" })).toBeVisible(); await shot(page, "14-campanhas-celular");
    await page.goto("/admin/crm/inteligencia?aba=funil"); await ready(page); await noOverflow(page); await shot(page, "15-funil-celular");
    await page.goto("/admin/crm/inteligencia?aba=receita"); await ready(page); await noOverflow(page);
  });
});
