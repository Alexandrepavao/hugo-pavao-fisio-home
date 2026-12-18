// NOVO — Inteligência de criativos (Sprint 03 homologação). Respostas SIMULADAS: nada fala com a Meta. Prova o mapeamento dos campos oficiais do AdCreative, a leitura somente-GET,
// o desligamento por padrão e que uma falha nos criativos nunca afeta o gasto.
import { describe, expect, it } from "vitest";
import { ApiError, type HttpDeps } from "../../functions/marketing-ads/http";
import { META_CREATIVE_FIELDS, metaCreatives, parseMetaCreative, type MetaCfg } from "../../functions/marketing-ads/meta";
import { syncAccount, type Adapter, type Db } from "../../functions/marketing-ads/sync";

const META: MetaCfg = { appId: "123", appSecret: "segredo-do-app", version: "v26.0" };
const deps = (responses: unknown[]): HttpDeps & { calls: { url: string; init: RequestInit }[] } => {
  const calls: { url: string; init: RequestInit }[] = []; let i = 0;
  return { calls, maxRetries: 1, sleep: async () => undefined, fetch: (async (url: string, init: RequestInit) => { calls.push({ url: String(url), init }); return new Response(JSON.stringify(responses[Math.min(i++, responses.length - 1)]), { status: 200 }); }) as typeof fetch };
};

describe("parseMetaCreative: campos oficiais do AdCreative", () => {
  it("imagem em link ad: texto, título, descrição, botão e miniatura", () => {
    const r = parseMetaCreative({ id: "111", name: "Joelho 1", status: "ACTIVE", thumbnail_url: "https://scontent.xx.fbcdn.net/t.jpg", object_type: "SHARE", effective_object_story_id: "1_2",
      object_story_spec: { link_data: { message: "Avalie seu joelho", name: "Fisioterapia", description: "Primeira avaliação", call_to_action: { type: "WHATSAPP_MESSAGE" }, image_hash: "abc" } } }, "2026-10-01T10:00:00-0300");
    expect(r).toMatchObject({ external_id: "111", format: "image", body: "Avalie seu joelho", title: "Fisioterapia", description: "Primeira avaliação", cta_type: "WHATSAPP_MESSAGE", status: "ACTIVE", story_ref: "1_2", ad_created_at: "2026-10-01T10:00:00-0300", variants: {} });
  });
  it("vídeo, carrossel, dinâmico e post existente", () => {
    expect(parseMetaCreative({ id: "2", object_story_spec: { video_data: { video_id: "99", message: "Veja", title: "Título", link_description: "Desc", call_to_action: { type: "LEARN_MORE" }, image_url: "https://x" } } })).toMatchObject({ format: "video", video_ref: "99", body: "Veja", title: "Título", description: "Desc", cta_type: "LEARN_MORE" });
    expect(parseMetaCreative({ id: "3", object_story_spec: { link_data: { child_attachments: [{}, {}, {}] } } }).format).toBe("carousel");
    const d = parseMetaCreative({ id: "4", asset_feed_spec: { bodies: [{ text: "A" }, { text: "B" }], titles: [{ text: "T" }], descriptions: [], images: [{}, {}], videos: [], call_to_action_types: ["SHOP_NOW"] } });
    expect(d).toMatchObject({ format: "dynamic", body: "A", title: "T", cta_type: "SHOP_NOW", variants: { bodies: 2, titles: 1, descriptions: 0, images: 2, videos: 0 } });
    expect(parseMetaCreative({ id: "5", effective_object_story_id: "1_9" }).format).toBe("post");
    expect(parseMetaCreative({ id: "6" })).toMatchObject({ format: "unknown", body: null, title: null, thumbnail_url: null, cta_type: null });
  });
  it("não carrega nada além do necessário: sem hash de imagem, sem destino de link, sem dados de público", () => {
    const r = JSON.stringify(parseMetaCreative({ id: "7", image_hash: "HASHSECRETO", link_url: "https://x.y/?pii=1", url_tags: "a=b", object_story_spec: { link_data: { link: "https://site.com/?cpf=1", message: "oi" } }, targeting: { genders: [1] } }));
    expect(r).not.toMatch(/HASHSECRETO|pii=1|cpf=1|a=b|genders|"link_url"|url_tags/);
  });
});

