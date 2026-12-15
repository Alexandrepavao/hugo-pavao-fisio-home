// Adaptador InfinitePay (Edge Function credits-infinitepay) com HTTP SIMULADO. Nada aqui fala com a InfinitePay nem com o Supabase:
// prova a regra "o corpo do webhook/redirect nunca prova pagamento; só a reconsulta (payment_check) libera crédito, com valor do PEDIDO".
import { describe, expect, it, vi } from "vitest";
import { API, buildLinkBody, decidePayment, extractCheckoutUrl, handleCheckout, handleReturn, handleWebhook, normalizeHandle, parseWebhook, type Deps, type PaymentCheck, type RpcResult } from "../../functions/credits-infinitepay/index";

const ORDER = { found: true, order_id: "11111111-1111-1111-1111-111111111111", credited: false, amount_cents: 40000, handle: "hugo-teste", checkout_url: null as string | null };
const WH = { order_nsu: ORDER.order_id, transaction_nsu: "tx-1", invoice_slug: "slug-1", amount: 1, paid_amount: 1 };   // o corpo mente de propósito: valores minúsculos

function mk(opts: { ctx?: Record<string, unknown>; check?: PaymentCheck | null; checkOk?: boolean; confirm?: Record<string, unknown>; confirmError?: boolean; linkJson?: unknown; linkOk?: boolean; env?: Record<string, string> } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []; const fetched: { url: string; body: Record<string, unknown> }[] = [];
  const env: Record<string, string> = { CREDITS_INFINITEPAY_WEBHOOK_SECRET: "s3gredo", PUBLIC_SITE_URL: "https://hp.exemplo.invalid/", SUPABASE_URL: "https://proj.supabase.invalid", ...(opts.env ?? {}) };
  const svc = async (fn: string, args: Record<string, unknown>): Promise<RpcResult> => {
    calls.push({ fn, args });
    if (fn === "credit_infinitepay_context") return { data: opts.ctx ?? ORDER, error: null };
    if (fn === "credit_infinitepay_confirm") return opts.confirmError ? { data: null, error: { message: "x" } } : { data: opts.confirm ?? { status: "processed" }, error: null };
    return { data: null, error: null };
  };
  const d: Deps = { env: (k) => env[k] ?? "", svc, timeoutMs: 50,
    fetch: async (url, init) => {
      fetched.push({ url, body: JSON.parse(init.body) });
      if (url.endsWith("/payment_check")) { if (opts.check === null) throw new Error("rede"); return { ok: opts.checkOk ?? true, status: 200, json: async () => opts.check ?? { success: true, paid: true, amount: 40000, paid_amount: 40000, capture_method: "pix" } }; }
      return { ok: opts.linkOk ?? true, status: 200, json: async () => opts.linkJson ?? { url: "https://checkout.exemplo.invalid/abc" } };
    } };
  return { d, calls, fetched, rpcNames: () => calls.map((c) => c.fn) };
}

describe("contrato: handle, link e extração da URL", () => {
  it("handle vai SEM o $ (a documentação pede assim)", () => { expect(normalizeHandle("$hugo-teste")).toBe("hugo-teste"); expect(normalizeHandle("  hugo-teste ")).toBe("hugo-teste"); expect(normalizeHandle(null)).toBe(""); });
  it("corpo do /links: preço em CENTAVOS, order_nsu, redirect e webhook; sem dados pessoais", () => {
    const b = buildLinkBody({ handle: "$h", order_nsu: "o1", amount_cents: 40000, description: "Pacote 500", redirect_url: "https://a.invalid/r", webhook_url: "https://a.invalid/w" });
    expect(b).toEqual({ handle: "h", items: [{ quantity: 1, price: 40000, description: "Pacote 500" }], order_nsu: "o1", redirect_url: "https://a.invalid/r", webhook_url: "https://a.invalid/w" });
    expect(JSON.stringify(b)).not.toMatch(/customer|address|email|phone/);
  });
  it("URL do checkout: aceita os nomes prováveis (também em data) e devolve só os NOMES dos campos", () => {
    expect(extractCheckoutUrl({ url: "https://x.invalid/1" }).url).toBe("https://x.invalid/1");
    expect(extractCheckoutUrl({ data: { checkout_url: "https://x.invalid/2" } })).toEqual({ url: "https://x.invalid/2", keys: "data,data.checkout_url" });
    expect(extractCheckoutUrl({ link: "http://inseguro.invalid" }).url).toBeNull();
    expect(extractCheckoutUrl({ foo: 1 })).toEqual({ url: null, keys: "foo" });
    expect(extractCheckoutUrl(null).url).toBeNull();
  });
  it("webhook sem tipo de evento: precisa de order_nsu, transaction_nsu e invoice_slug", () => {
    expect(parseWebhook(WH)).toEqual({ order_nsu: ORDER.order_id, transaction_nsu: "tx-1", slug: "slug-1" });
    expect(parseWebhook({ order_nsu: "a" })).toBeNull(); expect(parseWebhook(null)).toBeNull(); expect(parseWebhook({ ...WH, transaction_nsu: "" })).toBeNull();
  });
});

