// Estabilização — fluxo completo Oportunidade → Conversa → Ficha → Tarefa (origem do R21): abre a conversa CERTA (pessoa e oportunidade), a ficha abre por padrão (Sprint 02.1),
// a tarefa criada na ficha fica vinculada ao contato e à oportunidade, a tarefa criada em OUTRO lugar aparece sem recarregar (tempo real, migration 276), as preferências (ficha oculta, seção Tarefas recolhida) ficam salvas
// e tudo funciona no celular (a ficha vira uma folha). Dados próprios (runId), removidos no fim. Nada é enviado.
import { expect, test, type Page } from "@playwright/test";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1366, height: 768 } });

test.describe.serial("@novos Oportunidade → conversa → ficha → tarefa (R21 investigado)", () => {
  test.setTimeout(180_000);
  const nome = `Pessoa Ficha ${runId}`; const tarefaUi = `Retornar contato UI ${runId}`; const tarefaRt = `Tarefa criada fora ${runId}`; const tarefaMob = `Tarefa celular ${runId}`;
  let personId = ""; let oppId = ""; let convId = ""; let comId = "";
  const clean = async () => {
    await devSql(`delete from public.crm_tasks where person_id in (select id from public.people where full_name = '${nome}')`);
    await devSql(`delete from public.crm_conversations where person_id in (select id from public.people where full_name = '${nome}')`);
    await devSql(`delete from public.opportunities where person_id in (select id from public.people where full_name = '${nome}')`);
    await devSql(`delete from public.person_contacts where person_id in (select id from public.people where full_name = '${nome}')`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (select id from public.people where full_name = '${nome}')`).catch(() => null);
    await devSql(`delete from public.people where full_name = '${nome}'`).catch(() => null);
  };
  const abrirConversa = async (page: Page) => {
    await page.goto("/admin/crm/oportunidades"); await page.getByRole("region", { name: "Quadro do funil" }).waitFor({ timeout: 40_000 });
    await page.getByPlaceholder("Pessoa ou título").fill(nome); const card = page.getByRole("button", { name: new RegExp(`^${nome}, `) }); await expect(card).toHaveCount(1, { timeout: 30_000 }); await card.click();
    await page.getByTestId("opp-open-conversation").click(); await expect(page).toHaveURL(/\/admin\/crm\/conversas\?c=/, { timeout: 30_000 });
    return new URL(page.url()).searchParams.get("c")!;
  };
  const novaTarefaFora = (titulo: string) => devSql(`insert into public.crm_tasks (org_id, unit_id, opportunity_id, person_id, assignee_user_id, title, due_at, kind) select o.org_id, o.unit_id, o.id, o.person_id, o.owner_user_id, '${titulo}', now() + interval '1 day', 'follow_up' from public.opportunities o where o.id = '${oppId}'`);

  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  test("fixtures: pessoa, oportunidade do comercial QA (sem conversa aberta ainda)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN || !process.env.HP_QA_PASSWORD, "precisa de SUPABASE_ACCESS_TOKEN e HP_QA_PASSWORD");
    await clean();
    const mgr = await signIn(QA.manager); const g = api(mgr); const com = await signIn(QA.comercial); comId = com.user.id;
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id; const pat = (await g.get("pipelines?select=id&kind=eq.patients&active=eq.true&limit=1")).body[0].id;
    const p = await g.rpc("create_person", { p_full_name: nome, p_unit_id: unitId, p_kinds: ["lead"], p_email: `ficha.${runId.toLowerCase()}@example.com`, p_phone: "(11) 98765-4321", p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200); personId = p.body.id;
    const o = await g.rpc("crm_create_opportunity", { p_person_id: personId, p_pipeline_id: pat, p_unit_id: unitId, p_title: `Ficha ${nome}`, p_value_cents: 0, p_owner: comId, p_source: "Instagram", p_campaign: null }); expect(o.status, JSON.stringify(o.body)).toBe(200); oppId = o.body;
  });

  test("desktop: abre a conversa certa, a ficha vem aberta, a tarefa criada na ficha fica ligada ao contato e à oportunidade", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN || !process.env.HP_QA_PASSWORD, "precisa de SUPABASE_ACCESS_TOKEN e HP_QA_PASSWORD");
    const errors = collectErrors(page); await loginAs(context, QA.comercial);
    convId = await abrirConversa(page);
    await expect(page.getByTestId("conv-title")).toHaveText(nome, { timeout: 30_000 });
    const c = await devSql(`select person_id, opportunity_id from public.crm_conversations where id = '${convId}'`) as { person_id: string; opportunity_id: string }[]; expect(c).toEqual([{ person_id: personId, opportunity_id: oppId }]);
    await expect(page.getByTestId("lead-panel")).toBeVisible({ timeout: 30_000 });                                     // ficha aberta por padrão
    await expect(page.getByTestId("lead-tasks")).toContainText("Nenhuma tarefa pendente");
    await page.getByTestId("lead-task-new").click(); await page.locator("#ld-task-title").fill(tarefaUi); await page.getByRole("button", { name: "Criar tarefa" }).click();
    await expect(page.getByTestId("lead-tasks")).toContainText(tarefaUi, { timeout: 20_000 });
    const t = await devSql(`select person_id, opportunity_id, kind from public.crm_tasks where title = '${tarefaUi}'`) as { person_id: string; opportunity_id: string; kind: string }[];
    expect(t).toEqual([{ person_id: personId, opportunity_id: oppId, kind: "follow_up" }]);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("tempo real: tarefa criada em outro lugar aparece na ficha aberta sem recarregar; concluída some", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN || !process.env.HP_QA_PASSWORD, "precisa de SUPABASE_ACCESS_TOKEN e HP_QA_PASSWORD");
    const errors = collectErrors(page); await loginAs(context, QA.comercial);
    await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("lead-panel")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("lead-tasks")).toContainText(tarefaUi); await expect(page.getByTestId("lead-tasks")).not.toContainText(tarefaRt);
    await page.waitForTimeout(2500);                                                                                   // dá tempo de o canal do Realtime conectar
    await novaTarefaFora(tarefaRt);
    await expect(page.getByTestId("lead-tasks")).toContainText(tarefaRt, { timeout: 20_000 });                         // sem reload
    await devSql(`update public.crm_tasks set done_at = now() where title = '${tarefaRt}'`);
    await expect(page.getByTestId("lead-tasks")).not.toContainText(tarefaRt, { timeout: 20_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("preferências: ficha oculta e seção Tarefas recolhida continuam assim depois de recarregar; reabrir mostra a tarefa", async ({ page, context }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN || !process.env.HP_QA_PASSWORD, "precisa de SUPABASE_ACCESS_TOKEN e HP_QA_PASSWORD");
    const errors = collectErrors(page); await loginAs(context, QA.comercial);
    await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("lead-panel")).toBeVisible({ timeout: 40_000 });
    const sec = page.getByTestId("lead-tasks").locator("> button"); await expect(sec).toHaveAttribute("aria-expanded", "true");
    await sec.click(); await expect(sec).toHaveAttribute("aria-expanded", "false"); await expect(page.getByText(tarefaUi)).toHaveCount(0);                // seção recolhida: a tarefa não aparece
    await page.reload(); await expect(page.getByTestId("lead-panel")).toBeVisible({ timeout: 40_000 }); await expect(page.getByTestId("lead-tasks").locator("> button")).toHaveAttribute("aria-expanded", "false");   // preferência salva
    await page.getByTestId("lead-tasks").locator("> button").click(); await expect(page.getByTestId("lead-tasks")).toContainText(tarefaUi);
    await page.getByTestId("lead-panel-close").click(); await expect(page.getByTestId("lead-panel")).toHaveCount(0); await expect(page.getByText(tarefaUi)).toHaveCount(0);   // ficha oculta
    await page.reload(); await expect(page.getByTestId("conv-title")).toHaveText(nome, { timeout: 40_000 }); await expect(page.getByTestId("lead-panel")).toHaveCount(0);            // ocultar também fica salvo
    await page.getByTestId("conv-panel-toggle").click(); await expect(page.getByTestId("lead-panel")).toBeVisible(); await expect(page.getByTestId("lead-tasks")).toContainText(tarefaUi);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("celular 390: abrir a conversa pela oportunidade, a ficha vira folha e mostra a tarefa; tarefa nova aparece sem recarregar", async ({ browser }) => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN || !process.env.HP_QA_PASSWORD, "precisa de SUPABASE_ACCESS_TOKEN e HP_QA_PASSWORD");
    const ctx = await browser.newContext({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await loginAs(ctx, QA.comercial); const page = await ctx.newPage(); const errors = collectErrors(page);
    const id = await abrirConversa(page); expect(id).toBe(convId);
    await expect(page.getByTestId("conv-title")).toHaveText(nome, { timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);        // sem rolagem lateral
    await page.getByTestId("conv-panel-toggle").click(); const folha = page.getByRole("dialog"); await expect(folha).toBeVisible({ timeout: 20_000 });
    await expect(folha.getByTestId("lead-tasks")).toContainText(tarefaUi);
    await page.waitForTimeout(2500); await novaTarefaFora(tarefaMob);
    await expect(folha.getByTestId("lead-tasks")).toContainText(tarefaMob, { timeout: 20_000 });
    expect(errors, errors.join("\n")).toEqual([]); await ctx.close();
  });
});
