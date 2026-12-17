import type { ChatStatus, InboxItem } from "./api";

export const TZ = "America/Sao_Paulo";
const dayKeyOf = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ });

/** Horário da última interação na lista: hora de hoje, “Ontem”, dia da semana (últimos 6 dias) ou a data. */
export const shortTime = (iso: string | null, now: number = Date.now()) => {
  if (!iso) return ""; const d = new Date(iso); const k = dayKeyOf(d);
  if (k === dayKeyOf(new Date(now))) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  if (k === dayKeyOf(new Date(now - 864e5))) return "Ontem";
  if (now - d.getTime() < 6 * 864e5) return d.toLocaleDateString("pt-BR", { weekday: "short", timeZone: TZ }).replace(".", "").replace(/^./, (c) => c.toUpperCase());
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TZ });
};

export type Tick = "queued" | "sent" | "delivered" | "read" | "failed" | null;
/** Estado discreto de uma mensagem enviada pelo HP Chat. Mensagem que não saiu pela API (WhatsApp aberto, registro manual) não tem estado de entrega. */
export const tickOf = (delivery: string | null | undefined, status: ChatStatus | null | undefined): Tick => {
  if (delivery !== "whatsapp_cloud") return null;
  switch (status) { case "queued": case "sending": return "queued"; case "accepted": case "sent": return "sent"; case "delivered": return "delivered"; case "read": return "read"; case "failed": return "failed"; default: return "queued"; }
};
export const TICK_LABEL: Record<Exclude<Tick, null>, string> = { queued: "Na fila de envio", sent: "Enviada (aceita pelo WhatsApp)", delivered: "Entregue", read: "Lida", failed: "Não enviada" };

const TYPE_LABEL: Record<string, string> = { image: "Imagem", audio: "Mensagem de voz", video: "Vídeo", document: "Documento", sticker: "Figurinha", location: "Localização", contacts: "Contato", template: "Modelo" };

/** Prévia da última mensagem na lista. Corrige o rótulo antigo: “WhatsApp aberto:” só vale para o envio MANUAL; pela API é “Você:” com o estado real da entrega. */
export const previewOf = (c: Pick<InboxItem, "last_message_preview" | "last_message_direction" | "last_message_delivery" | "last_message_status" | "last_message_type">) => {
  const typeLabel = c.last_message_type ? TYPE_LABEL[c.last_message_type] : undefined;
  const text = c.last_message_preview?.trim() || typeLabel || "";
  if (!text) return { prefix: "", text: "Sem mensagens ainda", tick: null as Tick, media: undefined as string | undefined };
  const dir = c.last_message_direction;
  const prefix = dir === "outbound" ? (c.last_message_delivery === "whatsapp_opened" ? "WhatsApp aberto: " : "Você: ") : dir === "note" ? "Nota interna: " : "";
  const tick = dir === "outbound" ? tickOf(c.last_message_delivery, c.last_message_status) : null;
  return { prefix, text, tick, media: c.last_message_preview?.trim() ? undefined : c.last_message_type ?? undefined };
};

export type WindowState = "open" | "near" | "closed";
/** “18h42” (≥ 1 h) ou “42 min”. */
export const fmtRemaining = (ms: number) => {
  const mins = Math.max(0, Math.floor(ms / 60000)); const h = Math.floor(mins / 60); const m = mins % 60;
  return h >= 1 ? `${h}h${String(m).padStart(2, "0")}` : `${Math.max(1, m)} min`;
};
/** Indicador compacto da janela de 24 h: quem decide continua sendo o banco; aqui só o texto e a cor. */
export const windowInfo = (open: boolean | undefined, expiresAt: string | null | undefined, now: number = Date.now()): { state: WindowState; label: string; title: string; rest: string } => {
  const ms = open && expiresAt ? new Date(expiresAt).getTime() - now : 0;
  if (ms <= 0) return { state: "closed", label: "Janela encerrada", rest: "", title: "Janela de 24 h encerrada: só modelo aprovado e para quem autorizou receber mensagens." };
  const rest = fmtRemaining(ms);
  if (ms < 2 * 3600e3) return { state: "near", label: `Janela · ${rest}`, rest, title: `Janela de 24 h próxima do encerramento · ${rest} restantes.` };
  return { state: "open", label: `Janela · ${rest}`, rest, title: `Janela de 24 h aberta · ${rest} restantes. Texto livre liberado.` };
};

/** Agrupa mensagens seguidas do mesmo lado (até 5 min entre elas): só a primeira do grupo ganha espaço acima. */
export const startsGroup = (prev: { direction: string; created_at: string; author_user_id?: string | null } | undefined, cur: { direction: string; created_at: string; author_user_id?: string | null }) =>
  !prev || prev.direction !== cur.direction || prev.author_user_id !== cur.author_user_id || new Date(cur.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60e3;
