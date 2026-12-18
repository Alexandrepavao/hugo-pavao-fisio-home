// Testes da Edge Function hp-chat com respostas e dados FICTÍCIOS. Nada aqui fala com a Meta nem com o Supabase.
// A parte do banco (deduplicação real, janela, opt-in, isolamento, status fora de ordem) está em supabase/tests/novos/N57_hp_chat.sql.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createHandler, INBOUND_MIME_OK, type ChatDb, type ChatStorage, type Deps } from "../../functions/hp-chat/handler";
import { publicChatConfig, readChatConfig } from "../../functions/hp-chat/config";
import { assertMediaUrl, assertWhatsAppCall, downloadMedia, friendlyError, mapTemplate, sendMessage, uploadMedia, type GraphCtx } from "../../functions/hp-chat/graph";
import { parseEvents, signBody, verifyHandshake, verifySignature, type ChatEvent } from "../../functions/hp-chat/webhook";

const APP_SECRET = "segredo-ficticio-do-app-chat-77a1"; const TOKEN = "EAAtokenficticiochat1234567890abcdef"; const VERIFY = "verificacao-chat-abc123";
const PHONE_ID = "100200300400500"; const WABA = "900100200300400";
const ENV: Record<string, string> = { WHATSAPP_APP_ID: "2366516514109325", WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_ACCESS_TOKEN: TOKEN, WHATSAPP_BUSINESS_ACCOUNT_ID: WABA,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: VERIFY, SUPABASE_URL: "https://projeto.supabase.co", MKT_RETURN_URL: "https://hub.example.com" };
const env = (o: Record<string, string> = {}) => (k: string) => ({ ...ENV, ...o })[k] ?? "";
const SECRETS = [APP_SECRET, TOKEN, VERIFY];
const CONV = "11111111-1111-4111-8111-111111111111"; const REQ = "22222222-2222-4222-8222-222222222222"; const MSG = "33333333-3333-4333-8333-333333333333"; const TPL = "44444444-4444-4444-8444-444444444444";

const msgPayload = (over: Record<string, unknown> = {}) => ({ object: "whatsapp_business_account", entry: [{ id: WABA, changes: [{ field: "messages", value: {
  messaging_product: "whatsapp", metadata: { display_phone_number: "15550001111", phone_number_id: PHONE_ID }, contacts: [{ profile: { name: "Paciente Fictícia" }, wa_id: "5511988880001" }],
  messages: [{ from: "5511988880001", id: "wamid.HBgMAAA111", timestamp: "1766000000", type: "text", text: { body: "Olá, quero marcar" } }], ...over } }] }] });

// ---------------------------------------------------------------- banco e rede simulados
const fakeDb = (over: Partial<ChatDb> = {}) => {
  const calls: string[] = []; const enq: ChatEvent[][] = [];
  const db: ChatDb = {
    enqueue: async (e) => { calls.push("enqueue"); enq.push(e); return { new: e.length, duplicates: 0, ignored: 0 }; },
    drain: async () => { calls.push("drain"); return { done: 0, failed: 0, stuck_sends: 0 }; },
    sendBegin: async () => { calls.push("begin"); return true; },
    sendAccepted: async (_i, w) => { calls.push(`accepted:${w}`); },
    sendFailed: async (_i, code) => { calls.push(`failed:${code}`); },
    templatesSync: async (_a, r) => { calls.push("templates"); return { synced: r.length }; },
    mediaPending: async () => [], mediaMark: async (id, st) => { calls.push(`media:${id}:${st}`); }, mediaQuotaOk: async () => true, ...over };
  return { db, calls, enq };
};
const prep = (over: Record<string, unknown> = {}) => ({ ok: true, duplicate: false, message_id: MSG, to: "5511988880001", phone_number_id: PHONE_ID, kind: "text", text: "Oi", template_name: null, language: null, variables: [], ...over });
const mk = (o: { db?: ChatDb; storage?: ChatStorage; fetch?: typeof fetch; prepared?: any; prepareError?: { code?: string; message: string }; envOver?: Record<string, string>; overview?: any; reply?: any; replyThrows?: boolean; resolve?: any; resolveThrows?: boolean; resolveError?: { code?: string; message: string } } = {}) => {
  const { db, calls, enq } = o.db ? { db: o.db, calls: [] as string[], enq: [] as ChatEvent[][] } : fakeDb();
  const fetches: { url: string; init: RequestInit }[] = []; const logs: string[] = []; const bg: Promise<unknown>[] = []; const rpcs: { name: string; args: any }[] = [];
  const deps: Deps = {
    env: env(o.envOver), sleep: async () => undefined, db, storage: o.storage ?? { get: async () => null, put: async () => true }, log: (m) => logs.push(m), background: (w) => { bg.push(w); },
    fetch: (o.fetch ?? (async (url: any, init: any) => { fetches.push({ url: String(url), init }); return new Response(JSON.stringify({ messages: [{ id: "wamid.SENT1" }] }), { status: 200 }); })) as typeof fetch,
    userRpc: async (_req, name, args) => {
      rpcs.push({ name, args });
      if (name === "chat_quote_resolve") { if (o.resolveThrows) throw new Error("falha de rede simulada"); return o.resolveError ? { data: null, error: o.resolveError } : { data: o.resolve ?? { ok: true, wamid: "wamid.ORIGINAL1" }, error: null }; }
      if (name === "chat_send_reply_context") { if (o.replyThrows) throw new Error("falha de rede simulada"); return { data: o.reply ?? { ok: true, wamid: "wamid.ORIGINAL1" }, error: null }; }
      if (name === "chat_send_prepare" || name === "chat_send_prepare_media") return o.prepareError ? { data: null, error: o.prepareError } : { data: o.prepared ?? prep(), error: null };
      if (name === "chat_overview") return { data: o.overview ?? { accounts: [{ id: "acc1", waba_id: WABA, phone_number_id: PHONE_ID, display_phone: "+1 555 000 1111" }], events: {} }, error: null };
      return { data: null, error: { message: "rpc desconhecida" } };
    } };
  return { handle: createHandler(deps), calls, enq, fetches, logs, bg, rpcs };
};
const signed = async (payload: unknown, secret = APP_SECRET) => { const raw = new TextEncoder().encode(JSON.stringify(payload)); return { raw, sig: await signBody(raw, secret) }; };
const post = (route: string, body: BodyInit, headers: Record<string, string> = {}) => new Request(`https://projeto.supabase.co/functions/v1/hp-chat/${route}`, { method: "POST", body, headers });
const sendReq = (b: Record<string, unknown> = {}) => post("send", JSON.stringify({ conversation_id: CONV, request_id: REQ, kind: "text", text: "Oi", ...b }), { authorization: "Bearer jwt-do-atendente" });

