// Edge Function ÚNICA `credits-infinitepay` — adaptador da InfinitePay (checkout hospedado, SEM chave de API) para a recarga de créditos do HP Oportunidades.
// ARQUIVO ÚNICO (cole inteiro no editor de Edge Functions do painel do Supabase; nome da função: credits-infinitepay; `Verify JWT` DESLIGADO — o webhook não traz JWT; /checkout e /return validam o usuário aqui dentro).
// Rotas (sufixo da URL):
//   POST /checkout           (usuário logado) cria o pedido NO SERVIDOR (preço do pacote), cria o link na InfinitePay e devolve a URL do checkout.
//   POST /return             (usuário logado) o navegador voltou do checkout com order_nsu/transaction_nsu/slug: os parâmetros NÃO provam nada — só acionam a reconsulta.
//   POST /webhook/<segredo>  aviso da InfinitePay (SEM assinatura, SEM tipo de evento): o corpo NUNCA prova pagamento — só aciona a reconsulta. O <segredo> no caminho é só defesa em profundidade.
// Regra de ouro: crédito SÓ depois do POST /payment_check confirmar `success` e `paid`, com `amount` IGUAL ao valor do pedido e `paid_amount` ≥ valor do pedido; credita o valor do PEDIDO
// (nunca o paid_amount), uma única vez (o banco guarda transaction_nsu e o pedido). O banco ainda confere pedido, valor, moeda e recebedor.
// Segredos (painel do Supabase → Edge Functions → Secrets; NUNCA no Git/logs): CREDITS_INFINITEPAY_WEBHOOK_SECRET (texto aleatório longo) e PUBLIC_SITE_URL (https://hpfisioterapia.com.br).
// SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY são injetados pelo Supabase. O handle da HP (não é segredo) fica em marketplace_settings.infinitepay_handle, editável na tela de Política.
// STATUS: enquanto a trava do pagamento real estiver fechada no banco, /checkout recusa ("pagamento real indisponível"). O nome do campo da URL na resposta de /links NÃO é documentado:
// aceitamos url/checkout_url/link/payment_url/invoice_url/checkout_link (também dentro de `data`) e gravamos os NOMES dos campos que vierem (checkout_link_keys) para registrar o real na 1ª chamada.
// Nenhum dado pessoal vai para a InfinitePay (sem customer/address) nem para os logs: só identificadores do pedido, valores e códigos.

import { createClient } from "npm:@supabase/supabase-js@2";       // import normal: o empacotador das Edge Functions não inclui import dinâmico por variável (dava 500)

export const API = "https://api.checkout.infinitepay.io";
const URL_KEYS = ["url", "checkout_url", "link", "payment_url", "invoice_url", "checkout_link"];

export interface RpcResult { data: unknown; error: { code?: string; message?: string } | null }
export interface Deps {
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  svc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;          // service_role
  env: (k: string) => string;
  timeoutMs?: number;
}
export interface PaymentCheck { success?: boolean; paid?: boolean; amount?: number; paid_amount?: number; installments?: number; capture_method?: string }
export type Out = { status: number; body: Record<string, unknown> };

/** A documentação pede o handle SEM o "$". */
export const normalizeHandle = (h: unknown): string => (typeof h === "string" ? h.trim().replace(/^\$/, "") : "");
export const safeEqual = (a: string, b: string): boolean => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const str = (v: unknown, max = 100): string | null => (typeof v === "string" && v.trim() !== "" && v.length <= max ? v.trim() : null);

