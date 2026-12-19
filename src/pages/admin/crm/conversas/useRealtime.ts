// HP Chat · Sprint 02.3 — tempo real da central de Conversas.
// A tela escuta mudanças de crm_messages, crm_conversations e crm_conversation_participants pelo Realtime do Supabase (que respeita o RLS: cada pessoa só recebe o que já pode ler).
// Em vez de montar mensagens a partir do evento, o evento só AVISA que algo mudou e a tela busca de novo (agrupando rajadas): assim nunca há mensagem duplicada ou fora de ordem.
// Se a conexão cair, o próprio cliente tenta reconectar; ao voltar, a tela busca tudo de novo para recuperar o que passou. As buscas periódicas antigas continuam como rede de segurança.
import { useEffect, useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { refreshConversations } from "./api";
import { desktopNotify, desktopPayload, playTone, previewForToast, relevanceOf, shouldNotify, type NotifyPrefs } from "./notify";

export type LiveStatus = "connecting" | "live" | "offline";
export interface Incoming { key: string; conversationId: string; name: string; text: string; kind: "message" | "assigned" }

const FLUSH_MS = 250;
const SEEN_MAX = 300;

/** Atualiza só o que depende do evento: lista, contadores e, se for a conversa aberta, mensagens/estado/histórico. */
export const flushChanges = (qc: QueryClient, ids: Set<string>, selected: string | null) => {
  void qc.invalidateQueries({ queryKey: ["crm-inbox"] }); void qc.invalidateQueries({ queryKey: ["crm-counts"] }); void qc.invalidateQueries({ queryKey: ["crm-unread"] });
  if (selected && ids.has(selected)) refreshConversations(qc, selected);
};

export const useConversasRealtime = ({ myId, selectedId, prefs, onIncoming }: { myId: string | null; selectedId: string | null; prefs: NotifyPrefs; onIncoming: (i: Incoming) => void }): LiveStatus => {
  const qc = useQueryClient(); const [status, setStatus] = useState<LiveStatus>("connecting");
  const sel = useRef(selectedId); const pr = useRef(prefs); const cb = useRef(onIncoming);
  sel.current = selectedId; pr.current = prefs; cb.current = onIncoming;

  useEffect(() => {
    if (!myId) return;
    const pending = new Set<string>(); let timer: ReturnType<typeof setTimeout> | null = null; const seen = new Set<string>(); let everLive = false; let dropped = false;
    const touch = (cid: string | undefined) => {
      if (!cid) return; pending.add(cid);
      if (!timer) timer = setTimeout(() => { timer = null; const ids = new Set(pending); pending.clear(); flushChanges(qc, ids, sel.current); }, FLUSH_MS);
    };
    const catchUp = () => refreshConversations(qc, sel.current);
    const remember = (k: string) => { if (seen.has(k)) return false; seen.add(k); if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string); return true; };
    const viewing = (cid: string) => sel.current === cid && typeof document !== "undefined" && !document.hidden;

    /** Aviso interno: só de conversa que a pessoa não está vendo e que lhe diz respeito (dela ou da fila, conforme a preferência). */
    const announce = async (cid: string, key: string, kind: Incoming["kind"], text: string) => {
      const { data } = await supabase.from("crm_conversations").select("id, person:people(full_name), participants:crm_conversation_participants(user_id)").eq("id", cid).maybeSingle();
      if (!data) return; const d = data as unknown as { person: { full_name: string } | null; participants: { user_id: string }[] };
      const rel = relevanceOf(d.participants.map((p) => p.user_id), myId);
      if (kind === "assigned" ? viewing(cid) || pr.current.scope === "off" : !shouldNotify(pr.current, rel, viewing(cid))) return;
      const name = d.person?.full_name ?? "Contato"; cb.current({ key, conversationId: cid, name, text, kind });
      if (pr.current.sound) playTone(pr.current);
      if (pr.current.desktop && typeof document !== "undefined" && document.hidden) desktopNotify(desktopPayload(kind, rel));   // só texto genérico fora do Hub (ver notify.ts)
    };

    const ch = supabase.channel(`hp-conversas-${myId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "crm_messages" }, (p) => {
        const row = (p.new ?? {}) as { id?: string; conversation_id?: string; direction?: string; body?: string };
        touch(row.conversation_id);
        if (p.eventType === "INSERT" && row.direction === "inbound" && row.id && row.conversation_id && remember(`m:${row.id}`)) void announce(row.conversation_id, `m:${row.id}`, "message", previewForToast(row.body));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_media" }, (p) => {   // arquivo baixado/enviado: atualiza a conversa aberta
        const row = (p.new ?? p.old ?? {}) as { conversation_id?: string }; touch(row.conversation_id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "crm_conversations" }, (p) => { touch(((p.new ?? p.old) as { id?: string }).id); })
      .on("postgres_changes", { event: "*", schema: "public", table: "crm_tasks" }, () => {   // tarefa criada/concluída em outro lugar: a seção Tarefas da ficha atualiza sem recarregar (migration 276 publica a tabela; o RLS decide quem recebe)
        void qc.invalidateQueries({ queryKey: ["opp-tasks"] }); void qc.invalidateQueries({ queryKey: ["attention-crm-tasks"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "crm_conversation_participants" }, (p) => {
        const row = (p.new ?? p.old ?? {}) as { conversation_id?: string; user_id?: string };
        touch(row.conversation_id);
        if (p.eventType === "INSERT" && row.user_id === myId && row.conversation_id && remember(`p:${row.conversation_id}:${Math.floor(Date.now() / 5000)}`)) void announce(row.conversation_id, `p:${row.conversation_id}:${Date.now()}`, "assigned", "Esta conversa agora é sua.");
      })
      .subscribe((s) => {
        if (s === "SUBSCRIBED") { setStatus("live"); if (everLive && dropped) catchUp(); everLive = true; dropped = false; }
        else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") { dropped = true; setStatus("offline"); }
      });

    // voltou a ter internet ou a aba voltou ao primeiro plano: confere tudo de novo (cobre notebook que dormiu e eventos perdidos)
    const onBack = () => { if (typeof document === "undefined" || !document.hidden) catchUp(); };
    window.addEventListener("online", onBack); document.addEventListener("visibilitychange", onBack);
    return () => { window.removeEventListener("online", onBack); document.removeEventListener("visibilitychange", onBack); if (timer) clearTimeout(timer); void supabase.removeChannel(ch); };
  }, [myId, qc]);

  return status;
};
