// Lista dos campos de seleção nos formulários públicos (HEART e HP Performance): visual da marca, mouse, teclado e celular. Só leitura: nada é enviado.
import { expect, test, type Page } from "@playwright/test";

test.use({ locale: "pt-BR", timezoneId: "America/Sao_Paulo", actionTimeout: 15_000 });

async function abrir(page: Page, viewport: { width: number; height: number }, rota: string, form: string) {
  await page.setViewportSize(viewport);
  await page.addInitScript(() => localStorage.setItem("hp_consent_tracking", "0"));
  await page.goto(rota);
  const f = page.locator(form).first();
  // na landing HEART o programa só aparece com o interesse Performance; na página da Performance já está à vista
  if (rota === "/go/heart") await f.getByRole("radio", { name: "HP Performance" }).check({ force: true });
  const campo = f.locator("select").filter({ has: page.locator('option[value="recovery"]') });
  await campo.scrollIntoViewIfNeeded();
  return campo;
}

for (const [marca, rota, form] of [["heart", "/go/heart", "#inscricao"], ["performance", "/performance", ".px-card"]] as const) {
  test(`${marca}: a lista do campo usa o visual da marca e fecha por mouse e teclado`, async ({ page }) => {
    const campo = await abrir(page, { width: 1440, height: 900 }, rota, form);
    const lista = page.locator(".hp-select-menu");
    await campo.click();
    await expect(lista).toHaveCount(1);
    await expect(lista).toHaveAttribute("data-skin", marca);
    await expect(lista.getByRole("option")).toHaveText(["Selecione", "Reabilitação", "Performance", "Recovery"]);
    await expect(campo).toHaveAttribute("aria-expanded", "true");
    // clicar de novo no campo, clicar fora e Esc fecham
    await campo.click(); await expect(lista).toHaveCount(0);
    await campo.click(); await expect(lista).toHaveCount(1);
    await page.keyboard.press("Escape"); await expect(lista).toHaveCount(0);
    await campo.click(); await expect(lista).toHaveCount(1);
    await page.mouse.click(5, 5); await expect(lista).toHaveCount(0);
    // escolher grava no campo
    await campo.click();
    await lista.getByRole("option", { name: "Recovery" }).click();
    await expect(campo).toHaveValue("recovery"); await expect(lista).toHaveCount(0);
    // teclado: abre, desce, escolhe
    await campo.focus(); await page.keyboard.press("Enter"); await expect(lista).toHaveCount(1);
    await page.keyboard.press("Home"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
    await expect(campo).toHaveValue("reabilitacao"); await expect(lista).toHaveCount(0);
    // a lista cabe na tela e a página não ganha rolagem lateral
    await campo.click();
    const r = await lista.boundingBox();
    expect(r && r.x >= 0 && r.x + r.width <= 1440 && r.y >= 0 && r.y + r.height <= 900).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test(`${marca}: no celular fica o seletor do aparelho`, async ({ page }) => {
    const campo = await abrir(page, { width: 390, height: 844 }, rota, form);
    await campo.click({ force: true });
    await expect(page.locator(".hp-select-menu")).toHaveCount(0);
    await campo.selectOption("performance");
    await expect(campo).toHaveValue("performance");
  });
}
