// Protocolo do webhook do WhatsApp Cloud API (developers.facebook.com/docs/whatsapp/cloud-api/webhooks): verificação por GET e assinatura
// X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(corpo recebido, App Secret do app) nas notificações por POST.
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
/** Confere a assinatura sobre os BYTES recebidos (antes de qualquer interpretação do JSON). Sem segredo configurado, recusa tudo. */
export async function verifySignature(raw: Uint8Array, header: string | null, appSecret: string): Promise<boolean> {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  return sameSecret(header.toLowerCase(), await signBody(raw, appSecret));
}

export interface ChatEvent { key: string; kind: "message" | "status"; phone_number_id: string; payload: Record<string, unknown> }

const WAMID = /^[A-Za-z0-9._=+/-]{5,200}$/;
// remove caracteres de controle de propósito (texto vindo de fora)
// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, max) : null);
const digitsOf = (v: unknown) => { const d = String(v ?? "").replace(/\D/g, ""); return d.length >= 8 && d.length <= 15 ? d : null; };
const epoch = (v: unknown) => (/^\d{9,11}$/.test(String(v ?? "")) ? String(v) : null);
const KNOWN = ["image", "audio", "video", "document", "sticker", "location", "contacts", "reaction"];

/** Cobrança informada pela Meta no aviso de status (objeto `pricing`). Só texto curto de vocabulário conhecido; nenhum valor monetário vem da Meta (o valor é tarifa oficial × categoria, no banco). */
const PRICING_WORD = /^[a-z_]{1,40}$/;
export interface PricingInfo { category: string | null; type: string | null; subtype: string | null; pricing_model: string | null; billable: boolean | null }
export function pricingOf(p: any): PricingInfo | null {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  // a Meta escreve "authentication-international": hífen vira sublinhado para caber na lista de palavras aceitas
  const w = (v: unknown) => { if (typeof v !== "string") return null; const x = v.toLowerCase().replace(/-/g, "_"); return PRICING_WORD.test(x) ? x : null; };
  const model = typeof p.pricing_model === "string" && /^[A-Za-z_]{1,40}$/.test(p.pricing_model) ? p.pricing_model : null;
  const out = { category: w(p.category), type: w(p.type), subtype: w(p.subtype), pricing_model: model, billable: typeof p.billable === "boolean" ? p.billable : null };
  return out.category || out.type || out.subtype || out.billable !== null ? out : null;
}

const MEDIA_TYPES = ["image", "audio", "video", "document", "sticker"];
export interface InboundMedia { id: string; mime: string | null; sha256: string | null; filename: string | null; voice: boolean }
/** Identificação do arquivo recebido (o conteúdo é baixado depois, por quem tem o token). */
function mediaOf(m: any, t: string): InboundMedia | null {
  const o = m?.[t]; const id = String(o?.id ?? "");
  if (!/^\d{5,40}$/.test(id)) return null;
  return { id, mime: clean(o?.mime_type, 100), sha256: clean(o?.sha256, 100), filename: clean(o?.filename, 200), voice: o?.voice === true };
}

/** Tipo, texto (ou legenda do arquivo) e identificação do arquivo. O conteúdo bruto do payload nunca é gravado. */
function messageBody(m: any): { type: string; text: string | null; media?: InboundMedia } {
  if (m?.type === "text") return { type: "text", text: clean(m.text?.body, 4000) };
  if (m?.type === "button") return { type: "interactive", text: clean(m.button?.text, 200) };
  if (m?.type === "interactive") return { type: "interactive", text: clean(m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title, 200) };
  if (MEDIA_TYPES.includes(m?.type)) { const media = mediaOf(m, m.type); return { type: m.type, text: m.type === "sticker" ? null : clean(m[m.type]?.caption, 1024), ...(media ? { media } : {}) }; }
  if (KNOWN.includes(m?.type)) return { type: m.type, text: null };
  return { type: "unsupported", text: null };
}

export interface InboundReferral { source_type: "ad" | "post" | "unknown"; source_id: string | null; headline: string | null; source_url: string | null; ctwa_clid?: string }
/** Duas permissões DISTINTAS (ambas desligadas por padrão):
 *   • origin  — CHAT_CAPTURE_CTWA_ORIGIN=1: repassar a origem do anúncio (tipo e id da origem, título, endereço reduzido). Desligada, NADA do referral sai do parser.
 *   • clickId — CHAT_CAPTURE_CTWA_CLID=1: além disso, repassar o identificador individual de clique (ctwa_clid). Só vale se `origin` também estiver ligada.
 *  O banco ainda confere a configuração de cada organização antes de enfileirar e de gravar (chat_events_enqueue / biz_ctwa_capture). */
