// Rotas do HP Chat (WhatsApp Cloud API). Banco, sessão e rede injetados → testável sem a Meta e sem o Supabase.
//   GET  /webhook          → verificação inicial da Meta                                                  [público: exige o token de verificação]
//   POST /webhook          → mensagens e status                                                            [público: exige X-Hub-Signature-256 válida]
//   POST /send             → envia texto, modelo ou arquivo (um por vez)                                   [atendente da conversa: JWT + permissões do banco]
//   POST /media/retry      → tenta de novo baixar um arquivo recebido que falhou                           [quem lê a conversa: JWT + permissões do banco]
//   POST /process          → processa a fila de eventos agora                                              [administrador]
//   GET  /status           → o que está configurado (sem segredos), contas, modelos, fila                  [administrador]
//   POST /test             → testa credencial, número e inscrição do webhook                               [administrador]
//   POST /templates/sync   → atualiza o espelho dos modelos aprovados                                      [administrador]
//   POST /billing/pricing-sync → lê da Meta (SOMENTE LEITURA) o custo e o volume por dia e categoria (pricing_analytics)  [administrador]
//   POST /billing/sync     → lê a moeda e o id de fuso da conta do WhatsApp na Meta (custos, sprint 02.6)  [administrador]
import { ApiError } from "../marketing-ads/http.ts";
import { redact } from "../marketing-ads/redact.ts";
import type { Env } from "../marketing-ads/server-token.ts";
import { publicChatConfig, readChatConfig, type ChatConfig } from "./config.ts";
import { downloadMedia, getJson, mapTemplate, sendMessage, uploadMedia, type GraphCtx, type TemplateRow } from "./graph.ts";
import { RATE_LIMIT_CODES, analyticsField, chunkPeriod, dayStartUnix, daysBetween, normalizeDataPoints, retryDelay, type PricingRow } from "./pricing.ts";
import { sameSecret } from "../marketing-ads/crypto.ts";
import { MAX_BODY_BYTES, parseEvents, verifyHandshake, verifySignature, type ChatEvent } from "./webhook.ts";

export interface ChatDb {
  enqueue(events: ChatEvent[]): Promise<{ new: number; duplicates: number; ignored: number }>;
  drain(limit: number): Promise<{ done: number; failed: number; stuck_sends: number }>;
  sendBegin(messageId: string): Promise<boolean>;
  sendAccepted(messageId: string, wamid: string): Promise<void>;
  sendFailed(messageId: string, code: string, text: string): Promise<void>;
  templatesSync(accountId: string, rows: TemplateRow[]): Promise<{ synced: number }>;
  mediaPending(limit: number): Promise<{ id: string; type: string; mime: string; provider_media_id: string; path: string; org_id: string }[]>;
  mediaMark(id: string, status: "stored" | "too_large" | "failed" | "unsupported", o?: { size?: number | null; error?: string | null; mime?: string | null }): Promise<void>;
  mediaQuotaOk(org: string, size: number): Promise<boolean>;
  /** Sincronização automática dos custos da Meta (chave de serviço; opcionais para não quebrar testes antigos). */
  autoSyncDue?(): Promise<{ org_id: string; from: string; to: string }[]>;
  autoSyncStart?(org: string, from: string, to: string): Promise<string | null>;
  autoSyncIngest?(org: string, run: string, waba: string, rows: unknown[]): Promise<boolean>;
  autoSyncFinish?(org: string, run: string, r: { status: string; pages: number; rows: number; http: number | null; code: string | null; message: string | null; retries: number }): Promise<void>;
}
/** Armazenamento privado dos arquivos (bucket chat-media, acessado só pelo servidor com a chave de serviço). */
export interface ChatStorage { get(path: string): Promise<Uint8Array | null>; put(path: string, bytes: Uint8Array, mime: string): Promise<boolean> }
/** Chamada ao banco com o JWT de QUEM chamou (as regras de permissão do banco valem para ele). */
export type UserRpc = (req: Request, name: string, args: Record<string, unknown>) => Promise<{ data: any; error: { code?: string; message: string } | null }>;
export interface Deps { env: Env; fetch: typeof fetch; sleep: (ms: number) => Promise<void>; db: ChatDb; storage: ChatStorage; userRpc: UserRpc; background(work: Promise<unknown>): void; log(message: string): void }

