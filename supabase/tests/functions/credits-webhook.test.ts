// Webhook de recarga: assinatura HMAC, janela de tempo, adulteração e validação do evento (sem Deno, sem rede).
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { validateEvent, verifySignature } from "../../functions/credits-webhook/signature";

const SECRET = "segredo-de-teste"; const NOW = 1_800_000_000_000;
const sign = (body: string, t = NOW / 1000, secret = SECRET) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
const ev = { provider: "sandbox", id: "evt-1", type: "payment.confirmed", provider_ref: "sbx_1", occurred_at: "2026-12-01T12:00:00Z", amount_cents: 40000, currency: "BRL", receiver: "hp-sandbox:x" };
const body = JSON.stringify(ev);

describe("credits-webhook: assinatura", () => {
  it("aceita assinatura válida", async () => { expect(await verifySignature(SECRET, body, sign(body), NOW)).toEqual({ ok: true }); });
  it("recusa sem cabeçalho", async () => { expect(await verifySignature(SECRET, body, "", NOW)).toEqual({ ok: false, error: "missing_signature" }); });
  it("recusa segredo errado", async () => { expect(await verifySignature(SECRET, body, sign(body, NOW / 1000, "outro"), NOW)).toEqual({ ok: false, error: "invalid_signature" }); });
  it("recusa corpo adulterado", async () => { expect(await verifySignature(SECRET, body + " ", sign(body), NOW)).toEqual({ ok: false, error: "invalid_signature" }); });
  it("recusa timestamp fora de 5 minutos (repetição)", async () => {
    expect(await verifySignature(SECRET, body, sign(body, NOW / 1000 - 301), NOW)).toEqual({ ok: false, error: "stale_or_invalid_timestamp" });
    expect((await verifySignature(SECRET, body, sign(body, NOW / 1000 - 299), NOW)).ok).toBe(true);
  });
  it("recusa timestamp ilegível", async () => { expect(await verifySignature(SECRET, body, "t=abc,v1=00", NOW)).toEqual({ ok: false, error: "stale_or_invalid_timestamp" }); });
});
describe("credits-webhook: evento", () => {
  it("aceita evento sandbox completo", () => { expect(validateEvent(ev)).toBeNull(); });
  it("recusa provedor não habilitado", () => { expect(validateEvent({ ...ev, provider: "stripe" })).toBe("provider_not_enabled"); });
  it("recusa tipo desconhecido, campos ausentes e data inválida", () => {
    expect(validateEvent({ ...ev, type: "payment.hacked" })).toBe("invalid_event"); expect(validateEvent({ ...ev, receiver: undefined })).toBe("invalid_event"); expect(validateEvent({ ...ev, occurred_at: "ontem" })).toBe("invalid_event");
  });
});