describe("configuração: segredos nunca saem", () => {
  it("a configuração pública só informa se o segredo existe", () => {
    const j = JSON.stringify(publicChatConfig(env()));
    for (const s of SECRETS) expect(j).not.toContain(s);
    expect(publicChatConfig(env()).filter((v) => v.secret).every((v) => v.value === null)).toBe(true);
    expect(readChatConfig(env()).version).toBe("v25.0");   // versão validada com envio real; WHATSAPP_GRAPH_API_VERSION pode trocar
    expect(readChatConfig(env({ WHATSAPP_GRAPH_API_VERSION: "27.1" })).version).toBe("v27.1");
  });
});

describe("verificação (GET) e assinatura (POST)", () => {
  it("devolve o hub.challenge só com o token certo", () => {
    const u = (t: string, c = "123456") => new URL(`https://x/webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=${c}`);
    expect(verifyHandshake(u(VERIFY), VERIFY)).toEqual({ ok: true, challenge: "123456" });
    expect(verifyHandshake(u("errado"), VERIFY).ok).toBe(false);
    expect(verifyHandshake(u(VERIFY), "").ok).toBe(false);                                    // sem token configurado, recusa
    expect(verifyHandshake(new URL(`https://x/w?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=<script>`), VERIFY).ok).toBe(false);
  });
  it("assinatura confere os bytes do corpo (igual ao HMAC da Meta)", async () => {
    const raw = new TextEncoder().encode(JSON.stringify(msgPayload())); const good = `sha256=${createHmac("sha256", APP_SECRET).update(raw).digest("hex")}`;
    expect(await verifySignature(raw, good, APP_SECRET)).toBe(true);
    expect(await verifySignature(raw, good.replace(/.$/, "0"), APP_SECRET)).toBe(false);
    expect(await verifySignature(raw, null, APP_SECRET)).toBe(false);
    expect(await verifySignature(raw, good, "")).toBe(false);
    expect(await verifySignature(new TextEncoder().encode("{}"), good, APP_SECRET)).toBe(false);
  });
});

describe("parseEvents: só o necessário, sem conteúdo bruto", () => {
  it("mensagem de texto vira um evento com chave única pela wamid", () => {
    const { events } = parseEvents(msgPayload());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ key: "m:wamid.HBgMAAA111", kind: "message", phone_number_id: PHONE_ID, payload: { from: "5511988880001", type: "text", text: "Olá, quero marcar", name: "Paciente Fictícia", ts: "1766000000" } });
  });
  it("status gera chave por wamid+estado+horário; estado desconhecido é ignorado", () => {
    const p = msgPayload({ messages: undefined, statuses: [
      { id: "wamid.OUT1", status: "delivered", timestamp: "1766000100", recipient_id: "5511988880001" },
      { id: "wamid.OUT1", status: "failed", timestamp: "1766000101", errors: [{ code: 131026, title: "Message undeliverable" }] },
      { id: "wamid.OUT1", status: "deleted", timestamp: "1766000102" }] });
    const { events, ignored } = parseEvents(p);
    expect(events.map((e) => e.key)).toEqual(["s:wamid.OUT1:delivered:1766000100", "s:wamid.OUT1:failed:1766000101"]);
    expect(events[1].payload).toMatchObject({ error_code: "131026", error_title: "Message undeliverable" }); expect(ignored).toBe(1);
  });
  it("mídia (02.4): guarda tipo, legenda e identificação do arquivo; o conteúdo bruto do aviso (outros campos) nunca é guardado", () => {
    const { events } = parseEvents(msgPayload({ messages: [{ from: "5511988880001", id: "wamid.IMG1", timestamp: "1766000000", type: "image", image: { id: "99999", caption: "legenda do arquivo", mime_type: "image/jpeg", campo_extra: "NAO-GUARDAR", url: "https://x.example/segredo" } }] }));
    expect(events[0].payload).toMatchObject({ type: "image", text: "legenda do arquivo", media: { id: "99999", mime: "image/jpeg" } });
    expect(JSON.stringify(events)).not.toContain("NAO-GUARDAR"); expect(JSON.stringify(events)).not.toContain("segredo");
  });
  it("objeto de outro produto, campo diferente e remetente inválido são ignorados", () => {
    expect(parseEvents({ object: "page", entry: [] }).events).toHaveLength(0);
    const other = msgPayload(); (other.entry[0].changes[0] as any).field = "message_template_status_update"; expect(parseEvents(other).events).toHaveLength(0);
    expect(parseEvents(msgPayload({ messages: [{ from: "abc", id: "wamid.X12345", type: "text", text: { body: "x" } }] })).events).toHaveLength(0);
  });
});

