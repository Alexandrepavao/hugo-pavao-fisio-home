import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BellRing, ChevronDown, Clock, MessageCircle, PanelRight, UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fmtDateTime } from "@/lib/format";

import { Badge, errText } from "@/lib/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { initials } from "../types";
import { STATUS_LABEL } from "../niches";
import { fetchChatState, fmtPhone, phoneOf, refreshConversations, useScheduledActions, useStaff, waLink, type ConvEvent, type ConvMessage, type ScheduledRow } from "./api";
import { getDraft, type DraftMode } from "./drafts";
import { windowInfo } from "./lib";
import Composer from "./Composer";
import MessageList, { type QuoteCtx } from "./MessageList";
import QuickRepliesDialog from "./QuickRepliesDialog";
import type { QuoteDraft } from "./Composer";
import { isMediaMarker, useConvMedia, type ChatMedia } from "./media";
import { callFn } from "../../marketing/mktApi";
import { STORAGE_ALERT, useStorageOverview } from "./storage";
import ScheduleDialog from "./ScheduleDialog";

interface ConvRow {
  id: string; person_id: string; opportunity_id: string | null; unit_id: string; channel: "whatsapp" | "phone" | "email"; status: "open" | "pending" | "resolved";
  person: { full_name: string; person_contacts: { type: string; normalized: string; is_primary: boolean }[] } | null;
  participants: { user_id: string; role: "owner" | "collaborator"; added_at: string }[];
}
const PAGE = 60;

