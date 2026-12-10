import type { Config } from "https://edge.netlify.com";

/**
 * /go/<código>: endereço permanente impresso em QR Code. Responde com um redirecionamento temporário (302) para o destino
 * configurado no Hub. Se o banco não responder, usa o destino de reserva abaixo, para o material impresso nunca "morrer".
 * Só redireciona para o próprio site ou para hpfisioterapia.com.br e seus subdomínios.
 */
const RESERVA: Record<string, string> = {
  heart: "/eventos/heart?utm_source=heart&utm_medium=qr&utm_campaign=heart_evento&utm_content=qr_principal&p=qr-principal",
};

const permitido = (destino: string, origin: string): string | null => {
  try {
    const u = new URL(destino, origin);
    return u.origin === origin || (u.protocol === "https:" && /(^|\.)hpfisioterapia\.com\.br$/.test(u.hostname)) ? u.href : null;
  } catch { return null; }
};

export default async (req: Request) => {
  const url = new URL(req.url);
  const code = (url.pathname.split("/")[2] ?? "").toLowerCase();
  const supabaseUrl = Netlify.env.get("SUPABASE_URL") ?? Netlify.env.get("VITE_SUPABASE_URL");
  const publishable = Netlify.env.get("VITE_SUPABASE_PUBLISHABLE_KEY");
  let destino: string | null = null;
  if (/^[a-z0-9-]{2,30}$/.test(code) && supabaseUrl && publishable) {
    try {
      const r = await fetch(`${supabaseUrl}/rest/v1/rpc/site_go_resolve`, {
        method: "POST", headers: { apikey: publishable, authorization: `Bearer ${publishable}`, "content-type": "application/json" },
        body: JSON.stringify({ p_code: code, p_count: req.method === "GET" }),
        signal: AbortSignal.timeout(2500),
      });
      if (r.ok) { const data = await r.json() as { status: string; url?: string }; if (data.status === "ok" && data.url) destino = data.url; }
    } catch { /* segue para a reserva */ }
  }
  const location = permitido(destino ?? RESERVA[code] ?? "/", url.origin) ?? url.origin;
  return new Response(null, { status: 302, headers: { location, "cache-control": "no-store", "x-robots-tag": "noindex" } });
};

export const config: Config = { path: "/go/*" };
