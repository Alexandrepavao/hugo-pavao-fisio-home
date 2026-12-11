// Checkout da condição do evento na InfinitePay (sem rede nem Deno: testável com Vitest).
// O navegador só pede: valor e conta vêm do banco; pago, só depois de a InfinitePay confirmar em /payment_check.
// Documentação: https://www.infinitepay.io/checkout-documentacao — o aviso (webhook) não tem assinatura e não há ambiente de teste.
export const API = "https://api.checkout.infinitepay.io";
const SITE = "https://hpfisioterapia.com.br";

export interface Deps {
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
}
export interface Out { status: number; body: Record<string, unknown> }
interface Order { status: string; order?: string; handle?: string; amount_cents?: number; description?: string; checkout_url?: string | null }

const text = (v: unknown, max = 120) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : "");
export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Para onde o pagador volta: só os endereços do próprio site (produção, prévia ou máquina local). */
export const returnBase = (origin: string | null) =>
  origin && /^(https:\/\/(www\.)?hpfisioterapia\.com\.br|https:\/\/[a-z0-9-]+--hp-group-hub\.netlify\.app|http:\/\/(127\.0\.0\.1|localhost):\d+)$/.test(origin) ? origin : SITE;

/** A documentação não diz o nome do campo com o endereço do pagamento: aceita os nomes usuais, só https. */
export function checkoutUrlFrom(resp: unknown): string | null {
  const o = (resp ?? {}) as Record<string, unknown>;
  for (const src of [o, (o.data ?? {}) as Record<string, unknown>]) {
    for (const k of ["url", "checkout_url", "link", "payment_url", "invoice_url", "checkout_link"]) {
      const v = src[k];
      if (typeof v === "string" && /^https:\/\/[^\s]+$/.test(v)) return v;
    }
  }
  return null;
}

async function post(d: Deps, path: string, body: unknown) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 10_000);
  try {
    const r = await d.fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ac.signal });
    return { ok: r.ok, json: await r.json().catch(() => null) as Record<string, unknown> | null };
  } catch { return null; } finally { clearTimeout(t); }
}

export async function create(d: Deps, input: unknown, origin: string | null, webhook: string): Promise<Out> {
  const request = (input as Record<string, unknown> | null)?.request_id;
  if (!isUuid(request)) return { status: 400, body: { error: "invalid_request" } };
  const r = await d.rpc("site_checkout_order", { p_request: request });
  if (r.error) return { status: 500, body: { error: "order_failed" } };
  const o = r.data as Order;
  if (o.status === "not_found") return { status: 404, body: { error: "not_found" } };
  if (o.status === "not_configured") return { status: 409, body: { error: "not_configured" } };
  if (o.status === "paid") return { status: 200, body: { status: "paid" } };
  if (o.checkout_url) return { status: 200, body: { status: "pending", url: o.checkout_url } };
  const link = await post(d, "/links", {
    handle: o.handle, order_nsu: o.order, items: [{ quantity: 1, price: o.amount_cents, description: o.description }],
    redirect_url: `${returnBase(origin)}/go/heart?pagamento=retorno`, webhook_url: webhook,
  });
  // a conta precisa do "checkout integrado" ligado na InfinitePay: erro de configuração, não de momento
  if (link?.json?.error === "external_checkout_not_enabled") return { status: 409, body: { error: "not_enabled" } };
  if (!link?.ok) return { status: 502, body: { error: "provider_unavailable" } };
  const url = checkoutUrlFrom(link.json);
  // sem endereço reconhecido: devolve só os NOMES dos campos, para ajustar a leitura
  if (!url) return { status: 502, body: { error: "checkout_url_missing", fields: Object.keys((link.json ?? {}) as object).slice(0, 20) } };
  await d.rpc("site_checkout_attach", { p_order: o.order, p_url: url });
  return { status: 200, body: { status: "pending", url } };
}

/** Aviso da InfinitePay ou volta do pagador: os dados recebidos não provam nada, só disparam a reconsulta. */
export async function verify(d: Deps, input: unknown): Promise<Out> {
  const b = (input ?? {}) as Record<string, unknown>;
  const order = b.order_nsu, transaction = text(b.transaction_nsu), slug = text(b.invoice_slug ?? b.slug);
  if (!isUuid(order) || !transaction || !slug) return { status: 200, body: { status: "ignored" } };
  const c = await d.rpc("site_checkout_context", { p_order: order });
  if (c.error) return { status: 400, body: { status: "unavailable" } };
  const o = c.data as Order;
  if (o.status === "not_found") return { status: 200, body: { status: "ignored" } };
  if (o.status === "paid") return { status: 200, body: { status: "paid" } };
  const check = await post(d, "/payment_check", { handle: o.handle, order_nsu: order, transaction_nsu: transaction, slug });
  const j = (check?.json ?? {}) as Record<string, unknown>;
  const paid = !!check?.ok && j.success === true && j.paid === true && j.amount === o.amount_cents && typeof j.paid_amount === "number" && j.paid_amount >= (o.amount_cents ?? Infinity);
  if (!paid) return { status: 400, body: { status: "pending" } };   // 400: a InfinitePay reenvia o aviso
  const done = await d.rpc("site_checkout_confirm", { p_order: order, p_transaction: transaction, p_slug: slug, p_amount: j.amount, p_paid: j.paid_amount, p_method: text(j.capture_method, 30) });
  return done.error ? { status: 400, body: { status: "unavailable" } } : { status: 200, body: { status: "paid" } };
}
