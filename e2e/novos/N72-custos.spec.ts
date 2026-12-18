// HP Chat · Sprint 02.6.1 — Central de Custos e Consumo. Banco REAL do Dev (nunca produção). Nada é enviado à Meta: o razão de custos é preenchido por SQL com linhas próprias (wamid.N72E2E…),
// removidas no fim, junto com os avisos de orçamento que o teste provocar. O orçamento volta a R$ 500,00 (o histórico de alterações é imutável por desenho e fica registrado).
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });

const DIR = "docs/hp-chat-sprint-02/img-02-6-1";
const DIR4 = "docs/hp-chat-sprint-02/img-02-6-4";
const shot4 = async (page: Page, name: string, full = true) => { mkdirSync(DIR4, { recursive: true }); await page.screenshot({ path: `${DIR4}/${name}.png`, fullPage: full }); };
const DIR3 = "docs/hp-chat-sprint-02/img-02-6-3";
const shot3 = async (page: Page, name: string, full = true) => { mkdirSync(DIR3, { recursive: true }); await page.screenshot({ path: `${DIR3}/${name}.png`, fullPage: full }); };
const DIR2 = "docs/hp-chat-sprint-02/img-02-6-2";
const shot2 = async (page: Page, name: string, full = true) => { mkdirSync(DIR2, { recursive: true }); await page.screenshot({ path: `${DIR2}/${name}.png`, fullPage: full }); };
const shot = async (page: Page, name: string, full = true) => { mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: full }); };
const rows = (sql: string) => devSql(sql) as Promise<Record<string, unknown>[]>;
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

