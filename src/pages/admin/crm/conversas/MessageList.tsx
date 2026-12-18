import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, ArrowDown, Copy, Lock, Reply } from "lucide-react";
import { type ConvMessage } from "./api";
import { TZ, startsGroup, tickOf } from "./lib";
import { TickIcon } from "./ConversationList";
import MediaView from "./MediaView";
import { isMediaMarker, type ChatMedia } from "./media";

/** Arquivos por mensagem + ações (tentar de novo, resposta pronta). */
export interface MediaCtx { byMsg: Map<string, ChatMedia[]>; onRetry: (m: ChatMedia) => void; onQuickReply: (t: string) => void; retryingId: string | null }

/** Resposta a uma mensagem específica (citação) e ações da mensagem. `lookup` devolve quem falou e o texto da original (ou nada, se ela não foi carregada). */
export interface QuoteCtx { canReply: boolean; onReply: (m: ConvMessage) => void; onCopy: (m: ConvMessage) => void; lookup: (id: string) => { who: string; text: string } | undefined; onJump: (id: string) => void }

const dayKey = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ });
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dayLabel = (iso: string) => {
  const k = dayKey(iso); if (k === dayKey(new Date().toISOString())) return "Hoje"; if (k === dayKey(new Date(Date.now() - 864e5).toISOString())) return "Ontem";
  const d = new Date(iso); const sameYear = d.toLocaleDateString("sv-SE", { timeZone: TZ, year: "numeric" }) === new Date().toLocaleDateString("sv-SE", { timeZone: TZ, year: "numeric" });
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }), timeZone: TZ });
};

const Message = ({ m, authorName, first, mine, media, quote }: { m: ConvMessage; authorName: string; first: boolean; mine: boolean; media?: MediaCtx; quote?: QuoteCtx }) => {
  const [acts, setActs] = useState(false);   // celular: toque na bolha mostra Responder/Copiar logo abaixo
  if (m.direction === "system") return <li className="cv-sys" data-testid="msg-system">{m.body} · {hhmm(m.created_at)}</li>;
  if (m.direction === "note") {
    return (
      <li className="cv-note" data-testid="msg-note" role="note" aria-label="Nota interna, visível só para a equipe">
        <div className="tag"><Lock aria-hidden />Nota interna · só a equipe vê</div>
        <p>{m.body}</p><small>{authorName} · {hhmm(m.created_at)}</small>
      </li>
    );
  }
  const files = media?.byMsg.get(m.id) ?? [];
  const out = m.direction === "outbound"; const tick = out ? tickOf(m.delivery, m.status) : null; const failed = tick === "failed";
  const tag = out
    ? (m.delivery === "whatsapp_opened" ? "WhatsApp aberto · sem confirmação de entrega" : m.delivery === "registered" ? "Registrada manualmente" : m.template_name ? `Modelo ${m.template_name}` : "")
    : (m.delivery === "registered" ? "Resposta registrada manualmente" : "");
  const orig = m.reply_to_id ? quote?.lookup(m.reply_to_id) : undefined;
  const canReplyHere = !!quote?.canReply && m.status !== "failed" && m.delivery !== "registered" && m.delivery !== "whatsapp_opened";   // só mensagens que passaram pelo WhatsApp têm identificador para citar
  return (
    <li className="contents" data-mid={m.id}>
      <div className="cv-m" data-testid={`msg-${m.direction}`} data-status={m.status ?? undefined} data-d={m.direction} data-first={first ? "1" : "0"} data-act={quote ? "1" : undefined} onClick={(e) => { if (!quote || (e.target as HTMLElement).closest("button, a, audio, video")) return; if (window.matchMedia?.("(max-width: 760px), (pointer: coarse)").matches) setActs((v) => !v); }} data-failed={failed ? "1" : "0"} style={{ display: "block" }}>
        {quote && (m.direction === "inbound" || m.direction === "outbound") && (
          <div className="cv-act" role="group" aria-label="Ações da mensagem">
            {canReplyHere && <button type="button" onClick={() => quote.onReply(m)} aria-label="Responder a esta mensagem" title="Responder" data-testid="msg-reply"><Reply size={15} aria-hidden /></button>}
            <button type="button" className="cv-act-copy" onClick={() => quote.onCopy(m)} aria-label="Copiar texto da mensagem" title="Copiar" data-testid="msg-copy"><Copy size={14} aria-hidden /></button>
          </div>
        )}
        {m.reply_to_id && (
          orig ? <button type="button" className="cv-quote" onClick={() => quote?.onJump(m.reply_to_id!)} data-testid="msg-quote" aria-label={`Ir para a mensagem citada de ${orig.who}`}><b>{orig.who}</b><span>{orig.text}</span></button>
               : <p className="cv-quote cv-quote-gone" data-testid="msg-quote-missing">Mensagem anterior</p>
        )}
        {files.map((f) => <MediaView key={f.id} m={f} onRetry={media!.onRetry} onQuickReply={media!.onQuickReply} retrying={media!.retryingId === f.id} />)}
        {(!files.length || !isMediaMarker(m.body)) && <p>{m.body}</p>}
        {tag && <p className="cv-tag">{tag}</p>}
        {failed && <p className="cv-failtxt" role="alert"><AlertCircle aria-hidden />Não enviada{m.error_message ? `: ${m.error_message}` : ""}</p>}
        <span className="cv-ft">{out && !mine && <span>{authorName.split(" ")[0]} · </span>}{hhmm(m.created_at)}{tick && tick !== "failed" && <span className={tick === "read" ? "rd" : undefined} style={{ display: "inline-flex" }}><TickIcon tick={tick} size={17} /></span>}{failed && <AlertCircle className="fl" aria-label="Não enviada" />}</span>
      </div>
      {quote && acts && (
        <div className="cv-actbar" data-d={m.direction} role="group" aria-label="Ações da mensagem">
          {canReplyHere && <button type="button" onClick={() => { setActs(false); quote.onReply(m); }} data-testid="msg-reply-m"><Reply size={15} aria-hidden />Responder</button>}
          <button type="button" onClick={() => { setActs(false); quote.onCopy(m); }} data-testid="msg-copy-m"><Copy size={14} aria-hidden />Copiar</button>
        </div>
      )}
    </li>
  );
};

