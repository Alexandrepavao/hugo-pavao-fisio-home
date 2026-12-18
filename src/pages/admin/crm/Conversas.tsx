import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { errText } from "@/lib/ui";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CRM_MANAGER_ROLES } from "./crmNav";
import ConversationList, { type Scope } from "./conversas/ConversationList";
import ConversationThread from "./conversas/ConversationThread";
import LeadPanel from "./conversas/LeadPanel";
import { phoneOf, refreshConversations, useMediaQuery, type InboxCounts, type InboxItem } from "./conversas/api";
import NotifyMenu from "./conversas/NotifyMenu";
import { loadPrefs, savePrefs, titleWithCount, type NotifyPrefs } from "./conversas/notify";
import { useConversasRealtime, type Incoming } from "./conversas/useRealtime";

const PANEL_KEY = "hp-conv-panel-v3";
const PAGE = 40;

/** Aviso curto da central: erro fica até a pessoa fechar (ou 12 s); confirmação some sozinha em 4 s. O envio pelo HP Chat não gera aviso: o estado aparece na própria mensagem. */
const useFlash = () => {
  const [flash, setFlash] = useState<{ kind: "ok" | "err"; text: string; n: number } | null>(null); const n = useRef(0);
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash((f) => (f?.n === flash.n ? null : f)), flash.kind === "ok" ? 4000 : 12000); return () => clearTimeout(t); }, [flash]);
  const api = useMemo(() => ({ ok: (text: string) => setFlash({ kind: "ok", text, n: ++n.current }), err: (text: string) => setFlash({ kind: "err", text, n: ++n.current }), clear: () => setFlash(null) }), []);
  return [flash, api] as const;
};

/** Central de Conversas (CRM): lista à esquerda, conversa ao centro e ficha do contato à direita (recolhível), usando a altura toda da tela, sem banner e sem rolagem da página.
 *  Mensagens pelo HP Chat (WhatsApp oficial) quando a conta está ativa; “Abrir WhatsApp”, registro de resposta e lembrete de envio ficam no menu “⋯” do compositor.
 *  Abrir por link: ?pessoa=<id>[&oportunidade=<id>] cria/abre a conversa. */
