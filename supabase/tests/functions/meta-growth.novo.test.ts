// Testes da Edge Function meta-growth com respostas e dados FICTÍCIOS. Nada aqui fala com a Meta nem lê leads reais.
// A parte do banco (deduplicação real, mapeamento no CRM, métricas sem duplicar, permissões) está em supabase/tests/novos/N62_meta_growth.sql.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createHandler, type Deps, type GrowthDb, type Who } from "../../functions/meta-growth/handler";
import { backfillLeads, processQueue, type EnqueueRow, type LeadDb, type QueueRow } from "../../functions/meta-growth/process";
import { formLeads, mapLead, type CrmLead, type MetaCtx } from "../../functions/meta-growth/leads";
import { parseJsonKeepingIds, parseLeadgen, signBody, verifyHandshake, verifySignature } from "../../functions/meta-growth/webhook";
import { checkConnection } from "../../functions/meta-growth/check";
import { actId, publicConfig, readConfig } from "../../functions/meta-growth/config";
import { metaVersion, serverTokenFor } from "../../functions/marketing-ads/server-token";
import { redact } from "../../functions/marketing-ads/redact";
import { metaLeadResults } from "../../functions/marketing-ads/meta";
import { ApiError, type HttpDeps } from "../../functions/marketing-ads/http";

// ---------------------------------------------------------------- valores fictícios (os segredos servem para provar que nunca vazam)
const APP_SECRET = "segredo-ficticio-do-app-9f3a"; const TOKEN = "EAAtokenficticio1234567890abcdef"; const VERIFY = "verificacao-ficticia-abc123"; const CRON = "cron-ficticio-xyz";
const PAGE = "100200300400500"; const ORG = "org-hp";
const ENV: Record<string, string> = { META_APP_ID: "900800700600500", META_APP_SECRET: APP_SECRET, META_ACCESS_TOKEN: TOKEN, META_AD_ACCOUNT_ID: "555666777888999", META_PAGE_ID: PAGE,
  META_WEBHOOK_VERIFY_TOKEN: VERIFY, MKT_SYNC_SECRET: CRON, SUPABASE_URL: "https://projeto.supabase.co", MKT_RETURN_URL: "https://hub.example.com" };
const SECRETS = [APP_SECRET, TOKEN, VERIFY, CRON];
const env = (o: Record<string, string> = {}) => (k: string) => ({ ...ENV, ...o })[k] ?? "";

const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
/** Graph API simulada: responde pelo caminho pedido e guarda as chamadas. */
const graphMock = (over: (path: string, u: URL) => Response | undefined = () => undefined) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const http: HttpDeps = { maxRetries: 1, sleep: async () => undefined, fetch: (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init }); const u = new URL(String(url)); const path = u.pathname.replace(/^\/v[\d.]+\//, "");
    const custom = over(path, u); if (custom) return custom;
    if (path === "me") return res(200, { id: "1" });
    if (path === "app") return res(200, { id: ENV.META_APP_ID, name: "HP Growth" });
    if (path === "me/permissions") return res(200, { data: ["ads_read", "leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_metadata"].map((permission) => ({ permission, status: "granted" })) });
    if (path === `act_${ENV.META_AD_ACCOUNT_ID}`) return res(200, { name: "HP Fisio", currency: "BRL", timezone_name: "America/Sao_Paulo", account_status: 1 });
    if (path === PAGE) return res(200, { name: "Página HP", access_token: "EAApaginaficticia0987654321" });
    if (path === `${PAGE}/leadgen_forms`) return res(200, { data: [{ id: "700000000000001", name: "Avaliação" }] });
    if (path === `${PAGE}/subscribed_apps`) return res(200, { data: [{ id: ENV.META_APP_ID, subscribed_fields: ["leadgen"] }] });
    if (path === "700000000000001") return res(200, { name: "Avaliação" });
    if (path === "700000000000001/leads") return res(200, { data: [rawLead("800000000000001")] });
    if (/^8\d{14}$/.test(path)) return res(200, rawLead(path));
    return res(404, { error: { code: 100, message: "desconhecido" } });
  }) as typeof fetch };
  return { http, calls };
};
const rawLead = (id: string) => ({ id, created_time: "2026-12-10T12:00:00+0000", form_id: "700000000000001", ad_id: "600000000000001",
  field_data: [{ name: "full_name", values: ["Pessoa Fictícia"] }, { name: "email", values: ["pessoa@example.com"] }, { name: "phone_number", values: ["+5511900000000"] }, { name: "cidade", values: ["São Paulo"] }, { name: "qual_seu_objetivo?", values: ["Voltar a correr"] }],
  custom_disclaimer_responses: [{ checkbox_key: "aceito_contato", is_checked: "1" }] });

