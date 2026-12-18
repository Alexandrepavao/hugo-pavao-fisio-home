import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SlidersHorizontal, X } from "lucide-react";
import { Badge, FilterBar, FilterField, PageHead, Tabs, inputCls } from "@/lib/ui";
import { PRESET_LABEL, fmtDay, periodFor, todaySP, type Preset } from "../custos/format";
import { useKpis, useOptions, type Filters, type Query, type RecKind } from "./api";
import type { TabCtx } from "./Contexto";
import { MODEL_LABEL, prevPeriod } from "./fmt";
import VisaoGeral from "./VisaoGeral";
import Funil from "./Funil";
import Hierarquia, { type Scope } from "./Hierarquia";
import Jornada from "./Jornada";
import { Agendamentos, Atendimento, Receita } from "./Quebra";
import Alertas from "./Alertas";
import Config from "./Config";
import Registros from "./Registros";

const TABS: [string, string][] = [["visao", "Visão geral"], ["funil", "Funil comercial"], ["campanhas", "Campanhas"], ["conjuntos", "Conjuntos"], ["anuncios", "Anúncios"], ["criativos", "Criativos"], ["jornada", "Jornada do paciente"], ["atendimento", "Atendimento"], ["agendamentos", "Agendamentos"], ["receita", "Receita e retorno"], ["alertas", "Alertas"], ["configuracoes", "Configurações"]];
const PRESETS: Preset[] = ["hoje", "7d", "30d", "mes", "mes_anterior"];
type Range = { kind: "preset"; preset: Preset } | { kind: "custom"; from: string; to: string };