describe("webhook POST: persistir ANTES do 200", () => {
  it("assinatura inválida ou ausente → 401 e nada é gravado", async () => {
    const { handle, calls } = mk(); const { raw } = await signed(msgPayload());
    expect((await handle(post("webhook", raw, { "x-hub-signature-256": "sha256=00" }))).status).toBe(401);
    expect((await handle(post("webhook", raw))).status).toBe(401);
    expect(calls).toEqual([]);
  });
  it("sem App Secret configurado a função recusa (fail closed)", async () => {
    const { handle, calls } = mk({ envOver: { WHATSAPP_APP_SECRET: "" } }); const { raw, sig } = await signed(msgPayload());
    expect((await handle(post("webhook", raw, { "x-hub-signature-256": sig }))).status).toBe(503); expect(calls).toEqual([]);
  });
  it("só responde 200 depois que o evento foi gravado; falha ao gravar → 500 (a Meta reenvia)", async () => {
    let enqueued = false; let resolve!: () => void; const gate = new Promise<void>((r) => (resolve = r));
    const f = fakeDb({ enqueue: async () => { await gate; enqueued = true; return { new: 1, duplicates: 0, ignored: 0 }; } });
    const { handle } = mk({ db: f.db }); const { raw, sig } = await signed(msgPayload());
    let done = false; const p = handle(post("webhook", raw, { "x-hub-signature-256": sig })).then((r) => { done = true; return r; });
    await new Promise((r) => setTimeout(r, 20)); expect(done).toBe(false); expect(enqueued).toBe(false);          // ainda não respondeu: o evento não foi gravado
    resolve(); const res = await p; expect(res.status).toBe(200); expect(enqueued).toBe(true);

    const bad = mk({ db: fakeDb({ enqueue: async () => { throw new Error("banco indisponível"); } }).db });
    expect((await bad.handle(post("webhook", raw, { "x-hub-signature-256": sig }))).status).toBe(500);
  });
  it("processa em segundo plano depois de gravar e aceita a mesma notificação repetida", async () => {
    const { handle, calls, bg } = mk(); const { raw, sig } = await signed(msgPayload());
    expect((await handle(post("webhook", raw, { "x-hub-signature-256": sig }))).status).toBe(200);
    expect((await handle(post("webhook", raw, { "x-hub-signature-256": sig }))).status).toBe(200);
    await Promise.all(bg); expect(calls.filter((c) => c === "enqueue")).toHaveLength(2); expect(calls.indexOf("enqueue")).toBeLessThan(calls.indexOf("drain"));
  });
  it("corpo inválido → 400; objeto sem eventos → 200 sem gravar", async () => {
    const { handle, calls } = mk(); const raw = new TextEncoder().encode("{não é json"); const sig = await signBody(raw, APP_SECRET);
    expect((await handle(post("webhook", raw, { "x-hub-signature-256": sig }))).status).toBe(400);
    const s2 = await signed({ object: "page", entry: [] }); expect((await handle(post("webhook", s2.raw, { "x-hub-signature-256": s2.sig }))).status).toBe(200); expect(calls).toEqual([]);
  });
});