/** Fila em memória com a mesma regra do banco: leadgen_id é único. */
const memDb = () => {
  const rows = new Map<string, QueueRow & { status: string; code?: string; permanent?: boolean; release?: boolean }>(); const ingested: CrmLead[] = []; const via: string[] = [];
  const db: LeadDb = {
    enqueue: async (list: EnqueueRow[], v) => { via.push(v); let n = 0, d = 0; for (const r of list) { if (rows.has(r.leadgen_id)) d++; else { rows.set(r.leadgen_id, { id: `q-${r.leadgen_id}`, leadgen_id: r.leadgen_id, form_id: r.form_id, ad_id: r.ad_id, status: "pending" }); n++; } } return { new: n, duplicates: d, invalid: 0 }; },
    claim: async (limit) => { const list = [...rows.values()].filter((r) => r.status === "pending").slice(0, limit); list.forEach((r) => (r.status = "processing")); return list; },
    ingest: async (id, lead) => { const r = [...rows.values()].find((x) => x.id === id)!; r.status = "done"; ingested.push(lead); return { outcome: "created" }; },
    fail: async (id, code, _m, permanent, release) => { const r = [...rows.values()].find((x) => x.id === id)!; r.status = "failed"; r.code = code; r.permanent = permanent; r.release = release; },
  };
  return { db, rows, ingested, via };
};

const setup = (opts: { who?: Who | null; vars?: Record<string, string>; over?: Parameters<typeof graphMock>[0]; enqueueFails?: boolean } = {}) => {
  const q = memDb(); const g = graphMock(opts.over); const logs: string[] = []; const background: Promise<unknown>[] = []; const saved: Record<string, unknown>[] = []; const runs: Record<string, unknown>[] = []; const connected: unknown[] = [];
  const db: GrowthDb = { orgId: async () => ORG, leads: () => (opts.enqueueFails ? { ...q.db, enqueue: async () => { throw new ApiError("db", `falha ao gravar token=${TOKEN}`); } } : q.db),
    saveState: async (_o, p) => { saved.push(p); }, runStart: async (_o, kind) => { runs.push({ kind }); return String(runs.length - 1); }, runFinish: async (id, status, t) => { Object.assign(runs[Number(id)], { status, ...t }); }, connect: async (...a) => { connected.push(a); } };
  const deps: Deps = { env: env(opts.vars), http: g.http, db, whoami: async () => (opts.who === undefined ? { user_id: "u1", org_id: ORG, is_admin: true } : opts.who), background: (w) => { background.push(w); }, log: (m) => logs.push(m), now: () => Date.parse("2026-12-13T12:00:00Z") };
  const handle = createHandler(deps);
  const call = (route: string, init: RequestInit = {}) => handle(new Request(`https://projeto.supabase.co/functions/v1/meta-growth/${route}`, init));
  return { call, q, g, logs, background, saved, runs, connected };
};
const notification = (leadgen = "800000000000001", page = PAGE) => JSON.stringify({ object: "page", entry: [{ id: page, time: 1765627200, changes: [{ field: "leadgen", value: { leadgen_id: leadgen, page_id: page, form_id: "700000000000001", adgroup_id: "650000000000001", ad_id: "600000000000001", created_time: 1765627200 } }] }] });
const signed = (body: string, secret = APP_SECRET): RequestInit => ({ method: "POST", body, headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } });
const noSecrets = (text: string) => { for (const s of SECRETS) expect(text).not.toContain(s); };

