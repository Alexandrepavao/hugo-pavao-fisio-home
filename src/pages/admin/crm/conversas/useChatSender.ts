import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errText } from "@/lib/ui";
import { callFn } from "../../marketing/mktApi";

interface SendResp { ok?: boolean; duplicate?: boolean; message_id?: string; status?: string; reason?: string; message?: string; error?: string; quote_failed?: boolean }
type Notify = { ok: (t: string) => void; err: (t: string) => void };

/** Envio pelo HP Chat (WhatsApp oficial). Quem decide é o banco e a função do servidor; a tela só reflete:
 *  texto livre só dentro de 24 h da última mensagem do contato; fora disso, só modelo aprovado de utilidade e com autorização registrada;
 *  quem pediu para parar nunca recebe. O mesmo clique nunca envia duas vezes (um identificador por tentativa). */
export const useChatSender = ({ conversationId, onSent, onChanged, onMsg }: { conversationId: string; onSent: () => void; onChanged: () => void; onMsg: Notify }) => {
  const [busy, setBusy] = useState(false);
  /** A citação não pôde ser preparada: NADA foi enviado, o rascunho fica e a tela pede a confirmação de “enviar sem citação”. */
  const [quoteFail, setQuoteFail] = useState<string | null>(null);
  const attempt = useRef<{ sig: string; id: string } | null>(null);
  const fileAttempt = useRef<{ key: string; reqId: string; mediaId?: string } | null>(null);
  const run = async (kind: "text" | "template", payload: { text?: string; template_id?: string; variables?: string[]; reply_to?: string; sem_citacao?: boolean }, sigPart: unknown) => {
    if (busy) return false;
    setQuoteFail(null);
    const sig = JSON.stringify([conversationId, kind, sigPart, payload.variables ?? [], payload.reply_to ?? null, payload.sem_citacao ?? false]);
    if (attempt.current?.sig !== sig) attempt.current = { sig, id: crypto.randomUUID() };
    setBusy(true); let sent = false;
    try {
      const r = await callFn<SendResp>("hp-chat", "send", "POST", { conversation_id: conversationId, request_id: attempt.current.id, kind, ...payload });
      if (r.data.ok) {
        attempt.current = null; sent = true; onSent();
        if (r.data.duplicate) onMsg.ok("Esta mensagem já tinha sido enviada: nada foi repetido.");   // envio normal não gera aviso: o estado aparece na própria mensagem
      } else {
        if (r.data.message_id) attempt.current = null;   // o servidor já registrou essa tentativa (com falha): um novo clique é uma nova tentativa
        if (r.data.quote_failed || r.data.reason === "citacao") setQuoteFail(r.data.message ?? "Não foi possível preparar a citação.");
        else onMsg.err(r.data.message ?? (r.status === 403 ? "Sem permissão para enviar nesta conversa." : `O envio não foi concluído (${r.status}).`));
      }
    } catch {
      // sem resposta: pode ter saído ou não — o identificador fica, então tentar de novo é seguro, mas peça para conferir antes
      onMsg.err("Não foi possível confirmar se a mensagem saiu. Confira a conversa antes de tentar de novo.");
    }
    setBusy(false); onChanged(); return sent;
  };
  /** Arquivo: 1) reserva (o banco confere tipo, tamanho e espaço) 2) sobe ao armazenamento privado 3) confirma 4) a função do servidor envia à Meta.
   *  Mesma tentativa (mesma `key`) reaproveita o arquivo e o identificador: se a resposta se perder, tentar de novo nunca envia duas vezes. */
  const runFile = async (key: string, file: { blob: Blob; name: string; mime: string; voice: boolean }, caption: string, replyTo?: string, withoutQuote?: boolean) => {
    if (busy) return false;
    setQuoteFail(null);
    if (fileAttempt.current?.key !== key) fileAttempt.current = { key, reqId: crypto.randomUUID() };
    const at = fileAttempt.current; setBusy(true); let sent = false;
    try {
      if (!at.mediaId) {
        const b = await supabase.rpc("chat_media_begin", { p_conversation: conversationId, p_filename: file.name, p_mime: file.mime, p_size: file.blob.size, p_voice: file.voice });
        if (b.error) { onMsg.err(errText(b.error)); return false; }
        const d = b.data as { ok: boolean; message?: string; media_id?: string; path?: string };
        if (!d.ok || !d.path || !d.media_id) { onMsg.err(d.message ?? "O arquivo não pôde ser enviado."); return false; }
        const up = await supabase.storage.from("chat-media").upload(d.path, file.blob, { contentType: file.mime, upsert: false });
        if (up.error) { onMsg.err("Não foi possível guardar o arquivo antes do envio. Tente de novo."); return false; }
        const cm = await supabase.rpc("chat_media_complete", { p_media: d.media_id });
        const cd = cm.data as { ok?: boolean; message?: string } | null;
        if (cm.error || !cd?.ok) { onMsg.err(cd?.message ?? (cm.error ? errText(cm.error) : "O arquivo não foi confirmado.")); return false; }
        at.mediaId = d.media_id;
      }
      const r = await callFn<SendResp>("hp-chat", "send", "POST", { conversation_id: conversationId, request_id: at.reqId, kind: "media", media_id: at.mediaId, caption: caption.trim() || undefined, reply_to: replyTo, sem_citacao: withoutQuote ? true : undefined });
      if (r.data.ok) { fileAttempt.current = null; sent = true; onSent(); if (r.data.duplicate) onMsg.ok("Este arquivo já tinha sido enviado: nada foi repetido."); }
      else {
        if (r.data.message_id) fileAttempt.current = null;   // registrada como falha: a próxima tentativa sobe o arquivo de novo
        if (r.data.quote_failed || r.data.reason === "citacao") setQuoteFail(r.data.message ?? "Não foi possível preparar a citação.");
        else onMsg.err(r.data.message ?? (r.status === 403 ? "Sem permissão para enviar nesta conversa." : `O envio não foi concluído (${r.status}).`));
      }
    } catch { onMsg.err("Não foi possível confirmar se o arquivo saiu. Confira a conversa antes de tentar de novo."); }
    finally { setBusy(false); onChanged(); }
    return sent;
  };
  return {
    busy, quoteFail, dismissQuoteFail: () => setQuoteFail(null),
    sendFile: runFile,
    sendText: (text: string, replyTo?: string, withoutQuote?: boolean) => { const t = text.trim(); if (!t) { onMsg.err("Escreva a mensagem."); return Promise.resolve(false); } return run("text", { text: t, reply_to: withoutQuote ? undefined : replyTo, sem_citacao: withoutQuote ? true : undefined }, t); },
    sendTemplate: (templateId: string, variables: string[]) => run("template", { template_id: templateId, variables: variables.map((v) => v.trim()) }, templateId),
  };
};
