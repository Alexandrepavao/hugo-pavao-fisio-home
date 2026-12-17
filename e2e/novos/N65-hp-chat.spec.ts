// NOVO — N65: HP Chat (WhatsApp oficial) na central de Conversas. NENHUMA chamada real à Meta: o estado da conversa e o envio são simulados no navegador
// (page.route) e a função `hp-chat` do Dev, sem credenciais, responde "não configurado". O fluxo manual (wa.me) continua coberto pelo R19 (regressão).
//  · tela de administração: sem credenciais mostra o aviso, a URL do webhook e nenhum valor secreto; quem não é administrador não abre a rota
//  · compositor: conversa sem conta/restrita não muda nada; com conta liberada aparece o envio; o clique repetido reaproveita o mesmo request_id
//  · fora da janela de 24 h: registrar autorização, escolher modelo, preencher variáveis e ver a prévia; status reais nas mensagens
import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { api, collectErrors, devSql, expectNoFatal, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });
const SHOTS = "docs/screenshots/hp-chat";

test.describe.serial("@novos HP Chat", () => {
  test.setTimeout(180_000);
  const person = `Contato N65 ${runId}`;
  const phone = `(11) 9${String(Math.floor(Math.random() * 9e7) + 1e7)}`.replace(/(\d{5})(\d{4})$/, "$1-$2");
  let convId = ""; let personId = "";
  const TPL = { id: "11111111-1111-4111-8111-111111111111", name: "lembrete_consulta", language: "pt_BR", body_text: "Olá {{1}}, sua consulta é {{2}}.", variable_count: 2 };
  let state: Record<string, unknown> = { enabled: false };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const mockState = async (page: Page) => { await page.route("**/rest/v1/rpc/chat_conversation_state", (r) => json(r, state)); };
  const open = async (page: Page) => { await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 30_000 }); };
  const clean = async () => {
    const ids = `select id from public.people where full_name = '${person}'`;
    await devSql(`delete from public.crm_tasks where person_id in (${ids})`); await devSql(`delete from public.crm_conversations where person_id in (${ids})`);
    await devSql(`delete from public.interactions where person_id in (${ids})`); await devSql(`delete from public.person_contacts where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (${ids})`).catch(() => null); await devSql(`delete from public.people where full_name = '${person}'`).catch(() => null);
  };
  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  test("fixture: contato com telefone e conversa de WhatsApp", async () => {
    const mgr = await signIn(QA.manager); const g = api(mgr);
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id;
    const p = await g.rpc("create_person", { p_full_name: person, p_unit_id: unitId, p_kinds: ["lead"], p_email: `chat.n65.${runId.toLowerCase()}@example.com`, p_phone: phone, p_notes: null, p_force: true });
    expect(p.status, JSON.stringify(p.body)).toBe(200); personId = p.body.id;
    const c = await g.rpc("crm_conversation_open", { p_person: personId, p_opportunity: null, p_channel: "whatsapp" }); expect(c.status, JSON.stringify(c.body)).toBe(200); convId = c.body as string;
    expect(convId).toMatch(/^[0-9a-f-]{36}$/);
  });

  test("Administração: sem credenciais no servidor mostra o aviso, o webhook e nenhum valor secreto; só administrador abre", async ({ page, context }) => {
    await loginAs(context, QA.manager); const errors = collectErrors(page);
    await page.goto("/admin/crm/hp-chat"); await expect(page.getByTestId("hp-chat-admin")).toBeVisible({ timeout: 40_000 });
    await expect(page.getByTestId("chat-missing")).toContainText("O HP Chat ainda não tem as credenciais no servidor", { timeout: 30_000 });
    await expect(page.getByTestId("chat-var-WHATSAPP_ACCESS_TOKEN")).toContainText("não configurado");
    await expect(page.getByTestId("chat-var-WHATSAPP_APP_SECRET")).toContainText("não configurado");
    await expect(page.getByTestId("chat-webhook-url")).toHaveText(/\/functions\/v1\/hp-chat\/webhook$/);
    await expect(page.getByTestId("chat-var-WHATSAPP_GRAPH_API_VERSION")).toContainText("v25.0");
    await expect(page.getByRole("link", { name: "HP Chat (WhatsApp)" })).toHaveCount(1);                           // item do menu do CRM (só administradores)
    await expect(page.getByTestId("chat-sync-templates")).toBeDisabled();                                         // sem credenciais, nada de chamar a Meta
    expect(await page.getByTestId("hp-chat-admin").innerText()).not.toMatch(/EAA[A-Za-z0-9]{20,}|[0-9a-f]{32}/);   // nenhum token/segredo na tela
    mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/admin-sem-credenciais.png`, fullPage: true });
    await expectNoFatal(page); expect(errors.filter((e) => !/hp-chat\/status/.test(e)), errors.join("\n")).toEqual([]);

    const ctx2 = await page.context().browser()!.newContext({ baseURL: test.info().project.use.baseURL as string }); const p2 = await ctx2.newPage();
    await loginAs(ctx2, QA.comercial); await p2.goto("/admin/crm/hp-chat");
    await p2.waitForLoadState("networkidle"); await expect(p2.getByTestId("hp-chat-admin")).toHaveCount(0);       // comercial não vê a tela
    await p2.goto("/admin/crm/conversas"); await expect(p2.getByRole("link", { name: "Conversas" }).first()).toBeVisible({ timeout: 30_000 }); await expect(p2.getByRole("link", { name: "HP Chat (WhatsApp)" })).toHaveCount(0);
    await ctx2.close();
  });

  test("Conversa sem conta ou restrita: nada muda no compositor manual", async ({ page, context }) => {
    await loginAs(context, QA.manager);
    for (const s of [{ enabled: false }, { enabled: false, restricted: true }]) {
      state = s; await mockState(page); await open(page);
      await expect(page.getByTestId("conv-composer")).toBeVisible(); await expect(page.getByTestId("chat-panel")).toHaveCount(0);
      await expect(page.getByTestId("conv-send")).toHaveText("Abrir WhatsApp");
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });

  test("Dentro da janela: envia pelo HP Chat; clique repetido e falha de rede reaproveitam o mesmo request_id", async ({ page, context }) => {
    await loginAs(context, QA.manager); const errors = collectErrors(page);
    state = { enabled: true, rollout: "admins", label: "HP Chat", is_test: false, window_open: true, window_expires_at: new Date(Date.now() + 3 * 3600e3).toISOString(), opt_in_at: null, templates: [TPL] };
    await mockState(page);
    const sent: { conversation_id: string; request_id: string; kind: string; text?: string }[] = []; let calls = 0;
    await page.route("**/functions/v1/hp-chat/send", async (r) => {
      calls += 1; sent.push(r.request().postDataJSON());
      if (calls === 1) return r.abort("failed");                                                                  // primeira tentativa: sem resposta (não se sabe se saiu)
      return json(r, { ok: true, message_id: "22222222-2222-4222-8222-222222222222", status: "accepted" });
    });
    await open(page);
    await expect(page.getByTestId("conv-window")).toContainText("Janela", { timeout: 30_000 }); await expect(page.getByTestId("chat-panel")).toHaveCount(0);   // janela aberta: compositor normal, sem painel de modelos
    await expect(page.getByTestId("conv-hint")).toContainText("liberado só para administradores");
    await expect(page.getByTestId("chat-send-text")).toBeDisabled();                                              // sem texto, sem envio
    const text = `Oi, tudo bem? ${runId}`; await page.getByTestId("conv-text").fill(text);
    await page.getByTestId("chat-send-text").click();
    await expect(page.getByText("Não foi possível confirmar se a mensagem saiu")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("conv-text")).toHaveValue(text);                                                // o texto não some na falha
    await page.getByTestId("chat-send-text").click();
    await expect(page.getByTestId("conv-text")).toHaveValue("", { timeout: 15_000 });                               // enviado: o texto sai do campo (sem banner de sucesso)
    expect(sent).toHaveLength(2); expect(sent[0].request_id).toMatch(/^[0-9a-f-]{36}$/); expect(sent[1].request_id).toBe(sent[0].request_id);
    expect(sent[1]).toMatchObject({ conversation_id: convId, kind: "text", text });
    await page.getByTestId("conv-text").fill(`Outro texto ${runId}`); await page.getByTestId("chat-send-text").click();
    await expect.poll(() => sent.length).toBe(3); expect(sent[2].request_id).not.toBe(sent[0].request_id);        // conteúdo novo = tentativa nova
    await expect(page.getByTestId("conv-send")).toHaveCount(0); await page.getByTestId("conv-menu").click(); await expect(page.getByTestId("menu-wa-open")).toBeVisible(); await page.keyboard.press("Escape");   // o manual segue disponível, no menu “⋯”
    await page.getByTestId("conv-text").fill("Rascunho para a imagem"); await page.screenshot({ path: `${SHOTS}/compositor-janela-aberta.png` });
    await expectNoFatal(page); expect(errors.filter((e) => !/hp-chat\/send|net::ERR_FAILED/.test(e)), errors.join("\n")).toEqual([]);
  });

  test("Fora da janela: autorização, modelo, variáveis e prévia; contato que pediu para parar não recebe", async ({ page, context }) => {
    await loginAs(context, QA.manager);
    const base = { enabled: true, rollout: "team", label: "HP Chat", is_test: false, window_open: false, window_expires_at: null, templates: [TPL] };
    state = { ...base, opt_in_at: null }; await mockState(page); await open(page);
    await expect(page.getByTestId("chat-panel")).toContainText("Janela de 24 h encerrada");
    await expect(page.getByTestId("chat-optin-form")).toBeVisible(); await expect(page.getByTestId("chat-template-form")).toHaveCount(0);   // sem autorização, sem modelo
    await expect(page.getByTestId("chat-send-text")).toHaveCount(0);                                                                      // texto livre não existe aqui

    state = { ...base, opt_in_at: new Date().toISOString(), opt_in_source: "pedido_do_contato" }; await page.reload(); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 30_000 });
    await expect(page.getByTestId("chat-optin-ok")).toBeVisible(); await expect(page.getByTestId("chat-send-template")).toHaveCount(0);
    await page.getByTestId("chat-template").selectOption(TPL.id);
    await expect(page.getByTestId("chat-send-template")).toBeDisabled();
    await page.getByTestId("chat-var-1").fill("Ana"); await page.getByTestId("chat-var-2").fill("amanhã às 10h");
    await expect(page.getByTestId("chat-template-preview")).toHaveText("Olá Ana, sua consulta é amanhã às 10h.");
    await page.screenshot({ path: `${SHOTS}/compositor-modelo.png` });
    let body: Record<string, unknown> = {}; await page.route("**/functions/v1/hp-chat/send", (r) => { body = r.request().postDataJSON(); return json(r, { ok: false, reason: "modelo", message: "Este modelo ainda não foi aprovado pela Meta." }); });
    await page.getByTestId("chat-send-template").click();
    await expect(page.getByText("Este modelo ainda não foi aprovado pela Meta.")).toBeVisible({ timeout: 15_000 });
    expect(body).toMatchObject({ conversation_id: convId, kind: "template", template_id: TPL.id, variables: ["Ana", "amanhã às 10h"] });

    state = { ...base, opt_in_at: null, opted_out_at: new Date().toISOString(), opted_out_reason: "contato" }; await page.reload(); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 30_000 });
    await expect(page.getByTestId("chat-optout")).toContainText("pediu para não receber"); await expect(page.getByTestId("chat-send-template")).toHaveCount(0); await expect(page.getByTestId("chat-send-text")).toHaveCount(0);
  });

  test("Mensagens mostram o estado real: fila, aceita, entregue, lida, falhou e recebida (sem prometer entrega)", async ({ page, context }) => {
    await loginAs(context, QA.manager);
    state = { enabled: true, rollout: "team", window_open: true, window_expires_at: new Date(Date.now() + 3600e3).toISOString(), templates: [] }; await mockState(page);
    const row = (i: number, direction: string, body: string, status: string | null, extra: Record<string, unknown> = {}) =>
      ({ id: `00000000-0000-4000-8000-00000000000${i}`, direction, body, delivery: "whatsapp_cloud", author_user_id: null, created_at: new Date(Date.now() - (10 - i) * 60e3).toISOString(), status, error_message: null, message_type: "text", template_name: null, ...extra });
    const rows = [row(1, "inbound", "Oi, quero marcar", "received"), row(2, "outbound", "queued msg", "queued"), row(3, "outbound", "accepted msg", "accepted"), row(4, "outbound", "delivered msg", "delivered"),
      row(5, "outbound", "read msg", "read"), row(6, "outbound", "failed msg", "failed", { error_message: "Fora da janela de 24 horas" }), row(7, "outbound", "tpl msg", "sent", { template_name: "lembrete_consulta", message_type: "template" })];
    await page.route(/\/rest\/v1\/crm_messages\?.*conversation_id/, (r) => (r.request().method() === "GET" ? json(r, rows) : r.continue()));
    await open(page);
    const bub = (t: string) => page.getByTestId("conv-messages").locator('[data-testid^="msg-"]', { hasText: t });             // balão (o estado vem no ícone e em data-status)
    const tick = (t: string, label: string) => bub(t).getByRole("img", { name: label, exact: true });
    await expect(bub("Oi, quero marcar")).toHaveAttribute("data-status", "received", { timeout: 20_000 }); await expect(bub("Oi, quero marcar").getByRole("img")).toHaveCount(0);   // recebida: sem tique de envio
    await expect(tick("queued msg", "Na fila de envio")).toBeVisible();
    await expect(tick("accepted msg", "Enviada (aceita pelo WhatsApp)")).toBeVisible(); await expect(bub("accepted msg").getByRole("img", { name: /entregue|lida/i })).toHaveCount(0);   // aceita ≠ entregue
    await expect(tick("delivered msg", "Entregue")).toBeVisible(); await expect(tick("read msg", "Lida")).toBeVisible();
    await expect(bub("failed msg")).toContainText("Não enviada: Fora da janela de 24 horas"); await expect(bub("tpl msg")).toContainText("Modelo lembrete_consulta");
    await page.screenshot({ path: `${SHOTS}/mensagens-estados.png` });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/mensagens-estados-celular.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
