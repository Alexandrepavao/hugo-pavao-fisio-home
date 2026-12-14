// Campanha HEART no endereço impresso /go/heart — da leitura do QR ao contato no CRM. Só Dev, só dados fictícios.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { api, signIn } from "../helpers";
import { collectErrors, loginAs, QA } from "./helpers-novos";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", actionTimeout: 15_000 });

const run = Date.now().toString(36);
const phone = () => `119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const CTA = "Quero aproveitar a condição HEART";
/** Botão do formulário: segue para a conferência e o pagamento (o texto muda se a campanha não tem checkout). */
const NEXT = /^Continuar para/;
const TITULO = "Garanta sua condição HEART";
const VOUCHER = "R$ 100 de desconto na contratação de 10 sessões";
/** A conferência do pacote (a frase da condição também aparece junto aos programas, antes do envio). */
const review = (p: Page) => p.getByRole("heading", { name: "Confira sua oferta" });

async function visitor(browser: Browser, viewport = MOBILE, consent: "0" | "1" = "0") {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", locale: "pt-BR", timezoneId: "America/Sao_Paulo", isMobile: viewport.width < 500, hasTouch: viewport.width < 500, storageState: { cookies: [], origins: [] } });
  await ctx.addInitScript((v) => { if (!localStorage.getItem("hp_consent_tracking")) localStorage.setItem("hp_consent_tracking", v); }, consent);
  await ctx.route(/googletagmanager\.com|google-analytics\.com|wa\.me|api\.whatsapp\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  return { ctx, page, errors: collectErrors(page) };
}
const noOverflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const submit = (p: Page) => p.locator("#inscricao").getByRole("button", { name: NEXT });
const rows = async (name: string) => (await api(await signIn(QA.manager)).get(`site_submissions?full_name=eq.${encodeURIComponent(name)}&select=*`)).body as Record<string, never>[];
const tagsOf = async (person: string) => ((await api(await signIn(QA.manager)).get(`person_tags?person_id=eq.${person}&select=tag:tags(name)`)).body as { tag: { name: string } }[]).map((t) => t.tag.name);

test.describe.serial("Campanha HEART em /go/heart", () => {
  test.setTimeout(180_000);

  for (const [nome, viewport] of [["desktop", DESKTOP], ["celular", MOBILE]] as const) {
    test(`${nome}: o endereço impresso abre a página, também depois de atualizar`, async ({ browser }) => {
      const { ctx, page, errors } = await visitor(browser, viewport);
      for (const passo of ["abrir", "atualizar"]) {
        if (passo === "abrir") await page.goto("/go/heart"); else await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Do movimento ao cuidado");
        await expect(page).toHaveTitle("HEART & HP Performance");
        await expect(page.getByRole("heading", { level: 1 }), "visível já na primeira tela").toBeInViewport();
        expect(new URL(page.url()).pathname + new URL(page.url()).search, "sem redirecionamento").toBe("/go/heart");
      }
      await expect(page.getByRole("main").getByRole("button", { name: /^(Quero aproveitar a condição HEART|Continuar para)/ }).first()).toBeAttached();
      await expect(page.locator(".hx-offer")).toContainText("R$ 100");
      if (nome === "desktop") await expect(page.getByRole("heading", { name: TITULO }), "campanha e o início da oferta juntos na primeira tela").toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("heading", { name: "Pacote misto de 10 sessões" })).toBeVisible();
      await expect(page.locator("#hx-pkg-sum")).toContainText("3 + 5 + 2 = 10 sessões");
      await expect(page.getByRole("heading", { name: /Não espere perder movimentos/ }), "a frase fecha a página").toHaveCount(1);
      await expect(page.getByText("Condição do evento HEART"), "a condição detalhada só vem depois do envio").toHaveCount(0);
      await expect(page.getByRole("link", { name: "Ver a HP Care" })).toHaveAttribute("href", /^\/care/);
      await expect(page.getByRole("link", { name: "Ver a HP Performance" })).toHaveAttribute("href", /^\/performance/);
      await expect(page.getByRole("link", { name: "Ver a HP Academy" })).toHaveAttribute("href", /^\/academy/);
      await expect(page.getByText("São Paulo e no Grande ABC")).toBeVisible();
      await expect(page.locator("video"), "movimento reduzido: só imagens").toHaveCount(0);
      expect(await noOverflow(page)).toBe(true);
      for (const to of ["/care", "/performance", "/academy"]) {
        await page.goto(to);
        await expect(page.getByRole("heading", { level: 1 }), `${to} existe`).toBeVisible();
        await expect(page.getByText("Oops! Page not found")).toHaveCount(0);
      }
      await page.goto("/eventos/heart?utm_source=antigo");
      await expect(page, "o endereço anterior leva ao do banner, com os parâmetros").toHaveURL(/\/go\/heart\?utm_source=antigo$/);
      expect(errors, errors.join("\n")).toEqual([]);
      await ctx.close();
    });
  }

  for (const [w, h] of [[360, 640], [390, 780]]) {
    test(`primeira visita em ${w}×${h}: campanha, oferta e botão inteiros, sem o aviso de cookies por cima`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, locale: "pt-BR", storageState: { cookies: [], origins: [] } });
      await ctx.route(/googletagmanager\.com|google-analytics\.com/, (r) => r.abort());
      const page = await ctx.newPage();
      await page.goto("/go/heart");
      const aviso = page.getByRole("region", { name: "Aviso de cookies" });
      await expect(aviso).toBeVisible();
      await expect(page.locator(".hx-offer b").first()).toBeVisible({ timeout: 30_000 });
      const topoAviso = (await aviso.boundingBox())!.y;
      // a abertura entra subindo: só vale a posição depois que a entrada termina
      await expect(async () => {
        for (const alvo of [page.locator(".hx-top img"), page.locator(".hx-kicker"), page.getByRole("heading", { level: 1 }), page.locator(".hx-offer"), page.locator(".hx-for"), page.locator(".hx-hero .hx-btn")]) {
          const b = (await alvo.boundingBox())!;
          expect(b.y, "dentro da tela").toBeGreaterThanOrEqual(0);
          expect(b.y + b.height, "acima do aviso").toBeLessThanOrEqual(topoAviso);
        }
      }).toPass({ timeout: 10_000 });
      await page.evaluate(() => window.scrollTo({ top: 2000, behavior: "instant" }));
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
      expect(await page.evaluate(() => window.scrollY), "volta para o topo ao atualizar").toBe(0);
      await aviso.getByRole("button", { name: "Recusar" }).click();
      await page.locator(".hx-hero .hx-btn").click();
      await expect(page.locator("#inscricao"), "o foco vai ao começo do card").toBeFocused();
      await expect(page.getByRole("heading", { name: TITULO }), "a oferta aparece primeiro").toBeInViewport();
      await ctx.close();
    });
  }

  test("formulário: teclado, vazio, inválido e sem nada clínico", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser, DESKTOP);
    await page.goto("/go/heart");
    const form = page.locator("#inscricao form");
    await expect(form).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Pular para o conteúdo" })).toBeFocused();
    await page.getByRole("main").getByRole("button", { name: CTA }).first().press("Enter");
    await expect(page.locator("#inscricao"), "o botão leva ao começo do card").toBeFocused();

    await expect(form.locator("textarea, select"), "sem campo livre nem perguntas extras").toHaveCount(0);
    const labels = await form.locator("label, legend").allInnerTexts();
    expect(labels.join(" | ")).not.toMatch(/diagn[óo]stic|sintoma|\bdor\b|hist[óo]rico|les[ãa]o|cirurgia|modalidade/i);
    await expect(form.getByRole("radio"), "esta landing é só da oferta Performance: sem escolha de frente").toHaveCount(0);
    await expect(page.locator("#inscricao").getByText("Interesse principal")).toHaveCount(0);
    for (const n of ["HP Care", "HP Academy", "Conhecer a HP Group"]) await expect(page.locator("#inscricao").getByText(n, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: /Autorizo a HP Group/ })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Quero receber novidades/ })).not.toBeChecked();

    const erro = page.getByRole("alert");
    await submit(page).click();
    await expect(erro).toContainText("Informe seu nome.");
    await expect(page.getByLabel("Nome", { exact: true })).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel("Nome", { exact: true }).fill(`Invalido ${run}`);
    await page.getByLabel("WhatsApp com DDD").fill("119");
    await submit(page).click();
    await expect(erro).toContainText("Informe um celular com DDD.");
    await page.getByLabel("WhatsApp com DDD").fill(phone());
    await page.getByLabel(/^E-mail/).fill("errado@");
    await submit(page).click();
    await expect(erro).toContainText("E-mail inválido.");
    await page.getByLabel(/^E-mail/).fill("");
    // a divisão das sessões precisa fechar as 10
    await expect(page.getByRole("button", { name: "Uma sessão a mais de Recovery" }), "com 10 de 10 não dá para acrescentar").toBeDisabled();
    await page.getByRole("button", { name: "Uma sessão a menos de Recovery" }).click();
    await expect(page.locator("#hx-pkg-sum")).toContainText("3 + 4 + 2 = 9 sessões");
    await expect(page.locator("#hx-pkg-sum")).toContainText("Falta");
    await submit(page).click();
    await expect(erro).toContainText("Distribua exatamente 10 sessões");
    await expect(page.locator("#hx-pkg-sum")).toBeFocused();
    await page.getByRole("button", { name: "Uma sessão a mais de Preventive" }).click();
    await expect(page.locator("#hx-pkg-sum")).toContainText("3 + 4 + 3 = 10 sessões");
    await submit(page).click();
    await expect(erro).toContainText("Marque a autorização");
    await expect(page.getByRole("checkbox", { name: /Quero receber novidades/ })).not.toBeChecked();
    await expect(form.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/privacidade");
    expect(await rows(`Invalido ${run}`), "nada foi gravado").toHaveLength(0);
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("celular, pelo QR sem UTM: aguenta queda de rede, envia uma vez, mostra a condição e chega ao CRM", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser, MOBILE, "1");
    const nome = `Banner Teste ${run}`;
    await page.goto("/go/heart");
    await page.getByRole("main").getByRole("button", { name: CTA }).first().click();
    await page.getByLabel("Nome", { exact: true }).fill(nome);
    await page.getByLabel("WhatsApp com DDD").fill(phone());
    await page.getByRole("checkbox", { name: /Autorizo a HP Group/ }).check();
    let calls = 0;
    await page.route("**/rpc/site_lead_submit", (r) => (++calls === 1 ? r.abort("internetdisconnected") : r.continue()));
    await submit(page).click();
    await expect(page.getByRole("alert")).toContainText("Seus dados continuam aqui");
    await expect(review(page), "sem envio confirmado não há conferência").toHaveCount(0);
    await submit(page).dblclick();
    await expect(review(page)).toBeVisible({ timeout: 30_000 });
    await expect(review(page), "o resultado vem para o alto da tela, inteiro").toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(1200);
    await expect(review(page), "e continua lá depois da rolagem").toBeInViewport({ ratio: 1 });
    const resumo = page.getByRole("region", { name: "Resumo da oferta" });
    await expect(resumo).toContainText("Pacote misto de 10 sessões");
    await expect(resumo).toContainText("3 Performance + 5 Recovery + 2 Preventive");
    await expect(resumo).toContainText("R$ 2.000,00");
    await expect(resumo).toContainText("R$ 100,00");
    await expect(resumo).toContainText("R$ 1.900,00");
    await expect(page.getByRole("button", { name: "Pagar R$ 1.900,00 com InfinitePay" }), "pagar só depois de salvar e conferir").toBeVisible();
    await expect(page.getByText("Nada foi cobrado até aqui")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("enviado-celular.png") });
    expect(calls, "toque duplo não envia duas vezes").toBe(2);
    expect(page.url(), "nenhum dado pessoal no endereço").toMatch(/\/go\/heart$/);

    const [row, ...extra] = await rows(nome);
    expect(extra).toHaveLength(0);
    expect(row).toMatchObject({ link_code: "qr-principal", marketing_consent: false, crm_status: "done", city: null, details: {}, interests: ["performance"], package_mix: { performance: 3, recovery: 5, reabilitacao: 2 } });
    expect(row.utm).toMatchObject({ utm_source: "evento", utm_medium: "qr", utm_campaign: "heart_saude_em_movimento", utm_content: "qr_principal" });
    expect(await tagsOf(row.person_id)).toEqual(expect.arrayContaining(["origem:evento", "evento:heart", "canal:qr-banner", "interesse:performance", "evento_heart", "hp_performance", "origem_qr", "pacote_10_sessoes", "mix_3_performance_5_recovery_2_reabilitacao"]));
    expect(errors.filter((e) => !/Failed to fetch|ERR_INTERNET_DISCONNECTED/.test(e)), errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("com UTMs: são preservadas até o CRM, mesmo depois de navegar", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser, DESKTOP);
    const nome = `Anuncio Teste ${run}`;
    await page.goto("/go/heart?utm_source=instagram&utm_medium=social&utm_campaign=teste_a&utm_content=story&utm_term=tenis");
    await page.getByRole("link", { name: "Ver a HP Care" }).click();
    await expect(page).toHaveURL(/\/care\?utm_source=instagram/);
    await page.goto("/go/heart");
    await page.getByLabel("Nome", { exact: true }).fill(nome);
    await page.getByLabel("WhatsApp com DDD").fill(phone());
    await page.getByLabel(/^E-mail/).fill(`anuncio.${run}@example.com`);
    // outra divisão das 10 sessões: 5 Performance + 5 Recovery (nenhuma Preventive)
    for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Uma sessão a menos de Preventive" }).click();
    await page.getByRole("button", { name: "Uma sessão a menos de Recovery" }).click();
    await page.getByRole("button", { name: "Uma sessão a mais de Performance" }).click();
    await page.getByRole("button", { name: "Uma sessão a mais de Performance" }).click();
    await page.getByRole("button", { name: "Uma sessão a mais de Recovery" }).click();
    await expect(page.locator("#hx-pkg-sum")).toContainText("5 + 5 + 0 = 10 sessões");
    await page.getByRole("checkbox", { name: /Autorizo a HP Group/ }).check();
    await page.getByRole("checkbox", { name: /Quero receber novidades/ }).check();
    await page.getByRole("button", { name: "Quero conhecer minha condição" }).click();
    await expect(page.getByLabel("Nome", { exact: true }), "o botão do fim retoma o formulário sem perder nada").toHaveValue(nome);
    await submit(page).click();
    await expect(review(page)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("region", { name: "Resumo da oferta" })).toContainText("5 Performance + 5 Recovery");

    const [row] = await rows(nome);
    expect(row.utm).toMatchObject({ utm_source: "instagram", utm_medium: "social", utm_campaign: "teste_a", utm_content: "story", utm_term: "tenis" });
    expect(row).toMatchObject({ link_code: null, marketing_consent: true, crm_status: "done" });
    const tags = await tagsOf(row.person_id);
    expect(tags).toEqual(expect.arrayContaining(["evento:heart", "interesse:performance", "mix_5_performance_5_recovery"]));
    expect(tags).not.toContain("Potencial Academy");
    expect(tags).not.toContain("canal:qr-banner");
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("a palavra “movimentar” mostra as cenas em loop, sem botões, e respeita movimento reduzido", async ({ browser }) => {
    // com movimento: um filme só, que toca sozinho e recomeça
    const ctx = await browser.newContext({ viewport: MOBILE, locale: "pt-BR", isMobile: true, hasTouch: true, storageState: { cookies: [], origins: [] } });
    await ctx.addInitScript(() => localStorage.setItem("hp_consent_tracking", "0"));
    const page = await ctx.newPage();
    const errors = collectErrors(page);
    await page.goto("/go/heart");
    const fecho = page.locator(".hx-final");
    await fecho.locator(".mv-film").scrollIntoViewIfNeeded();
    await expect(page.getByRole("heading", { name: "Não espere perder movimentos para descobrir o valor de se movimentar." })).toBeVisible();
    const video = fecho.locator("video");
    await expect(video).toHaveAttribute("src", "/site/mov-loop.mp4");
    await expect(video).toHaveJSProperty("loop", true);
    await expect(video).toHaveJSProperty("paused", false);
    await expect(fecho.getByRole("button"), "só o botão do formulário").toHaveCount(1);
    expect(await noOverflow(page)).toBe(true);
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();

    // movimento reduzido: só a foto, sem vídeo nem botão de reproduzir
    const quieto = await visitor(browser, DESKTOP);
    await quieto.page.goto("/go/heart");
    await quieto.page.locator(".hx-final").scrollIntoViewIfNeeded();
    await expect(quieto.page.locator(".hx-final img[src='/site/mov-loop.webp']")).toBeVisible();
    await expect(quieto.page.locator(".hx-final video")).toHaveCount(0);
    expect(quieto.errors, quieto.errors.join("\n")).toEqual([]);
    await quieto.ctx.close();
  });

  test("sem banco e sem imagens, a apresentação continua de pé", async ({ browser }) => {
    const { ctx, page } = await visitor(browser, MOBILE);
    await ctx.route(/\/site\/.*\.(webp|mp4)$/, (r) => r.abort());
    await ctx.route("**/rpc/site_campaign_public", (r) => r.abort("internetdisconnected"));
    await page.goto("/go/heart");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Do movimento ao cuidado");
    await expect(page.getByRole("heading", { name: "O formulário não carregou" })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#inscricao").getByRole("link", { name: "(11) 91363-4424" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver a HP Care" })).toBeVisible();
    await expect(page.locator(".hx-offer"), "sem campanha não se anuncia condição").toHaveText("");
    await ctx.close();
  });

  test("Hub: condição, produto e destinos são editáveis; o QR do banner não é redirecionável", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: DESKTOP, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    await loginAs(ctx, QA.manager);
    const page = await ctx.newPage(); const errors = collectErrors(page);
    const [c] = (await api(await signIn(QA.manager)).get("site_campaigns?slug=eq.heart&select=id")).body as { id: string }[];
    await page.goto(`/admin/eventos/${c.id}`);
    await expect(page.getByLabel("Desconto (ex.: R$ 100)")).toHaveValue("R$ 100");
    await expect(page.getByLabel("Quantidade de sessões")).toHaveValue("10");
    await expect(page.getByLabel("Produto do catálogo ligado à condição")).toBeVisible();
    await expect(page.getByLabel(/^Condições completas/)).toHaveValue("");
    await expect(page.getByLabel(/^Destino da HP Care/)).toBeVisible();
    await expect(page.getByLabel("Preço regular do pacote (R$)")).toHaveValue("2.000,00");
    await expect(page.getByLabel("Desconto da parceria (R$)")).toHaveValue("100,00");
    await expect(page.getByText("Valor cobrado no pagamento: R$ 1.900,00")).toBeVisible();
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Salvo." })).toBeVisible();
    await page.getByRole("tab", { name: "Links e QR" }).click();
    await expect(page.getByRole("img", { name: "QR code: Banner HEART" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Criar endereço \/go/ })).toHaveCount(0);
    await page.getByRole("tab", { name: "Formulário e CRM" }).click();
    await expect(page.getByRole("checkbox", { name: /Conhecer a HP Group/ })).toBeChecked();
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

});