describe("decisão sobre a reconsulta (payment_check)", () => {
  const ok = { success: true, paid: true, amount: 40000, paid_amount: 40000, capture_method: "pix" };
  it("pago, valor igual: aceita", () => { expect(decidePayment(ok, 40000)).toEqual({ ok: true, amount: 40000, paid_amount: 40000, capture: "pix" }); });
  it("paid_amount MAIOR (taxas repassadas) é aceito — e o crédito continua sendo o valor do pedido", () => { const r = decidePayment({ ...ok, paid_amount: 40420 }, 40000); expect(r).toMatchObject({ ok: true, amount: 40000, paid_amount: 40420 }); });
  it("recusa: não pago, success falso, amount diferente do pedido, pago a menos, sem resposta", () => {
    expect(decidePayment({ ...ok, paid: false }, 40000)).toMatchObject({ ok: false, reason: "não pago" });
    expect(decidePayment({ ...ok, success: false }, 40000)).toMatchObject({ ok: false });
    expect(decidePayment({ ...ok, amount: 100 }, 40000)).toMatchObject({ ok: false, reason: "valor diferente do pedido" });
    expect(decidePayment({ ...ok, paid_amount: 39999 }, 40000)).toMatchObject({ ok: false, reason: "pago a menos" });
    expect(decidePayment(null, 40000)).toMatchObject({ ok: false, reason: "reconsulta indisponível" });
    expect(decidePayment({ success: true, paid: true } as PaymentCheck, 40000)).toMatchObject({ ok: false });
  });
});

describe("webhook SEM assinatura: nunca é prova", () => {
  it("segredo errado → 401 e NADA é consultado nem gravado", async () => { const m = mk(); const r = await handleWebhook(m.d, "errado", WH); expect(r.status).toBe(401); expect(m.calls).toHaveLength(0); expect(m.fetched).toHaveLength(0); });
  it("sem segredo configurado → 503 (fail closed)", async () => { const m = mk({ env: { CREDITS_INFINITEPAY_WEBHOOK_SECRET: "" } }); expect((await handleWebhook(m.d, "", WH)).status).toBe(503); expect(m.calls).toHaveLength(0); });
  it("corpo inválido → 400; pedido desconhecido → 400 sem reconsulta", async () => {
    const m = mk(); expect((await handleWebhook(m.d, "s3gredo", { x: 1 })).status).toBe(400);
    const m2 = mk({ ctx: { found: false } }); expect((await handleWebhook(m2.d, "s3gredo", WH)).status).toBe(400); expect(m2.fetched).toHaveLength(0);
  });
  it("WEBHOOK FORJADO (diz pago, a reconsulta diz que não): não credita, registra a rejeição", async () => {
    const m = mk({ check: { success: true, paid: false } }); const r = await handleWebhook(m.d, "s3gredo", WH);
    expect(r.status).toBe(400); expect(m.rpcNames()).toContain("credit_infinitepay_reject"); expect(m.rpcNames()).not.toContain("credit_infinitepay_confirm");
  });
  it("valor divergente na reconsulta: não credita", async () => {
    const m = mk({ check: { success: true, paid: true, amount: 100, paid_amount: 40000 } }); expect((await handleWebhook(m.d, "s3gredo", WH)).status).toBe(400); expect(m.rpcNames()).not.toContain("credit_infinitepay_confirm");
  });
  it("reconsulta fora do ar: 400 (a InfinitePay tenta de novo), sem creditar e sem gravar rejeição", async () => {
    const m = mk({ check: null }); const r = await handleWebhook(m.d, "s3gredo", WH); expect(r.status).toBe(400); expect(m.rpcNames()).toEqual(["credit_infinitepay_context"]);
  });
  it("válido: reconsulta com handle sem $, 4 campos corretos; confirma com os valores da RECONSULTA (não os do corpo mentiroso)", async () => {
    const m = mk(); const r = await handleWebhook(m.d, "s3gredo", WH);
    expect(r).toEqual({ status: 200, body: { ok: true, result: "processed" } });
    expect(m.fetched[0].url).toBe(`${API}/payment_check`); expect(m.fetched[0].body).toEqual({ handle: "hugo-teste", order_nsu: ORDER.order_id, transaction_nsu: "tx-1", slug: "slug-1" });
    const c = m.calls.find((x) => x.fn === "credit_infinitepay_confirm")!.args; expect(c).toMatchObject({ p_amount: 40000, p_paid_amount: 40000, p_transaction_nsu: "tx-1", p_capture_method: "pix" });
  });
  it("repetido: o banco responde duplicate e a função devolve 200 (não reenviar)", async () => { const m = mk({ confirm: { status: "duplicate" } }); expect(await handleWebhook(m.d, "s3gredo", WH)).toEqual({ status: 200, body: { ok: true, result: "duplicate" } }); });
  it("já creditado: 200 sem nem reconsultar", async () => { const m = mk({ ctx: { ...ORDER, credited: true } }); const r = await handleWebhook(m.d, "s3gredo", WH); expect(r.status).toBe(200); expect(m.fetched).toHaveLength(0); });
  it("o banco rejeita (reconciliação): 400; erro do banco: 500", async () => {
    expect((await handleWebhook(mk({ confirm: { status: "rejected" } }).d, "s3gredo", WH)).status).toBe(400); expect((await handleWebhook(mk({ confirmError: true }).d, "s3gredo", WH)).status).toBe(500);
  });
});