describe("webhook: verificação e assinatura", () => {
  it("verificação inicial só devolve o desafio com o token certo", () => {
    const u = (t: string) => new URL(`https://x/webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=12345`);
    expect(verifyHandshake(u(VERIFY), VERIFY)).toEqual({ ok: true, challenge: "12345" });
    expect(verifyHandshake(u("errado"), VERIFY).ok).toBe(false); expect(verifyHandshake(u(""), "").ok).toBe(false);
  });
  it("aceita só a assinatura HMAC-SHA256 do corpo recebido com o segredo do app", async () => {
    const raw = new TextEncoder().encode(notification()); const good = await signBody(raw, APP_SECRET);
    expect(good).toBe(`sha256=${createHmac("sha256", APP_SECRET).update(notification()).digest("hex")}`);
    expect(await verifySignature(raw, good, APP_SECRET)).toBe(true);
    expect(await verifySignature(new TextEncoder().encode(notification("800000000000002")), good, APP_SECRET)).toBe(false);   // corpo adulterado
    expect(await verifySignature(raw, await signBody(raw, "outro"), APP_SECRET)).toBe(false);
    for (const h of [null, "", "sha1=abc", good.slice(0, -1)]) expect(await verifySignature(raw, h, APP_SECRET)).toBe(false);
    expect(await verifySignature(raw, good, "")).toBe(false);
  });
  it("rota: token de verificação errado → 403; certo → desafio", async () => {
    const s = setup();
    expect((await s.call("webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=9")).status).toBe(403);
    const ok = await s.call(`webhook?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=987`);
    expect(ok.status).toBe(200); expect(await ok.text()).toBe("987"); expect(s.saved).toContainEqual({ webhook_verified: true });
  });
  it("assinatura inválida ou ausente → 401 e nada entra na fila nem na Meta", async () => {
    const s = setup();
    for (const init of [signed(notification(), "segredo-errado"), { method: "POST", body: notification() }]) expect((await s.call("webhook", init)).status).toBe(401);
    expect(s.q.rows.size).toBe(0); expect(s.g.calls).toHaveLength(0); noSecrets(s.logs.join("\n"));
  });
  it("aviso válido: responde já, processa depois; reenvio do mesmo lead não duplica", async () => {
    const s = setup();
    const first = await s.call("webhook", signed(notification())); expect(first.status).toBe(200); expect(await first.text()).toBe("EVENT_RECEIVED");
    await Promise.all(s.background); expect(s.q.ingested).toHaveLength(1); expect(s.q.ingested[0]).toMatchObject({ full_name: "Pessoa Fictícia", form_name: "Avaliação" });
    expect((await s.call("webhook", signed(notification()))).status).toBe(200); await Promise.all(s.background);
    expect(s.q.rows.size).toBe(1); expect(s.q.ingested).toHaveLength(1);
  });
  it("outra Página é ignorada; sem configuração responde 503; falha ao gravar responde 500 sem detalhes", async () => {
    const s = setup(); expect((await s.call("webhook", signed(notification("800000000000009", "111111111111111")))).status).toBe(200); expect(s.q.rows.size).toBe(0);
    expect((await setup({ vars: { META_APP_SECRET: "" } }).call("webhook", signed(notification()))).status).toBe(503);
    const bad = setup({ enqueueFails: true }); const r = await bad.call("webhook", signed(notification()));
    expect(r.status).toBe(500); expect(await r.text()).toBe("error"); noSecrets(bad.logs.join("\n"));
  });
  it("ids maiores que 2^53 não perdem dígitos", () => {
    const p = parseJsonKeepingIds(`{"object":"page","entry":[{"id":${PAGE},"changes":[{"field":"leadgen","value":{"leadgen_id":12345678901234567891,"page_id":${PAGE}}}]}]}`);
    expect(parseLeadgen(p, PAGE).leads[0].leadgen_id).toBe("12345678901234567891");
  });
});