export function buildLinkBody(a: { handle: string; order_nsu: string; amount_cents: number; description: string; redirect_url: string; webhook_url: string }) {
  return { handle: normalizeHandle(a.handle), items: [{ quantity: 1, price: a.amount_cents, description: a.description }], order_nsu: a.order_nsu, redirect_url: a.redirect_url, webhook_url: a.webhook_url };
}
/** Procura a URL do checkout na resposta (campo não documentado) e devolve também os NOMES dos campos vistos. */
export function extractCheckoutUrl(resp: unknown): { url: string | null; keys: string } {
  const o = (resp && typeof resp === "object" ? resp : {}) as Record<string, unknown>; const inner = (o.data && typeof o.data === "object" ? o.data : {}) as Record<string, unknown>;
  const keys = [...Object.keys(o), ...Object.keys(inner).map((k) => `data.${k}`)].join(",").slice(0, 200);
  for (const src of [o, inner]) for (const k of URL_KEYS) { const v = src[k]; if (typeof v === "string" && /^https:\/\//.test(v)) return { url: v, keys }; }
  return { url: null, keys };
}
/** Corpo do webhook (sem tipo de evento): precisa de order_nsu, transaction_nsu e invoice_slug. */
export function parseWebhook(b: unknown): { order_nsu: string; transaction_nsu: string; slug: string } | null {
  if (!b || typeof b !== "object") return null; const o = b as Record<string, unknown>;
  const order_nsu = str(o.order_nsu), transaction_nsu = str(o.transaction_nsu), slug = str(o.invoice_slug ?? o.slug); return order_nsu && transaction_nsu && slug ? { order_nsu, transaction_nsu, slug } : null;
}
/** Decisão sobre a RECONSULTA: só `paid` com `amount` igual ao pedido e `paid_amount` ≥ pedido. (`paid_amount` pode ser maior por taxas repassadas.) */
export function decidePayment(c: PaymentCheck | null, orderAmount: number): { ok: true; amount: number; paid_amount: number; capture: string } | { ok: false; reason: string } {
  if (!c) return { ok: false, reason: "reconsulta indisponível" };
  if (c.success !== true || c.paid !== true) return { ok: false, reason: "não pago" };
  if (!Number.isInteger(c.amount) || c.amount !== orderAmount) return { ok: false, reason: "valor diferente do pedido" };
  if (!Number.isInteger(c.paid_amount) || (c.paid_amount as number) < orderAmount) return { ok: false, reason: "pago a menos" };
  return { ok: true, amount: c.amount as number, paid_amount: c.paid_amount as number, capture: typeof c.capture_method === "string" ? c.capture_method.slice(0, 30) : "" };
}

async function post(d: Deps, path: string, body: unknown): Promise<{ ok: boolean; status: number; json: unknown } | null> {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), d.timeoutMs ?? 8000);
  try { const r = await d.fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ac.signal }); return { ok: r.ok, status: r.status, json: await r.json().catch(() => null) }; }
  catch { return null; } finally { clearTimeout(t); }
}
export async function paymentCheck(d: Deps, handle: string, order_nsu: string, transaction_nsu: string, slug: string): Promise<PaymentCheck | null> {
  const r = await post(d, "/payment_check", { handle: normalizeHandle(handle), order_nsu, transaction_nsu, slug });
  return r && r.ok && r.json && typeof r.json === "object" ? (r.json as PaymentCheck) : null;
}
interface Ctx { found: boolean; order_id?: string; credited?: boolean; amount_cents?: number; handle?: string | null; checkout_url?: string | null }

async function verifyAndConfirm(d: Deps, ctx: Ctx, w: { order_nsu: string; transaction_nsu: string; slug: string }, recordRejection: boolean): Promise<Out> {
  const check = await paymentCheck(d, ctx.handle ?? "", w.order_nsu, w.transaction_nsu, w.slug);
  const dec = decidePayment(check, Number(ctx.amount_cents));
  if (!dec.ok) {
    if (recordRejection && dec.reason !== "reconsulta indisponível") await d.svc("credit_infinitepay_reject", { p_order_nsu: w.order_nsu, p_reason: dec.reason });
    return { status: 400, body: { error: "not_confirmed", reason: dec.reason } };           // 4xx: a InfinitePay tenta de novo; a idempotência protege
  }
  const r = await d.svc("credit_infinitepay_confirm", { p_order_nsu: w.order_nsu, p_transaction_nsu: w.transaction_nsu, p_slug: w.slug, p_amount: dec.amount, p_paid_amount: dec.paid_amount, p_capture_method: dec.capture, p_receipt_url: null });
  if (r.error) return { status: 500, body: { error: "confirm_failed" } };
  const status = (r.data as { status?: string })?.status ?? "unknown";
  return status === "rejected" ? { status: 400, body: { error: "rejected" } } : { status: 200, body: { ok: true, result: status } };      // processed | duplicate | ignored
}

export async function handleWebhook(d: Deps, pathSecret: string, raw: unknown): Promise<Out> {
  const secret = d.env("CREDITS_INFINITEPAY_WEBHOOK_SECRET");
  if (!secret) return { status: 503, body: { error: "not_configured" } };                                // fail closed
  if (!safeEqual(secret, pathSecret)) return { status: 401, body: { error: "unauthorized" } };
  const w = parseWebhook(raw); if (!w) return { status: 400, body: { error: "invalid_event" } };
  const c = await d.svc("credit_infinitepay_context", { p_order_nsu: w.order_nsu });
  const ctx = (c.data ?? { found: false }) as Ctx;
  if (c.error || !ctx.found || !ctx.handle) return { status: 400, body: { error: "unknown_order" } };
  if (ctx.credited) return { status: 200, body: { ok: true, result: "already_credited" } };
  return verifyAndConfirm(d, ctx, w, true);
}

