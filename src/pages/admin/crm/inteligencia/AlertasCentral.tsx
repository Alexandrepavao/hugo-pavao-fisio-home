import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import { Badge, EmptyState, LevelSection, Msg, State, errText, inputCls, useMsg } from "@/lib/ui";
import { EVENT_LABEL, PRIORITY_LABEL, STATUS_LABEL, useAlertOccurrence, useAlertOccurrences, useMarkAlertsRead, useResolveAlert, useSyncAlerts, type BizOccurrence, type OccFilter } from "@/lib/bizAlertCenter";
import { useAlertRules } from "./api";

const dt = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const FILTERS: [OccFilter, string][] = [["abertas", "Abertas"], ["resolvidas", "Resolvidas"], ["encerradas", "Encerradas sozinhas"], ["todas", "Todas (histórico)"]];
const TONE = { alta: "danger", media: "warning", baixa: "neutral" } as const;

const Historico = ({ id }: { id: string }) => {
  const d = useAlertOccurrence(id);
  if (d.isLoading || d.error || !d.data) return <State loading={d.isLoading} error={d.error} />;
  return (
    <ol className="text-sm space-y-1 border-l border-border pl-3" data-testid="biz-occ-events" aria-label="Histórico da ocorrência">
      {d.data.events.map((e, i) => <li key={i}><span className="text-muted-foreground">{dt(e.at)}</span> · {EVENT_LABEL[e.kind]}{e.by ? ` (${e.by})` : ""}{e.note ? ` — ${e.note}` : ""}</li>)}
    </ol>
  );
};

const Cartao = ({ o, go, focus, onResolved }: { o: BizOccurrence; go: (t: string) => void; focus: boolean; onResolved: () => void }) => {
  const read = useMarkAlertsRead(); const resolve = useResolveAlert(); const [msg, m] = useMsg();
  const [evid, setEvid] = useState(focus); const [hist, setHist] = useState(false); const [res, setRes] = useState(false); const [note, setNote] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focus) ref.current?.scrollIntoView({ block: "center" }); }, [focus]);
  const unread = o.recipient && !o.read_at && o.status === "aberta";
  return (
    <article ref={ref} className={`hp-card p-4 space-y-3 min-w-0 ${focus ? "ring-2 ring-primary" : ""}`} data-testid="biz-occ" data-rule={o.rule} data-status={o.status} data-unread={unread ? "1" : "0"} aria-label={o.title}>
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold break-words min-w-0">{o.title}</h3>
        <Badge tone={TONE[o.priority]}>{PRIORITY_LABEL[o.priority]}</Badge>
        <Badge tone={o.status === "aberta" ? "warning" : o.status === "resolvida" ? "success" : "neutral"}>{STATUS_LABEL[o.status]}</Badge>
        {unread && <Badge tone="info">Não lida</Badge>}
        {o.entity?.name && <span className="min-w-0 max-w-full [&>*]:whitespace-normal [&>*]:break-all"><Badge>{o.entity.type === "ad" ? "Anúncio" : "Campanha"}: {o.entity.name}</Badge></span>}
      </header>
      <p className="text-xs text-muted-foreground">Aberta em {dt(o.first_seen_at)} · vista pela última vez em {dt(o.last_seen_at)} ({o.seen_count} {o.seen_count === 1 ? "avaliação" : "avaliações"})
        {o.status === "resolvida" && o.resolved_at ? ` · resolvida em ${dt(o.resolved_at)}${o.resolved_by ? ` por ${o.resolved_by}` : ""}` : ""}{o.status === "encerrada" && o.closed_at ? ` · encerrada em ${dt(o.closed_at)}` : ""}</p>
      {o.resolved_note && <p className="text-sm"><span className="font-medium">Observação: </span>{o.resolved_note}</p>}
      {evid && (
        <div data-testid="biz-occ-evidence">
          <p className="text-xs text-muted-foreground">Evidência{o.period ? ` · período ${o.period.from.split("-").reverse().join("/")} a ${o.period.to.split("-").reverse().join("/")}` : ""}</p>
          <ul className="list-disc pl-5 text-sm space-y-0.5">{o.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
          {o.action && <p className="text-sm mt-2"><span className="font-medium">Ação sugerida: </span>{o.action}</p>}
        </div>
      )}
      <Msg m={msg} />
      {hist && <Historico id={o.id} />}
      {res && o.status === "aberta" && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); resolve.mutate({ id: o.id, note }, { onSuccess: () => { setRes(false); onResolved(); }, onError: (er) => m.err(errText(er)) }); }}>
          <label className="block text-sm" htmlFor={`rs-${o.id}`}>Observação (opcional)</label>
          <textarea id={`rs-${o.id}`} className={`${inputCls} w-full`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="biz-occ-note" />
          <div className="flex gap-2"><button type="submit" className="hp-btn hp-btn-primary" disabled={resolve.isPending} data-testid="biz-occ-resolve-confirm">Confirmar resolução</button><button type="button" className="hp-btn hp-btn-outline" onClick={() => setRes(false)}>Cancelar</button></div>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="hp-btn hp-btn-secondary" onClick={() => setEvid((v) => !v)} aria-expanded={evid} data-testid="biz-occ-evidence-btn">{evid ? "Ocultar evidência" : "Consultar evidência"}</button>
        <button type="button" className="hp-btn hp-btn-secondary" onClick={() => go(o.tab)} data-testid="biz-occ-go">Ir ao indicador</button>
        <button type="button" className="hp-btn hp-btn-outline" onClick={() => setHist((v) => !v)} aria-expanded={hist} data-testid="biz-occ-history-btn">{hist ? "Ocultar histórico" : "Histórico"}</button>
        {unread && <button type="button" className="hp-btn hp-btn-outline" disabled={read.isPending} onClick={() => read.mutate([o.id])} data-testid="biz-occ-read">Marcar como lida</button>}
        {o.status === "aberta" && !res && <button type="button" className="hp-btn hp-btn-primary" onClick={() => setRes(true)} data-testid="biz-occ-resolve">Resolver</button>}
      </div>
    </article>
  );
};

