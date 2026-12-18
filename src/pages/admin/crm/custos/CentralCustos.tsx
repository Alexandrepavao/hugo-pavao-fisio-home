import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SlidersHorizontal, X } from "lucide-react";
import { FilterBar, FilterField, PageHead, State, Tabs, Badge, inputCls } from "@/lib/ui";
import { useCostFilters, useOverview, type CostFilters } from "./api";
import { CATEGORY_FILTERS, CHARGE_FILTERS, PRESET_LABEL, STATUS_FILTERS, addDays, daysBetween, fmtDay, periodFor, todaySP, type Preset } from "./format";
import VisaoGeral from "./VisaoGeral";
import Consumo from "./Consumo";
import Mensagens from "./Mensagens";
import Conciliacao from "./Conciliacao";
import { AtendentesTab, LeadsTab, UnidadesTab } from "./Detalhes";
import Tarifas from "./Tarifas";
import Orcamento from "./Orcamento";
import Conta from "./Conta";
import BudgetAlertBanner from "./BudgetAlertBanner";

const TABS: [string, string][] = [["visao", "Visão geral"], ["consumo", "Consumo"], ["mensagens", "Mensagens"], ["atendentes", "Atendentes"], ["unidades", "Unidades"], ["tarifas", "Tarifas"], ["orcamentos", "Orçamentos"], ["conciliacao", "Conciliação"], ["configuracoes", "Configurações"]];
/** Endereços antigos (Sprint 02.6.1) continuam funcionando. */
const ALIAS: Record<string, string> = { atendimento: "atendentes", leads: "consumo", orcamento: "orcamentos", conta: "configuracoes" };
type Range = { kind: "preset"; preset: Preset } | { kind: "dia"; day: string } | { kind: "custom"; from: string; to: string };
const EXTRA_TABS = ["consumo", "mensagens"];
const NO_MORE = { account: "", category: "", charge: "", status: "", origin: "" };

/** Central de Custos e Consumo do HP Chat (CRM → HP Chat). Só administradores/gestores. Valores em reais, fuso America/Sao_Paulo;
 *  “estimado”, “classificado pela Meta”, “conciliado” e “faturado” são níveis separados. */
