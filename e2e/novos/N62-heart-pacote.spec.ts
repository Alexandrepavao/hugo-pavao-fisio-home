// Card da oferta HEART: pacote misto de 10 sessões antes do formulário, teclado, celular, evento de lead e falha do pagamento. Só Dev, dados fictícios.
import { expect, test, type Browser } from "@playwright/test";
import { api, signIn } from "../helpers";
import { collectErrors, QA } from "./helpers-novos";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", actionTimeout: 15_000 });
const run = Date.now().toString(36);
const phone = () => `119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const manager = async () => api(await signIn(QA.manager));

async function visitor(browser: Browser, width: number, height: number) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", locale: "pt-BR", isMobile: width < 500, hasTouch: width < 500, storageState: { cookies: [], origins: [] } });
  await ctx.addInitScript(() => localStorage.setItem("hp_consent_tracking", "0"));
  await ctx.route(/googletagmanager\.com|google-analytics\.com|wa\.me|api\.whatsapp\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  return { ctx, page, errors: collectErrors(page) };
}

test.describe.serial("Card da oferta HEART", () => {
  test.setTimeout(180_000);

  for (const [nome, w, h] of [["desktop", 1440, 900], ["celular", 390, 844]] as const) {
    test(`${nome}: oferta e composição à vista antes do formulário, sem escolha de frente`, async ({ browser }) => {
      const { ctx, page, errors } = await visitor(browser, w, h);
      await page.goto("/go/heart");
      const card = page.locator("#inscricao");
      await expect(card.getByRole("heading", { name: "Garanta sua condição HEART" })).toBeVisible();
      await expect(card).toContainText("10 sessões para combinar Performance, Recovery e Preventive, com R$ 100 de desconto.");
      await expect(card.getByRole("heading", { name: "Pacote misto de 10 sessões" })).toBeVisible();
      for (const t of ["HP Performance", "HP Recovery", "HP Preventive"]) await expect(card.getByText(t, { exact: true }).first()).toBeVisible();
      await expect(card.locator("#hx-pkg-sum")).toContainText("3 + 5 + 2 = 10 sessões");
      await expect(card.locator(".hx-price")).toContainText("R$ 2.000,00");
      await expect(card.locator(".hx-price")).toContainText("R$ 100,00");
      await expect(card.locator(".hx-price-total")).toContainText("R$ 1.900,00");
      // a oferta vem antes dos campos
      const oferta = (await card.locator(".hx-pkg").boundingBox())!; const nome1 = (await card.getByLabel("Nome").boundingBox())!;
      expect(oferta.y).toBeLessThan(nome1.y);
      await expect(card.getByRole("radio")).toHaveCount(0);
      await expect(card.getByText("Interesse principal")).toHaveCount(0);
      await expect(card.getByRole("button", { name: "Continuar para o pagamento" })).toBeVisible();
      await expect(card.getByText("salvamos seus dados e levamos você à conferência final do pacote antes do pagamento")).toBeVisible();
      // dois consentimentos, o de marketing é opcional
      await expect(card.getByRole("checkbox")).toHaveCount(2);
      await expect(card.getByLabel(/^E-mail/)).toBeVisible();
      await expect(card.getByText("(opcional)"), "e-mail e novidades são opcionais; a autorização de resposta não").toHaveCount(2);
      await expect(card.locator("label", { hasText: /Autorizo a HP Group/ })).not.toContainText("opcional");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // nada clínico e nenhuma promessa
      const texto = await card.innerText();
      expect(texto).not.toMatch(/diagn[óo]stic|sintoma|garant(e|imos) (a )?(cura|resultado)|cura\b/i);
      expect(errors, errors.join("\n")).toEqual([]);
      await ctx.close();
    });
  }

  test("teclado: os botões mudam a divisão, a descrição abre e o total não passa de 10", async ({ browser }) => {
    const { ctx, page } = await visitor(browser, 1440, 900);
    await page.goto("/go/heart");
    const soma = page.locator("#hx-pkg-sum");
    const menosRec = page.getByRole("button", { name: "Uma sessão a menos de Recovery" });
    await menosRec.focus();
    await page.keyboard.press("Enter");
    await expect(soma).toContainText("3 + 4 + 2 = 9 sessões");
    await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
    await expect(soma).toContainText("3 + 0 + 2 = 5 sessões");
    await expect(menosRec, "não passa de zero").toBeDisabled();
    const maisPerf = page.getByRole("button", { name: "Uma sessão a mais de Performance" });
    for (let i = 0; i < 5; i++) await maisPerf.click();
    await expect(soma).toContainText("8 + 0 + 2 = 10 sessões");
    await expect(maisPerf, "total completo trava os botões de acrescentar").toBeDisabled();
    const det = page.locator(".hx-stop-more").first();
    await det.locator("summary").focus(); await page.keyboard.press("Enter");
    await expect(det).toHaveJSProperty("open", true);
    await expect(det).toContainText("exigências físicas do tênis");
    await ctx.close();
  });

  test("o envio grava a divisão, registra o lead e não marca pagamento; a falha do checkout não perde o contato", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser, 390, 844);
    // checkout simulado com falha: nenhum link de verdade é criado
    await page.route(/functions\/v1\/site-checkout\/create/, (r) => (r.request().method() === "POST" ? r.fulfill({ status: 502, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ error: "provider_unavailable" }) }) : r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: "ok" })));
    const name = `N62 Pacote ${run}`;
    await page.goto("/go/heart?utm_source=evento&utm_medium=qr&utm_campaign=heart_saude_em_movimento");
    const card = page.locator("#inscricao");
    await card.getByLabel("Nome").fill(name);
    await card.getByLabel("WhatsApp com DDD").fill(phone());
    await card.getByRole("checkbox", { name: /Autorizo a HP Group/ }).check();
    await card.getByRole("button", { name: "Continuar para o pagamento" }).click();
    await expect(page.getByRole("heading", { name: "Confira sua oferta" })).toBeVisible({ timeout: 30_000 });
    const [row] = (await (await manager()).get(`site_submissions?full_name=eq.${encodeURIComponent(name)}&select=id,package_mix,marketing_consent,utm`)).body as { id: string; package_mix: Record<string, number>; marketing_consent: boolean; utm: Record<string, string> }[];
    expect(row).toMatchObject({ package_mix: { performance: 3, recovery: 5, reabilitacao: 2 }, marketing_consent: false });
    expect(row.utm).toMatchObject({ utm_source: "evento", utm_medium: "qr" });
    await expect.poll(async () => ((await (await manager()).get(`site_funnel_events?submission_id=eq.${row.id}&select=kind`)).body as { kind: string }[]).map((e) => e.kind)).toEqual(["lead_captured"]);

    await page.getByRole("button", { name: /Pagar R\$\s?1\.900,00 com InfinitePay/ }).click();
    await expect(page.getByRole("alert")).toContainText("Seu contato já está salvo");
    await expect(page.getByRole("button", { name: /Pagar R\$\s?1\.900,00/ }), "dá para tentar de novo").toBeEnabled();
    const eventos = ((await (await manager()).get(`site_funnel_events?submission_id=eq.${row.id}&select=kind`)).body as { kind: string }[]).map((e) => e.kind);
    expect(eventos, "falha do checkout: nem checkout iniciado nem pago").toEqual(["lead_captured"]);
    expect(errors.filter((e) => !/502|Failed to load/.test(e)), errors.join("\n")).toEqual([]);
    await ctx.close();
  });
});
