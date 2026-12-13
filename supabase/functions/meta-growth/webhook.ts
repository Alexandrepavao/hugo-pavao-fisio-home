// Protocolo do webhook da Meta (developers.facebook.com/docs/graph-api/webhooks/getting-started): verificação inicial por GET e assinatura
// X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(corpo recebido, segredo do app) nas notificações por POST.
import { sameSecret } from "../marketing-ads/crypto.ts";

export const MAX_BODY_BYTES = 1_000_000;

export function verifyHandshake(url: URL, verifyToken: string): { ok: boolean; challenge: string } {
  const p = url.searchParams; const challenge = p.get("hub.challenge") ?? "";
  const ok = !!verifyToken && p.get("hub.mode") === "subscribe" && sameSecret(p.get("hub.verify_token") ?? "", verifyToken) && /^[A-Za-z0-9_-]{1,200}$/.test(challenge);
  return { ok, challenge: ok ? challenge : "" };
}

export async function signBody(raw: Uint8Array, appSecret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, raw as unknown as ArrayBuffer);
  return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
/** Confere a assinatura sobre os BYTES recebidos (antes de qualquer interpretação do JSON). */
export async function verifySignature(raw: Uint8Array, header: string | null, appSecret: string): Promise<boolean> {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  return sameSecret(header.toLowerCase(), await signBody(raw, appSecret));
}

export interface LeadgenChange { leadgen_id: string; page_id: string; form_id: string | null; ad_id: string | null; adset_id: string | null; created_time: number | null }

/** Ids da Meta podem passar de 2^53: viram texto ANTES do JSON.parse para não perder dígitos. */
export const parseJsonKeepingIds = (text: string) => JSON.parse(text.replace(/("(?:id|leadgen_id|page_id|form_id|ad_id|adgroup_id)"\s*:\s*)(\d{15,})/g, '$1"$2"'));

/** Extrai só os avisos de lead (`leadgen`) da Página configurada. Avisos de outras páginas ou de outros campos são ignorados. */
export function parseLeadgen(payload: any, pageId: string): { leads: LeadgenChange[]; ignored: number } {
  const leads: LeadgenChange[] = []; let ignored = 0;
  const id = (v: unknown) => (v != null && /^\d{5,30}$/.test(String(v)) ? String(v) : null);
  if (payload?.object !== "page" || !Array.isArray(payload.entry)) return { leads, ignored: 1 };
  for (const entry of payload.entry) {
    for (const ch of Array.isArray(entry?.changes) ? entry.changes : []) {
      const v = ch?.value ?? {}; const leadgen = id(v.leadgen_id); const page = id(v.page_id ?? entry.id);
      if (ch?.field !== "leadgen" || !leadgen || !page || page !== pageId) { ignored++; continue; }
      const created = Number(v.created_time);
      leads.push({ leadgen_id: leadgen, page_id: page, form_id: id(v.form_id), ad_id: id(v.ad_id), adset_id: id(v.adgroup_id), created_time: Number.isFinite(created) && created > 0 ? created : null });
    }
  }
  return { leads, ignored };
}
