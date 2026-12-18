import { Area, Bar, BarChart, CartesianGrid, Cell, Legend, Line, ComposedChart, Tooltip, XAxis, YAxis } from "recharts";
import { Badge, KpiGrid, State, StatCard } from "@/lib/ui";
import { ChartCard, tooltipStyle } from "@/lib/IndicatorCharts";
import { useConsumption, type CostFilters } from "./api";
import { MICROS, WEEKDAY_LABEL, categoryLabel, deltaPct, fmtDay, fmtInt, fmtMoney, fmtPct } from "./format";

const NAVY = "hsl(var(--primary))"; const SLATE = "hsl(213 26% 62%)"; const GRID = "hsl(var(--chart-grid))"; const AMBER = "hsl(38 90% 55%)"; const GREEN = "hsl(150 35% 45%)";
const axis = { fontSize: 11, tickLine: false, axisLine: false, tickMargin: 8 } as const;
const reaisAxis = (v: number) => `R$ ${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(v)}`;

/** Consumo: como o gasto se distribui no tempo e entre categorias, sempre com os mesmos filtros do extrato. */
const Consumo = ({ filters, currency, onPickDay, periodLabel }: { filters: CostFilters; currency: string; onPickDay: (day: string) => void; periodLabel: string }) => {
  const q = useConsumption(filters); const d = q.data;
  if (!d) return <State loading={q.isLoading} error={q.error} />;
  const c = d.current; const k = d.kpi; const empty = c.total === 0;
  const vsPrevPeriod = deltaPct(c.micros, d.prev.total > 0 ? d.prev.micros : null);
  const vsPrevMonth = deltaPct(k.month.micros, k.prev_month_same_days.total > 0 ? k.prev_month_same_days.micros : null);
  const good = (x: ReturnType<typeof deltaPct>) => (x ? { ...x, good: x.dir === "down" ? true : x.dir === "up" ? false : undefined } : null);
  const daily = d.daily.map((x) => ({ ...x, label: fmtDay(x.day), valor: x.micros / MICROS }));
  const cum = d.month_cumulative.series.map((x) => ({ label: fmtDay(x.day), Acumulado: x.cumulative / MICROS, Ritmo: x.pace === null ? null : x.pace / MICROS }));
  const hours = d.by_hour.map((x) => ({ label: `${String(x.hour).padStart(2, "0")}h`, valor: x.micros / MICROS, n: x.n }));
  const wdays = d.by_weekday.map((x) => ({ label: WEEKDAY_LABEL[x.dow], valor: x.micros / MICROS, n: x.n }));
  const cats = d.by_category.map((x) => ({ ...x, label: categoryLabel(x.category), valor: x.micros / MICROS }));
  const cmp = [{ label: `Período anterior (${fmtDay(d.previous.from)}–${fmtDay(d.previous.to)})`, valor: d.prev.micros / MICROS }, { label: `Período atual (${fmtDay(d.period.from)}–${fmtDay(d.period.to)})`, valor: c.micros / MICROS }];
  const money = (v: number | null | undefined) => fmtMoney(v ?? null, currency);
  const pctDelivered = c.total - c.failed > 0 ? (c.delivered / (c.total - c.failed)) * 100 : null;
  const peak = Math.max(...hours.map((h) => h.valor), 0);
  const budgetOver = d.month_cumulative.budget_micros !== null && d.month_cumulative.series.length > 0 && d.month_cumulative.series[d.month_cumulative.series.length - 1].cumulative > d.month_cumulative.budget_micros;

  return (
    <div className="grid gap-6" data-testid="custos-consumo">
      <ul className="hp-kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(165px, 1fr))" }} data-testid="consumo-kpis">
        <StatCard level="hero" label="Hoje" value={money(k.today.micros)} basis={`${fmtInt(k.today.total)} mensagens`} />
        <StatCard level="summary" label="Ontem" value={money(k.yesterday.micros)} basis={`${fmtInt(k.yesterday.total)} mensagens`} />
        <StatCard level="summary" label="Últimos 7 dias" value={money(k.d7.micros)} basis={`${fmtInt(k.d7.total)} mensagens`} />
        <StatCard level="summary" label="Últimos 30 dias" value={money(k.d30.micros)} basis={`${fmtInt(k.d30.total)} mensagens`} />
        <StatCard level="summary" label="Este mês" value={money(k.month.micros)} delta={good(vsPrevMonth)} basis={vsPrevMonth ? "em relação aos mesmos dias do mês anterior" : "sem base no mês anterior"} />
        <StatCard level="summary" label="Mês anterior (fechado)" value={k.prev_month.total === 0 ? "sem registro" : money(k.prev_month.micros)} unavailable={k.prev_month.total === 0} basis={`${fmtInt(k.prev_month.total)} mensagens`} />
      </ul>

      <section aria-label={`Resumo do período — ${periodLabel}`} data-testid="consumo-periodo">
        <h3 className="text-[0.9375rem] font-bold mb-3">Período selecionado <span className="font-normal text-muted-foreground">· {periodLabel}</span></h3>
        <KpiGrid kind="compact">
          <StatCard level="compact" label="Gasto no período" value={money(c.micros)} delta={good(vsPrevPeriod)} basis={vsPrevPeriod ? "em relação ao período anterior de mesmo tamanho" : "sem base no período anterior"} />
          <StatCard level="compact" label="Média por dia" value={empty ? "sem dados" : money(d.average_per_day)} unavailable={empty} basis={`${d.period.days} ${d.period.days === 1 ? "dia" : "dias"} no período`} />
          <StatCard level="compact" label="Mensagens registradas" value={fmtInt(c.total)} basis={`${fmtInt(c.delivered)} entregues · ${fmtInt(c.read)} lidas · ${fmtInt(c.failed)} falharam`} />
          <StatCard level="compact" label="Gratuitas × tarifadas" value={`${fmtInt(c.free)} × ${fmtInt(c.charged)}`} basis={c.unknown > 0 ? `${fmtInt(c.unknown)} com custo desconhecido` : c.not_charged > 0 ? `${fmtInt(c.not_charged)} não cobradas` : "no período"} />
          <StatCard level="compact" label="Custo por mensagem tarifada" value={d.average_per_charged === null ? "sem dados" : money(d.average_per_charged)} unavailable={d.average_per_charged === null} basis={`${fmtInt(c.charged)} tarifadas`} />
          <StatCard level="compact" label="Custo por atendimento (conversa)" value={d.average_per_conversation === null ? "sem dados" : money(d.average_per_conversation)} unavailable={d.average_per_conversation === null} basis={`${fmtInt(c.conversations)} conversas`} />
          <StatCard level="compact" label="Custo por lead" value={d.average_per_lead === null ? "sem dados" : money(d.average_per_lead)} unavailable={d.average_per_lead === null} basis={`${fmtInt(c.leads)} pessoas`} />
          <StatCard level="compact" label="Por paciente convertido" value={d.average_per_patient === null ? "indisponível" : money(d.average_per_patient)} unavailable={d.average_per_patient === null}
            basis={c.patients > 0 ? `${fmtInt(c.patients)} pacientes` : "ninguém do período já virou paciente; a ligação vem do cadastro (person_kinds), sem atribuição inventada"} />
        </KpiGrid>
        {pctDelivered !== null && <p className="mt-2 text-xs text-muted-foreground">Entrega: {fmtPct(pctDelivered, 1)} das mensagens que saíram. “Entregue” é o que a Meta cobra; falhas não são cobradas.</p>}
      </section>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <ChartCard title="Evolução diária" hint="Clique em uma barra para ver as mensagens daquele dia" height={250} isEmpty={empty || daily.length === 0} empty="Nenhuma mensagem no período.">
            <BarChart data={daily} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="20%">
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={14} /><YAxis {...axis} tickFormatter={reaisAxis} width={70} />
              <Tooltip {...tooltipStyle} formatter={(v: number, _n: string, p: { payload?: { n: number } }) => [`${fmtMoney(v * MICROS, currency)} · ${fmtInt(p.payload?.n ?? 0)} msg`, "Gasto"]} labelFormatter={(l: string) => `Dia ${l}`} />
              <Bar dataKey="valor" fill={NAVY} radius={[6, 6, 0, 0]} cursor="pointer" onClick={(p: unknown) => onPickDay((p as { payload: { day: string } }).payload.day)} />
            </BarChart>
          </ChartCard>
        </div>
        <div className="lg:col-span-2">
          <ChartCard title="Acumulado do mês × ritmo do orçamento" hint={d.month_cumulative.budget_micros === null ? "Sem orçamento cadastrado" : `Mês ${d.month_cumulative.month} · a linha é o ritmo de gasto que fecha o mês no orçamento`} height={250}
            isEmpty={cum.length === 0} empty="Sem dados no mês." legend={[{ label: "Acumulado", color: NAVY }, { label: "Ritmo do orçamento", color: AMBER }]}>
            <ComposedChart data={cum} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={18} /><YAxis {...axis} tickFormatter={reaisAxis} width={70} />
              <Tooltip {...tooltipStyle} formatter={(v: number, n: string) => [fmtMoney(v * MICROS, currency), n]} />
              <Area type="monotone" dataKey="Acumulado" stroke={NAVY} fill={NAVY} fillOpacity={0.12} strokeWidth={2} />
              <Line type="monotone" dataKey="Ritmo" stroke={AMBER} strokeDasharray="5 4" dot={false} strokeWidth={2} connectNulls />
            </ComposedChart>
          </ChartCard>
          {budgetOver && <p className="mt-2 text-xs"><Badge tone="warning">acima do ritmo</Badge> <span className="text-muted-foreground">O gasto do mês já passou do orçamento; é só um aviso, nada é interrompido.</span></p>}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Por categoria da mensagem" hint="Categoria informada pela Meta; senão a prevista no envio" height={230} isEmpty={cats.length === 0} empty="Sem mensagens no período.">
          <BarChart data={cats} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
            <XAxis type="number" {...axis} tickFormatter={reaisAxis} /><YAxis type="category" dataKey="label" {...axis} width={120} />
            <Tooltip {...tooltipStyle} formatter={(v: number) => [fmtMoney(v * MICROS, currency), "Custo"]} />
            <Bar dataKey="valor" radius={[0, 6, 6, 0]} maxBarSize={24}>{cats.map((x, i) => <Cell key={x.category} fill={i === 0 ? NAVY : SLATE} />)}</Bar>
          </BarChart>
        </ChartCard>
        <ChartCard title="Gratuitas × tarifadas × desconhecidas por categoria" hint="Quantidade de mensagens" height={230} isEmpty={cats.length === 0} empty="Sem mensagens no período."
          legend={[{ label: "Gratuitas", color: GREEN }, { label: "Tarifadas", color: NAVY }, { label: "Desconhecidas", color: AMBER }]}>
          <BarChart data={cats.map((x) => ({ label: x.label, Gratuitas: x.free, Tarifadas: Math.max(x.n - x.free - x.unknown, 0), Desconhecidas: x.unknown }))} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
            <XAxis dataKey="label" {...axis} interval={0} tickFormatter={(v: string) => (v.length > 11 ? `${v.slice(0, 10)}…` : v)} /><YAxis {...axis} allowDecimals={false} />
            <Tooltip {...tooltipStyle} /><Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="Gratuitas" stackId="m" fill={GREEN} /><Bar dataKey="Tarifadas" stackId="m" fill={NAVY} /><Bar dataKey="Desconhecidas" stackId="m" fill={AMBER} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ChartCard title="Por hora do dia" hint="Horário de Brasília · quando o gasto acontece" height={220} isEmpty={empty} empty="Sem mensagens no período.">
            <BarChart data={hours} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="14%">
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" {...axis} interval={2} /><YAxis {...axis} tickFormatter={reaisAxis} width={70} />
              <Tooltip {...tooltipStyle} formatter={(v: number, _n: string, p: { payload?: { n: number } }) => [`${fmtMoney(v * MICROS, currency)} · ${fmtInt(p.payload?.n ?? 0)} msg`, "Gasto"]} />
              <Bar dataKey="valor" radius={[4, 4, 0, 0]}>{hours.map((h) => <Cell key={h.label} fill={h.valor === peak && peak > 0 ? NAVY : SLATE} />)}</Bar>
            </BarChart>
          </ChartCard>
        </div>
        <ChartCard title="Por dia da semana" hint="Soma do período" height={220} isEmpty={empty} empty="Sem mensagens no período.">
          <BarChart data={wdays} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="18%">
            <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
            <XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={reaisAxis} width={70} />
            <Tooltip {...tooltipStyle} formatter={(v: number) => [fmtMoney(v * MICROS, currency), "Gasto"]} />
            <Bar dataKey="valor" fill={SLATE} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartCard>
      </div>

      <ChartCard title="Comparação com o período anterior" hint="Mesmo número de dias, imediatamente antes" height={150} isEmpty={d.prev.total === 0 && empty} empty="Sem dados nos dois períodos.">
        <BarChart data={cmp} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
          <XAxis type="number" {...axis} tickFormatter={reaisAxis} /><YAxis type="category" dataKey="label" {...axis} width={190} />
          <Tooltip {...tooltipStyle} formatter={(v: number) => [fmtMoney(v * MICROS, currency), "Gasto"]} />
          <Bar dataKey="valor" radius={[0, 6, 6, 0]} maxBarSize={26}><Cell fill={SLATE} /><Cell fill={NAVY} /></Bar>
        </BarChart>
      </ChartCard>
    </div>
  );
};
export default Consumo;
