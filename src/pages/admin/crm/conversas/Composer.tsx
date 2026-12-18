import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BellRing, FileText, Lock, MessageSquare, MoreHorizontal, Mic, Paperclip, Reply, Send, Square, Trash2, X, Zap } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ChatState } from "./api";
import { getDraft, setDraft, type DraftMode } from "./drafts";
import ClosedWindowPanel from "./WhatsAppSend";
import { useChatSender } from "./useChatSender";
import { checkFile, fmtBytes, FILE_ACCEPT, kindLabel, type MediaKind } from "./media";
import { useRecorder } from "./useRecorder";
import EmojiPicker from "./EmojiPicker";
import QuickReplyMenu, { QR_LIST_ID, qrOptionId } from "./QuickReplyMenu";
import { applyReply, expandVars, filterReplies, slashQuery, useQuickReplies, type QuickReply } from "./quick";
import { insertAt } from "./emoji";
import { useAuth } from "@/auth/AuthProvider";
import { useCostPreview } from "../custos/api";
import { noticeFor } from "../custos/format";

/** Mensagem que está sendo respondida (citação): aparece acima do texto e pode ser cancelada antes de enviar. */
export interface QuoteDraft { id: string; who: string; text: string }

type Notify = { ok: (t: string) => void; err: (t: string) => void };
/** Arquivo escolhido (ou voz gravada) esperando o envio; a legenda é o texto digitado. */
interface Staged { key: string; blob: Blob; name: string; mime: string; kind: MediaKind; voice: boolean; url: string; seconds?: number }
const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
const PLACEHOLDER: Record<DraftMode, string> = { outbound: "Escreva uma mensagem…", note: "Escreva a nota para a equipe…", inbound: "O que o contato respondeu…" };

/** Compositor fixo no rodapé da conversa. Principal = enviar pelo HP Chat (quando a conta oficial está ativa e a janela de 24 h aberta); o WhatsApp manual, o registro de resposta e o lembrete de envio ficam no menu “⋯”.
 *  Enter envia, Shift+Enter quebra a linha (no celular, Enter quebra a linha). O rascunho de cada conversa e de cada tipo de registro é guardado enquanto a sessão estiver aberta. */