export interface ReferralPerm { origin?: boolean; clickId?: boolean }
/** Endereço reduzido: sem credenciais, fragmento nem parâmetros que não sejam UTM (fbclid e quaisquer tokens são descartados). */
export function cleanReferralUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^https?:\/\//i.test(raw.trim())) return null;
  let u: URL; try { u = new URL(raw.trim()); } catch { return null; }
  u.username = ""; u.password = ""; u.hash = "";
  const keep = new URLSearchParams();
  for (const [k, v] of u.searchParams) if (/^utm_(source|medium|campaign|content|term|id)$/i.test(k) && /^[A-Za-z0-9_.~%+ -]{1,100}$/.test(v)) keep.append(k.toLowerCase(), v);
  u.search = keep.toString();
  return u.toString().slice(0, 300);
}
/** Origem do clique (Click-to-WhatsApp). SOMENTE campos permitidos; nunca o texto, a imagem nem o vídeo do anúncio, nem o payload completo. */
export function referralOf(r: any, perm: ReferralPerm = {}): InboundReferral | null {
  if (!perm.origin) return null;
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  const id = String(r.source_id ?? ""); const t = String(r.source_type ?? "").toLowerCase();
  const out: InboundReferral = { source_type: t === "ad" || t === "post" ? t : "unknown", source_id: /^\d{5,25}$/.test(id) ? id : null, headline: clean(r.headline, 150), source_url: cleanReferralUrl(r.source_url) };
  const clid = String(r.ctwa_clid ?? ""); if (perm.clickId && /^[A-Za-z0-9_.-]{10,255}$/.test(clid)) out.ctwa_clid = clid;
  return out.source_id || out.headline || out.source_url ? out : null;
}

/** Extrai só o necessário (mensagens e status do campo `messages`). Conteúdo bruto do payload nunca é gravado. */
const refOf = (r: any, o: ReferralPerm) => referralOf(r, o);
export function parseEvents(payload: any, opts: ReferralPerm = {}): { events: ChatEvent[]; ignored: number } {
  const events: ChatEvent[] = []; let ignored = 0;
  if (payload?.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) return { events, ignored: 1 };
  for (const entry of payload.entry) {
    for (const ch of Array.isArray(entry?.changes) ? entry.changes : []) {
      const v = ch?.value ?? {}; const pn = String(v?.metadata?.phone_number_id ?? "");
      if (ch?.field !== "messages" || !/^\d{5,30}$/.test(pn)) { ignored++; continue; }
      const names = new Map<string, string>();
      for (const c of Array.isArray(v.contacts) ? v.contacts : []) { const d = digitsOf(c?.wa_id); const n = clean(c?.profile?.name, 120); if (d && n) names.set(d, n); }
      for (const m of Array.isArray(v.messages) ? v.messages : []) {
        const from = digitsOf(m?.from); const id = String(m?.id ?? "");
        if (!from || !WAMID.test(id)) { ignored++; continue; }
        const b = messageBody(m);
        events.push({ key: `m:${id}`, kind: "message", phone_number_id: pn, payload: { wamid: id, from, ts: epoch(m?.timestamp), type: b.type, text: b.text, name: names.get(from) ?? null, ...(b.media ? { media: b.media } : {}), ...(WAMID.test(String(m?.context?.id ?? "")) ? { reply_to: String(m.context.id) } : {}), ...(refOf(m?.referral, opts) ? { referral: refOf(m?.referral, opts) } : {}) } });   // citação feita pelo contato
      }
      for (const s of Array.isArray(v.statuses) ? v.statuses : []) {
        const id = String(s?.id ?? ""); const st = String(s?.status ?? "");
        if (!WAMID.test(id) || !["sent", "delivered", "read", "failed"].includes(st)) { ignored++; continue; }
        const e = Array.isArray(s?.errors) ? s.errors[0] : null; const ts = epoch(s?.timestamp); const pricing = pricingOf(s?.pricing); const recipient = digitsOf(s?.recipient_id);
        events.push({ key: `s:${id}:${st}:${ts ?? "0"}`, kind: "status", phone_number_id: pn,
          payload: { wamid: id, status: st, ts, error_code: e?.code != null ? clean(String(e.code), 20) : null, error_title: clean(e?.title ?? e?.message, 300), ...(pricing ? { pricing } : {}), ...(recipient ? { recipient } : {}) } });
      }
    }
  }
  return { events, ignored };
}
