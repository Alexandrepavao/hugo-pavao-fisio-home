// Autorização de cookies. Sem "aceitar", o Google Analytics nem é baixado e os identificadores de clique de anúncio não são guardados
// (mesma chave usada por lib/tracking). "1" = aceitou · "0" = recusou · ausente = ainda não respondeu.
import { CONSENT_KEY } from "@/lib/tracking";

export const GA_ID = "G-CCSTPKF8GP";
export const ABRIR_PREFERENCIAS = "hp:cookies";

declare global { interface Window { gtag?: (...args: unknown[]) => void; dataLayer?: unknown[]; __hpGa?: boolean } }

export const resposta = (): "1" | "0" | null => { try { const v = localStorage.getItem(CONSENT_KEY); return v === "1" || v === "0" ? v : null; } catch { return null; } };

export function ligarAnalytics() {
  (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = false;
  if (window.__hpGa) return; window.__hpGa = true;
  window.dataLayer = window.dataLayer || [];
  // o Google exige o objeto `arguments`, não uma lista
  // eslint-disable-next-line prefer-rest-params
  window.gtag = function gtag() { window.dataLayer!.push(arguments); };
  window.gtag("js", new Date());
  // Pageview manual e saneado: só origem + caminho, nunca querystring/hash (evita enviar token de link de confirmação ao Analytics).
  window.gtag("config", GA_ID, { send_page_view: false });
  window.gtag("event", "page_view", { page_location: window.location.origin + window.location.pathname, page_title: document.title });
  const s = document.createElement("script"); s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`; document.head.appendChild(s);
}

const apagarCookiesDoAnalytics = () => {
  const host = window.location.hostname; const dominios = ["", host, `.${host.split(".").slice(-3).join(".")}`];
  for (const c of document.cookie.split(";")) {
    const nome = c.split("=")[0].trim(); if (!nome.startsWith("_ga")) continue;
    for (const d of dominios) document.cookie = `${nome}=; Max-Age=0; path=/${d ? `; domain=${d}` : ""}`;
  }
};

export function responder(aceito: boolean) {
  try { localStorage.setItem(CONSENT_KEY, aceito ? "1" : "0"); } catch { /* sem armazenamento, o aviso volta na próxima visita */ }
  if (aceito) ligarAnalytics();
  else { (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = true; apagarCookiesDoAnalytics(); }
}
