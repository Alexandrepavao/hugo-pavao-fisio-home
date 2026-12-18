// HP Chat · Sprint 02.5 — Comunicação: respostas rápidas (atalho "/"), emojis, citação (responder a uma mensagem específica). Desktop e celular.
// Banco REAL do Dev. Só a chamada à função hp-chat (que falaria com a Meta) é simulada: ela faz os mesmos passos do banco (chat_send_prepare + chat_send_reply_context) e responde "aceita". Nada vai à Meta.
// Dados próprios (runId), removidos no fim.
import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { collectErrors, api, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const STARTERS = ["boasvindas", "aguarde", "horarios", "confirmar", "obrigado"];

test.describe.serial("@novos Comunicação no HP Chat (Sprint 02.5)", () => {
  test.setTimeout(180_000);
  const person = `Contato Comunica ${runId}`; const ph = `7${String(Date.now()).slice(-14)}`; const custom = `e2e${runId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(-8)}`;
  let convId = ""; let mgr: Awaited<ReturnType<typeof signIn>>; let sends: Record<string, unknown>[] = [];
  const ids = `select id from public.people where full_name = '${person}'`;
  const cleanReplies = async () => { await devSql(`set session_replication_role = replica; delete from public.chat_quick_replies where shortcut in (${[...STARTERS, custom, `${custom}b`].map((s) => `'${s}'`).join(",")})`).catch(() => null); };
  const clean = async () => {
    await cleanReplies();
    await devSql(`set session_replication_role = replica; update public.crm_messages set reply_to_id = null where conversation_id in (select id from public.crm_conversations where person_id in (${ids}))`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.crm_messages where conversation_id in (select id from public.crm_conversations where person_id in (${ids}))`).catch(() => null);
    await devSql(`delete from public.crm_tasks where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.crm_conversations where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.opportunities where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.person_contacts where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.people where full_name = '${person}'`).catch(() => null);
    await devSql(`delete from public.chat_accounts where phone_number_id = '${ph}'`).catch(() => null);
  };
  const shot = async (page: Page, name: string) => { mkdirSync("docs/hp-chat-sprint-02/img-02-5", { recursive: true }); await page.screenshot({ path: `docs/hp-chat-sprint-02/img-02-5/${name}.png` }); };
  const rows = (sql: string) => devSql(sql) as Promise<Record<string, unknown>[]>;
  /** Simula só a função hp-chat: repete os passos do banco e responde "aceita". */
  const fakeSend = async (page: Page) => {
    await page.route("**/functions/v1/hp-chat/send", async (route) => {
      const b = route.request().postDataJSON() as Record<string, unknown>; sends.push(b);
      const quoted = !!b.reply_to && b.sem_citacao !== true;
      if (quoted) { const q = await api(mgr).rpc("chat_quote_resolve", { p_conversation: b.conversation_id, p_reply_to: b.reply_to }); if (q.status >= 300 || !q.body.ok) return json(route, { ok: false, reason: "citacao", quote_failed: true, message: q.body?.message ?? "Não foi possível preparar a citação." }); }
      const p = await api(mgr).rpc("chat_send_prepare", { p_conversation: b.conversation_id, p_request: b.request_id, p_kind: "text", p_text: b.text, p_template: null, p_vars: [] });
      if (p.status >= 300) return json(route, { error: "rejected", message: p.body?.message ?? "recusado" }, 400);
      if (p.body.ok && quoted) await api(mgr).rpc("chat_send_reply_context", { p_message: p.body.message_id, p_reply_to: b.reply_to });
      return json(route, p.body.ok ? { ok: true, message_id: p.body.message_id, status: "accepted", duplicate: p.body.duplicate } : p.body);
    });
  };
  const open = async (page: Page) => { await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 40_000 }); await expect(page.getByTestId("conv-text")).toBeVisible({ timeout: 40_000 }); };
  const addMsg = (dir: "inbound" | "outbound", body: string, wamid: string, extra = "") => devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type${dir === "outbound" ? ", author_user_id" : ""}${extra ? ", reply_to_id" : ""})
    select c.org_id, c.unit_id, c.id, '${dir}', '${body}', 'whatsapp_cloud', 'whatsapp_cloud', '${wamid}', '${dir === "inbound" ? "received" : "sent"}', 'text'${dir === "outbound" ? `, '${mgr.user.id}'` : ""}${extra ? `, ${extra}` : ""} from public.crm_conversations c where c.id = '${convId}'`);

  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  test("fixture: contato, conversa e conta de teste do HP Chat (só no Dev)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    await clean(); mgr = await signIn(QA.manager); const g = api(mgr);
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id; const pat = (await g.get("pipelines?select=id&kind=eq.patients&active=eq.true&limit=1")).body[0].id;
    const phone = `(11) 9${String(60000000 + Math.floor(Math.random() * 9e6))}`.replace(/(\d{5})(\d{4})$/, "$1-$2");
    const p = await g.rpc("create_person", { p_full_name: person, p_unit_id: unitId, p_kinds: ["lead"], p_email: `comunica.${runId.toLowerCase()}@example.com`, p_phone: phone, p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200);
    const o = await g.rpc("crm_create_opportunity", { p_person_id: p.body.id, p_pipeline_id: pat, p_unit_id: unitId, p_title: `Comunica ${person}`, p_value_cents: 0, p_owner: mgr.user.id, p_source: "Instagram", p_campaign: null }); expect(o.status, JSON.stringify(o.body)).toBe(200);
    const c = await g.rpc("crm_conversation_open", { p_person: p.body.id, p_opportunity: o.body, p_channel: "whatsapp" }); expect(c.status, JSON.stringify(c.body)).toBe(200); convId = c.body;
    await devSql(`insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) select org_id, unit_id, '${ph}', '8${ph.slice(1)}', 'team' from public.crm_conversations where id = '${convId}'`);
    await devSql(`update public.crm_conversations set last_customer_message_at = now(), last_inbound_at = now(), last_message_at = now() where id = '${convId}'`);
    await addMsg("inbound", `Bom dia! Posso remarcar minha sessão de amanhã? ${runId}`, `wamid.N71A${runId}`);
  });

  test("Gestor cria respostas rápidas (modelos de partida e uma própria), vê erro de atalho repetido e arquiva", async ({ page, context }) => {
    const errors = collectErrors(page); await loginAs(context, QA.manager); await open(page); await cleanReplies();
    await page.getByTestId("conv-menu").click(); await page.getByTestId("menu-quick-manage").click();
    const dlg = page.getByTestId("quick-dialog"); await expect(dlg).toBeVisible(); await expect(page.getByTestId("qr-empty")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("qr-starters").click(); await expect(page.getByTestId("qr-item")).toHaveCount(5, { timeout: 30_000 });
    expect((await rows(`select count(*)::int n from public.chat_quick_replies where shortcut in (${STARTERS.map((s) => `'${s}'`).join(",")})`))[0].n).toBe(5);
    await page.getByTestId("qr-new").click();
    await page.getByTestId("qr-title").fill("Valores E2E"); await page.getByTestId("qr-shortcut").fill(`/${custom}`); await page.getByTestId("qr-category").fill("Financeiro");
    await page.getByTestId("qr-body").fill("A sessão tem o valor combinado, {nome}. Qualquer dúvida, fale com {atendente}."); await shot(page, "01-gerenciar-respostas");
    await page.getByTestId("qr-save").click(); await expect(page.getByTestId("qr-item").filter({ hasText: `/${custom}` })).toBeVisible({ timeout: 20_000 });
    // atalho repetido é recusado com a mensagem do servidor
    await page.getByTestId("qr-new").click(); await page.getByTestId("qr-title").fill("Repetida"); await page.getByTestId("qr-shortcut").fill(custom); await page.getByTestId("qr-body").fill("x"); await page.getByTestId("qr-save").click();
    await expect(page.getByText("Já existe uma resposta rápida com este atalho.")).toBeVisible({ timeout: 20_000 }); await page.getByRole("button", { name: "Cancelar" }).click();
    // arquivar: some da lista do atendente, continua no banco; restaurar volta
    const it = page.getByTestId("qr-item").filter({ hasText: "/obrigado" }); await it.getByTestId("qr-toggle").click(); await expect(it).toHaveAttribute("data-active", "0", { timeout: 20_000 });
    expect((await rows(`select active from public.chat_quick_replies where shortcut = 'obrigado'`))[0].active).toBe(false);
    await it.getByTestId("qr-toggle").click(); await expect(it).toHaveAttribute("data-active", "1", { timeout: 20_000 });
    await page.keyboard.press("Escape");
    expect(errors.filter((e) => !/An unknown error occurred when fetching the script/.test(e))).toEqual([]);
  });

  test("Atalho “/”: menu abre, filtra, navega por teclado, insere com {nome} e {atendente}; Esc fecha; URL não abre; sem resposta não envia", async ({ page, context }) => {
    const errors = collectErrors(page); sends = []; await loginAs(context, QA.manager); await fakeSend(page); await open(page);
    const ta = page.getByTestId("conv-text"); await ta.click(); await page.keyboard.type("/");
    await expect(page.getByTestId("quick-menu")).toBeVisible(); await expect(page.getByTestId("quick-option").first()).toBeVisible();
    expect(await page.getByTestId("quick-option").count()).toBeGreaterThanOrEqual(5); await shot(page, "02-menu-barra");
    await page.keyboard.type("conf"); await expect(page.getByTestId("quick-option")).toHaveCount(1); await expect(page.getByTestId("quick-option")).toHaveAttribute("data-shortcut", "confirmar");
    await page.keyboard.press("Escape"); await expect(page.getByTestId("quick-menu")).toHaveCount(0); await expect(ta).toHaveValue("/conf");
    await ta.fill(""); await page.keyboard.type("/"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown");
    const second = await page.getByTestId("quick-option").nth(2).getAttribute("data-shortcut");
    await page.keyboard.press("Enter"); await expect(page.getByTestId("quick-menu")).toHaveCount(0);
    expect(await ta.inputValue()).not.toContain("/"); expect(sends).toHaveLength(0);                       // Enter escolheu a resposta, NÃO enviou
    expect(second).toBeTruthy();
    // variáveis
    await ta.fill(""); await page.keyboard.type(`/${custom}`); await page.keyboard.press("Tab");
    const v = await ta.inputValue(); expect(v).toContain("A sessão tem o valor combinado, Contato."); expect(v).not.toContain("{"); expect(v).toMatch(/fale com \S+\./);
    // texto antes e depois: troca só o atalho
    await ta.fill("Olá! "); await page.keyboard.type("/aguarde"); await page.getByTestId("quick-option").first().click(); expect(await ta.inputValue()).toMatch(/^Olá! Já vou verificar para você, Contato\./);
    // URL e “e/ou” não abrem o menu
    await ta.fill(""); await page.keyboard.type("veja https://hpfisioterapia.com.br/agenda e/ou 10/12"); await expect(page.getByTestId("quick-menu")).toHaveCount(0);
    // atalho sem correspondência: mensagem de vazio e Enter não envia
    await ta.fill(""); await page.keyboard.type("/zzzzz"); await expect(page.getByTestId("quick-empty")).toBeVisible(); await page.keyboard.press("Enter"); expect(sends).toHaveLength(0); await expect(ta).toHaveValue("/zzzzz");
    await page.keyboard.press("Escape"); await ta.fill("");
    // botão do raio abre o menu sem digitar
    await page.getByTestId("chat-quick-btn").click(); await expect(page.getByTestId("quick-menu")).toBeVisible(); await expect(ta).toHaveValue("/");
    // gestor tem o atalho para gerenciar dentro do menu
    await expect(page.getByTestId("quick-manage")).toBeVisible(); await page.keyboard.press("Escape");
    expect(errors.filter((e) => !/An unknown error occurred when fetching the script/.test(e))).toEqual([]);
  });

  test("Emojis: abrir o seletor, buscar em português, inserir no cursor, recentes", async ({ page, context }) => {
    const errors = collectErrors(page); await loginAs(context, QA.manager); await open(page);
    await page.evaluate(() => localStorage.removeItem("hp-chat-emoji-recentes"));
    const ta = page.getByTestId("conv-text"); await ta.fill("Obrigado pela confiança  fim"); await ta.focus(); await ta.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(e.value.indexOf("  fim") + 1, e.value.indexOf("  fim") + 1));
    await page.getByTestId("chat-emoji").click(); await expect(page.getByTestId("emoji-panel")).toBeVisible(); await page.waitForTimeout(500); await shot(page, "03-emojis");
    await page.getByTestId("emoji-search").fill("obrigado"); await page.getByRole("button", { name: "Emoji 🙏" }).click();
    expect(await ta.inputValue()).toBe("Obrigado pela confiança 🙏 fim");                              // entrou no cursor, não no fim
    await page.getByTestId("emoji-search").fill("coracao"); await page.getByRole("button", { name: "Emoji ❤️" }).click();
    expect(await ta.inputValue()).toContain("🙏❤️");
    await page.getByTestId("emoji-search").fill("zzzzxx"); await expect(page.getByTestId("emoji-grid")).toContainText("Nenhum emoji encontrado");
    await page.keyboard.press("Escape"); await expect(page.getByTestId("emoji-panel")).toHaveCount(0);
    await page.getByTestId("chat-emoji").click(); await expect(page.getByTestId("emoji-tab-recentes")).toBeVisible(); await expect(page.getByTestId("emoji-grid")).toContainText("Recentes");
    await expect(page.getByTestId("emoji-grid").getByRole("button", { name: "Emoji ❤️" })).toBeVisible();   // o último usado vem primeiro
    await page.keyboard.press("Escape");
    expect(errors.filter((e) => !/An unknown error occurred when fetching the script/.test(e))).toEqual([]);
  });

  test("Citação: responder a uma mensagem, ver o original na bolha, cancelar (✕ e Esc) antes de enviar; o servidor recebe reply_to e o banco guarda", async ({ page, context }) => {
    const errors = collectErrors(page); sends = []; await loginAs(context, QA.manager); await fakeSend(page); await open(page);
    const inbound = page.getByTestId("msg-inbound").filter({ hasText: "Posso remarcar" });
    await inbound.hover(); await inbound.getByTestId("msg-reply").click();
    const bar = page.getByTestId("chat-quotebar"); await expect(bar).toBeVisible(); await expect(bar).toContainText("Respondendo a Contato"); await expect(bar).toContainText("Posso remarcar minha sessão");
    await shot(page, "04-respondendo");
    // cancelar pelo ✕ e pelo Esc
    await page.getByTestId("chat-quote-cancel").click(); await expect(bar).toHaveCount(0);
    await inbound.hover(); await inbound.getByTestId("msg-reply").click(); await expect(bar).toBeVisible(); await page.getByTestId("conv-text").focus(); await page.keyboard.press("Escape"); await expect(bar).toHaveCount(0);
    // sem citação: o servidor não recebe reply_to
    await page.getByTestId("conv-text").fill(`Resposta sem citação ${runId}`); await page.getByTestId("chat-send-text").click(); await expect(page.getByTestId("msg-outbound").filter({ hasText: `Resposta sem citação ${runId}` })).toBeVisible({ timeout: 30_000 });
    expect(sends).toHaveLength(1); expect(sends[0].reply_to).toBeUndefined(); await expect(page.getByTestId("msg-outbound").filter({ hasText: `Resposta sem citação ${runId}` }).getByTestId("msg-quote")).toHaveCount(0);
    // com citação
    await inbound.hover(); await inbound.getByTestId("msg-reply").click(); await expect(bar).toBeVisible();
    await page.getByTestId("conv-text").fill(`Claro! Qual horário fica melhor? ${runId}`); await page.getByTestId("chat-send-text").click();
    const sent = page.getByTestId("msg-outbound").filter({ hasText: `Qual horário fica melhor? ${runId}` }); await expect(sent).toBeVisible({ timeout: 30_000 });
    await expect(bar).toHaveCount(0);                                                                   // a citação sai do compositor depois de enviar
    expect(sends).toHaveLength(2); const inId = (await rows(`select id from public.crm_messages where conversation_id = '${convId}' and provider_message_id = 'wamid.N71A${runId}'`))[0].id;
    expect(sends[1].reply_to).toBe(inId);
    await expect(sent.getByTestId("msg-quote")).toContainText("Contato"); await expect(sent.getByTestId("msg-quote")).toContainText("Posso remarcar minha sessão");
    expect((await rows(`select reply_to_id from public.crm_messages where body like 'Claro! Qual horário fica melhor? ${runId}%'`))[0].reply_to_id).toBe(inId);
    await shot(page, "05-citacao-na-conversa");
    // clicar na citação leva (e destaca) a mensagem original
    await sent.getByTestId("msg-quote").click(); await expect(page.getByTestId("msg-inbound").filter({ hasText: "Posso remarcar" })).toHaveAttribute("data-flash", "1");
    // copiar
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin }).catch(() => null);
    await inbound.hover(); await inbound.getByTestId("msg-copy").click(); await expect(page.getByText("Mensagem copiada.")).toBeVisible({ timeout: 10_000 });
    expect(errors.filter((e) => !/An unknown error occurred when fetching the script/.test(e))).toEqual([]);
  });

  test("Citação que não pode ser preparada: nada é enviado, o rascunho fica e a tela pede confirmação antes de enviar sem citar; nota nunca é citável", async ({ page, context }) => {
    const errors = collectErrors(page); sends = []; await loginAs(context, QA.manager); await fakeSend(page);
    await devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, status, message_type)
      select c.org_id, c.unit_id, c.id, 'inbound', 'Sem identificador ${runId}', 'whatsapp_cloud', 'whatsapp_cloud', 'received', 'text' from public.crm_conversations c where c.id = '${convId}'`);
    await devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, author_user_id)
      select c.org_id, c.unit_id, c.id, 'note', 'Nota interna ${runId}', 'registered', '${mgr.user.id}' from public.crm_conversations c where c.id = '${convId}'`);
    await open(page); const orig = page.getByTestId("msg-inbound").filter({ hasText: `Sem identificador ${runId}` });
    // a nota interna não tem botão de responder
    const note = page.getByTestId("msg-note").filter({ hasText: `Nota interna ${runId}` }); await expect(note).toBeVisible(); await expect(note.getByTestId("msg-reply")).toHaveCount(0);
    const ta = page.getByTestId("conv-text"); const typed = `Texto que não pode se perder ${runId}`;
    await orig.hover(); await orig.getByTestId("msg-reply").click(); await expect(page.getByTestId("chat-quotebar")).toBeVisible();
    // em modo nota a citação não vale (a barra some e nada é citado)
    await page.getByTestId("mode-note").click(); await expect(page.getByTestId("chat-quotebar")).toHaveCount(0); await page.getByTestId("mode-outbound").click(); await expect(page.getByTestId("chat-quotebar")).toBeVisible();
    await ta.fill(typed); await page.getByTestId("chat-send-text").click();
    const bar = page.getByTestId("chat-quotefail"); await expect(bar).toBeVisible({ timeout: 30_000 }); await expect(bar).toContainText("Enviar mesmo assim, sem citar?"); await shot(page, "09-citacao-nao-preparada");
    expect(sends).toHaveLength(1); expect(sends[0].reply_to).toBeTruthy(); expect(sends[0].sem_citacao).toBeUndefined();
    await expect(ta).toHaveValue(typed); await expect(page.getByTestId("chat-quotebar")).toBeVisible();   // rascunho e citação intactos
    expect((await rows(`select count(*)::int n from public.crm_messages where body = '${typed}'`))[0].n).toBe(0);   // nada foi criado
    await expect(page.getByTestId("msg-outbound").filter({ hasText: typed })).toHaveCount(0);
    // Voltar: fecha o aviso e mantém tudo
    await page.getByTestId("chat-quotefail-back").click(); await expect(bar).toHaveCount(0); await expect(ta).toHaveValue(typed); await expect(page.getByTestId("chat-quotebar")).toBeVisible();
    // tenta de novo e confirma o envio sem citação
    await page.getByTestId("chat-send-text").click(); await expect(bar).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("chat-quotefail-send").click();
    const sent = page.getByTestId("msg-outbound").filter({ hasText: typed }); await expect(sent).toBeVisible({ timeout: 30_000 });
    await expect(sent.getByTestId("msg-quote")).toHaveCount(0); await expect(page.getByTestId("chat-quotebar")).toHaveCount(0); await expect(bar).toHaveCount(0); await expect(ta).toHaveValue("");
    const last = sends[sends.length - 1]; expect(last.sem_citacao).toBe(true); expect(last.reply_to).toBeUndefined();
    expect((await rows(`select reply_to_id from public.crm_messages where body = '${typed}'`))[0].reply_to_id).toBeNull();
    expect(errors.filter((e) => !/An unknown error occurred when fetching the script/.test(e))).toEqual([]);
  });

  test("Citação recebida: o contato responde citando a nossa mensagem e a tela mostra o original; original fora da página carregada ainda aparece", async ({ page, context }) => {
    const errors = collectErrors(page); await loginAs(context, QA.manager);
    const out = (await rows(`select id from public.crm_messages where conversation_id = '${convId}' and body like 'Claro! Qual horário fica melhor?%'`))[0].id as string;
    await addMsg("inbound", `Pode ser quinta de manhã ${runId}`, `wamid.N71B${runId}`, `'${out}'`);
    await open(page); const reply = page.getByTestId("msg-inbound").filter({ hasText: "Pode ser quinta de manhã" });
    await expect(reply.getByTestId("msg-quote")).toContainText("Você"); await expect(reply.getByTestId("msg-quote")).toContainText("Qual horário fica melhor?");
    // mensagem citada MUITO antiga (fora das últimas 40): o resumo da original é buscado à parte
    await devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type, created_at)
      select c.org_id, c.unit_id, c.id, 'inbound', 'Primeira mensagem muito antiga ${runId}', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N71OLD${runId}', 'received', 'text', now() - interval '30 days' from public.crm_conversations c where c.id = '${convId}'`);
    const old = (await rows(`select id from public.crm_messages where provider_message_id = 'wamid.N71OLD${runId}'`))[0].id as string;
    for (let i = 0; i < 45; i++) await addMsg("inbound", `Enchimento ${i} ${runId}`, `wamid.N71F${i}${runId}`);
    await addMsg("inbound", `Voltando àquela primeira ${runId}`, `wamid.N71C${runId}`, `'${old}'`);
    await page.reload(); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 40_000 });
    const last = page.getByTestId("msg-inbound").filter({ hasText: "Voltando àquela primeira" }); await expect(last).toBeVisible({ timeout: 30_000 });
    await expect(last.getByTestId("msg-quote")).toContainText("Primeira mensagem muito antiga");
    await expect(page.getByTestId("msg-inbound").filter({ hasText: "Primeira mensagem muito antiga" }).first().or(page.getByText("Primeira mensagem muito antiga")).first()).toBeVisible();
    expect(errors.filter((e) => !/An unknown error occurred when fetching the script/.test(e))).toEqual([]);
  });

  test("Celular (375 px): menu “/”, emojis e citação cabem na tela, sem rolagem lateral, com botões de toque", async ({ page, context }) => {
    await page.setViewportSize({ width: 375, height: 812 }); const errors = collectErrors(page); sends = []; await loginAs(context, QA.manager); await fakeSend(page); await open(page);
    const noSideScroll = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await noSideScroll();
    const ta = page.getByTestId("conv-text"); await ta.click(); await page.keyboard.type("/");
    const menu = page.getByTestId("quick-menu"); await expect(menu).toBeVisible(); const box = (await menu.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(376); expect(box.y).toBeGreaterThanOrEqual(0);
    await shot(page, "06-celular-menu-barra"); await page.getByTestId("quick-option").first().click(); await expect(menu).toHaveCount(0); expect((await ta.inputValue()).length).toBeGreaterThan(5);
    await ta.fill(""); await page.getByTestId("chat-emoji").click(); const panel = page.getByTestId("emoji-panel"); await expect(panel).toBeVisible(); const pb = (await panel.boundingBox())!; expect(pb.x).toBeGreaterThanOrEqual(0); expect(pb.x + pb.width).toBeLessThanOrEqual(376);
    await shot(page, "07-celular-emojis"); await page.getByRole("button", { name: "Emoji 😀" }).click(); expect(await ta.inputValue()).toContain("😀"); await page.keyboard.press("Escape"); await ta.fill("");
    const inbound = page.getByTestId("msg-inbound").filter({ hasText: "Posso remarcar" }).first(); await inbound.scrollIntoViewIfNeeded();
    await expect(inbound.getByTestId("msg-reply")).toBeHidden();                                         // sem “hover” no celular: o toque na bolha mostra as ações
    await inbound.click({ position: { x: 20, y: 10 } }); const rb = page.getByTestId("msg-reply-m"); await expect(rb).toBeVisible(); await shot(page, "08a-celular-acoes");
    const bb = (await rb.boundingBox())!; expect(bb.height).toBeGreaterThanOrEqual(36); await rb.click();
    await expect(page.getByTestId("chat-quotebar")).toBeVisible(); await shot(page, "08-celular-respondendo");
    await page.getByTestId("chat-quote-cancel").click(); await expect(page.getByTestId("chat-quotebar")).toHaveCount(0); await noSideScroll();
    expect(errors.filter((e) => !/An unknown error occurred when fetching the script/.test(e))).toEqual([]);
  });
});
