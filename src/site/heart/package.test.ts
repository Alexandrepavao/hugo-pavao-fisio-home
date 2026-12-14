import { describe, expect, it } from "vitest";
import { defaultMix, mixText, mixTotal } from "./package";

describe("pacote misto", () => {
  it("a sugestão fecha as 10 sessões e mostra a composição na ordem da página", () => {
    const m = defaultMix(10);
    expect(mixTotal(m)).toBe(10);
    expect(mixText(m)).toBe("3 Performance + 5 Recovery + 2 Preventive");
  });
  it("tipos sem sessões não aparecem no texto", () => {
    expect(mixText({ performance: 5, recovery: 5, reabilitacao: 0 })).toBe("5 Performance + 5 Recovery");
  });
  it("para outro total, tudo começa em Performance e soma o total", () => {
    expect(mixTotal(defaultMix(6))).toBe(6);
    expect(mixText(defaultMix(6))).toBe("6 Performance");
  });
});
