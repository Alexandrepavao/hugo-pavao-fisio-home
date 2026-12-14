// Edge Function `site-checkout` (pública: `verify_jwt` desligado — quem paga é visitante e o aviso da InfinitePay não traz JWT).
//   POST /create   { request_id }                            cria (ou reaproveita) o checkout de um envio do formulário
//   POST /webhook  aviso da InfinitePay (sem assinatura)      só dispara a reconsulta
//   POST /return   { order_nsu, transaction_nsu, slug }       o pagador voltou: só dispara a reconsulta
import { createClient } from "npm:@supabase/supabase-js@2";
import { create, verify, type Deps } from "./logic.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const env = (k: string) => Deno.env.get(k) ?? "";
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const route = new URL(req.url).pathname.replace(/^.*\/site-checkout/, "");
  const body = await req.json().catch(() => null);
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
  const deps: Deps = { fetch: (u, i) => fetch(u, i), rpc: async (fn, args) => { const { data, error } = await db.rpc(fn, args); return { data, error }; } };
  try {
    if (route === "/create") { const o = await create(deps, body, req.headers.get("origin"), `${env("SUPABASE_URL")}/functions/v1/site-checkout/webhook`); return reply(o.status, o.body); }
    if (route === "/webhook" || route === "/return") { const o = await verify(deps, body); return reply(o.status, o.body); }
    return reply(404, { error: "not_found" });
  } catch (e) {
    console.error("site-checkout", route, e instanceof Error ? e.message : "erro");
    return reply(500, { error: "internal" });
  }
});