describe("rotas administrativas", () => {
  const routes: [string, RequestInit][] = [["status", {}], ["test", { method: "POST" }], ["sync", { method: "POST" }], ["reach", { method: "POST" }], ["process", { method: "POST" }]];
  it("sem sessão → 401; sem ser admin → 403; admin de outra organização → 403; nenhuma chega à Meta", async () => {
    for (const [who, status] of [[null, 401], [{ user_id: "u", org_id: ORG, is_admin: false }, 403], [{ user_id: "u", org_id: "outra", is_admin: true }, 403]] as const) {
      const s = setup({ who });
      for (const [route, init] of routes) expect((await s.call(route, init)).status).toBe(status);
      expect(s.g.calls).toHaveLength(0); expect(s.connected).toHaveLength(0);
    }
  });
  it("a agenda usa x-cron-secret: errado → 401; certo → processa", async () => {
    const s = setup({ who: null }); await s.q.db.enqueue([{ leadgen_id: "800000000000001", page_id: PAGE, form_id: null, ad_id: null, adset_id: null, created_time: null }], "webhook");
    expect((await s.call("process", { method: "POST", headers: { "x-cron-secret": "errado" } })).status).toBe(401); expect(s.q.ingested).toHaveLength(0);
    const ok = await s.call("process", { method: "POST", headers: { "x-cron-secret": CRON } }); expect(await ok.json()).toEqual({ ok: true, processed: 1, failed: 0 });
  });
  it("status, teste e sincronização não devolvem nem registram credenciais", async () => {
    const s = setup();
    const status = await (await s.call("status")).text(); noSecrets(status); expect(status).toContain(PAGE); expect(status).toContain("/functions/v1/meta-growth/webhook");
    noSecrets(await (await s.call("test", { method: "POST" })).text());
    noSecrets(await (await s.call("sync", { method: "POST", body: JSON.stringify({ days: 7 }) })).text());
    noSecrets(JSON.stringify([s.saved, s.runs, s.logs])); expect(JSON.stringify([s.saved, s.runs])).not.toContain("EAApaginaficticia");
    expect(JSON.stringify(s.runs)).not.toContain("pessoa@example.com");
    expect(s.connected).toHaveLength(1); expect(s.q.ingested).toHaveLength(1);
    expect(s.g.calls.every((c) => c.init.method === "GET")).toBe(true);                               // somente leitura
    expect(s.g.calls.every((c) => !c.url.includes("access_token="))).toBe(true);                      // token só no cabeçalho
  });
  it("erro de rede com a URL na mensagem chega redigido à resposta, ao log e ao histórico", async () => {
    const s = setup({ over: (p) => { if (p === "me") throw new Error(`fetch failed https://graph.facebook.com/me?appsecret_proof=abc&access_token=${TOKEN}&client_secret=${APP_SECRET}`); return undefined; } });
    const body = await (await s.call("test", { method: "POST" })).text(); noSecrets(body + JSON.stringify([s.saved, s.runs, s.logs]));
    expect(JSON.parse(body).status).toBe("warnings");
  });
  it("sincronizar de novo não duplica leads", async () => {
    const s = setup();
    const go = async () => (await (await s.call("sync", { method: "POST" })).json()).leads;
    expect(await go()).toMatchObject({ found: 1, created: 1, duplicates: 0 }); expect(await go()).toMatchObject({ found: 1, created: 0, duplicates: 1 }); expect(s.q.ingested).toHaveLength(1);
  });
});

