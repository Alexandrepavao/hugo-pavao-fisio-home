// HP Growth · avisos comerciais por e-mail (Sprint 03, estabilização) — PREPARADO, NÃO LIGADO a nenhuma rota nem agendamento.
// Módulo puro (sem Deno nem Supabase): recebe a configuração, o item da fila (public.biz_alert_email_outbox, sem endereço) e uma função fetch. Por padrão (modo "mock") NUNCA chama a rede.
//   mock  → não envia nada; devolve "simulado".
//   teste → envia SOMENTE para o destinatário de teste configurado (nunca para o endereço real do item) e marca o assunto com [TESTE].
//   real  → envia ao destinatário do item; exige chave do Resend, remetente verificado e confirmação explícita no ambiente.
// O endereço de e-mail NUNCA fica no banco: quem processar a fila resolve o endereço na hora (Auth) e o entrega a `deliver` em `OutboxItem.to`.
// Reaproveita RESEND_API_KEY e EMAIL_FROM do Hub. Os disparos reais continuam DESLIGADOS: sem BIZ_ALERT_MAIL_MODE e BIZ_ALERT_MAIL_CONFIRM explícitos o modo é sempre "mock".
// Segredos vêm do ambiente da função; nunca vão para o banco, para o texto do erro nem para o log.

export type MailMode = "mock" | "teste" | "real";
export interface MailConfig { mode: MailMode; apiKey?: string; from?: string; testRecipient?: string }
export interface OutboxItem { id: string; to: string; subject: string; body: string }
export type DeliverResult = { status: "simulado" | "enviado" | "falha" | "ignorado"; error?: string };

const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,255}\.[A-Za-z]{2,}$/;
export const isEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 320 && EMAIL.test(v);

/** Lê a configuração do ambiente. Qualquer valor inesperado cai em "mock" (o mais seguro). */
export function mailConfig(env: Record<string, string | undefined>): MailConfig {
  const m = (env.BIZ_ALERT_MAIL_MODE ?? "mock").toLowerCase();
  const apiKey = env.RESEND_API_KEY || undefined; const from = env.BIZ_ALERT_MAIL_FROM || env.EMAIL_FROM || undefined; const testRecipient = env.BIZ_ALERT_MAIL_TEST_RECIPIENT || undefined;
  if (m === "teste" && isEmail(testRecipient) && apiKey && from) return { mode: "teste", apiKey, from, testRecipient };
  if (m === "real" && env.BIZ_ALERT_MAIL_CONFIRM === "ENVIAR_DE_VERDADE" && apiKey && from) return { mode: "real", apiKey, from };
  return { mode: "mock" };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Mensagem de erro curta e sem segredo (remove a chave, se aparecer). */
export function safeError(e: unknown, apiKey?: string): string {
  let m = e instanceof Error ? e.message : String(e); if (apiKey) m = m.split(apiKey).join("***"); m = m.replace(/Bearer\s+\S+/gi, "Bearer ***").replace(/re_[A-Za-z0-9_]{8,}/g, "re_***");
  return clip(m.replace(/[\r\n]+/g, " "), 280);
}

export async function deliver(cfg: MailConfig, item: OutboxItem, fetchFn: typeof fetch = fetch): Promise<DeliverResult> {
  if (cfg.mode === "mock") return { status: "simulado" };
  if (!cfg.apiKey || !cfg.from) return { status: "falha", error: "provedor de e-mail não configurado" };
  const to = cfg.mode === "teste" ? cfg.testRecipient : item.to;
  if (!isEmail(to)) return { status: "ignorado", error: "destinatário sem e-mail válido" };
  const subject = cfg.mode === "teste" ? `[TESTE] ${item.subject}` : item.subject;
  try {
    const r = await fetchFn("https://api.resend.com/emails", { method: "POST",
      headers: { authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json", "idempotency-key": `hpgrowth-alert-${item.id}` },
      body: JSON.stringify({ from: cfg.from, to: [to], subject: clip(subject, 200), text: clip(item.body, 4000) }) });
    if (r.status === 429 || r.status >= 500) return { status: "falha", error: `provedor indisponível (${r.status}); tentar de novo mais tarde` };
    if (!r.ok) return { status: "falha", error: `provedor recusou o envio (${r.status})` };
    return { status: "enviado" };
  } catch (e) { return { status: "falha", error: safeError(e, cfg.apiKey) }; }
}

/** Processa um lote da fila com um "repositório" abstrato (o banco e a resolução do endereço entram aqui quando a etapa de e-mail for homologada). */
export interface OutboxStore {
  pending(limit: number): Promise<OutboxItem[]>;
  mark(id: string, r: DeliverResult): Promise<void>;
}
export async function processOutbox(cfg: MailConfig, store: OutboxStore, fetchFn: typeof fetch = fetch, limit = 20): Promise<{ simulado: number; enviado: number; falha: number; ignorado: number }> {
  const out = { simulado: 0, enviado: 0, falha: 0, ignorado: 0 };
  for (const it of await store.pending(Math.min(Math.max(limit, 1), 50))) { const r = await deliver(cfg, it, fetchFn); out[r.status] += 1; await store.mark(it.id, r); }
  return out;
}
