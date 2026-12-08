import { test, expect, type Page } from "@playwright/test";

// Quem nunca respondeu: começa sem nada guardado.
test.use({ storageState: { cookies: [], origins: [] } });

/** Conta os pedidos ao Google Analytics sem deixar nenhum sair do computador de teste. */
const vigiarAnalytics = async (page: Page) => {
  const pedidos: string[] = [];
  await page.route(/googletagmanager\.com|google-analytics\.com/, (r) => { pedidos.push(r.request().url()); return r.abort(); });
  return pedidos;
};
const aviso = (page: Page) => page.getByRole("region", { name: "Aviso de cookies" });

test("o Analytics só liga depois de aceitar, e a escolha fica guardada", async ({ page }) => {
  const pedidos = await vigiarAnalytics(page);
  await page.goto("/");
  await expect(aviso(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(pedidos).toHaveLength(0);
  await aviso(page).getByRole("button", { name: "Aceitar" }).click();
  await expect(aviso(page)).toBeHidden();
  await expect.poll(() => pedidos.length).toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(aviso(page)).toBeHidden();
});

test("recusar não liga nada e dá para mudar de ideia no rodapé", async ({ page }) => {
  const pedidos = await vigiarAnalytics(page);
  await page.goto("/");
  await aviso(page).getByRole("button", { name: "Recusar" }).click();
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(aviso(page)).toBeHidden();
  expect(pedidos).toHaveLength(0);
  await page.getByRole("button", { name: "Preferências de cookies" }).click();
  await expect(aviso(page)).toBeVisible();
});

test("o aviso some nos portais, mas não em páginas públicas de endereço parecido", async ({ page }) => {
  await vigiarAnalytics(page);
  await page.goto("/fisioterapia-domiciliar-teste"); // começa como /fisio, mas é página pública
  await expect(aviso(page)).toBeVisible();
  await page.goto("/login");
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(aviso(page)).toBeHidden();
});

test("a política do site abre sem login e o questionário leva até ela", async ({ page }) => {
  await vigiarAnalytics(page);
  await page.goto("/privacidade");
  await expect(page.getByRole("heading", { level: 1, name: "Política de Privacidade" })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Dados de saúde" })).toBeVisible();
  await expect(page.getByText("(11) 91363-4424").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "@hpfisiogroup" }).first()).toBeVisible();
  await page.goto("/avaliacao");
  await expect(page.locator('a[href="/privacidade"]').first()).toBeAttached();
});
