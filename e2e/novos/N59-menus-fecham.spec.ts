// A lista própria dos campos de seleção (todas as áreas logadas) abre uma só e fecha por qualquer caminho. Só Dev.
import { expect, test } from "@playwright/test";
import { api, collectErrors, loginAs, QA } from "./helpers-novos";

test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });

test("gaveta do CRM: o campo Responsável fecha ao clicar de novo, fora, com Esc, ao escolher e ao trocar de aba", async ({ page, context }) => {
  test.setTimeout(120_000);
  const s = await loginAs(context, QA.manager);
  const errors = collectErrors(page);
  const o = (await api(s).get("opportunities?select=id,pipeline_id&status=eq.open&limit=1&order=created_at.desc")).body[0];
  await page.goto(`/admin/crm/oportunidades?funil=${o.pipeline_id}&abrir=${o.id}`);
  const gaveta = page.getByRole("dialog");
  const campo = gaveta.locator("#ow");
  const listas = page.locator(".hp-select-menu");
  const abrir = async () => { await campo.click(); await expect(listas).toHaveCount(1); await expect(campo).toHaveAttribute("aria-expanded", "true"); };
  const fechou = async (caso: string) => { await expect(listas, caso).toHaveCount(0); await expect(gaveta, `${caso}: a gaveta continua aberta`).toBeVisible(); };
  const antes = await campo.inputValue();

  await abrir(); await campo.click(); await fechou("clicar de novo no campo");
  await abrir(); await gaveta.getByRole("heading").first().click(); await fechou("clicar fora");   // o título fica acima: a lista não o cobre
  await abrir(); await page.keyboard.press("Escape"); await fechou("Esc");
  await abrir(); await listas.locator('[data-selected="1"]').click(); await fechou("escolher a opção atual");
  await expect(campo).toHaveValue(antes);

  // teclado: abre, anda pela lista e fecha sem mexer no valor
  await campo.focus(); await page.keyboard.press("Enter"); await expect(listas).toHaveCount(1);
  await page.keyboard.press("End");
  await expect(listas.getByRole("option").last()).toHaveAttribute("data-active", "1");
  await page.keyboard.press("Escape"); await fechou("teclado");

  await abrir(); await gaveta.getByRole("tab", { name: "Histórico" }).click(); await fechou("trocar de aba");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("tela do evento: a lista de Finalidade da captação fecha ao rolar a página", async ({ page, context }) => {
  test.setTimeout(120_000);
  const s = await loginAs(context, QA.manager);
  const evento = (await api(s).get("site_campaigns?slug=eq.heart&select=id")).body[0];
  await page.goto(`/admin/eventos/${evento.id}`);
  await page.locator("select", { hasText: "Inscrição no evento" }).click();
  const listas = page.locator(".hp-select-menu");
  await expect(listas).toHaveCount(1);
  await page.mouse.move(1100, 700);
  await page.mouse.wheel(0, 600);
  await expect(listas).toHaveCount(0);
});

test("fechar a gaveta com a lista aberta não deixa lista nem trava o teclado", async ({ page, context }) => {
  test.setTimeout(120_000);
  const s = await loginAs(context, QA.manager);
  const o = (await api(s).get("opportunities?select=id,pipeline_id&status=eq.open&limit=1&order=created_at.desc")).body[0];
  await page.goto(`/admin/crm/oportunidades?funil=${o.pipeline_id}&abrir=${o.id}`);
  const gaveta = page.getByRole("dialog");
  await gaveta.locator("#ow").click();
  await expect(page.locator(".hp-select-menu")).toHaveCount(1);
  await gaveta.getByRole("button", { name: /Fechar|Close/ }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".hp-select-menu")).toHaveCount(0);
  const busca = page.getByPlaceholder("Pessoa ou título");
  await busca.click();
  await busca.pressSequentially("a b");
  await expect(busca, "o espaço volta a ser digitado").toHaveValue("a b");
});
