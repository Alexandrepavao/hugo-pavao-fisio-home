// Verificação de assinatura do webhook de recarga (pura: sem Deno nem rede, testável com Vitest).
//   cabeçalho  x-hp-signature: t=<unix_segundos>,v1=<hex(hmac_sha256(segredo, `${t}.${corpo_bruto}`))>
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)));
}
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export type SigResult = { ok: true } | { ok: false; error: "missing_signature" | "stale_or_invalid_timestamp" | "invalid_signature" };
/** `nowMs` injetável para teste. Tolerância de 5 minutos (anti-repetição). */
export async function verifySignature(secret: string, raw: string, header: string, nowMs = Date.now()): Promise<SigResult> {
  if (!header) return { ok: false, error: "missing_signature" };
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const t = Number(parts.t); const v1 = parts.v1 ?? "";
  if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > 300) return { ok: false, error: "stale_or_invalid_timestamp" };
  return safeEqual(await hmac(secret, `${t}.${raw}`), v1) ? { ok: true } : { ok: false, error: "invalid_signature" };
}
export const EVENT_TYPES = new Set(["payment.confirmed", "payment.failed", "payment.expired", "payment.refunded", "payment.chargeback"]);
export interface InboundEvent { provider?: string; id?: string; type?: string; provider_ref?: string; occurred_at?: string; amount_cents?: number; currency?: string; receiver?: string }
/** Valida o formato; devolve o código do erro ou null. Só o provedor "sandbox" é aceito (o banco também recusa qualquer outro). */
export function validateEvent(ev: InboundEvent): "provider_not_enabled" | "invalid_event" | null {
  if (ev.provider !== "sandbox") return "provider_not_enabled";
  if (!ev.id || !ev.type || !EVENT_TYPES.has(ev.type) || !ev.provider_ref || !ev.occurred_at || !ev.currency || !ev.receiver) return "invalid_event";
  if (Number.isNaN(new Date(ev.occurred_at).getTime())) return "invalid_event";
  return null;
}
