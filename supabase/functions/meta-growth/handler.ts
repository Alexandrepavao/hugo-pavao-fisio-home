// Rotas do Meta Growth (banco, sessão e rede injetados → testável sem Meta nem Supabase).
//   GET  /webhook           → verificação inicial da Meta                                                   [público: exige o token de verificação]
//   POST /webhook           → avisos de lead                                                                 [público: exige X-Hub-Signature-256 válida]
//   POST /process           → processa a fila (agenda de 5 min com x-cron-secret, ou administrador)
//   GET  /status            → o que está configurado (sem segredos) e a URL do webhook                       [administrador]
//   POST /test              → "Testar conexão"                                                               [administrador]
//   POST /sync {days?}      → ativa a conexão de anúncios com o token do servidor e recupera leads           [administrador]
//   POST /reach {from,to,level} → alcance único do período, consultado na hora (não é somável a partir dos dias) [administrador]
import { sameSecret } from "../marketing-ads/crypto.ts";
import { ApiError, type HttpDeps } from "../marketing-ads/http.ts";
import { pages } from "../marketing-ads/meta.ts";
import { redact } from "../marketing-ads/redact.ts";
import type { Env } from "../marketing-ads/server-token.ts";
import { checkConnection, type CheckResult } from "./check.ts";
import { publicConfig, readConfig, type GrowthConfig } from "./config.ts";
import type { MetaCtx } from "./leads.ts";
import { backfillLeads, processQueue, type LeadDb } from "./process.ts";
import { MAX_BODY_BYTES, parseJsonKeepingIds, parseLeadgen, verifyHandshake, verifySignature } from "./webhook.ts";

export interface Who { user_id: string; org_id: string; is_admin: boolean }
export interface RunTotals { found?: number; created?: number; duplicates?: number; failed?: number; code?: string | null; message?: string | null }
export interface GrowthDb {
  /** id da organização dona das credenciais (META_ORG_SLUG) */
  orgId(slug: string): Promise<string | null>;
  leads(orgId: string): LeadDb;
  saveState(orgId: string, patch: Record<string, unknown>): Promise<void>;
  runStart(orgId: string, kind: "connection_test" | "leads_backfill" | "leads_process", userId: string | null): Promise<string>;
  runFinish(runId: string, status: "ok" | "partial" | "error", totals: RunTotals): Promise<void>;
  connect(orgId: string, userId: string, account: NonNullable<CheckResult["account"]>, version: string): Promise<void>;
}
export interface Deps { env: Env; http: HttpDeps; db: GrowthDb; whoami(req: Request): Promise<Who | null>; background(work: Promise<unknown>): void; log(message: string): void; now?: () => number }

