// Rotas do HP Chat (WhatsApp Cloud API). Banco, sessão e rede injetados → testável sem a Meta e sem o Supabase.
//   GET  /webhook          → verificação inicial da Meta                                                  [público: exige o token de verificação]
//   POST /webhook          → mensagens e status                                                            [público: exige X-Hub-Signature-256 válida]
//   POST /send             → envia texto ou modelo (um por vez)                                            [atendente da conversa: JWT + permissões do banco]
//   POST /process          → processa a fila de eventos agora                                              [administrador]
//   GET  /status           → o que está configurado (sem segredos), contas, modelos, fila                  [administrador]
//   POST /test             → testa credencial, número e inscrição do webhook                               [administrador]
//   POST /templates/sync   → atualiza o espelho dos modelos aprovados                                      [administrador]
import { ApiError } from "../marketing-ads/http.ts";
import { redact } from "../marketing-ads/redact.ts";
import type { Env } from "../marketing-ads/server-token.ts";
import { publicChatConfig, readChatConfig, type ChatConfig } from "./config.ts";
import { getJson, mapTemplate, sendMessage, type GraphCtx, type TemplateRow } from "./graph.ts";
import { MAX_BODY_BYTES, parseEvents, verifyHandshake, verifySignature, type ChatEvent } from "./webhook.ts";

