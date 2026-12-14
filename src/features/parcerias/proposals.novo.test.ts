import { describe, expect, it } from "vitest";
import { contactUrl, emptyValues, parseNumber, slugify, toData, valuesFrom } from "./proposals";

describe("propostas de parceria", () => {
  it("gera o endereço a partir do nome", () => {
    expect(slugify("Mauá Academy Tênis")).toBe("maua-academy-tenis");
    expect(slugify("  Morumbi Tênis!  ")).toBe("morumbi-tenis");
  });
  it("aceita WhatsApp ou link", () => {
    expect(contactUrl("(11) 99999-0000")).toBe("https://wa.me/5511999990000");
    expect(contactUrl("http://exemplo.com.br/contato")).toBe("https://exemplo.com.br/contato");
    expect(contactUrl("")).toBe("");
  });
  it("lê números no formato brasileiro", () => {
    expect(parseNumber("R$ 1.500")).toBe(1500);
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber("")).toBeUndefined();
    expect(parseNumber("abc")).toBeNaN();
  });
  it("só envia o que foi preenchido e marca como preliminar", () => {
    expect(toData({ ...emptyValues(), name: "Morumbi Tênis" })).toEqual({ data: { draft: true } });
  });
  it("recusa valor fora do limite", () => {
    const v = { ...emptyValues(), name: "X Academia" };
    v.numbers.conversionPct = "150";
    expect(toData(v)).toHaveProperty("error");
  });
  it("volta para o formulário o que foi salvo", () => {
    const v = { ...emptyValues(), name: "Morumbi Tênis", location: "Rua A", contactLink: "11999990000", confirmed: true };
    v.numbers.students = "120"; v.numbers.share = "20";
    const out = toData(v);
    if ("error" in out) throw new Error(out.error);
    const back = valuesFrom({ id: "1", slug: "morumbi-tenis", name: v.name, data: out.data, published: true, updated_at: "", logo_path: null, facade_path: null, interior_path: null });
    expect([back.location, back.numbers.students, back.numbers.share, back.confirmed, back.contactLink]).toEqual(["Rua A", "120", "20", true, "https://wa.me/5511999990000"]);
  });
});