describe("metaCreatives: leitura somente GET do edge adcreatives", () => {
  it("pede só campos documentados, miniatura 320, pagina e mapeia com a data do anúncio", async () => {
    const d = deps([{ data: [{ id: "10", name: "C1", body: "B" }, { id: "11" }, { nope: 1 }], paging: { next: "https://graph.facebook.com/v26.0/act_1/adcreatives?after=XYZ" } }, { data: [{ id: "12" }] }]);
    const r = await metaCreatives(d, META, "tok", "act_1", new Map([["10", "2026-09-01T00:00:00-0300"]]));
    expect(r.rows.map((x) => x.external_id)).toEqual(["10", "11", "12"]); expect(r.rows[0].ad_created_at).toBe("2026-09-01T00:00:00-0300"); expect(r.rows[1].ad_created_at).toBeNull(); expect(r.pages).toBe(2);
    const u = new URL(d.calls[0].url); expect(u.pathname).toContain("/act_1/adcreatives"); expect(u.searchParams.get("thumbnail_width")).toBe("320"); expect(u.searchParams.get("fields")).toBe(META_CREATIVE_FIELDS);
    expect(d.calls.every((c) => (c.init?.method ?? "GET") === "GET")).toBe(true);
    expect(META_CREATIVE_FIELDS).not.toMatch(/targeting|url_tags|image_hash|(^|[,{])link_url|account_id|actor_id/);
  });
});

// ---- orquestração
const mkDb = () => { const c: any = { finish: null, creatives: [] as any[], metrics: 0 };
  const db: Db = { runStart: async () => "run-1", heartbeat: async () => undefined, finish: async (_r, status, rows, code, message) => { c.finish = { status, rows, code, message }; }, ingestEntities: async () => undefined,
    ingestMetrics: async (_r, _l, rows) => { c.metrics += rows.length; return rows.length; }, ingestCreatives: async (rows) => { c.creatives.push(...rows); return rows.length; } };
  return { db, c }; };
const adapter = (over: Partial<Adapter> = {}): Adapter => ({ platform: "meta", version: "v26.0", defs: {}, accountInfo: async () => ({ currency: "BRL", timezone: "America/Sao_Paulo" }),
  entities: async () => ({ campaigns: [{ external_id: "c1" }], adsets: [], ads: [{ external_id: "a1", creative_ref: "10", created_at: "2026-10-05T00:00:00-0300" }, { external_id: "a2", creative_ref: "10", created_at: "2026-09-01T00:00:00-0300" }, { external_id: "a3", creative_ref: null, created_at: "2026-08-01T00:00:00-0300" }], pages: 1, retries: 0 }),
  metrics: async (level, since) => ({ rows: level === "campaign" ? [{ campaign_external_id: "c1", day: since, spend: 10, impressions: 100, link_clicks: 5 }] : [], pages: 1, retries: 0 }), ...over });
const ctx = () => ({ kind: "scheduled" as const, account: { currency: "BRL", timezone: "America/Sao_Paulo" }, settings: { backfill_days: 3, reprocess_days: 1 }, coverage: { okDays: [] as string[], failedDays: [] as string[] }, now: new Date("2026-11-10T12:00:00Z") });

describe("syncAccount com criativos", () => {
  it("desligado por padrão: sem adaptador de criativos nada é lido nem gravado", async () => {
    const { db, c } = mkDb(); const r = await syncAccount(db, adapter(), ctx()); expect(r.status).toBe("ok"); expect(c.creatives).toHaveLength(0);
  });
  it("ligado: usa a data do anúncio MAIS ANTIGO do criativo e grava os criativos", async () => {
    const { db, c } = mkDb(); let seen: Map<string, string> | null = null;
    const r = await syncAccount(db, adapter({ creatives: async (by) => { seen = by; return { rows: [{ external_id: "10" }], pages: 1, retries: 0 }; } }), ctx());
    expect(r.status).toBe("ok"); expect(seen!.get("10")).toBe("2026-09-01T00:00:00-0300"); expect(seen!.has("null")).toBe(false); expect(c.creatives).toEqual([{ external_id: "10" }]);
  });
  it("falha nos criativos NÃO afeta o gasto: o gasto é gravado e o aviso fica registrado (nunca zero, nunca bloqueio)", async () => {
    const { db, c } = mkDb(); const r = await syncAccount(db, adapter({ creatives: async () => { throw new ApiError("permission_denied", "sem permissão para criativos"); } }), ctx());
    expect(c.metrics).toBeGreaterThan(0); expect(r.daysOk).toBeGreaterThan(0); expect(r.daysFailed).toBe(0); expect(c.finish.message).toMatch(/criativos/); expect(c.creatives).toHaveLength(0);
  });
});
