// HP Chat · Sprint 02.6.1 (custos) — testes com dados FICTÍCIOS. Nada aqui fala com a Meta nem com o Supabase.
// A parte do banco (livro de custos, tarifas, franquia, orçamento, alertas) está em supabase/tests/novos/N72_hp_chat_s2_custos.sql.
import { describe, expect, it } from "vitest";
import { createHandler, type ChatDb, type Deps } from "../../functions/hp-chat/handler";
import { parseEvents, pricingOf } from "../../functions/hp-chat/webhook";

const PHONE_ID = "100200300400500"; const WABA = "900100200300400";
const ENV: Record<string, string> = { WHATSAPP_APP_ID: "2366516514109325", WHATSAPP_APP_SECRET: "segredo-ficticio-77a1", WHATSAPP_ACCESS_TOKEN: "EAAtokenficticiochat1234567890abcdef", WHATSAPP_BUSINESS_ACCOUNT_ID: WABA,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verificacao-chat-abc123", SUPABASE_URL: "https://projeto.supabase.co", MKT_RETURN_URL: "https://hub.example.com" };

const statusPayload = (statuses: unknown[]) => ({ object: "whatsapp_business_account", entry: [{ id: WABA, changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: "15550001111", phone_number_id: PHONE_ID }, statuses } }] }] });

describe("captura do objeto pricing no aviso de status", () => {
  it("guarda categoria, tipo, subtipo, modelo e billable; nenhum valor monetário vem da Meta", () => {
    const { events } = parseEvents(statusPayload([{ id: "wamid.OUT1", status: "sent", timestamp: "1766000100", recipient_id: "5511988880001",
      pricing: { billable: true, pricing_model: "PMP", category: "utility", type: "regular", amount: 99, currency: "USD" } }]));
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({ wamid: "wamid.OUT1", status: "sent", recipient: "5511988880001", pricing: { category: "utility", type: "regular", pricing_model: "PMP", billable: true, subtype: null } });
    expect(JSON.stringify(events)).not.toContain("USD"); expect(JSON.stringify(events)).not.toContain("99");
  });
  it("mensagem gratuita (franquia e janela de anúncio) mantém o tipo e o subtipo informados", () => {
    const { events } = parseEvents(statusPayload([
      { id: "wamid.F1", status: "delivered", timestamp: "1766000200", pricing: { billable: false, pricing_model: "PMP", category: "service", type: "free_entry_point" } },
      { id: "wamid.F2", status: "sent", timestamp: "1766000201", pricing: { billable: false, pricing_model: "PMP", category: "service", type: "regular", subtype: "free_tier" } }]));
    expect(events[0].payload).toMatchObject({ pricing: { category: "service", type: "free_entry_point", billable: false } });
    expect(events[1].payload).toMatchObject({ pricing: { subtype: "free_tier", billable: false } });
  });
  it("categorias em maiúsculas são normalizadas; palavras estranhas viram nulas (custo desconhecido), nunca texto livre", () => {
    expect(pricingOf({ category: "MARKETING", type: "Regular" })).toMatchObject({ category: "marketing", type: "regular" });
    expect(pricingOf({ category: "util; drop table", type: "x".repeat(60) })).toBeNull();
    expect(pricingOf({ category: "utility", type: "regular\n--" })).toMatchObject({ category: "utility", type: null });
    // a Meta escreve "authentication-international" com hífen e há tipos de grupo
    expect(pricingOf({ category: "authentication-international", type: "regular" })).toMatchObject({ category: "authentication_international" });
    expect(pricingOf({ category: "marketing_lite", type: "free_group_customer_service" })).toMatchObject({ category: "marketing_lite", type: "free_group_customer_service" });
    expect(pricingOf(null)).toBeNull(); expect(pricingOf("utility")).toBeNull(); expect(pricingOf([])).toBeNull(); expect(pricingOf({})).toBeNull();
  });
  it("aviso sem pricing continua igual ao de antes (sem chave pricing); destinatário inválido é ignorado", () => {
    const { events } = parseEvents(statusPayload([{ id: "wamid.OUT2", status: "read", timestamp: "1766000300", recipient_id: "abc" }]));
    expect(events[0].payload).not.toHaveProperty("pricing"); expect(events[0].payload).not.toHaveProperty("recipient");
  });
  it("a chave do evento não muda (idempotência: repetição da Meta não duplica)", () => {
    const a = parseEvents(statusPayload([{ id: "wamid.OUT3", status: "delivered", timestamp: "1766000400", pricing: { category: "utility", type: "regular", billable: true } }])).events[0];
    const b = parseEvents(statusPayload([{ id: "wamid.OUT3", status: "delivered", timestamp: "1766000400", pricing: { category: "utility", type: "regular", billable: true } }])).events[0];
    expect(a.key).toBe("s:wamid.OUT3:delivered:1766000400"); expect(b.key).toBe(a.key);
  });
});

