// HP Chat · Sprint 03.1 + homologação — origem do clique (Click-to-WhatsApp) no webhook. Dados FICTÍCIOS.
// Duas permissões distintas, ambas desligadas por padrão: CHAT_CAPTURE_CTWA_ORIGIN (origem do anúncio) e CHAT_CAPTURE_CTWA_CLID (identificador individual de clique, só junto da origem).
// O banco (configuração por organização, fila, captura, atribuição) está em N82_biz_s3_origem_conversas.sql e N90_biz_s3_privacidade_referral.sql.
import { describe, expect, it } from "vitest";
import { createHandler, type ChatDb, type Deps } from "../../functions/hp-chat/handler";
import { cleanReferralUrl, parseEvents, referralOf, signBody, type ChatEvent } from "../../functions/hp-chat/webhook";

const payload = (m: Record<string, unknown>) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { metadata: { phone_number_id: "820000000000082" }, contacts: [{ wa_id: "5511988820001", profile: { name: "Contato" } }],
  messages: [{ from: "5511988820001", id: "wamid.HBgMORIGEM001", timestamp: "1766000000", type: "text", text: { body: "Olá" }, ...m }] } }] }] });
const CLID = "AbCdEf1234567890_clid";
const AD = { source_type: "ad", source_id: "120210000000001", headline: "Dor no joelho?", body: "TEXTO LONGO DO ANÚNCIO", source_url: "https://user:senha@fb.me/x?utm_source=facebook&fbclid=ABC&token=segredo&utm_campaign=Joelho#frag", image: { id: "999" }, ctwa_clid: CLID, media_type: "image" };

describe("referralOf: sem permissão nada sai; com permissão, só os campos permitidos", () => {
  it("padrão (sem permissões) e identificador sem origem NÃO retornam nada", () => {
    expect(referralOf(AD)).toBeNull(); expect(referralOf(AD, {})).toBeNull(); expect(referralOf(AD, { origin: false, clickId: false })).toBeNull();
    expect(referralOf(AD, { clickId: true })).toBeNull();                                  // o identificador de clique nunca liga sozinho
  });
  it("origem ligada: mantém tipo, id, título e endereço reduzido; descarta texto do anúncio, imagem, credenciais, fragmento e parâmetros que não são UTM", () => {
    const r = referralOf(AD, { origin: true })!;
    expect(r).toEqual({ source_type: "ad", source_id: "120210000000001", headline: "Dor no joelho?", source_url: "https://fb.me/x?utm_source=facebook&utm_campaign=Joelho" });
    const txt = JSON.stringify(r);
    for (const proibido of ["TEXTO LONGO", "senha", "fbclid", "token", "segredo", "frag", CLID]) expect(txt).not.toContain(proibido);
    expect(r).not.toHaveProperty("image"); expect(r).not.toHaveProperty("body"); expect(r).not.toHaveProperty("media_type"); expect(r).not.toHaveProperty("ctwa_clid");
  });
  it("origem + identificador ligados: só o clid bem formado acompanha", () => {
    expect(referralOf(AD, { origin: true, clickId: true })).toMatchObject({ ctwa_clid: CLID });
    expect(referralOf({ ...AD, ctwa_clid: "curto" }, { origin: true, clickId: true })).not.toHaveProperty("ctwa_clid");
    expect(referralOf({ ...AD, ctwa_clid: "x".repeat(300) }, { origin: true, clickId: true })).not.toHaveProperty("ctwa_clid");
  });
  it("entrada ruim: id inválido vira nulo, tipo desconhecido, endereço não-http descartado, não-objeto ignorado", () => {
    const o = { origin: true };
    expect(referralOf({ source_type: "reel", source_id: "abc; drop", headline: "Oi", source_url: "javascript:alert(1)" }, o)).toEqual({ source_type: "unknown", source_id: null, headline: "Oi", source_url: null });
    expect(referralOf({ source_type: "ad", source_id: "abc" }, o)).toBeNull();
    for (const bad of [null, undefined, "x", 7, [1, 2], {}]) expect(referralOf(bad as any, o)).toBeNull();
  });
  it("título é limitado e sem caracteres de controle", () => {
    const r = referralOf({ source_type: "ad", source_id: "120210000000001", headline: "a\u0000b" + "c".repeat(400) }, { origin: true })!; expect(r.headline!.length).toBeLessThanOrEqual(150); expect(r.headline).not.toContain("\u0000");
  });
  it("cleanReferralUrl: remove credenciais, fragmento e tudo que não é UTM; rejeita esquemas perigosos e lixo", () => {
    expect(cleanReferralUrl("https://a.b/c?fbclid=1&utm_source=x&gclid=2&email=a@b.c#h")).toBe("https://a.b/c?utm_source=x");
    expect(cleanReferralUrl("http://u:p@a.b/c")).toBe("http://a.b/c");
    for (const bad of ["javascript:alert(1)", "ftp://a.b", "nao e url", "", null, 5]) expect(cleanReferralUrl(bad)).toBeNull();
  });
});

