// HP Chat · Sprint 02.2 — Gestão de atendimento: assumir (com controle de concorrência), responder só quem atende (gestor assume antes), conversa na fila é assumida por quem responde,
// devolver à fila, histórico de responsáveis. Dados próprios (runId), removidos no fim. wa.me é interceptado: nenhuma mensagem real sai.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });

test.describe.serial("@novos Gestão de atendimento (Sprint 02.2)", () => {
  test.setTimeout(180_000);
  const nameA = `Ana Atend ${runId}`; const nameB = `Bia Atend ${runId}`; const nameC = `Caio Atend ${runId}`;
  let acctPh = ""; let convA = ""; let convB = ""; let convC = ""; let comId = ""; let mgrId = ""; let gesId = "";
  const ids = () => `select id from public.people where full_name in ('${nameA}', '${nameB}', '${nameC}')`;
  const clean = async () => {
    await devSql(`set session_replication_role = replica; delete from public.crm_messages where conversation_id in (select id from public.crm_conversations where person_id in (${ids()}))`).catch(() => null);
    await devSql(`delete from public.crm_tasks where person_id in (${ids()})`);
    await devSql(`delete from public.crm_conversations where person_id in (${ids()})`);
    if (acctPh) await devSql(`delete from public.chat_accounts where phone_number_id = '${acctPh}'`).catch(() => null);
    await devSql(`delete from public.opportunities where person_id in (${ids()})`);
    await devSql(`delete from public.person_contacts where person_id in (${ids()})`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (${ids()})`).catch(() => null);
    await devSql(`delete from public.people where full_name in ('${nameA}', '${nameB}', '${nameC}')`).catch(() => null);
  };
  const owner = async (conv: string) => ((await devSql(`select user_id::text u from public.crm_conversation_participants where conversation_id = '${conv}' and role = 'owner'`)) as { u: string }[])[0]?.u ?? null;
  const events = async (conv: string) => ((await devSql(`select kind from public.crm_conversation_events where conversation_id = '${conv}' order by created_at`)) as { kind: string }[]).map((r) => r.kind);
  const shot = async (page: Page, name: string) => { mkdirSync("docs/hp-chat-sprint-02/img-02-2", { recursive: true }); await page.screenshot({ path: `docs/hp-chat-sprint-02/img-02-2/${name}.png` }); };
  const intercept = (page: Page) => page.context().route("https://wa.me/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "ok" }));

  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  test("fixtures: A com o comercial, B e C na fila", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    await clean();
    const mgr = await signIn(QA.manager); const g = api(mgr); const com = await signIn(QA.comercial); comId = com.user.id; mgrId = mgr.user.id; gesId = (await signIn(QA.gestorUnidade)).user.id;
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id; const pat = (await g.get("pipelines?select=id&kind=eq.patients&active=eq.true&limit=1")).body[0].id;
    const conv: string[] = [];
    for (const [i, n] of [nameA, nameB, nameC].entries()) {
      const p = await g.rpc("create_person", { p_full_name: n, p_unit_id: unitId, p_kinds: ["lead"], p_email: `atend.${i}.${runId.toLowerCase()}@example.com`, p_phone: `(11) 9${String(70000000 + Math.floor(Math.random() * 9e6) + i)}`.replace(/(\d{5})(\d{4})$/, "$1-$2"), p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200);
      const o = await g.rpc("crm_create_opportunity", { p_person_id: p.body.id, p_pipeline_id: pat, p_unit_id: unitId, p_title: `Atend ${n}`, p_value_cents: 0, p_owner: comId, p_source: "Instagram", p_campaign: null }); expect(o.status, JSON.stringify(o.body)).toBe(200);
      const c = await api(com).rpc("crm_conversation_open", { p_person: p.body.id, p_opportunity: o.body, p_channel: "whatsapp" }); expect(c.status, JSON.stringify(c.body)).toBe(200); conv.push(c.body);
    }
    [convA, convB, convC] = conv;
    const rel = await api(com).rpc("crm_conversation_release", { p_conversation: convB }); expect(rel.status, JSON.stringify(rel.body)).toBeLessThan(300);   // B e C voltam para a fila
    const rel2 = await api(com).rpc("crm_conversation_release", { p_conversation: convC }); expect(rel2.status).toBeLessThan(300);
    expect(await owner(convB)).toBeNull(); expect(await owner(convA)).toBe(comId);
  });

  test("Gestor não responde conversa de outro atendente: precisa assumir; nota interna segue livre; assumir registra no histórico", async ({ page, context }) => {
    await loginAs(context, QA.gestorUnidade); const errors = collectErrors(page);
    await page.goto(`/admin/crm/conversas?c=${convA}`); await expect(page.getByTestId("conv-title")).toHaveText(nameA, { timeout: 40_000 });
    const bar = page.getByTestId("conv-assume-bar"); await expect(bar).toContainText("Esta conversa está com"); await expect(page.getByTestId("conv-text")).toHaveCount(0);
    await shot(page, "gestor-precisa-assumir");
    await expect(page.getByTestId("conv-send")).toHaveCount(0); await expect(page.getByTestId("chat-send-text")).toHaveCount(0);
    // o servidor também recusa (chamada direta, sem passar pela tela)
    const ges = await signIn(QA.gestorUnidade); const direct = await api(ges).rpc("crm_conversation_post", { p_conversation: convA, p_direction: "outbound", p_body: "furando a regra", p_whatsapp_opened: true });
    expect(direct.status).toBeGreaterThanOrEqual(400); expect(JSON.stringify(direct.body)).toContain("assuma a conversa");
    expect(((await devSql(`select count(*)::int n from public.crm_messages where conversation_id = '${convA}' and body = 'furando a regra'`)) as { n: number }[])[0].n).toBe(0);
    // nota interna sem assumir
    await bar.getByRole("button", { name: "Escrever nota interna" }).click(); const note = `Nota do gestor ${runId}`; await page.getByTestId("conv-text").fill(note); await page.getByTestId("conv-send").click();
    await expect(page.getByTestId("msg-note").filter({ hasText: note })).toBeVisible({ timeout: 20_000 }); expect(await owner(convA)).toBe(comId);
    // assumir
    await page.getByTestId("mode-outbound").click(); await expect(bar).toBeVisible();
    await page.getByTestId("conv-assume").click(); await expect(page.getByText("Você assumiu a conversa.")).toBeVisible({ timeout: 20_000 });
    expect(await owner(convA)).toBe(gesId); await expect(page.getByTestId("conv-assume-bar")).toHaveCount(0); await expect(page.getByTestId("conv-text")).toBeVisible();
    await expect(page.getByTestId("conv-team")).toContainText("Você");
    expect(await events(convA)).toContain("assumed");
    await page.getByTestId("conv-team").click(); const hist = page.getByRole("dialog").getByTestId("conv-history"); await expect(hist.getByTestId("conv-history-item").first()).toContainText("Assumiu", { timeout: 20_000 });
    await expect(page.getByRole("dialog").getByTestId("conv-release")).toBeVisible();
    await shot(page, "equipe-e-historico");
    await page.keyboard.press("Escape");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Tela desatualizada: se outro gestor assumiu antes, o servidor recusa e a tela avisa (sem sobrescrever)", async ({ page, context }) => {
    await loginAs(context, QA.manager); const errors = collectErrors(page);
    await page.routeWebSocket(/realtime/, (ws) => { void ws.close(); });   // sem tempo real a tela fica desatualizada (a Sprint 02.3 a atualiza sozinha); o servidor continua sendo quem decide
    await page.goto(`/admin/crm/conversas?c=${convA}`); await expect(page.getByTestId("conv-assume-bar")).toContainText("Esta conversa está com", { timeout: 40_000 });   // a tela do gestor 1 mostra o responsável atual (gestor de unidade)
    // enquanto a tela está aberta, o comercial assume de volta pela API (o responsável muda por trás)
    const ges = await signIn(QA.gestorUnidade); const com = await signIn(QA.comercial);
    const back = await api(ges).rpc("crm_conversation_transfer", { p_conversation: convA, p_to: comId, p_keep: false }); expect(back.status, JSON.stringify(back.body)).toBeLessThan(300);
    expect(await owner(convA)).toBe(comId);
    await page.getByTestId("conv-assume").click();
    await expect(page.getByText(/A conversa mudou: agora está com/)).toBeVisible({ timeout: 20_000 });
    expect(await owner(convA)).toBe(comId);                                                                              // nada foi sobrescrito
    expect((await api(com).get(`crm_conversation_events?select=kind&conversation_id=eq.${convA}`)).body.length).toBeGreaterThan(0);
    // depois de atualizar, assumir funciona
    await page.getByTestId("conv-assume").click(); await expect(page.getByText("Você assumiu a conversa.")).toBeVisible({ timeout: 20_000 }); expect(await owner(convA)).toBe(mgrId);
    expect(errors.filter((e) => !/403|42501/.test(e)), errors.join("\n")).toEqual([]);
  });

  test("Concorrência no servidor: dois respondem ao mesmo tempo a uma conversa da fila e dois gestores assumem juntos — só um vence", async () => {
    const com = await signIn(QA.comercial); const ges = await signIn(QA.gestorUnidade); const mgr = await signIn(QA.manager);
    expect(await owner(convB)).toBeNull();
    const post = (s: typeof com, who: string) => api(s).rpc("crm_conversation_post", { p_conversation: convB, p_direction: "outbound", p_body: `resposta ${who} ${runId}`, p_whatsapp_opened: true });
    const [a, b] = await Promise.all([post(com, "comercial"), post(ges, "gestor")]);
    expect([a.status, b.status].filter((s) => s < 300)).toHaveLength(1); expect([a.status, b.status].filter((s) => s >= 400)).toHaveLength(1);
    const o = await owner(convB); expect([comId, gesId]).toContain(o);
    expect(((await devSql(`select count(*)::int n from public.crm_conversation_participants where conversation_id = '${convB}'`)) as { n: number }[])[0].n).toBe(1);
    expect((await events(convB)).filter((k) => k === "auto_assumed")).toHaveLength(1);
    // dois gestores assumem a conversa C (fila) no mesmo instante
    expect(await owner(convC)).toBeNull();
    const asm = (s: typeof mgr) => api(s).rpc("crm_conversation_assume", { p_conversation: convC, p_expected_owner: null });
    const [x, y] = await Promise.all([asm(mgr), asm(ges)]);
    const oks = [x, y].filter((r) => r.status < 300 && r.body?.ok === true); expect(oks).toHaveLength(1);
    const lost = [x, y].find((r) => !(r.status < 300 && r.body?.ok === true))!; expect(lost.body?.reason ?? JSON.stringify(lost.body)).toContain("mudou");
    expect([mgrId, gesId]).toContain(await owner(convC));
  });

  test("Conversa da fila: atendente vê “Assumir”, responder assume; devolver para a fila a coloca de volta em “Fila” e fica no histórico", async ({ page, context }) => {
    await loginAs(context, QA.comercial); await intercept(page); const errors = collectErrors(page);
    // C: está com um gestor (do teste anterior); o responsável a devolve para a fila pela API para o comercial ver
    const o = await owner(convC); const who = o === mgrId ? await signIn(QA.manager) : await signIn(QA.gestorUnidade);
    expect((await api(who).rpc("crm_conversation_release", { p_conversation: convC })).status).toBeLessThan(300);
    await page.goto("/admin/crm/conversas"); await page.getByTestId("conv-scope-queue").click();
    const item = page.getByTestId("conv-item").filter({ hasText: nameC }); await expect(item).toBeVisible({ timeout: 40_000 }); await item.click();
    await expect(page.getByTestId("conv-assume")).toBeVisible(); await expect(page.getByTestId("conv-hint")).toContainText("ao responder, você assume a conversa");
    await page.getByTestId("conv-text").fill(`Primeira resposta ${runId}`); const popup = page.waitForEvent("popup"); await page.getByTestId("conv-send").click(); await popup;
    await expect(page.getByTestId("msg-outbound").filter({ hasText: `Primeira resposta ${runId}` })).toBeVisible({ timeout: 20_000 });
    expect(await owner(convC)).toBe(comId); expect(await events(convC)).toContain("auto_assumed");
    await expect(page.getByTestId("conv-assume")).toHaveCount(0);
    // devolver para a fila
    await page.getByTestId("conv-team").click(); await page.getByRole("dialog").getByTestId("conv-release").click(); await expect(page.getByText("Conversa devolvida para a fila.")).toBeVisible({ timeout: 20_000 });
    expect(await owner(convC)).toBeNull(); expect(await events(convC)).toContain("released");
    await page.getByTestId("conv-scope-queue").click(); await expect(page.getByTestId("conv-item").filter({ hasText: nameC })).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("conv-item").filter({ hasText: nameC }).click(); await page.getByTestId("conv-team").click();
    await expect(page.getByRole("dialog").getByTestId("conv-history-item").filter({ hasText: "Devolveu à fila" }).first()).toBeVisible({ timeout: 20_000 });
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Duas respostas simultâneas pelo HP Chat: só uma é preparada para a Meta; a outra é recusada antes de qualquer envio", async () => {
    const com = await signIn(QA.comercial); const ges = await signIn(QA.gestorUnidade);
    const ph = acctPh = `7${String(Date.now()).slice(-14)}`;                       // número de teste (só existe no Dev), removido no fim
    await devSql(`insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) select org_id, unit_id, '${ph}', '8${ph.slice(1)}', 'team' from public.crm_conversations where id = '${convB}'`);
    await devSql(`delete from public.crm_conversation_participants where conversation_id = '${convB}'`);
    await devSql(`update public.crm_conversations set last_customer_message_at = now(), last_inbound_at = now() where id = '${convB}'`);
    const before = ((await devSql(`select count(*)::int n from public.crm_messages where conversation_id = '${convB}' and direction = 'outbound' and delivery = 'whatsapp_cloud'`)) as { n: number }[])[0].n;
    const prep = (s: typeof com, t: string) => api(s).rpc("chat_send_prepare", { p_conversation: convB, p_request: crypto.randomUUID(), p_kind: "text", p_text: t, p_template: null, p_vars: [] });
    const [a, b] = await Promise.all([prep(com, `simultânea comercial ${runId}`), prep(ges, `simultânea gestor ${runId}`)]);
    const okOnes = [a, b].filter((r) => r.status < 300 && r.body?.ok === true); const refused = [a, b].filter((r) => !(r.status < 300 && r.body?.ok === true));
    expect(okOnes, JSON.stringify([a.body, b.body])).toHaveLength(1); expect(refused).toHaveLength(1);
    expect(JSON.stringify(refused[0].body)).toContain("assuma a conversa");
    const after = ((await devSql(`select count(*)::int n from public.crm_messages where conversation_id = '${convB}' and direction = 'outbound' and delivery = 'whatsapp_cloud'`)) as { n: number }[])[0].n;
    expect(after - before).toBe(1);                                                // só 1 mensagem entra na fila de envio (a função hp-chat só chama a Meta para o que foi preparado)
    expect([comId, gesId]).toContain(await owner(convB));
    expect((await events(convB)).filter((k) => k === "auto_assumed").length).toBeGreaterThanOrEqual(1);
  });

  test("Contato escreve em conversa encerrada: reabre, volta para a fila e o histórico fica", async () => {
    const mgr = await signIn(QA.manager);
    await devSql(`update public.crm_conversations set last_customer_message_at = now() where id = '${convB}'`);
    const msgsBefore = ((await devSql(`select count(*)::int n from public.crm_messages where conversation_id = '${convB}' and direction <> 'system'`)) as { n: number }[])[0].n;
    const prevOwner = await owner(convB); expect(prevOwner).not.toBeNull();
    const who = prevOwner === comId ? await signIn(QA.comercial) : await signIn(QA.gestorUnidade);
    expect((await api(who).rpc("crm_conversation_set_status", { p_conversation: convB, p_status: "resolved" })).status).toBeLessThan(300);
    expect(((await devSql(`select status from public.crm_conversations where id = '${convB}'`)) as { status: string }[])[0].status).toBe("resolved");
    // o contato escreve (mesmo caminho do webhook: INSERT da mensagem e depois a atualização da conversa)
    await devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type) select org_id, unit_id, id, 'inbound', 'voltei ${runId}', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N67E2E.${runId}', 'received', 'text' from public.crm_conversations where id = '${convB}'`);
    await devSql(`update public.crm_conversations set last_inbound_at = clock_timestamp(), status = case when status = 'resolved' then 'open' else status end where id = '${convB}'`);
    expect(((await devSql(`select status from public.crm_conversations where id = '${convB}'`)) as { status: string }[])[0].status).toBe("open");
    expect(await owner(convB)).toBeNull();
    const msgsAfter = ((await devSql(`select count(*)::int n from public.crm_messages where conversation_id = '${convB}' and direction <> 'system'`)) as { n: number }[])[0].n;
    expect(msgsAfter).toBe(msgsBefore + 1);
    const ev = await events(convB); expect(ev).toEqual(expect.arrayContaining(["auto_assumed", "closed", "reopened", "released"]));
    const q = await api(mgr).rpc("crm_conversations_inbox_v2", { p_scope: "queue" }); expect(JSON.stringify(q.body)).toContain(convB);
  });
});
