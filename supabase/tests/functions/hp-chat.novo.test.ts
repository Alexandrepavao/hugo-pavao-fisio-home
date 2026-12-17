// Testes da Edge Function hp-chat com respostas e dados FICTÍCIOS. Nada aqui fala com a Meta nem com o Supabase.
// A parte do banco (deduplicação real, janela, opt-in, isolamento, status fora de ordem) está em supabase/tests/novos/N57_hp_chat.sql.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createHandler, type ChatDb, type Deps } from "../../functions/hp-chat/handler";
import { publicChatConfig, readChatConfig } from "../../functions/hp-chat/config";
import { assertWhatsAppCall, friendlyError, mapTemplate, sendMessage, type GraphCtx } from "../../functions/hp-chat/graph";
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
    templatesSync: async (_a, r) => { calls.push("templates"); return { synced: r.length }; }, ...over };
  return { db, calls, enq };
};
const prep = (over: Record<string, unknown> = {}) => ({ ok: true, duplicate: false, message_id: MSG, to: "5511988880001", phone_number_id: PHONE_ID, kind: "text", text: "Oi", template_name: null, language: null, variables: [], ...over });
const mk = (o: { db?: ChatDb; fetch?: typeof fetch; prepared?: any; prepareError?: { code?: string; message: string }; envOver?: Record<string, string>; overview?: any } = {}) => {
  const { db, calls, enq } = o.db ? { db: o.db, calls: [] as string[], enq: [] as ChatEvent[][] } : fakeDb();
  const fetches: { url: string; init: RequestInit }[] = []; const logs: string[] = []; const bg: Promise<unknown>[] = [];
  const deps: Deps = {
    env: env(o.envOver), sleep: async () => undefined, db, log: (m) => logs.push(m), background: (w) => { bg.push(w); },
    fetch: (o.fetch ?? (async (url: any, init: any) => { fetches.push({ url: String(url), init }); return new Response(JSON.stringify({ messages: [{ id: "wamid.SENT1" }] }), { status: 200 }); })) as typeof fetch,
    userRpc: async (_req, name) => {
      if (name === "chat_send_prepare") return o.prepareError ? { data: null, error: o.prepareError } : { data: o.prepared ?? prep(), error: null };
      if (name === "chat_overview") return { data: o.overview ?? { accounts: [{ id: "acc1", waba_id: WABA, phone_number_id: PHONE_ID, display_phone: "+1 555 000 1111" }], events: {} }, error: null };
      return { data: null, error: { message: "rpc desconhecida" } };
    } };
  return { handle: createHandler(deps), calls, enq, fetches, logs, bg };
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
  it("mídia guarda só o tipo (nem legenda nem arquivo)", () => {
    const { events } = parseEvents(msgPayload({ messages: [{ from: "5511988880001", id: "wamid.IMG1", timestamp: "1766000000", type: "image", image: { id: "999", caption: "dado sensível", mime_type: "image/jpeg" } }] }));
    expect(events[0].payload).toMatchObject({ type: "image", text: null }); expect(JSON.stringify(events)).not.toContain("dado sensível"); expect(JSON.stringify(events)).not.toContain("999");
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
