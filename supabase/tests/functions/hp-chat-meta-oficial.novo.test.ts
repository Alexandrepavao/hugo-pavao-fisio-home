// HP Chat · Sprint 02.6.4 (dados oficiais da Meta) — testes com dados FICTÍCIOS. Nada aqui fala com a Meta nem com o Supabase de verdade.
// A parte do banco está em supabase/tests/novos/N75_hp_chat_s2_meta.sql.
import { describe, expect, it } from "vitest";
import { createHandler, type ChatDb, type Deps } from "../../functions/hp-chat/handler";
import { addDays, analyticsField, chunkPeriod, dayStartUnix, daysBetween, normalizeDataPoints, retryDelay, toMicros } from "../../functions/hp-chat/pricing";

const WABA = "900100200300400"; const RUN = "11111111-1111-4111-8111-111111111111"; const TOKEN = "EAAtokenficticiochat1234567890abcdef";
const ENV: Record<string, string> = { WHATSAPP_APP_ID: "2366516514109325", WHATSAPP_APP_SECRET: "segredo-ficticio-77a1", WHATSAPP_ACCESS_TOKEN: TOKEN, WHATSAPP_BUSINESS_ACCOUNT_ID: WABA,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verificacao-chat-abc123", SUPABASE_URL: "https://projeto.supabase.co", MKT_RETURN_URL: "https://hub.example.com" };

describe("pricing.ts: funções puras", () => {
  it("dia → Unix à meia-noite de São Paulo; datas inexistentes são recusadas", () => {
    expect(dayStartUnix("2026-12-18")).toBe(Date.parse("2026-12-18T03:00:00Z") / 1000);
    expect(dayStartUnix("2026-02-31")).toBeNull(); expect(dayStartUnix("18/12/2026")).toBeNull(); expect(dayStartUnix("")).toBeNull();
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01"); expect(daysBetween("2026-12-01", "2026-12-18")).toBe(17);
  });
  it("janelas de até 31 dias cobrem o período sem buraco nem sobreposição", () => {
    const c = chunkPeriod("2026-01-01", "2026-03-10", 31);
    expect(c[0]).toEqual({ from: "2026-01-01", to: "2026-01-31" }); expect(c[1]).toEqual({ from: "2026-02-01", to: "2026-03-03" }); expect(c.at(-1)!.to).toBe("2026-03-10");
    for (let i = 1; i < c.length; i++) expect(c[i].from).toBe(addDays(c[i - 1].to, 1));
    expect(chunkPeriod("2026-05-05", "2026-05-05")).toEqual([{ from: "2026-05-05", to: "2026-05-05" }]);
  });
  it("valor em micros sem erro de ponto flutuante; inválido nunca vira zero", () => {
    expect(toMicros(0.3217)).toBe(321_700); expect(toMicros("0.035")).toBe(35_000); expect(toMicros(0)).toBe(0); expect(toMicros(1.1 + 2.2)).toBe(3_300_000);
    expect(toMicros(null)).toBeNull(); expect(toMicros("")).toBeNull(); expect(toMicros("abc")).toBeNull(); expect(toMicros(-1)).toBeNull(); expect(toMicros(NaN)).toBeNull(); expect(toMicros(undefined)).toBeNull();
    let soma = 0; for (let i = 0; i < 1000; i++) soma += toMicros(0.0001)!; expect(soma).toBe(100_000);
  });
  it("pontos da Meta: normaliza, soma a mesma chave e trata custo ausente como desconhecido", () => {
    const s = Date.parse("2026-12-10T03:00:00Z") / 1000, e = s + 86400;
    const rows = normalizeDataPoints([
      { start: s, end: e, country: "br", pricing_category: "AUTHENTICATION-INTERNATIONAL", pricing_type: "REGULAR", tier: "0:MAX", volume: 2, cost: 0.1 },
      { start: s, end: e, country: "BR", pricing_category: "authentication-international", pricing_type: "regular", tier: "0:MAX", volume: 3, cost: 0.2 },
      { start: s, end: e, country: "BR", pricing_category: "MARKETING", pricing_type: "REGULAR", volume: 1 },
      { start: e, end: s, country: "BR", volume: 9 }, { start: "x", end: "y" }, null, "lixo",
      { start: s, end: e, country: "Brasil; drop table", pricing_category: "util; drop", phone_number: "+55 (11) 9999-0000", volume: -4, cost: 1 }]);
    expect(rows).toHaveLength(3);
    const a = rows.find((r) => r.category === "authentication_international")!; expect(a).toMatchObject({ country: "BR", type: "regular", volume: 5, cost_micros: 300_000 });
    expect(rows.find((r) => r.category === "marketing")).toMatchObject({ volume: 1, cost_micros: null });
    const x = rows.find((r) => r.category == null)!; expect(x).toMatchObject({ country: null, volume: 0, phone: "+551199990000" }); expect(x.cost_micros).toBe(1_000_000);
    const m = normalizeDataPoints([{ start: s, end: e, country: "BR", volume: 1, cost: 1 }, { start: s, end: e, country: "BR", volume: 1 }]); expect(m[0].cost_micros).toBeNull();    // uma parte sem custo → soma desconhecida
    expect(normalizeDataPoints("não é lista")).toEqual([]);
  });
  it("campo da consulta segue o formato da documentação e o recuo cresce com limite", () => {
    expect(analyticsField(1, 2, "DAILY")).toBe('pricing_analytics.start(1).end(2).granularity(DAILY).dimensions(["COUNTRY","PRICING_CATEGORY","PRICING_TYPE","TIER"]).metric_types(["COST","VOLUME"])');
    expect([0, 1, 2, 3, 9].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 8000]);
  });
});