describe("retorno do navegador (redirect): parâmetros não provam nada", () => {
  const P = { order_nsu: ORDER.order_id, transaction_nsu: "tx-1", slug: "slug-1" };
  it("pedido de outra pessoa / inexistente → 404", async () => { const m = mk({ ctx: { found: false } }); expect((await handleReturn(m.d, "u1", P)).status).toBe(404); expect(m.fetched).toHaveLength(0); });
  it("pago de verdade → confirmed", async () => { const m = mk(); expect((await handleReturn(m.d, "u1", P)).body).toEqual({ status: "confirmed" }); expect(m.calls.find((c) => c.fn === "credit_infinitepay_context")!.args.p_user).toBe("u1"); });
  it("NÃO pago (parâmetros inventados): pending, sem creditar e sem gravar rejeição", async () => {
    const m = mk({ check: { success: true, paid: false } }); expect((await handleReturn(m.d, "u1", P)).body).toEqual({ status: "pending" }); expect(m.rpcNames()).toEqual(["credit_infinitepay_context"]);
  });
  it("reconsulta fora do ar: unavailable; parâmetros incompletos: 400", async () => { expect((await handleReturn(mk({ check: null }).d, "u1", P)).body).toEqual({ status: "unavailable" }); expect((await handleReturn(mk().d, "u1", { order_nsu: "a" })).status).toBe(400); });
  it("já creditado pelo webhook: confirmed (already)", async () => { expect((await handleReturn(mk({ ctx: { ...ORDER, credited: true } }).d, "u1", P)).body).toEqual({ status: "confirmed", already: true }); });
});

describe("criação do checkout", () => {
  const input = { package_id: "pkg-1", idempotency_key: "k-1" };
  const order = { order_id: ORDER.order_id, order_nsu: ORDER.order_id, amount_cents: 40000, description: "Pacote 500", handle: "hugo-teste", checkout_url: null as string | null };
  const user = (o: unknown, error: RpcResult["error"] = null) => vi.fn(async () => ({ data: o, error }));
  it("pedido recusado pelo banco (trava, elegibilidade) → 403, sem chamar a InfinitePay", async () => {
    const m = mk(); const r = await handleCheckout(m.d, user(null, { code: "42501", message: "pagamento real indisponível" }), input); expect(r.status).toBe(403); expect(m.fetched).toHaveLength(0);
  });
  it("entrada inválida → 400", async () => { expect((await handleCheckout(mk().d, user(order), { package_id: "" })).status).toBe(400); });
  it("pedido repetido com link já criado: devolve o mesmo link sem criar outro", async () => {
    const m = mk(); const r = await handleCheckout(m.d, user({ ...order, checkout_url: "https://x.invalid/ja" }), input); expect(r.body).toMatchObject({ checkout_url: "https://x.invalid/ja", repeated: true }); expect(m.fetched).toHaveLength(0);
  });
  it("cria o link (order_nsu = id do pedido; webhook com segredo no caminho; redirect para a Carteira) e anexa ao pedido", async () => {
    const m = mk(); const r = await handleCheckout(m.d, user(order), input);
    expect(r).toEqual({ status: 200, body: { checkout_url: "https://checkout.exemplo.invalid/abc", order_nsu: ORDER.order_id, repeated: false } });
    expect(m.fetched[0].url).toBe(`${API}/links`);
    expect(m.fetched[0].body).toMatchObject({ handle: "hugo-teste", order_nsu: ORDER.order_id, items: [{ quantity: 1, price: 40000 }], redirect_url: "https://hp.exemplo.invalid/academy/oportunidades?aba=carteira", webhook_url: "https://proj.supabase.invalid/functions/v1/credits-infinitepay/webhook/s3gredo" });
    expect(m.calls.find((c) => c.fn === "credit_order_attach_checkout")!.args).toMatchObject({ p_order: ORDER.order_id, p_url: "https://checkout.exemplo.invalid/abc" });
  });
  it("resposta sem URL reconhecível: 502 e devolve só os NOMES dos campos (para registrar o formato real)", async () => {
    const m = mk({ linkJson: { id: 9, status: "created" } }); const r = await handleCheckout(m.d, user(order), input); expect(r.status).toBe(502); expect(r.body).toEqual({ error: "checkout_url_missing", keys: "id,status" });
  });
  it("InfinitePay fora do ar: 502; sem segredo/site configurados: 503", async () => {
    expect((await handleCheckout(mk({ linkOk: false }).d, user(order), input)).status).toBe(502);
    expect((await handleCheckout(mk({ env: { PUBLIC_SITE_URL: "" } }).d, user(order), input)).status).toBe(503);
  });
});
