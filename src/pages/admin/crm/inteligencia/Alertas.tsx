import { AlertTriangle, CheckCircle2, Info, Sparkles } from "lucide-react";
import { Badge, EmptyState, LevelSection, State } from "@/lib/ui";
import { useAlertRules, useAlerts, type AlertSeverity, type BizAlert, type RuleState } from "./api";
import type { TabCtx } from "./Contexto";
import AlertasCentral from "./AlertasCentral";

const SEV: Record<AlertSeverity, { label: string; tone: "warning" | "success" | "info"; Icon: typeof Info }> = {
  atencao: { label: "Atenção", tone: "warning", Icon: AlertTriangle }, positivo: { label: "Boa notícia", tone: "success", Icon: Sparkles }, info: { label: "Para observar", tone: "info", Icon: Info },
};
const STATE: Record<RuleState, string> = { disparada: "Disparou", ok: "Sem alerta", amostra_insuficiente: "Amostra insuficiente", sem_dados: "Sem dados", desativada: "Desativada" };
const PRIO: Record<string, string> = { alta: "Prioridade alta", media: "Prioridade média", baixa: "Prioridade baixa" };
const RANK: Record<string, number> = { alta: 0, media: 1, baixa: 2 };
const dia = (iso: string) => iso.split("-").reverse().join("/"); // datas puras (AAAA-MM-DD): sem conversão de fuso
const per = (p: { from: string; to: string }) => `${dia(p.from)} a ${dia(p.to)}`;

const Cartao = ({ a, go }: { a: BizAlert; go: (t: string) => void }) => {
  const s = SEV[a.severity];
  return (
    <article className="hp-card p-4 space-y-3" data-testid="biz-alerta" data-rule={a.rule} aria-label={a.title}>
      <header className="flex flex-wrap items-center gap-2">
        <s.Icon className="h-4 w-4" aria-hidden />
        <h3 className="font-semibold">{a.title}</h3>
        <Badge tone={s.tone}>{s.label}</Badge>
        {a.priority && <Badge>{PRIO[a.priority]}</Badge>}
        {a.entity.name && <Badge>{a.entity.type === "ad" ? "Anúncio" : "Campanha"}: {a.entity.name}</Badge>}
      </header>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-muted-foreground">Indicador</dt><dd>{a.indicator}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Período</dt><dd>{per(a.period)}{a.comparison_period ? ` · comparado a ${per(a.comparison_period)}` : ""}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Amostra</dt><dd>{a.sample ?? "—"}{a.min_sample !== null ? ` (mínimo da regra: ${a.min_sample})` : ""}</dd></div>
      </dl>
      <div>
        <p className="text-xs text-muted-foreground">Evidência</p>
        <ul className="list-disc pl-5 text-sm space-y-0.5">{a.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
      </div>
      <p className="text-sm"><span className="font-medium">Ação sugerida: </span>{a.action}</p>
      <div className="flex flex-wrap gap-2">
        {a.entity.type === "campaign" && <button type="button" className="hp-btn hp-btn-secondary" onClick={() => go("campanhas")}>Ver em Campanhas</button>}
        {a.entity.type === "ad" && <button type="button" className="hp-btn hp-btn-secondary" onClick={() => go("anuncios")}>Ver em Anúncios</button>}
        {a.entity.type === "org" && <button type="button" className="hp-btn hp-btn-secondary" onClick={() => go("funil")}>Ver o funil</button>}
      </div>
    </article>
  );
};

const Alertas = (c: TabCtx) => {
  const r = useAlerts(c.q); const cat = useAlertRules();
  if (r.isLoading || r.error || !r.data) return <State loading={r.isLoading} error={r.error} />;
  const d = r.data;
  const lista = [...d.alerts].sort((a, b) => (RANK[a.priority ?? "media"] ?? 1) - (RANK[b.priority ?? "media"] ?? 1));            // a ordem é a prioridade configurada; empate mantém a ordem das regras
  return (
    <div className="space-y-6" data-testid="biz-alertas">
      <AlertasCentral go={c.go} />
      <p className="hp-card p-3 text-sm flex gap-2"><CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" aria-hidden /><span>{d.note} Regras sem amostra suficiente <strong>não disparam</strong> e aparecem abaixo como “amostra insuficiente”.</span></p>
      <LevelSection level="attention" title={`Análise do período: alertas e recomendações (${lista.length})`} hint={`Período ${per(d.period)} · comparação ${per(d.comparison_period)}.`}>
        {lista.length === 0
          ? <EmptyState title="Nenhum alerta neste período">Nenhuma regra disparou com amostra suficiente. Veja abaixo quais regras foram avaliadas.</EmptyState>
          : <div className="grid gap-4 lg:grid-cols-2">{lista.map((a, i) => <Cartao key={`${a.rule}-${a.entity.id ?? i}`} a={a} go={c.go} />)}</div>}
      </LevelSection>
      <LevelSection level="summary" title="Regras avaliadas" hint="Condição e amostra mínima de cada regra (os limites são da sua organização e podem ser ajustados em Configurações → Alertas). Nada aqui altera campanhas, orçamentos ou mensagens.">
        <ul className="grid gap-2 md:grid-cols-2" data-testid="biz-regras">
          {(cat.data ?? []).map((x) => {
            const st = d.rules[x.rule];
            return (
              <li key={x.rule} className="hp-card p-3 space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{x.name}</span>{st && <Badge tone={st.status === "disparada" ? "warning" : st.status === "ok" ? "success" : "neutral"}>{STATE[st.status]}</Badge>}</div>
                <p className="text-sm text-muted-foreground break-words">{x.when}</p>
                {st?.note && <p className="text-xs break-words">{st.note}</p>}
              </li>
            );
          })}
        </ul>
      </LevelSection>
    </div>
  );
};
export default Alertas;