const CentralCustos = () => {
  const [sp, setSp] = useSearchParams(); const raw = sp.get("aba") ?? ""; const wanted = ALIAS[raw] ?? raw; const tab = TABS.some(([k]) => k === wanted) ? wanted : "visao";
  const [range, setRange] = useState<Range>({ kind: "preset", preset: "mes" }); const [unit, setUnit] = useState(""); const [user, setUser] = useState("");
  const [more, setMore] = useState(NO_MORE); const [moreOpen, setMoreOpen] = useState(false);
  const today = todaySP();
  const period = useMemo(() => (range.kind === "dia" ? { from: range.day, to: range.day } : range.kind === "custom" ? { from: range.from, to: range.to } : periodFor(range.preset, today)), [range, today]);
  const customErr = range.kind === "custom" && (!range.from || !range.to || range.from > range.to || daysBetween(range.from, range.to) > 399) ? "Informe um período válido (até 400 dias)." : "";
  const filters = useMemo(() => ({ ...(customErr ? periodFor("mes", today) : period), unit: unit || undefined, user: user || undefined }), [period, unit, user, customErr, today]);
  const fullFilters = useMemo<CostFilters>(() => ({ ...filters, ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, v || undefined])) }), [filters, more]);
  const q = useOverview(filters); const d = q.data; const lists = useCostFilters().data;
  const go = (t: string) => { const n = new URLSearchParams(sp); n.set("aba", t); setSp(n, { replace: true }); };
  const label = range.kind === "dia" ? `dia ${fmtDay(range.day, true)}` : range.kind === "custom" ? `${fmtDay(filters.from, true)} a ${fmtDay(filters.to, true)}` : PRESET_LABEL[range.preset].toLowerCase();
  const nMore = Object.values(more).filter(Boolean).length; const showMore = EXTRA_TABS.includes(tab);
  const filtered = !!unit || !!user || range.kind !== "preset" || range.preset !== "mes" || nMore > 0;
  const setMoreKey = (k: keyof typeof NO_MORE, v: string) => setMore((m) => ({ ...m, [k]: v }));
  const pickDay = (day: string) => { setRange({ kind: "dia", day }); if (tab === "consumo") go("mensagens"); };

  return (
    <div className="grid gap-5" data-testid="central-custos">
      <PageHead eyebrow="HP Chat" title="Central de Custos e Consumo" hint="Quanto o WhatsApp oficial custa, por quê, e se cabe no orçamento. Valores em reais; “estimado” e “classificado pela Meta” nunca se misturam." />
      <BudgetAlertBanner linkToCentral={false} />

      <FilterBar right={d ? <span className="text-xs text-muted-foreground" data-testid="custos-moeda">Moeda {d.billing?.currency ?? d.currency} · horário de {d.timezone.replace("America/", "").replace("_", " ")}{d.billing?.currency_source === "assumida" ? " · moeda a confirmar" : ""}</span> : undefined}>
        <FilterField label="Período" htmlFor="cc-periodo">
          <select id="cc-periodo" className={inputCls} value={range.kind === "preset" ? range.preset : range.kind} data-testid="custos-periodo"
            onChange={(e) => { const v = e.target.value; if (v === "custom") setRange({ kind: "custom", from: addDays(today, -13), to: today }); else if (v !== "dia") setRange({ kind: "preset", preset: v as Preset }); }}>
            {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
            <option value="custom">Período personalizado…</option>
            {range.kind === "dia" && <option value="dia">Dia {fmtDay(range.day, true)}</option>}
          </select>
        </FilterField>
        {range.kind === "custom" && (<>
          <FilterField label="De" htmlFor="cc-de"><input id="cc-de" type="date" className={inputCls} value={range.from} max={today} onChange={(e) => setRange({ ...range, from: e.target.value })} data-testid="custos-de" /></FilterField>
          <FilterField label="Até" htmlFor="cc-ate"><input id="cc-ate" type="date" className={inputCls} value={range.to} max={today} onChange={(e) => setRange({ ...range, to: e.target.value })} data-testid="custos-ate" /></FilterField>
        </>)}
        <FilterField label="Unidade" htmlFor="cc-unidade">
          <select id="cc-unidade" className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value)} data-testid="custos-unidade"><option value="">Todas as unidades</option>{(lists?.units ?? d?.filters.units ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </FilterField>
        <FilterField label="Atendente" htmlFor="cc-atendente">
          <select id="cc-atendente" className={inputCls} value={user} onChange={(e) => setUser(e.target.value)} data-testid="custos-atendente"><option value="">Todos os atendentes</option>{(lists?.attendants ?? d?.filters.attendants ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </FilterField>
        {showMore && <button type="button" className="hp-btn hp-btn-outline self-end" aria-expanded={moreOpen} aria-controls="cc-mais" onClick={() => setMoreOpen(!moreOpen)} data-testid="custos-mais"><SlidersHorizontal size={14} aria-hidden /> Mais filtros{nMore > 0 ? ` (${nMore})` : ""}</button>}
        {filtered && <button type="button" className="hp-btn hp-btn-outline self-end" onClick={() => { setUnit(""); setUser(""); setMore(NO_MORE); setRange({ kind: "preset", preset: "mes" }); }} data-testid="custos-limpar"><X size={14} aria-hidden /> Limpar filtros</button>}
      </FilterBar>
      {showMore && moreOpen && (
        <div id="cc-mais" className="hp-card p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="custos-mais-filtros">
          <FilterField label="Número de WhatsApp" htmlFor="cc-numero"><select id="cc-numero" className={inputCls} value={more.account} onChange={(e) => setMoreKey("account", e.target.value)} data-testid="custos-f-numero"><option value="">Todos</option>{(lists?.accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}{a.phone ? ` · ${a.phone}` : ""}</option>)}</select></FilterField>
          <FilterField label="Categoria" htmlFor="cc-cat"><select id="cc-cat" className={inputCls} value={more.category} onChange={(e) => setMoreKey("category", e.target.value)} data-testid="custos-f-categoria"><option value="">Todas</option>{CATEGORY_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
          <FilterField label="Tipo de cobrança" htmlFor="cc-cob"><select id="cc-cob" className={inputCls} value={more.charge} onChange={(e) => setMoreKey("charge", e.target.value)} data-testid="custos-f-cobranca"><option value="">Todos</option>{CHARGE_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
          <FilterField label="Estado da entrega" htmlFor="cc-est"><select id="cc-est" className={inputCls} value={more.status} onChange={(e) => setMoreKey("status", e.target.value)} data-testid="custos-f-entrega"><option value="">Todos</option>{STATUS_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
          <FilterField label="Origem do lead no CRM" htmlFor="cc-ori"><select id="cc-ori" className={inputCls} value={more.origin} onChange={(e) => setMoreKey("origin", e.target.value)} data-testid="custos-f-origem"><option value="">Todas</option><option value="__sem">Sem origem</option>{(lists?.origins ?? []).map((o) => <option key={o} value={o}>{o}</option>)}</select></FilterField>
        </div>
      )}
      {customErr && <p role="alert" className="text-xs text-destructive -mt-2" data-testid="custos-periodo-erro">{customErr}</p>}
      {filtered && <p className="text-xs text-muted-foreground -mt-2">O orçamento, o saldo e a projeção são sempre do mês inteiro da organização; os filtros valem para os gráficos, médias e tabelas. {nMore > 0 && "Os filtros extras valem para Consumo e Mensagens. "}<Badge tone="info">filtro ativo</Badge></p>}

      <Tabs tabs={TABS} value={tab} onChange={go} />
      <State loading={q.isLoading} error={q.error} />
      {d && tab === "visao" && <VisaoGeral d={d} onPickDay={(day) => setRange({ kind: "dia", day })} onGo={go} periodLabel={label} />}
      {d && tab === "consumo" && (
        <div className="grid gap-8">
          <Consumo filters={fullFilters} currency={d.currency} onPickDay={pickDay} periodLabel={label} />
          <LeadsTab filters={filters} currency={d.currency} />
        </div>
      )}
      {d && tab === "mensagens" && <Mensagens filters={fullFilters} currency={d.currency} />}
      {d && tab === "atendentes" && <AtendentesTab filters={filters} currency={d.currency} onUser={setUser} />}
      {d && tab === "unidades" && <UnidadesTab filters={filters} currency={d.currency} onUnit={setUnit} />}
      {tab === "tarifas" && <Tarifas />}
      {tab === "orcamentos" && <Orcamento />}
      {tab === "conciliacao" && <Conciliacao />}
      {d && tab === "configuracoes" && <Conta overview={d} />}
    </div>
  );
};
export default CentralCustos;
