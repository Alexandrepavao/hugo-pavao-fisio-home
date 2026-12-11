import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
import { returnParams, toCents } from "./checkout";

describe("valor e retorno do pagamento", () => {
  it("entende o valor como se escreve em reais", () => {
    expect(toCents("900")).toBe(90000);
    expect(toCents("R$ 1.200,50")).toBe(120050);
    expect(toCents("1200.5")).toBe(120050);
    expect(toCents("1.200")).toBe(120000);
    for (const ruim of ["", "abc", "-5", "9,999"]) expect(toCents(ruim), ruim).toBeNull();
  });
  it("só lê o retorno marcado como pagamento", () => {
    expect(returnParams("?pagamento=retorno&order_nsu=o&transaction_nsu=t&slug=s")).toEqual({ order_nsu: "o", transaction_nsu: "t", slug: "s" });
    expect(returnParams("?utm_source=evento&order_nsu=o")).toBeNull();
  });
});