const Conversas = () => {
  useRegisterPageMeta({ title: "Conversas", variant: "immersive" });
  const qc = useQueryClient(); const { user, hasRole } = useAuth(); const [sp, setSp] = useSearchParams(); const [flash, m] = useFlash();
  const [scope, setScope] = useState<Scope>("mine"); const [unreadOnly, setUnreadOnly] = useState(false); const [closed, setClosed] = useState(false); const [q, setQ] = useState(""); const [qd, setQd] = useState("");
  const selected = sp.get("c"); const wide = useMediaQuery("(min-width: 1280px)");
  const [panelOpen, setPanelOpen] = useState(() => { try { return localStorage.getItem(PANEL_KEY) !== "0"; } catch { return true; } });
  const [sheet, setSheet] = useState(false);
  const myId = user?.id ?? null; const isManager = hasRole(...CRM_MANAGER_ROLES);
  const opening = useRef<string | null>(null);
  // tempo real, avisos e som (preferências por usuário, neste navegador)
  const [prefs, setPrefs] = useState<NotifyPrefs>(() => loadPrefs(user?.id)); const [toasts, setToasts] = useState<Incoming[]>([]);
  useEffect(() => { setPrefs(loadPrefs(user?.id)); }, [user?.id]);
  const changePrefs = (p: NotifyPrefs) => { setPrefs(p); savePrefs(user?.id, p); };
  const live = useConversasRealtime({ myId: user?.id ?? null, selectedId: selected, prefs, onIncoming: (i) => {
    setToasts((t) => [i, ...t.filter((x) => x.key !== i.key)].slice(0, 3)); setTimeout(() => setToasts((t) => t.filter((x) => x.key !== i.key)), 10000);
  } });
  useEffect(() => { const t = setTimeout(() => setQd(q.trim()), 300); return () => clearTimeout(t); }, [q]);

  const inbox = useInfiniteQuery({
    queryKey: ["crm-inbox", scope, closed, unreadOnly, qd], initialPageParam: null as string | null, refetchInterval: 20000,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase.rpc("crm_conversations_inbox_v2", { p_scope: scope, p_status: closed ? "resolved" : null, p_search: qd || null, p_unread: unreadOnly, p_before: pageParam, p_limit: PAGE });
      if (error) throw error; return (data ?? []) as InboxItem[];
    },
    getNextPageParam: (last) => (last.length >= PAGE ? last[last.length - 1]?.sort_at ?? undefined : undefined),
  });
  const counts = useQuery({ queryKey: ["crm-counts"], refetchInterval: 30000, queryFn: async () => { const { data, error } = await supabase.rpc("crm_conversations_counts"); if (error) throw error; return data as InboxCounts; } });
  // número de não lidas na aba do navegador: "(3) Conversas"
  const unreadTotal = counts.data?.unread ?? 0;
  useEffect(() => { document.title = titleWithCount(document.title, unreadTotal); return () => { document.title = titleWithCount(document.title, 0); }; }, [unreadTotal]);
  const fetchMore = useCallback(() => { if (inbox.hasNextPage && !inbox.isFetchingNextPage) void inbox.fetchNextPage(); }, [inbox]);

  // link de outras telas: cria (ou reaproveita) a conversa da pessoa e abre
  useEffect(() => {
    const pessoa = sp.get("pessoa"); if (!pessoa || opening.current === pessoa) return; opening.current = pessoa;
    void (async () => {
      const { data, error } = await supabase.rpc("crm_conversation_open", { p_person: pessoa, p_opportunity: sp.get("oportunidade") || null, p_channel: "whatsapp" });
      const next = new URLSearchParams(sp); next.delete("pessoa"); next.delete("oportunidade");
      if (error) { m.err(`Não foi possível abrir a conversa: ${errText(error)}`); setSp(next, { replace: true }); return; }
      next.set("c", data as string); setSp(next, { replace: true }); refreshConversations(qc, data as string);
    })();
  }, [sp]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string | null) => { const next = new URLSearchParams(sp); if (id) next.set("c", id); else next.delete("c"); setSp(next); };
  const togglePanel = () => { if (wide) { const v = !panelOpen; setPanelOpen(v); try { localStorage.setItem(PANEL_KEY, v ? "1" : "0"); } catch { /* sem storage */ } } else setSheet((v) => !v); };
  const items = useMemo(() => inbox.data?.pages.flat() ?? [], [inbox.data]);
  const sel = selected ? items.find((c) => c.id === selected) : undefined;
  // a ficha precisa de pessoa/oportunidade; se a conversa aberta não está na lista filtrada, busca os dados dela
  const conv = useQuery({ queryKey: ["crm-conv-lite", selected], enabled: !!selected, queryFn: async () => {
    const { data, error } = await supabase.from("crm_conversations").select("id, person_id, opportunity_id, unit_id, person:people(full_name, person_contacts(type, normalized, is_primary))").eq("id", selected!).single(); if (error) throw error;
    return data as unknown as { id: string; person_id: string; opportunity_id: string | null; unit_id: string; person: { full_name: string; person_contacts: { type: string; normalized: string; is_primary: boolean }[] } | null };
  } });
  const contacts = conv.data?.person?.person_contacts;
  const phone = sel?.phone ?? phoneOf(contacts);
  const email = [...(contacts ?? [])].filter((c) => c.type === "email").sort((a, b) => Number(b.is_primary) - Number(a.is_primary))[0]?.normalized ?? null;
  const showPanel = !!selected && !!conv.data && wide && panelOpen;

  const panel = conv.data && selected ? (
    <LeadPanel personId={conv.data.person_id} opportunityId={conv.data.opportunity_id} name={conv.data.person?.full_name ?? "—"} phone={phone} email={email} unitId={conv.data.unit_id} conversationId={selected} myId={myId} isManager={isManager} onClose={wide ? togglePanel : undefined} />
  ) : null;

  return (
    <div className="cv" data-panel={showPanel ? "1" : "0"} data-sel={selected ? "1" : "0"} data-conv-open={selected ? "1" : "0"} data-testid="conversas" style={{ position: "relative" }}>
      {flash && (
        <div className="cv-flash" data-k={flash.kind} role={flash.kind === "err" ? "alert" : "status"} data-testid="conv-flash">
          <span>{flash.text}</span><button onClick={m.clear} aria-label="Fechar aviso">×</button>
        </div>
      )}
      {toasts.length > 0 && (
        <div className="cv-toasts" aria-live="polite" data-testid="conv-toasts">
          {toasts.map((t) => (
            <button key={t.key} className="cv-toast" data-testid="conv-toast" data-kind={t.kind} onClick={() => { select(t.conversationId); setToasts((x) => x.filter((y) => y.key !== t.key)); }}>
              <b>{t.kind === "assigned" ? "Conversa atribuída a você" : "Nova mensagem"} · {t.name}</b><span>{t.text}</span>
            </button>
          ))}
        </div>
      )}
      <ConversationList items={items} loading={inbox.isLoading} error={!!inbox.error} scope={scope} onScope={setScope} unreadOnly={unreadOnly} onUnreadOnly={setUnreadOnly} closed={closed} onClosed={setClosed}
        headExtra={<NotifyMenu prefs={prefs} onPrefs={changePrefs} live={live} />} q={q} onQ={setQ} selected={selected} onSelect={select} counts={counts.data} hasMore={!!inbox.hasNextPage} loadingMore={inbox.isFetchingNextPage} onMore={fetchMore} />
      {selected
        ? <ConversationThread key={selected} id={selected} myId={myId} isManager={isManager} onBack={() => select(null)} panelOpen={wide ? panelOpen : sheet} onTogglePanel={togglePanel} onMsg={m} />
        : <section className="cv-chat cv-welcome" aria-label="Nenhuma conversa aberta"><div><MessageCircle size={34} aria-hidden /><strong>Escolha uma conversa</strong><span>As mensagens e a ficha do contato aparecem aqui.</span></div></section>}
      {showPanel && panel}

      {!wide && (
        <Sheet open={sheet && !!panel} onOpenChange={setSheet}>
          <SheetContent side="right" className="w-full sm:max-w-md p-0 flex flex-col gap-0">
            <SheetHeader className="px-4 pt-4 pb-2 border-b border-border text-left"><SheetTitle>Ficha do contato</SheetTitle><SheetDescription>Dados administrativos e do nicho desta conversa.</SheetDescription></SheetHeader>
            <div className="cv flex-1 min-h-0 overflow-hidden" style={{ display: "flex", border: 0, borderRadius: 0 }}>{panel}</div>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
};

export default Conversas;
