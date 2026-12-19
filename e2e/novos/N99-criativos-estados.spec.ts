// Estabilização — estados da biblioteca de criativos (migration 277): imagem válida, referência expirada, vídeo sem miniatura, criativo pausado, usado em duas campanhas, não sincronizado,
// sem investimento, anúncio sem criativo, comparar 4 e aviso de falta de permissão da Meta. Conta fictícia "Demo N99" no Dev, criada antes e removida depois. NENHUMA sincronização real, nada vai à Meta.
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { collectErrors, devSql, loginAs, QA } from "../release/helpers-release";
import { CRIAR_DEMO_N99, FALHA_PERMISSAO_N99, REMOVER_DEMO_N99, REMOVER_FALHA_N99 } from "./fixtures-n99";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });
const DIR = "docs/sprint-03/img-04-estabilizacao";
const shot = async (page: Page, name: string, full = false) => { mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: full }); };
const ready = async (page: Page) => { await expect(page.getByTestId("biz-central")).toBeVisible(); await expect(page.getByText("Carregando…")).toHaveCount(0, { timeout: 60_000 }); };
const fakeImages = (context: BrowserContext) => context.route(/fbcdn\.net\/demo-n99\//, (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="#2a6f97"/></svg>` }));
const card = (page: Page, nome: string) => page.getByTestId("biz-creative-grid").locator("li", { has: page.getByText(nome, { exact: true }) }).first();

test.describe.serial("@novos Biblioteca de criativos — estados (Sprint 03, estabilização)", () => {
  test.setTimeout(240_000);
  test.beforeAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) { await devSql(REMOVER_DEMO_N99).catch(() => null); await devSql(CRIAR_DEMO_N99); } });
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await devSql(REMOVER_DEMO_N99).catch(() => null); });

  test("cada estado aparece dito com clareza: imagem, expirada, vídeo sem miniatura, pausado, várias campanhas, não sincronizado, sem investimento, sem criativo", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager); await fakeImages(context);
    await page.goto("/admin/crm/inteligencia?aba=criativos"); await ready(page); await expect(page.getByTestId("biz-creative-grid")).toBeVisible();
    const valida = card(page, "Demo N99 · Imagem válida"); await expect(valida.getByTestId("biz-thumb-img")).toBeVisible(); await expect(valida.getByTestId("biz-delivery")).toHaveCount(0);
    const expirada = card(page, "Demo N99 · Imagem expirada"); await expect(expirada.getByTestId("biz-thumb-fallback")).toHaveAttribute("data-media", "expirada"); await expect(expirada).toContainText("Referência expirada");
    const video = card(page, "Demo N99 · Vídeo sem miniatura"); await expect(video.getByTestId("biz-thumb-fallback")).toContainText("Vídeo sem miniatura");
    const pausado = card(page, "Demo N99 · Criativo pausado"); await expect(pausado.getByTestId("biz-delivery")).toHaveAttribute("data-state", "pausado"); await expect(pausado.getByTestId("biz-delivery")).toHaveText("Pausado"); await expect(pausado.getByTestId("biz-thumb-img")).toBeVisible();
    const nsync = card(page, "Demo N99 · Não sincronizado"); await expect(nsync.getByTestId("biz-thumb-fallback")).toContainText("Não sincronizado");
    const duas = card(page, "Demo N99 · Duas campanhas"); await expect(duas).toContainText("2 anúncios"); await expect(duas).toContainText("2 campanhas");
    await expect(page.getByTestId("biz-creative-grid").locator("li", { has: page.getByText("Demo N99 · Duas campanhas", { exact: true }) })).toHaveCount(1);          // um só cartão (verba contada uma vez)
    const semInv = card(page, "Demo N99 · Sem investimento"); await expect(semInv).toBeVisible(); await expect(semInv).toContainText(/sem dados|—/i);
    await expect(page.getByTestId("biz-thumb-fallback").filter({ hasText: "Sem criativo" }).first()).toBeVisible();
    await shot(page, "05-criativos-estados-grade", true);
    await expect(page.getByTestId("biz-meta-access")).toHaveCount(0);                                            // com criativos importados e sem falha, não há aviso
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("comparar quatro criativos mostra a entrega e a mídia de cada um; o quinto fica bloqueado", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager); await fakeImages(context);
    await page.goto("/admin/crm/inteligencia?aba=criativos"); await ready(page);
    for (const n of ["Imagem válida", "Imagem expirada", "Criativo pausado", "Vídeo sem miniatura"]) await page.getByRole("checkbox", { name: `Comparar Demo N99 · ${n}` }).check();
    await expect(page.getByRole("checkbox", { name: "Comparar Demo N99 · Duas campanhas" })).toBeDisabled();
    await page.getByRole("button", { name: /Comparar \(4\/4\)/ }).click(); const cmp = page.getByTestId("biz-creative-compare"); await expect(cmp).toBeVisible();
    await expect(cmp).toContainText("Entrega"); await expect(cmp).toContainText("Pausado"); await expect(cmp).toContainText("Referência expirada"); await expect(cmp).toContainText("Imagem disponível"); await expect(cmp).toContainText("Sem mídia disponível");
    await shot(page, "06-criativos-comparar-quatro");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("detalhe de um criativo pausado e tabela mostram o selo de entrega", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager); await fakeImages(context);
    await page.goto("/admin/crm/inteligencia?aba=criativos"); await ready(page);
    await page.getByRole("button", { name: "Abrir criativo Demo N99 · Criativo pausado" }).click(); const det = page.getByTestId("biz-creative-detail"); await expect(det).toBeVisible(); await expect(det.getByTestId("biz-delivery")).toHaveText("Pausado"); await shot(page, "07-criativo-pausado-detalhe");
    await page.keyboard.press("Escape"); await page.getByRole("button", { name: "Tabela" }).click(); const tab = page.getByTestId("biz-creative-table"); await expect(tab).toBeVisible();
    await expect(tab.locator("tr", { hasText: "Demo N99 · Criativo pausado" }).getByTestId("biz-delivery")).toHaveText("Pausado");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("sem permissão da Meta: aviso claro, números de investimento continuam, e some quando a coleta volta a funcionar", async ({ page, context }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const errors = collectErrors(page); await loginAs(context, QA.manager); await fakeImages(context);
    await devSql(FALHA_PERMISSAO_N99);
    try {
      await page.goto("/admin/crm/inteligencia?aba=criativos"); await ready(page);
      const b = page.getByTestId("biz-meta-access"); await expect(b).toBeVisible(); await expect(b).toHaveAttribute("data-state", "sem_permissao"); await expect(b).toContainText("A Meta não permitiu ler os criativos"); await expect(b).toContainText("continuam válidos");
      await expect(card(page, "Demo N99 · Imagem válida")).toContainText("R$");                                  // o investimento segue vindo das métricas
      await shot(page, "08-criativos-sem-permissao");
    } finally { await devSql(REMOVER_FALHA_N99); }
    await page.reload(); await ready(page); await expect(page.getByTestId("biz-meta-access")).toHaveCount(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("celular 390: grade de criativos sem rolagem lateral", async ({ browser }) => {
    test.skip(!process.env.HP_QA_PASSWORD || !process.env.SUPABASE_ACCESS_TOKEN, "precisa da senha de QA e do acesso ao Dev");
    const ctx = await browser.newContext({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await loginAs(ctx, QA.manager); await fakeImages(ctx); const page = await ctx.newPage(); const errors = collectErrors(page);
    await page.goto("/admin/crm/inteligencia?aba=criativos"); await ready(page); await expect(page.getByTestId("biz-creative-grid")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(errors, errors.join("\n")).toEqual([]); await ctx.close();
  });
});