describe("fila: paginação, erros e novas tentativas", () => {
  const meta = (g: ReturnType<typeof graphMock>): MetaCtx => ({ http: g.http, cfg: { appId: "1", appSecret: APP_SECRET, version: "v26.0" }, token: TOKEN, pageId: PAGE });
  const add = (db: LeadDb, ids: string[]) => db.enqueue(ids.map((leadgen_id) => ({ leadgen_id, page_id: PAGE, form_id: null, ad_id: null, adset_id: null, created_time: null })), "webhook");
  const run = { deadline: Date.now() + 60_000, secrets: SECRETS };

  it("segue a paginação dos leads de um formulário", async () => {
    const g = graphMock((p, u) => (p === "700000000000001/leads" ? res(200, u.searchParams.get("after") ? { data: [rawLead("800000000000002")] } : { data: [rawLead("800000000000001")], paging: { next: "https://graph.facebook.com/v26.0/700000000000001/leads?after=A" } }) : undefined));
    expect((await formLeads(meta(g), "pt", "700000000000001", 0)).map((l) => l.id)).toEqual(["800000000000001", "800000000000002"]);
  });
  it("campo recusado: pede um conjunto menor de campos", async () => {
    const g = graphMock((p, u) => (p === "800000000000001" && u.searchParams.get("fields")!.includes("campaign_id") ? res(400, { error: { code: 100, message: "campo inexistente" } }) : undefined));
    const q = memDb(); await add(q.db, ["800000000000001"]); expect((await processQueue(q.db, meta(g), run)).processed).toBe(1);
  });
  it("limite de requisições: repete, para e devolve o restante à fila sem contar tentativa", async () => {
    const g = graphMock((p) => (/^8\d{14}$/.test(p) ? res(429, { error: { code: 17, message: "limite" } }) : undefined)); const q = memDb(); await add(q.db, ["800000000000001", "800000000000002"]);
    const r = await processQueue(q.db, meta(g), run);
    expect(r).toMatchObject({ processed: 0, stopped: "rate_limit" }); expect([...q.rows.values()].map((x) => x.release)).toEqual([true, true]);
    expect(g.calls.filter((c) => c.url.includes("/800000000000001?"))).toHaveLength(2);        // 1 tentativa + 1 repetição; o segundo lead nem é chamado
    expect(g.calls.some((c) => c.url.includes("/800000000000002?"))).toBe(false);
  });
  it("erro temporário num lead não impede os outros e fica agendado para nova tentativa", async () => {
    const g = graphMock((p) => (p === "800000000000001" ? res(500, { error: { message: "indisponível" } }) : undefined)); const q = memDb(); await add(q.db, ["800000000000001", "800000000000002"]);
    expect(await processQueue(q.db, meta(g), run)).toMatchObject({ processed: 1, failed: 1, stopped: null }); expect(q.rows.get("800000000000001")).toMatchObject({ status: "failed", permanent: false, release: false });
  });
  it("token expirado interrompe a execução e a mensagem não leva credencial", async () => {
    const g = graphMock((p) => (p === PAGE ? res(400, { error: { code: 190, message: `Session expired for ${TOKEN}` } }) : undefined)); const q = memDb(); await add(q.db, ["800000000000001"]);
    const r = await processQueue(q.db, meta(g), run); expect(r.stopped).toBe("auth_expired"); noSecrets(r.errorMessage!);
  });
  it("recuperação em lote respeita o período pedido (no máximo 90 dias)", async () => {
    const g = graphMock(); const q = memDb(); const now = () => Date.parse("2026-12-13T00:00:00Z");
    const r = await backfillLeads(q.db, meta(g), 400, { deadline: now() + 60_000, now }); expect(r).toMatchObject({ found: 1, queued: 1, forms: 1, processed: 1 }); expect(q.via).toEqual(["backfill"]);
    const u = new URL(g.calls.find((c) => c.url.includes("/leads?"))!.url); expect(JSON.parse(u.searchParams.get("filtering")!)[0].value).toBe(now() / 1000 - 90 * 86400);
  });
});

describe("mapeamento para o CRM", () => {
  it("campos padrão, respostas extras e consentimentos", () => {
    const l = mapLead(rawLead("800000000000001"), "Avaliação");
    expect(l).toMatchObject({ full_name: "Pessoa Fictícia", email: "pessoa@example.com", phone: "+5511900000000", city: "São Paulo", form_name: "Avaliação", ad_id: "600000000000001" });
    expect(l.answers).toEqual([{ label: "qual_seu_objetivo?", value: "Voltar a correr" }]); expect(l.consents).toEqual([{ checkbox_key: "aceito_contato", is_checked: true }]);
  });
  it("junta nome e sobrenome, aceita nomes em português e não copia documentos", () => {
    const l = mapLead({ id: "1", field_data: [{ name: "Primeiro nome", values: ["Ana"] }, { name: "Sobrenome", values: ["Teste"] }, { name: "E-mail", values: ["a@example.com"] }, { name: "Telefone", values: ["11900000000"] }, { name: "CPF", values: ["000.000.000-00"] }, { name: "estado", values: ["sp"] }] }, null);
    expect(l).toMatchObject({ full_name: "Ana Teste", email: "a@example.com", phone: "11900000000", state: "SP", consents: [] });
    expect(JSON.stringify(l)).not.toContain("000.000.000-00");
  });
});

