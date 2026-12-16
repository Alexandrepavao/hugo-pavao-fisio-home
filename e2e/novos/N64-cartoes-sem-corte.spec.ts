// NOVO — N64: o valor dos cartões do Marketing nunca é cortado (“R$ 1.1…”). Só leitura no Dev: os valores grandes são inflados
// apenas na resposta que o navegador recebe; nada é gravado.
import { expect, test } from "@playwright/test";
import { loginAs, QA } from "../release/helpers-release";

const big = (v: unknown, k = ""): unknown => Array.isArray(v) ? v.map((x) => big(x, k))
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, big(x, n)]))
  : typeof v === "number" && v > 0 && /spend|revenue|cents|cost|value/i.test(k) ? Math.round(v * 3000) : v;

for (const width of [390, 1280, 1536]) {
  test(`@novos Marketing ${width}px: nenhum valor cortado nos cartões, no comparativo de canais e nas campanhas`, async ({ context, page }) => {
    await loginAs(context, QA.manager);
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/rest/v1/rpc/**", async (route) => {
      const res = await route.fetch(); let body = await res.text();
      try { body = JSON.stringify(big(JSON.parse(body))); } catch { /* resposta que não é JSON segue como veio */ }
      await route.fulfill({ response: res, body });
    });
    await page.goto("/admin/marketing");
    await expect(page.getByTestId("mkt-metric-spend")).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    const cut = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="mkt-metric-"] p.tabular, [data-testid^="mkt-channel-"] span.tabular, [data-testid="mkt-campaign-card"] dd')]
      .filter((e) => { const box = e.closest('[data-testid^="mkt-metric-"], [data-testid^="mkt-channel-"], .hp-fit'); return e.scrollWidth > e.clientWidth + 1 || (!!box && e.getBoundingClientRect().right > box.getBoundingClientRect().right + 1); })
      .map((e) => e.textContent));
    expect(cut).toEqual([]);
  });
}
