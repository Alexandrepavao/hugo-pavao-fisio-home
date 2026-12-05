import { supabase } from "@/lib/supabase";

/** Chamadas à Edge Function `credits-infinitepay`. O navegador só PEDE: preço, pedido, link e crédito são decididos no servidor (o crédito só entra após a reconsulta à InfinitePay). */
const invoke = async <T,>(route: "checkout" | "return", body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.functions.invoke(`credits-infinitepay/${route}`, { body });
  if (error) {
    const res = (error as { context?: Response }).context;
    const j = res && typeof res.json === "function" ? await res.json().catch(() => null) as { error?: string; message?: string } | null : null;
    throw new Error(FRIENDLY[j?.error ?? ""] ?? j?.message ?? "Não foi possível falar com o serviço de pagamento agora.");
  }
  return data as T;
};
const FRIENDLY: Record<string, string> = {
  not_configured: "O pagamento ainda não está configurado neste ambiente.", provider_unavailable: "A InfinitePay não respondeu agora. Tente novamente em alguns minutos.",
  checkout_url_missing: "A InfinitePay respondeu sem o endereço do pagamento. Avise a HP.", unauthenticated: "Entre novamente para continuar.", not_found: "Pedido não encontrado.",
};
export const startCheckout = (packageId: string, key: string) => invoke<{ checkout_url: string; order_nsu: string }>("checkout", { package_id: packageId, idempotency_key: key });
export type ReturnStatus = "confirmed" | "pending" | "unavailable";
export const confirmReturn = (p: { order_nsu: string; transaction_nsu: string; slug: string }) => invoke<{ status: ReturnStatus }>("return", p);
/** Só endereços https saem do app. */
export const goToCheckout = (url: string) => { if (!/^https:\/\//.test(url)) throw new Error("Endereço de pagamento inválido."); window.location.assign(url); };
export const RETURN_TEXT: Record<ReturnStatus, string> = {
  confirmed: "Pagamento confirmado: os créditos já estão no seu saldo.",
  pending: "Ainda não confirmamos o pagamento. Se você pagou, aguarde: o crédito entra assim que a InfinitePay confirmar.",
  unavailable: "Não conseguimos consultar a InfinitePay agora. Se você pagou, o crédito entra quando a confirmação chegar.",
};