describe("configuração, teste de conexão e segredos", () => {
  it("conta de anúncios com ou sem act_; valores inválidos ficam vazios; versão com nome novo ou antigo", () => {
    expect(actId("555666777888999")).toBe("act_555666777888999"); expect(actId("act_555666777888999")).toBe("act_555666777888999"); expect(actId("abc")).toBe("");
    expect(metaVersion(env({ META_GRAPH_API_VERSION: "27.0" }))).toBe("v27.0"); expect(metaVersion(env({ MKT_META_API_VERSION: "v25.0" }))).toBe("v25.0"); expect(metaVersion(() => "")).toBe("v26.0");
    expect(readConfig(env({ META_PAGE_ID: "x" })).pageId).toBe("");
  });
  it("o que a tela recebe sobre segredos é apenas se estão preenchidos", () => {
    const p = publicConfig(env()); noSecrets(JSON.stringify(p)); expect(p.filter((v) => v.secret).every((v) => v.value === null && v.configured)).toBe(true);
  });
  it("sem credenciais → não configurado, sem chamar a Meta; token recusado → erro de autenticação", async () => {
    const g = graphMock(); expect((await checkConnection(g.http, readConfig(env({ META_ACCESS_TOKEN: "" })))).status).toBe("not_configured"); expect(g.calls).toHaveLength(0);
    const bad = graphMock((p) => (p === "me" ? res(400, { error: { code: 190, message: "Invalid OAuth access token" } }) : undefined));
    expect((await checkConnection(bad.http, readConfig(env()))).status).toBe("auth_error");
  });
  it("tudo certo → conectado; permissão faltando ou app diferente → ressalvas", async () => {
    const ok = await checkConnection(graphMock().http, readConfig(env())); expect(ok).toMatchObject({ status: "connected", app_name: "HP Growth", account_name: "HP Fisio", page_name: "Página HP", leads_ready: true, webhook_subscribed: true });
    const miss = await checkConnection(graphMock((p) => (p === "me/permissions" ? res(200, { data: [{ permission: "ads_read", status: "granted" }] }) : p === "app" ? res(200, { id: "1" }) : undefined)).http, readConfig(env()));
    expect(miss.status).toBe("warnings"); expect(miss.checks.find((c) => c.key === "permissions")!.message).toContain("leads_retrieval"); expect(miss.checks.find((c) => c.key === "app")!.ok).toBe(false);
  });
  it("o token do servidor só vale para a organização configurada", async () => {
    const sb = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: ORG } }) }) }) }) };
    await expect(serverTokenFor(sb, env(), ORG)).resolves.toBe(TOKEN);
    await expect(serverTokenFor(sb, env(), "outra")).rejects.toMatchObject({ code: "permission_denied" });
    await expect(serverTokenFor(sb, env({ META_ACCESS_TOKEN: "" }), ORG)).rejects.toMatchObject({ code: "not_configured" });
  });
  it("redação: segredos conhecidos, parâmetros de URL, tokens, e-mails e telefones", () => {
    const out = redact(new Error(`x ${APP_SECRET} access_token=abc123&code=zzz Bearer qwe.rty EAAB1234567890abcdefghij pessoa@example.com +5511900000000`), SECRETS);
    for (const s of [APP_SECRET, "abc123", "zzz", "qwe.rty", "EAAB1234567890abcdefghij", "pessoa@example.com", "5511900000000"]) expect(out).not.toContain(s);
  });
  it("total de leads da Meta não é somado em dobro", () => {
    expect(metaLeadResults({ lead: 5, "onsite_conversion.lead_grouped": 5 })).toBe(5);
    expect(metaLeadResults({ "onsite_conversion.lead_grouped": 3 })).toBe(3); expect(metaLeadResults({ link_click: 9 })).toBe(0);                  // há ações, mas nenhuma de lead
  });
});