// ---------------------------------------------------------------- rota billing/sync (moeda e id de fuso da conta na Meta)
const mk = (o: { graph?: unknown; graphStatus?: number; saved?: any; envOver?: Record<string, string>; ov?: any } = {}) => {
  const fetches: string[] = []; const rpcs: { name: string; args: any }[] = [];
  const db: ChatDb = { enqueue: async () => ({ new: 0, duplicates: 0, ignored: 0 }), drain: async () => ({ done: 0, failed: 0, stuck_sends: 0 }), sendBegin: async () => true, sendAccepted: async () => undefined, sendFailed: async () => undefined,
    templatesSync: async () => ({ synced: 0 }), mediaPending: async () => [], mediaMark: async () => undefined, mediaQuotaOk: async () => true };
  const deps: Deps = { env: (k) => ({ ...ENV, ...(o.envOver ?? {}) })[k] ?? "", sleep: async () => undefined, db, storage: { get: async () => null, put: async () => true }, log: () => undefined, background: () => undefined,
    fetch: (async (url: any) => { fetches.push(String(url)); return new Response(JSON.stringify(o.graph ?? { currency: "BRL", timezone_id: "1" }), { status: o.graphStatus ?? 200 }); }) as typeof fetch,
    userRpc: async (_r, name, args) => { rpcs.push({ name, args });
      if (name === "chat_overview") return o.ov ? { data: null, error: o.ov } : { data: { accounts: [], events: {} }, error: null };
      if (name === "chat_billing_meta_set") return { data: o.saved ?? { ok: true }, error: null };
      return { data: null, error: { message: "rpc desconhecida" } }; } };
  return { handle: createHandler(deps), fetches, rpcs };
};
const sync = () => new Request("https://projeto.supabase.co/functions/v1/hp-chat/billing/sync", { method: "POST", body: "{}", headers: { authorization: "Bearer jwt-admin" } });

describe("billing/sync: lê a moeda real da conta na Meta", () => {
  it("consulta a conta do WhatsApp e grava a moeda confirmada pelo banco (só administrador)", async () => {
    const m = mk(); const res = await m.handle(sync()); const j = await res.json();
    expect(res.status).toBe(200); expect(j).toMatchObject({ ok: true, currency: "BRL", meta_timezone_id: "1" });
    expect(m.fetches[0]).toContain(`/${WABA}?`); expect(m.fetches[0]).toContain("fields=currency%2Ctimezone_id");
    expect(m.rpcs.find((r) => r.name === "chat_billing_meta_set")?.args).toEqual({ p_currency: "BRL", p_meta_timezone_id: "1" });
  });
  it("sem sessão → 401; quem não é administrador → 403; nada é consultado na Meta", async () => {
    const m = mk(); expect((await m.handle(new Request("https://projeto.supabase.co/functions/v1/hp-chat/billing/sync", { method: "POST", body: "{}" }))).status).toBe(401);
    const n = mk({ ov: { code: "42501", message: "apenas administradores" } }); expect((await n.handle(sync())).status).toBe(403); expect(n.fetches).toHaveLength(0);
  });
  it("a Meta não informa moeda → resposta clara, nada gravado; credenciais ausentes → 409", async () => {
    const m = mk({ graph: { id: WABA } }); const j = await (await m.handle(sync())).json();
    expect(j).toMatchObject({ ok: false, reason: "sem_moeda" }); expect(m.rpcs.some((r) => r.name === "chat_billing_meta_set")).toBe(false);
    const n = mk({ envOver: { WHATSAPP_ACCESS_TOKEN: "" } }); expect((await n.handle(sync())).status).toBe(409);
  });
  it("falha da Meta (permissão) não vaza o token e não grava nada", async () => {
    const m = mk({ graph: { error: { message: "(#200) permissão EAAtokenficticiochat1234567890abcdef", code: 200 } }, graphStatus: 403 }); const res = await m.handle(sync());
    expect(res.status).toBeGreaterThanOrEqual(400); expect(await res.text()).not.toContain("EAAtokenficticiochat1234567890abcdef"); expect(m.rpcs.some((r) => r.name === "chat_billing_meta_set")).toBe(false);
  });
});
