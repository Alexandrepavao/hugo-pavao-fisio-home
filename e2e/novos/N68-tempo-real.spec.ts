// HP Chat · Sprint 02.3 — Tempo real e notificações. Mensagens, estado de entrega/leitura, não lidas, aviso interno, som configurável e recuperação ao reconectar.
// Os eventos entram como o webhook faz (INSERT da mensagem + atualização da conversa, direto no banco Dev); nada é enviado à Meta. Dados próprios (runId), removidos no fim.
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 } });

test.describe.serial("@novos Tempo real e notificações (Sprint 02.3)", () => {
  test.setTimeout(180_000);
  const nameM = `Mara Real ${runId}`; const nameQ = `Quito Real ${runId}`; const nameO = `Olga Real ${runId}`;
  let convM = ""; let convQ = ""; let convO = ""; let comId = ""; let seq = 0;
  const ids = () => `select id from public.people where full_name in ('${nameM}', '${nameQ}', '${nameO}')`;
  const clean = async () => {
    await devSql(`set session_replication_role = replica; delete from public.crm_messages where conversation_id in (select id from public.crm_conversations where person_id in (${ids()}))`).catch(() => null);
    await devSql(`delete from public.crm_tasks where person_id in (${ids()})`);
    await devSql(`delete from public.crm_conversations where person_id in (${ids()})`);
    await devSql(`delete from public.opportunities where person_id in (${ids()})`);
    await devSql(`delete from public.person_contacts where person_id in (${ids()})`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (${ids()})`).catch(() => null);
    await devSql(`delete from public.people where full_name in ('${nameM}', '${nameQ}', '${nameO}')`).catch(() => null);
  };
  /** Chega uma mensagem do contato como pelo webhook: grava a mensagem e depois atualiza a conversa. */
  const inbound = async (conv: string, text: string) => {
    const w = `wamid.N68.${runId}.${++seq}`;
    await devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type) select org_id, unit_id, id, 'inbound', '${text}', 'whatsapp_cloud', 'whatsapp_cloud', '${w}', 'received', 'text' from public.crm_conversations where id = '${conv}'`);
    await devSql(`update public.crm_conversations set last_message_at = clock_timestamp(), last_inbound_at = clock_timestamp(), last_customer_message_at = clock_timestamp(), last_message_preview = '${text}', last_message_direction = 'inbound' where id = '${conv}'`);
  };
  /** Conta quantas vezes o som de aviso tocou (cada aviso cria 2 osciladores). */
  const spyAudio = (page: Page) => page.addInitScript(() => {
    (window as unknown as { __beeps: number }).__beeps = 0;
    const Ctx = window.AudioContext; if (!Ctx) return;
    const orig = Ctx.prototype.createOscillator;
    Ctx.prototype.createOscillator = function (...a: []) { (window as unknown as { __beeps: number }).__beeps++; return orig.apply(this, a); };
  });
  const shot = async (page: Page, name: string) => { mkdirSync("docs/hp-chat-sprint-02/img-02-3", { recursive: true }); await page.screenshot({ path: `docs/hp-chat-sprint-02/img-02-3/${name}.png` }); };
  const beeps = (page: Page) => page.evaluate(() => (window as unknown as { __beeps: number }).__beeps);
  const live = (page: Page) => expect(page.getByTestId("conv-live")).toHaveAttribute("data-state", "live", { timeout: 40_000 });

  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  test("fixtures: M (do comercial QA), Q (fila) e O (de outra pessoa)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    await clean();
    const mgr = await signIn(QA.manager); const g = api(mgr); const com = await signIn(QA.comercial); comId = com.user.id;
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id; const pat = (await g.get("pipelines?select=id&kind=eq.patients&active=eq.true&limit=1")).body[0].id;
    const conv: string[] = [];
    for (const [i, n] of [nameM, nameQ, nameO].entries()) {
      const p = await g.rpc("create_person", { p_full_name: n, p_unit_id: unitId, p_kinds: ["lead"], p_email: `real.${i}.${runId.toLowerCase()}@example.com`, p_phone: `(11) 9${String(60000000 + Math.floor(Math.random() * 9e6) + i)}`.replace(/(\d{5})(\d{4})$/, "$1-$2"), p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200);
      const o = await g.rpc("crm_create_opportunity", { p_person_id: p.body.id, p_pipeline_id: pat, p_unit_id: unitId, p_title: `Real ${n}`, p_value_cents: 0, p_owner: comId, p_source: "Instagram", p_campaign: null }); expect(o.status, JSON.stringify(o.body)).toBe(200);
      const c = await api(com).rpc("crm_conversation_open", { p_person: p.body.id, p_opportunity: o.body, p_channel: "whatsapp" }); expect(c.status, JSON.stringify(c.body)).toBe(200); conv.push(c.body);
    }
    [convM, convQ, convO] = conv;
    expect((await api(com).rpc("crm_conversation_release", { p_conversation: convQ })).status).toBeLessThan(300);        // Q volta para a fila
    const mgrId = mgr.user.id; expect((await api(com).rpc("crm_conversation_transfer", { p_conversation: convO, p_to: mgrId, p_keep: false })).status).toBeLessThan(300);   // O fica com o gestor
  });

  test("Mensagem do contato aparece na conversa aberta sem recarregar; entrega e leitura mudam sozinhas; indicador “Ao vivo”", async ({ page, context }) => {
    await loginAs(context, QA.comercial); const errors = collectErrors(page);
    await page.goto(`/admin/crm/conversas?c=${convM}`); await expect(page.getByTestId("conv-title")).toHaveText(nameM, { timeout: 40_000 }); await live(page);
    await inbound(convM, `Chegou em tempo real ${runId}`);
    await expect(page.getByTestId("msg-inbound").filter({ hasText: `Chegou em tempo real ${runId}` })).toBeVisible({ timeout: 6_000 });   // antes da busca periódica de 8 s
    // mensagem enviada pela equipe: entrega e leitura chegam como mudança de estado
    await devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type, author_user_id) select org_id, unit_id, id, 'outbound', 'Resposta da equipe', 'whatsapp_cloud', 'whatsapp_cloud', 'wamid.N68.out.${runId}', 'sent', 'text', '${comId}' from public.crm_conversations where id = '${convM}'`);
    const out = page.getByTestId("msg-outbound").filter({ hasText: "Resposta da equipe" }); await expect(out).toBeVisible({ timeout: 6_000 });
    await expect(out.getByRole("img", { name: "Enviada (aceita pelo WhatsApp)" })).toBeVisible();
    await devSql(`update public.crm_messages set status = 'delivered' where provider_message_id = 'wamid.N68.out.${runId}'`);
    await expect(out.getByRole("img", { name: "Entregue" })).toBeVisible({ timeout: 6_000 });
    await devSql(`update public.crm_messages set status = 'read' where provider_message_id = 'wamid.N68.out.${runId}'`);
    await expect(out.getByRole("img", { name: "Lida" })).toBeVisible({ timeout: 6_000 });
    // rajada: três mensagens, três linhas — nenhuma duplicada
    for (const n of [1, 2, 3]) await inbound(convM, `Rajada ${n} ${runId}`);
    await expect(page.getByTestId("msg-inbound").filter({ hasText: `Rajada 3 ${runId}` })).toBeVisible({ timeout: 8_000 });
    for (const n of [1, 2, 3]) await expect(page.getByTestId("msg-inbound").filter({ hasText: `Rajada ${n} ${runId}` })).toHaveCount(1);
    expect(errors.filter((e) => !/403|42501|fetching the script/.test(e)), errors.join("\n")).toEqual([]);
  });

  test("Mensagem em outra conversa: aviso interno com som, contador da Fila e não lidas no título; clicar abre a conversa; conversa de outra pessoa não avisa", async ({ page, context }) => {
    await loginAs(context, QA.comercial); await spyAudio(page);
    await page.goto(`/admin/crm/conversas?c=${convM}`); await expect(page.getByTestId("conv-title")).toHaveText(nameM, { timeout: 40_000 }); await live(page);
    await page.mouse.click(5, 5);   // gesto do usuário libera o áudio do navegador
    const before = await beeps(page);
    await inbound(convQ, `Oi, estou na fila ${runId}`);
    const toast = page.getByTestId("conv-toast").filter({ hasText: nameQ }); await expect(toast).toBeVisible({ timeout: 6_000 }); await expect(toast).toContainText(`Oi, estou na fila ${runId}`);
    await expect(page.getByTestId("conv-toast")).toHaveCount(1);                      // um aviso por mensagem
    await shot(page, "aviso-nova-mensagem");
    expect(await beeps(page)).toBeGreaterThanOrEqual(before + 2);                      // tocou (2 tons)
    await expect(page.getByTestId("conv-scope-queue")).toContainText(/\d/, { timeout: 4_000 });
    await expect.poll(() => page.title(), { timeout: 4_000 }).toMatch(/^\(\d+\) /);
    await toast.click(); await expect(page.getByTestId("conv-title")).toHaveText(nameQ);
    await expect(page.getByTestId("conv-toast").filter({ hasText: nameQ })).toHaveCount(0);
    // conversa de OUTRA pessoa não gera aviso nem som
    const b2 = await beeps(page); await inbound(convO, `Mensagem de outra pessoa ${runId}`);
    await page.waitForTimeout(2500); await expect(page.getByTestId("conv-toast").filter({ hasText: nameO })).toHaveCount(0); expect(await beeps(page)).toBe(b2);
    // mensagem da conversa que está aberta: sem aviso (a pessoa já está vendo)
    const b3 = await beeps(page); await inbound(convQ, `Segunda na mesma conversa ${runId}`);
    await expect(page.getByTestId("msg-inbound").filter({ hasText: `Segunda na mesma conversa ${runId}` })).toBeVisible({ timeout: 6_000 });
    await expect(page.getByTestId("conv-toast")).toHaveCount(0); expect(await beeps(page)).toBe(b3);
  });

  test("Configuração de som e de quem avisar: salva por usuário, vale depois de recarregar, “Nenhuma” silencia, “Só as minhas” ignora a fila", async ({ page, context }) => {
    await loginAs(context, QA.comercial); await spyAudio(page);
    await page.goto(`/admin/crm/conversas?c=${convM}`); await expect(page.getByTestId("conv-title")).toHaveText(nameM, { timeout: 40_000 }); await live(page); await page.mouse.click(5, 5);
    await page.getByTestId("conv-notify").click(); const panel = page.getByTestId("conv-notify-panel");
    await expect(panel.getByTestId("notify-sound")).toBeChecked(); await expect(panel.getByTestId("notify-scope")).toHaveValue("mine_queue");
    await shot(page, "avisos-e-som");
    const b0 = await beeps(page); await panel.getByTestId("notify-test").click(); expect(await beeps(page)).toBeGreaterThanOrEqual(b0 + 2);   // “Ouvir o som”
    await panel.getByTestId("notify-tone").selectOption("claro"); await panel.getByTestId("notify-volume").selectOption("baixo"); await panel.getByTestId("notify-sound").uncheck();
    await expect(panel.getByTestId("notify-tone")).toBeDisabled(); await page.keyboard.press("Escape");
    // som desligado: aparece o aviso na tela, sem som
    const b1 = await beeps(page); await inbound(convQ, `Sem som ${runId}`);
    await expect(page.getByTestId("conv-toast").filter({ hasText: `Sem som ${runId}` })).toBeVisible({ timeout: 6_000 }); expect(await beeps(page)).toBe(b1);
    // recarrega: as escolhas continuam
    await page.reload(); await expect(page.getByTestId("conv-title")).toHaveText(nameM, { timeout: 40_000 }); await live(page);
    await page.getByTestId("conv-notify").click();
    await expect(page.getByTestId("notify-sound")).not.toBeChecked(); await expect(page.getByTestId("notify-tone")).toHaveValue("claro"); await expect(page.getByTestId("notify-volume")).toHaveValue("baixo");
    // só as minhas: fila não avisa; nenhuma: nada avisa
    await page.getByTestId("notify-scope").selectOption("mine"); await page.keyboard.press("Escape");
    await inbound(convQ, `Fila não avisa ${runId}`); await page.waitForTimeout(2500); await expect(page.getByTestId("conv-toast")).toHaveCount(0);
    await page.getByTestId("conv-notify").click(); await page.getByTestId("notify-scope").selectOption("off"); await page.keyboard.press("Escape");
    await expect(page.getByTestId("conv-notify")).toBeVisible();
    await inbound(convQ, `Silêncio ${runId}`); await page.waitForTimeout(2500); await expect(page.getByTestId("conv-toast")).toHaveCount(0);
    // a lista continua atualizando mesmo sem aviso
    await page.getByTestId("conv-scope-queue").click(); await expect(page.getByTestId("conv-item").filter({ hasText: nameQ })).toContainText(`Silêncio ${runId}`, { timeout: 8_000 });
  });

  test("Privacidade: a notificação EXTERNA do navegador é genérica (sem nome, telefone, trecho da mensagem); a prévia interna do Hub continua completa", async ({ page, context }) => {
    await loginAs(context, QA.comercial);
    // aba em segundo plano e Notification simulada para capturar exatamente o que sairia do Hub
    await page.addInitScript(() => {
      const w = window as unknown as { __notes: { title: string; body: string; all: string }[] };
      w.__notes = [];
      Object.defineProperty(document, "hidden", { get: () => true }); Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
      class FakeNotification {
        static permission = "granted"; static requestPermission = async () => "granted";
        onclick: (() => void) | null = null;
        constructor(title: string, opts: NotificationOptions = {}) { w.__notes.push({ title, body: String(opts.body ?? ""), all: JSON.stringify([title, opts]) }); }
        close() { /* nada */ }
      }
      (window as unknown as { Notification: unknown }).Notification = FakeNotification;
    });
    await page.goto(`/admin/crm/conversas?c=${convM}`); await expect(page.getByTestId("conv-title")).toHaveText(nameM, { timeout: 40_000 }); await live(page);
    await page.getByTestId("conv-notify").click(); await page.getByTestId("notify-sound").uncheck();
    if (!(await page.getByTestId("notify-desktop").isChecked())) await page.getByTestId("notify-desktop").check();
    await page.keyboard.press("Escape");
    const phoneQ = ((await devSql(`select pc.normalized n from public.person_contacts pc join public.people p on p.id = pc.person_id where p.full_name = '${nameQ}' and pc.type = 'phone' limit 1`)) as { n: string }[])[0]?.n ?? "";
    const segredo = `Dor lombar crônica e laudo ${runId}`;
    await inbound(convQ, segredo);                                                       // conversa da fila
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __notes: unknown[] }).__notes.length)), { timeout: 8_000 }).toBeGreaterThanOrEqual(1);
    await inbound(convM, `Outro texto sigiloso ${runId}`);                               // conversa minha
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __notes: unknown[] }).__notes.length)), { timeout: 8_000 }).toBeGreaterThanOrEqual(2);
    const notes = await page.evaluate(() => (window as unknown as { __notes: { title: string; body: string; all: string }[] }).__notes);
    expect(notes.map((n) => n.title)).toEqual(expect.arrayContaining(["HP Chat — Novo atendimento na fila", "HP Chat — Nova mensagem recebida"]));
    for (const n of notes) {
      expect(n.body).toBe("Abra o Hub para ver.");
      for (const proibido of [nameQ, nameM, nameO, "Quito", "Mara", segredo, "sigiloso", "lombar", runId, phoneQ.replace(/\D/g, "").slice(-8)]) if (proibido) expect(n.all, `notificação externa vazou: ${proibido}`).not.toContain(proibido);
    }
    // o aviso INTERNO (dentro do Hub) segue mostrando nome e prévia para quem está autorizado
    await expect(page.getByTestId("conv-toast").filter({ hasText: nameQ })).toContainText(segredo);
  });

  test("Atribuição em tempo real: conversa passada para o comercial gera aviso; queda de conexão se recupera sem perder mensagem", async ({ page, context }) => {
    await loginAs(context, QA.comercial); await spyAudio(page);
    await page.goto(`/admin/crm/conversas?c=${convM}`); await expect(page.getByTestId("conv-title")).toHaveText(nameM, { timeout: 40_000 }); await live(page);
    const mgr = await signIn(QA.manager);
    expect((await api(mgr).rpc("crm_conversation_transfer", { p_conversation: convO, p_to: comId, p_keep: false })).status).toBeLessThan(300);
    const t = page.getByTestId("conv-toast").filter({ hasText: nameO }); await expect(t).toBeVisible({ timeout: 6_000 }); await expect(t).toHaveAttribute("data-kind", "assigned"); await expect(t).toContainText("Conversa atribuída a você");
    // cai a conexão: mensagem chega durante a queda e aparece quando volta
    await context.setOffline(true);
    await inbound(convM, `Durante a queda ${runId}`);
    await page.waitForTimeout(1500); await context.setOffline(false);
    await expect(page.getByTestId("msg-inbound").filter({ hasText: `Durante a queda ${runId}` })).toBeVisible({ timeout: 25_000 });
    await live(page);
    await expect(page.getByTestId("msg-inbound").filter({ hasText: `Durante a queda ${runId}` })).toHaveCount(1);
  });

  test("Permissão no tempo real: quem não é do CRM não recebe eventos de conversa", async ({ page, context }) => {
    await loginAs(context, QA.fisio); const received: string[] = [];
    await page.exposeFunction("__rt", (m: string) => received.push(m));
    await page.goto("/admin"); await page.waitForTimeout(1500);
    const res = await page.evaluate(async ({ conv, text }) => {
      const mod = await import("/src/lib/supabase.ts"); const sb = mod.supabase;
      await new Promise<void>((ok) => { const ch = sb.channel("n68-perm").on("postgres_changes", { event: "*", schema: "public", table: "crm_messages" }, (p: { new: { body?: string } }) => { void (window as unknown as { __rt: (m: string) => void }).__rt(p.new.body ?? ""); }).subscribe((s: string) => { if (s === "SUBSCRIBED") ok(); }); });
      return { conv, text };
    }, { conv: convM, text: "x" }).catch(() => null);
    test.skip(!res, "módulo do cliente não acessível neste build");
    await inbound(convM, `Secreta ${runId}`); await page.waitForTimeout(3000);
    expect(received.filter((b) => b.includes(runId))).toEqual([]);
  });
});
