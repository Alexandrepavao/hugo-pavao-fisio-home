import { useRef, useState } from "react";
import { Send } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fmtDateTime } from "@/lib/format";
import { Badge, errText } from "@/lib/ui";
import { callFn } from "../../marketing/mktApi";
import { CHAT_OPT_IN_SOURCES, type ChatState } from "./api";

interface SendResp { ok?: boolean; duplicate?: boolean; message_id?: string; status?: string; reason?: string; message?: string; error?: string }

/** Envio pelo HP Chat (WhatsApp oficial) dentro do compositor. Só aparece quando o banco diz `enabled` para quem está olhando.
 *  Regras que a tela só reflete (quem decide é o banco e a função do servidor): texto livre só dentro de 24 h da última mensagem do contato;
 *  fora disso, só modelo aprovado de utilidade e com autorização registrada; quem pediu para parar nunca recebe. O mesmo clique nunca envia duas vezes. */
const WhatsAppSend = ({ conversationId, personId, name, chat, text, onSent, onChanged, onMsg }: {
  conversationId: string; personId: string; name: string; chat: ChatState; text: string; onSent: () => void; onChanged: () => void; onMsg: { ok: (t: string) => void; err: (t: string) => void };
}) => {
  const [tplId, setTplId] = useState(""); const [vars, setVars] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const [source, setSource] = useState("pedido_do_contato"); const [note, setNote] = useState("");
  // um identificador por tentativa: repetir o mesmo conteúdo (clique duplo, falha de rede) reaproveita o identificador e o servidor devolve a mensagem que já existe
  const attempt = useRef<{ sig: string; id: string } | null>(null);

  const open = !!chat.window_open; const optedOut = !!chat.opted_out_at; const optedIn = !!chat.opt_in_at && !optedOut;
  const templates = chat.templates ?? []; const tpl = templates.find((t) => t.id === tplId);
  const trimmed = text.trim();

  const pickTemplate = (id: string) => { setTplId(id); const t = templates.find((x) => x.id === id); setVars(Array.from({ length: t?.variable_count ?? 0 }, () => "")); };
  const preview = tpl ? tpl.body_text.replace(/\{\{(\d+)\}\}/g, (_m, n) => vars[Number(n) - 1]?.trim() || `{{${n}}}`) : "";

  const send = async (kind: "text" | "template") => {
    if (busy) return;
    const variables = vars.map((v) => v.trim());
    if (kind === "text" && !trimmed) return onMsg.err("Escreva a mensagem.");
    if (kind === "template" && (!tpl || variables.some((v) => !v))) return onMsg.err("Escolha o modelo e preencha todas as variáveis.");
    const sig = JSON.stringify([conversationId, kind, kind === "text" ? trimmed : tplId, variables]);
    if (attempt.current?.sig !== sig) attempt.current = { sig, id: crypto.randomUUID() };
    setBusy(true);
    try {
      const r = await callFn<SendResp>("hp-chat", "send", "POST", { conversation_id: conversationId, request_id: attempt.current.id, kind, text: kind === "text" ? trimmed : undefined, template_id: kind === "template" ? tplId : undefined, variables });
      if (r.data.ok) {
        attempt.current = null; onSent();
        onMsg.ok(r.data.duplicate ? "Esta mensagem já tinha sido enviada: nada foi repetido." : "Mensagem entregue ao WhatsApp. A confirmação de entrega aparece na conversa.");
      } else {
        if (r.data.message_id) attempt.current = null;   // o servidor já registrou essa tentativa (com falha): um novo clique é uma nova tentativa
        onMsg.err(r.data.message ?? (r.status === 403 ? "Sem permissão para enviar nesta conversa." : `O envio não foi concluído (${r.status}).`));
      }
    } catch {
      // sem resposta: pode ter saído ou não — o identificador fica, então tentar de novo é seguro, mas peça para conferir antes
      onMsg.err("Não foi possível confirmar se a mensagem saiu. Confira a conversa antes de tentar de novo.");
    }
    setBusy(false); onChanged();
  };

  const optIn = async (granted: boolean) => {
    const { error } = await supabase.rpc("chat_opt_in_set", { p_person: personId, p_granted: granted, p_source: granted ? source : null, p_note: granted ? note : null });
    if (error) return onMsg.err(errText(error));
    setNote(""); onMsg.ok(granted ? "Autorização registrada." : "Registrado: o contato não quer receber mensagens por WhatsApp."); onChanged();
  };

  return (
    <div className="grid gap-2 rounded-lg border border-border bg-muted/40 p-2.5" data-testid="chat-panel">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="info">HP Chat{chat.label ? ` · ${chat.label}` : ""}</Badge>
        {chat.is_test && <Badge tone="warning">conta de teste</Badge>}
        {chat.rollout === "admins" && <Badge tone="neutral">liberado só para administradores</Badge>}
        {optedOut
          ? <Badge tone="danger">contato pediu para não receber</Badge>
          : open ? <Badge tone="success" >janela de 24 h aberta até {fmtDateTime(chat.window_expires_at ?? "")}</Badge> : <Badge tone="neutral">janela de 24 h fechada</Badge>}
      </div>

      {optedOut ? (
        <p className="text-xs text-muted-foreground" data-testid="chat-optout">{name.split(" ")[0]} pediu para não receber mensagens por WhatsApp{chat.opted_out_at ? ` (${fmtDateTime(chat.opted_out_at)})` : ""}. O HP Chat não envia para esse contato. Se ele voltar a pedir contato, registre a nova autorização abaixo.</p>
      ) : null}

      {!optedOut && open && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted-foreground flex-1 basis-56">O contato escreveu nas últimas 24 h: texto livre liberado. O envio sai pelo número oficial e o estado (aceita, entregue, lida) aparece na mensagem.</p>
          <button type="button" className="hp-btn hp-btn-primary" disabled={busy || !trimmed} onClick={() => void send("text")} data-testid="chat-send-text"><Send size={15} aria-hidden />{busy ? "Enviando…" : "Enviar pelo HP Chat"}</button>
        </div>
      )}

      {!optedOut && !open && (
        <div className="grid gap-2">
          <p className="text-xs text-muted-foreground">Fora da janela de 24 h o WhatsApp só aceita modelos aprovados, e só para quem autorizou receber mensagens. O texto livre acima continua disponível pelo “Abrir WhatsApp” manual.</p>
          {!optedIn ? (
            <div className="grid gap-2" data-testid="chat-optin-form">
              <p className="text-xs font-medium">Autorização do contato ainda não registrada</p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1 text-xs">Como foi obtida
                  <select value={source} onChange={(e) => setSource(e.target.value)} data-testid="chat-optin-source">{CHAT_OPT_IN_SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                <label className="grid gap-1 text-xs flex-1 basis-40">Observação (opcional)
                  <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
                <button type="button" className="hp-btn hp-btn-outline" onClick={() => void optIn(true)} data-testid="chat-optin-save">Registrar autorização</button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground" data-testid="chat-optin-ok">Autorização registrada em {fmtDateTime(chat.opt_in_at ?? "")}.</p>
          )}
          {optedIn && (templates.length === 0
            ? <p className="text-xs text-muted-foreground" data-testid="chat-no-templates">Nenhum modelo de utilidade aprovado e sincronizado para esta conta. Peça a um administrador para sincronizar em CRM → HP Chat.</p>
            : (
              <div className="grid gap-2" data-testid="chat-template-form">
                <label className="grid gap-1 text-xs">Modelo aprovado
                  <select value={tplId} onChange={(e) => pickTemplate(e.target.value)} data-testid="chat-template"><option value="">Escolha…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.language})</option>)}</select></label>
                {tpl && (<>
                  {vars.map((v, i) => <label key={i} className="grid gap-1 text-xs">Variável {i + 1}<input value={v} maxLength={200} onChange={(e) => setVars(vars.map((x, j) => (j === i ? e.target.value : x)))} data-testid={`chat-var-${i + 1}`} /></label>)}
                  <p className="rounded-md bg-background border border-border px-2.5 py-1.5 text-sm whitespace-pre-wrap" data-testid="chat-template-preview">{preview}</p>
                  <div className="flex justify-end"><button type="button" className="hp-btn hp-btn-primary" disabled={busy || vars.some((x) => !x.trim())} onClick={() => void send("template")} data-testid="chat-send-template"><Send size={15} aria-hidden />{busy ? "Enviando…" : "Enviar modelo pelo HP Chat"}</button></div>
                </>)}
              </div>
            ))}
        </div>
      )}

      {optedOut && (
        <div className="flex flex-wrap items-end gap-2" data-testid="chat-optin-form">
          <label className="grid gap-1 text-xs">Nova autorização
            <select value={source} onChange={(e) => setSource(e.target.value)}>{CHAT_OPT_IN_SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <button type="button" className="hp-btn hp-btn-outline" onClick={() => void optIn(true)}>Registrar que o contato autorizou de novo</button>
        </div>
      )}
      {!optedOut && optedIn && <button type="button" className="text-xs text-muted-foreground underline justify-self-start" onClick={() => void optIn(false)} data-testid="chat-optout-set">O contato pediu para não receber mensagens</button>}
    </div>
  );
};

export default WhatsAppSend;