describe("parseEvents: todas as combinações das duas permissões do servidor", () => {
  const cases: [string, { origin?: boolean; clickId?: boolean }, boolean, boolean][] = [
    ["nenhuma (padrão)", {}, false, false], ["só identificador (inválida: sem origem)", { clickId: true }, false, false], ["só origem", { origin: true }, true, false], ["origem + identificador", { origin: true, clickId: true }, true, true]];
  for (const [nome, perm, temReferral, temClid] of cases) it(`${nome}: referral ${temReferral ? "entra" : "NÃO entra"} no evento; identificador ${temClid ? "entra" : "NÃO entra"}`, () => {
    const { events } = parseEvents(payload({ referral: AD }), perm); expect(events).toHaveLength(1);
    const p = events[0].payload as any;
    expect("referral" in p).toBe(temReferral);
    const txt = JSON.stringify(events[0]);
    expect(txt.includes(CLID)).toBe(temClid);
    if (!temReferral) for (const proibido of ["120210000000001", "Dor no joelho", "fb.me", "utm_", "TEXTO LONGO"]) expect(txt).not.toContain(proibido);
    expect(txt).not.toContain("fbclid"); expect(txt).not.toContain("senha");
  });
  it("mensagem sem referral não ganha a chave; referral que não é objeto é ignorado", () => {
    expect(parseEvents(payload({}), { origin: true }).events[0].payload).not.toHaveProperty("referral");
    expect(parseEvents(payload({ referral: "lixo" }), { origin: true }).events[0].payload).not.toHaveProperty("referral");
  });
});

describe("webhook: o referral só chega à fila com a variável do servidor ligada; falhas não vazam o conteúdo", () => {
  const APP_SECRET = "segredo-ficticio-do-app-chat-77a1";
  const ENV: Record<string, string> = { WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_ACCESS_TOKEN: "EAAtokenficticiochat1234567890abcdef", WHATSAPP_BUSINESS_ACCOUNT_ID: "900100200300400", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verificacao-chat-abc123", SUPABASE_URL: "https://projeto.supabase.co", MKT_RETURN_URL: "https://hub.example.com" };
  const harness = (env: Record<string, string>, enqueue?: ChatDb["enqueue"]) => {
    const enq: ChatEvent[][] = []; const logs: string[] = [];
    const db = { enqueue: enqueue ?? (async (e: ChatEvent[]) => { enq.push(e); return { new: e.length, duplicates: 0, ignored: 0 }; }), drain: async () => ({ done: 0, failed: 0, stuck_sends: 0 }), mediaPending: async () => [] } as unknown as ChatDb;
    const deps = { env: (k: string) => ({ ...ENV, ...env })[k] ?? "", sleep: async () => undefined, db, storage: { get: async () => null, put: async () => true }, log: (m: string) => logs.push(m), background: (w: Promise<unknown>) => { void w.catch(() => undefined); },
      fetch: (async () => new Response("{}", { status: 200 })) as typeof fetch, userRpc: async () => ({ data: null, error: { message: "x" } }) } as unknown as Deps;
    return { handle: createHandler(deps), enq, logs };
  };
  const send = async (h: ReturnType<typeof harness>) => { const raw = new TextEncoder().encode(JSON.stringify(payload({ referral: AD }))); return h.handle(new Request("https://projeto.supabase.co/functions/v1/hp-chat/webhook", { method: "POST", body: raw, headers: { "x-hub-signature-256": await signBody(raw, APP_SECRET) } })); };
  const combos: [Record<string, string>, boolean, boolean][] = [[{}, false, false], [{ CHAT_CAPTURE_CTWA_CLID: "1" }, false, false], [{ CHAT_CAPTURE_CTWA_ORIGIN: "1" }, true, false], [{ CHAT_CAPTURE_CTWA_ORIGIN: "1", CHAT_CAPTURE_CTWA_CLID: "1" }, true, true]];
  for (const [env, ref, clid] of combos) it(`variáveis ${JSON.stringify(env)} → referral ${ref ? "enfileirado" : "NÃO enfileirado"}, identificador ${clid ? "enfileirado" : "NÃO enfileirado"}`, async () => {
    const h = harness(env); expect((await send(h)).status).toBe(200);
    const txt = JSON.stringify(h.enq); expect(txt.includes("120210000000001")).toBe(ref); expect(txt.includes(CLID)).toBe(clid);
    expect(h.logs.join("\n")).not.toContain("120210000000001");
  });
  it("falha ao gravar na fila: responde 500 e o log NÃO repete título, id, endereço nem identificador do anúncio", async () => {
    const h = harness({ CHAT_CAPTURE_CTWA_ORIGIN: "1", CHAT_CAPTURE_CTWA_CLID: "1" }, async () => { throw new Error(`chat_events_enqueue: falha com payload ${JSON.stringify({ referral: AD })}`); });
    expect((await send(h)).status).toBe(500);
    const log = h.logs.join("\n"); expect(log).toContain("chat_events_enqueue");
    for (const proibido of ["120210000000001", "Dor no joelho", "fb.me", CLID, "TEXTO LONGO", "senha"]) expect(log).not.toContain(proibido);
  });
});
