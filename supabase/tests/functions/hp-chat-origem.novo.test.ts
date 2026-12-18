// HP Chat · Sprint 03.1 — origem do clique (Click-to-WhatsApp) no webhook. Dados FICTÍCIOS. O banco (captura, chaves, atribuição) está em N82_biz_s3_origem_conversas.sql.
import { describe, expect, it } from "vitest";
import { parseEvents, referralOf } from "../../functions/hp-chat/webhook";

const payload = (m: Record<string, unknown>) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { metadata: { phone_number_id: "820000000000082" }, contacts: [{ wa_id: "5511988820001", profile: { name: "Contato" } }],
  messages: [{ from: "5511988820001", id: "wamid.HBgMORIGEM001", timestamp: "1766000000", type: "text", text: { body: "Olá" }, ...m }] } }] }] });

describe("referralOf: só os campos permitidos", () => {
  const full = { source_type: "ad", source_id: "120210000000001", headline: "Dor no joelho?", body: "TEXTO LONGO DO ANÚNCIO", source_url: "https://fb.me/x?utm_source=facebook&fbclid=ABC", image: { id: "999" }, ctwa_clid: "AbCdEf1234567890_clid", media_type: "image" };
  it("mantém tipo, id, título e endereço; descarta texto do anúncio, imagem e demais campos", () => {
    const r = referralOf(full)!; expect(r).toEqual({ source_type: "ad", source_id: "120210000000001", headline: "Dor no joelho?", source_url: "https://fb.me/x?utm_source=facebook&fbclid=ABC" });
    expect(JSON.stringify(r)).not.toContain("TEXTO LONGO"); expect(r).not.toHaveProperty("image"); expect(r).not.toHaveProperty("body"); expect(r).not.toHaveProperty("media_type");
  });
  it("o identificador de clique só sai com a chave do servidor ligada e se for bem formado", () => {
    expect(referralOf(full)).not.toHaveProperty("ctwa_clid");
    expect(referralOf(full, true)).toMatchObject({ ctwa_clid: "AbCdEf1234567890_clid" });
    expect(referralOf({ ...full, ctwa_clid: "curto" }, true)).not.toHaveProperty("ctwa_clid");
    expect(referralOf({ ...full, ctwa_clid: "x".repeat(300) }, true)).not.toHaveProperty("ctwa_clid");
  });
  it("entrada ruim: id inválido vira nulo, tipo desconhecido, endereço não-http descartado, não-objeto ignorado", () => {
    expect(referralOf({ source_type: "reel", source_id: "abc; drop", headline: "Oi", source_url: "javascript:alert(1)" })).toEqual({ source_type: "unknown", source_id: null, headline: "Oi", source_url: null });
    expect(referralOf({ source_type: "ad", source_id: "abc" })).toBeNull();
    for (const bad of [null, undefined, "x", 7, [1, 2], {}]) expect(referralOf(bad as any)).toBeNull();
  });
  it("título é limitado e sem caracteres de controle", () => {
    const r = referralOf({ source_type: "ad", source_id: "120210000000001", headline: "a\u0000b" + "c".repeat(400) })!; expect(r.headline!.length).toBeLessThanOrEqual(150); expect(r.headline).not.toContain("\u0000");
  });
});

describe("parseEvents: referral na mensagem", () => {
  it("entra no evento só com os campos permitidos; mensagem sem referral não ganha a chave", () => {
    const { events } = parseEvents(payload({ referral: { source_type: "ad", source_id: "120210000000001", headline: "Joelho", body: "texto", ctwa_clid: "AbCdEf1234567890_clid" } }));
    expect(events).toHaveLength(1); expect((events[0].payload as any).referral).toEqual({ source_type: "ad", source_id: "120210000000001", headline: "Joelho", source_url: null });
    expect(JSON.stringify(events[0].payload)).not.toContain("AbCdEf1234567890_clid");
    expect(parseEvents(payload({})).events[0].payload).not.toHaveProperty("referral");
    expect(parseEvents(payload({ referral: "lixo" })).events[0].payload).not.toHaveProperty("referral");
  });
  it("com a chave do servidor (opts.clickId) o identificador acompanha o evento", () => {
    const { events } = parseEvents(payload({ referral: { source_type: "ad", source_id: "120210000000001", ctwa_clid: "AbCdEf1234567890_clid" } }), { clickId: true });
    expect((events[0].payload as any).referral.ctwa_clid).toBe("AbCdEf1234567890_clid");
  });
});
