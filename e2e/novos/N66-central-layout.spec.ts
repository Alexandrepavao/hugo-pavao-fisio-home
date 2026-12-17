// HP Chat · Sprint 02.1 — Central de Atendimento: layout de altura total sem rolagem da página, menu lateral recolhido na primeira vez (preferência individual),
// prévia honesta da última mensagem, rascunho por conversa, Enter/Shift+Enter, nota interna distinta, ficha com seções que recolhem e que pode ser ocultada, e celular.
// Dados próprios (runId), removidos no fim. Nada é enviado: só leitura/registro interno no Dev.
import { expect, test, type Page } from "@playwright/test";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1366, height: 768 } });

test.describe.serial("@novos Central de Atendimento — layout (Sprint 02.1)", () => {
  test.setTimeout(180_000);
  const nameA = `Ana Layout ${runId}`; const nameB = `Bruno Layout ${runId}`; const nameC = `Carla Layout ${runId}`;
  let convA = ""; let convB = ""; let convC = ""; let comId = "";
  const ids = () => `select id from public.people where full_name in ('${nameA}', '${nameB}', '${nameC}')`;
  const clean = async () => {
    await devSql(`set session_replication_role = replica; delete from public.crm_messages where conversation_id in (select id from public.crm_conversations where person_id in (${ids()}))`).catch(() => null);
    await devSql(`delete from public.crm_tasks where person_id in (${ids()})`);
    await devSql(`delete from public.crm_conversations where person_id in (${ids()})`);
    await devSql(`delete from public.opportunities where person_id in (${ids()})`);
    await devSql(`delete from public.person_contacts where person_id in (${ids()})`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (${ids()})`).catch(() => null);
    await devSql(`delete from public.people where full_name in ('${nameA}', '${nameB}', '${nameC}')`).catch(() => null);
  };
  const noPageScroll = (page: Page) => page.evaluate(() => ({ x: document.documentElement.scrollWidth > window.innerWidth, y: document.documentElement.scrollHeight > window.innerHeight + 1, body: document.body.scrollHeight > window.innerHeight + 1 }));
  const msg = (conv: string, dir: string, body: string, delivery: string, status: string | null, agoMin: number, author: string | null) =>
    `insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, message_type, author_user_id, created_at) select c.org_id, c.unit_id, c.id, '${dir}', '${body}', '${delivery}', ${delivery === "whatsapp_cloud" ? "'whatsapp_cloud'" : "null"}, ${status ? `'${status}'` : "null"}, 'text', ${author ? `'${author}'` : "null"}, now() - interval '${agoMin} minutes' from public.crm_conversations c where c.id = '${conv}'`;

  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  test("fixtures: três conversas do comercial QA (envio pela API, WhatsApp aberto manualmente e uma só recebida)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    await clean();
    const mgr = await signIn(QA.manager); const g = api(mgr); const com = await signIn(QA.comercial); comId = com.user.id;
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id; const pat = (await g.get("pipelines?select=id&kind=eq.patients&active=eq.true&limit=1")).body[0].id;
    const conv: string[] = [];
    for (const [i, n] of [nameA, nameB, nameC].entries()) {
      const p = await g.rpc("create_person", { p_full_name: n, p_unit_id: unitId, p_kinds: ["lead"], p_email: `layout.${i}.${runId.toLowerCase()}@example.com`, p_phone: `(11) 9${String(80000000 + Math.floor(Math.random() * 9e6) + i)}`.replace(/(\d{5})(\d{4})$/, "$1-$2"), p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200);
      const o = await g.rpc("crm_create_opportunity", { p_person_id: p.body.id, p_pipeline_id: pat, p_unit_id: unitId, p_title: `Layout ${n}`, p_value_cents: 0, p_owner: comId, p_source: "Instagram", p_campaign: null }); expect(o.status, JSON.stringify(o.body)).toBe(200);
      const c = await api(com).rpc("crm_conversation_open", { p_person: p.body.id, p_opportunity: o.body, p_channel: "whatsapp" }); expect(c.status, JSON.stringify(c.body)).toBe(200); conv.push(c.body);
    }
    [convA, convB, convC] = conv;
    // A: contato escreveu e a equipe respondeu pela API (prévia = "Você:" + tique); B: último registro foi o WhatsApp aberto manualmente; C: só mensagem recebida (não lida)
    await devSql(msg(convA, "inbound", "Oi, tenho dúvida sobre a avaliação", "whatsapp_cloud", "received", 90, null));
    await devSql(msg(convA, "outbound", "Claro, posso ajudar com a avaliação", "whatsapp_cloud", "delivered", 80, comId));
    await devSql(msg(convA, "note", "Paciente prefere manhã", "registered", null, 70, comId));
    await devSql(msg(convB, "outbound", "Mensagem aberta no WhatsApp", "whatsapp_opened", null, 60, comId));
    await devSql(msg(convC, "inbound", "Bom dia, vocês atendem sábado?", "whatsapp_cloud", "received", 20, null));
    await devSql(`update public.crm_conversations set last_message_at = now() - interval '70 minutes', last_message_preview = 'Paciente prefere manhã', last_message_direction = 'note' where id = '${convA}'`);
    await devSql(`update public.crm_conversations set last_message_at = now() - interval '60 minutes', last_message_preview = 'Mensagem aberta no WhatsApp', last_message_direction = 'outbound' where id = '${convB}'`);
    await devSql(`update public.crm_conversations set last_message_at = now() - interval '20 minutes', last_inbound_at = now() - interval '20 minutes', last_customer_message_at = now() - interval '20 minutes', last_message_preview = 'Bom dia, vocês atendem sábado?', last_message_direction = 'inbound' where id = '${convC}'`);
  });

  test("Desktop 1366×768: menu lateral recolhido na 1ª vez, sem rolagem da página, ficha aberta e prévia honesta", async ({ page, context }) => {
    await loginAs(context, QA.comercial); const errors = collectErrors(page);
    await page.goto("/admin/crm/conversas"); await expect(page.getByTestId("conv-item").first()).toBeVisible({ timeout: 40_000 });
    await expect(page.locator(".hp-shell")).toHaveAttribute("data-collapsed", "true");                                   // primeira vez: recolhido
    expect(await noPageScroll(page)).toEqual({ x: false, y: false, body: false });
    await page.getByTestId("conv-scope-all").click();
    const itemA = page.getByTestId("conv-item").filter({ hasText: nameA }); const itemB = page.getByTestId("conv-item").filter({ hasText: nameB }); const itemC = page.getByTestId("conv-item").filter({ hasText: nameC });
    await expect(itemB).toContainText("WhatsApp aberto:");                                                               // só o envio MANUAL usa este rótulo
    await expect(itemB).not.toContainText("Você:");
    await expect(itemA).toContainText("Nota interna: Paciente prefere manhã");                                           // a última coisa na conversa foi a nota: aparece como nota, sem tique
    await expect(itemC).toHaveAttribute("data-unread", "1"); await expect(itemC.getByLabel(/não lida/)).toBeVisible();
    await itemA.click(); await expect(page.getByTestId("conv-title")).toHaveText(nameA); await expect(page.getByTestId("lead-panel")).toBeVisible();
    await expect(page.getByTestId("msg-outbound").filter({ hasText: "Claro, posso ajudar" }).getByRole("img", { name: "Entregue" })).toBeVisible();   // estado real no balão
    expect(await noPageScroll(page)).toEqual({ x: false, y: false, body: false });
    const a = await itemA.boundingBox(); const b = await page.getByTestId("conv-title").boundingBox(); const c = await page.getByTestId("lead-panel").boundingBox();
    expect(a!.x).toBeLessThan(b!.x); expect(b!.x).toBeLessThan(c!.x);
    const cb = await page.getByTestId("conv-composer").boundingBox(); expect(cb!.y + cb!.height).toBeLessThanOrEqual(769);                                          // compositor sempre à vista
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Nota interna é visualmente distinta; Enter envia e Shift+Enter quebra linha; rascunho fica por conversa", async ({ page, context }) => {
    await loginAs(context, QA.comercial); const errors = collectErrors(page);
    await page.goto(`/admin/crm/conversas?c=${convA}`); await expect(page.getByTestId("conv-title")).toHaveText(nameA, { timeout: 40_000 });
    const note = page.getByTestId("msg-note").filter({ hasText: "Paciente prefere manhã" }); await expect(note).toContainText("Nota interna"); await expect(note).toContainText("só a equipe vê");
    const bg = async (l: ReturnType<Page["locator"]>) => l.evaluate((el) => getComputedStyle(el).backgroundColor + "|" + getComputedStyle(el).borderTopStyle);
    expect(await bg(note)).not.toBe(await bg(page.getByTestId("msg-outbound").first()));                                                // nota ≠ mensagem
    const ta = page.getByTestId("conv-text");
    await ta.fill(""); await ta.pressSequentially("linha 1"); await page.keyboard.press("Shift+Enter"); await ta.pressSequentially("linha 2"); await expect(ta).toHaveValue("linha 1\nlinha 2");   // Shift+Enter = nova linha
    // rascunho: sai para outra conversa e volta, o texto continua lá (nada foi enviado)
    await page.getByTestId("conv-scope-all").click(); await page.getByTestId("conv-item").filter({ hasText: nameC }).click(); await expect(page.getByTestId("conv-title")).toHaveText(nameC);
    await expect(page.getByTestId("conv-text")).toHaveValue("");
    await page.getByTestId("conv-item").filter({ hasText: nameA }).click(); await expect(page.getByTestId("conv-title")).toHaveText(nameA); await expect(page.getByTestId("conv-text")).toHaveValue("linha 1\nlinha 2");
    expect((await devSql(`select count(*)::int n from public.crm_messages where conversation_id = '${convA}' and body like 'linha 1%'`) as { n: number }[])[0].n).toBe(0);
    // Enter na nota interna salva (e o campo limpa)
    await page.getByTestId("mode-note").click(); const txt = `Nota por Enter ${runId}`; await page.getByTestId("conv-text").fill(txt); await page.getByTestId("conv-text").press("Enter");
    await expect(page.getByTestId("msg-note").filter({ hasText: txt })).toBeVisible({ timeout: 20_000 }); await expect(page.getByTestId("conv-text")).toHaveValue("");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Ficha: seções recolhem (e a escolha fica salva), a ficha inteira pode ser ocultada e reaberta", async ({ page, context }) => {
    await loginAs(context, QA.comercial); const errors = collectErrors(page);
    await page.goto(`/admin/crm/conversas?c=${convA}`); await expect(page.getByTestId("lead-panel")).toBeVisible({ timeout: 40_000 });
    const funil = page.getByTestId("lead-opp"); await expect(funil.locator("> button")).toHaveAttribute("aria-expanded", "true"); await expect(page.locator("#ld-stage")).toBeVisible();   // Funil aberto por padrão
    const form = page.getByTestId("lead-form"); await expect(form.locator("> button")).toHaveAttribute("aria-expanded", "false");                                                            // Formulário fechado por padrão
    await funil.locator("> button").click(); await expect(page.locator("#ld-stage")).toHaveCount(0); await form.locator("> button").click(); await expect(form.locator("> button")).toHaveAttribute("aria-expanded", "true");
    await page.reload(); await expect(page.getByTestId("lead-panel")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("lead-opp").locator("> button")).toHaveAttribute("aria-expanded", "false"); await expect(page.getByTestId("lead-form").locator("> button")).toHaveAttribute("aria-expanded", "true");   // preferência salva
    await page.getByTestId("lead-panel-close").click(); await expect(page.getByTestId("lead-panel")).toHaveCount(0);
    const mid = await page.getByTestId("conv-title").boundingBox(); expect(mid!.x).toBeLessThan(900);                    // a conversa ocupa o espaço liberado
    await page.reload(); await expect(page.getByTestId("conv-title")).toHaveText(nameA, { timeout: 40_000 }); await expect(page.getByTestId("lead-panel")).toHaveCount(0);   // ocultar também fica salvo
    await page.getByTestId("conv-panel-toggle").click(); await expect(page.getByTestId("lead-panel")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Menu lateral: recolhido ao abrir Conversas, pode expandir (preferência salva) e volta ao normal fora das Conversas", async ({ page, context }) => {
    await loginAs(context, QA.comercial); const errors = collectErrors(page);
    await page.goto("/admin/crm/oportunidades"); await page.getByRole("region", { name: "Quadro do funil" }).waitFor({ timeout: 40_000 });
    const normal = await page.locator(".hp-shell").getAttribute("data-collapsed");                                       // estado do Hub fora das Conversas (padrão do usuário)
    await page.goto("/admin/crm/conversas"); await expect(page.getByTestId("conv-list")).toBeVisible({ timeout: 40_000 });
    await expect(page.locator(".hp-shell")).toHaveAttribute("data-collapsed", "true");
    await page.getByTestId("sidebar-toggle").click(); await expect(page.locator(".hp-shell")).toHaveAttribute("data-collapsed", "false");   // pessoa expande
    await page.reload(); await expect(page.getByTestId("conv-list")).toBeVisible({ timeout: 40_000 }); await expect(page.locator(".hp-shell")).toHaveAttribute("data-collapsed", "false");   // e a preferência fica
    await page.goto("/admin/crm/oportunidades"); await page.getByRole("region", { name: "Quadro do funil" }).waitFor({ timeout: 40_000 });
    await expect(page.locator(".hp-shell")).toHaveAttribute("data-collapsed", normal ?? "false");                       // fora das Conversas, o Hub volta ao comportamento normal
    await page.getByTestId("sidebar-toggle").click(); await page.getByTestId("sidebar-toggle").click();                  // mexer no menu comum não altera a preferência das Conversas
    await page.goto("/admin/crm/conversas"); await expect(page.getByTestId("conv-list")).toBeVisible({ timeout: 40_000 }); await expect(page.locator(".hp-shell")).toHaveAttribute("data-collapsed", "false");
    await page.getByTestId("sidebar-toggle").click();                                                                    // devolve ao padrão recolhido
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Telas 1920×1080 e celular 390: sem rolagem da página nem lateral", async ({ browser }) => {
    for (const vp of [{ width: 1920, height: 1080, mobile: false }, { width: 390, height: 844, mobile: true }]) {
      const ctx = await browser.newContext({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1 });
      await loginAs(ctx, QA.comercial); const page = await ctx.newPage(); const errors = collectErrors(page);
      await page.goto("/admin/crm/conversas"); await page.getByTestId("conv-scope-all").click(); const item = page.getByTestId("conv-item").filter({ hasText: nameA }); await expect(item).toBeVisible({ timeout: 40_000 });
      expect(await noPageScroll(page), `${vp.width}: lista`).toEqual({ x: false, y: false, body: false });
      await item.click(); await expect(page.getByTestId("conv-title")).toHaveText(nameA);
      expect(await noPageScroll(page), `${vp.width}: conversa`).toEqual({ x: false, y: false, body: false });
      const cb = await page.getByTestId("conv-composer").boundingBox(); expect(cb!.y + cb!.height).toBeLessThanOrEqual(vp.height + 1);
      if (vp.mobile) {
        await expect(page.getByTestId("conv-list")).toBeHidden(); await page.getByTestId("conv-text").fill("rascunho no celular"); await page.getByTestId("conv-back").click(); await expect(page.getByTestId("conv-list")).toBeVisible();
        await item.click(); await expect(page.getByTestId("conv-text")).toHaveValue("rascunho no celular");               // rascunho sobrevive ao voltar para a lista
      } else await expect(page.getByTestId("lead-panel")).toBeVisible();
      expect(errors, errors.join("\n")).toEqual([]); await ctx.close();
    }
  });
});