// ---------------------------------------------------------------- rota billing/pricing-sync
type Reply = { status?: number; body: unknown };
const mk = (o: { replies?: Reply[]; admin?: boolean; ingestOk?: boolean; runStart?: any } = {}) => {
  const fetches: string[] = []; const rpcs: { name: string; args: any }[] = []; const sleeps: number[] = []; const logs: string[] = []; let i = 0;
  const replies = o.replies ?? [{ body: { pricing_analytics: { data: [{ data_points: [] }] } } }];
  const db: ChatDb = { enqueue: async () => ({ new: 0, duplicates: 0, ignored: 0 }), drain: async () => ({ done: 0, failed: 0, stuck_sends: 0 }), sendBegin: async () => true, sendAccepted: async () => undefined, sendFailed: async () => undefined,
    templatesSync: async () => ({ synced: 0 }), mediaPending: async () => [], mediaMark: async () => undefined, mediaQuotaOk: async () => true };
  const deps: Deps = { env: (k) => ENV[k] ?? "", sleep: async (ms) => { sleeps.push(ms); }, db, storage: { get: async () => null, put: async () => true }, log: (m) => { logs.push(m); }, background: () => undefined,
    fetch: (async (url: any) => { fetches.push(String(url)); const r = replies[Math.min(i++, replies.length - 1)]; return new Response(JSON.stringify(r.body), { status: r.status ?? 200 }); }) as typeof fetch,
    userRpc: async (_r, name, args) => { rpcs.push({ name, args });
      if (name === "chat_overview") return o.admin === false ? { data: null, error: { code: "42501", message: "apenas administradores" } } : { data: { accounts: [], events: {} }, error: null };
      if (name === "chat_meta_run_start") return o.runStart ?? { data: RUN, error: null };
      if (name === "chat_meta_ingest") return o.ingestOk === false ? { data: null, error: { message: "falhou" } } : { data: { ok: true, upserted: args.p_rows.length }, error: null };
      if (name === "chat_meta_run_finish") return { data: null, error: null };
      return { data: null, error: { message: "rpc desconhecida" } }; } };
  return { handle: createHandler(deps), fetches, rpcs, sleeps, logs };
};
const req = (body: unknown, auth = true) => new Request("https://projeto.supabase.co/functions/v1/hp-chat/billing/pricing-sync", { method: "POST", body: JSON.stringify(body), headers: auth ? { authorization: "Bearer jwt-admin" } : {} });
const dp = (day: string, extra: Record<string, unknown> = {}) => { const s = dayStartUnix(day)!; return { start: s, end: s + 86400, country: "BR", pricing_category: "UTILITY", pricing_type: "REGULAR", tier: "0:MAX", volume: 2, cost: 0.07, ...extra }; };
const finish = (m: ReturnType<typeof mk>) => m.rpcs.find((r) => r.name === "chat_meta_run_finish")!.args;

