// Edge Function `credits-webhook` — ÚNICA porta de entrada de confirmações de pagamento de recarga de créditos (HP Oportunidades).
// Modelo: webhook ASSINADO (sem JWT de usuário; `verify_jwt` = false de propósito). A autenticidade vem da assinatura HMAC-SHA256 do corpo:
//   cabeçalho  x-hp-signature: t=<unix_segundos>,v1=<hex(hmac_sha256(segredo, `${t}.${corpo_bruto}`))>
//   · segredo em CREDITS_WEBHOOK_SECRET (painel do Supabase; nunca no repositório); sem segredo configurado a função RECUSA tudo (fail closed);
//   · tolerância de 5 minutos no timestamp (anti-repetição); comparação em tempo constante;
//   · só depois de verificar a assinatura chama `credit_webhook_ingest` (service_role), que: grava o evento (idempotente por provider+event id), reconcilia pedido/valor/moeda/recebedor,
//     credita UMA vez, retém estorno/chargeback que chegar antes do pagamento e ignora repetições.
// STATUS: provedor de pagamento REAL NÃO contratado/homologado. Só o provedor "sandbox" é aceito (o banco recusa qualquer outro). Quando houver provedor, esta função ganha o adaptador
// dele (mapeando o formato do provedor para o evento interno abaixo) — o núcleo no banco não muda.
// Corpo esperado (JSON): { provider, id, type, provider_ref, occurred_at, amount_cents, currency, receiver }
// Nenhum dado pessoal trafega aqui nem vai para logs: só identificadores do pedido e valores.
import { createClient } from "npm:@supabase/supabase-js@2";
import { validateEvent, verifySignature, type InboundEvent } from "./signature.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const env = (k: string) => Deno.env.get(k) ?? "";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "método não permitido" }, 405);
  const secret = env("CREDITS_WEBHOOK_SECRET");
  if (!secret) return json({ error: "webhook não configurado" }, 503);                         // fail closed
  const raw = await req.text();
  const sig = await verifySignature(secret, raw, req.headers.get("x-hp-signature") ?? "");
  if (!sig.ok) return json({ error: sig.error }, 401);

  let ev: InboundEvent;
  try { ev = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
  const bad = validateEvent(ev); if (bad) return json({ error: bad }, 400);                     // provedor real: só depois de homologado

  const svc = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await svc.rpc("credit_webhook_ingest", {
    p_provider: ev.provider, p_event_id: ev.id, p_type: ev.type, p_ref: ev.provider_ref, p_occurred: new Date(ev.occurred_at!).toISOString(),
    p_amount: ev.amount_cents ?? null, p_currency: ev.currency, p_receiver: ev.receiver,
  });
  if (error) { console.error("credits-webhook:ingest", error.code); return json({ error: "ingest_failed" }, 500); }      // 5xx: o provedor reenvia; a idempotência protege
  return json({ ok: true, result: (data as { status?: string })?.status ?? "unknown" });          // processed | duplicate | ignored | held | rejected → todos 200 (não reenviar)
});