export async function handleReturn(d: Deps, userId: string, raw: unknown): Promise<Out> {
  const w = parseWebhook({ order_nsu: (raw as Record<string, unknown>)?.order_nsu, transaction_nsu: (raw as Record<string, unknown>)?.transaction_nsu, slug: (raw as Record<string, unknown>)?.slug });
  if (!w) return { status: 400, body: { error: "invalid_params" } };
  const c = await d.svc("credit_infinitepay_context", { p_order_nsu: w.order_nsu, p_user: userId });
  const ctx = (c.data ?? { found: false }) as Ctx;
  if (c.error || !ctx.found || !ctx.handle) return { status: 404, body: { error: "not_found" } };
  if (ctx.credited) return { status: 200, body: { status: "confirmed", already: true } };
  const r = await verifyAndConfirm(d, ctx, w, false);                                                    // parâmetros do navegador: não gravam rejeição (evita lixo)
  if (r.status === 200) return { status: 200, body: { status: "confirmed" } };
  return { status: 200, body: { status: r.body.reason === "reconsulta indisponível" ? "unavailable" : "pending" } };   // ainda não confirmado: o webhook pode confirmar depois
}

export async function handleCheckout(d: Deps, userRpc: Deps["svc"], input: unknown): Promise<Out> {
  const i = (input ?? {}) as Record<string, unknown>; const pkg = str(i.package_id, 60); const key = str(i.idempotency_key, 100);
  if (!pkg || !key) return { status: 400, body: { error: "invalid_input" } };
  const o = await userRpc("credit_order_create_checkout", { p_package: pkg, p_idempotency_key: key });                   // preço, elegibilidade e trava: do BANCO
  if (o.error) return { status: o.error.code === "42501" ? 403 : 400, body: { error: "order_refused", message: String(o.error.message ?? "").slice(0, 160) } };
  const ord = o.data as { order_id: string; order_nsu: string; amount_cents: number; description: string; handle: string; checkout_url: string | null };
  if (ord.checkout_url) return { status: 200, body: { checkout_url: ord.checkout_url, order_nsu: ord.order_nsu, repeated: true } };
  const site = d.env("PUBLIC_SITE_URL").replace(/\/$/, ""); const base = d.env("SUPABASE_URL").replace(/\/$/, ""); const secret = d.env("CREDITS_INFINITEPAY_WEBHOOK_SECRET");
  if (!site || !base || !secret) return { status: 503, body: { error: "not_configured" } };
  const link = await post(d, "/links", buildLinkBody({ handle: ord.handle, order_nsu: ord.order_nsu, amount_cents: ord.amount_cents, description: `${ord.description} — créditos HP Oportunidades`,
    redirect_url: `${site}/academy/oportunidades?aba=carteira`, webhook_url: `${base}/functions/v1/credits-infinitepay/webhook/${secret}` }));
  if (!link || !link.ok) return { status: 502, body: { error: "provider_unavailable" } };
  const { url, keys } = extractCheckoutUrl(link.json);
  if (!url) return { status: 502, body: { error: "checkout_url_missing", keys } };                       // devolve só os NOMES dos campos, para registrar o formato real
  const att = await d.svc("credit_order_attach_checkout", { p_order: ord.order_id, p_url: url, p_keys: keys });
  if (att.error) return { status: 500, body: { error: "attach_failed" } };
  return { status: 200, body: { checkout_url: url, order_nsu: ord.order_nsu, repeated: false } };
}

// ---------------------------------------------------------------- servidor (só roda no Deno; nos testes este arquivo é importado sem subir nada)
declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void } | undefined;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (o: Out) => new Response(JSON.stringify(o.body), { status: o.status, headers: { ...CORS, "content-type": "application/json" } });

if (typeof Deno !== "undefined" && Deno?.serve) {
  const env = (k: string) => Deno!.env.get(k) ?? "";
  Deno.serve(async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return reply({ status: 405, body: { error: "method_not_allowed" } });
    const svcClient = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
    const deps: Deps = { fetch: (u, init) => fetch(u, init), env, svc: async (fn, args) => { const { data, error } = await svcClient.rpc(fn, args); return { data, error }; } };
    const path = new URL(req.url).pathname; const route = path.slice(path.indexOf("credits-infinitepay") + "credits-infinitepay".length).replace(/\/+$/, "");
    const body = await req.json().catch(() => null);
    if (route.startsWith("/webhook/")) return reply(await handleWebhook(deps, decodeURIComponent(route.slice("/webhook/".length)), body));
    // /checkout e /return: usuário logado (o JWT é validado aqui)
    const auth = req.headers.get("Authorization") ?? ""; if (!auth.startsWith("Bearer ")) return reply({ status: 401, body: { error: "unauthenticated" } });
    const userClient = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: who } = await userClient.auth.getUser(); if (!who?.user) return reply({ status: 401, body: { error: "unauthenticated" } });
    if (route === "/checkout") return reply(await handleCheckout(deps, async (fn, args) => { const { data, error } = await userClient.rpc(fn, args); return { data, error }; }, body));
    if (route === "/return") return reply(await handleReturn(deps, who.user.id, body));
    return reply({ status: 404, body: { error: "not_found" } });
  });
}
