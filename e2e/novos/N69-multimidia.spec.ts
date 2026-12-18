// HP Chat · Sprint 02.4 — Multimídia. Imagem, documento, áudio (voz), vídeo; limites; arquivos recebidos (baixando, grande demais, falha, tipo não exibido); armazenamento privado e consumo.
// O banco e o armazenamento são os REAIS do Dev (reserva, envio ao bucket privado, confirmação, preparo do envio). Só a chamada à função hp-chat (que falaria com a Meta) é simulada:
// ela repete o que a função faz de verdade no passo do banco (chat_send_prepare_media) e responde “aceita”. Nada é enviado à Meta. Dados próprios (runId), removidos no fim.
import { expect, test, type Page, type Route } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { ANON, SUPABASE_URL } from "../helpers";
import { api, collectErrors, devSql, loginAs, QA, runId, signIn } from "../release/helpers-release";

test.use({ timezoneId: "America/Sao_Paulo", locale: "pt-BR", viewport: { width: 1440, height: 900 }, permissions: ["microphone"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from(`%PDF-1.4\n% laudo de teste ${runId}\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

test.describe.serial("@novos Multimídia no HP Chat (Sprint 02.4)", () => {
  test.setTimeout(180_000);
  const person = `Contato Midia ${runId}`; const ph = `7${String(Date.now()).slice(-14)}`;
  let convId = ""; let mgr: Awaited<ReturnType<typeof signIn>>; let sends: Record<string, unknown>[] = []; let retries: Record<string, unknown>[] = [];
  const ids = `select id from public.people where full_name = '${person}'`;
  const clean = async () => {
    await devSql(`set session_replication_role = replica; delete from storage.objects where bucket_id = 'chat-media' and name like '%/${convId || "x"}/%'`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.chat_media where conversation_id in (select id from public.crm_conversations where person_id in (${ids}))`).catch(() => null);
    await devSql(`set session_replication_role = replica; delete from public.crm_messages where conversation_id in (select id from public.crm_conversations where person_id in (${ids}))`).catch(() => null);
    await devSql(`delete from public.crm_tasks where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.crm_conversations where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.opportunities where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.person_contacts where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.person_kinds where person_id in (${ids})`).catch(() => null);
    await devSql(`delete from public.people where full_name = '${person}'`).catch(() => null);
    await devSql(`delete from public.chat_accounts where phone_number_id = '${ph}'`).catch(() => null);
  };
  const shot = async (page: Page, name: string) => { mkdirSync("docs/hp-chat-sprint-02/img-02-4", { recursive: true }); await page.screenshot({ path: `docs/hp-chat-sprint-02/img-02-4/${name}.png` }); };
  /** Simula só a função hp-chat: faz o passo real do banco e responde como se a Meta tivesse aceitado. */
  const fakeSend = async (page: Page) => {
    await page.route("**/functions/v1/hp-chat/send", async (route) => {
      const b = route.request().postDataJSON() as Record<string, unknown>; sends.push(b);
      const p = await api(mgr).rpc("chat_send_prepare_media", { p_conversation: b.conversation_id, p_request: b.request_id, p_media: b.media_id, p_caption: (b.caption as string) ?? null });
      if (p.status >= 300) return json(route, { error: "rejected", message: p.body?.message ?? "recusado" }, 400);
      return json(route, p.body.ok ? { ok: true, message_id: p.body.message_id, status: "accepted", duplicate: p.body.duplicate } : p.body);
    });
  };
  const open = async (page: Page) => { await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("conv-title")).toHaveText(person, { timeout: 40_000 }); await expect(page.getByTestId("chat-attach")).toBeVisible({ timeout: 40_000 }); };
  const rows = (sql: string) => devSql(sql) as Promise<Record<string, unknown>[]>;

  test.afterAll(async () => { if (process.env.SUPABASE_ACCESS_TOKEN) await clean(); });

  test("fixture: contato, conversa do administrador e conta de teste do HP Chat (só no Dev)", async () => {
    test.skip(!process.env.SUPABASE_ACCESS_TOKEN, "precisa de SUPABASE_ACCESS_TOKEN para preparar fixtures");
    await clean(); mgr = await signIn(QA.manager); const g = api(mgr);
    const unitId = (await g.get("units?select=id&slug=eq.sao-paulo")).body[0].id; const pat = (await g.get("pipelines?select=id&kind=eq.patients&active=eq.true&limit=1")).body[0].id;
    const phone = `(11) 9${String(60000000 + Math.floor(Math.random() * 9e6))}`.replace(/(\d{5})(\d{4})$/, "$1-$2");
    const p = await g.rpc("create_person", { p_full_name: person, p_unit_id: unitId, p_kinds: ["lead"], p_email: `midia.${runId.toLowerCase()}@example.com`, p_phone: phone, p_notes: null, p_force: true }); expect(p.status, JSON.stringify(p.body)).toBe(200);
    const o = await g.rpc("crm_create_opportunity", { p_person_id: p.body.id, p_pipeline_id: pat, p_unit_id: unitId, p_title: `Midia ${person}`, p_value_cents: 0, p_owner: mgr.user.id, p_source: "Instagram", p_campaign: null }); expect(o.status, JSON.stringify(o.body)).toBe(200);
    const c = await g.rpc("crm_conversation_open", { p_person: p.body.id, p_opportunity: o.body, p_channel: "whatsapp" }); expect(c.status, JSON.stringify(c.body)).toBe(200); convId = c.body;
    await devSql(`insert into public.chat_accounts (org_id, unit_id, phone_number_id, waba_id, rollout) select org_id, unit_id, '${ph}', '8${ph.slice(1)}', 'team' from public.crm_conversations where id = '${convId}'`);
    await devSql(`update public.crm_conversations set last_customer_message_at = now(), last_inbound_at = now(), last_message_at = now() where id = '${convId}'`);
  });

  test("Imagem: escolher, pré-visualizar, escrever legenda, enviar; a conversa mostra a imagem e o arquivo fica no armazenamento PRIVADO", async ({ page, context }) => {
    const errors = collectErrors(page); sends = []; await loginAs(context, QA.manager); await fakeSend(page); await open(page);
    await page.getByTestId("chat-file-input").setInputFiles({ name: "exame.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByTestId("chat-staged")).toContainText("exame.png"); await expect(page.getByTestId("chat-staged")).toContainText("imagem");
    await page.getByTestId("conv-text").fill(`Resultado do exame ${runId}`); await shot(page, "01-imagem-pre-visualizacao");
    await page.getByTestId("chat-send-file").click();
    await expect(page.getByTestId("chat-staged")).toHaveCount(0, { timeout: 30_000 });
    const img = page.getByTestId("media-image").locator("img"); await expect(img).toBeVisible({ timeout: 30_000 });
    expect(await img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByTestId("msg-outbound").filter({ hasText: `Resultado do exame ${runId}` })).toBeVisible();
    expect(sends).toHaveLength(1); expect(sends[0]).toMatchObject({ kind: "media", conversation_id: convId, caption: `Resultado do exame ${runId}` });
    const r = await rows(`select status, size_bytes, mime, media_type, direction, message_id is not null as linked from public.chat_media where conversation_id = '${convId}' and media_type = 'image'`);
    expect(r).toEqual([{ status: "stored", size_bytes: PNG.length, mime: "image/png", media_type: "image", direction: "outbound", linked: true }]);
    const b = await rows(`select public from storage.buckets where id = 'chat-media'`); expect(b[0].public).toBe(false);
    // o endereço do arquivo é temporário e assinado; sem login, o endereço público não existe
    const src = await img.getAttribute("src"); expect(src).toMatch(/\/storage\/v1\/object\/sign\/chat-media\/.+token=/);
    const path = ((await rows(`select storage_path from public.chat_media where conversation_id = '${convId}' and media_type = 'image'`))[0].storage_path) as string;
    expect((await fetch(`${SUPABASE_URL}/storage/v1/object/public/chat-media/${path}`)).status).toBeGreaterThanOrEqual(400);
    expect((await fetch(`${SUPABASE_URL}/storage/v1/object/chat-media/${path}`, { headers: { apikey: ANON } })).status).toBeGreaterThanOrEqual(400);
    await page.getByTestId("media-image").click(); await expect(page.getByTestId("media-lightbox")).toBeVisible(); await shot(page, "02-imagem-ampliada"); await page.keyboard.press("Escape");
    expect(errors.filter((e) => !/hp-chat\/send|net::ERR_FAILED|fetching the script/.test(e)), errors.join("\n")).toEqual([]);
  });

  test("Quem não é do CRM não consegue o arquivo nem com o caminho exato", async () => {
    const fisio = await signIn(QA.fisio);
    const path = ((await rows(`select storage_path from public.chat_media where conversation_id = '${convId}' and media_type = 'image'`))[0].storage_path) as string;
    const s = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/chat-media/${path}`, { method: "POST", headers: { apikey: ANON, authorization: `Bearer ${fisio.access_token}`, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 60 }) });
    expect(s.status).toBeGreaterThanOrEqual(400);
    const meta = await api(fisio).get(`chat_media?select=id&conversation_id=eq.${convId}`); expect(meta.body).toEqual([]);
    const own = await fetch(`${SUPABASE_URL}/storage/v1/object/chat-media/${path}`, { headers: { apikey: ANON, authorization: `Bearer ${fisio.access_token}` } }); expect(own.status).toBeGreaterThanOrEqual(400);
  });

  test("Documento PDF: cartão com nome e tamanho; Baixar entrega exatamente o mesmo arquivo", async ({ page, context }) => {
    sends = []; await loginAs(context, QA.manager); await fakeSend(page); await open(page);
    await page.getByTestId("chat-file-input").setInputFiles({ name: "laudo final.pdf", mimeType: "application/pdf", buffer: PDF });
    await page.getByTestId("conv-text").fill(`Laudo ${runId}`); await page.getByTestId("chat-send-file").click();
    const card = page.getByTestId("media-document").filter({ hasText: "laudo final.pdf" }); await expect(card).toBeVisible({ timeout: 30_000 }); await expect(card).toContainText(/PDF · \d+ B/);
    await expect(card.getByTestId("media-open")).toBeVisible(); await shot(page, "03-documento");
    const dl = page.waitForEvent("download"); await card.getByTestId("media-download").click(); const d = await dl;
    expect(d.suggestedFilename()).toBe("laudo final.pdf");
    const stream = await d.createReadStream(); const chunks: Buffer[] = []; for await (const c of stream) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).equals(PDF)).toBe(true);
  });

  test("Recusas claras na tela: tipo não aceito, imagem acima de 5 MB e arquivo acima de 20 MB; nada é enviado", async ({ page, context }) => {
    sends = []; await loginAs(context, QA.manager); await fakeSend(page); await open(page);
    const before = ((await rows(`select count(*)::int n from public.chat_media where conversation_id = '${convId}'`))[0].n) as number;
    const input = page.getByTestId("chat-file-input");
    await input.setInputFiles({ name: "pagina.html", mimeType: "text/html", buffer: Buffer.from("<script>1</script>") });
    await expect(page.getByText(/não é aceito pelo WhatsApp/)).toBeVisible({ timeout: 10_000 });
    await input.setInputFiles({ name: "foto-grande.png", mimeType: "image/png", buffer: Buffer.alloc(5 * 1024 * 1024 + 10) });
    await expect(page.getByText(/limite para imagem é 5\.0 MB/)).toBeVisible({ timeout: 10_000 });
    await input.setInputFiles({ name: "enorme.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(20 * 1024 * 1024 + 10) });
    await expect(page.getByText(/limite para documento é 20\.0 MB/)).toBeVisible({ timeout: 10_000 }); await shot(page, "04-recusa-limite");
    await expect(page.getByTestId("chat-staged")).toHaveCount(0);
    expect(sends).toHaveLength(0); expect((await rows(`select count(*)::int n from public.chat_media where conversation_id = '${convId}'`))[0].n).toBe(before);
    // o servidor também recusa (mesmo que a tela fosse burlada): 6 MB de imagem direto no banco
    const chat = await api(mgr).rpc("chat_media_begin", { p_conversation: convId, p_filename: "x.png", p_mime: "image/png", p_size: 6 * 1024 * 1024, p_voice: false });
    expect(chat.body).toMatchObject({ ok: false, reason: "tamanho" });
  });

  test("Mensagem de voz: gravar, ouvir antes de enviar e enviar como áudio com rótulo próprio", async ({ page, context }) => {
    sends = []; await loginAs(context, QA.manager); await fakeSend(page); await open(page);
    test.skip((await page.getByTestId("chat-record").count()) === 0, "este navegador não grava em formato aceito pelo WhatsApp (o botão fica escondido de propósito)");
    await page.getByTestId("chat-record").click(); await expect(page.getByTestId("chat-recording")).toContainText(/Gravando/, { timeout: 10_000 });
    await page.waitForTimeout(2200); await shot(page, "05-gravando"); await page.getByTestId("chat-rec-stop").click();
    await expect(page.getByTestId("chat-staged")).toContainText("Mensagem de voz", { timeout: 15_000 }); await expect(page.getByTestId("conv-text")).toBeDisabled();
    await page.getByTestId("chat-send-file").click();
    await expect(page.getByTestId("media-audio").filter({ hasText: "Mensagem de voz" })).toBeVisible({ timeout: 30_000 }); await shot(page, "06-voz-enviada");
    const r = await rows(`select mime, voice, status from public.chat_media where conversation_id = '${convId}' and media_type = 'audio'`);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ voice: true, status: "stored" }); expect(String(r[0].mime)).toMatch(/^audio\/(mp4|ogg)$/);
    expect(sends[0]).toMatchObject({ kind: "media" }); expect(sends[0].caption).toBeUndefined();
  });

  test("Arquivos recebidos: baixando, grande demais (com resposta pronta), falha (tentar de novo) e tipo não exibido; o estado muda sozinho", async ({ page, context }) => {
    await loginAs(context, QA.manager); retries = [];
    const ins = async (tag: string, type: string, mime: string, status: string, cols: Record<string, string> = {}) => {
      const w = `wamid.N69.${runId}.${tag}`; const names = Object.keys(cols); const vals = Object.values(cols);
      await devSql(`insert into public.crm_messages (org_id, unit_id, conversation_id, direction, body, delivery, provider, provider_message_id, status, message_type) select org_id, unit_id, id, 'inbound', '[${type} recebido]', 'whatsapp_cloud', 'whatsapp_cloud', '${w}', 'received', '${type}' from public.crm_conversations where id = '${convId}'`);
      await devSql(`insert into public.chat_media (org_id, unit_id, conversation_id, message_id, direction, media_type, mime, provider_media_id, status, storage_path${names.map((n) => `, ${n}`).join("")}) select c.org_id, c.unit_id, c.id, (select id from public.crm_messages where provider_message_id = '${w}'), 'inbound', '${type}', '${mime}', '9${String(Date.now()).slice(-9)}${tag.length}${tag}', '${status}', c.org_id || '/n69/' || c.id || '/${tag}.bin'${vals.map((v) => `, ${v}`).join("")} from public.crm_conversations c where c.id = '${convId}'`);
    };
    await ins("d1", "document", "application/pdf", "downloading");
    await ins("g1", "video", "video/mp4", "too_large", { size_bytes: "25165824", error_text: "'Arquivo de 24.0 MB acima do limite de 20 MB.'" });
    await ins("f1", "image", "image/jpeg", "failed", { error_text: "'a Meta recusou o download do arquivo (404)'" });
    await ins("u1", "document", "application/zip", "unsupported", { filename: "'pacote.zip'", size_bytes: "2048" });
    await page.route("**/functions/v1/hp-chat/media/retry", async (route) => {
      retries.push(route.request().postDataJSON() as Record<string, unknown>);
      await devSql(`update public.chat_media set status = 'downloading', error_text = null where id = '${(route.request().postDataJSON() as { media_id: string }).media_id}'`);
      return json(route, { ok: true, done: 0, failed: 0 });
    });
    await open(page);
    await expect(page.getByTestId("media-pending")).toContainText(/Baixando documento/, { timeout: 30_000 });
    await expect(page.getByTestId("media-too-large")).toContainText(/acima do limite de 20 MB/); await expect(page.getByTestId("media-too-large")).toContainText(/24\.0 MB/);
    await expect(page.getByTestId("media-too-large")).not.toContainText(/Abra no WhatsApp/i);
    await expect(page.getByTestId("media-unsupported")).toContainText(/pacote\.zip/);
    await shot(page, "07-recebidos-estados");
    // resposta pronta
    await page.getByTestId("media-quick-reply").click(); await expect(page.getByTestId("conv-text")).toHaveValue(/passou do limite de 20 MB/);
    await page.getByTestId("conv-text").fill("");
    // tentar de novo
    await expect(page.getByTestId("media-failed")).toContainText(/Não foi possível baixar este arquivo/);
    await page.getByTestId("media-retry").click();
    await expect.poll(() => retries.length, { timeout: 15_000 }).toBe(1); expect(retries[0].media_id).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page.getByTestId("media-failed")).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("media-pending")).toHaveCount(2, { timeout: 30_000 });
    // o download termina (sem recarregar): o estado muda sozinho
    await devSql(`update public.chat_media set status = 'unsupported', size_bytes = 10 where conversation_id = '${convId}' and direction = 'inbound' and status = 'downloading'`);
    await expect(page.getByTestId("media-pending")).toHaveCount(0, { timeout: 30_000 });
  });

  test("Consumo de armazenamento: cartão do administrador, política de 90 dias com exclusão automática DESLIGADA e alertas", async ({ page, context }) => {
    await loginAs(context, QA.manager);
    await page.goto("/admin/crm/hp-chat"); await expect(page.getByTestId("hp-chat-admin")).toBeVisible({ timeout: 40_000 });
    const card = page.getByTestId("chat-storage"); await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("storage-meter")).toBeVisible(); await expect(page.getByTestId("storage-retention")).toContainText(/90 dias/); await expect(page.getByTestId("storage-retention")).toContainText(/desligada/);
    await expect(card).toContainText(/Limite por arquivo: 20\.0 MB/); await shot(page, "08-consumo");
    // alerta em 85 % (valores simulados só na tela)
    const real = await api(mgr).rpc("chat_storage_overview", {}); expect(real.status).toBe(200); const o = real.body as Record<string, unknown>;
    await page.route("**/rest/v1/rpc/chat_storage_overview", (r) => json(r, { ...o, percent: 86.4, level: "p85", used_total_bytes: 927000000, blocked: false }));
    await page.goto(`/admin/crm/conversas?c=${convId}`); await expect(page.getByTestId("conv-storage-alert")).toContainText(/85%/, { timeout: 30_000 }); await shot(page, "09-alerta-85");
  });

  test("Segurança: nenhuma rota de exclusão automática e o limite continua em 20 MB (banco)", async () => {
    const s = await rows(`select media_max_bytes, media_retention_days, media_auto_delete from public.chat_settings limit 1`);
    expect(s[0]).toMatchObject({ media_max_bytes: 20971520, media_retention_days: 90, media_auto_delete: false });
    const fns = await rows(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and p.prokind = 'f' and pg_get_functiondef(p.oid) ilike '%delete from storage.objects%'`);
    expect(fns[0].n).toBe(0);
  });
});