/** Coluna central: cabeçalho compacto (contato, janela de 24 h, responsável), histórico, lembretes de envio e compositor. */
const ConversationThread = ({ id, myId, isManager, onBack, panelOpen, onTogglePanel, onMsg }: {
  id: string; myId: string | null; isManager: boolean; onBack: () => void; panelOpen: boolean; onTogglePanel: () => void; onMsg: { ok: (t: string) => void; err: (t: string) => void };
}) => {
  const qc = useQueryClient(); const staff = useStaff(); const sched = useScheduledActions(onMsg);
  const [team, setTeam] = useState(false); const [scheduleOpen, setScheduleOpen] = useState(false); const [scheduleText, setScheduleText] = useState("");
  const [reschedId, setReschedId] = useState<string | null>(null); const [reschedAt, setReschedAt] = useState(""); const [limit, setLimit] = useState(PAGE);
  const [now, setNow] = useState(() => Date.now());
  const [quote, setQuote] = useState<QuoteDraft | null>(null); const [qrOpen, setQrOpen] = useState(false);
  useEffect(() => { setQuote(null); }, [id]);
  const [prefill, setPrefill] = useState<{ text: string; n: number }>({ text: "", n: 0 }); const [retryingId, setRetryingId] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);

  const conv = useQuery({ queryKey: ["crm-conv", id], queryFn: async () => {
    const { data, error } = await supabase.from("crm_conversations").select("id, person_id, opportunity_id, unit_id, channel, status, person:people(full_name, person_contacts(type, normalized, is_primary)), participants:crm_conversation_participants(user_id, role, added_at)").eq("id", id).single();
    if (error) throw error; return data as unknown as ConvRow;
  } });
  // as mais recentes primeiro, em páginas; “carregar anteriores” aumenta o limite (a tela inverte para a ordem de leitura)
  const msgs = useQuery({ queryKey: ["crm-msgs", id, limit], refetchInterval: 8000, placeholderData: (prev) => prev, queryFn: async () => {
    const { data, error } = await supabase.from("crm_messages").select("id, direction, body, delivery, author_user_id, created_at, status, error_message, message_type, template_name, reply_to_id").eq("conversation_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit);
    if (error) throw error; return (data as ConvMessage[]).reverse();
  } });
  // HP Chat: o banco diz se esta conversa tem conta de WhatsApp oficial ativa e se ela já está liberada para quem está olhando; qualquer falha = fluxo manual de sempre
  const chat = useQuery({ queryKey: ["crm-chat-state", id], refetchInterval: 30000, retry: false, queryFn: () => fetchChatState(id) });
  const pending = useQuery({ queryKey: ["crm-conv-sched", id], refetchInterval: 30000, queryFn: async () => {
    const { data, error } = await supabase.from("crm_scheduled_messages").select("id, conversation_id, person_id, body, scheduled_for, status, assignee_user_id, sent_at, cancelled_at").eq("conversation_id", id).eq("status", "scheduled").order("scheduled_for");
    if (error) throw error; return data as unknown as ScheduledRow[];
  } });

  const events = useQuery({ queryKey: ["crm-conv-events", id], retry: false, queryFn: async () => {
    const { data, error } = await supabase.from("crm_conversation_events").select("id, kind, from_user, to_user, actor_user, note, created_at").eq("conversation_id", id).order("created_at", { ascending: false }).limit(60);
    if (error) throw error; return data as unknown as ConvEvent[];
  } });
  // arquivos da conversa (imagens, áudios, documentos): ligados à mensagem; o estado muda sozinho (baixando → pronto) pelo tempo real
  const files = useConvMedia(id); const storage = useStorageOverview(isManager);
  const mediaCtx = useMemo(() => {
    const byMsg = new Map<string, ChatMedia[]>(); for (const f of files.data ?? []) if (f.message_id) byMsg.set(f.message_id, [...(byMsg.get(f.message_id) ?? []), f]);
    return { byMsg, retryingId,
      onQuickReply: (t: string) => setPrefill((p) => ({ text: t, n: p.n + 1 })),
      onRetry: async (f: ChatMedia) => {
        setRetryingId(f.id);
        try { const r = await callFn<{ ok?: boolean; message?: string; done?: number }>("hp-chat", "media/retry", "POST", { media_id: f.id }); if (!r.ok || r.data.ok === false) onMsg.err(r.data.message ?? "Não foi possível tentar de novo agora."); }
        catch { onMsg.err("Não foi possível tentar de novo agora."); }
        setRetryingId(null); void qc.invalidateQueries({ queryKey: ["crm-conv-media", id] });
      } };
  }, [files.data, retryingId, id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const c = conv.data; const name = c?.person?.full_name ?? "—"; const phone = phoneOf(c?.person?.person_contacts);
  const nameOf = (uid: string | null) => (uid === myId ? "Você" : staff.data?.find((u) => u.user_id === uid)?.name ?? "Equipe");
  const mine = !!c?.participants.some((p) => p.user_id === myId);
  const canAct = mine || isManager;
  const unassigned = (c?.participants.length ?? 0) === 0;
  const reply: "ok" | "auto" | "blocked" = mine ? "ok" : unassigned ? "auto" : "blocked";
  const assumable = isManager || unassigned;   // gestor assume de quem estiver; atendente comum só assume conversa da fila
  const owner = c?.participants.find((p) => p.role === "owner"); const ownerName = owner ? nameOf(owner.user_id) : "Sem atendente";
  const list = msgs.data ?? []; const lastId = list[list.length - 1]?.id;
  const win = chat.data?.enabled ? windowInfo(chat.data.window_open, chat.data.window_expires_at, now) : null;

  // citação: quem foi citado e o que disse. As originais que não estão na página carregada são buscadas à parte (poucas, só os campos necessários)
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const missing = useMemo(() => [...new Set(list.filter((m) => m.reply_to_id && !byId.has(m.reply_to_id)).map((m) => m.reply_to_id!))].sort(), [list, byId]);
  const quoted = useQuery({ queryKey: ["crm-quoted", id, missing.join(",")], enabled: missing.length > 0, staleTime: 60_000, queryFn: async () => {
    const { data, error } = await supabase.from("crm_messages").select("id, direction, body, author_user_id, message_type, created_at").in("id", missing);
    if (error) throw error; return data as unknown as Pick<ConvMessage, "id" | "direction" | "body" | "author_user_id" | "message_type" | "created_at">[];
  } });
  const quoteOf = (m: Pick<ConvMessage, "direction" | "body" | "author_user_id" | "message_type">) => {
    const label = m.message_type === "image" ? "📷 Imagem" : m.message_type === "audio" ? "🎤 Áudio" : m.message_type === "video" ? "🎥 Vídeo" : m.message_type === "document" ? "📄 Documento" : m.message_type === "sticker" ? "Figurinha" : null;
    const text = label && (isMediaMarker(m.body) || !m.body.trim()) ? label : (label ? `${label} · ` : "") + m.body.replace(/\s+/g, " ").trim();
    return { who: m.direction === "inbound" ? (name.split(/\s+/)[0] || "Contato") : nameOf(m.author_user_id), text: text.length > 140 ? `${text.slice(0, 139)}…` : text };
  };
  const canQuote = !!chat.data?.enabled && !!chat.data?.window_open && !chat.data?.opted_out_at && (canAct || unassigned) && reply !== "blocked";
  const quoteCtx: QuoteCtx = {
    canReply: canQuote,
    lookup: (qid) => { const m = byId.get(qid) ?? quoted.data?.find((x) => x.id === qid); return m ? quoteOf(m) : undefined; },
    onReply: (m) => { setQuote({ id: m.id, ...quoteOf(m) }); window.setTimeout(() => document.getElementById("conv-text")?.focus({ preventScroll: true }), 0); },
    onCopy: (m) => { const t = m.body; (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(() => onMsg.ok("Mensagem copiada."), () => onMsg.err("Não foi possível copiar. Selecione o texto e use Ctrl+C.")); },
    onJump: () => onMsg.ok("A mensagem original está mais acima. Use “Carregar mensagens anteriores”."),
  };

  // marcar como lida quando a conversa está aberta e chega mensagem nova
  useEffect(() => { if (!c) return; void supabase.rpc("crm_conversation_mark_read", { p_conversation: id }).then(() => { void qc.invalidateQueries({ queryKey: ["crm-inbox"] }); void qc.invalidateQueries({ queryKey: ["crm-unread"] }); void qc.invalidateQueries({ queryKey: ["crm-counts"] }); }); }, [id, lastId, !!c]); // eslint-disable-line react-hooks/exhaustive-deps

  const call = async (fn: string, args: Record<string, unknown>, ok?: string) => {
    const { error } = await supabase.rpc(fn, args); if (error) { onMsg.err(errText(error)); return false; } if (ok) onMsg.ok(ok); refreshConversations(qc, id); return true;
  };
  /** Assumir a conversa. O banco confere se o responsável ainda é o que a tela mostrava: se mudou, nada é alterado e a tela é avisada. */
  const assume = async () => {
    const { data, error } = await supabase.rpc("crm_conversation_assume", { p_conversation: id, p_expected_owner: owner?.user_id ?? null });
    if (error) { onMsg.err(errText(error)); return; }
    const r = data as { ok: boolean; reason?: string; owner_name?: string | null };
    refreshConversations(qc, id);
    if (!r.ok) onMsg.err(r.owner_name ? `A conversa mudou: agora está com ${r.owner_name}. Atualizei a tela; assuma de novo se ainda for necessário.` : "A conversa mudou enquanto você olhava. Atualizei a tela.");
    else onMsg.ok("Você assumiu a conversa.");
  };
  /** Registro manual: WhatsApp aberto (wa.me, sem confirmação), resposta recebida ou nota interna. Devolve true quando gravou. */
  const post = async (mode: DraftMode, body: string) => {
    if (!c) return false;
    if (mode === "outbound") {
      if (c.channel === "whatsapp" && !phone) { onMsg.err("Esta pessoa não tem telefone cadastrado: não há para onde abrir o WhatsApp. Cadastre o telefone ou registre como nota."); return false; }
      if (c.channel === "whatsapp" && phone) window.open(waLink(phone, body), "_blank", "noopener,noreferrer");   // antes do await: evita bloqueio de pop-up
    }
    const { error } = await supabase.rpc("crm_conversation_post", { p_conversation: id, p_direction: mode, p_body: body, p_whatsapp_opened: mode === "outbound" && c.channel === "whatsapp" });
    if (error) { onMsg.err(mode === "outbound" && c.channel === "whatsapp" && phone ? `O WhatsApp foi aberto, mas o registro falhou: ${errText(error)}` : errText(error)); return false; }
    refreshConversations(qc, id);
    if (mode === "outbound") onMsg.ok("WhatsApp aberto e registrado na conversa (sem confirmação de envio).");
    return true;
  };

  const dueCount = useMemo(() => (pending.data ?? []).filter((s) => new Date(s.scheduled_for) <= new Date()).length, [pending.data]);

  if (conv.isLoading) return <section className="cv-chat grid place-items-center" style={{ color: "var(--cv-fg2)" }}>Carregando conversa…</section>;
  if (conv.error || !c) return <section className="cv-chat grid place-items-center p-6" role="alert" style={{ color: "var(--cv-bad)" }}>Conversa não encontrada ou sem acesso. <button className="underline ml-1" onClick={onBack}>Voltar</button></section>;

  return (
    <section aria-label={`Conversa com ${name}`} className="cv-chat">
      <header className="cv-head">
        <button className="cv-ib cv-back" onClick={onBack} aria-label="Voltar para a lista" data-testid="conv-back"><ArrowLeft size={20} aria-hidden /></button>
        <span aria-hidden className="cv-av">{initials(name)}</span>
        <div className="cv-who">
          <h2 data-testid="conv-title">{name}</h2>
          <p><MessageCircle size={15} aria-hidden />{fmtPhone(phone)}</p>
        </div>
        {win && <span className="cv-win" data-s={win.state} title={win.title} data-testid="conv-window"><i />{win.label}</span>}
        {!mine && assumable && <button className="cv-btn" data-testid="conv-assume" onClick={() => void assume()}><UserPlus size={16} aria-hidden />Assumir</button>}
        {!mine && !assumable && <button className="cv-btn" data-testid="conv-join" onClick={() => void call("crm_conversation_join", { p_conversation: id }, "Você entrou na conversa.")}><UserPlus size={16} aria-hidden />Entrar</button>}
        <button className="cv-resp" onClick={() => setTeam(true)} data-testid="conv-team" aria-label={`Atendimento da conversa: ${ownerName}${(c?.participants.length ?? 0) > 1 ? `, com mais ${c!.participants.length - 1} atendente(s)` : ""}. Abrir atendentes e estado`} title="Atendimento: atendentes, transferência e estado">
          <span className="cv-av" aria-hidden>{owner ? initials(ownerName) : "—"}</span><span className="n">{ownerName}</span>{(c?.participants.length ?? 0) > 1 && <span className="more" title="Atendentes na conversa" data-testid="conv-team-count">+{c!.participants.length - 1}</span>}<ChevronDown size={15} aria-hidden />
        </button>
        <button className="cv-ib" onClick={onTogglePanel} aria-pressed={panelOpen} aria-expanded={panelOpen} data-testid="conv-panel-toggle" aria-label={panelOpen ? `Ocultar a ficha de ${name}` : `Mostrar a ficha de ${name}`} title={panelOpen ? "Ocultar a ficha" : "Mostrar a ficha"}><PanelRight size={20} aria-hidden /></button>
      </header>
      {win && <div className="cv-winbar" data-s={win.state} data-testid="conv-window-bar"><i />{win.state === "closed" ? "Janela encerrada · só modelos aprovados" : win.state === "near" ? `Janela próxima do encerramento · ${win.rest} restantes` : `Janela aberta · ${win.rest} restantes`}</div>}

      {(pending.data?.length ?? 0) > 0 && (
        <div className="cv-sched" data-testid="conv-scheduled">
          <p className="font-semibold inline-flex items-center gap-1.5 m-0"><Clock size={14} aria-hidden />Lembretes de envio {dueCount > 0 && <Badge tone="warning">{dueCount} vencido{dueCount > 1 ? "s" : ""}</Badge>}</p>
          {(pending.data ?? []).map((s) => {
            const due = new Date(s.scheduled_for) <= new Date();
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-2" data-testid="conv-sched-item">
                <span className="min-w-0 flex-1 truncate" title={s.body}>“{s.body}”</span>
                <span style={{ color: due ? "var(--cv-bad)" : "var(--cv-fg2)", fontWeight: due ? 600 : 400, fontSize: ".8125rem" }}>{due ? "Vencido · " : ""}{fmtDateTime(s.scheduled_for)} · {nameOf(s.assignee_user_id)}</span>
                {canAct || s.assignee_user_id === myId ? (<>
                  <button className="cv-btn" data-testid="sched-send" onClick={() => void sched.sendNow(s, phone)}><MessageCircle size={14} aria-hidden />Abrir WhatsApp</button>
                  <button className="cv-btn ghost" onClick={() => { setReschedId(reschedId === s.id ? null : s.id); setReschedAt(""); }}>Remarcar</button>
                  <button className="cv-btn ghost" data-testid="sched-cancel" onClick={() => void sched.cancel(s)}>Cancelar</button>
                </>) : null}
                {reschedId === s.id && (
                  <span className="basis-full flex gap-2"><label htmlFor={`rs-${s.id}`} className="cv-sr">Novo horário</label><input id={`rs-${s.id}`} type="datetime-local" value={reschedAt} onChange={(e) => setReschedAt(e.target.value)} />
                    <button className="cv-btn ghost" disabled={!reschedAt} onClick={() => { void sched.reschedule(s, reschedAt).then(() => setReschedId(null)); }}>Salvar</button></span>
                )}
              </div>
            );
          })}
        </div>
      )}

      <MessageList conversationId={id} messages={list} loading={msgs.isLoading} hasOlder={list.length >= limit} loadingOlder={msgs.isFetching && msgs.isPlaceholderData} onOlder={() => setLimit((n) => n + PAGE)} nameOf={nameOf} myId={myId} media={mediaCtx} quote={quoteCtx} />

      {isManager && storage.data && storage.data.level !== "ok" && <p className="cv-storage-alert" role="alert" data-testid="conv-storage-alert" data-level={storage.data.level}>{STORAGE_ALERT[storage.data.level]} ({storage.data.percent}%)</p>}
      <Composer key={id} prefill={prefill} conversationId={id} personId={c.person_id} name={name} chat={chat.data} canAct={canAct || unassigned} reply={reply} ownerName={ownerName} assumable={assumable} onAssume={() => void assume()} onPost={post} onSchedule={(t) => { setScheduleText(t); setScheduleOpen(true); }}
        onJoin={() => void call("crm_conversation_join", { p_conversation: id }, "Você entrou na conversa.")}
        onSent={() => { setQuote(null); refreshConversations(qc, id); }} quote={quote} onClearQuote={() => setQuote(null)} agentName={staff.data?.find((u) => u.user_id === myId)?.name ?? ""} isManager={isManager} onManageReplies={() => setQrOpen(true)} onChanged={() => { void qc.invalidateQueries({ queryKey: ["crm-chat-state", id] }); void qc.invalidateQueries({ queryKey: ["crm-msgs", id] }); }} onMsg={onMsg} />

      {isManager && <QuickRepliesDialog open={qrOpen} onOpenChange={setQrOpen} onMsg={onMsg} />}
      <ScheduleDialog open={scheduleOpen} onOpenChange={setScheduleOpen} conversationId={id} personName={name} initialBody={scheduleText || getDraft(id, "outbound")} myId={myId} onDone={(t) => { onMsg.ok(t); }} />
      <TeamDialog open={team} onOpenChange={setTeam} events={events.data ?? []} conv={c} myId={myId} mine={mine} canAct={canAct} isManager={isManager} nameOf={nameOf} call={call} staff={staff.data ?? []} />
    </section>
  );
};

/** Multiatendimento: quem atende, adicionar atendente e transferir (responsável ou gestor). */
const TeamDialog = ({ open, onOpenChange, events, conv, myId, mine, canAct, isManager, nameOf, call, staff }: {
  open: boolean; onOpenChange: (o: boolean) => void; events: ConvEvent[]; conv: ConvRow; myId: string | null; mine: boolean; canAct: boolean; isManager: boolean; nameOf: (id: string | null) => string;
  call: (fn: string, args: Record<string, unknown>, ok?: string) => Promise<boolean>; staff: { user_id: string; name: string }[];
}) => {
  const [add, setAdd] = useState(""); const [to, setTo] = useState(""); const [keep, setKeep] = useState(true);
  const owner = conv.participants.find((p) => p.role === "owner"); const isOwner = owner?.user_id === myId;
  const inTeam = new Set(conv.participants.map((p) => p.user_id));
  const candidates = staff.filter((u) => !inTeam.has(u.user_id));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Atendimento da conversa</DialogTitle><DialogDescription>Mais de uma pessoa pode atender. O responsável é um só; colaboradores ajudam e respondem junto.</DialogDescription></DialogHeader>
        <ul className="grid gap-1.5" data-testid="team-list">
          {conv.participants.length === 0 && <li className="text-sm text-muted-foreground">Ninguém atende esta conversa (ela está na fila).</li>}
          {conv.participants.map((p) => <li key={p.user_id} className="flex items-center justify-between text-sm"><span>{nameOf(p.user_id)}</span><Badge tone={p.role === "owner" ? "gold" : "neutral"}>{p.role === "owner" ? "Responsável" : "Colaborador"}</Badge></li>)}
        </ul>
        {(isOwner || isManager) && conv.participants.length > 0 && <button className="hp-btn hp-btn-outline hp-btn-sm w-fit" data-testid="conv-release" onClick={() => void call("crm_conversation_release", { p_conversation: conv.id }, "Conversa devolvida para a fila.").then((ok) => { if (ok) onOpenChange(false); })}>Devolver para a fila</button>}
        {mine && <button className="hp-btn hp-btn-outline hp-btn-sm w-fit" data-testid="conv-leave" onClick={() => void call("crm_conversation_leave", { p_conversation: conv.id }, "Você saiu da conversa.").then((ok) => { if (ok) onOpenChange(false); })}>Sair da conversa</button>}
        {canAct && (
          <div className="grid gap-3 pt-2 border-t border-border">
            <div><label htmlFor="tm-status" className="block mb-1">Estado da conversa</label>
              <select id="tm-status" value={conv.status} onChange={(e) => void call("crm_conversation_set_status", { p_conversation: conv.id, p_status: e.target.value })}>{Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label htmlFor="tm-add" className="block mb-1">Adicionar atendente</label>
              <div className="flex gap-2"><select id="tm-add" value={add} onChange={(e) => setAdd(e.target.value)}><option value="">Escolha…</option>{candidates.map((u) => <option key={u.user_id} value={u.user_id}>{u.name}</option>)}</select>
                <button className="hp-btn hp-btn-outline" disabled={!add} onClick={() => void call("crm_conversation_add_participant", { p_conversation: conv.id, p_user: add }, "Atendente adicionado.").then(() => setAdd(""))}>Adicionar</button></div></div>
            {(isOwner || isManager) && (
              <div><label htmlFor="tm-to" className="block mb-1">Transferir a conversa para</label>
                <div className="flex gap-2"><select id="tm-to" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Escolha…</option>{staff.filter((u) => u.user_id !== owner?.user_id).map((u) => <option key={u.user_id} value={u.user_id}>{u.name}</option>)}</select>
                  <button className="hp-btn hp-btn-primary" disabled={!to} data-testid="team-transfer" onClick={() => void call("crm_conversation_transfer", { p_conversation: conv.id, p_to: to, p_keep: keep }, "Conversa transferida.").then((ok) => { if (ok) { setTo(""); onOpenChange(false); } })}>Transferir</button></div>
                <label className="flex items-center gap-2 pt-2 text-sm font-normal"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Continuar como colaborador</label>
                <p className="text-xs text-muted-foreground pt-1">A oportunidade e as mensagens agendadas pendentes passam para o novo responsável.</p></div>
            )}
          </div>
        )}
        <div className="grid gap-1.5 pt-2 border-t border-border">
          <h3 className="text-sm font-semibold m-0">Histórico de responsáveis</h3>
          {events.length === 0 ? <p className="text-xs text-muted-foreground m-0">Nenhuma mudança registrada ainda.</p> : (
            <ol className="grid gap-1 m-0 p-0 list-none max-h-48 overflow-y-auto" data-testid="conv-history">
              {events.map((ev) => <li key={ev.id} className="text-xs" data-testid="conv-history-item" data-kind={ev.kind}><b className="font-semibold">{EVENT_LABEL[ev.kind] ?? ev.kind}</b>{eventWho(ev, nameOf)} <span className="text-muted-foreground">· {fmtDateTime(ev.created_at)}{ev.note ? ` · ${ev.note}` : ""}</span></li>)}
            </ol>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

const EVENT_LABEL: Record<string, string> = { opened: "Conversa aberta", assumed: "Assumiu", auto_assumed: "Assumiu ao responder", joined: "Entrou", left: "Saiu", added: "Adicionou", transferred: "Transferiu", released: "Devolveu à fila", closed: "Encerrou", reopened: "Reabriu", status: "Mudou o estado" };
/** “Fulano → Beltrano” com quem agiu; nomes vêm da equipe já carregada (quem não está mais lá aparece como “Equipe”). */
const eventWho = (ev: ConvEvent, nameOf: (id: string | null) => string) => {
  const actor = ev.actor_user ? nameOf(ev.actor_user) : "Sistema";
  // só mostra "quem → quem" quando agrega algo além de quem agiu ("por Você: Você" seria repetição)
  const move = ev.from_user && ev.to_user ? `: ${nameOf(ev.from_user)} → ${nameOf(ev.to_user)}`
    : ev.to_user && ev.kind !== "opened" && ev.to_user !== ev.actor_user ? `: ${nameOf(ev.to_user)}`
    : ev.from_user && ev.kind !== "closed" && ev.from_user !== ev.actor_user ? `: ${nameOf(ev.from_user)}` : "";
  return ` por ${actor}${move}`;
};

export default ConversationThread;
