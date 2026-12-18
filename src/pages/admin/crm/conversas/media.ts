// HP Chat · Sprint 02.4 — arquivos nas conversas (imagem, documento/PDF, vídeo, áudio).
// As regras valem de novo no servidor (banco e função hp-chat); aqui só evitamos enviar à toa e explicamos o motivo em português.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type MediaKind = "image" | "audio" | "video" | "document" | "sticker";
export type MediaStatus = "pending" | "downloading" | "stored" | "too_large" | "failed" | "unsupported";
export interface ChatMedia {
  id: string; message_id: string | null; direction: "inbound" | "outbound"; media_type: MediaKind; mime: string; filename: string | null; size_bytes: number | null;
  voice: boolean; status: MediaStatus; error_text: string | null; storage_path: string; created_at: string;
}

/** Limite interno por arquivo (20 MB). O limite da API oficial por tipo pode ser menor (imagem 5 MB, vídeo e áudio 16 MB). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
const API_MAX: Record<string, number> = { image: 5 * 1024 * 1024, video: 16 * 1024 * 1024, audio: 16 * 1024 * 1024, document: MAX_FILE_BYTES };

const MIME_KIND: Record<string, MediaKind> = {
  "image/jpeg": "image", "image/png": "image", "video/mp4": "video", "video/3gpp": "video",
  "audio/aac": "audio", "audio/mp4": "audio", "audio/mpeg": "audio", "audio/amr": "audio", "audio/ogg": "audio",
  "application/pdf": "document", "text/plain": "document", "application/msword": "document", "application/vnd.ms-excel": "document", "application/vnd.ms-powerpoint": "document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "document",
};
const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", mp4: "video/mp4", "3gp": "video/3gpp", aac: "audio/aac", m4a: "audio/mp4", mp3: "audio/mpeg", amr: "audio/amr", ogg: "audio/ogg", oga: "audio/ogg",
  pdf: "application/pdf", txt: "text/plain", doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
/** Para o seletor de arquivos do navegador. */
export const FILE_ACCEPT = [...Object.keys(MIME_KIND), ...Object.keys(EXT_MIME).map((e) => `.${e}`)].join(",");

export const baseMime = (m: string) => m.split(";")[0].trim().toLowerCase();
export const mimeOf = (file: { type: string; name: string }) => {
  const m = baseMime(file.type || ""); if (MIME_KIND[m]) return m;
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : ""; return EXT_MIME[ext] ?? m;
};
export const kindOfMime = (m: string): MediaKind | null => MIME_KIND[baseMime(m)] ?? null;

export const fmtBytes = (n: number | null | undefined) => {
  if (n == null) return "—"; if (n < 1024) return `${n} B`; if (n < 1048576) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`; return `${(n / 1048576).toFixed(1)} MB`;
};
const KIND_LABEL: Record<string, string> = { image: "imagem", video: "vídeo", audio: "áudio", document: "documento", sticker: "figurinha" };
export const kindLabel = (k: string) => KIND_LABEL[k] ?? "arquivo";

export type FileCheck = { ok: true; mime: string; kind: MediaKind } | { ok: false; text: string };
/** Confere tipo e tamanho antes de subir. Mesma regra do servidor (que confere de novo). */
export const checkFile = (file: { type: string; name: string; size: number }): FileCheck => {
  const mime = mimeOf(file); const kind = kindOfMime(mime);
  if (!kind) return { ok: false, text: "Este tipo de arquivo não é aceito pelo WhatsApp. Envie imagem (JPG/PNG), vídeo (MP4), áudio (MP3, M4A, AAC, OGG, AMR) ou documento (PDF, Word, Excel, PowerPoint, TXT)." };
  if (file.size <= 0) return { ok: false, text: "O arquivo está vazio." };
  const max = Math.min(MAX_FILE_BYTES, API_MAX[kind]);
  if (file.size > max) return { ok: false, text: `O arquivo tem ${fmtBytes(file.size)} e o limite para ${kindLabel(kind)} é ${fmtBytes(max)}.` };
  return { ok: true, mime, kind };
};

/** Texto que o atendente pode usar quando o contato mandou um arquivo grande demais. */
export const TOO_LARGE_REPLY = "Olá! O arquivo que você enviou passou do limite de 20 MB e não conseguimos recebê-lo. Pode enviar uma versão menor (ou compartilhar por link)?";

/** Mensagens de arquivo cujo texto é só o marcador automático (“[imagem recebida]”): o arquivo já aparece, o marcador seria ruído. */
export const isMediaMarker = (body: string) => /^\[[^\]]+\]$/.test(body.trim());

/** Arquivos da conversa (metadados). O conteúdo só sai do armazenamento privado por endereço temporário, para quem pode ler a conversa. */
export const useConvMedia = (conversationId: string) => useQuery({
  queryKey: ["crm-conv-media", conversationId], retry: false,
  refetchInterval: (q) => ((q.state.data as ChatMedia[] | undefined)?.some((m) => m.status === "pending" || m.status === "downloading") ? 4000 : false),
  queryFn: async () => {
    const { data, error } = await supabase.from("chat_media").select("id, message_id, direction, media_type, mime, filename, size_bytes, voice, status, error_text, storage_path, created_at").eq("conversation_id", conversationId).order("created_at");
    if (error) throw error; return data as ChatMedia[];
  },
});

/** Endereço temporário (5 min) do arquivo. `download` força o navegador a baixar com o nome original. */
export const signedMediaUrl = async (path: string, download?: string | null) => {
  const { data, error } = await supabase.storage.from("chat-media").createSignedUrl(path, 300, download ? { download } : undefined);
  if (error || !data) throw error ?? new Error("sem endereço"); return data.signedUrl;
};
