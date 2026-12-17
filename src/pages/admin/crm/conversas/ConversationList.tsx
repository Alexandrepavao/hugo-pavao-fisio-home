import { useEffect, useRef, type ReactNode } from "react";
import { AlertCircle, Check, CheckCheck, Clock, Lock, Mic, Search } from "lucide-react";
import { initials } from "../types";
import { STATUS_LABEL } from "../niches";
import type { InboxCounts, InboxItem } from "./api";
import { previewOf, shortTime, TICK_LABEL, type Tick } from "./lib";

export type Scope = "mine" | "queue" | "all";
const SCOPES: [Scope, string][] = [["mine", "Minhas"], ["queue", "Fila"], ["all", "Todas"]];

export const TickIcon = ({ tick, size = 16 }: { tick: Exclude<Tick, null>; size?: number }) => {
  const p = { size, "aria-label": TICK_LABEL[tick], role: "img" } as const;
  switch (tick) {
    case "queued": return <Clock {...p} />;
    case "sent": return <Check {...p} />;
    case "delivered": return <CheckCheck {...p} />;
    case "read": return <CheckCheck {...p} style={{ color: "var(--cv-read)" }} />;
    case "failed": return <AlertCircle {...p} style={{ color: "var(--cv-bad)" }} />;
  }
};

/** Coluna da esquerda: busca, abas (Minhas · Fila · Todas), filtros e a lista com carregamento progressivo.
 *  Cada linha mostra só o essencial: foto/iniciais, nome, horário, prévia real da última mensagem (com o estado de entrega) e o contador de não lidas. */
const ConversationList = ({ items, loading, error, scope, onScope, unreadOnly, onUnreadOnly, closed, onClosed, q, onQ, selected, onSelect, counts, hasMore, loadingMore, onMore, headExtra }: {
  headExtra?: ReactNode; items: InboxItem[]; loading: boolean; error: boolean; scope: Scope; onScope: (s: Scope) => void; unreadOnly: boolean; onUnreadOnly: (v: boolean) => void; closed: boolean; onClosed: (v: boolean) => void;
  q: string; onQ: (s: string) => void; selected: string | null; onSelect: (id: string) => void; counts: InboxCounts | undefined; hasMore: boolean; loadingMore: boolean; onMore: () => void;
}) => {
  const sentinel = useRef<HTMLLIElement>(null);
  // carregamento progressivo: ao chegar perto do fim da lista, busca a página seguinte
  useEffect(() => {
    const el = sentinel.current; if (!el || !hasMore || loadingMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) onMore(); }, { rootMargin: "120px" }); io.observe(el); return () => io.disconnect();
  }, [hasMore, loadingMore, onMore, items.length]);
  const count = (s: Scope) => (s === "mine" ? counts?.mine : s === "queue" ? counts?.queue : undefined);

  return (
    <section aria-label="Lista de conversas" className="cv-list">
      <div className="cv-list-head">
        <div className="cv-lh-top"><h2>Conversas</h2>{headExtra}</div>
        <div className="cv-search">
          <Search size={17} aria-hidden />
          <label htmlFor="conv-q" className="cv-sr">Buscar por nome ou telefone</label>
          <input id="conv-q" type="search" placeholder="Buscar por nome ou telefone" value={q} onChange={(e) => onQ(e.target.value)} autoComplete="off" data-testid="conv-search" />
        </div>
        <div role="tablist" aria-label="Escopo das conversas" className="cv-seg">
          {SCOPES.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={scope === k} data-testid={`conv-scope-${k}`} onClick={() => onScope(k)}>{l}{!!count(k) && <i>{count(k)}</i>}</button>
          ))}
        </div>
        <div className="cv-chips">
          <button aria-pressed={unreadOnly} onClick={() => onUnreadOnly(!unreadOnly)} data-testid="conv-filter-unread">Não lidas{counts?.unread ? ` · ${counts.unread}` : ""}</button>
          <button aria-pressed={closed} onClick={() => onClosed(!closed)} data-testid="conv-filter-closed">Encerradas</button>
        </div>
      </div>
      <ul className="cv-items" data-testid="conv-list">
        {loading && <li className="cv-empty">Carregando conversas…</li>}
        {error && <li className="cv-empty" role="alert" style={{ color: "var(--cv-bad)" }}>Não foi possível carregar as conversas.</li>}
        {!loading && !error && items.length === 0 && (
          <li className="cv-empty">
            {q ? "Nenhuma conversa encontrada para essa busca." : closed ? "Nenhuma conversa encerrada." : unreadOnly ? "Nenhuma conversa não lida." : scope === "mine" ? "Você não está em nenhuma conversa." : scope === "queue" ? "Nenhuma conversa aguardando atendente." : "Nenhuma conversa ainda."}
          </li>
        )}
        {items.map((c, i) => {
          const owner = c.participants.find((p) => p.role === "owner"); const pv = previewOf(c); const n = c.unread_count ?? 0;
          const sub = scope === "mine" && !q ? "" : [owner ? owner.name : "Sem atendente", c.status !== "open" ? STATUS_LABEL[c.status] : ""].filter(Boolean).join(" · ");
          return (
            <li key={c.id} ref={i === items.length - 4 ? sentinel : undefined}>
              <button className="cv-item" onClick={() => onSelect(c.id)} aria-current={selected === c.id ? "true" : undefined} data-testid="conv-item" data-unread={c.unread ? "1" : "0"}>
                <span aria-hidden className="cv-av">{initials(c.full_name)}</span>
                <span className="min-w-0">
                  <span className="cv-l1"><b>{c.full_name}</b><time dateTime={c.last_message_at ?? undefined}>{shortTime(c.last_message_at)}</time></span>
                  <span className="cv-l2">
                    <span className="cv-pv">
                      {pv.tick && <TickIcon tick={pv.tick} />}
                      {pv.media === "audio" && <Mic aria-hidden />}
                      {c.last_message_direction === "note" && <Lock aria-hidden />}
                      <span>{pv.prefix}{pv.text}</span>
                    </span>
                    {c.unread && (n > 0 ? <span className="cv-cnt" aria-label={`${n} não lida${n > 1 ? "s" : ""}`}>{n > 99 ? "99+" : n}</span> : <span className="cv-cnt" aria-label="Não lida" style={{ minWidth: ".625rem", height: ".625rem", padding: 0 }} />)}
                  </span>
                  {sub && <span className="cv-sub block">{sub}</span>}
                </span>
              </button>
            </li>
          );
        })}
        {hasMore && !loading && <li className="cv-more"><button onClick={onMore} disabled={loadingMore} data-testid="conv-more">{loadingMore ? "Carregando conversas anteriores…" : "Carregar conversas anteriores"}</button></li>}
      </ul>
    </section>
  );
};
export default ConversationList;
