// Programas da HP Performance no site e na landing do evento: escolha, ida ao formulário, CRM e pagamento. Só Dev, dados fictícios.
import { expect, test, type Browser } from "@playwright/test";
import { api, signIn } from "../helpers";
import { collectErrors, QA } from "./helpers-novos";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", actionTimeout: 15_000 });

const run = Date.now().toString(36);
const phone = () => `119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const CTA = "Quero aproveitar a condição HEART";
const PARTNERSHIP = "https://partners.hpfisioterapia.com.br/performance/tennis/partnership/#fisioterapia";
const CHECKOUT = "https://pagar.exemplo.invalid/teste-n58";

async function visitor(browser: Browser, viewport = MOBILE) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", locale: "pt-BR", timezoneId: "America/Sao_Paulo", isMobile: viewport.width < 500, hasTouch: viewport.width < 500, storageState: { cookies: [], origins: [] } });
  await ctx.addInitScript(() => localStorage.setItem("hp_consent_tracking", "0"));
  await ctx.route(/googletagmanager\.com|google-analytics\.com|wa\.me|api\.whatsapp\.com|pagar\.exemplo\.invalid/, (r) => r.abort());
  const page = await ctx.newPage();
  return { ctx, page, errors: collectErrors(page) };
}
const manager = async () => api(await signIn(QA.manager));
const rows = async (name: string) => (await (await manager()).get(`site_submissions?full_name=eq.${encodeURIComponent(name)}&select=*`)).body as { person_id: string; details: Record<string, string> }[];
const tagsOf = async (person: string) => ((await (await manager()).get(`person_tags?person_id=eq.${person}&select=tag:tags(name)`)).body as { tag: { name: string } }[]).map((t) => t.tag.name);
const campaign = async () => ((await (await manager()).get("site_campaigns?slug=eq.heart&select=id,content")).body as { id: string; content: Record<string, string> }[])[0];

test.describe.serial("Programas da HP Performance", () => {
  test.setTimeout(180_000);

  for (const [nome, viewport] of [["desktop", DESKTOP], ["celular", MOBILE]] as const) {
    test(`${nome}: os três programas, por clique e teclado, no site da Performance`, async ({ browser }) => {
      const { ctx, page, errors } = await visitor(browser, viewport);
      await page.goto("/performance");
      const secao = page.getByRole("region", { name: "Escolha o cuidado para o seu momento" });
      await expect(secao.getByRole("tab")).toHaveCount(3);
      await expect(secao.getByRole("tabpanel")).toContainText("Retome seus movimentos com acompanhamento profissional.");
      await secao.getByRole("tab", { name: /^Reabilitação/ }).focus();
      await page.keyboard.press("ArrowDown");
      await expect(secao.getByRole("tab", { name: /^Performance/ })).toHaveAttribute("aria-selected", "true");
      await expect(secao.getByRole("tabpanel")).toContainText("Prepare o corpo para acompanhar seu esporte.");
      await secao.getByRole("tab", { name: /^Recovery/ }).click();
      await expect(secao.getByRole("tabpanel")).toContainText("Cuide da recuperação entre treinos e competições.");
      const como = secao.getByRole("button", { name: "Entender como funciona" });
      await expect(secao.locator(".pg-steps")).toBeHidden();
      await como.click();
      await expect(como).toHaveAttribute("aria-expanded", "true");
      await expect(secao.locator(".pg-steps li")).toHaveCount(4);
      await expect(secao.getByRole("link", { name: /Ver a fisioterapia na parceria/ })).toHaveAttribute("href", PARTNERSHIP);
      await expect(secao.getByRole("button", { name: CTA }), "no site geral não há condição de evento").toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await secao.getByRole("button", { name: "Falar com a HP" }).click();
      await expect(page.locator(".px-card select").filter({ has: page.locator('option[value="recovery"]') })).toHaveValue("recovery");
      await expect(page.locator('.px-card input[name="name"]')).toBeFocused();
      expect(errors, errors.join("\n")).toEqual([]);
      await ctx.close();
    });
  }

  /** Preço e conta de teste, coerentes com a regra da campanha (valor cobrado = regular − desconto). */
  const COM_CHECKOUT = { checkout_handle: "conta-teste", offer_regular_cents: 200000, offer_discount_cents: 10000, checkout_cents: 190000 };
  const salvar = async (id: string, content: Record<string, unknown>) => {
    const r = await (await manager()).post("rpc/site_campaign_save", { p: { id, content } });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  };

  test("evento: pelos programas se chega ao card da oferta; sem checkout configurado a pendência fica clara e nada é pago", async ({ browser }) => {
    const antes = await campaign();
    const { checkout_handle: _h, checkout_cents: _c, ...semCheckout } = antes.content as Record<string, unknown>;
    await salvar(antes.id, semCheckout);
    try {
      const { ctx, page, errors } = await visitor(browser);
      const name = `N58 Programa ${run}`;
      await page.goto("/go/heart?utm_source=evento&utm_medium=qr&utm_campaign=heart_saude_em_movimento");
      const secao = page.getByRole("region", { name: "Escolha o cuidado para o seu momento" });
      await expect(secao).toContainText("R$ 100 de desconto na contratação de 10 sessões");
      await secao.getByRole("tab", { name: /^Performance/ }).click();
      await secao.getByRole("button", { name: CTA }).click();
      const form = page.locator("#inscricao");
      await expect(page.getByRole("heading", { name: "Pacote misto de 10 sessões" })).toBeVisible();
      await expect(form.getByRole("radio"), "sem escolha de frente").toHaveCount(0);
      await form.getByLabel("Nome").fill(name);
      await form.getByLabel("WhatsApp com DDD").fill(phone());
      await form.getByRole("checkbox").first().check();
      await form.getByRole("button", { name: "Continuar para a conferência" }).click();
      await expect(page.getByRole("heading", { name: "Confira sua oferta" })).toBeVisible();
      await expect(page.getByText("Pagamento online ainda não disponível")).toBeVisible();
      await expect(page.getByRole("button", { name: /com InfinitePay/ })).toHaveCount(0);

      await expect.poll(async () => (await rows(name)).length).toBe(1);
      const [row] = await rows(name);
      expect(row.details).toEqual({});
      expect(row).toMatchObject({ package_mix: { performance: 3, recovery: 5, reabilitacao: 2 } });
      await expect.poll(async () => tagsOf(row.person_id)).toEqual(expect.arrayContaining(["evento_heart", "hp_performance", "origem_qr", "pacote_10_sessoes", "mix_3_performance_5_recovery_2_reabilitacao"]));
      expect(errors, errors.join("\n")).toEqual([]);
      await ctx.close();
    } finally {
      await salvar(antes.id, antes.content);
    }
  });

  test("evento: com conta e valor, o checkout só é pedido depois do envio e leva ao endereço criado pelo servidor", async ({ browser }) => {
    const antes = await campaign();
    await salvar(antes.id, { ...antes.content, ...COM_CHECKOUT });
    try {
      const { ctx, page } = await visitor(browser);
      // a função é simulada: nenhum checkout de verdade é criado pelos testes
      const pedidos: Record<string, string>[] = [];
      await page.route(/functions\/v1\/site-checkout\/create/, async (r) => {
        if (r.request().method() !== "POST") return r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: "ok" });
        pedidos.push(r.request().postDataJSON());
        await r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ status: "pending", url: CHECKOUT }) });
      });
      await page.goto("/go/heart");
      await expect(page.getByRole("button", { name: /com InfinitePay/ })).toHaveCount(0);
      const form = page.locator("#inscricao");
      const name = `N58 Pagamento ${run}`;
      await form.getByLabel("Nome").fill(name);
      await form.getByLabel("WhatsApp com DDD").fill(phone());
      await form.getByRole("checkbox").first().check();
      await form.getByRole("button", { name: "Continuar para o pagamento" }).click();
      const resumo = page.getByRole("region", { name: "Resumo da oferta" });
      await expect(resumo).toContainText("3 Performance + 5 Recovery + 2 Preventive");
      await expect(resumo).toContainText("R$ 1.900,00");
      expect(pedidos, "o botão do formulário só salva: não pede pagamento").toHaveLength(0);
      const pagar = page.getByRole("button", { name: /Pagar R\$\s?1\.900,00 com InfinitePay/ });
      const saida = page.waitForRequest(CHECKOUT);
      await pagar.click();
      await saida;
      expect(pedidos).toHaveLength(1);
      expect(Object.keys(pedidos[0]), "o navegador não envia valor nem conta").toEqual(["request_id"]);
      await expect.poll(async () => (await rows(name)).length).toBe(1);
      await ctx.close();
    } finally {
      await salvar(antes.id, antes.content);
    }
  });

  test("evento: voltar da InfinitePay sem confirmação não diz que está pago", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser);
    await page.goto("/go/heart?pagamento=retorno&order_nsu=00000000-0000-4000-8000-000000000000&transaction_nsu=t&slug=s&utm_source=evento");
    await expect(page.getByText("Ainda não recebemos a confirmação do pagamento")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Pagamento confirmado")).toHaveCount(0);
    await expect(page).toHaveURL(/\/go\/heart\?utm_source=evento$/);
    expect(errors.filter((e) => !/400|Failed to load/.test(e)), errors.join("\n")).toEqual([]);
    await ctx.close();
  });
});