export function createHandler(deps: Deps) {
  const { env, http, db } = deps; const now = deps.now ?? Date.now;
  const origins = () => [env("MKT_RETURN_URL"), ...env("MKT_ALLOWED_ORIGINS").split(",")].map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
  const cors = (req: Request) => { const o = req.headers.get("origin") ?? ""; return { "Access-Control-Allow-Origin": origins().includes(o) ? o : "null", Vary: "Origin", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-secret", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" }; };
  const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const webhookUrl = () => `${env("SUPABASE_URL")}/functions/v1/meta-growth/webhook`;
  const metaCtx = (c: GrowthConfig): MetaCtx => ({ http, cfg: { appId: c.appId, appSecret: c.appSecret, version: c.version }, token: c.accessToken, pageId: c.pageId });
  const leadsReady = (c: GrowthConfig) => !!(c.appId && c.appSecret && c.accessToken && c.pageId);

  /** Processa o que estiver na fila e registra a execução (só quando houve algo a fazer). */
  async function drain(c: GrowthConfig, orgId: string, userId: string | null, budgetMs: number) {
    if (!leadsReady(c)) return null;
    const r = await processQueue(db.leads(orgId), metaCtx(c), { deadline: now() + budgetMs, secrets: c.secrets, now });
    if (r.processed || r.failed) {
      const run = await db.runStart(orgId, "leads_process", userId);
      await db.runFinish(run, r.failed ? (r.processed ? "partial" : "error") : "ok", { found: r.processed + r.failed, created: r.created, duplicates: r.attached, failed: r.failed, code: r.errorCode, message: r.errorMessage });
    }
    return r;
  }

  async function webhook(req: Request, c: GrowthConfig): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "GET") {
      const v = verifyHandshake(url, c.verifyToken);
      if (!v.ok) return new Response("forbidden", { status: 403 });
      const orgId = await db.orgId(c.orgSlug); if (orgId) deps.background(db.saveState(orgId, { webhook_verified: true }));
      return new Response(v.challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
    if (!c.appSecret || !c.pageId) return new Response("not configured", { status: 503 });           // a Meta reenvia depois
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return new Response("too large", { status: 413 });
    const raw = new Uint8Array(await req.arrayBuffer());
    if (raw.byteLength > MAX_BODY_BYTES) return new Response("too large", { status: 413 });
    if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256"), c.appSecret))) { deps.log("meta-growth: aviso recusado por assinatura inválida"); return new Response("invalid signature", { status: 401 }); }
    let payload: unknown; try { payload = parseJsonKeepingIds(new TextDecoder().decode(raw)); } catch { return new Response("invalid json", { status: 400 }); }
    const { leads } = parseLeadgen(payload, c.pageId);
    if (leads.length) {
      const orgId = await db.orgId(c.orgSlug); if (!orgId) return new Response("not configured", { status: 503 });
      await db.leads(orgId).enqueue(leads, "webhook");                                              // falha aqui → 500 → a Meta reenvia
      deps.background(drain(c, orgId, null, 50_000).catch((e) => deps.log(`meta-growth: ${redact(e, c.secrets)}`)));   // busca na Graph API depois de responder
    }
    return new Response("EVENT_RECEIVED", { status: 200 });
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    const parts = new URL(req.url).pathname.split("/").filter(Boolean); const route = parts.slice(parts.indexOf("meta-growth") + 1).join("/");
    const c = readConfig(env);
    try {
      if (route === "webhook") return await webhook(req, c);

      if (route === "process" && req.method === "POST" && req.headers.get("x-cron-secret")) {
        if (!sameSecret(req.headers.get("x-cron-secret")!, env("MKT_SYNC_SECRET"))) return json(req, 401, { error: "unauthorized" });
        const orgId = await db.orgId(c.orgSlug); const r = orgId ? await drain(c, orgId, null, 100_000) : null;
        return json(req, 200, { ok: true, processed: r?.processed ?? 0, failed: r?.failed ?? 0 });
      }

      // ---- daqui em diante: somente administrador da organização dona das credenciais
      const who = await deps.whoami(req); if (!who) return json(req, 401, { error: "unauthenticated" });
      if (!who.is_admin) return json(req, 403, { error: "forbidden", message: "Apenas administradores configuram as integrações." });
      const orgId = await db.orgId(c.orgSlug);
      if (!orgId || orgId !== who.org_id) return json(req, 403, { error: "forbidden", message: "As credenciais configuradas no servidor pertencem a outra organização." });
      let body: any = {}; if (req.method === "POST") { try { body = await req.json(); } catch { body = {}; } }

      if (req.method === "GET" && route === "status") return json(req, 200, { variables: publicConfig(env), webhook_url: webhookUrl(), cron_ready: !!env("MKT_SYNC_SECRET") });

      if (req.method === "POST" && route === "process") {
        const r = await drain(c, orgId, who.user_id, 100_000);
        if (!r) return json(req, 409, { error: "not_configured", message: "Faltam credenciais ou a Página nos Secrets do servidor." });
        return json(req, 200, { ok: true, ...r });
      }

      if (req.method === "POST" && route === "test") {
        const run = await db.runStart(orgId, "connection_test", who.user_id);
        const r = await checkConnection(http, c);
        const { account: _account, ...state } = r;
        await db.saveState(orgId, { ...state, checked_by: who.user_id });
        const bad = r.checks.filter((x) => !x.ok);
        await db.runFinish(run, r.status === "connected" ? "ok" : r.status === "warnings" ? "partial" : "error", { found: r.checks.length, failed: bad.length, code: r.status === "connected" ? null : r.status, message: bad.map((x) => `${x.label}: ${x.message}`).join(" · ").slice(0, 400) || null });
        return json(req, 200, { ok: true, status: r.status, checks: r.checks });
      }

      if (req.method === "POST" && route === "sync") {
        const r = await checkConnection(http, c);
        const { account, ...state } = r;
        await db.saveState(orgId, { ...state, checked_by: who.user_id });
        if (r.status === "not_configured" || r.status === "auth_error") return json(req, 409, { error: r.status, message: r.checks.find((x) => !x.ok)?.message ?? "Conexão indisponível." });
        let ads = false; let adsMessage: string | null = null;
        if (account) { try { await db.connect(orgId, who.user_id, account, c.version); ads = true; } catch (e) { adsMessage = redact(e, c.secrets); } }
        else adsMessage = r.checks.find((x) => x.key === "ad_account")?.message ?? "Conta de anúncios inacessível.";
        let leads: unknown = null;
        if (leadsReady(c) && r.checks.find((x) => x.key === "page")?.ok) {
          const run = await db.runStart(orgId, "leads_backfill", who.user_id);
          try {
            const b = await backfillLeads(db.leads(orgId), metaCtx(c), Number(body.days ?? 7), { deadline: now() + 90_000, secrets: c.secrets, now });
            await db.runFinish(run, b.errorCode ? (b.processed ? "partial" : "error") : "ok", { found: b.found, created: b.created, duplicates: b.duplicates, failed: b.failed, code: b.errorCode, message: b.errorMessage });
            leads = { found: b.found, created: b.created, attached: b.attached, duplicates: b.duplicates, failed: b.failed, forms: b.forms, error: b.errorMessage };
          } catch (e) {
            const code = e instanceof ApiError ? e.code : "internal"; const message = redact(e, c.secrets);
            await db.runFinish(run, "error", { code, message }); leads = { error: message };
          }
        }
        return json(req, 200, { ok: true, ads_ready: ads, ads_message: adsMessage, leads });
      }

      if (req.method === "POST" && route === "reach") {
        const level = ["campaign", "adset", "ad"].includes(body.level) ? (body.level as "campaign" | "adset" | "ad") : "campaign";
        const day = /^\d{4}-\d{2}-\d{2}$/;
        if (!day.test(body.from ?? "") || !day.test(body.to ?? "") || body.to < body.from) return json(req, 400, { error: "invalid_period" });
        if (!c.accessToken || !c.appSecret || !c.adAccountId) return json(req, 409, { error: "not_configured", message: "Faltam credenciais nos Secrets do servidor." });
        const idField = `${level}_id`;
        const r = await pages(http, { appId: c.appId, appSecret: c.appSecret, version: c.version }, c.accessToken, `${c.adAccountId}/insights`, { level, time_range: JSON.stringify({ since: body.from, until: body.to }), fields: `${idField},reach`, limit: "500" });
        return json(req, 200, { ok: true, level, from: body.from, to: body.to, reach: Object.fromEntries(r.rows.map((x) => [String(x[idField]), Number(x.reach)])) });
      }
      return json(req, 404, { error: "not_found" });
    } catch (e) {
      const message = redact(e, c.secrets).slice(0, 200); deps.log(`meta-growth: ${route}: ${message}`);
      if (route === "webhook") return new Response("error", { status: 500 });                     // sem detalhes para quem chama de fora
      return json(req, e instanceof ApiError ? 502 : 500, { error: e instanceof ApiError ? e.code : "internal", message });
    }
  };
}
