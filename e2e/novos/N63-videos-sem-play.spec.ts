// Celular que recusa a reprodução automática (iPhone em Modo Pouca Energia): fica a foto, sem vídeo parado com play; o primeiro toque liga o loop.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { collectErrors } from "./helpers-novos";

test.use({ actionTimeout: 15_000 });

async function phone(browser: Browser, recusa: boolean) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR", isMobile: true, hasTouch: true, storageState: { cookies: [], origins: [] } });
  await ctx.addInitScript(() => localStorage.setItem("hp_consent_tracking", "0"));
  if (recusa) await ctx.addInitScript(() => {
    // como no iPhone em economia de energia: play() só vale depois de um toque
    let tocou = false;
    for (const n of ["touchend", "click"]) window.addEventListener(n, () => { tocou = true; }, true);
    const real = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      return tocou ? real.call(this) : Promise.reject(new DOMException("recusado", "NotAllowedError"));
    };
  });
  await ctx.route(/googletagmanager\.com|google-analytics\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  return { ctx, page, errors: collectErrors(page) };
}
/** Vídeos sem controles que estão na tela: cada um precisa estar tocando. */
const parados = (p: Page) => p.evaluate(() => [...document.querySelectorAll("video:not([controls])")].filter((v) => {
  const r = v.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && (v as HTMLVideoElement).paused;
}).length);

for (const [rota, foto] of [["/performance", ".px-hero > img"], ["/go/heart", "main img[src^='/site/']"]] as const) {
  test(`${rota}: reprodução recusada mostra a foto, sem vídeo parado; o toque liga o loop`, async ({ browser }) => {
    const { ctx, page, errors } = await phone(browser, true);
    await page.goto(rota);
    await expect(page.locator(foto).first()).toBeVisible();
    await expect.poll(() => parados(page), { message: "nenhum vídeo parado à vista (é onde o play apareceria)" }).toBe(0);
    await page.touchscreen.tap(6, 420); // um toque na margem, fora de link ou botão
    const video = page.locator("main video:visible").first();
    await expect(video).toHaveJSProperty("paused", false);
    await expect(video).toHaveJSProperty("loop", true);
    await expect.poll(() => parados(page)).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });
}

test("com reprodução liberada o vídeo do topo toca sozinho, em loop e sem controles", async ({ browser }) => {
  const { ctx, page, errors } = await phone(browser, false);
  await page.goto("/performance");
  const video = page.locator(".px-hero > video");
  await expect(video).toHaveJSProperty("paused", false);
  await expect(video).toHaveJSProperty("loop", true);
  await expect(video).toHaveJSProperty("controls", false);
  await expect(page.locator(".px-hero > img")).toHaveCount(0);
  expect(errors, errors.join("\n")).toEqual([]);
  await ctx.close();
});