describe("billing/pricing-sync: leitura dos custos oficiais (somente leitura)", () => {
  it("lê, normaliza e grava em lote; registra o histórico; só faz GET na Meta", async () => {
    const m = mk({ replies: [{ body: { pricing_analytics: { data: [{ data_points: [dp("2026-12-10"), dp("2026-12-11", { pricing_category: "MARKETING", cost: 0.3217, volume: 1 })] }] } } }] });
    const res = await m.handle(req({ from: "2026-12-10", to: "2026-12-12" })); const j = await res.json();
    expect(res.status).toBe(200); expect(j).toMatchObject({ ok: true, status: "ok", rows: 2, pages: 1, retries: 0 });
    expect(m.fetches).toHaveLength(1); expect(m.fetches[0]).toContain(`/${WABA}?`); expect(decodeURIComponent(m.fetches[0])).toContain("pricing_analytics.start(");
    const ing = m.rpcs.find((r) => r.name === "chat_meta_ingest")!.args; expect(ing.p_run).toBe(RUN); expect(ing.p_waba).toBe(WABA);
    expect(ing.p_rows.find((r: any) => r.category === "marketing")).toMatchObject({ cost_micros: 321_700, volume: 1, country: "BR" });
    expect(finish(m)).toMatchObject({ p_status: "ok", p_rows: 2, p_pages: 1, p_retries: 0 });
    expect(m.rpcs.map((r) => r.name)).toEqual(["chat_overview", "chat_meta_run_start", "chat_meta_ingest", "chat_meta_run_finish"]);
  });
  it("só administrador: sem sessão 401, não administrador 403; nada é consultado na Meta nem iniciado", async () => {
    const a = mk(); expect((await a.handle(req({ from: "2026-12-10", to: "2026-12-12" }, false))).status).toBe(401);
    const b = mk({ admin: false }); expect((await b.handle(req({ from: "2026-12-10", to: "2026-12-12" }))).status).toBe(403); expect(b.fetches).toHaveLength(0); expect(b.rpcs.some((r) => r.name === "chat_meta_run_start")).toBe(false);
  });
  it("período inválido (invertido, futuro, maior que 1 ano, data inexistente, granularidade) → 400 sem tocar na Meta", async () => {
    const m = mk(); const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    for (const b of [{ from: "2026-12-12", to: "2026-12-10" }, { from: "2026-12-10", to: addDays(hoje, 5) }, { from: "2025-01-01", to: "2026-12-10" }, { from: "2026-02-31", to: "2026-03-02" }, { from: "2026-12-10", to: "2026-12-12", granularity: "HALF_HOUR" }, {}])
      expect((await m.handle(req(b))).status, JSON.stringify(b)).toBe(400);
    expect(m.fetches).toHaveLength(0); expect(m.rpcs.filter((r) => r.name === "chat_meta_run_start")).toHaveLength(0);
  });
  it("paginação: segue o próximo link da Meta (sem repetir o token) e junta as páginas", async () => {
    const next = `https://graph.facebook.com/v21.0/${WABA}?fields=x&after=ABC&access_token=${TOKEN}`;
    const m = mk({ replies: [{ body: { pricing_analytics: { data: [{ data_points: [dp("2026-12-10")] }], paging: { next } } } }, { body: { pricing_analytics: { data: [{ data_points: [dp("2026-12-11")] }] } } }] });
    const j = await (await m.handle(req({ from: "2026-12-10", to: "2026-12-12" }))).json();
    expect(j).toMatchObject({ ok: true, pages: 2, rows: 2 }); expect(m.fetches[1]).toContain("after=ABC"); expect(m.fetches[1]).not.toContain(TOKEN);
  });
  it("período longo é consultado em janelas de 31 dias", async () => {
    const m = mk(); const j = await (await m.handle(req({ from: "2026-09-01", to: "2026-12-10" }))).json();
    expect(j.chunks).toEqual({ done: 4, total: 4 }); expect(m.fetches).toHaveLength(4);
  });
  it("limite de taxa: repete com espera crescente (até 3 vezes) e conta as repetições", async () => {
    const lim = { status: 400, body: { error: { code: 4, message: "(#4) limite" } } };
    const m = mk({ replies: [lim, lim, { body: { pricing_analytics: { data: [{ data_points: [dp("2026-12-10")] }] } } }] });
    const j = await (await m.handle(req({ from: "2026-12-10", to: "2026-12-10" }))).json();
    expect(j).toMatchObject({ ok: true, retries: 2, rows: 1 }); expect(m.sleeps).toEqual([1000, 2000]); expect(finish(m).p_retries).toBe(2);
  });
  it("limite persistente: desiste, registra erro e não grava nada", async () => {
    const lim = { status: 400, body: { error: { code: 4, message: "(#4) limite" } } };
    const m = mk({ replies: [lim] }); const j = await (await m.handle(req({ from: "2026-12-10", to: "2026-12-10" }))).json();
    expect(j).toMatchObject({ ok: false, status: "erro", reason: "limite", retries: 3 }); expect(m.rpcs.some((r) => r.name === "chat_meta_ingest")).toBe(false); expect(finish(m)).toMatchObject({ p_status: "erro", p_code: "limite", p_retries: 3 });
  });
  it("permissão ausente: explica o que falta, não vaza o token e registra o erro (dados simulados continuam identificados)", async () => {
    const m = mk({ replies: [{ status: 403, body: { error: { code: 200, message: `(#200) permissão ${TOKEN}` } } }] });
    const res = await m.handle(req({ from: "2026-12-10", to: "2026-12-10" })); const txt = await res.text(); const j = JSON.parse(txt);
    expect(res.status).toBe(200); expect(j).toMatchObject({ ok: false, status: "erro", reason: "permissao" }); expect(j.message).toContain("precisa ser confirmada"); expect(j.message).toContain("Nada foi alterado na Meta");
    expect(txt).not.toContain(TOKEN); expect(JSON.stringify(m.rpcs)).not.toContain(TOKEN); expect(m.logs.join("\n")).not.toContain(TOKEN); expect(finish(m).p_message).not.toContain(TOKEN); expect(m.sleeps).toHaveLength(0);
  });
  it("falha de uma janela depois de outra gravada → resultado parcial, e reprocessar é seguro (a chave do banco evita duplicar)", async () => {
    const m = mk({ replies: [{ body: { pricing_analytics: { data: [{ data_points: [dp("2026-10-05")] }] } } }, { status: 403, body: { error: { code: 200, message: "negado" } } }] });
    const j = await (await m.handle(req({ from: "2026-10-01", to: "2026-12-10" }))).json();
    expect(j).toMatchObject({ ok: false, status: "parcial", rows: 1 }); expect(j.chunks).toEqual({ done: 1, total: 3 }); expect(finish(m).p_status).toBe("parcial");
  });
  it("o banco recusou gravar → erro registrado, sem afirmar sucesso", async () => {
    const m = mk({ replies: [{ body: { pricing_analytics: { data: [{ data_points: [dp("2026-12-10")] }] } } }], ingestOk: false });
    const j = await (await m.handle(req({ from: "2026-12-10", to: "2026-12-10" }))).json(); expect(j).toMatchObject({ ok: false, status: "erro", reason: "nao_gravou", rows: 0 });
  });
  it("sem credenciais → 409 e nada iniciado; a execução não inicia se o banco recusar", async () => {
    const a = mk(); const h = createHandler({ ...({} as Deps), env: (k) => (k === "WHATSAPP_ACCESS_TOKEN" ? "" : ENV[k] ?? ""), fetch: (async () => new Response("{}")) as typeof fetch, sleep: async () => undefined, log: () => undefined, background: () => undefined,
      db: {} as ChatDb, storage: { get: async () => null, put: async () => true }, userRpc: async (_r, name) => (name === "chat_overview" ? { data: { accounts: [] }, error: null } : { data: null, error: { message: "x" } }) });
    expect((await h(req({ from: "2026-12-10", to: "2026-12-10" }))).status).toBe(409); void a;
    const b = mk({ runStart: { data: null, error: { code: "42501", message: "negado" } } }); expect((await b.handle(req({ from: "2026-12-10", to: "2026-12-10" }))).status).toBe(403); expect(b.fetches).toHaveLength(0);
  });
});
