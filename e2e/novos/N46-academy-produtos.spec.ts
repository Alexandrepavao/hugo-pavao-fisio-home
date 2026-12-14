// HP Group Academy — página pública, interesse no CRM, acesso por produto (liberar, suspender, vencer, revogar), erro de consulta, "Minha clínica" e compra que libera o produto.
// Somente Dev. A aluna é criada pelo teste (sem nenhum outro acesso), para que os estados apareçam sozinhos.
import { expect, test, type Page } from "@playwright/test";
import { api, collectErrors, createConfirmedUser, devSql, loginAs, QA, rest, runId, signIn, signInWith, spDate, uiLogin } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR" });
const sql = async <T,>(q: string) => (await devSql(q)) as T[];
const semRolagemLateral = async (p: Page) => expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test.describe.serial("Academy: página pública e acesso por produto", () => {
  test.setTimeout(180_000);
  const nome = `Aluna N46 ${runId}`; const email = `aluna.n46.${runId}@hp-test.dev`; const pass = `N46-Senha-${runId}-Aa1!`;
  const interessado = `Interessada N46 ${runId}`; const curso = `Raciocínio N46 ${runId}`; const slug = `n46-${runId}`; const gestao = `Gestão N46 ${runId}`; const etapa = `Etapa N46 ${runId}`;
  const S: Record<string, string> = {};

  const limpar = async () => {
    const pid = `select id from public.people where full_name in ('${nome}', '${interessado}')`;
    await devSql(`set local session_replication_role = replica;
      delete from public.academy_interests where person_id in (${pid}); delete from public.academy_access where person_id in (${pid});
      delete from public.academy_clinic_done where person_id in (${pid}); delete from public.lesson_progress where person_id in (${pid});
      delete from public.payments where receivable_id in (select id from public.receivables where sale_id in (select id from public.sales where person_id in (${pid})));
      delete from public.receivables where sale_id in (select id from public.sales where person_id in (${pid}));
      delete from public.sale_items where sale_id in (select id from public.sales where person_id in (${pid}));
      delete from public.sales where person_id in (${pid});
      delete from public.interactions where person_id in (${pid}); delete from public.crm_tasks where person_id in (${pid}); delete from public.opportunities where person_id in (${pid});
      delete from public.person_tags where person_id in (${pid}); delete from public.invitations where email = '${email}'; delete from auth.users where email = '${email}';
      delete from public.academy_clinic_tasks where step_id in (select id from public.academy_clinic_steps where title = '${etapa}'); delete from public.academy_clinic_steps where title = '${etapa}';
      delete from public.lessons where course_id in (select id from public.courses where slug in ('${slug}', '${slug}-g')); delete from public.courses where slug in ('${slug}', '${slug}-g');
      delete from public.products where name = 'Produto ${gestao}';
      delete from public.person_contacts where person_id in (${pid}); delete from public.person_kinds where person_id in (${pid}); delete from public.people where full_name in ('${nome}', '${interessado}');`).catch(() => null);
  };
  test.beforeAll(async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar e limpar fixtures");
    const mgr = await signIn(QA.manager); const g = api(mgr);
    S.org = (await g.get("organizations?select=id&slug=eq.hp-group")).body[0].id; S.unit = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id;
    const c = await rest(mgr, "POST", "courses", { org_id: S.org, kind: "course", title: curso, slug, status: "published", area: "clinica", landing: true, tagline: "Chamada do teste", created_by: mgr.user.id });
    expect(c.status, JSON.stringify(c.body)).toBe(201); S.curso = c.body[0].id;
    expect((await rest(mgr, "POST", "lessons", { org_id: S.org, course_id: S.curso, title: `Aula ${slug}`, position: 1, kind: "text", body: "conteúdo", published: true })).status).toBe(201);
    const cg = await rest(mgr, "POST", "courses", { org_id: S.org, kind: "course", title: gestao, slug: `${slug}-g`, status: "published", area: "gestao", created_by: mgr.user.id }); expect(cg.status).toBe(201);
    const st = await rest(mgr, "POST", "academy_clinic_steps", { org_id: S.org, title: etapa, position: 0, published: true }); expect(st.status, JSON.stringify(st.body)).toBe(201);
    expect((await rest(mgr, "POST", "academy_clinic_tasks", { org_id: S.org, step_id: st.body[0].id, title: `Tarefa ${runId}`, position: 1 })).status).toBe(201);
    const p = await g.rpc("create_person", { p_full_name: nome, p_unit_id: S.unit, p_kinds: ["lead"], p_email: email, p_phone: null, p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200); S.person = p.body.id;
    await createConfirmedUser(email, pass);
    expect((await g.rpc("person_portal_access", { p_person: S.person, p_email: email })).status).toBe(200);
  });
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await limpar(); });

  test("visitante: página pública abre sem login, mostra o curso marcado, sem forma de cobrança e sem rolagem lateral; /aluno pede login", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/academy");
    await expect(page.getByRole("heading", { level: 1, name: /Duas formações/ })).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/academy$/);
    await expect(page.getByRole("heading", { name: "Formações", exact: true })).toBeVisible();
    await expect(page.locator(".abe-nome", { hasText: curso }).first()).toBeAttached();
    await expect(page.locator(".abe-nome", { hasText: gestao })).toHaveCount(0);       // publicado, mas não marcado para a página
    await expect(page.getByText(/assinatura mensal|pagamento único|R\$/i)).toHaveCount(0);
    await semRolagemLateral(page);
    await page.setViewportSize({ width: 360, height: 740 }); await semRolagemLateral(page);
    expect(errors, errors.join("\n")).toEqual([]);
    await page.goto("/aluno"); await expect(page).toHaveURL(/\/login/);
  });

  test("privacidade e termos abrem sem login, com um título, e o formulário leva até eles", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/academy");
    await expect(page.locator("#interesse").getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/academy/privacidade");
    for (const [url, titulo] of [["/academy/privacidade", "Política de Privacidade"], ["/academy/termos", "Termos de Uso"]]) {
      await page.setViewportSize({ width: 360, height: 740 }); await page.goto(url);
      await expect(page.getByRole("heading", { level: 1, name: titulo })).toBeVisible({ timeout: 30_000 });
      await expect(page).toHaveURL(new RegExp(`${url}$`)); await semRolagemLateral(page);
    }
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("formulário de interesse cria oportunidade no CRM e não concede acesso", async ({ page }) => {
    await page.goto("/academy?utm_source=teste&utm_campaign=n46");
    const f = page.locator("#interesse form");
    await f.getByLabel("Nome").fill(interessado); await f.getByLabel("E-mail").fill(`interessada.n46.${runId}@hp-test.dev`); await f.getByLabel("Telefone").fill(`(31) 9${String(Date.now()).slice(-8)}`);
    await f.getByRole("combobox", { name: "Interesse" }).click(); await page.getByRole("option", { name: /Academy Gestão/ }).click(); await f.getByRole("checkbox").check();
    await f.getByRole("button", { name: "Enviar meus dados" }).click();
    await expect(page.getByText("Pedido recebido")).toBeVisible({ timeout: 30_000 });
    const r = await sql<{ kind: string; campaign: string; acessos: number }>(`select pl.kind, o.campaign, (select count(*)::int from public.academy_access a where a.person_id = i.person_id) acessos
      from public.academy_interests i join public.opportunities o on o.id = i.opportunity_id join public.pipelines pl on pl.id = o.pipeline_id where i.full_name = '${interessado}'`);
    expect(r).toEqual([{ kind: "education", campaign: "n46", acessos: 0 }]);
  });

  test("sem contratação vai à página com aviso; gestor libera pela tela; aluna estuda; suspender e vencer fecham o conteúdo", async ({ page, context, browser }) => {
    const ctx = await browser.newContext({ locale: "pt-BR" }); const pg = await ctx.newPage(); const errors = collectErrors(pg);
    await uiLogin(pg, email, pass); await pg.goto("/aluno");
    await expect(pg).toHaveURL(/\/academy\?sem=1/, { timeout: 30_000 }); await expect(pg.getByText("não há acesso contratado")).toBeVisible();
    await pg.goto(`/aluno/formacao/${slug}`); await expect(pg).toHaveURL(/\/academy\?sem=1/, { timeout: 30_000 });

    await loginAs(context, QA.manager); await page.goto("/admin/academy"); await page.getByRole("tab", { name: "Acessos por produto" }).click();
    await page.locator("#ac-pessoa").fill(nome); await page.getByRole("button", { name: nome }).click();
    await page.locator("#ac-motivo").fill("teste N46"); await page.getByRole("button", { name: "Liberar produto" }).click();
    await expect(page.getByText(/Acesso liberado/)).toBeVisible({ timeout: 20_000 });

    await pg.goto("/aluno"); await expect(pg.getByRole("heading", { name: curso }).first()).toBeVisible({ timeout: 30_000 });
    await expect(pg.getByRole("heading", { name: gestao })).toHaveCount(0);
    await pg.goto(`/aluno/formacao/${slug}`); await pg.getByRole("link", { name: "Começar" }).click();
    await expect(pg.getByRole("heading", { name: `Aula ${slug}` })).toBeVisible();
    await pg.getByRole("button", { name: "Marcar como concluída" }).click(); await expect(pg.getByText("Aula concluída.")).toBeVisible();
    await pg.goto(`/aluno/formacao/${slug}`); await expect(pg.getByText("100% (1/1 aulas)")).toBeVisible({ timeout: 20_000 });

    // erro de consulta não é tratado como "não comprou"
    await pg.route("**/rpc/academy_my_access", (r) => r.fulfill({ status: 500, body: "{}" }));
    await pg.goto("/aluno"); await expect(pg.getByRole("heading", { name: "Não foi possível consultar o seu acesso" })).toBeVisible({ timeout: 30_000 });
    await pg.unroute("**/rpc/academy_my_access");

    const row = page.getByRole("row").filter({ hasText: nome });
    await row.getByRole("button", { name: "Suspender" }).click(); await page.getByRole("dialog").getByRole("textbox").fill("pendência"); await page.getByRole("dialog").getByRole("button", { name: "Suspender" }).click();
    await expect(row).toContainText("Suspenso", { timeout: 20_000 });
    await pg.goto("/aluno"); await expect(pg.getByRole("heading", { name: "Seu acesso está suspenso" })).toBeVisible({ timeout: 30_000 });

    await devSql(`update public.academy_access set suspended_at = null, suspended_reason = null, valid_from = now() - interval '2 days', valid_until = now() - interval '1 day' where person_id = '${S.person}'`);
    await pg.goto("/aluno"); await expect(pg.getByRole("heading", { name: "Seu acesso venceu" })).toBeVisible({ timeout: 30_000 });
    const a = api(await signInWith(email, pass));
    expect((await a.get(`lessons?select=id&course_id=eq.${S.curso}`)).body, "servidor não entrega a aula vencida").toHaveLength(0);
    expect((await a.rpc("academy_grant", { p_person: S.person, p_area: "clinica", p_valid_until: null, p_reason: "autoliberação" })).status).not.toBe(200);
    await ctx.close(); expect(errors.filter((e) => !/500/.test(e)), errors.join("\n")).toEqual([]);
  });

  test("compra confirmada libera o produto; Minha clínica guarda a tarefa; estorno revoga", async ({ browser }) => {
    const mgr = await signIn(QA.manager); const g = api(mgr);
    const pr = await rest(mgr, "POST", "products", { org_id: S.org, kind: "course", name: `Produto ${gestao}`, price_cents: 90000, validity_days: 120, active: true, academy_area: "gestao" }); expect(pr.status, JSON.stringify(pr.body)).toBe(201);
    const sale = await g.rpc("sale_create", { p_person: S.person, p_unit: S.unit, p_opportunity: null, p_items: [{ product_id: pr.body[0].id, quantity: 1 }], p_first_due: spDate(0), p_idempotency_key: `n46-${runId}` }); expect(sale.status, JSON.stringify(sale.body)).toBe(200);
    expect((await g.rpc("sale_confirm", { p_sale: sale.body })).status).toBeLessThan(300);
    const acessos = () => sql<{ source: string; dias: number; revogado: boolean }>(`select source, round(extract(epoch from valid_until - now()) / 86400)::int dias, revoked_at is not null revogado from public.academy_access where person_id = '${S.person}' and area = 'gestao'`);
    expect(await acessos(), "confirmar a venda não libera").toEqual([]);
    const rec = (await sql<{ id: string }>(`select id from public.receivables where sale_id = '${sale.body}'`))[0].id;
    const pay = await g.rpc("payment_record", { p_receivable: rec, p_amount_cents: 90000, p_paid_at: new Date().toISOString(), p_method: "pix", p_account: null, p_idempotency_key: `n46-${runId}-1` }); expect(pay.status, JSON.stringify(pay.body)).toBeLessThan(300);
    expect(await acessos()).toEqual([{ source: "purchase", dias: 120, revogado: false }]);

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "pt-BR" }); const pg = await ctx.newPage();
    await uiLogin(pg, email, pass); await pg.goto("/aluno/minha-clinica");
    await expect(pg.getByRole("heading", { name: "Minha clínica" })).toBeVisible({ timeout: 30_000 });
    const marca = pg.getByRole("checkbox", { name: `Tarefa ${runId}` });
    // só a primeira etapa pendente abre sozinha (pode haver outras no Dev): abre a desta rodada pelo cabeçalho
    const antes = pg.getByRole("button", { name: new RegExp(`${etapa}.*0/1`) }); await expect(antes).toBeVisible({ timeout: 20_000 });
    if ((await antes.getAttribute("aria-expanded")) !== "true") await antes.click();
    await marca.check(); await expect(marca).toBeChecked();
    await expect.poll(() => sql<{ n: number }>(`select count(*)::int n from public.academy_clinic_done where person_id = '${S.person}'`).then((r) => r[0].n), { timeout: 20_000 }).toBe(1);
    await pg.reload();
    const cabecalho = pg.getByRole("button", { name: new RegExp(`${etapa}.*1/1`) });
    await expect(cabecalho).toBeVisible({ timeout: 20_000 });
    if ((await cabecalho.getAttribute("aria-expanded")) !== "true") await cabecalho.click();
    await expect(marca).toBeChecked(); await semRolagemLateral(pg);
    await pg.goto("/aluno"); await expect(pg.getByRole("heading", { name: gestao }).first()).toBeVisible({ timeout: 30_000 }); await semRolagemLateral(pg);
    await ctx.close();

    expect((await g.rpc("payment_refund", { p_payment: pay.body, p_amount_cents: 90000, p_reason: "n46", p_idempotency_key: `n46-${runId}-r` })).status).toBeLessThan(300);
    expect((await acessos())[0].revogado).toBe(true);
  });
});
