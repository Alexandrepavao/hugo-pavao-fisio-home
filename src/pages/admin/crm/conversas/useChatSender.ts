import { useRef, useState } from "react";
import { callFn } from "../../marketing/mktApi";

interface SendResp { ok?: boolean; duplicate?: boolean; message_id?: string; status?: string; reason?: string; message?: string; error?: string }
type Notify = { ok: (t: string) => void; err: (t: string) => void };

/** Envio pelo HP Chat (WhatsApp oficial). Quem decide é o banco e a função do servidor; a tela só reflete:
 *  texto livre só dentro de 24 h da última mensagem do contato; fora disso, só modelo aprovado de utilidade e com autorização registrada;
 *  quem pediu para parar nunca recebe. O mesmo clique nunca envia duas vezes (um identificador por tentativa). */
export const useChatSender = ({ conversationId, onSent, onChanged, onMsg }: { conversationId: string; onSent: () => void; onChanged: () => void; onMsg: Notify }) => {
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ sig: string; id: string } | null>(null);
  const run = async (kind: "text" | "template", payload: { text?: string; template_id?: string; variables?: string[] }, sigPart: unknown) => {
    if (busy) return false;
    const sig = JSON.stringify([conversationId, kind, sigPart, payload.variables ?? []]);
    if (attempt.current?.sig !== sig) attempt.current = { sig, id: crypto.randomUUID() };
    setBusy(true); let sent = false;
    try {
      const r = await callFn<SendResp>("hp-chat", "send", "POST", { conversation_id: conversationId, request_id: attempt.current.id, kind, ...payload });
      if (r.data.ok) {
        attempt.current = null; sent = true; onSent();
        if (r.data.duplicate) onMsg.ok("Esta mensagem já tinha sido enviada: nada foi repetido.");   // envio normal não gera aviso: o estado aparece na própria mensagem
      } else {
        if (r.data.message_id) attempt.current = null;   // o servidor já registrou essa tentativa (com falha): um novo clique é uma nova tentativa
        onMsg.err(r.data.message ?? (r.status === 403 ? "Sem permissão para enviar nesta conversa." : `O envio não foi concluído (${r.status}).`));
      }
    } catch {
      // sem resposta: pode ter saído ou não — o identificador fica, então tentar de novo é seguro, mas peça para conferir antes
      onMsg.err("Não foi possível confirmar se a mensagem saiu. Confira a conversa antes de tentar de novo.");
    }
    setBusy(false); onChanged(); return sent;
  };
  return {
    busy,
    sendText: (text: string) => { const t = text.trim(); if (!t) { onMsg.err("Escreva a mensagem."); return Promise.resolve(false); } return run("text", { text: t }, t); },
    sendTemplate: (templateId: string, variables: string[]) => run("template", { template_id: templateId, variables: variables.map((v) => v.trim()) }, templateId),
  };
};
