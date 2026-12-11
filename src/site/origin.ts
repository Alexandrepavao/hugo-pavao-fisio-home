// Origem da visita no site institucional: de onde a pessoa chegou na primeira vez e por qual link/QR de evento passou.
// Não guarda dado pessoal. A primeira origem fica só nesta sessão; só é mantida entre sessões se a pessoa aceitou cookies.
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { supabase, backendConfigured } from "@/lib/supabase";
import { utmFromLocation } from "@/features/pages/PageRenderer";
import { resposta } from "@/lib/consent";

interface FirstVisit { utm: Record<string, string>; entry_path: string; referrer: string | null; at: string; event?: string }

const FIRST = "hp_first_visit";
const linkKey = (slug: string) => `hp_link:${slug}`;
export const eventSlugOf = (pathname: string) => {
  const m = /^(?:(?:\/performance)?\/eventos\/([a-z0-9-]{3,50})|\/go\/(heart))\/?$/.exec(pathname);
  return m?.[1] ?? m?.[2];
};

/** QR impresso no banner (/go/heart): quando a visita não traz UTM, a origem é o próprio QR. UTM existente é preservada. */
const IMPRESSO: Record<string, { link: string; utm: Record<string, string> }> = {
  heart: { link: "qr-principal", utm: { utm_source: "evento", utm_medium: "qr", utm_campaign: "heart_saude_em_movimento", utm_content: "qr_principal" } },
};

const read = (s: Storage, k: string) => { try { return s.getItem(k); } catch { return null; } };
const write = (s: Storage, k: string, v: string) => { try { s.setItem(k, v); } catch { /* sem armazenamento */ } };

export const sessionId = () => {
  let id = read(sessionStorage, "hp_sid");
  if (!id) { id = crypto.randomUUID(); write(sessionStorage, "hp_sid", id); }
  return id;
};

/** Chamado a cada troca de página: preserva a primeira origem e o ponto (QR) do evento por onde a pessoa entrou. */
export function captureVisit(pathname: string, search: string) {
  const utm = utmFromLocation();
  const slug = eventSlugOf(pathname);
  const code = new URLSearchParams(search).get("p")?.toLowerCase();
  if (slug && code && /^[a-z0-9-]{2,30}$/.test(code)) write(sessionStorage, linkKey(slug), code);
  if (read(sessionStorage, FIRST)) return;
  const kept = resposta() === "1" ? read(localStorage, FIRST) : null;
  const first = kept ?? JSON.stringify({ utm, entry_path: pathname, referrer: document.referrer || null, at: new Date().toISOString(), event: slug } satisfies FirstVisit);
  write(sessionStorage, FIRST, first);
  if (resposta() === "1" && !kept) write(localStorage, FIRST, first);
}

export function currentOrigin(slug?: string) {
  let first: Partial<FirstVisit> = {};
  try { first = JSON.parse(read(sessionStorage, FIRST) ?? "{}"); } catch { /* ignorado */ }
  let utm = utmFromLocation();
  let link = slug ? read(sessionStorage, linkKey(slug)) : null;
  const printed = slug ? IMPRESSO[slug] : undefined;
  if (printed && !Object.keys(utm).some((k) => k.startsWith("utm_"))) {
    utm = { ...utm, ...printed.utm };
    link ??= printed.link;
  }
  return {
    utm,
    link,
    entry_path: first.entry_path ?? window.location.pathname,
    referrer: first.referrer ?? null,
    visited_at: first.at ?? null,
    origin_path: window.location.pathname,
    first_origin: first,
  };
}

/** Medição da landing (visita, clique no botão, início do formulário). Quem recusou cookies não é medido. */
export function trackEvent(slug: string, kind: "visit" | "cta_click" | "form_start") {
  if (!backendConfigured || resposta() === "0") return;
  const o = currentOrigin(slug);
  supabase.rpc("site_track", { p_slug: slug, p_kind: kind, p_session: sessionId(), p_link: o.link, p_utm: o.utm, p_referrer: document.referrer || null, p_path: window.location.pathname })
    .then(() => undefined, () => undefined);
}

export const OriginCapture = () => {
  const { pathname, search } = useLocation();
  useEffect(() => { captureVisit(pathname, search); }, [pathname, search]);
  return null;
};