/** Central de Inteligência Comercial (CRM). Só administradores. Todo número mostra fórmula, fonte e base; sem dado = "sem dados", nunca zero. */
const Inteligencia = () => {
  const [sp, setSp] = useSearchParams(); const tab = TABS.some(([k]) => k === sp.get("aba")) ? (sp.get("aba") as string) : "visao";
  const today = todaySP(); const [range, setRange] = useState<Range>({ kind: "preset", preset: "30d" }); const [compare, setCompare] = useState(true);
  const [model, setModel] = useState("last_paid_touch"); const [f, setF] = useState<Filters>({}); const [more, setMore] = useState(false);
  const [scope, setScope] = useState<Scope>({}); const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const [rec, setRec] = useState<{ kind: RecKind; extra?: Filters; title?: string } | null>(null);
  const opts = useOptions().data;
  const period = range.kind === "custom" && range.from && range.to && range.from <= range.to ? { from: range.from, to: range.to } : range.kind === "preset" ? periodFor(range.preset, today) : periodFor("30d", today);
  const badRange = range.kind === "custom" && !(range.from && range.to && range.from <= range.to);
  const q = useMemo<Query>(() => ({ ...period, model, filters: f }), [period.from, period.to, model, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const pp = compare ? prevPeriod(period.from, period.to) : null;
  const qPrev = useMemo<Query | null>(() => (pp ? { ...pp, model, filters: f } : null), [pp?.from, pp?.to, model, f]); // eslint-disable-line react-hooks/exhaustive-deps
  const needsKpis = ["visao", "funil", "atendimento", "agendamentos", "receita"].includes(tab);
  const k = useKpis(q, needsKpis); const kp = useKpis(qPrev ?? q, needsKpis && !!qPrev);
  const go = (t: string) => { const n = new URLSearchParams(sp); n.set("aba", t); setSp(n, { replace: true }); };
  const setFilter = (key: keyof Filters, v: string) => setF((o) => { const n = { ...o }; if (!v) delete n[key]; else if (key === "paid") n.paid = v === "1"; else (n as Record<string, unknown>)[key] = v; return n; });
  const nActive = Object.keys(f).length; const q2: Query = rec?.extra ? { ...q, filters: { ...q.filters, ...rec.extra } } : q;
  const ctx: TabCtx = { q, prev: qPrev, kpis: k.data, prevKpis: qPrev ? kp.data : undefined, loading: k.isLoading, error: k.error, currency: k.data?.currency ?? "BRL",
    openRecords: (kind, extra, title) => setRec({ kind, extra, title }), openJourney: (id, name) => { setRec(null); setPerson({ id, name }); go("jornada"); }, go };
  const adsetsOf = (opts?.adsets ?? []).filter((a) => !f.campaign_id || a.campaign_id === f.campaign_id); const adsOf = (opts?.ads ?? []).filter((a) => !f.adset_id || a.adset_id === f.adset_id);
  return (
    <div data-testid="biz-central">
      <PageHead eyebrow="CRM" title="Inteligência comercial" hint="Do anúncio ao contrato: origem, custo, atendimento, agendamento e receita em um só lugar. Cada número mostra a fórmula, a fonte e a base; sem dado aparece “sem dados”, nunca zero." />
      <FilterBar right={<><label className="text-xs text-muted-foreground flex items-center gap-1.5"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Comparar com o período anterior</label>
        <button type="button" className="hp-btn hp-btn-outline" onClick={() => setMore((v) => !v)} aria-expanded={more}><SlidersHorizontal size={14} aria-hidden /> Filtros{nActive ? ` (${nActive})` : ""}</button></>}>
        <FilterField label="Período" htmlFor="biz-per"><select id="biz-per" className={inputCls} value={range.kind === "preset" ? range.preset : "custom"} onChange={(e) => setRange(e.target.value === "custom" ? { kind: "custom", from: period.from, to: period.to } : { kind: "preset", preset: e.target.value as Preset })}>
          {PRESETS.map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}<option value="custom">Personalizado…</option></select></FilterField>
        {range.kind === "custom" && (<>
          <FilterField label="De" htmlFor="biz-de"><input id="biz-de" type="date" className={inputCls} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></FilterField>
          <FilterField label="Até" htmlFor="biz-ate"><input id="biz-ate" type="date" className={inputCls} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></FilterField></>)}
        <FilterField label="Modelo de atribuição" htmlFor="biz-mod"><select id="biz-mod" className={inputCls} value={model} onChange={(e) => setModel(e.target.value)}>{(opts?.models ?? Object.entries(MODEL_LABEL).map(([id, name]) => ({ id, name }))).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></FilterField>
      </FilterBar>
      {more && (
        <FilterBar>
          <FilterField label="Unidade" htmlFor="biz-un"><select id="biz-un" className={inputCls} value={f.unit ?? ""} onChange={(e) => setFilter("unit", e.target.value)}><option value="">Todas</option>{opts?.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></FilterField>
          <FilterField label="Canal" htmlFor="biz-ch"><select id="biz-ch" className={inputCls} value={f.channel ?? ""} onChange={(e) => setFilter("channel", e.target.value)}><option value="">Todos</option><option value="whatsapp">WhatsApp</option><option value="outros">Outros</option></select></FilterField>
          <FilterField label="Origem" htmlFor="biz-or"><select id="biz-or" className={inputCls} value={f.paid === undefined ? "" : f.paid ? "1" : "0"} onChange={(e) => setFilter("paid", e.target.value)}><option value="">Paga e orgânica</option><option value="1">Só paga</option><option value="0">Só orgânica / sem toque</option></select></FilterField>
          <FilterField label="Plataforma" htmlFor="biz-pl"><select id="biz-pl" className={inputCls} value={f.platform ?? ""} onChange={(e) => setFilter("platform", e.target.value)}><option value="">Todas</option>{opts?.platforms.map((p) => <option key={p} value={p}>{p}</option>)}</select></FilterField>
          <FilterField label="Campanha" htmlFor="biz-ca"><select id="biz-ca" className={inputCls} value={f.campaign_id ?? ""} onChange={(e) => { setFilter("campaign_id", e.target.value); setFilter("adset_id", ""); setFilter("ad_id", ""); }}><option value="">Todas</option>{opts?.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FilterField>
          <FilterField label="Conjunto" htmlFor="biz-co"><select id="biz-co" className={inputCls} value={f.adset_id ?? ""} onChange={(e) => { setFilter("adset_id", e.target.value); setFilter("ad_id", ""); }}><option value="">Todos</option>{adsetsOf.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FilterField>
          <FilterField label="Anúncio" htmlFor="biz-an"><select id="biz-an" className={inputCls} value={f.ad_id ?? ""} onChange={(e) => setFilter("ad_id", e.target.value)}><option value="">Todos</option>{adsOf.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FilterField>
          <FilterField label="Atendente" htmlFor="biz-at"><select id="biz-at" className={inputCls} value={f.owner ?? ""} onChange={(e) => setFilter("owner", e.target.value)}><option value="">Todos</option>{opts?.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></FilterField>
          <FilterField label="Produto / serviço" htmlFor="biz-pr"><select id="biz-pr" className={inputCls} value={f.product_id ?? ""} onChange={(e) => setFilter("product_id", e.target.value)}><option value="">Todos</option>{opts?.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></FilterField>
          <FilterField label="Tipo de paciente" htmlFor="biz-tp"><select id="biz-tp" className={inputCls} value={f.customer_type ?? ""} onChange={(e) => setFilter("customer_type", e.target.value)}><option value="">Todos</option><option value="novo">Novo</option><option value="retorno">Retorno</option></select></FilterField>
          <FilterField label="Origem informada" htmlFor="biz-so"><select id="biz-so" className={inputCls} value={f.source ?? ""} onChange={(e) => setFilter("source", e.target.value)}><option value="">Todas</option>{opts?.sources.map((s) => <option key={s} value={s}>{s}</option>)}</select></FilterField>
          {nActive > 0 && <button type="button" className="hp-btn hp-btn-outline" onClick={() => setF({})}><X size={14} aria-hidden /> Limpar filtros</button>}
        </FilterBar>)}
      <p className="text-xs text-muted-foreground mb-3 flex flex-wrap items-center gap-2" data-testid="biz-contexto">
        <span>Período: <b>{fmtDay(period.from, true)} a {fmtDay(period.to, true)}</b>{pp ? ` · comparado a ${fmtDay(pp.from, true)} a ${fmtDay(pp.to, true)}` : ""}</span>
        <Badge tone="info">{MODEL_LABEL[model] ?? model}</Badge>{k.data && <span>janela de {k.data.window_days} dias · fuso America/Sao_Paulo</span>}
        {badRange && <Badge tone="warning">Informe um período válido (data inicial até a final)</Badge>}
      </p>
      <Tabs tabs={TABS} value={tab} onChange={go} />
      <div role="tabpanel" aria-label={TABS.find(([k2]) => k2 === tab)?.[1]}>
        {tab === "visao" && <VisaoGeral {...ctx} />}
        {tab === "funil" && <Funil {...ctx} />}
        {tab === "campanhas" && <Hierarquia c={ctx} level="campaign" scope={scope} setScope={setScope} go={go} />}
        {tab === "conjuntos" && <Hierarquia c={ctx} level="adset" scope={scope} setScope={setScope} go={go} />}
        {tab === "anuncios" && <Hierarquia c={ctx} level="ad" scope={scope} setScope={setScope} go={go} />}
        {tab === "criativos" && <Hierarquia c={ctx} level="creative" scope={scope} setScope={setScope} go={go} />}
        {tab === "jornada" && <Jornada person={person} setPerson={setPerson} />}
        {tab === "atendimento" && <Atendimento {...ctx} />}
        {tab === "agendamentos" && <Agendamentos {...ctx} />}
        {tab === "receita" && <Receita {...ctx} />}
        {tab === "alertas" && <Alertas {...ctx} />}
        {tab === "configuracoes" && <Config />}
      </div>
      <Registros kind={rec?.kind ?? null} q={q2} title={rec?.title ? `${rec.title}` : undefined} onClose={() => setRec(null)} onJourney={ctx.openJourney} />
    </div>
  );
};
export default Inteligencia;