const Composer = ({ conversationId, personId, name, chat, canAct, reply, ownerName, assumable, onAssume, onPost, onSchedule, onJoin, onSent, onChanged, onMsg, prefill, quote, onClearQuote, agentName, isManager, onManageReplies }: {
  conversationId: string; personId: string; name: string; chat: ChatState | undefined; canAct: boolean;
  /** ok = sou participante · auto = conversa na fila (quem responde assume) · blocked = está com outra pessoa: é preciso assumir antes de responder (nota interna segue liberada ao gestor) */
  reply: "ok" | "auto" | "blocked"; ownerName: string; assumable: boolean; onAssume: () => void;
  /** registro manual (WhatsApp aberto, resposta recebida ou nota): devolve true quando gravou */
  onPost: (mode: DraftMode, body: string) => Promise<boolean>; onSchedule: (text: string) => void; onJoin: () => void; onSent: () => void; onChanged: () => void; onMsg: Notify;
  /** texto sugerido (ex.: resposta pedindo um arquivo menor); `n` muda a cada sugestão */
  prefill?: { text: string; n: number };
  quote?: QuoteDraft | null; onClearQuote?: () => void; agentName?: string; isManager?: boolean; onManageReplies?: () => void;
}) => {
  const [mode, setMode] = useState<DraftMode>("outbound"); const [text, setText] = useState(() => getDraft(conversationId, "outbound")); const [busy, setBusy] = useState(false); const [manual, setManual] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null); const fileIn = useRef<HTMLInputElement>(null);
  const [staged, setStaged] = useState<Staged | null>(null);
  // respostas rápidas (“/”): o menu depende do cursor; Esc fecha até a próxima digitação
  const quickQ = useQuickReplies(true); const [slash, setSlash] = useState<{ query: string; start: number } | null>(null); const [slashOff, setSlashOff] = useState(false); const [qrActive, setQrActive] = useState(0);
  const pendingCaret = useRef<number | null>(null);
  const sender = useChatSender({ conversationId, onSent: () => { setText(""); setDraft(conversationId, "outbound", ""); onSent(); }, onChanged, onMsg });
  const clearStaged = () => setStaged((s) => { if (s) URL.revokeObjectURL(s.url); return null; });
  useEffect(() => () => { setStaged((s) => { if (s) URL.revokeObjectURL(s.url); return null; }); }, [conversationId]);
  /** confere e deixa o arquivo pronto para enviar (nada sai até clicar em Enviar) */
  const stage = (blob: Blob, fname: string, mime: string, voice: boolean, seconds?: number) => {
    const chk = checkFile({ type: mime, name: fname, size: blob.size }); if ("text" in chk) { onMsg.err(chk.text); return; }
    setMode("outbound"); setStaged((old) => { if (old) URL.revokeObjectURL(old.url); return { key: crypto.randomUUID(), blob, name: fname, mime: chk.mime, kind: chk.kind, voice, url: URL.createObjectURL(blob), seconds }; });
  };
  const rec = useRecorder((r) => stage(r.blob, r.name, r.mime, true, r.seconds), (t) => onMsg.err(t));
  useEffect(() => { if (prefill?.n) { setMode("outbound"); setText(prefill.text); setDraft(conversationId, "outbound", prefill.text); ta.current?.focus(); } }, [prefill?.n]);   // eslint-disable-line react-hooks/exhaustive-deps

  const chatOn = !!chat?.enabled; const windowOpen = chatOn && !!chat?.window_open && !chat?.opted_out_at;
  const blocked = reply === "blocked" && mode !== "note";
  const closedPanel = !blocked && chatOn && mode === "outbound" && !windowOpen && !manual;
  const viaChat = !blocked && chatOn && mode === "outbound" && windowOpen;
  const trimmed = text.trim(); const working = busy || sender.busy; const recording = rec.state !== "idle";
  const typing = !blocked && !closedPanel && !recording && staged?.kind !== "audio";
  const qrItems = slash && typing && !slashOff ? filterReplies(quickQ.data ?? [], slash.query) : [];
  const qrOpen = !!slash && typing && !slashOff && mode !== "inbound";
  // custo estimado ANTES de enviar: só administradores veem; fica discreto e nunca bloqueia o envio
  const { hasRole } = useAuth(); const costOn = hasRole("manager", "ops_admin") && viaChat && mode === "outbound";
  const cost = useCostPreview(conversationId, "text", null, costOn); const notice = costOn && !cost.isError ? noticeFor(cost.data) : null;
  const quoting = !!quote && viaChat && mode === "outbound";
  const dismissQf = sender.dismissQuoteFail; useEffect(() => { dismissQf(); }, [quote?.id, mode, conversationId]);   // eslint-disable-line react-hooks/exhaustive-deps
  const syncSlash = (value: string, caret: number | null | undefined) => { const q = slashQuery(value, caret ?? value.length); setSlash(q); if (!q) setSlashOff(false); setQrActive(0); };
  const chooseReply = (r: QuickReply) => {
    if (!slash) return; const el = ta.current; const caret = el?.selectionStart ?? text.length;
    const out = applyReply(text, slash.start, caret, expandVars(r.body, { nome: name, atendente: agentName }));
    if (out.text.length > (staged ? 1024 : 4000)) { onMsg.err("O texto passaria do limite de caracteres da mensagem."); return; }
    change(out.text); pendingCaret.current = out.caret; setSlash(null); setSlashOff(false);
  };
  const addEmoji = (e: string) => {
    const el = ta.current; const a = el?.selectionStart ?? text.length; const b = el?.selectionEnd ?? text.length; const out = insertAt(text, a, b, e);
    if (out.text.length > (staged ? 1024 : 4000)) return; change(out.text); pendingCaret.current = out.caret; syncSlash(out.text, out.caret);
  };

  const change = (v: string) => { setText(v); setDraft(conversationId, mode, v); };
  useLayoutEffect(() => { const el = ta.current; const p = pendingCaret.current; if (el && p !== null) { pendingCaret.current = null; el.setSelectionRange(p, p); if (document.activeElement === el || !document.querySelector('[data-testid="emoji-panel"]')) el.focus({ preventScroll: true }); } }, [text]);
  const switchMode = (next: DraftMode) => { if (next === mode) return; setDraft(conversationId, mode, text); setMode(next); setText(getDraft(conversationId, next)); if (next !== "outbound") setManual(false); };
  useEffect(() => { if (!closedPanel) ta.current?.focus({ preventScroll: true }); }, [conversationId, mode, closedPanel]);
  useLayoutEffect(() => { const el = ta.current; if (!el) return; el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 152)}px`; }, [text, mode, closedPanel]);

  const submit = async (e?: FormEvent, withoutQuote = false) => {
    e?.preventDefault(); if ((!trimmed && !staged) || working || recording) return;
    if (staged && viaChat) { const ok = await sender.sendFile(staged.key, staged, staged.voice ? "" : trimmed, quoting ? quote!.id : undefined, withoutQuote); if (ok) { clearStaged(); setText(""); setDraft(conversationId, "outbound", ""); } return; }
    if (viaChat) { await sender.sendText(trimmed, quoting ? quote!.id : undefined, withoutQuote); return; }
    setBusy(true); const ok = await onPost(mode, trimmed); setBusy(false);
    if (ok) { setText(""); setDraft(conversationId, mode, ""); if (mode === "inbound") switchMode("outbound"); }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (qrOpen) {
      if (e.key === "ArrowDown" && qrItems.length) { e.preventDefault(); setQrActive((i) => (i + 1) % qrItems.length); return; }
      if (e.key === "ArrowUp" && qrItems.length) { e.preventDefault(); setQrActive((i) => (i - 1 + qrItems.length) % qrItems.length); return; }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") { if (qrItems.length) { e.preventDefault(); chooseReply(qrItems[Math.min(qrActive, qrItems.length - 1)]); return; } if (e.key === "Enter") { e.preventDefault(); return; } }   // sem resposta correspondente: Enter não envia “/xyz” sem querer
      if (e.key === "Escape") { e.preventDefault(); setSlashOff(true); return; }
    }
    if (e.key === "Escape" && quoting) { e.preventDefault(); onClearQuote?.(); return; }
    if (e.key !== "Enter" || e.shiftKey) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) return;   // teclado do celular: Enter = nova linha
    e.preventDefault(); void submit();
  };
  const pick = (files: FileList | null) => { const f = files?.[0]; if (f) stage(f, f.name, f.type, false); if (fileIn.current) fileIn.current.value = ""; };
  const onPaste = (e: React.ClipboardEvent) => { const f = viaChat ? [...e.clipboardData.files][0] : undefined; if (f && f.type.startsWith("image/")) { e.preventDefault(); stage(f, f.name || "imagem.png", f.type, false); } };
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
          <ClosedWindowPanel conversationId={conversationId} personId={personId} name={name} chat={chat!} sender={sender} onMsg={onMsg} onChanged={onChanged} onManual={() => setManual(true)} />
        ) : (
          <div className="cv-box">
            {note && <div className="cv-noteban"><Lock aria-hidden />Nota interna · só a equipe vê. Nada é enviado ao cliente.</div>}
            {staged && (
              <div className="cv-stage" data-testid="chat-staged" data-kind={staged.kind}>
                {staged.kind === "image" ? <img src={staged.url} alt="" /> : staged.kind === "video" ? <video src={staged.url} muted preload="metadata" /> : staged.kind === "audio" ? <audio src={staged.url} controls preload="metadata" /> : <FileText size={28} aria-hidden />}
                <div className="min-w-0"><b title={staged.name}>{staged.voice ? `Mensagem de voz${staged.seconds ? ` · ${mmss(staged.seconds)}` : ""}` : staged.name}</b><small>{kindLabel(staged.kind)} · {fmtBytes(staged.blob.size)}{staged.kind === "audio" ? " · áudio não leva legenda" : " · o texto abaixo vira a legenda"}</small></div>
                <button type="button" className="cv-ib" onClick={clearStaged} aria-label="Remover anexo" data-testid="chat-staged-remove"><X size={16} aria-hidden /></button>
              </div>
            )}
            {quoting && (
              <div className="cv-quotebar" data-testid="chat-quotebar"><div className="q"><b>Respondendo a {quote!.who}</b><span>{quote!.text}</span></div>
                <button type="button" className="cv-ib" onClick={onClearQuote} aria-label="Cancelar resposta" title="Cancelar (Esc)" data-testid="chat-quote-cancel"><X size={16} aria-hidden /></button></div>
            )}
            {sender.quoteFail && quoting && (
              <div className="cv-quotefail" role="alertdialog" aria-labelledby="cv-qf-t" data-testid="chat-quotefail">
                <p id="cv-qf-t"><b>A citação não foi enviada e a mensagem também não.</b> {sender.quoteFail} Seu texto continua aqui. Enviar mesmo assim, sem citar?</p>
                <div><button type="button" className="cv-btn" onClick={() => void submit(undefined, true)} disabled={working} data-testid="chat-quotefail-send">Enviar sem citação</button>
                  <button type="button" className="cv-btn ghost" onClick={sender.dismissQuoteFail} data-testid="chat-quotefail-back">Voltar</button></div>
              </div>
            )}
            {qrOpen && <QuickReplyMenu preview={(b) => expandVars(b, { nome: name, atendente: agentName })} items={qrItems} active={Math.min(qrActive, Math.max(qrItems.length - 1, 0))} query={slash!.query} loading={quickQ.isLoading} error={!!quickQ.error} isManager={!!isManager} onPick={chooseReply} onHover={setQrActive} onManage={() => onManageReplies?.()} />}
            {recording ? (
              <div className="cv-rec" data-testid="chat-recording"><span className="dot" aria-hidden /><b>{rec.state === "starting" ? "Liberando o microfone…" : `Gravando ${mmss(rec.seconds)}`}</b>
                <span className="sp" />
                <button type="button" className="cv-btn ghost" onClick={rec.cancel} data-testid="chat-rec-cancel"><Trash2 size={15} aria-hidden />Descartar</button>
                <button type="button" className="cv-btn" onClick={rec.stop} disabled={rec.state !== "recording"} data-testid="chat-rec-stop"><Square size={14} aria-hidden />Parar</button></div>
            ) : (<>
            <label htmlFor="conv-text" className="cv-sr">{staged ? "Legenda (opcional)" : PLACEHOLDER[mode]}</label>
            <textarea id="conv-text" ref={ta} className="cv-ta" rows={1} maxLength={staged ? 1024 : 4000} value={text} onChange={(e) => { change(e.target.value); setSlashOff(false); syncSlash(e.target.value, e.target.selectionStart); }} onKeyDown={onKey} onKeyUp={(e) => { if (e.key.startsWith("Arrow") && !qrOpen) syncSlash(text, e.currentTarget.selectionStart); }} onClick={(e) => syncSlash(text, e.currentTarget.selectionStart)} onBlur={() => setTimeout(() => setSlash(null), 120)} onPaste={onPaste} placeholder={staged ? (staged.kind === "audio" ? "Áudio não leva legenda" : "Legenda (opcional)") : PLACEHOLDER[mode]} disabled={staged?.kind === "audio"} data-testid="conv-text" role="combobox" aria-expanded={qrOpen} aria-controls={qrOpen ? QR_LIST_ID : undefined} aria-autocomplete="list" aria-activedescendant={qrOpen && qrItems[qrActive] ? qrOptionId(qrItems[qrActive].id) : undefined} />
            </>)}
            {notice && !recording && <p className="cv-cost" data-tone={notice.tone} data-testid="chat-cost-notice" title="Estimativa antes do envio; o valor final é o que a Meta classificar.">{notice.text}</p>}
            <div className="cv-tools">
              {viaChat && !recording && (<>
                <input ref={fileIn} type="file" accept={FILE_ACCEPT} className="cv-sr" tabIndex={-1} onChange={(e) => pick(e.target.files)} data-testid="chat-file-input" aria-label="Anexar arquivo" />
                <button type="button" className="cv-ib" onClick={() => fileIn.current?.click()} aria-label="Anexar arquivo" title="Anexar imagem, vídeo, áudio ou documento (até 20 MB)" data-testid="chat-attach"><Paperclip size={18} aria-hidden /></button>
                {rec.supported && <button type="button" className="cv-ib" onClick={() => void rec.start()} aria-label="Gravar mensagem de voz" title="Gravar mensagem de voz" data-testid="chat-record"><Mic size={18} aria-hidden /></button>}
              </>)}
              {typing && <EmojiPicker onPick={addEmoji} />}
              {typing && mode !== "inbound" && <button type="button" className="cv-ib" onMouseDown={(e) => e.preventDefault()} onClick={() => { const el = ta.current; const a = el?.selectionStart ?? text.length; const b = el?.selectionEnd ?? text.length; const needsSpace = a > 0 && !/\s$/.test(text.slice(0, a)); const out = insertAt(text, a, b, needsSpace ? " /" : "/"); change(out.text); pendingCaret.current = out.caret; syncSlash(out.text, out.caret); }} aria-label="Respostas rápidas" title="Respostas rápidas (digite /)" data-testid="chat-quick-btn"><Zap size={18} aria-hidden /></button>}
              <span className="sp" />
              {!note && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><button type="button" className="cv-ib" aria-label="Mais ações" data-testid="conv-menu"><MoreHorizontal size={18} aria-hidden /></button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" side="top" className="w-72">
                    {viaChat && <DropdownMenuItem onSelect={() => void openManual()} data-testid="menu-wa-open"><span className="grid"><b className="font-semibold">Abrir WhatsApp com este texto</b><small className="text-muted-foreground">Alternativa manual; não confirma entrega.</small></span></DropdownMenuItem>}
                    {mode === "outbound" && <DropdownMenuItem onSelect={() => switchMode("inbound")} data-testid="mode-inbound"><span className="grid"><b className="font-semibold">Registrar resposta recebida</b><small className="text-muted-foreground">Anotação manual do que o contato respondeu.</small></span></DropdownMenuItem>}
                    {chatOn && manual && !windowOpen && mode === "outbound" && <DropdownMenuItem onSelect={() => setManual(false)} data-testid="menu-back-templates"><b className="font-semibold">Voltar aos modelos aprovados</b></DropdownMenuItem>}
                    {isManager && <DropdownMenuItem onSelect={() => onManageReplies?.()} data-testid="menu-quick-manage"><span className="grid"><b className="font-semibold inline-flex items-center gap-1.5"><Zap size={14} aria-hidden />Gerenciar respostas rápidas</b><small className="text-muted-foreground">Criar e editar textos prontos da equipe.</small></span></DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={!trimmed} onSelect={() => onSchedule(trimmed)} data-testid="conv-schedule"><span className="grid"><b className="font-semibold inline-flex items-center gap-1.5"><BellRing size={14} aria-hidden />Lembrete de envio</b><small className="text-muted-foreground">{trimmed ? "Cria uma tarefa para enviar depois." : "Escreva o texto para criar o lembrete."}</small></span></DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <button className="cv-send" disabled={working || recording || (!trimmed && !staged)} data-testid={viaChat ? (staged ? "chat-send-file" : "chat-send-text") : "conv-send"} type="submit">
                {viaChat ? <><Send size={17} aria-hidden />{sender.busy ? "Enviando…" : staged ? "Enviar arquivo" : "Enviar"}</>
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
