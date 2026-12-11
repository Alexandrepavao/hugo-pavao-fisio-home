import { describe, expect, it } from "vitest";
import { checkoutUrlFrom, create, returnBase, verify, type Deps } from "./logic";

const ID = "11111111-1111-4111-8111-111111111111";
const ORDER = "22222222-2222-4222-8222-222222222222";

const fake = (db: Record<string, unknown>, answer: { ok: boolean; json: unknown } | "fora do ar" = { ok: true, json: { url: "https://pagar.exemplo/abc" } }) => {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const calls: [string, Record<string, unknown>][] = [];
  const deps: Deps = {
    fetch: async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      if (answer === "fora do ar") throw new Error("rede");
      return { ok: answer.ok, status: answer.ok ? 200 : 500, json: async () => answer.json };
    },
    rpc: async (fn, args) => { calls.push([fn, args]); return { data: db[fn] ?? null, error: null }; },
  };
  return { deps, sent, calls };
};
const pending = { status: "pending", order: ORDER, handle: "conta-teste", amount_cents: 90000, description: "HP · 10 sessões", checkout_url: null };

describe("criar o checkout", () => {
  it("usa o valor e a conta do banco, nunca os do navegador", async () => {
    const f = fake({ site_checkout_order: pending });
    const r = await create(f.deps, { request_id: ID, amount_cents: 1, handle: "outra" }, "https://hpfisioterapia.com.br", "https://f/webhook");
    expect(r).toEqual({ status: 200, body: { status: "pending", url: "https://pagar.exemplo/abc" } });
    expect(f.sent[0].url).toBe("https://api.checkout.infinitepay.io/links");
    expect(f.sent[0].body).toEqual({
      handle: "conta-teste", order_nsu: ORDER, items: [{ quantity: 1, price: 90000, description: "HP · 10 sessões" }],
      redirect_url: "https://hpfisioterapia.com.br/go/heart?pagamento=retorno", webhook_url: "https://f/webhook",
    });
    expect(f.calls.map((c) => c[0])).toEqual(["site_checkout_order", "site_checkout_attach"]);
  });
  it("reaproveita o endereço já criado e não chama a InfinitePay", async () => {
    const f = fake({ site_checkout_order: { ...pending, checkout_url: "https://pagar.exemplo/ja" } });
    expect((await create(f.deps, { request_id: ID }, null, "w")).body.url).toBe("https://pagar.exemplo/ja");
    expect(f.sent).toHaveLength(0);
  });
  it("não inventa destino quando falta configuração, envio ou resposta", async () => {
    expect((await create(fake({ site_checkout_order: { status: "not_configured" } }).deps, { request_id: ID }, null, "w")).status).toBe(409);
    expect((await create(fake({ site_checkout_order: { status: "not_found" } }).deps, { request_id: ID }, null, "w")).status).toBe(404);
    expect((await create(fake({}).deps, { request_id: "x" }, null, "w")).status).toBe(400);
    expect((await create(fake({ site_checkout_order: pending }, "fora do ar").deps, { request_id: ID }, null, "w")).body.error).toBe("provider_unavailable");
    expect((await create(fake({ site_checkout_order: pending }, { ok: true, json: { id: 1 } }).deps, { request_id: ID }, null, "w")).body).toEqual({ error: "checkout_url_missing", fields: ["id"] });
  });
  it("diz quando o checkout integrado está desligado na conta", async () => {
    const f = fake({ site_checkout_order: pending }, { ok: false, json: { success: false, error: "external_checkout_not_enabled" } });
    expect(await create(f.deps, { request_id: ID }, null, "w")).toEqual({ status: 409, body: { error: "not_enabled" } });
  });
  it("só volta para endereços do próprio site", () => {
    expect(returnBase("https://programas--hp-group-hub.netlify.app")).toBe("https://programas--hp-group-hub.netlify.app");
    for (const ruim of [null, "https://golpe.com", "https://hpfisioterapia.com.br.golpe.com", "http://hpfisioterapia.com.br"]) expect(returnBase(ruim)).toBe("https://hpfisioterapia.com.br");
  });
  it("aceita só endereço https na resposta", () => {
    expect(checkoutUrlFrom({ data: { checkout_url: "https://a.b/c" } })).toBe("https://a.b/c");
    expect(checkoutUrlFrom({ url: "javascript:alert(1)" })).toBeNull();
  });
});

describe("conferir o pagamento", () => {
  const aviso = { order_nsu: ORDER, transaction_nsu: "t1", invoice_slug: "s1" };
  const check = (j: Record<string, unknown>) => fake({ site_checkout_context: { status: "pending", handle: "conta-teste", amount_cents: 90000 } }, { ok: true, json: j });

  it("confirma só o que a InfinitePay confirmar, com o mesmo valor", async () => {
    const f = check({ success: true, paid: true, amount: 90000, paid_amount: 90000, capture_method: "pix" });
    expect((await verify(f.deps, aviso)).body.status).toBe("paid");
    expect(f.calls.at(-1)).toEqual(["site_checkout_confirm", { p_order: ORDER, p_transaction: "t1", p_slug: "s1", p_amount: 90000, p_paid: 90000, p_method: "pix" }]);
  });
  it("aviso falso, valor diferente ou não pago não marcam nada", async () => {
    for (const j of [{ success: false, paid: false }, { success: true, paid: false, amount: 90000, paid_amount: 0 }, { success: true, paid: true, amount: 100, paid_amount: 100 }, { success: true, paid: true, amount: 90000, paid_amount: 1 }]) {
      const f = check(j);
      expect(await verify(f.deps, aviso)).toEqual({ status: 400, body: { status: "pending" } });
      expect(f.calls.some((c) => c[0] === "site_checkout_confirm")).toBe(false);
    }
  });
  it("ignora corpo incompleto sem consultar ninguém", async () => {
    const f = check({});
    expect((await verify(f.deps, { order_nsu: ORDER })).body.status).toBe("ignored");
    expect(f.sent).toHaveLength(0);
  });
});