/** Histórico da conversa: separadores de data, grupos por remetente, rolagem própria, “carregar anteriores”, botão de ir para o fim e aviso de mensagens novas enquanto a pessoa lê o passado. */
const MessageList = ({ conversationId, messages, loading, hasOlder, loadingOlder, onOlder, nameOf, myId, media, quote }: {
  conversationId: string; messages: ConvMessage[]; loading: boolean; hasOlder: boolean; loadingOlder: boolean; onOlder: () => void; nameOf: (uid: string | null) => string; myId: string | null; media?: MediaCtx; quote?: QuoteCtx;
}) => {
  const box = useRef<HTMLDivElement>(null); const stick = useRef(true); const anchor = useRef<number | null>(null);
  const prev = useRef<{ conv: string; first?: string; last?: string }>({ conv: "" });
  const [away, setAway] = useState(false); const [fresh, setFresh] = useState(0);
  const toEnd = (smooth = false) => { const el = box.current; if (!el) return; el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" }); stick.current = true; setAway(false); setFresh(0); };

  useLayoutEffect(() => {
    const el = box.current; if (!el) return; const first = messages[0]?.id; const last = messages[messages.length - 1]?.id; const p = prev.current;
    if (p.conv !== conversationId) { toEnd(); }                                                                         // conversa nova: começa no fim
    else if (anchor.current !== null && first !== p.first) { el.scrollTop = el.scrollHeight - anchor.current; anchor.current = null; }   // anteriores carregadas: mantém o ponto de leitura
    else if (last !== p.last) {
      if (stick.current) toEnd(); else setFresh((n) => n + messages.slice(messages.findIndex((x) => x.id === p.last) + 1).filter((x) => x.direction === "inbound").length);
    }
    prev.current = { conv: conversationId, first, last };
  }, [conversationId, messages]);
  // conteúdo que cresce depois (imagens, fontes) não deve soltar quem está acompanhando o fim
  useEffect(() => { const el = box.current; if (!el || typeof ResizeObserver === "undefined") return; const ro = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight; }); ro.observe(el); return () => ro.disconnect(); }, [conversationId]);

  /** Rola até a mensagem original e a destaca por um instante (só se ela estiver carregada). */
  const jump = (id: string) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-mid="${id}"] .cv-m`); if (!el) { quote?.onJump(id); return; }
    el.scrollIntoView({ block: "center", behavior: "smooth" }); el.setAttribute("data-flash", "1"); window.setTimeout(() => el.removeAttribute("data-flash"), 1600);
  };
  const onScroll = () => { const el = box.current; if (!el) return; const dist = el.scrollHeight - el.scrollTop - el.clientHeight; stick.current = dist < 80; setAway(dist > 240); if (dist < 80) setFresh(0); };
  const loadOlder = () => { anchor.current = box.current ? box.current.scrollHeight - box.current.scrollTop : null; onOlder(); };

  return (
    <div className="cv-msgsw">
      <div className="cv-msgs" ref={box} onScroll={onScroll} data-testid="conv-scroll">
        <ol data-testid="conv-messages" aria-live="polite" aria-label="Mensagens">
          {hasOlder && <li className="contents"><button className="cv-older" onClick={loadOlder} disabled={loadingOlder} data-testid="conv-older">{loadingOlder ? "Carregando…" : "Carregar mensagens anteriores"}</button></li>}
          {loading && <li className="cv-sys">Carregando mensagens…</li>}
          {messages.map((m, i, all) => (
            <Fragment key={m.id}>
              {(i === 0 || dayKey(all[i - 1].created_at) !== dayKey(m.created_at)) && <li className="contents"><span className="cv-day" data-testid="msg-date">{dayLabel(m.created_at)}</span></li>}
              <Message m={m} authorName={nameOf(m.author_user_id)} mine={m.author_user_id === myId} first={startsGroup(all[i - 1], m)} media={media} quote={quote ? { ...quote, onJump: jump } : undefined} />
            </Fragment>
          ))}
        </ol>
      </div>
      {(away || fresh > 0) && (
        <button className="cv-pill" onClick={() => toEnd(true)} data-testid="conv-to-end" aria-label={fresh > 0 ? `${fresh} nova${fresh > 1 ? "s" : ""} mensagem${fresh > 1 ? "ns" : ""}: ir para a última` : "Ir para a última mensagem"}>
          <ArrowDown size={16} aria-hidden />{fresh > 0 ? `${fresh} nova${fresh > 1 ? "s" : ""} mensagem${fresh > 1 ? "ns" : ""}` : "Última mensagem"}
        </button>
      )}
    </div>
  );
};
export default MessageList;
