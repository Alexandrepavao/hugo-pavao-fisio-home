// @ts-ignore - resolvido pelo Supabase Edge Runtime no deploy
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// @ts-ignore - resolvido pelo Supabase Edge Runtime no deploy
import { createClient } from "jsr:@supabase/supabase-js@2";
import { createHandler, type ChatDb, type ChatStorage, type UserRpc } from "./handler.ts";

/**
 * HP Chat (app Meta "HP Chat" — WhatsApp Cloud API oficial). Publicar SEM verify_jwt (a Meta não envia JWT): o webhook é protegido pelo token de
 * verificação e pela assinatura; /send e as rotas de administração conferem o JWT e o papel no banco. Variáveis e passo a passo: docs/hp-chat.md.
 */
// @ts-ignore - Deno é global no Edge Runtime
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const rpc = async (name: string, args: Record<string, unknown>): Promise<any> => { const { data, error } = await sb.rpc(name, args); if (error) throw new Error(`${name}: ${error.message}`); return data; };

const db: ChatDb = {
  enqueue: (events) => rpc("chat_events_enqueue", { p_events: events }),
  drain: (limit) => rpc("chat_events_drain", { p_limit: limit }),
  sendBegin: async (id) => (await rpc("chat_send_begin", { p_message: id })) === true,
  sendAccepted: async (id, wamid) => { await rpc("chat_send_accepted", { p_message: id, p_wamid: wamid }); },
  sendFailed: async (id, code, text) => { await rpc("chat_send_failed", { p_message: id, p_code: code, p_text: text }); },
  templatesSync: (accountId, rows) => rpc("chat_templates_sync", { p_account: accountId, p_rows: rows }),
  mediaPending: async (limit) => (await rpc("chat_media_pending", { p_limit: limit })) ?? [],
  mediaMark: async (id, status, o) => { await rpc("chat_media_mark", { p_media: id, p_status: status, p_size: o?.size ?? null, p_error: o?.error ?? null, p_mime: o?.mime ?? null }); },
  mediaQuotaOk: async (org, size) => (await rpc("chat_media_quota_ok", { p_org: org, p_size: size })) === true,
  autoSyncDue: async () => (await rpc("chat_meta_auto_due", {})) ?? [],
  autoSyncStart: async (org, from, to) => { const r = await rpc("chat_meta_auto_start", { p_org: org, p_from: from, p_to: to }); return typeof r === "string" ? r : null; },
  autoSyncIngest: async (org, run, waba, rows) => (await rpc("chat_meta_auto_ingest", { p_org: org, p_run: run, p_waba: waba, p_rows: rows }))?.ok === true,
  autoSyncFinish: async (org, run, r) => { await rpc("chat_meta_auto_finish", { p_org: org, p_run: run, p_status: r.status, p_pages: r.pages, p_rows: r.rows, p_http: r.http, p_code: r.code, p_message: r.message, p_retries: r.retries }); },
};

const storage: ChatStorage = {
  get: async (path) => { const { data, error } = await sb.storage.from("chat-media").download(path); if (error || !data) return null; return new Uint8Array(await data.arrayBuffer()); },
  put: async (path, bytes, mime) => { const { error } = await sb.storage.from("chat-media").upload(path, bytes, { contentType: mime, upsert: true }); return !error; },
};

const userRpc: UserRpc = async (req, name, args) => {
  const c = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data, error } = await c.rpc(name, args); return { data, error: error ? { code: error.code, message: error.message } : null };
};

const handle = createHandler({
  env, fetch: (...a) => fetch(...a), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), db, storage, userRpc,
  // @ts-ignore - EdgeRuntime é global no Supabase: mantém a função viva depois da resposta
  background: (work) => (globalThis as any).EdgeRuntime?.waitUntil ? (globalThis as any).EdgeRuntime.waitUntil(work) : void work,
  log: (m) => console.warn(m),
});

// @ts-ignore
Deno.serve(handle);
