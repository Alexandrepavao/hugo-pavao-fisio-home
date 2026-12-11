import { describe, expect, it } from "vitest";
import { checkoutLink } from "./checkout";

describe("link de pagamento da condição", () => {
  it("aceita só https da InfinitePay", () => {
    expect(checkoutLink("https://invoice.infinitepay.io/loja/abc")).toBe("https://invoice.infinitepay.io/loja/abc");
    for (const ruim of [undefined, "", "http://infinitepay.io/x", "https://infinitepay.io.golpe.com/x", "https://exemplo.com/infinitepay.io", "javascript:alert(1)", "/pagar"]) {
      expect(checkoutLink(ruim), String(ruim)).toBeNull();
    }
  });
});