export interface ChatDb {
  enqueue(events: ChatEvent[]): Promise<{ new: number; duplicates: number; ignored: number }>;
  drain(limit: number): Promise<{ done: number; failed: number; stuck_sends: number }>;
  sendBegin(messageId: string): Promise<boolean>;
  sendAccepted(messageId: string, wamid: string): Promise<void>;
  sendFailed(messageId: string, code: string, text: string): Promise<void>;
  templatesSync(accountId: string, rows: TemplateRow[]): Promise<{ synced: number }>;
}
/** Chamada ao banco com o JWT de QUEM chamou (as regras de permissão do banco valem para ele). */
export type UserRpc = (req: Request, name: string, args: Record<string, unknown>) => Promise<{ data: any; error: { code?: string; message: string } | null }>;
export interface Deps { env: Env; fetch: typeof fetch; sleep: (ms: number) => Promise<void>; db: ChatDb; userRpc: UserRpc; background(work: Promise<unknown>): void; log(message: string): void }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createHandler(deps: Deps) {
  const { env, db } = deps;
  const origins = () => [env("MKT_RETURN_URL"), ...env("MKT_ALLOWED_ORIGINS").split(",")].map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
  const cors = (req: Request) => { const o = req.headers.get("origin") ?? ""; return { "Access-Control-Allow-Origin": origins().includes(o) ? o : "null", Vary: "Origin", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" }; };
  const json = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const webhookUrl = () => `${env("SUPABASE_URL")}/functions/v1/hp-chat/webhook`;
  const graph = (c: ChatConfig): GraphCtx => ({ fetch: deps.fetch, sleep: deps.sleep, version: c.version, token: c.accessToken, appSecret: c.appSecret, secrets: c.secrets });
  const sendReady = (c: ChatConfig) => !!(c.accessToken && c.appSecret);

  async function webhook(req: Request, c: ChatConfig): Promise<Response> {
    if (req.method === "GET") {
      const v = verifyHandshake(new URL(req.url), c.verifyToken);
      return v.ok ? new Response(v.challenge, { status: 200, headers: { "Content-Type": "text/plain" } }) : new Response("forbidden", { status: 403 });
    }
    if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
    if (!c.appSecret) return new Response("not configured", { status: 503 });                          // fail closed: a Meta reenvia depois
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return new Response("too large", { status: 413 });
    const raw = new Uint8Array(await req.arrayBuffer());
    if (raw.byteLength > MAX_BODY_BYTES) return new Response("too large", { status: 413 });
    if (!(await verifySignature(raw, req.headers.get("x-hub-signature-256"), c.appSecret))) { deps.log("hp-chat: aviso recusado por assinatura inválida"); return new Response("invalid signature", { status: 401 }); }
    let payload: unknown; try { payload = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response("invalid json", { status: 400 }); }
    const { events } = parseEvents(payload);
    if (events.length) {
      await db.enqueue(events);                                         // PERSISTE antes de responder; se falhar → 500 e a Meta reenvia (a chave única evita duplicidade)
      deps.background(db.drain(100).catch((e) => deps.log(`hp-chat: ${redact(e, c.secrets)}`)));
    }
    return new Response("EVENT_RECEIVED", { status: 200 });
  }

  /** Corpo da Graph API para texto ou modelo (o servidor do banco já validou janela, autorização e variáveis). */
  const buildBody = (p: any) => p.kind === "template"
    ? { messaging_product: "whatsapp", recipient_type: "individual", to: p.to, type: "template",
        template: { name: p.template_name, language: { code: p.language }, ...(p.variables?.length ? { components: [{ type: "body", parameters: p.variables.map((t: string) => ({ type: "text", text: t })) }] } : {}) } }
    : { messaging_product: "whatsapp", recipient_type: "individual", to: p.to, type: "text", text: { preview_url: false, body: p.text } };

  async function send(req: Request, c: ChatConfig, body: any): Promise<Response> {
    if (!req.headers.get("authorization")) return json(req, 401, { error: "unauthenticated" });
    if (!UUID.test(String(body?.conversation_id ?? "")) || !UUID.test(String(body?.request_id ?? ""))) return json(req, 400, { error: "invalid_request", message: "Solicitação inválida." });
    const kind = body.kind === "template" ? "template" : "text";
    if (kind === "template" && !UUID.test(String(body?.template_id ?? ""))) return json(req, 400, { error: "invalid_request", message: "Escolha um modelo." });
    if (!sendReady(c)) return json(req, 200, { ok: false, reason: "nao_configurado", message: "O HP Chat ainda não tem as credenciais no servidor." });
    const { data: p, error } = await deps.userRpc(req, "chat_send_prepare", { p_conversation: body.conversation_id, p_request: body.request_id, p_kind: kind,
      p_text: kind === "text" ? String(body.text ?? "") : null, p_template: kind === "template" ? body.template_id : null, p_vars: Array.isArray(body.variables) ? body.variables.map((v: unknown) => String(v ?? "")) : [] });
    if (error) return json(req, error.code === "42501" ? 403 : 400, { error: error.code === "42501" ? "forbidden" : "rejected", message: redact(error.message, c.secrets).slice(0, 200) });
    if (!p?.ok) return json(req, 200, { ok: false, reason: p?.reason ?? "bloqueado", message: p?.message ?? "Envio não permitido." });
    if (p.duplicate) return json(req, 200, { ok: true, duplicate: true, message_id: p.message_id, status: p.status });
    if (c.phoneNumberId && c.phoneNumberId !== p.phone_number_id) {
      await db.sendFailed(p.message_id, "numero", "O número da conta não corresponde ao configurado no servidor."); return json(req, 200, { ok: false, reason: "numero", message: "O número da conta não corresponde ao configurado no servidor." });
    }
    if (!(await db.sendBegin(p.message_id))) return json(req, 200, { ok: true, duplicate: true, message_id: p.message_id });   // outra chamada já assumiu este envio
    let r;
    try { r = await sendMessage(graph(c), p.phone_number_id, buildBody(p)); }
    catch (e) { r = { ok: false as const, definite: false, code: "nao_confirmada", text: "Não foi possível confirmar se a mensagem saiu. Confira a conversa antes de tentar de novo." }; deps.log(`hp-chat: send: ${redact(e, c.secrets)}`); }
    if (r.ok) { await db.sendAccepted(p.message_id, r.wamid); return json(req, 200, { ok: true, message_id: p.message_id, status: "accepted" }); }
    await db.sendFailed(p.message_id, r.code, r.text);
    return json(req, 200, { ok: false, reason: r.code, message: r.text, message_id: p.message_id });
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    const parts = new URL(req.url).pathname.split("/").filter(Boolean); const route = parts.slice(parts.indexOf("hp-chat") + 1).join("/");
    const c = readChatConfig(env);
    try {
      if (route === "webhook") return await webhook(req, c);
      if (req.method === "POST" && route === "send") { let body: any = {}; try { body = await req.json(); } catch { body = {}; } return await send(req, c, body); }

      // ---- daqui em diante: somente administrador (o banco decide: chat_overview recusa quem não é gestor/administrador operacional)
      if (!req.headers.get("authorization")) return json(req, 401, { error: "unauthenticated" });
      const ov = await deps.userRpc(req, "chat_overview", {});
      if (ov.error) return json(req, ov.error.code === "42501" ? 403 : 401, { error: "forbidden", message: "Apenas administradores configuram o HP Chat." });
      const overview = ov.data;

      if (req.method === "GET" && route === "status") return json(req, 200, { variables: publicChatConfig(env), webhook_url: webhookUrl(), ...overview });
      if (req.method === "POST" && route === "process") return json(req, 200, { ok: true, ...(await db.drain(200)) });

      if (req.method === "POST" && route === "test") {
        const checks: { key: string; label: string; ok: boolean; message: string }[] = [];
        const add = (key: string, label: string, ok: boolean, message: string) => checks.push({ key, label, ok, message });
        add("secrets", "Credenciais no servidor", sendReady(c) && !!c.verifyToken && !!c.wabaId, sendReady(c) && c.verifyToken && c.wabaId ? "App Secret, token de acesso, token de verificação e conta do WhatsApp preenchidos." : "Faltam secrets WHATSAPP_* (veja o status).");
        if (sendReady(c)) {
          for (const a of overview.accounts ?? []) {
            try { const j = await getJson(graph(c), a.phone_number_id, { fields: "display_phone_number,verified_name,quality_rating" }); add(`phone:${a.phone_number_id}`, `Número ${a.display_phone ?? a.phone_number_id}`, true, `Acessível${j?.quality_rating ? ` · qualidade ${j.quality_rating}` : ""}.`); }
            catch (e) { add(`phone:${a.phone_number_id}`, `Número ${a.display_phone ?? a.phone_number_id}`, false, e instanceof ApiError ? e.message : "Falha ao consultar o número."); }
          }
          if (c.wabaId) {
            try { const j = await getJson(graph(c), `${c.wabaId}/subscribed_apps`); const ids = (j?.data ?? []).map((x: any) => String(x?.whatsapp_business_api_data?.id ?? x?.id ?? ""));
              const ok = c.appId ? ids.includes(c.appId) : ids.length > 0; add("subscribed", "App inscrito na conta do WhatsApp (webhook)", ok, ok ? "Inscrito." : "O app não está inscrito na conta: faça a inscrição no painel da Meta (WhatsApp › Configuração › Webhooks)."); }
            catch (e) { add("subscribed", "App inscrito na conta do WhatsApp (webhook)", false, e instanceof ApiError ? e.message : "Falha ao consultar a inscrição."); }
          }
        }
        return json(req, 200, { ok: true, status: checks.every((x) => x.ok) ? "connected" : "warnings", checks });
      }

      if (req.method === "POST" && route === "templates/sync") {
        if (!sendReady(c) || !c.wabaId) return json(req, 409, { error: "not_configured", message: "Faltam credenciais ou a conta do WhatsApp nos Secrets do servidor." });
        const accounts = (overview.accounts ?? []).filter((a: any) => a.waba_id === c.wabaId);
        if (!accounts.length) return json(req, 409, { error: "no_account", message: "Nenhuma conta do HP Chat cadastrada para a conta do WhatsApp configurada." });
        const rows: TemplateRow[] = []; let path = `${c.wabaId}/message_templates`; let query: Record<string, string> | undefined = { fields: "name,language,status,category,components", limit: "100" };
        for (let page = 0; page < 10; page++) {
          const j = await getJson(graph(c), path, query); for (const t of j?.data ?? []) { const m = mapTemplate(t); if (m) rows.push(m); }
          const next = j?.paging?.next; if (!next || typeof next !== "string") break; path = next; query = undefined;
        }
        let synced = 0; for (const a of accounts) synced = (await db.templatesSync(a.id, rows)).synced;
        return json(req, 200, { ok: true, synced, eligible: rows.filter((r) => r.status === "APPROVED" && r.category === "UTILITY" && r.supported).length });
      }
      return json(req, 404, { error: "not_found" });
    } catch (e) {
      const message = redact(e, c.secrets).slice(0, 200); deps.log(`hp-chat: ${route}: ${message}`);
      if (route === "webhook") return new Response("error", { status: 500 });                      // sem detalhes para quem chama de fora; a Meta reenvia
      return json(req, e instanceof ApiError ? 502 : 500, { error: e instanceof ApiError ? e.code : "internal", message });
    }
  };
}