test.describe.serial("@novos Central de Custos do HP Chat (Sprint 02.6.1)", () => {
  test.setTimeout(240_000);
  const person = `Contato Custos ${runId}`; const ph = `6${String(Date.now()).slice(-14)}`;
  let convId = ""; let alertsBefore: string[] = []; const startedAt = new Date().toISOString();
  const ids = `select id from public.people where full_name = '${person}'`;
  const clean = async () => {
    await devSql(`set session_replication_role = replica; delete from public.chat_message_cost where provider_message_id like 'wamid.N72E2E${runId}%'`).catch(() => null);
    if (alertsBefore.length >= 0) await devSql(`set session_replication_role = replica; delete from public.chat_budget_alert_reads where alert_id in (select id from public.chat_budget_alerts where id <> all ('{${alertsBefore.join(",")}}'::uuid[])); delete from public.chat_budget_alerts where id <> all ('{${alertsBefore.join(",")}}'::uuid[])`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.crm_messages where conversation_id in (select id from public.crm_conversations where person_id in (${ids}))`).catch(() => null);
    await devSql(`delete from public.crm_conversations where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.opportunities where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.person_contacts where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.people where full_name = '${person}'`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.chat_notify_outbox where created_at >= '${startedAt}'; delete from public.chat_meta_pricing where simulated and fetched_at >= '${startedAt}'; delete from public.chat_meta_runs where started_at >= '${startedAt}'; delete from public.chat_meta_sync_settings where updated_at >= '${startedAt}'; delete from public.chat_budget_scope_alert_reads where alert_id in (select id from public.chat_budget_scope_alerts where scope_id in (select id from public.chat_accounts where phone_number_id = '${ph}')); delete from public.chat_budget_scope_alerts where scope_id in (select id from public.chat_accounts where phone_number_id = '${ph}'); update public.chat_notify_settings set email_enabled = false`).catch(() => null);
    await devSql(`delete from public.chat_accounts where phone_number_id = '${ph}'`).catch(() => null);
  };
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) { await clean(); const s = await signIn(QA.manager); await api(s).rpc("chat_budget_save", { p_amount: 500, p_note: "Valor inicial restaurado após o teste N72" }); } });

  test("fixture: contato, conversa aberta, conta de teste e razão de custos próprio (só no Dev)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    alertsBefore = ((await rows(`select id from public.chat_budget_alerts`)) as { id: string }[]).map((r) => r.id);
    await clean(); const mgr = await signIn(QA.manager); const g = api(mgr);
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id; const pat = (await g.get("pipelines?select=id&kind=eq.patients&active=eq.true&limit=1")).body[0].id;
    const phone = `(11) 9${String(60000000 + Math.floor(Math.random() * 9e6))}`.replace(/(\d{5})(\d{4})$/, "$1-$2");
    const p = await g.rpc("create_person", { p_full_name: person, p_unit_id: unitId, p_kinds: ["lead"], p_email: `custos.${runId.toLowerCase()}@example.com`, p_phone: phone, p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200);
    const o = await g.rpc("crm_create_opportunity", { p_person_id: p.body.id, p_pipeline_id: pat, p_unit_id: unitId, p_title: `Custos ${person}`, p_value_cents: 0, p_owner: mgr.user.id, p_source: "Instagram", p_campaign: null }); expect(o.status, JSON.stringify(o.body)).toBe(200);
    const c = await g.rpc("crm_conversation_open", { p_person: p.body.id, p_opportunity: o.body, p_channel: "whatsapp" }); expect(c.status, JSON.stringify(c.body)).toBe(200); convId = c.body;
    await devSql(`insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) select org_id, unit_id, '${ph}', '8${ph.slice(1)}', 'team' from public.crm_conversations where id = '${convId}'`);
    await devSql(`update public.crm_conversations set last_customer_message_at = now(), last_inbound_at = now(), last_message_at = now() where id = '${convId}'`);
    // 35 dias de mensagens (cobre o mês anterior para a comparação): gratuitas (serviço), utilidade e marketing já classificados, 1 desconhecida e 1 não cobrada
    await devSql(`insert into public.chat_message_cost (org_id, account_id, unit_id, provider_message_id, conversation_id, author_user_id, dest_digits, market, est_category, est_micros, est_free, est_done_at,
        meta_category, meta_type, meta_event, meta_seen_at, cls_micros, cls_free, cls_done_at, amount_micros, is_free, level, bucket_at)
      select cv.org_id, a.id, cv.unit_id, 'wamid.N72E2E${runId}-' || g || '-' || k, cv.id, '${mgr.user.id}', '5511953761060', 'Brazil',
             case k when 1 then 'service' when 2 then 'utility' else 'marketing' end,
             case k when 1 then 0 when 2 then 35000 else 321700 end, k = 1, now(),
             case k when 1 then 'service' when 2 then 'utility' else 'marketing' end, case k when 1 then 'free_customer_service' else 'regular' end, 'delivered', now(),
             case k when 1 then 0 when 2 then 35000 else 321700 end, k = 1, now(),
             case when g = 3 and k = 3 then null when g = 5 and k = 3 then 0 when k = 1 then 0 when k = 2 then 35000 else 321700 end,
             k = 1,
             case when g = 3 and k = 3 then 'desconhecido' when g = 5 and k = 3 then 'nao_cobrada' when k = 1 then 'estimado' else 'classificado' end,
             (((now() at time zone 'America/Sao_Paulo')::date - g)::timestamp + interval '12 hours' + (k || ' minutes')::interval) at time zone 'America/Sao_Paulo'
        from generate_series(0, 34) g cross join generate_series(1, 3) k
        join public.crm_conversations cv on cv.id = '${convId}' join public.chat_accounts a on a.phone_number_id = '${ph}'
       where k <> 3 or g % 2 = 0 or g in (3, 5)`);
    const n = (await rows(`select count(*)::int n from public.chat_message_cost where provider_message_id like 'wamid.N72E2E${runId}%'`))[0].n as number; expect(n).toBeGreaterThan(30);
  });

  test("Desktop: visão geral — orçamento, indicadores, níveis separados, gráficos, filtros e detalhe por dia", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos"); await expect(page.getByRole("heading", { name: "Central de Custos e Consumo" }).first()).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("custos-budget")).toBeVisible(); await expect(page.getByTestId("custos-spent")).toContainText("R$");
    await expect(page.getByTestId("custos-projection")).toBeVisible(); await expect(page.getByTestId("custos-balance")).toContainText("R$");
    await expect(page.getByTestId("custos-levels").locator('[data-level="estimado"]')).toBeVisible(); await expect(page.getByTestId("custos-levels").locator('[data-level="classificado"]')).toBeVisible();
    for (const lv of ["conciliado", "faturado"]) { const c = page.getByTestId("custos-levels").locator(`[data-level="${lv}"]`); await expect(c).not.toContainText("Em breve"); await expect(c).not.toContainText("Sprint 02.7"); await expect(c.getByTestId(`custos-lv-${lv}-ir`)).toBeVisible(); await expect(c).toContainText(/sem dados|R\$/); }   // 02.7 publicada: o cartão lê a Conciliação (último mês com dado), sem “Em breve”
    await expect(page.getByTestId("custos-unknown")).toContainText("custo desconhecido");
    await expect(page.getByText("Custo por dia")).toBeVisible(); await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible();
    await expect(page.getByTestId("custos-futuro")).toContainText("OpenBot"); await expect(page.getByTestId("custos-moeda")).toContainText("Moeda");
    await expect(page.getByText("Unidade").first()).toBeVisible();
    await shot(page, "desktop-1-visao-geral");
    // detalhe: um clique numa barra filtra para aquele dia; “Limpar filtros” volta
    await page.locator(".recharts-bar-rectangle").first().click({ force: true });
    await expect(page.getByTestId("custos-periodo")).toContainText("Dia"); await expect(page.getByTestId("custos-limpar")).toBeVisible();
    await shot(page, "desktop-2-detalhe-do-dia", false);
    await page.getByTestId("custos-limpar").click(); await expect(page.getByTestId("custos-limpar")).toHaveCount(0);
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Desktop: atendentes e unidades, leads e conversas, tarifas, conta de cobrança", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos?aba=atendimento"); await expect(page.getByTestId("custos-attendant")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("custos-attendant-row").first()).toBeVisible(); await shot(page, "desktop-3-atendentes");
    await page.goto("/admin/crm/custos?aba=unidades"); await expect(page.getByTestId("custos-unit-row").first()).toBeVisible({ timeout: 30_000 }); await shot(page, "desktop-3b-unidades");
    await page.goto("/admin/crm/custos?aba=atendentes"); await expect(page.getByTestId("custos-attendant-row").first()).toBeVisible({ timeout: 30_000 });
    // filtrar por atendente (clique no nome) aplica o filtro à tela
    await page.getByTestId("custos-attendant-row").first().getByRole("button").click(); await expect(page.getByTestId("custos-limpar")).toBeVisible(); await page.getByTestId("custos-limpar").click();
    await page.goto("/admin/crm/custos?aba=leads"); await expect(page.getByTestId("custos-conversation")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("custos-lead").getByRole("link", { name: person })).toBeVisible(); await shot(page, "desktop-4-leads-conversas");
    await page.goto("/admin/crm/custos?aba=tarifas"); await expect(page.getByTestId("custos-tarifas")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("tarifa-row").first()).toBeVisible(); await expect(page.getByTestId("custos-tarifas")).toContainText("R$ 0,3217"); await expect(page.getByTestId("custos-tarifas")).toContainText("R$ 0,035");
    await expect(page.getByTestId("custos-tarifas")).toContainText("não é recalculada"); await expect(page.getByTestId("tarifa-fonte").first()).toContainText("Tarifas em BRL");
    await expect(page.getByTestId("tarifa-fonte").first().locator("td").last()).toHaveText(/^[0-9a-f]{64}$/);
    await page.getByTestId("tarifas-futuras").click(); await expect(page.getByTestId("tarifa-row").first()).toContainText("01/01/2027"); await shot(page, "desktop-5-tarifas");
    await page.goto("/admin/crm/custos?aba=conta"); await expect(page.getByTestId("custos-conta")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("conta-moeda")).toContainText("BRL"); await expect(page.getByTestId("conta-fuso")).toContainText("America/Sao_Paulo");
    await expect(page.getByTestId("conta-sync")).toBeVisible(); await expect(page.getByTestId("conta-desconhecidas")).not.toHaveText("0"); await shot(page, "desktop-6-conta-de-cobranca");
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Desktop: orçamento — alterar valor, histórico, avisos e destinatários; banner para quem recebe", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos?aba=orcamento"); await expect(page.getByTestId("custos-orcamento")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("orc-valor")).not.toHaveValue(""); await expect(page.getByTestId("orc-historico").first()).toBeVisible();
    await page.getByTestId("orc-valor").fill("5,00"); await page.getByTestId("orc-motivo").fill("Teste N72: forçar aviso"); await page.getByTestId("orc-salvar").click();
    await expect(page.getByText("Orçamento atualizado")).toBeVisible(); await expect(page.getByTestId("orc-historico").first()).toContainText("R$ 5,00");
    await expect(page.getByTestId("orc-alerta").first()).toBeVisible({ timeout: 20_000 });
    await page.goto("/admin/crm/custos"); const banner = page.getByTestId("budget-alert"); await expect(banner).toBeVisible({ timeout: 30_000 });
    await expect(banner).toContainText("do orçamento do mês"); await expect(page.getByTestId("custos-budget")).toHaveAttribute("data-tone", /attention|warning|danger/); await shot(page, "desktop-7-aviso-de-orcamento");
    await expect(banner).toContainText(/nenhum atendimento foi interrompido|seguem normalmente/);
    await page.getByRole("button", { name: "Marcar aviso como visto" }).first().click();
    await page.goto("/admin/crm/custos?aba=orcamento"); await expect(page.getByTestId("orc-dest").first()).toBeVisible(); await shot(page, "desktop-8-orcamento");
    // volta ao valor de referência
    await page.getByTestId("orc-valor").fill("500,00"); await page.getByTestId("orc-motivo").fill("Valor inicial restaurado após o teste N72"); await page.getByTestId("orc-salvar").click(); await expect(page.getByText("Orçamento atualizado")).toBeVisible();
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Compositor: aviso discreto de custo estimado só para administrador; quem não é administrador não vê a Central", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    await loginAs(context, QA.manager);
    await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 40_000 });
    await expect(page.getByTestId("chat-cost-notice")).toContainText(/Sem custo|Custo estimado|Custo desconhecido/, { timeout: 30_000 }); await shot(page, "desktop-9-aviso-no-compositor", false);
    const ctx2 = await page.context().browser()!.newContext({ locale: "pt-BR" }); const p2 = await ctx2.newPage(); await loginAs(ctx2, QA.comercial);
    await p2.goto("/admin/crm/custos"); await p2.waitForLoadState("networkidle"); await expect(p2.getByRole("heading", { name: "Central de Custos e Consumo" })).toHaveCount(0);
    await expect(p2.getByTestId("central-custos")).toHaveCount(0);
    const direct = await api(await signIn(QA.comercial)).rpc("chat_costs_overview", {}); expect(direct.status).toBeGreaterThanOrEqual(400);
    await ctx2.close();
  });

  test("Modelo fora da janela de 24 h: o valor estimado aparece ANTES de enviar, pela categoria do modelo (utilidade e marketing)", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    await devSql(`insert into public.chat_templates (org_id, account_id, name, language, category, status, body_text, variable_count, supported)
      select a.org_id, a.id, v.n, 'pt_BR', v.c, 'APPROVED', v.b, 1, true from public.chat_accounts a, (values ('lembrete_n72_util', 'UTILITY', 'Olá {{1}}, lembrete da sua consulta.'), ('promo_n72_mkt', 'MARKETING', 'Olá {{1}}, temos uma novidade.')) v(n, c, b) where a.phone_number_id = '${ph}'`);
    const tpl = (await rows(`select t.id, t.name, t.language, t.body_text, t.variable_count from public.chat_templates t join public.chat_accounts a on a.id = t.account_id where a.phone_number_id = '${ph}' order by t.name`)) as { id: string; name: string }[];
    const util = tpl.find((x) => x.name === "lembrete_n72_util")!; const mkt = tpl.find((x) => x.name === "promo_n72_mkt")!;
    await loginAs(context, QA.manager);
    await page.route("**/rest/v1/rpc/chat_conversation_state", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ enabled: true, rollout: "team", label: "HP Chat", is_test: false, window_open: false, window_expires_at: null, opt_in_at: new Date().toISOString(), opt_in_source: "pedido_do_contato", templates: tpl }) }));
    await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 40_000 });
    await expect(page.getByTestId("chat-template-cost")).toHaveCount(0);                                   // sem modelo escolhido, nenhum valor
    await page.getByTestId("chat-template").selectOption(util.id); await page.getByTestId("chat-var-1").fill("Ana");
    await expect(page.getByTestId("chat-template-cost")).toContainText("R$ 0,035", { timeout: 20_000 }); await expect(page.getByTestId("chat-template-cost")).toContainText("Utilidade");
    await expect(page.getByTestId("chat-send-template")).toContainText("R$ 0,035"); await shot(page, "desktop-10-modelo-utilidade", false);
    await page.getByTestId("chat-template").selectOption(mkt.id); await page.getByTestId("chat-var-1").fill("Ana");
    await expect(page.getByTestId("chat-template-cost")).toContainText("R$ 0,3217", { timeout: 20_000 }); await expect(page.getByTestId("chat-template-cost")).toContainText("Marketing");
    await expect(page.getByTestId("chat-send-template")).toContainText("R$ 0,3217"); await shot(page, "desktop-11-modelo-marketing", false);
    // nada foi enviado: o teste não aciona o envio
  });

  test("02.6.2 · Consumo: indicadores, gráficos, período personalizado e filtros extras", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos"); await expect(page.getByRole("tab", { name: "Consumo" }).or(page.getByRole("button", { name: "Consumo" })).first()).toBeVisible({ timeout: 40_000 });
    for (const nome of ["Visão geral", "Consumo", "Mensagens", "Atendentes", "Unidades", "Tarifas", "Orçamentos", "Conciliação", "Configurações"]) await expect(page.getByText(nome, { exact: true }).first()).toBeVisible();
    await page.goto("/admin/crm/custos?aba=consumo"); await expect(page.getByTestId("custos-consumo")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("consumo-kpis")).toContainText("Últimos 7 dias"); await expect(page.getByTestId("consumo-kpis")).toContainText("Últimos 30 dias"); await expect(page.getByTestId("consumo-periodo")).toContainText("Média por dia");
    await expect(page.getByTestId("consumo-periodo")).toContainText("Custo por mensagem tarifada"); await expect(page.getByTestId("consumo-periodo")).toContainText("Por paciente convertido");
    for (const g of ["Evolução diária", "Acumulado do mês × ritmo do orçamento", "Por categoria da mensagem", "Por hora do dia", "Por dia da semana", "Comparação com o período anterior"]) await expect(page.getByText(g, { exact: true }).first()).toBeVisible();
    await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible(); await shot2(page, "desktop-1-consumo");
    // período personalizado e filtros extras (categoria utilidade → só mensagens de utilidade)
    await page.getByTestId("custos-periodo").selectOption("custom"); await expect(page.getByTestId("custos-de")).toBeVisible(); await expect(page.getByTestId("custos-ate")).toBeVisible();
    await page.getByTestId("custos-de").fill("2026-12-20"); await page.getByTestId("custos-ate").fill("2026-12-01"); await expect(page.getByTestId("custos-periodo-erro")).toBeVisible();
    await page.getByTestId("custos-limpar").click(); await page.getByTestId("custos-mais").click(); await expect(page.getByTestId("custos-mais-filtros")).toBeVisible();
    await page.getByTestId("custos-f-categoria").selectOption("utility"); await expect(page.getByTestId("custos-mais")).toContainText("(1)");
    await page.getByTestId("custos-f-cobranca").selectOption("charged"); await expect(page.getByTestId("custos-mais")).toContainText("(2)"); await expect(page.getByTestId("custos-consumo")).toBeVisible();
    await shot2(page, "desktop-2-consumo-filtros", false);
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("02.6.2 · Mensagens: extrato sem texto, contato abreviado, paginação e CSV com os filtros (auditado)", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos?aba=mensagens"); await expect(page.getByTestId("custos-mensagens")).toBeVisible({ timeout: 40_000 });
    await page.getByTestId("custos-periodo").selectOption("30d");
    await expect(page.getByTestId("msg-row").first()).toBeVisible({ timeout: 30_000 }); const total = Number((await page.getByTestId("msg-total").innerText()).replace(/\D/g, "")); expect(total).toBeGreaterThan(50);
    await expect(page.getByTestId("msg-row")).toHaveCount(50); await expect(page.getByTestId("msg-pager")).toContainText("Página 1 de");
    const body = await page.getByTestId("custos-mensagens").innerText(); expect(body).not.toContain("5511953761060"); expect(body).not.toContain("Teste de custo"); expect(body).toContain("…1060");
    await page.getByRole("button", { name: "Próxima" }).click(); await expect(page.getByTestId("msg-pager")).toContainText("Página 2 de");
    await shot2(page, "desktop-3-mensagens", false);
    // filtro por tipo de cobrança reduz o total; exportação segue os filtros
    await page.getByTestId("custos-mais").click(); await page.getByTestId("custos-f-cobranca").selectOption("unknown");
    await expect(page.getByTestId("msg-total")).not.toHaveText(String(total)); const antes = (await rows(`select count(*)::int n from public.audit_log where entity_type = 'chat_costs_statement' and action = 'export'`))[0].n as number;
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("msg-export").click()]);
    const path = await dl.path(); const { readFileSync } = await import("node:fs"); const csv = readFileSync(path, "utf8");
    expect(dl.suggestedFilename()).toMatch(/^hp-chat-custos-\d{4}-\d{2}-\d{2}_a_\d{4}-\d{2}-\d{2}\.csv$/); expect(csv.charCodeAt(0)).toBe(0xfeff); expect(csv).toContain("ID da mensagem;Contato"); expect(csv).toContain("Não conciliado");
    expect(csv).not.toContain("5511953761060"); expect(csv).not.toContain("Teste de custo"); expect(csv.split("\r\n").filter(Boolean).length).toBeGreaterThan(1); expect(csv).toContain("desconhecido");
    await expect.poll(async () => (await rows(`select count(*)::int n from public.audit_log where entity_type = 'chat_costs_statement' and action = 'export'`))[0].n as number).toBe(antes + 1);
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("02.6.2 · Conciliação (aba abre), Configurações, Orçamentos e visual escuro", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos?aba=conciliacao"); await expect(page.getByTestId("custos-conciliacao")).toBeVisible({ timeout: 40_000 });
    await page.goto("/admin/crm/custos?aba=configuracoes"); await expect(page.getByTestId("custos-conta")).toBeVisible({ timeout: 40_000 });
    await page.goto("/admin/crm/custos?aba=consumo"); await expect(page.getByTestId("custos-consumo")).toBeVisible({ timeout: 40_000 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; document.documentElement.dataset.skin = "dark"; });
    await expect(page.locator(".recharts-bar-rectangle").first()).toBeVisible(); await shot2(page, "desktop-4-consumo-escuro", false);
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; document.documentElement.dataset.skin = "light"; });
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("02.6.2 · Telas em 1366×768, 1920×1080, 390×844 e 375 px sem rolagem lateral", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    await loginAs(context, QA.manager);
    for (const [w, h, nome] of [[1366, 768, "1366"], [1920, 1080, "1920"], [390, 844, "390"], [375, 812, "375"]] as const) {
      await page.setViewportSize({ width: w, height: h });
      for (const aba of ["visao", "consumo", "mensagens"]) {
        await page.goto(`/admin/crm/custos?aba=${aba}`); await expect(page.getByTestId("central-custos")).toBeVisible({ timeout: 40_000 });
        if (aba === "mensagens") await expect(page.getByTestId("msg-row").first()).toBeVisible({ timeout: 30_000 }); else if (aba === "consumo") await expect(page.getByTestId("custos-consumo")).toBeVisible({ timeout: 30_000 }); else await expect(page.getByTestId("custos-budget")).toBeVisible({ timeout: 30_000 });
        await page.waitForTimeout(600); await noOverflow(page); await shot2(page, `${nome}-${aba}`, w < 600 ? false : false);
      }
    }
  });

  test("02.6.3 · Orçamentos: projeção, orçamento por número com avisos rotulados e e-mail apenas simulado", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    const acc = (await rows(`select id from public.chat_accounts where phone_number_id = '${ph}'`))[0].id as string;
    await page.goto("/admin/crm/custos?aba=orcamentos"); await expect(page.getByTestId("custos-orcamento")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("orc-projecao")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("orc-projecao-vazia").or(page.getByTestId("proj-fechamento"))).toBeVisible(); await expect(page.getByTestId("orc-projecao")).not.toContainText("NaN");
    await expect(page.getByTestId("orc-escopos")).toBeVisible(); await expect(page.getByTestId("orc-email")).toContainText("nenhum e-mail real é enviado");
    // e-mail: ligar a fila (simulada) ANTES de criar o orçamento por número, para os avisos entrarem na fila
    await page.getByTestId("mail-ligar").click(); await expect(page.getByTestId("mail-ligar")).toBeChecked();
    await page.getByTestId("esc-tipo").selectOption("account"); await page.getByTestId("esc-alvo").selectOption(acc); await page.getByTestId("esc-valor").fill("1,00"); await page.getByTestId("esc-salvar").click();
    const linha = page.getByTestId("esc-linha").filter({ hasText: "R$ 1,00" }); await expect(linha.first()).toBeVisible({ timeout: 20_000 });
    for (const t of ["50% acompanhamento", "75% atenção", "90% crítico", "100% atingido"]) await expect(linha.first()).toContainText(t);
    await shot3(page, "desktop-1-orcamentos", true);
    // aviso no Hub, com nome do número e rótulo
    await page.goto("/admin/crm/custos"); await expect(page.getByTestId("budget-alert").first()).toBeVisible({ timeout: 30_000 }); await expect(page.getByTestId("budget-alert").first()).toContainText("consumiu");
    // fila de e-mail: pendente → simulado; nunca enviado
    await page.goto("/admin/crm/custos?aba=orcamentos"); await expect(page.getByTestId("mail-linha").first()).toBeVisible({ timeout: 30_000 }); await expect(page.getByTestId("mail-linha").first()).toContainText("pendente");
    await page.getByTestId("mail-simular").click(); await expect(page.getByTestId("mail-linha").first()).toContainText("simulado", { timeout: 20_000 }); await expect(page.getByTestId("orc-email")).not.toContainText("enviado:");
    const enviados = (await rows(`select count(*)::int n from public.chat_notify_outbox where created_at >= '${startedAt}' and status = 'enviado'`))[0].n as number; expect(enviados).toBe(0);
    await shot3(page, "desktop-2-email-simulado", false);
    // remover: some da lista (histórico preservado)
    await page.getByTestId("esc-linha").filter({ hasText: "R$ 1,00" }).first().getByRole("button", { name: "Remover" }).click(); await expect(page.getByTestId("esc-vazio")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("mail-ligar").click(); await expect(page.getByTestId("mail-ligar")).not.toBeChecked();
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("02.6.4 · Dados oficiais da Meta: sem dados reais no Dev, simulação identificada, comparação, divergências e tolerância", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    const errs = collectErrors(page); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos?aba=conciliacao"); await page.getByTestId("conc-meta").click(); await expect(page.getByTestId("meta-oficial")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("meta-permissao")).toContainText("não altera permissões"); await expect(page.getByTestId("meta-oficial")).toContainText("não são a fatura");
    await expect(page.getByTestId("meta-vazio")).toContainText("Nenhum dado da Meta neste período");      // Dev não tem credencial do WhatsApp: nada real foi lido, e a tela não inventa números
    await expect(page.getByTestId("meta-kpis")).toHaveCount(0);
    await page.getByText("Tolerância e dados de teste").click();
    // confirmação errada é recusada; certa gera os dados e muda para a visão simulada, com aviso
    await page.getByTestId("meta-sim-confirm").fill("sim"); await page.getByTestId("meta-sim-gerar").click(); await expect(page.getByTestId("meta-oficial")).toContainText("Digite SIMULAR", { timeout: 20_000 }); await expect(page.getByTestId("meta-simulado-aviso")).toHaveCount(0);
    await page.getByTestId("meta-sim-confirm").fill("SIMULAR"); await page.getByTestId("meta-sim-gerar").click();
    await expect(page.getByTestId("meta-simulado-aviso")).toContainText("DADOS SIMULADOS", { timeout: 30_000 }); await expect(page.getByTestId("meta-kpis")).toBeVisible();
    await expect(page.getByTestId("meta-linha").first()).toBeVisible(); await expect(page.getByTestId("meta-oficial")).not.toContainText("NaN");
    const total = await page.getByTestId("meta-linha").count(); expect(total).toBeGreaterThan(0);
    for (const c of ["meta-k-est", "meta-k-web", "meta-k-meta", "meta-k-dif"]) await expect(page.getByTestId(c)).toBeVisible();
    await expect(page.getByTestId("meta-hist").first()).toContainText("simulado");
    // visão real continua vazia: dados simulados nunca se misturam com os reais
    await page.getByTestId("meta-fonte-real").click(); await expect(page.getByTestId("meta-vazio")).toBeVisible(); await expect(page.getByTestId("meta-simulado-aviso")).toHaveCount(0);
    await page.getByTestId("meta-fonte-sim").click(); await expect(page.getByTestId("meta-linha").first()).toBeVisible();
    // "só divergências" nunca mostra linha que esteja dentro da tolerância
    await page.getByTestId("meta-so-div").check(); const filtradas = page.getByTestId("meta-linha"); const n = await filtradas.count(); expect(n).toBeLessThanOrEqual(total);
    for (let i = 0; i < n; i++) expect(["divergente", "sem_meta", "sem_interno"]).toContain(await filtradas.nth(i).getAttribute("data-status"));
    await page.getByTestId("meta-so-div").uncheck();
    // tolerância: salva e volta ao padrão
    await page.getByTestId("meta-tol-pct").fill("0"); await page.getByTestId("meta-tol-abs").fill("0"); await page.getByTestId("meta-tol-salvar").click(); await expect(page.getByTestId("meta-oficial")).toContainText("Tolerância salva", { timeout: 20_000 });
    await page.getByTestId("meta-tol-pct").fill("1"); await page.getByTestId("meta-tol-abs").fill("0,01"); await page.getByTestId("meta-tol-salvar").click();
    await shot4(page, "desktop-1-meta-simulado", true);
    // celular: sem rolagem horizontal da página
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/admin/crm/custos?aba=conciliacao"); await page.getByTestId("conc-meta").click(); await expect(page.getByTestId("meta-oficial")).toBeVisible({ timeout: 30_000 }); await page.getByTestId("meta-fonte-sim").click(); await expect(page.getByTestId("meta-linha").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await shot4(page, "390-1-meta-simulado", false); await page.setViewportSize({ width: 1440, height: 900 });
    // limpar: só os simulados
    await page.goto("/admin/crm/custos?aba=conciliacao"); await page.getByTestId("conc-meta").click(); await expect(page.getByTestId("meta-oficial")).toBeVisible({ timeout: 30_000 }); await page.getByText("Tolerância e dados de teste").click();
    await page.getByTestId("meta-limpar-confirm").fill("LIMPAR"); await page.getByTestId("meta-sim-limpar").click(); await expect(page.getByTestId("meta-oficial")).toContainText("linhas simuladas removidas", { timeout: 20_000 });
    await page.getByTestId("meta-fonte-sim").click(); await expect(page.getByTestId("meta-vazio")).toContainText("Nenhum dado simulado");
    expect(errs, errs.join("\n")).toEqual([]);
  });

  test("Celular (375 px): visão geral, atendentes, orçamento e compositor sem rolagem lateral", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa do Dev");
    await page.setViewportSize({ width: 375, height: 812 }); await loginAs(context, QA.manager);
    await page.goto("/admin/crm/custos"); await expect(page.getByTestId("custos-budget")).toBeVisible({ timeout: 40_000 }); await expect(page.getByText("Custo por dia")).toBeVisible();
    await noOverflow(page); await shot(page, "mobile-1-visao-geral");
    await page.goto("/admin/crm/custos?aba=atendimento"); await expect(page.getByTestId("custos-attendant-row").first()).toBeVisible({ timeout: 30_000 }); await noOverflow(page); await shot(page, "mobile-2-atendentes");
    await page.goto("/admin/crm/custos?aba=orcamento"); await expect(page.getByTestId("orc-valor")).toBeVisible({ timeout: 30_000 }); await noOverflow(page); await shot(page, "mobile-3-orcamento");
    await page.goto("/admin/crm/custos?aba=tarifas"); await expect(page.getByTestId("tarifa-row").first()).toBeVisible({ timeout: 30_000 }); await noOverflow(page); await shot(page, "mobile-4-tarifas");
    await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("chat-cost-notice")).toBeVisible({ timeout: 40_000 }); await shot(page, "mobile-5-compositor", false);
  });
});