describe("envio: nunca em duplicidade e nunca 'enviada' só porque a Meta aceitou", () => {
  it("aceite da Meta vira 'accepted' (aguardando status), com o token só no cabeçalho", async () => {
    const m = mk(); const res = await m.handle(sendReq()); const j = await res.json();
    expect(j).toMatchObject({ ok: true, status: "accepted" }); expect(m.calls).toEqual(["begin", "accepted:wamid.SENT1"]);
    expect(m.fetches).toHaveLength(1); const h = m.fetches[0].init.headers as Record<string, string>; expect(h.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(m.fetches[0].url).toContain(`/${PHONE_ID}/messages`); expect(m.fetches[0].url).not.toContain(TOKEN); expect(JSON.stringify(j)).not.toContain(TOKEN);
    expect(JSON.parse(String(m.fetches[0].init.body))).toMatchObject({ messaging_product: "whatsapp", to: "5511988880001", type: "text", text: { body: "Oi" } });
  });
  it("solicitação repetida (mesmo request_id) devolve a existente sem chamar a Meta", async () => {
    const m = mk({ prepared: { ok: true, duplicate: true, message_id: MSG, status: "accepted" } }); const j = await (await m.handle(sendReq())).json();
    expect(j).toMatchObject({ ok: true, duplicate: true }); expect(m.fetches).toHaveLength(0); expect(m.calls).toEqual([]);
  });
  it("se outra chamada já assumiu o envio (begin falso), não chama a Meta", async () => {
    const f = fakeDb({ sendBegin: async () => false }); const m = mk({ db: f.db }); const j = await (await m.handle(sendReq())).json();
    expect(j).toMatchObject({ ok: true, duplicate: true }); expect(m.fetches).toHaveLength(0);
  });
  it("bloqueios do banco (janela fechada, sem opt-in, descadastro) não chamam a Meta", async () => {
    for (const reason of ["janela_fechada", "sem_autorizacao", "descadastrado"]) {
      const m = mk({ prepared: { ok: false, reason, message: "bloqueado" } }); const j = await (await m.handle(sendReq())).json();
      expect(j).toMatchObject({ ok: false, reason }); expect(m.fetches).toHaveLength(0);
    }
  });
  it("erro de rede/timeout: UMA tentativa só, mensagem marcada como não confirmada (sem reenvio automático)", async () => {
    let n = 0; const m = mk({ fetch: (async () => { n++; throw new TypeError("fetch failed"); }) as unknown as typeof fetch });
    const j = await (await m.handle(sendReq())).json(); expect(n).toBe(1); expect(j).toMatchObject({ ok: false, reason: "nao_confirmada" }); expect(m.calls).toEqual(["begin", "failed:nao_confirmada"]);
  });
  it("5xx da Meta: UMA tentativa, não confirmada; 4xx: recusa definitiva com texto em português", async () => {
    let n = 0; const m5 = mk({ fetch: (async () => { n++; return new Response("{}", { status: 503 }); }) as unknown as typeof fetch });
    expect((await (await m5.handle(sendReq())).json()).reason).toBe("nao_confirmada"); expect(n).toBe(1);
    const m4 = mk({ fetch: (async () => new Response(JSON.stringify({ error: { code: 131030, message: "Recipient phone number not in allowed list +5511988880001" } }), { status: 400 })) as unknown as typeof fetch });
    const j = await (await m4.handle(sendReq())).json(); expect(j.reason).toBe("131030"); expect(j.message).toContain("lista de destinatários"); expect(JSON.stringify(j)).not.toContain("5511988880001");
  });
  it("modelo de utilidade vai com os parâmetros do corpo", async () => {
    const m = mk({ prepared: prep({ kind: "template", text: "Olá Ana", template_name: "confirmacao", language: "pt_BR", variables: ["Ana", "10h"] }) });
    await m.handle(sendReq({ kind: "template", template_id: TPL, variables: ["Ana", "10h"] }));
    expect(JSON.parse(String(m.fetches[0].init.body))).toMatchObject({ type: "template", template: { name: "confirmacao", language: { code: "pt_BR" }, components: [{ type: "body", parameters: [{ type: "text", text: "Ana" }, { type: "text", text: "10h" }] }] } });
  });
  it("sem login → 401; sem permissão → 403; sem credenciais → não chama o banco nem a Meta", async () => {
    const m = mk(); expect((await m.handle(post("send", JSON.stringify({ conversation_id: CONV, request_id: REQ, kind: "text", text: "x" })))).status).toBe(401);
    const forbid = mk({ prepareError: { code: "42501", message: "entre na conversa para responder" } }); expect((await forbid.handle(sendReq())).status).toBe(403); expect(forbid.fetches).toHaveLength(0);
    const off = mk({ envOver: { WHATSAPP_ACCESS_TOKEN: "" } }); expect(await (await off.handle(sendReq())).json()).toMatchObject({ ok: false, reason: "nao_configurado" }); expect(off.fetches).toHaveLength(0);
    expect((await mk().handle(sendReq({ request_id: "x" }))).status).toBe(400);
  });
  it("número da conta diferente do configurado no servidor: recusa sem chamar a Meta", async () => {
    const m = mk({ envOver: { WHATSAPP_PHONE_NUMBER_ID: "999999999" } }); const j = await (await m.handle(sendReq())).json();
    expect(j).toMatchObject({ ok: false, reason: "numero" }); expect(m.fetches).toHaveLength(0); expect(m.calls).toEqual(["failed:numero"]);
  });
});

describe("rotas de administração", () => {
  it("só administrador (o banco recusa os demais) e a resposta nunca traz segredo", async () => {
    const m = mk(); const res = await m.handle(new Request("https://projeto.supabase.co/functions/v1/hp-chat/status", { headers: { authorization: "Bearer x" } })); const t = await res.text();
    expect(res.status).toBe(200); for (const s of SECRETS) expect(t).not.toContain(s); expect(t).toContain("/functions/v1/hp-chat/webhook");
    const sem = await m.handle(new Request("https://projeto.supabase.co/functions/v1/hp-chat/status")); expect(sem.status).toBe(401);
  });
  it("sincronização de modelos lê só a conta configurada e grava no espelho", async () => {
    const pages: string[] = [];
    const f = (async (url: any) => { pages.push(String(url)); return new Response(JSON.stringify({ data: [{ name: "confirmacao", language: "pt_BR", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Olá {{1}}, sua consulta é às {{2}}." }] }] }), { status: 200 }); }) as unknown as typeof fetch;
    const m = mk({ fetch: f }); const res = await m.handle(post("templates/sync", "{}", { authorization: "Bearer x" })); const j = await res.json();
    expect(j).toMatchObject({ ok: true, synced: 1, eligible: 1 }); expect(pages[0]).toContain(`/${WABA}/message_templates`); expect(pages[0]).not.toContain(TOKEN);
  });
});

describe("graph: lista fechada de endereços e mapeamento de modelos", () => {
  it("só envio de mensagem (POST) e leitura de conta/modelos/inscrição (GET)", () => {
    expect(() => assertWhatsAppCall("POST", `https://graph.facebook.com/v26.0/${PHONE_ID}/messages`)).not.toThrow();
    expect(() => assertWhatsAppCall("GET", `https://graph.facebook.com/v26.0/${WABA}/message_templates`)).not.toThrow();
    expect(() => assertWhatsAppCall("POST", `https://graph.facebook.com/v26.0/act_123456/campaigns`)).toThrow();
    expect(() => assertWhatsAppCall("POST", `https://graph.facebook.com/v26.0/${WABA}/message_templates`)).toThrow();
    expect(() => assertWhatsAppCall("DELETE", `https://graph.facebook.com/v26.0/${PHONE_ID}`)).toThrow();
    expect(() => assertWhatsAppCall("POST", `https://evil.example.com/v26.0/${PHONE_ID}/messages`)).toThrow();
    expect(() => assertWhatsAppCall("POST", `http://graph.facebook.com/v26.0/${PHONE_ID}/messages`)).toThrow();
  });
  it("sendMessage não repete e não vaza o token em erro de rede", async () => {
    let n = 0; const g: GraphCtx = { fetch: (async () => { n++; throw new Error(`falhou ${TOKEN}`); }) as unknown as typeof fetch, sleep: async () => undefined, version: "v26.0", token: TOKEN, appSecret: APP_SECRET, secrets: SECRETS };
    const r = await sendMessage(g, PHONE_ID, { to: "5511988880001" }); expect(n).toBe(1); expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain(TOKEN);
  });
  it("erros conhecidos viram texto em português sem eco do texto da Meta", () => {
    expect(friendlyError({ status: 400, code: "131047", subcode: null, message: "x" }).code).toBe("janela_fechada");
    expect(friendlyError({ status: 401, code: "190", subcode: null, message: "x" }).code).toBe("credencial");
  });
  it("modelos: só corpo com variáveis numeradas e sem mídia/botão dinâmico são suportados", () => {
    expect(mapTemplate({ name: "a_b", language: "pt_BR", status: "approved", category: "utility", components: [{ type: "BODY", text: "Oi {{1}} e {{2}}" }] })).toMatchObject({ variable_count: 2, supported: true, status: "APPROVED", category: "UTILITY" });
    expect(mapTemplate({ name: "x", language: "pt_BR", status: "APPROVED", category: "UTILITY", components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Oi" }] })?.supported).toBe(false);
    expect(mapTemplate({ name: "x", language: "pt_BR", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Oi {{nome}}" }] })?.supported).toBe(false);
    expect(mapTemplate({ name: "x", language: "pt_BR", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Oi {{2}}" }] })?.supported).toBe(false);
    expect(mapTemplate({ name: "Nome Inválido", language: "pt_BR", components: [] })).toBeNull();
  });
});

// =============================================================== Sprint 02.4 — arquivos (imagem, documento, vídeo, áudio)
const MEDIA_ID = "55555555-5555-4555-8555-555555555555";
const prepMedia = (over: Record<string, unknown> = {}) => ({ ok: true, duplicate: false, message_id: MSG, to: "5511988880001", phone_number_id: PHONE_ID, kind: "media", caption: null,
  media: { id: MEDIA_ID, type: "image", mime: "image/jpeg", filename: "foto.jpg", path: "org/unit/conv/arquivo.jpg", size: 1234, voice: false }, ...over });
const mediaReq = (b: Record<string, unknown> = {}) => post("send", JSON.stringify({ conversation_id: CONV, request_id: REQ, kind: "media", media_id: MEDIA_ID, ...b }), { authorization: "Bearer jwt-do-atendente" });
const gctx = (f: typeof fetch): GraphCtx => ({ fetch: f, sleep: async () => undefined, version: "v25.0", token: TOKEN, appSecret: APP_SECRET, secrets: SECRETS });
const BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

describe("arquivos recebidos: o aviso identifica o arquivo, mas não carrega conteúdo", () => {
  const withMsg = (m: Record<string, unknown>) => parseEvents(msgPayload({ messages: [{ from: "5511988880001", id: "wamid.HBgMBBB222", timestamp: "1766000000", ...m }] })).events[0].payload as any;
  it("imagem com legenda: guarda tipo, legenda e identificação (id, tipo MIME, hash)", () => {
    const p = withMsg({ type: "image", image: { id: "123456789012", mime_type: "image/jpeg", sha256: "abc=", caption: "Exame de ontem" } });
    expect(p.type).toBe("image"); expect(p.text).toBe("Exame de ontem");
    expect(p.media).toEqual({ id: "123456789012", mime: "image/jpeg", sha256: "abc=", filename: null, voice: false });
  });
  it("documento traz o nome; áudio de voz é marcado; figurinha não tem legenda", () => {
    expect(withMsg({ type: "document", document: { id: "123456789013", mime_type: "application/pdf", filename: "laudo.pdf" } }).media.filename).toBe("laudo.pdf");
    expect(withMsg({ type: "audio", audio: { id: "123456789014", mime_type: "audio/ogg; codecs=opus", voice: true } }).media.voice).toBe(true);
    const st = withMsg({ type: "sticker", sticker: { id: "123456789015", mime_type: "image/webp", caption: "x" } }); expect(st.text).toBeNull(); expect(st.media.id).toBe("123456789015");
  });
  it("identificador de arquivo inválido: registra só o tipo, sem arquivo para baixar", () => {
    const p = withMsg({ type: "image", image: { id: "../../etc/passwd", mime_type: "image/jpeg" } }); expect(p.media).toBeUndefined();
  });
  it("texto continua igual (sem chave media)", () => { expect("media" in withMsg({ type: "text", text: { body: "oi" } })).toBe(false); });
});

describe("arquivos: endereços e transferência (sem Meta de verdade)", () => {
  it("só a rota de upload do próprio número e só endereços da Meta para baixar", () => {
    expect(() => assertWhatsAppCall("POST", `https://graph.facebook.com/v25.0/${PHONE_ID}/media`)).not.toThrow();
    expect(() => assertWhatsAppCall("DELETE", `https://graph.facebook.com/v25.0/123456789012`)).toThrow();
    expect(() => assertMediaUrl("https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1")).not.toThrow();
    for (const bad of ["http://lookaside.fbsbx.com/x", "https://evil.example.com/x", "https://fbsbx.com.evil.com/x", "https://169.254.169.254/latest/meta-data"]) expect(() => assertMediaUrl(bad), bad).toThrow();
  });
  it("upload: manda multipart com o token no cabeçalho e devolve o id", async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const f = (async (url: any, init: any) => { seen = { url: String(url), init }; return new Response(JSON.stringify({ id: "987654321098" }), { status: 200 }); }) as typeof fetch;
    const r = await uploadMedia(gctx(f), PHONE_ID, BYTES, "image/jpeg", "foto.jpg");
    expect(r).toEqual({ ok: true, id: "987654321098" });
    expect(seen!.init.body).toBeInstanceOf(FormData); expect((seen!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect((seen!.init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();       // o limite do multipart é definido pelo próprio fetch
  });
  it("upload recusado pela Meta vira mensagem em português (sem texto original)", async () => {
    const f = (async () => new Response(JSON.stringify({ error: { code: 131053, message: "Media upload error 5511999990000" } }), { status: 400 })) as typeof fetch;
    const r = await uploadMedia(gctx(f), PHONE_ID, BYTES, "image/jpeg", "foto.jpg");
    expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain("5511999990000");
  });
  it("download: consulta o endereço, baixa com o token e entrega os bytes", async () => {
    const calls: string[] = [];
    const f = (async (url: any, init: any) => { calls.push(String(url)); return String(url).includes("graph.facebook.com")
      ? new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1", mime_type: "image/jpeg", sha256: "h", file_size: 8 }), { status: 200 })
      : new Response(BYTES, { status: 200, headers: { "content-length": "8" } }); }) as typeof fetch;
    const r = await downloadMedia(gctx(f), "123456789012", 1000);
    expect(r.ok).toBe(true); if (r.ok) { expect([...r.bytes]).toEqual([...BYTES]); expect(r.mime).toBe("image/jpeg"); }
    expect(calls[1]).toContain("lookaside.fbsbx.com");
  });
  it("download: acima do limite informado pela Meta não baixa nada; acima do limite durante a leitura também para", async () => {
    let downloaded = false;
    const big = (async (url: any) => { if (String(url).includes("graph.facebook.com")) return new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/a", mime_type: "video/mp4", file_size: 30_000_000 }), { status: 200 }); downloaded = true; return new Response(BYTES); }) as typeof fetch;
    const r = await downloadMedia(gctx(big), "123456789012", 20 * 1024 * 1024);
    expect(r).toMatchObject({ ok: false, reason: "too_large", size: 30_000_000 }); expect(downloaded).toBe(false);
    const lying = (async (url: any) => String(url).includes("graph.facebook.com") ? new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/a", mime_type: "video/mp4", file_size: 4 }), { status: 200 })
      : new Response(new Uint8Array(64))) as typeof fetch;
    expect(await downloadMedia(gctx(lying), "123456789012", 32)).toMatchObject({ ok: false, reason: "too_large" });
  });
  it("download: redirecionamento para fora da Meta é recusado", async () => {
    const f = (async (url: any) => String(url).includes("graph.facebook.com") ? new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/a", mime_type: "image/jpeg", file_size: 8 }), { status: 200 })
      : new Response(null, { status: 302, headers: { location: "https://evil.example.com/x" } })) as typeof fetch;
    const r = await downloadMedia(gctx(f), "123456789012", 1000); expect(r.ok).toBe(false);
  });
  it("tipos de arquivo recebido que o Hub guarda: imagens, áudio, vídeo, PDF e Office; nada ativo (html, svg, executável)", () => {
    for (const ok of ["image/jpeg", "image/png", "image/webp", "audio/ogg", "audio/mp4", "video/mp4", "application/pdf", "text/plain"]) expect(INBOUND_MIME_OK.test(ok), ok).toBe(true);
    for (const bad of ["text/html", "image/svg+xml", "application/x-msdownload", "application/javascript", "application/zip"]) expect(INBOUND_MIME_OK.test(bad), bad).toBe(false);
  });
});

describe("envio de arquivo (POST /send kind=media)", () => {
  const uploadThenSend = (calls: { url: string; body?: any }[], over: { upload?: Response; send?: Response } = {}) => (async (url: any, init: any) => {
    const u = String(url); calls.push({ url: u, body: init?.body instanceof FormData ? "form" : init?.body ? JSON.parse(init.body) : undefined });
    if (new URL(u).pathname.endsWith("/media")) return over.upload ?? new Response(JSON.stringify({ id: "987654321098" }), { status: 200 });
    return over.send ?? new Response(JSON.stringify({ messages: [{ id: "wamid.SENTMEDIA1" }] }), { status: 200 });
  }) as typeof fetch;

  it("lê do armazenamento, sobe para a Meta, envia a mensagem com o id e registra aceita", async () => {
    const calls: { url: string; body?: any }[] = []; const got: string[] = []; const { db, calls: dbCalls } = fakeDb();
    const h = mk({ db, prepared: prepMedia({ caption: "Exame" }), fetch: uploadThenSend(calls), storage: { get: async (p) => { got.push(p); return BYTES; }, put: async () => true } });
    const res = await h.handle(mediaReq({ caption: "Exame" }));
    expect(await res.json()).toMatchObject({ ok: true, status: "accepted" }); expect(got).toEqual(["org/unit/conv/arquivo.jpg"]);
    expect(calls[0].url).toContain(`/${PHONE_ID}/media`); expect(calls[0].body).toBe("form");
    expect(calls[1].body).toMatchObject({ type: "image", image: { id: "987654321098", caption: "Exame" } });
    expect(dbCalls).toContain("accepted:wamid.SENTMEDIA1");
  });
  it("documento leva o nome; áudio nunca leva legenda", async () => {
    const calls: { url: string; body?: any }[] = [];
    let h = mk({ prepared: prepMedia({ caption: "Laudo", media: { ...prepMedia().media, type: "document", mime: "application/pdf", filename: "laudo.pdf" } }), fetch: uploadThenSend(calls), storage: { get: async () => BYTES, put: async () => true } });
    await h.handle(mediaReq()); expect(calls[1].body.document).toEqual({ id: "987654321098", caption: "Laudo", filename: "laudo.pdf" });
    calls.length = 0;
    h = mk({ prepared: prepMedia({ caption: "x", media: { ...prepMedia().media, type: "audio", mime: "audio/mp4", filename: "voz.m4a", voice: true } }), fetch: uploadThenSend(calls), storage: { get: async () => BYTES, put: async () => true } });
    await h.handle(mediaReq()); expect(calls[1].body.audio).toEqual({ id: "987654321098" });
  });
  it("falha no upload: a mensagem NÃO é enviada e fica registrada como falha definitiva", async () => {
    const calls: { url: string; body?: any }[] = []; const { db, calls: dbCalls } = fakeDb();
    const h = mk({ db, prepared: prepMedia(), fetch: uploadThenSend(calls, { upload: new Response(JSON.stringify({ error: { code: 131053, message: "x" } }), { status: 400 }) }), storage: { get: async () => BYTES, put: async () => true } });
    const j = await (await h.handle(mediaReq())).json() as any;
    expect(j.ok).toBe(false); expect(calls.filter((c) => new URL(c.url).pathname.endsWith("/messages"))).toHaveLength(0); expect(dbCalls.some((c) => c.startsWith("failed:"))).toBe(true);
  });
  it("arquivo ausente no armazenamento: falha sem chamar a Meta", async () => {
    const calls: { url: string; body?: any }[] = []; const { db, calls: dbCalls } = fakeDb();
    const h = mk({ db, prepared: prepMedia(), fetch: uploadThenSend(calls), storage: { get: async () => null, put: async () => true } });
    expect((await (await h.handle(mediaReq())).json() as any).ok).toBe(false); expect(calls).toHaveLength(0); expect(dbCalls).toContain("failed:midia");
  });
  it("recusa do banco (sem assumir, janela fechada, limite) não chega à Meta; identificador de arquivo inválido é 400", async () => {
    const calls: { url: string; body?: any }[] = [];
    const h = mk({ prepared: { ok: false, reason: "janela_fechada", message: "Janela fechada." }, fetch: uploadThenSend(calls) });
    expect(await (await h.handle(mediaReq())).json()).toMatchObject({ ok: false, reason: "janela_fechada" }); expect(calls).toHaveLength(0);
    expect((await mk().handle(mediaReq({ media_id: "nao-e-uuid" }))).status).toBe(400);
  });
  it("mesmo clique duas vezes (duplicado) não envia de novo", async () => {
    const calls: { url: string; body?: any }[] = [];
    const h = mk({ prepared: { ok: true, duplicate: true, message_id: MSG, status: "accepted" }, fetch: uploadThenSend(calls) });
    expect(await (await h.handle(mediaReq())).json()).toMatchObject({ ok: true, duplicate: true }); expect(calls).toHaveLength(0);
  });
});

describe("recebimento: processamento dos arquivos pendentes", () => {
  const item = { id: "a1", type: "image", mime: "image/jpeg", provider_media_id: "123456789012", path: "org/unit/conv/a1.jpg", org_id: "org1" };
  const metaFetch = (mime: string, size = 8, body: Uint8Array = BYTES) => (async (url: any) => String(url).includes("graph.facebook.com")
    ? new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/a", mime_type: mime, file_size: size }), { status: 200 }) : new Response(body, { status: 200 })) as typeof fetch;
  const run = async (db: ChatDb, fetchFn: typeof fetch, storage?: ChatStorage) => {
    const h = mk({ db, fetch: fetchFn, storage, overview: undefined });
    const res = await h.handle(new Request("https://projeto.supabase.co/functions/v1/hp-chat/process", { method: "POST", headers: { authorization: "Bearer jwt-admin" } })); return { j: await res.json() as any, h };
  };
  it("baixa, guarda no armazenamento privado e marca como pronto", async () => {
    const put: string[] = []; const { db, calls } = fakeDb({ mediaPending: async () => [item] });
    const { j } = await run(db, metaFetch("image/jpeg"), { get: async () => null, put: async (p) => { put.push(p); return true; } });
    expect(j.media).toEqual({ done: 1, failed: 0 }); expect(put).toEqual([item.path]); expect(calls).toContain("media:a1:stored");
  });
  it("acima de 20 MB: só registra (nada é baixado nem guardado)", async () => {
    const put: string[] = []; const { db, calls } = fakeDb({ mediaPending: async () => [item] });
    await run(db, metaFetch("video/mp4", 25_000_000), { get: async () => null, put: async (p) => { put.push(p); return true; } });
    expect(calls).toContain("media:a1:too_large"); expect(put).toHaveLength(0);
  });
  it("tipo que o Hub não exibe: marcado como não suportado e não guardado", async () => {
    const put: string[] = []; const { db, calls } = fakeDb({ mediaPending: async () => [item] });
    await run(db, metaFetch("text/html"), { get: async () => null, put: async (p) => { put.push(p); return true; } });
    expect(calls).toContain("media:a1:unsupported"); expect(put).toHaveLength(0);
  });
  it("armazenamento cheio: não guarda e marca falha; falha ao guardar também", async () => {
    const put: string[] = []; let { db, calls } = fakeDb({ mediaPending: async () => [item], mediaQuotaOk: async () => false });
    await run(db, metaFetch("image/jpeg"), { get: async () => null, put: async (p) => { put.push(p); return true; } });
    expect(calls).toContain("media:a1:failed"); expect(put).toHaveLength(0);
    ({ db, calls } = fakeDb({ mediaPending: async () => [item] }));
    await run(db, metaFetch("image/jpeg"), { get: async () => null, put: async () => false }); expect(calls).toContain("media:a1:failed");
  });
  it("um arquivo com erro não impede os outros", async () => {
    const two = [item, { ...item, id: "a2", provider_media_id: "123456789099", path: "org/unit/conv/a2.jpg" }]; let n = 0;
    const f = (async (url: any) => { if (String(url).includes("graph.facebook.com")) { n++; if (n <= 2) return new Response(JSON.stringify({ error: { code: 100, message: "x" } }), { status: 400 }); return new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/a", mime_type: "image/jpeg", file_size: 8 }), { status: 200 }); } return new Response(BYTES); }) as typeof fetch;
    const { db, calls } = fakeDb({ mediaPending: async () => two });
    await run(db, f, { get: async () => null, put: async () => true });
    expect(calls).toContain("media:a1:failed"); expect(calls).toContain("media:a2:stored");
  });
  it("tentar de novo: o banco decide quem pode; sem permissão não baixa nada", async () => {
    const calls: string[] = [];
    const h = mk({ fetch: (async (u: any) => { calls.push(String(u)); return new Response("{}", { status: 200 }); }) as typeof fetch });
    const r = await h.handle(new Request("https://projeto.supabase.co/functions/v1/hp-chat/media/retry", { method: "POST", body: JSON.stringify({ media_id: MEDIA_ID }), headers: { authorization: "Bearer jwt" } }));
    expect(r.status).toBe(400); expect(calls).toHaveLength(0);       // rpc desconhecida no teste = rejeitada
    expect((await h.handle(new Request("https://projeto.supabase.co/functions/v1/hp-chat/media/retry", { method: "POST", body: "{}", headers: { authorization: "Bearer jwt" } }))).status).toBe(400);
  });
});

describe("citação (responder a uma mensagem específica)", () => {
  const ORIG = "99999999-9999-4999-8999-999999999999";
  const ctx = (m: ReturnType<typeof mk>) => JSON.parse(String(m.fetches[0].init.body));
  const noPrepare = (m: ReturnType<typeof mk>) => m.rpcs.every((r) => r.name === "chat_quote_resolve");
  it("texto: confere a original ANTES, monta o pedido com context.message_id e só então grava a citação", async () => {
    const m = mk(); const j = await (await m.handle(sendReq({ reply_to: ORIG }))).json();
    expect(j).toMatchObject({ ok: true, status: "accepted" });
    expect(m.rpcs.map((r) => r.name)).toEqual(["chat_quote_resolve", "chat_send_prepare", "chat_send_reply_context"]);   // ordem: resolver → criar a mensagem → gravar
    expect(m.rpcs[0].args).toEqual({ p_conversation: CONV, p_reply_to: ORIG });
    expect(m.rpcs[2].args).toEqual({ p_message: MSG, p_reply_to: ORIG });
    expect(ctx(m)).toMatchObject({ type: "text", text: { body: "Oi" }, context: { message_id: "wamid.ORIGINAL1" } });
  });
  it("sem reply_to: nenhuma chamada de citação e nenhum context", async () => {
    const m = mk(); await m.handle(sendReq());
    expect(m.rpcs.some((r) => /quote|reply_context/.test(r.name))).toBe(false); expect(ctx(m)).not.toHaveProperty("context");
  });
  it.each([
    ["nota interna", { ok: false, reason: "nota", message: "Notas internas não podem ser citadas." }],
    ["mensagem sem identificador do WhatsApp", { ok: false, reason: "sem_identificador", message: "Sem identificador." }],
    ["original de outra conversa", { ok: false, reason: "original", message: "Não encontrada." }],
    ["identificador suspeito", { ok: true, wamid: "x y; <script>" }],
    ["resposta sem identificador", { ok: true, wamid: null }],
  ])("%s: NADA é criado nem enviado; devolve citacao para a tela pedir confirmação", async (_n, resolve) => {
    const m = mk({ resolve }); const j = await (await m.handle(sendReq({ reply_to: ORIG }))).json();
    expect(j).toMatchObject({ ok: false, reason: "citacao", quote_failed: true }); expect(j).not.toHaveProperty("message_id");
    expect(noPrepare(m)).toBe(true); expect(m.fetches).toHaveLength(0); expect(m.calls).not.toContain("begin");
  });
  it("falha de rede ao preparar a citação: nada é criado nem enviado, e o log não vaza segredo", async () => {
    const m = mk({ resolveThrows: true }); const j = await (await m.handle(sendReq({ reply_to: ORIG }))).json();
    expect(j).toMatchObject({ ok: false, reason: "citacao", quote_failed: true }); expect(noPrepare(m)).toBe(true); expect(m.fetches).toHaveLength(0); expect(m.logs.join(" ")).not.toContain(TOKEN);
  });
  it("sem permissão na conversa: 403, nada é enviado", async () => {
    const m = mk({ resolveError: { code: "42501", message: "sem acesso" } }); const r = await m.handle(sendReq({ reply_to: ORIG }));
    expect(r.status).toBe(403); expect(m.fetches).toHaveLength(0);
  });
  it("após a confirmação (sem_citacao: true) envia o texto normal, sem context e sem tocar na citação", async () => {
    const m = mk({ resolve: { ok: false, reason: "nota" } }); const j = await (await m.handle(sendReq({ reply_to: ORIG, sem_citacao: true }))).json();
    expect(j).toMatchObject({ ok: true, status: "accepted" }); expect(m.rpcs.map((r) => r.name)).toEqual(["chat_send_prepare"]); expect(ctx(m)).not.toHaveProperty("context");
  });
  it("não consegue GRAVAR a citação: a mensagem NÃO sai (falha registrada) e a tela pede confirmação; nada vai à Meta", async () => {
    const m = mk({ reply: { ok: false, reason: "original" } }); const j = await (await m.handle(sendReq({ reply_to: ORIG }))).json();
    expect(j).toMatchObject({ ok: false, reason: "citacao", quote_failed: true, message_id: MSG }); expect(m.fetches).toHaveLength(0); expect(m.calls).toContain("failed:citacao");
  });
  it("gravar a citação dá erro de rede: mesma coisa, sem vazar segredo", async () => {
    const m = mk({ replyThrows: true }); const j = await (await m.handle(sendReq({ reply_to: ORIG }))).json();
    expect(j).toMatchObject({ ok: false, reason: "citacao", quote_failed: true }); expect(m.fetches).toHaveLength(0); expect(m.calls).toContain("failed:citacao"); expect(m.logs.join(" ")).not.toContain(TOKEN);
  });
  it("o banco devolve outro identificador na gravação: não confia, não envia", async () => {
    const m = mk({ reply: { ok: true, wamid: "wamid.OUTRO999" } }); const j = await (await m.handle(sendReq({ reply_to: ORIG }))).json();
    expect(j).toMatchObject({ ok: false, reason: "citacao" }); expect(m.fetches).toHaveLength(0);
  });
  it("a Meta recusa o pedido com citação: a mensagem fica como falha (não consta como enviada)", async () => {
    const m = mk({ fetch: (async () => new Response(JSON.stringify({ error: { code: 131009, message: "Parameter value is not valid" } }), { status: 400 })) as typeof fetch });
    const j = await (await m.handle(sendReq({ reply_to: ORIG }))).json();
    expect(j.ok).toBe(false); expect(m.calls.some((c) => c.startsWith("accepted"))).toBe(false); expect(m.calls.some((c) => c.startsWith("failed:"))).toBe(true);
  });
  it("reply_to que não é UUID: trata como citação não preparada (não envia)", async () => {
    const m = mk(); const j = await (await m.handle(sendReq({ reply_to: "wamid.QUALQUER; drop table" }))).json();
    expect(j).toMatchObject({ ok: false, reason: "citacao" }); expect(m.rpcs).toHaveLength(0); expect(m.fetches).toHaveLength(0);
  });
  it("modelo (template) não leva citação", async () => {
    const m = mk({ prepared: prep({ kind: "template", template_name: "lembrete", language: "pt_BR" }) });
    await m.handle(post("send", JSON.stringify({ conversation_id: CONV, request_id: REQ, kind: "template", template_id: ORIG, variables: [], reply_to: ORIG }), { authorization: "Bearer jwt-do-atendente" }));
    expect(m.rpcs.some((r) => /quote|reply_context/.test(r.name))).toBe(false);
  });
  it("arquivo: a citação vale também para mídia, resolvida antes do upload", async () => {
    const MEDIA = "55555555-5555-4555-8555-555555555555";
    const prepared = { ok: true, duplicate: false, message_id: MSG, to: "5511988880001", phone_number_id: PHONE_ID, kind: "media", caption: null, media: { id: MEDIA, type: "image", mime: "image/png", filename: "a.png", path: "o/u/c/a.png", size: 8, voice: false } };
    const calls: { url: string; body: any }[] = [];
    const f = (async (url: any, init: any) => { const path = new URL(String(url)).pathname; calls.push({ url: path, body: init.body }); return new Response(JSON.stringify(path.endsWith("/media") ? { id: "987654321098" } : { messages: [{ id: "wamid.SENT2" }] }), { status: 200 }); }) as typeof fetch;
    const m = mk({ prepared, fetch: f, storage: { get: async () => new Uint8Array([1, 2, 3]), put: async () => true } });
    const j = await (await m.handle(post("send", JSON.stringify({ conversation_id: CONV, request_id: REQ, kind: "media", media_id: MEDIA, reply_to: ORIG }), { authorization: "Bearer jwt" }))).json();
    expect(j).toMatchObject({ ok: true }); expect(JSON.parse(String(calls[calls.length - 1].body))).toMatchObject({ type: "image", context: { message_id: "wamid.ORIGINAL1" } });
    const bad = mk({ prepared, resolve: { ok: false, reason: "nota" }, fetch: f, storage: { get: async () => new Uint8Array([1]), put: async () => true } }); calls.length = 0;
    const j2 = await (await bad.handle(post("send", JSON.stringify({ conversation_id: CONV, request_id: REQ, kind: "media", media_id: MEDIA, reply_to: ORIG }), { authorization: "Bearer jwt" }))).json();
    expect(j2).toMatchObject({ ok: false, reason: "citacao" }); expect(calls).toHaveLength(0);                 // nada subiu à Meta
  });
});

describe("recebimento: citação feita pelo contato", () => {
  it("o identificador da mensagem citada (context.id) vai para o evento como reply_to", () => {
    const { events } = parseEvents(msgPayload({ messages: [{ from: "5511988880001", id: "wamid.HBgMAAA222", timestamp: "1766000000", type: "text", text: { body: "Pode ser terça" }, context: { from: "5511999990000", id: "wamid.QUOTED1" } }] }));
    expect(events[0].payload).toMatchObject({ text: "Pode ser terça", reply_to: "wamid.QUOTED1" });
  });
  it("sem citação não há reply_to; identificador estranho é descartado", () => {
    expect(parseEvents(msgPayload()).events[0].payload).not.toHaveProperty("reply_to");
    const { events } = parseEvents(msgPayload({ messages: [{ from: "5511988880001", id: "wamid.HBgMAAA333", timestamp: "1766000000", type: "text", text: { body: "oi" }, context: { id: "<b>x</b> y" } }] }));
    expect(events[0].payload).not.toHaveProperty("reply_to");
  });
});
