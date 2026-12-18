import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { X } from "lucide-react";
import { FilterBar, FilterField, PageHead, State, Tabs, Badge, inputCls } from "@/lib/ui";
import { useOverview } from "./api";
import { PRESET_LABEL, fmtDay, periodFor, todaySP, type Preset } from "./format";
import VisaoGeral from "./VisaoGeral";
import { AtendimentoTab, LeadsTab } from "./Detalhes";
import Tarifas from "./Tarifas";
import Orcamento from "./Orcamento";
import Conta from "./Conta";
import BudgetAlertBanner from "./BudgetAlertBanner";

const TABS: [string, string][] = [["visao", "Visão geral"], ["atendimento", "Atendentes e unidades"], ["leads", "Leads e conversas"], ["tarifas", "Tarifas"], ["orcamento", "Orçamento e avisos"], ["conta", "Conta de cobrança"]];
type Range = { kind: "preset"; preset: Preset } | { kind: "dia"; day: string };

/** Central de Custos e Consumo do HP Chat (CRM → HP Chat). Só administradores/gestores. Valores em reais, fuso America/Sao_Paulo;
 *  “estimado”, “classificado pela Meta”, “conciliado” e “faturado” são níveis separados (os dois últimos chegam na Sprint 02.7). */
const CentralCustos = () => {
  const [sp, setSp] = useSearchParams(); const tab = TABS.some(([k]) => k === sp.get("aba")) ? sp.get("aba")! : "visao";
  const [range, setRange] = useState<Range>({ kind: "preset", preset: "mes" }); const [unit, setUnit] = useState(""); const [user, setUser] = useState("");
  const today = todaySP();
  const period = useMemo(() => (range.kind === "dia" ? { from: range.day, to: range.day } : periodFor(range.preset, today)), [range, today]);
  const filters = useMemo(() => ({ ...period, unit: unit || undefined, user: user || undefined }), [period, unit, user]);
  const q = useOverview(filters); const d = q.data;
  const go = (t: string) => { const n = new URLSearchParams(sp); n.set("aba", t); setSp(n, { replace: true }); };
  const label = range.kind === "dia" ? `dia ${fmtDay(range.day, true)}` : PRESET_LABEL[range.preset].toLowerCase();
  const filtered = !!unit || !!user || range.kind === "dia";

  return (
    <div className="grid gap-5" data-testid="central-custos">
      <PageHead eyebrow="HP Chat" title="Central de Custos e Consumo" hint="Quanto o WhatsApp oficial custa, por quê, e se cabe no orçamento. Valores em reais; “estimado” e “classificado pela Meta” nunca se misturam." />
      <BudgetAlertBanner linkToCentral={false} />

      <FilterBar right={d ? <span className="text-xs text-muted-foreground" data-testid="custos-moeda">Moeda {d.billing?.currency ?? d.currency} · horário de {d.timezone.replace("America/", "").replace("_", " ")}{d.billing?.currency_source === "assumida" ? " · moeda a confirmar" : ""}</span> : undefined}>
        <FilterField label="Período" htmlFor="cc-periodo">
          <select id="cc-periodo" className={inputCls} value={range.kind === "preset" ? range.preset : "dia"} onChange={(e) => setRange(e.target.value === "dia" ? range : { kind: "preset", preset: e.target.value as Preset })} data-testid="custos-periodo">
            {(Object.keys(PRESET_LABEL) as Preset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
            {range.kind === "dia" && <option value="dia">Dia {fmtDay(range.day, true)}</option>}
          </select>
        </FilterField>
        <FilterField label="Unidade" htmlFor="cc-unidade">
          <select id="cc-unidade" className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value)} data-testid="custos-unidade"><option value="">Todas as unidades</option>{(d?.filters.units ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </FilterField>
        <FilterField label="Atendente" htmlFor="cc-atendente">
          <select id="cc-atendente" className={inputCls} value={user} onChange={(e) => setUser(e.target.value)} data-testid="custos-atendente"><option value="">Todos os atendentes</option>{(d?.filters.attendants ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </FilterField>
        {filtered && <button type="button" className="hp-btn hp-btn-outline self-end" onClick={() => { setUnit(""); setUser(""); setRange({ kind: "preset", preset: "mes" }); }} data-testid="custos-limpar"><X size={14} aria-hidden /> Limpar filtros</button>}
      </FilterBar>
      {filtered && <p className="text-xs text-muted-foreground -mt-2">O orçamento, o saldo e a projeção são sempre do mês inteiro da organização; os filtros valem para os gráficos, médias e tabelas. <Badge tone="info">filtro ativo</Badge></p>}

      <Tabs tabs={TABS} value={tab} onChange={go} />
      <State loading={q.isLoading} error={q.error} />
      {d && tab === "visao" && <VisaoGeral d={d} onPickDay={(day) => setRange({ kind: "dia", day })} onGo={go} periodLabel={label} />}
      {d && tab === "atendimento" && <AtendimentoTab filters={filters} currency={d.currency} onUnit={setUnit} onUser={setUser} />}
      {d && tab === "leads" && <LeadsTab filters={filters} currency={d.currency} />}
      {tab === "tarifas" && <Tarifas />}
      {tab === "orcamento" && <Orcamento />}
      {d && tab === "conta" && <Conta overview={d} />}
    </div>
  );
};
export default CentralCustos;
