import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BellRing, Lock, MessageSquare, MoreHorizontal, Reply, Send, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ChatState } from "./api";
import { getDraft, setDraft, type DraftMode } from "./drafts";
import ClosedWindowPanel from "./WhatsAppSend";
import { useChatSender } from "./useChatSender";

type Notify = { ok: (t: string) => void; err: (t: string) => void };
const PLACEHOLDER: Record<DraftMode, string> = { outbound: "Escreva uma mensagem…", note: "Escreva a nota para a equipe…", inbound: "O que o contato respondeu…" };

/** Compositor fixo no rodapé da conversa. Principal = enviar pelo HP Chat (quando a conta oficial está ativa e a janela de 24 h aberta); o WhatsApp manual, o registro de resposta e o lembrete de envio ficam no menu “⋯”.
 *  Enter envia, Shift+Enter quebra a linha (no celular, Enter quebra a linha). O rascunho de cada conversa e de cada tipo de registro é guardado enquanto a sessão estiver aberta. */
const Composer = ({ conversationId, personId, name, chat, canAct, reply, ownerName, assumable, onAssume, onPost, onSchedule, onJoin, onSent, onChanged, onMsg }: {
  conversationId: string; personId: string; name: string; chat: ChatState | undefined; canAct: boolean;
  /** ok = sou participante · auto = conversa na fila (quem responde assume) · blocked = está com outra pessoa: é preciso assumir antes de responder (nota interna segue liberada ao gestor) */
  reply: "ok" | "auto" | "blocked"; ownerName: string; assumable: boolean; onAssume: () => void;
  /** registro manual (WhatsApp aberto, resposta recebida ou nota): devolve true quando gravou */
  onPost: (mode: DraftMode, body: string) => Promise<boolean>; onSchedule: (text: string) => void; onJoin: () => void; onSent: () => void; onChanged: () => void; onMsg: Notify;
}) => {
  const [mode, setMode] = useState<DraftMode>("outbound"); const [text, setText] = useState(() => getDraft(conversationId, "outbound")); const [busy, setBusy] = useState(false); const [manual, setManual] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const sender = useChatSender({ conversationId, onSent: () => { setText(""); setDraft(conversationId, "outbound", ""); onSent(); }, onChanged, onMsg });

  const chatOn = !!chat?.enabled; const windowOpen = chatOn && !!chat?.window_open && !chat?.opted_out_at;
  const blocked = reply === "blocked" && mode !== "note";
  const closedPanel = !blocked && chatOn && mode === "outbound" && !windowOpen && !manual;
  const viaChat = !blocked && chatOn && mode === "outbound" && windowOpen;
  const trimmed = text.trim(); const working = busy || sender.busy;

  const change = (v: string) => { setText(v); setDraft(conversationId, mode, v); };
  const switchMode = (next: DraftMode) => { if (next === mode) return; setDraft(conversationId, mode, text); setMode(next); setText(getDraft(conversationId, next)); if (next !== "outbound") setManual(false); };
  useEffect(() => { if (!closedPanel) ta.current?.focus({ preventScroll: true }); }, [conversationId, mode, closedPanel]);
  useLayoutEffect(() => { const el = ta.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 152)}px`; }, [text, mode, closedPanel]);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault(); if (!trimmed || working) return;
    if (viaChat) { await sender.sendText(trimmed); return; }
    setBusy(true); const ok = await onPost(mode, trimmed); setBusy(false);
    if (ok) { setText(""); setDraft(conversationId, mode, ""); if (mode === "inbound") switchMode("outbound"); }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) return;   // teclado do celular: Enter = nova linha
    e.preventDefault(); void submit();
  };
  /** WhatsApp manual (wa.me): abre e registra “WhatsApp aberto”, nunca “enviada”. Disponível no menu mesmo com o HP Chat ativo. */
  const openManual = async () => {
    if (!trimmed) { setManual(true); if (!closedPanel) ta.current?.focus(); return onMsg.err("Escreva o texto primeiro: o WhatsApp abre já com ele."); }
    setBusy(true); const ok = await onPost("outbound", trimmed); setBusy(false); if (ok) { setText(""); setDraft(conversationId, "outbound", ""); }
  };

  if (!canAct) {
    return (
      <div className="cv-comp" data-testid="conv-composer"><div className="cv-comp-in">
        <div className="flex flex-wrap items-center justify-between gap-2" style={{ fontSize: ".9375rem" }}>
          <span style={{ color: "var(--cv-fg2)" }}>{assumable ? "Esta conversa está na fila. Assuma para responder, registrar ou criar lembretes." : "Você pode ler esta conversa. Entre nela para responder, registrar ou criar lembretes."}</span>
          {assumable ? <button className="cv-btn" onClick={onAssume} data-testid="conv-assume-bar-btn">Assumir conversa</button> : <button className="cv-btn" onClick={onJoin}>Entrar na conversa</button>}
        </div>
      </div></div>
    );
  }
  const note = mode === "note";
  return (
    <div className="cv-comp" data-modo={note ? "note" : "msg"} data-chat={viaChat ? "1" : "0"} data-testid="conv-composer">
      <form className="cv-comp-in" onSubmit={submit}>
        <div className="cv-top">
          <div role="tablist" aria-label="Tipo de registro" className="cv-modes">
            <button type="button" role="tab" data-m="msg" aria-selected={mode === "outbound"} data-testid="mode-outbound" onClick={() => switchMode("outbound")}><MessageSquare aria-hidden />Mensagem</button>
            <button type="button" role="tab" data-m="note" aria-selected={note} data-testid="mode-note" onClick={() => switchMode("note")}><Lock aria-hidden />Nota interna</button>
            {mode === "inbound" && <button type="button" role="tab" data-m="inbound" aria-selected data-testid="mode-inbound-active" onClick={() => switchMode("outbound")}><Reply aria-hidden />Resposta recebida<X aria-label="Voltar para mensagem" /></button>}
          </div>
          <span className="cv-hint" data-testid="conv-hint">{note ? "Visível só para a equipe" : mode === "inbound" ? "Registro manual do que o contato respondeu" : `Enter envia · Shift+Enter nova linha${reply === "auto" ? " · ao responder, você assume a conversa" : ""}${viaChat && chat?.rollout === "admins" ? " · HP Chat liberado só para administradores" : ""}`}</span>
        </div>

        {blocked ? (
          <div className="cv-closed" data-testid="conv-assume-bar">
            <h3><Lock size={17} aria-hidden />Esta conversa está com {ownerName}</h3>
            <p>{assumable ? "Para responder, assuma o atendimento. O responsável anterior continua na conversa como colaborador e tudo fica registrado no histórico." : "Peça ao responsável para transferir ou adicionar você."} Você ainda pode escrever uma nota interna.</p>
            <div className="flex flex-wrap gap-2">
              {assumable && <button type="button" className="cv-btn" onClick={onAssume} data-testid="conv-assume-bar-btn">Assumir de {ownerName}</button>}
              <button type="button" className="cv-btn ghost" onClick={() => switchMode("note")}>Escrever nota interna</button>
            </div>
          </div>
        ) : closedPanel ? (
          <ClosedWindowPanel personId={personId} name={name} chat={chat!} sender={sender} onMsg={onMsg} onChanged={onChanged} onManual={() => setManual(true)} />
        ) : (
          <div className="cv-box">
            {note && <div className="cv-noteban"><Lock aria-hidden />Nota interna · só a equipe vê. Nada é enviado ao cliente.</div>}
            <label htmlFor="conv-text" className="cv-sr">{PLACEHOLDER[mode]}</label>
            <textarea id="conv-text" ref={ta} className="cv-ta" rows={1} maxLength={4000} value={text} onChange={(e) => change(e.target.value)} onKeyDown={onKey} placeholder={PLACEHOLDER[mode]} data-testid="conv-text" />
            <div className="cv-tools">
              <span className="sp" />
              {!note && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><button type="button" className="cv-ib" aria-label="Mais ações" data-testid="conv-menu"><MoreHorizontal size={18} aria-hidden /></button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" side="top" className="w-72">
                    {viaChat && <DropdownMenuItem onSelect={() => void openManual()} data-testid="menu-wa-open"><span className="grid"><b className="font-semibold">Abrir WhatsApp com este texto</b><small className="text-muted-foreground">Alternativa manual; não confirma entrega.</small></span></DropdownMenuItem>}
                    {mode === "outbound" && <DropdownMenuItem onSelect={() => switchMode("inbound")} data-testid="mode-inbound"><span className="grid"><b className="font-semibold">Registrar resposta recebida</b><small className="text-muted-foreground">Anotação manual do que o contato respondeu.</small></span></DropdownMenuItem>}
                    {chatOn && manual && !windowOpen && mode === "outbound" && <DropdownMenuItem onSelect={() => setManual(false)} data-testid="menu-back-templates"><b className="font-semibold">Voltar aos modelos aprovados</b></DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={!trimmed} onSelect={() => onSchedule(trimmed)} data-testid="conv-schedule"><span className="grid"><b className="font-semibold inline-flex items-center gap-1.5"><BellRing size={14} aria-hidden />Lembrete de envio</b><small className="text-muted-foreground">{trimmed ? "Cria uma tarefa para enviar depois." : "Escreva o texto para criar o lembrete."}</small></span></DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <button className="cv-send" disabled={working || !trimmed} data-testid={viaChat ? "chat-send-text" : "conv-send"} type="submit">
                {viaChat ? <><Send size={17} aria-hidden />{sender.busy ? "Enviando…" : "Enviar"}</>
                  : mode === "outbound" ? <><MessageSquare size={17} aria-hidden />Abrir WhatsApp</>
                  : mode === "inbound" ? "Registrar resposta" : <><Lock size={16} aria-hidden />Salvar nota</>}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
};
export default Composer;
