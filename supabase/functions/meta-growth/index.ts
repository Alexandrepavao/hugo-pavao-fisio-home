// @ts-ignore - resolvido pelo Supabase Edge Runtime no deploy
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// @ts-ignore - resolvido pelo Supabase Edge Runtime no deploy
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ApiError, defaultDeps } from "../marketing-ads/http.ts";
import { createHandler, type GrowthDb, type Who } from "./handler.ts";

/**
 * Meta Growth (app "HP Growth"): webhook de Lead Ads, fila de leads → CRM, recuperação em lote e teste de conexão. Publicar SEM verify_jwt
 * (a Meta não envia JWT): o webhook é protegido pelo token de verificação e pela assinatura; as demais rotas conferem o JWT e o papel aqui.
 * Variáveis e passo a passo: docs/meta-growth.md.
 */
// @ts-ignore - Deno é global no Edge Runtime
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
// @ts-ignore
const service = () => createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

async function whoami(req: Request): Promise<Who | null> {
  const auth = req.headers.get("Authorization"); if (!auth) return null;
  // @ts-ignore
  const c = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await c.rpc("mkt_whoami"); if (error || !data?.user_id || !data?.org_id) return null; return data;
}

const sb = service();
const rpc = async (name: string, args: Record<string, unknown>): Promise<any> => { const { data, error } = await sb.rpc(name, args); if (error) throw new ApiError("db", error.message); return data; };
const db: GrowthDb = {
  orgId: async (slug) => (await sb.from("organizations").select("id").eq("slug", slug).maybeSingle()).data?.id ?? null,
  leads: (orgId) => ({
    enqueue: (rows, via) => rpc("meta_lead_enqueue", { p_org: orgId, p_rows: rows, p_via: via }),
    claim: async (limit) => (await rpc("meta_leads_claim", { p_org: orgId, p_limit: limit })) ?? [],
    ingest: (id, lead) => rpc("meta_lead_ingest", { p_id: id, p_lead: lead }),
    fail: async (id, code, message, permanent, release) => { await rpc("meta_lead_fail", { p_id: id, p_code: code, p_message: message, p_permanent: permanent, p_release: release }); },
  }),
  saveState: async (orgId, patch) => { await rpc("meta_growth_state_save", { p_org: orgId, p: patch }); },
  runStart: (orgId, kind, userId) => rpc("meta_run_start", { p_org: orgId, p_kind: kind, p_user: userId }),
  runFinish: async (run, status, t) => { await rpc("meta_run_finish", { p_run: run, p_status: status, p_found: t.found ?? 0, p_created: t.created ?? 0, p_duplicates: t.duplicates ?? 0, p_failed: t.failed ?? 0, p_code: t.code ?? null, p_message: t.message ?? null }); },
  connect: async (orgId, userId, account, version) => { await rpc("meta_growth_connect", { p_org: orgId, p_user: userId, p_account: account, p_version: version }); },
};

const handle = createHandler({
  env, http: defaultDeps(), db, whoami,
  // @ts-ignore - EdgeRuntime é global no Supabase: mantém a função viva depois da resposta
  background: (work) => (globalThis as any).EdgeRuntime?.waitUntil ? (globalThis as any).EdgeRuntime.waitUntil(work) : void work,
  log: (m) => console.warn(m),
});

// @ts-ignore
Deno.serve(handle);
