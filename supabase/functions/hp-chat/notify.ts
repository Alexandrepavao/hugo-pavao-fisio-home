// HP Chat · avisos de orçamento por e-mail (Sprint 02.6.3) — PREPARADO, NÃO LIGADO a nenhuma rota.
// Módulo puro (sem Deno nem Supabase): recebe a configuração, o item da fila e uma função fetch. Por padrão (modo "mock") NUNCA chama a rede.
//   mock  → não envia nada; devolve "simulado".
//   teste → envia SOMENTE para o destinatário de teste configurado (nunca para o endereço real do item) e marca o assunto com [TESTE].
//   real  → envia ao destinatário do item; exige chave do Resend, remetente verificado e confirmação explícita no ambiente.
// Reaproveita a infraestrutura de e-mail que já existe no Hub: RESEND_API_KEY e EMAIL_FROM (domínio hpfisioterapia.com.br). Nenhum secret novo é obrigatório;
// os disparos reais continuam DESLIGADOS: sem CHAT_NOTIFY_MODE e CHAT_NOTIFY_CONFIRM explícitos o modo é sempre "mock".
// Segredos (chave do Resend) vêm do ambiente da função; nunca vão para o banco, para o texto do erro nem para o log.

export type NotifyMode = "mock" | "teste" | "real";
export interface NotifyConfig { mode: NotifyMode; apiKey?: string; from?: string; testRecipient?: string }
export interface OutboxItem { id: string; to: string; subject: string; body: string }
export type DeliverResult = { status: "simulado" | "enviado" | "falha" | "ignorado"; error?: string };

const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,255}\.[A-Za-z]{2,}$/;
export const isEmail = (v: unknown): v is string => typeof v === "string" && v.length <= 320 && EMAIL.test(v);

/** Lê a configuração do ambiente. Qualquer valor inesperado cai em "mock" (o mais seguro). */
export function notifyConfig(env: Record<string, string | undefined>): NotifyConfig {
  const m = (env.CHAT_NOTIFY_MODE ?? "mock").toLowerCase();
  const apiKey = env.RESEND_API_KEY || undefined; const from = env.CHAT_NOTIFY_FROM || env.EMAIL_FROM || undefined; const testRecipient = env.CHAT_NOTIFY_TEST_RECIPIENT || undefined;
  if (m === "teste" && isEmail(testRecipient) && apiKey && from) return { mode: "teste", apiKey, from, testRecipient };
  if (m === "real" && env.CHAT_NOTIFY_CONFIRM === "ENVIAR_DE_VERDADE" && apiKey && from) return { mode: "real", apiKey, from };
  return { mode: "mock" };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Mensagem de erro curta e sem segredo (remove a chave, se aparecer). */
export function safeError(e: unknown, apiKey?: string): string {
  let m = e instanceof Error ? e.message : String(e); if (apiKey) m = m.split(apiKey).join("***"); m = m.replace(/Bearer\s+\S+/gi, "Bearer ***").replace(/re_[A-Za-z0-9_]{8,}/g, "re_***");
  return clip(m.replace(/[\r\n]+/g, " "), 280);
}

export async function deliver(cfg: NotifyConfig, item: OutboxItem, fetchFn: typeof fetch = fetch): Promise<DeliverResult> {
  if (cfg.mode === "mock") return { status: "simulado" };
  if (!cfg.apiKey || !cfg.from) return { status: "falha", error: "provedor de e-mail não configurado" };
  const to = cfg.mode === "teste" ? cfg.testRecipient : item.to;
  if (!isEmail(to)) return { status: "ignorado", error: "destinatário sem e-mail válido" };
  const subject = cfg.mode === "teste" ? `[TESTE] ${item.subject}` : item.subject;
  try {
    const r = await fetchFn("https://api.resend.com/emails", { method: "POST",
      headers: { authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json", "idempotency-key": `hpchat-budget-${item.id}` },
      body: JSON.stringify({ from: cfg.from, to: [to], subject: clip(subject, 200), text: clip(item.body, 4000) }) });
    if (r.status === 429 || r.status >= 500) return { status: "falha", error: `provedor indisponível (${r.status}); tentar de novo mais tarde` };
    if (!r.ok) return { status: "falha", error: `provedor recusou o envio (${r.status})` };
    return { status: "enviado" };
  } catch (e) { return { status: "falha", error: safeError(e, cfg.apiKey) }; }
}

/** Processa um lote da fila com um "repositório" abstrato (o banco entra aqui quando a etapa de e-mail for homologada). */
export interface OutboxStore {
  pending(limit: number): Promise<OutboxItem[]>;
  mark(id: string, r: DeliverResult): Promise<void>;
}
export async function processOutbox(cfg: NotifyConfig, store: OutboxStore, fetchFn: typeof fetch = fetch, limit = 20): Promise<{ simulado: number; enviado: number; falha: number; ignorado: number }> {
  const out = { simulado: 0, enviado: 0, falha: 0, ignorado: 0 };
  for (const it of await store.pending(Math.min(Math.max(limit, 1), 50))) { const r = await deliver(cfg, it, fetchFn); out[r.status] += 1; await store.mark(it.id, r); }
  return out;
}