/** Central de notificações dos alertas: abertas, resolvidas e histórico, com leitura, resolução, evidência e atalho para o indicador. */
const AlertasCentral = ({ go }: { go: (t: string) => void }) => {
  const [sp] = useSearchParams(); const focusId = sp.get("alerta");
  const [filter, setFilter] = useState<OccFilter>("abertas"); const [rule, setRule] = useState("");
  const list = useAlertOccurrences(filter, rule || null); const rules = useAlertRules(); const sync = useSyncAlerts(); const readAll = useMarkAlertsRead(); const [msg, m] = useMsg();
  const unread = (list.data?.items ?? []).filter((o) => o.recipient && !o.read_at && o.status === "aberta").length;
  return (
    <LevelSection level="attention" title="Central de notificações" hint="Cada situação vira uma única ocorrência: atualizar a página não cria alerta novo. Os avisos chegam ao sino do cabeçalho; nada é enviado por e-mail ou WhatsApp.">
      <div className="space-y-4" data-testid="biz-alert-center">
        <div className="flex flex-wrap items-end gap-3">
          <div role="group" aria-label="Situação das ocorrências" className="flex flex-wrap gap-1.5">
            {FILTERS.map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} data-testid={`biz-occ-filter-${k}`} className={`hp-btn ${filter === k ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
          <label className="text-sm flex flex-col gap-1" htmlFor="occ-rule">Regra
            <select id="occ-rule" className={inputCls} value={rule} onChange={(e) => setRule(e.target.value)}><option value="">Todas as regras</option>{(rules.data ?? []).map((r) => <option key={r.rule} value={r.rule}>{r.name}</option>)}</select>
          </label>
          <div className="flex flex-wrap gap-2 ml-auto">
            <button type="button" className="hp-btn hp-btn-outline" disabled={readAll.isPending || unread === 0} onClick={() => readAll.mutate(null)} data-testid="biz-occ-read-all"><CheckCheck size={14} aria-hidden /> Marcar todas como lidas</button>
            <button type="button" className="hp-btn hp-btn-secondary" disabled={sync.isPending} data-testid="biz-occ-sync"
              onClick={() => sync.mutate(undefined, { onSuccess: (r) => m.ok(`Regras reavaliadas: ${r.opened ?? 0} nova(s), ${r.updated ?? 0} atualizada(s), ${r.closed ?? 0} encerrada(s).`), onError: (e) => m.err(errText(e)) })}>
              <RefreshCw size={14} aria-hidden /> Reavaliar agora</button>
          </div>
        </div>
        <Msg m={msg} />
        {list.isLoading || list.error || !list.data ? <State loading={list.isLoading} error={list.error} />
          : list.data.items.length === 0
            ? <EmptyState title={filter === "abertas" ? "Nenhuma ocorrência aberta" : "Nenhuma ocorrência neste filtro"}>{filter === "abertas" ? "Quando uma regra disparar, ela aparece aqui e no sino do cabeçalho." : "Ajuste a situação ou a regra para ver outras ocorrências."}</EmptyState>
            : <>
                <p className="text-sm text-muted-foreground flex items-center gap-1.5"><Bell size={14} aria-hidden /> {list.data.total} ocorrência(s){unread ? ` · ${unread} não lida(s)` : ""}</p>
                <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">{list.data.items.map((o) => <Cartao key={o.id} o={o} go={go} focus={o.id === focusId} onResolved={() => m.ok("Alerta resolvido.")} />)}</div>
              </>}
      </div>
    </LevelSection>
  );
};
export default AlertasCentral;
