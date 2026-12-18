// HP Chat · Encerramento da Sprint 02 — rota billing/auto-sync (sincronização automática dos custos da Meta). Dados FICTÍCIOS; nada fala com a Meta nem com o Supabase de verdade.
// A parte do banco está em supabase/tests/novos/N80_hp_chat_s2_encerramento.sql.
import { describe, expect, it } from "vitest";
import { createHandler, type ChatDb, type Deps } from "../../functions/hp-chat/handler";
import { dayStartUnix } from "../../functions/hp-chat/pricing";

const WABA = "900100200300400"; const ORG = "22222222-2222-4222-8222-222222222222"; const RUN = "33333333-3333-4333-8333-333333333333"; const SECRET = "segredo-agenda-ficticio-0001";
const ENV: Record<string, string> = { WHATSAPP_APP_ID: "2366516514109325", WHATSAPP_APP_SECRET: "segredo-ficticio-77a1", WHATSAPP_ACCESS_TOKEN: "EAAtokenficticiochat1234567890abcdef", WHATSAPP_BUSINESS_ACCOUNT_ID: WABA,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verificacao-chat-abc123", SUPABASE_URL: "https://projeto.supabase.co", MKT_RETURN_URL: "https://hub.example.com", CHAT_SYNC_SECRET: SECRET };

const mk = (o: { env?: Record<string, string>; due?: { org_id: string; from: string; to: string }[]; start?: string | null; ingestOk?: boolean; metaStatus?: number; supported?: boolean } = {}) => {
  const calls: { name: string; args: any }[] = []; const fetches: { url: string; method: string }[] = [];
  const base: ChatDb = { enqueue: async () => ({ new: 0, duplicates: 0, ignored: 0 }), drain: async () => ({ done: 0, failed: 0, stuck_sends: 0 }), sendBegin: async () => true, sendAccepted: async () => undefined, sendFailed: async () => undefined,
    templatesSync: async () => ({ synced: 0 }), mediaPending: async () => [], mediaMark: async () => undefined, mediaQuotaOk: async () => true };
  const db: ChatDb = o.supported === false ? base : { ...base,
    autoSyncDue: async () => { calls.push({ name: "due", args: {} }); return o.due ?? [{ org_id: ORG, from: "2026-12-15", to: "2026-12-18" }]; },
    autoSyncStart: async (org, from, to) => { calls.push({ name: "start", args: { org, from, to } }); return o.start === undefined ? RUN : o.start; },
    autoSyncIngest: async (org, run, waba, rows) => { calls.push({ name: "ingest", args: { org, run, waba, rows } }); return o.ingestOk !== false; },
    autoSyncFinish: async (org, run, r) => { calls.push({ name: "finish", args: { org, run, ...r } }); } };
  const s = dayStartUnix("2026-12-17")!;
  const deps: Deps = { env: (k) => (o.env ?? ENV)[k] ?? "", sleep: async () => undefined, db, storage: { get: async () => null, put: async () => true }, log: () => undefined, background: () => undefined,
    fetch: (async (url: any, init: any) => { fetches.push({ url: String(url), method: init?.method ?? "GET" });
      return new Response(JSON.stringify(o.metaStatus && o.metaStatus >= 400 ? { error: { message: "negado", code: 10 } } : { pricing_analytics: { data: [{ data_points: [{ start: s, end: s + 86400, country: "BR", pricing_category: "UTILITY", pricing_type: "REGULAR", tier: "0:MAX", volume: 1, cost: 0.035 }] }] } }), { status: o.metaStatus ?? 200 }); }) as typeof fetch,
    userRpc: async () => { calls.push({ name: "userRpc", args: {} }); return { data: null, error: { message: "não deveria ser chamada" } }; } };
  return { handle: createHandler(deps), calls, fetches };
};
const req = (secret: string | null = SECRET) => new Request("https://projeto.supabase.co/functions/v1/hp-chat/billing/auto-sync", { method: "POST", body: JSON.stringify({ kind: "scheduled" }), headers: secret == null ? {} : { "x-cron-secret": secret } });

describe("billing/auto-sync: sincronização automática dos custos da Meta (somente leitura, servidor-a-servidor)", () => {
  it("com o segredo correto: lê a Meta (só GET), grava pelo servidor e registra o encerramento", async () => {
    const m = mk(); const res = await m.handle(req()); const j = await res.json();
    expect(res.status).toBe(200); expect(j).toMatchObject({ ok: true, orgs: 1, results: [{ status: "ok", rows: 1 }] });
    expect(m.fetches).toHaveLength(1); expect(m.fetches[0].method).toBe("GET"); expect(m.fetches[0].url).toContain(`/${WABA}?`);
    const names = m.calls.map((c) => c.name); expect(names).toEqual(["due", "start", "ingest", "finish"]);
    expect(m.calls.find((c) => c.name === "ingest")!.args).toMatchObject({ org: ORG, run: RUN, waba: WABA });
    expect(m.calls.find((c) => c.name === "finish")!.args).toMatchObject({ status: "ok", rows: 1, pages: 1 });
  });
  it("não usa o JWT de ninguém (nenhuma chamada em nome de usuário)", async () => {
    const m = mk(); await m.handle(req()); expect(m.calls.some((c) => c.name === "userRpc")).toBe(false);
  });
  it("sem cabeçalho de segredo cai no portão de administrador (401) e nada é lido na Meta", async () => {
    const m = mk(); const res = await m.handle(req(null)); expect(res.status).toBe(401); expect(m.fetches).toHaveLength(0); expect(m.calls).toHaveLength(0);
  });
  it("segredo errado é recusado (401) sem tocar no banco nem na Meta", async () => {
    const m = mk(); const res = await m.handle(req("outro-segredo")); expect(res.status).toBe(401); expect(m.fetches).toHaveLength(0); expect(m.calls).toHaveLength(0);
  });
  it("sem o Segredo CHAT_SYNC_SECRET no servidor, a rota fica desligada (503)", async () => {
    const { CHAT_SYNC_SECRET: _x, ...rest } = ENV; const m = mk({ env: rest }); const res = await m.handle(req("qualquer")); expect(res.status).toBe(503); expect(m.fetches).toHaveLength(0); expect(m.calls).toHaveLength(0);
  });
  it("nenhuma organização vencida (sincronização desligada): não consulta a Meta", async () => {
    const m = mk({ due: [] }); const res = await m.handle(req()); expect(await res.json()).toMatchObject({ ok: true, orgs: 0 }); expect(m.fetches).toHaveLength(0);
  });
  it("o banco recusa abrir a execução (desligada na organização): pula sem ler a Meta", async () => {
    const m = mk({ start: null }); const res = await m.handle(req()); expect(await res.json()).toMatchObject({ ok: true, results: [{ org: "skipped" }] }); expect(m.fetches).toHaveLength(0); expect(m.calls.some((c) => c.name === "ingest")).toBe(false);
  });
  it("a Meta recusa: a execução termina como erro, sem inventar valores, e nenhum dado é gravado", async () => {
    const m = mk({ metaStatus: 403 }); const res = await m.handle(req()); const j = await res.json();
    expect(res.status).toBe(200); expect(j.results[0].status).toBe("erro"); expect(m.calls.some((c) => c.name === "ingest")).toBe(false);
    expect(m.calls.find((c) => c.name === "finish")!.args).toMatchObject({ status: "erro", rows: 0 });
  });
  it("o banco não aceita o lote: termina como erro e o aviso não vaza o token", async () => {
    const m = mk({ ingestOk: false }); const res = await m.handle(req()); const j = await res.json(); expect(j.results[0].status).toBe("erro");
    expect(JSON.stringify(m.calls)).not.toContain(ENV.WHATSAPP_ACCESS_TOKEN);
  });
  it("sem os métodos de sincronização no banco (versão antiga): 501, nada acontece", async () => {
    const m = mk({ supported: false }); const res = await m.handle(req()); expect(res.status).toBe(501); expect(m.fetches).toHaveLength(0);
  });
});
