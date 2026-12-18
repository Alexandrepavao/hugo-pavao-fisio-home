// HP Chat · Sprint 02.3 — preferências de aviso da central (som, quem avisar, notificação do navegador) e regras puras de quando avisar.
// Tudo fica no próprio navegador (localStorage, por usuário): nada é enviado a servidor e nenhum arquivo de som é baixado (o tom é gerado na hora pelo Web Audio).

export type NotifyScope = "mine" | "mine_queue" | "off";
export type Tone = "suave" | "claro";
export type Volume = "baixo" | "medio" | "alto";
export interface NotifyPrefs { sound: boolean; tone: Tone; volume: Volume; scope: NotifyScope; desktop: boolean }
/** Relação da conversa com quem está logado: participante, sem responsável (fila) ou de outra pessoa. */
export type Relevance = "mine" | "queue" | "other";

export const DEFAULT_PREFS: NotifyPrefs = { sound: true, tone: "suave", volume: "medio", scope: "mine_queue", desktop: false };
const KEY = "hp-conv-notify-v1";
const keyFor = (userId: string | null | undefined) => `${KEY}:${userId ?? "anon"}`;

const TONES: Record<Tone, number[]> = { suave: [660, 880], claro: [988, 1319] };
const GAIN: Record<Volume, number> = { baixo: 0.05, medio: 0.14, alto: 0.3 };

/** Lê as preferências guardadas; qualquer valor inválido volta ao padrão (nunca quebra a tela). */
export const parsePrefs = (raw: string | null): NotifyPrefs => {
  if (!raw) return { ...DEFAULT_PREFS };
  try {
    const j = JSON.parse(raw) as Partial<NotifyPrefs>;
    return {
      sound: typeof j.sound === "boolean" ? j.sound : DEFAULT_PREFS.sound,
      tone: j.tone === "claro" || j.tone === "suave" ? j.tone : DEFAULT_PREFS.tone,
      volume: j.volume === "baixo" || j.volume === "medio" || j.volume === "alto" ? j.volume : DEFAULT_PREFS.volume,
      scope: j.scope === "mine" || j.scope === "mine_queue" || j.scope === "off" ? j.scope : DEFAULT_PREFS.scope,
      desktop: typeof j.desktop === "boolean" ? j.desktop : DEFAULT_PREFS.desktop,
    };
  } catch { return { ...DEFAULT_PREFS }; }
};
export const loadPrefs = (userId: string | null | undefined): NotifyPrefs => { try { return parsePrefs(localStorage.getItem(keyFor(userId))); } catch { return { ...DEFAULT_PREFS }; } };
export const savePrefs = (userId: string | null | undefined, p: NotifyPrefs) => { try { localStorage.setItem(keyFor(userId), JSON.stringify(p)); } catch { /* sem storage */ } };

/** Quem participa vira "mine"; conversa sem ninguém é "queue"; as demais não geram aviso. */
export const relevanceOf = (participantIds: string[], myId: string | null): Relevance =>
  myId && participantIds.includes(myId) ? "mine" : participantIds.length === 0 ? "queue" : "other";

/** Regra única de aviso: respeita "Avisar sobre" e nunca avisa de uma conversa que a pessoa está vendo agora. */
export const shouldNotify = (prefs: NotifyPrefs, rel: Relevance, viewingNow: boolean): boolean => {
  if (viewingNow || prefs.scope === "off") return false;
  return rel === "mine" || (rel === "queue" && prefs.scope === "mine_queue");
};

/** "(3) Conversas" na aba do navegador; sem não lidas, o título volta ao normal. Idempotente. */
export const titleWithCount = (title: string, unread: number): string => {
  const base = title.replace(/^\(\d+\+?\) /, "");
  return unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${base}` : base;
};

export const previewForToast = (body: string | null | undefined, max = 90): string => {
  const t = (body ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t || "Nova mensagem";
};

let ctx: AudioContext | null = null;
/** Dois toques curtos gerados na hora (sem arquivo). Falha em silêncio se o navegador bloquear o áudio (ainda sem interação na página). */
export const playTone = (prefs: Pick<NotifyPrefs, "tone" | "volume">): boolean => {
  try {
    const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!AC) return false;
    ctx = ctx ?? new AC(); if (ctx.state === "suspended") void ctx.resume();
    const t0 = ctx.currentTime; const g = GAIN[prefs.volume];
    TONES[prefs.tone].forEach((f, i) => {
      const o = ctx!.createOscillator(); const v = ctx!.createGain(); o.type = "sine"; o.frequency.value = f;
      const s = t0 + i * 0.16; v.gain.setValueAtTime(0.0001, s); v.gain.exponentialRampToValueAtTime(g, s + 0.02); v.gain.exponentialRampToValueAtTime(0.0001, s + 0.22);
      o.connect(v).connect(ctx!.destination); o.start(s); o.stop(s + 0.24);
    });
    return true;
  } catch { return false; }
};

/** PRIVACIDADE: a notificação do navegador aparece fora do Hub (tela bloqueada, outro programa) e por isso é SEMPRE genérica: sem nome, telefone, trecho da mensagem ou
 *  qualquer dado clínico. As prévias com esses dados ficam só dentro do Hub, para quem está logado e autorizado. Esta é a única fonte de texto das notificações externas. */
export const desktopPayload = (kind: "message" | "assigned", rel: Relevance): { title: string; body: string } => ({
  title: kind === "assigned" ? "HP Chat — Atendimento transferido para você" : rel === "queue" ? "HP Chat — Novo atendimento na fila" : "HP Chat — Nova mensagem recebida",
  body: "Abra o Hub para ver.",
});

/** Notificação do navegador: só com a permissão já concedida pela pessoa. Recebe apenas o texto genérico de `desktopPayload`. */
export const desktopNotify = (payload: { title: string; body: string }, onClick?: () => void): boolean => {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
    const n = new Notification(payload.title, { body: payload.body, tag: "hp-chat", icon: "/favicon.ico" });
    if (onClick) n.onclick = () => { window.focus(); onClick(); n.close(); };
    return true;
  } catch { return false; }
};
