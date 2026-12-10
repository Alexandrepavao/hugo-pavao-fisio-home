// Site HP Group e captação de eventos — da página inicial ao contato no CRM. Só Dev, só dados fictícios.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { api, signIn } from "../helpers";
import { collectErrors, loginAs, QA, shot } from "./helpers-novos";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", actionTimeout: 15_000 });

const run = Date.now().toString(36);
const slug = `demo-e2e-${run}`;
const eventName = `[TESTE] Torneio demonstrativo ${run}`;
const phone = () => `119${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const lead = { name: `Marina Teste ${run}`, phone: phone(), email: `marina.${run}@example.com` };
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
let campaignId = "";

/** Visitante anônimo. `consent` "1" = aceitou cookies (as visitas são medidas); o Analytics nunca sai do computador. */
async function visitor(browser: Browser, viewport = DESKTOP, consent: "0" | "1" = "0") {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", locale: "pt-BR", timezoneId: "America/Sao_Paulo", isMobile: viewport.width < 500, hasTouch: viewport.width < 500, storageState: { cookies: [], origins: [] } });
  await ctx.addInitScript((v) => { if (!localStorage.getItem("hp_consent_tracking")) localStorage.setItem("hp_consent_tracking", v); }, consent);
  await ctx.route(/googletagmanager\.com|google-analytics\.com|wa\.me|api\.whatsapp\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  return { ctx, page, errors: collectErrors(page) };
}
const noOverflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** Rola a página inteira para as imagens sob demanda carregarem antes da captura. */
const settle = async (p: Page) => {
  await p.evaluate(async () => {
    for (let y = 0; y <= document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: "instant" }); await new Promise((r) => setTimeout(r, 60)); }
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await p.waitForLoadState("networkidle");
  await expect.poll(() => p.evaluate(() => [...document.images].filter((i) => i.getClientRects().length && (!i.complete || !i.naturalWidth)).map((i) => `${i.alt} ${i.currentSrc || i.src} complete=${i.complete} loading=${i.loading}`)), { message: "todas as imagens carregadas", timeout: 15_000 }).toEqual([]);
};
const fill = async (p: Page, d: { name: string; phone: string; email?: string; city?: string; uf?: string }) => {
  await p.getByLabel("Nome", { exact: true }).fill(d.name);
  await p.getByLabel("WhatsApp com DDD").fill(d.phone);
  if (d.email) await p.getByLabel(/^E-mail/).fill(d.email);
  if (d.city) { await p.getByLabel("Cidade", { exact: true }).fill(d.city); await p.getByRole("combobox", { name: "UF", exact: true }).selectOption(d.uf ?? "SP"); }
};
const interest = (p: Page, name: RegExp) => p.getByRole("checkbox", { name }).check();
const submissions = async (query: string) => (await api(await signIn(QA.manager)).get(`site_submissions?${query}&order=created_at`)).body as Record<string, never>[];

test.describe.serial("Site HP Group e captação de eventos", () => {
  test.setTimeout(180_000);

  for (const [nome, viewport] of [["desktop", DESKTOP], ["celular", MOBILE]] as const) {
    test(`${nome}: as três frentes aparecem na primeira tela, com acesso às áreas`, async ({ browser }) => {
      const { ctx, page, errors } = await visitor(browser, viewport);
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Cuidado, performance e conhecimento. Conectados por você.");
      const paths = page.getByRole("navigation", { name: "Escolha uma frente" });
      for (const [label, href] of [["HP Care", "/care"], ["HP Performance", "/performance"], ["HP Academy", "/academy"]]) {
        const link = paths.getByRole("link", { name: new RegExp(label) });
        await expect(link).toHaveAttribute("href", href);
        await expect(link, `${label} na primeira tela`).toBeInViewport({ ratio: 0.9 });
      }
      await expect(page.getByText("Não espere perder movimentos para descobrir o valor de se movimentar.")).toHaveCount(1);
      await expect(page.getByRole("heading", { name: "Qual é o seu próximo passo com a HP?" })).toHaveCount(1);
      await expect(page.getByRole("heading", { name: "Depoimentos" }), "sem depoimento autorizado, a seção não existe").toHaveCount(0);
      expect(await noOverflow(page), "sem rolagem lateral").toBe(true);
      await settle(page);
      await shot(page, `home-${nome}`);
      await page.screenshot({ path: `docs/screenshots/site-hp-group/home-primeira-tela-${nome}.png` });
      if (nome === "desktop") await page.getByRole("button", { name: "Acessar" }).click();
      else await page.getByRole("button", { name: "Abrir menu" }).click();
      for (const [label, href] of [["Área do paciente", "/paciente"], ["Portal do fisioterapeuta", "/fisio"], ["Academy (aluno)", "/aluno"]])
        await expect(page.getByRole("link", { name: label })).toHaveAttribute("href", href);
      await page.getByRole("link", { name: "Área do paciente" }).click();
      await expect(page).toHaveURL(/\/login/);
      for (const rota of ["/care", "/performance", "/academy"]) {
        await page.goto(rota);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await noOverflow(page), `${rota} sem rolagem lateral`).toBe(true);
        await settle(page);
        await shot(page, `${rota.slice(1)}-${nome}`);
      }
      await page.goto("/#especialidades");
      await expect(page, "âncora antiga continua levando ao conteúdo").toHaveURL(/\/care#especialidades$/);
      await page.route(/partners\.hpfisioterapia\.com\.br/, (r) => r.fulfill({ contentType: "text/html", body: "<h1>apresentação</h1>" }));
      await page.goto("/performance/tennis/partnership");
      await expect(page, "a apresentação publicada continua acessível pelo mesmo caminho").toHaveURL(/^https:\/\/partners\.hpfisioterapia\.com\.br\/performance\/tennis\/partnership/);
      expect(errors, errors.join("\n")).toEqual([]);
      await ctx.close();
    });
  }

  test("equipe cria o evento no Hub, gera o link com QR e publica", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: DESKTOP, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    await loginAs(ctx, QA.manager);
    const page = await ctx.newPage(); const errors = collectErrors(page);
    await page.goto("/admin/eventos");
    await page.getByRole("button", { name: "Novo evento" }).click();
    await page.getByLabel("Nome do evento ou ação").fill(eventName);
    await page.getByLabel(/Endereço:/).fill(slug);
    await page.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(page).toHaveURL(/\/admin\/eventos\/[0-9a-f-]{36}/);
    campaignId = page.url().split("/").pop()!;

    // rascunho: o público não vê; a equipe pré-visualiza
    const anon = await visitor(browser);
    await anon.page.goto(`/eventos/${slug}`);
    await expect(anon.page.getByRole("heading", { name: "Evento não encontrado" })).toBeVisible();
    await anon.ctx.close();

    await page.getByLabel("Texto de apoio (contexto do evento)").fill("Evento fictício, criado só para demonstração.");
    await page.getByLabel("Local", { exact: true }).fill("Clube Demonstrativo (fictício)");
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Salvo." })).toBeVisible();
    await page.getByRole("tab", { name: "Formulário e CRM" }).click();
    await page.getByLabel("WhatsApp da confirmação (só números, com 55)").fill("5511900000000");
    await page.getByRole("button", { name: "Salvar" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Salvo." })).toBeVisible();
    await page.getByRole("tab", { name: "Links e QR" }).click();
    await page.getByLabel("Nome do ponto").fill("Banner da entrada");
    await page.getByLabel("Código no link").fill("banner");
    await page.getByRole("button", { name: "Criar link" }).click();
    await expect(page.getByRole("img", { name: "QR code: Banner da entrada" })).toBeVisible();
    await page.getByRole("button", { name: `Criar endereço /go/${slug}` }).click();
    const destino = page.getByLabel(`Destino de /go/${slug}`);
    await expect(destino).toHaveValue(`/eventos/${slug}`);
    await destino.fill("https://exemplo.com/fora");
    await page.getByRole("button", { name: "Salvar destino" }).click();
    await expect(page.getByText(/Destino não permitido/), "sem redirecionamento aberto").toBeVisible();
    await destino.fill(`/eventos/${slug}`);
    await page.getByRole("button", { name: "Salvar destino" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Destino atualizado" })).toBeVisible();
    await shot(page, "admin-links-qr");
    await page.getByRole("button", { name: "Publicar", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Publicado" })).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("endereço impresso /go leva à landing com as marcas de origem", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser, MOBILE);
    await page.goto(`/go/${slug}`);
    await expect(page).toHaveURL(new RegExp(`/eventos/${slug}\\?utm_source=${slug}&utm_medium=qr&utm_campaign=.+&utm_content=qr_principal&p=qr-principal$`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto(`/performance/eventos/${slug}?p=banner`);
    await expect(page, "endereço antigo leva ao atual, com os parâmetros").toHaveURL(new RegExp(`/eventos/${slug}\\?p=banner$`));
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("celular, pelo QR: valida, aguenta queda de rede, envia uma vez só e confirma", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser, MOBILE, "1");
    await page.goto(`/eventos/${slug}?p=banner&utm_source=banner&utm_medium=qr&utm_campaign=${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Você conheceu a HP Performance");
    expect(await noOverflow(page)).toBe(true);
    await settle(page);
    await shot(page, "landing-celular");
    await page.getByRole("main").getByRole("button", { name: "Quero conhecer a HP" }).first().click();
    await page.getByRole("main").getByRole("button", { name: "Quero conhecer a HP" }).last().click();
    await expect(page.getByRole("alert")).toContainText("Informe seu nome.");

    await fill(page, { name: lead.name, phone: lead.phone, city: "Santo André" });
    await expect(page.getByRole("checkbox", { name: /Quero receber novidades/ })).not.toBeChecked();
    await interest(page, /Performance esportiva/);
    await page.getByLabel(/Sua modalidade/).selectOption("tenis");

    let falhou = false;
    await page.route("**/rpc/site_lead_submit", (r) => { if (falhou) return r.continue(); falhou = true; return r.abort("internetdisconnected"); });
    await page.getByRole("main").getByRole("button", { name: "Quero conhecer a HP" }).last().click();
    await expect(page.getByRole("alert")).toContainText("Seus dados continuam aqui");
    await expect(page.getByLabel("Nome", { exact: true })).toHaveValue(lead.name);
    await page.getByRole("main").getByRole("button", { name: "Quero conhecer a HP" }).last().dblclick();
    await expect(page.getByRole("heading", { name: "Recebemos seu contato" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("link", { name: "Continuar pelo WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/5511900000000\?text=/);
    await shot(page, "landing-confirmacao-celular");

    const rows = await submissions(`campaign_id=eq.${campaignId}&select=*`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ full_name: lead.name, link_code: "banner", marketing_consent: false, crm_status: "done", new_contact: true });
    expect(rows[0].utm).toMatchObject({ utm_source: "banner", utm_medium: "qr", utm_campaign: slug });
    expect(errors.filter((e) => !/Failed to fetch|ERR_INTERNET_DISCONNECTED/.test(e)), errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("mesma pessoa, vários interesses, depois de navegar pelo site: não duplica o contato e guarda a primeira origem", async ({ browser }) => {
    const { ctx, page, errors } = await visitor(browser, DESKTOP, "1");
    await page.goto(`/eventos/${slug}?utm_source=banner&utm_medium=qr&utm_campaign=${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Você conheceu a HP Performance");
    await settle(page);
    await shot(page, "landing-desktop");
    await page.getByRole("link", { name: "HP Performance: página inicial" }).first().click();
    await expect(page, "a campanha acompanha a pessoa entre as marcas").toHaveURL(/\/performance\?utm_source=banner/);
    await fill(page, { name: lead.name, phone: lead.phone, city: "Santo André" });
    await interest(page, /Atendimento domiciliar/);
    await interest(page, /Gestão e abertura de clínica/);
    await interest(page, /Parceria profissional/);
    await page.getByRole("button", { name: "Quero conhecer a HP" }).click();
    await expect(page.getByRole("alert")).toContainText("Informe seu e-mail.");
    await page.getByLabel(/^E-mail/).fill(lead.email);
    await page.getByRole("checkbox", { name: /Quero receber novidades/ }).check();
    await page.getByRole("button", { name: "Quero conhecer a HP" }).click();
    await expect(page.getByRole("heading", { name: "Recebemos seu contato" })).toBeVisible({ timeout: 30_000 });

    const rows = await submissions(`full_name=eq.${encodeURIComponent(lead.name)}&select=*`);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ campaign_id: null, new_contact: false, crm_status: "done", marketing_consent: true });
    expect(rows[1].person_id, "o mesmo cadastro, sem duplicar").toBe(rows[0].person_id);
    expect((rows[1].first_origin as Record<string, unknown>).event).toBe(slug);
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("o contato chega ao CRM com origem, interesses e oportunidade; as métricas separam visita de envio", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: DESKTOP, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
    const s = await loginAs(ctx, QA.manager);
    const page = await ctx.newPage(); const errors = collectErrors(page);
    const [row] = await submissions(`campaign_id=eq.${campaignId}&select=person_id`);
    const tags = (await api(s).get(`person_tags?person_id=eq.${row.person_id}&select=tag:tags(name)`)).body as { tag: { name: string } }[];
    expect(tags.map((t) => t.tag.name)).toEqual(expect.arrayContaining(["origem:evento", `evento:${slug}`, "interesse:performance", "interesse:care", "interesse:academy-gestao", "interesse:parceria"]));

    await page.goto(`/admin/eventos/${campaignId}`);
    await page.getByRole("tab", { name: "Contatos" }).click();
    const linha = page.getByRole("row", { name: new RegExp(lead.name) });
    await expect(linha).toContainText("Performance esportiva");
    await expect(linha).toContainText("ponto: banner");
    await expect(linha).toContainText("Contato novo");
    await shot(page, "admin-contatos");
    await page.getByRole("tab", { name: "Métricas" }).click();
    await expect(page.getByText("Visitas à landing")).toBeVisible();
    await expect(page.getByRole("row", { name: /Banner da entrada/ })).toBeVisible();
    await shot(page, "admin-metricas");
    const m = (await api(s).rpc("site_campaign_metrics", { p_campaign: campaignId, p_from: new Date(Date.now() - 864e5).toISOString(), p_to: new Date(Date.now() + 864e5).toISOString() })).body;
    expect(m).toMatchObject({ visits: 2, cta_clicks: 1, form_starts: 1, submissions: 1, new_contacts: 1, sales: 0, sales_cents: null });

    await page.getByRole("tab", { name: "Contatos" }).click();
    await page.getByRole("row", { name: new RegExp(lead.name) }).getByRole("link", { name: /Oportunidade Performance/ }).click();
    await expect(page).toHaveURL(/\/admin\/crm\/oportunidades/);
    await expect(page.getByRole("dialog")).toContainText(lead.name);
    await shot(page, "crm-oportunidade");
    expect(errors, errors.join("\n")).toEqual([]);
    await ctx.close();
  });

  test("quem não é da equipe não lê contatos nem altera eventos; evento encerrado não recebe envios", async ({ browser }) => {
    for (const s of [null, await signIn(QA.aluno)]) {
      const r = await api(s).get(`site_submissions?campaign_id=eq.${campaignId}&select=id`);
      expect(r.status !== 200 || (r.body as unknown[]).length === 0, "nenhum contato visível").toBe(true);
      expect((await api(s).rpc("site_campaign_set_status", { p_id: campaignId, p_status: "draft" })).status).toBeGreaterThanOrEqual(400);
    }
    const g = api(await signIn(QA.manager));
    expect((await g.rpc("site_campaign_set_status", { p_id: campaignId, p_status: "closed" })).status).toBeLessThan(300);
    const { ctx, page } = await visitor(browser);
    await page.goto(`/eventos/${slug}`);
    await expect(page.getByRole("heading", { name: "Este evento já encerrou" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Quero conhecer a HP" })).toHaveCount(0);
    const direto = await api(null).rpc("site_lead_submit", { p: { request_id: crypto.randomUUID(), campaign: slug, name: "Tentativa Teste", phone: phone(), city: "Santos", uf: "SP", interests: ["performance"], contact_consent_version: "site-v1" } });
    expect(direto.status).toBeGreaterThanOrEqual(400);
    await ctx.close();
  });
});