const addDay = (iso: string) => new Date(Date.parse(`${iso}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WAMID_OK = /^[A-Za-z0-9._=+/-]{5,200}$/;
/** Limite interno por arquivo (20 MB), sempre dentro do que a API oficial aceita por tipo. */
export const MEDIA_MAX_BYTES = 20 * 1024 * 1024;
/** Tipos de arquivo recebido que o Hub guarda e mostra (o resto fica só registrado, sem baixar para exibição). */
export const INBOUND_MIME_OK = /^(image\/(jpeg|png|webp)|audio\/(aac|mp4|mpeg|amr|ogg|webm)|video\/(mp4|3gpp)|text\/plain|application\/(pdf|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)))$/;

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
    const { events } = parseEvents(payload, { origin: env("CHAT_CAPTURE_CTWA_ORIGIN") === "1", clickId: env("CHAT_CAPTURE_CTWA_CLID") === "1" });
    if (events.length) {
      await db.enqueue(events);                                         // PERSISTE antes de responder; se falhar → 500 e a Meta reenvia (a chave única evita duplicidade)
      deps.background(db.drain(100).then(() => processMedia(c, 10)).catch((e) => deps.log(`hp-chat: ${redact(e, c.secrets)}`)));
    }
    return new Response("EVENT_RECEIVED", { status: 200 });
  }

  /** Uma operação pesada de arquivo por vez nesta instância (a Edge Function tem teto de 256 MB: um arquivo de 20 MB chega a ~60-110 MB de memória em trânsito).
   *  Quem chega enquanto outra está em andamento espera a vez (ainda sem ter carregado nada na memória). */
  let gate: Promise<void> = Promise.resolve();
  async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const prev = gate; let release!: () => void; gate = new Promise<void>((r) => { release = r; });
    await prev; try { return await fn(); } finally { release(); }
  }

  /** Baixa da Meta os arquivos recebidos que ainda estão pendentes e guarda no armazenamento privado. Nunca derruba o webhook: cada arquivo falha sozinho (e dá para tentar de novo pela tela). */
  async function processMedia(c: ChatConfig, limit: number): Promise<{ done: number; failed: number }> {
    if (!sendReady(c)) return { done: 0, failed: 0 };
    const items = await db.mediaPending(limit); let done = 0, failed = 0;
    for (const it of items) await exclusive(async () => {
      try {
        let r = await downloadMedia(graph(c), it.provider_media_id, MEDIA_MAX_BYTES);
        if (!r.ok && r.reason === "failed") { await deps.sleep(800); r = await downloadMedia(graph(c), it.provider_media_id, MEDIA_MAX_BYTES); }   // uma segunda chance para falha de rede
        if (!r.ok) { await db.mediaMark(it.id, r.reason, { size: r.size ?? null, error: r.text, mime: r.mime ?? null }); failed++; return; }
        const mime = r.mime.split(";")[0].trim().toLowerCase();
        if (!INBOUND_MIME_OK.test(mime)) { await db.mediaMark(it.id, "unsupported", { size: r.bytes.byteLength, error: "Tipo de arquivo que o Hub não exibe.", mime }); failed++; return; }
        if (!(await db.mediaQuotaOk(it.org_id, r.bytes.byteLength))) { await db.mediaMark(it.id, "failed", { error: "Armazenamento cheio: o arquivo não foi guardado." }); failed++; return; }
        if (!(await deps.storage.put(it.path, r.bytes, mime))) { await db.mediaMark(it.id, "failed", { error: "Não foi possível guardar o arquivo." }); failed++; return; }
        await db.mediaMark(it.id, "stored", { size: r.bytes.byteLength, mime }); done++;
      } catch (e) {
        deps.log(`hp-chat: arquivo ${it.id}: ${redact(e, c.secrets).slice(0, 200)}`);
        await db.mediaMark(it.id, "failed", { error: "Falha inesperada ao baixar o arquivo." }).catch(() => undefined); failed++;
      }
    });
    return { done, failed };
  }

  /** Corpo da Graph API para arquivo já enviado à Meta (id devolvido pelo upload). Áudio não tem legenda; só documento leva nome. */
  const mediaBody = (p: any, mediaId: string) => ({ messaging_product: "whatsapp", recipient_type: "individual", to: p.to, type: p.media.type,
    [p.media.type]: { id: mediaId, ...(p.caption && p.media.type !== "audio" ? { caption: p.caption } : {}), ...(p.media.type === "document" && p.media.filename ? { filename: p.media.filename } : {}) } });

  /** Corpo da Graph API para texto ou modelo (o servidor do banco já validou janela, autorização e variáveis). */
  const buildBody = (p: any) => p.kind === "template"
    ? { messaging_product: "whatsapp", recipient_type: "individual", to: p.to, type: "template",
        template: { name: p.template_name, language: { code: p.language }, ...(p.variables?.length ? { components: [{ type: "body", parameters: p.variables.map((t: string) => ({ type: "text", text: t })) }] } : {}) } }
    : { messaging_product: "whatsapp", recipient_type: "individual", to: p.to, type: "text", text: { preview_url: false, body: p.text } };

  async function send(req: Request, c: ChatConfig, body: any): Promise<Response> {
    if (!req.headers.get("authorization")) return json(req, 401, { error: "unauthenticated" });
    if (!UUID.test(String(body?.conversation_id ?? "")) || !UUID.test(String(body?.request_id ?? ""))) return json(req, 400, { error: "invalid_request", message: "Solicitação inválida." });
    const kind = body.kind === "template" ? "template" : body.kind === "media" ? "media" : "text";
    if (kind === "media" && !UUID.test(String(body?.media_id ?? ""))) return json(req, 400, { error: "invalid_request", message: "Escolha um arquivo." });
    if (kind === "template" && !UUID.test(String(body?.template_id ?? ""))) return json(req, 400, { error: "invalid_request", message: "Escolha um modelo." });
    if (!sendReady(c)) return json(req, 200, { ok: false, reason: "nao_configurado", message: "O HP Chat ainda não tem as credenciais no servidor." });
    // citação (responder a uma mensagem específica): prepara ANTES de criar a mensagem. Se não der, NADA é criado nem enviado: a tela guarda o rascunho e pede a confirmação
    // de "enviar sem citação" (aí vem sem_citacao: true). Nota interna e mensagem sem identificador da Meta nunca viram citação.
    let quoteWamid: string | null = null;
    const wantsQuote = kind !== "template" && body.sem_citacao !== true && body.reply_to !== undefined && body.reply_to !== null && body.reply_to !== "";
    if (wantsQuote) {
      const quoteFail = (message: string, reason = "citacao") => json(req, 200, { ok: false, reason: "citacao", quote_reason: reason, quote_failed: true, message });
      if (!UUID.test(String(body.reply_to))) return quoteFail("Não foi possível preparar a citação.");
      let q: { data?: any; error?: any };
      try { q = await deps.userRpc(req, "chat_quote_resolve", { p_conversation: body.conversation_id, p_reply_to: body.reply_to }); }
      catch (e) { deps.log(`hp-chat: citação: ${redact(e, c.secrets).slice(0, 200)}`); return quoteFail("Não foi possível preparar a citação."); }
      if (q.error?.code === "42501") return json(req, 403, { error: "forbidden", message: redact(q.error.message, c.secrets).slice(0, 200) });
      if (q.error || !q.data?.ok || typeof q.data.wamid !== "string" || !WAMID_OK.test(q.data.wamid)) return quoteFail(String(q.data?.message ?? "Não foi possível preparar a citação."), String(q.data?.reason ?? "erro"));
      quoteWamid = q.data.wamid;
    }
    const { data: p, error } = kind === "media"
      ? await deps.userRpc(req, "chat_send_prepare_media", { p_conversation: body.conversation_id, p_request: body.request_id, p_media: body.media_id, p_caption: typeof body.caption === "string" ? body.caption : null })
      : await deps.userRpc(req, "chat_send_prepare", { p_conversation: body.conversation_id, p_request: body.request_id, p_kind: kind,
      p_text: kind === "text" ? String(body.text ?? "") : null, p_template: kind === "template" ? body.template_id : null, p_vars: Array.isArray(body.variables) ? body.variables.map((v: unknown) => String(v ?? "")) : [] });
    if (error) return json(req, error.code === "42501" ? 403 : 400, { error: error.code === "42501" ? "forbidden" : "rejected", message: redact(error.message, c.secrets).slice(0, 200) });
    if (!p?.ok) return json(req, 200, { ok: false, reason: p?.reason ?? "bloqueado", message: p?.message ?? "Envio não permitido." });
    if (p.duplicate) return json(req, 200, { ok: true, duplicate: true, message_id: p.message_id, status: p.status });
    if (c.phoneNumberId && c.phoneNumberId !== p.phone_number_id) {
      await db.sendFailed(p.message_id, "numero", "O número da conta não corresponde ao configurado no servidor."); return json(req, 200, { ok: false, reason: "numero", message: "O número da conta não corresponde ao configurado no servidor." });
    }
    if (!(await db.sendBegin(p.message_id))) return json(req, 200, { ok: true, duplicate: true, message_id: p.message_id });   // outra chamada já assumiu este envio
    let r;
    let outBody: Record<string, unknown>;
    if (p.kind === "media") {
      // 1) lê o arquivo do armazenamento privado  2) sobe para a Meta  3) só então envia a mensagem (a mensagem NUNCA é repetida; o upload ainda não é mensagem)
      const up = await exclusive(async () => {
        const bytes = await deps.storage.get(String(p.media?.path ?? "")).catch(() => null);
        if (!bytes) return null;
        return uploadMedia(graph(c), p.phone_number_id, bytes, String(p.media.mime), String(p.media.filename ?? `arquivo.${String(p.media.mime).split("/")[1] ?? "bin"}`));
      });
      if (!up) { await db.sendFailed(p.message_id, "midia", "O arquivo não foi encontrado no armazenamento."); return json(req, 200, { ok: false, reason: "midia", message: "O arquivo não foi encontrado no armazenamento. Anexe de novo.", message_id: p.message_id }); }
      if (!up.ok) { await db.sendFailed(p.message_id, up.code, up.text); return json(req, 200, { ok: false, reason: up.code, message: up.text, message_id: p.message_id }); }
      outBody = mediaBody(p, up.id);
    } else outBody = buildBody(p);
    // a citação só é gravada na mensagem depois de entrar no pedido à Meta; se não der para gravar, a mensagem NÃO sai (falha registrada) e a tela pede a confirmação
    if (quoteWamid) {
      outBody = { ...outBody, context: { message_id: quoteWamid } };
      let saved = false;
      try { const q = await deps.userRpc(req, "chat_send_reply_context", { p_message: p.message_id, p_reply_to: body.reply_to }); saved = !q.error && q.data?.ok === true && q.data.wamid === quoteWamid; }
      catch (e) { deps.log(`hp-chat: citação: ${redact(e, c.secrets).slice(0, 200)}`); }
      if (!saved) { await db.sendFailed(p.message_id, "citacao", "Não foi possível registrar a citação."); return json(req, 200, { ok: false, reason: "citacao", quote_failed: true, message: "Não foi possível preparar a citação.", message_id: p.message_id }); }
    }
    try { r = await sendMessage(graph(c), p.phone_number_id, outBody); }
    catch (e) { r = { ok: false as const, definite: false, code: "nao_confirmada", text: "Não foi possível confirmar se a mensagem saiu. Confira a conversa antes de tentar de novo." }; deps.log(`hp-chat: send: ${redact(e, c.secrets)}`); }
    if (r.ok) { await db.sendAccepted(p.message_id, r.wamid); return json(req, 200, { ok: true, message_id: p.message_id, status: "accepted" }); }
    await db.sendFailed(p.message_id, r.code, r.text);
    return json(req, 200, { ok: false, reason: r.code, message: r.text, message_id: p.message_id });
  }

  /** Lê o pricing_analytics da Meta (SOMENTE LEITURA) e entrega cada lote a `ingest`. Compartilhado entre a sincronização manual (JWT do administrador) e a automática (servidor, chave de serviço). */
  async function pricingSync(c: ChatConfig, ingest: (rows: PricingRow[]) => Promise<void>, from: string, to: string, gran: string) {
    let pages = 0, rowsTotal = 0, retries = 0, status: "ok" | "parcial" | "erro" = "ok", code: string | null = null, msg: string | null = null, http: number | null = null, chunksDone = 0, chunksTotal = 0;
    try {
      const chunks = gran === "MONTHLY" ? [{ from, to }] : chunkPeriod(from, to, 31); chunksTotal = chunks.length;
      for (const ch of chunks) {
        const points: unknown[] = []; let path = c.wabaId; let query: Record<string, string> | undefined = { fields: analyticsField(dayStartUnix(ch.from)!, dayStartUnix(addDay(ch.to))!, gran) };
        for (let page = 0; page < 20; page++) {
          let j: any = null;
          for (let attempt = 0; ; attempt++) {
            try { j = await getJson(graph(c), path, query); break; }
            catch (e) { if (e instanceof ApiError && RATE_LIMIT_CODES.has(e.code) && attempt < 3) { retries++; await deps.sleep(retryDelay(attempt)); continue; } throw e; }
          }
          pages++; const pa = j?.pricing_analytics;
          for (const d of Array.isArray(pa?.data) ? pa.data : []) for (const dp of Array.isArray(d?.data_points) ? d.data_points : []) points.push(dp);
          const next = pa?.paging?.next ?? j?.paging?.next; if (!next || typeof next !== "string") break; path = next; query = undefined;
        }
        const rows: PricingRow[] = normalizeDataPoints(points);
        for (let i = 0; i < rows.length; i += 1000) {
              await ingest(rows.slice(i, i + 1000));
          rowsTotal += rows.slice(i, i + 1000).length;
        }
        chunksDone++;
      }
    } catch (e) {
      const ae = e instanceof ApiError ? e : null; code = (ae?.code ?? "interno").slice(0, 40); http = ae?.status ?? null; msg = redact(e, c.secrets).slice(0, 280);
      status = chunksDone > 0 ? "parcial" : "erro"; deps.log(`hp-chat: pricing-sync: ${code}`);
    }
    return { status, pages, rowsTotal, retries, code, msg, http, chunksDone, chunksTotal };
  }

  return async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    const parts = new URL(req.url).pathname.split("/").filter(Boolean); const route = parts.slice(parts.indexOf("hp-chat") + 1).join("/");
    const c = readChatConfig(env);
    try {
      if (route === "webhook") return await webhook(req, c);
      if (req.method === "POST" && route === "send") { let body: any = {}; try { body = await req.json(); } catch { body = {}; } return await send(req, c, body); }

      if (req.method === "POST" && route === "media/retry") {
        if (!req.headers.get("authorization")) return json(req, 401, { error: "unauthenticated" });
        let b: any = {}; try { b = await req.json(); } catch { b = {}; }
        if (!UUID.test(String(b?.media_id ?? ""))) return json(req, 400, { error: "invalid_request", message: "Arquivo inválido." });
        const rr = await deps.userRpc(req, "chat_media_retry", { p_media: b.media_id });                  // o banco confere quem pode e se o arquivo falhou
        if (rr.error) return json(req, rr.error.code === "42501" ? 403 : 400, { error: rr.error.code === "42501" ? "forbidden" : "rejected", message: "Sem acesso a este arquivo." });
        if (!rr.data?.ok) return json(req, 200, rr.data);
        return json(req, 200, { ok: true, ...(await processMedia(c, 5)) });
      }

      // ---- sincronização automática dos custos da Meta (servidor-a-servidor; pg_cron → net.http_post). Só roda se (1) o Segredo CHAT_SYNC_SECRET existe, (2) a organização ligou a sincronização
      //      automática (padrão: DESLIGADA) e (3) o Vault do banco tem a URL e o segredo. Somente leitura na Meta.
      if (req.method === "POST" && route === "billing/auto-sync" && req.headers.get("x-cron-secret")) {
        const secret = env("CHAT_SYNC_SECRET"); if (!secret) return json(req, 503, { error: "not_configured" });
        if (!sameSecret(req.headers.get("x-cron-secret")!, secret)) return json(req, 401, { error: "unauthorized" });
        if (!db.autoSyncDue || !db.autoSyncStart || !db.autoSyncIngest || !db.autoSyncFinish) return json(req, 501, { error: "not_supported" });
        if (!sendReady(c) || !c.wabaId) return json(req, 409, { error: "not_configured", message: "Faltam credenciais ou a conta do WhatsApp nos Secrets do servidor." });
        const due = await db.autoSyncDue(); const out: unknown[] = [];
        for (const o of due) {
          const run = await db.autoSyncStart(o.org_id, o.from, o.to); if (!run) { out.push({ org: "skipped" }); continue; }
          const r = await pricingSync(c, async (rows) => { if (!(await db.autoSyncIngest!(o.org_id, run, c.wabaId!, rows))) throw new ApiError("nao_gravou", "O banco não aceitou os dados lidos da Meta."); }, o.from, o.to, "DAILY");
          await db.autoSyncFinish(o.org_id, run, { status: r.status, pages: r.pages, rows: r.rowsTotal, http: r.http, code: r.code, message: r.msg, retries: r.retries });
          out.push({ status: r.status, rows: r.rowsTotal });
        }
        return json(req, 200, { ok: true, orgs: out.length, results: out });
      }


      // ---- daqui em diante: somente administrador (o banco decide: chat_overview recusa quem não é gestor/administrador operacional)
      if (!req.headers.get("authorization")) return json(req, 401, { error: "unauthenticated" });
      const ov = await deps.userRpc(req, "chat_overview", {});
      if (ov.error) return json(req, ov.error.code === "42501" ? 403 : 401, { error: "forbidden", message: "Apenas administradores configuram o HP Chat." });
      const overview = ov.data;

      if (req.method === "GET" && route === "status") return json(req, 200, { variables: publicChatConfig(env), webhook_url: webhookUrl(), ...overview });
      if (req.method === "POST" && route === "process") return json(req, 200, { ok: true, ...(await db.drain(200)), media: await processMedia(c, 20) });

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

      if (req.method === "POST" && route === "billing/sync") {
        if (!sendReady(c) || !c.wabaId) return json(req, 409, { error: "not_configured", message: "Faltam credenciais ou a conta do WhatsApp nos Secrets do servidor." });
        const j = await getJson(graph(c), c.wabaId, { fields: "currency,timezone_id" });
        const currency = String(j?.currency ?? "").toUpperCase(); const tzId = j?.timezone_id != null && /^[A-Za-z0-9_/+-]{1,40}$/.test(String(j.timezone_id)) ? String(j.timezone_id) : null;
        if (!/^[A-Z]{3}$/.test(currency)) return json(req, 200, { ok: false, reason: "sem_moeda", message: "A Meta não informou a moeda desta conta (confira a permissão do token)." });
        const saved = await deps.userRpc(req, "chat_billing_meta_set", { p_currency: currency, p_meta_timezone_id: tzId });
        if (saved.error || saved.data?.ok !== true) return json(req, 200, { ok: false, reason: "nao_gravou", message: "Não foi possível gravar a moeda lida da Meta." });
        return json(req, 200, { ok: true, currency, meta_timezone_id: tzId });
      }

      if (req.method === "POST" && route === "billing/pricing-sync") {
        let b: any = {}; try { b = await req.json(); } catch { b = {}; }
        const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);                       // "hoje" em America/Sao_Paulo
        const from = String(b?.from ?? ""), to = String(b?.to ?? today), gran = String(b?.granularity ?? "DAILY");
        if (dayStartUnix(from) == null || dayStartUnix(to) == null || from > to || daysBetween(from, to) > 365 || to > today || !["DAILY", "MONTHLY"].includes(gran))
          return json(req, 400, { error: "invalid_request", message: "Informe um período válido (datas AAAA-MM-DD, até 1 ano, sem datas futuras)." });
        if (!sendReady(c) || !c.wabaId) return json(req, 409, { error: "not_configured", message: "Faltam credenciais ou a conta do WhatsApp nos Secrets do servidor." });
        const started = await deps.userRpc(req, "chat_meta_run_start", { p_from: from, p_to: to, p_granularity: gran, p_trigger: "manual" });
        if (started.error || typeof started.data !== "string" || !UUID.test(started.data)) return json(req, started.error?.code === "42501" ? 403 : 400, { error: "rejected", message: "Não foi possível iniciar a sincronização." });
        const run: string = started.data;
        const r = await pricingSync(c, async (rows) => {
          const ing = await deps.userRpc(req, "chat_meta_ingest", { p_run: run, p_waba: c.wabaId, p_rows: rows });
          if (ing.error || ing.data?.ok !== true) throw new ApiError("nao_gravou", "O banco não aceitou os dados lidos da Meta.");
        }, from, to, gran);
        const { status, pages, rowsTotal, retries, code, msg, http, chunksDone, chunksTotal } = r;
        await deps.userRpc(req, "chat_meta_run_finish", { p_run: run, p_status: status, p_pages: pages, p_rows: rowsTotal, p_http: http, p_code: code, p_message: msg, p_retries: retries });
        const needsPermission = code === "permissao" || code === "credencial";
        return json(req, 200, { ok: status === "ok", status, run_id: run, rows: rowsTotal, pages, retries, chunks: { done: chunksDone, total: chunksTotal },
          ...(status === "ok" ? {} : { reason: code, message: needsPermission ? "A Meta recusou a leitura de custos com a credencial atual. Confirme se o token do WhatsApp tem acesso de leitura às análises da conta (a permissão exata ainda precisa ser confirmada com a Meta). Nada foi alterado na Meta." : "A leitura dos custos da Meta não foi concluída. Veja o histórico de sincronizações." }) });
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
      // o webhook recebe conteúdo de terceiros (inclui o referral do anúncio): no log vai só o nome da rotina que falhou, nunca o texto do erro
      const message = route === "webhook" ? `falha em ${/^([a-z_]{3,60}):/.exec(String((e as Error)?.message ?? ""))?.[1] ?? "processamento"}` : redact(e, c.secrets).slice(0, 200); deps.log(`hp-chat: ${route}: ${message}`);
      if (route === "webhook") return new Response("error", { status: 500 });                      // sem detalhes para quem chama de fora; a Meta reenvia
      return json(req, e instanceof ApiError ? 502 : 500, { error: e instanceof ApiError ? e.code : "internal", message });
    }
  };
}
