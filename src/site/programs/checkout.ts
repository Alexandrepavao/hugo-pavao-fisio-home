// Pagamento da condição do evento: o navegador só pede. Valor, conta e confirmação ficam no servidor (função `site-checkout`).
import { supabase } from "@/lib/supabase";

export const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "900", "900,00", "1.200,50" ou "1200.50" → centavos. Vazio ou inválido: null. */
export const toCents = (text: string) => {
  const t = text.replace(/R\$|\s/g, "");
  const n = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d+\.\d{1,2}$/.test(t) ? t : t.replace(/\./g, "");
  return /^\d+(\.\d{1,2})?$/.test(n) ? Math.round(Number(n) * 100) : null;
};

const call = async (route: "create" | "return", body: Record<string, string>) => {
  const { data, error } = await supabase.functions.invoke(`site-checkout/${route}`, { body });
  if (error) throw error;
  return data as { status?: string; url?: string };
};

export const startCheckout = async (requestId: string) => {
  const r = await call("create", { request_id: requestId });
  if (r.status === "paid") return { paid: true as const };
  if (!r.url?.startsWith("https://")) throw new Error("sem endereço de pagamento");
  return { paid: false as const, url: r.url };
};

/** Parâmetros com que a InfinitePay devolve o pagador à página (não provam nada: o servidor reconsulta). */
export const returnParams = (search: string) => {
  const q = new URLSearchParams(search);
  const p = { order_nsu: q.get("order_nsu") ?? "", transaction_nsu: q.get("transaction_nsu") ?? "", slug: q.get("slug") ?? "" };
  return q.get("pagamento") === "retorno" ? p : null;
};

export const confirmReturn = async (p: { order_nsu: string; transaction_nsu: string; slug: string }): Promise<"paid" | "pending"> => {
  try { return (await call("return", p)).status === "paid" ? "paid" : "pending"; } catch { return "pending"; }
};
