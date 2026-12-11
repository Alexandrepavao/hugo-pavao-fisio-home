// Só aceita endereço https da InfinitePay (o mesmo critério do servidor, migration 224). Qualquer outra coisa é ignorada:
// sem link confirmado, a página não mostra botão de pagamento.
export const checkoutLink = (url?: string) => {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" && (u.hostname === "infinitepay.io" || u.hostname.endsWith(".infinitepay.io")) ? u.href : null;
  } catch { return null; }
};
