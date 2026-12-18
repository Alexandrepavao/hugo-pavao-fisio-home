import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CircleDollarSign, Gift, TrendingUp } from "lucide-react";
import { Badge, KpiGrid, StatCard } from "@/lib/ui";
import { ChartCard, tooltipStyle } from "@/lib/IndicatorCharts";
import { useReconOverview, type Overview } from "./api";
import { LEVEL_INFO, MICROS, budgetState, categoryLabel, deltaPct, fmtDay, fmtInt, fmtMoney, fmtMonth, fmtPct, freeTierText, projectionText } from "./format";

const NAVY = "hsl(var(--primary))"; const SLATE = "hsl(213 26% 62%)"; const GRID = "hsl(var(--chart-grid))";
const axis = { fontSize: 11, tickLine: false, axisLine: false, tickMargin: 8 } as const;
const reaisAxis = (v: number) => `R$ ${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(v)}`;
const BAR_TONE = { ok: "hsl(var(--primary))", attention: "hsl(213 60% 45%)", warning: "hsl(38 90% 48%)", danger: "hsl(0 70% 45%)" } as const;

/** Faixa do orçamento do mês: barra com marcas em 50/75/90/100 %. Ao passar de 100 % só avisa — o atendimento nunca é interrompido. */
const BudgetBand = ({ d, onGo }: { d: Overview; onGo: (tab: string) => void }) => {
  const b = d.budget; if (!b) return null;
  const st = budgetState(b.percent); const pct = Math.min(b.percent, 100); const proj = projectionText(d.projection, d.currency);
  const left = b.balance_micros;
  return (
    <section className="hp-card p-5" aria-label="Orçamento do mês" data-testid="custos-budget" data-tone={st.tone}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Orçamento de {new Date().toLocaleDateString("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" })}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2"><span className="text-[1.75rem] font-extrabold tabular" data-testid="custos-spent">{fmtMoney(b.spent_micros, d.currency)}</span><span className="text-sm text-muted-foreground">de {fmtMoney(b.amount_micros, d.currency)} · {fmtPct(b.percent, 1)}</span></p>
        </div>
        <div className="flex flex-wrap items-center gap-2"><Badge tone={st.tone === "ok" ? "success" : st.tone === "attention" ? "info" : st.tone === "warning" ? "warning" : "danger"}>{st.label}</Badge>
          <button type="button" className="hp-btn hp-btn-outline" onClick={() => onGo("orcamentos")}>Ajustar orçamento</button></div>
      </div>
      <div className="relative mt-4 h-3 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Orçamento consumido">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: BAR_TONE[st.tone] }} />
        {[50, 75, 90].map((m) => <span key={m} aria-hidden className="absolute top-0 h-full w-px bg-background/80" style={{ left: `${m}%` }} />)}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground tabular" aria-hidden><span>0</span><span style={{ marginLeft: "40%" }}>50%</span><span>75%</span><span>90%</span><span>100%</span></div>
      <dl className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
        <div><dt className="text-muted-foreground">Saldo do mês</dt><dd className="font-bold tabular" data-testid="custos-balance">{left >= 0 ? fmtMoney(left, d.currency) : `− ${fmtMoney(-left, d.currency)} acima`}</dd></div>
        <div><dt className="text-muted-foreground">Projeção do fim do mês</dt><dd className="font-bold tabular" data-testid="custos-projection">{proj.main}{proj.range && <span className="block text-xs font-normal text-muted-foreground">{proj.range}</span>}</dd></div>
        <div><dt className="text-muted-foreground">Próximo aviso</dt><dd className="font-bold">{st.next ? `em ${st.next}%` : "todos os avisos já foram dados"}</dd></div>
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{proj.note} Ao chegar a 100 % o HP Chat <b>apenas avisa</b>: nenhum atendimento é interrompido.</p>
    </section>
  );
};

const money = (v: number | null | undefined, cur: string) => fmtMoney(v ?? null, cur);

const VisaoGeral = ({ d, onPickDay, onGo, periodLabel }: { d: Overview; onPickDay: (day: string) => void; onGo: (tab: string) => void; periodLabel: string }) => {
  const recon = useReconOverview().data ?? [];                                       // o mais recente primeiro: mostra o último mês com dado da Meta / com fatura importada
  const k = d.kpi; const cur = d.currency; const t = d.period_totals;
  const vsPrev = deltaPct(k.month.micros, k.prev_month_same_days.micros);
  const free = d.free_tier[0]; const unknownN = d.by_level.desconhecido.n;
  const daily = d.daily.map((x) => ({ ...x, label: fmtDay(x.day), Classificado: x.classificado / MICROS, Estimado: x.estimado / MICROS }));
  const cats = d.by_category.map((c) => ({ ...c, label: categoryLabel(c.category), valor: c.micros / MICROS }));
  const catMax = Math.max(...cats.map((c) => c.valor), 0);
  const noData = d.period_totals.total === 0;

  return (
    <div className="grid gap-6" data-testid="custos-visao">
      {d.issues > 0 && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border p-3 text-sm" style={{ borderColor: "hsl(var(--warning) / .5)", background: "hsl(var(--warning-soft))" }} data-testid="custos-issues">
          <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0" />
          <span><b>{d.issues} {d.issues === 1 ? "ocorrência" : "ocorrências"} na contabilização nos últimos 30 dias.</b> O envio e o atendimento não foram afetados; as mensagens envolvidas aparecem como “custo desconhecido”, nunca como zero.</span>
        </div>
      )}

      <BudgetBand d={d} onGo={onGo} />

      <ul className="hp-kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }} data-testid="custos-kpis">
        <StatCard level="hero" icon={CircleDollarSign} label="Hoje" value={money(k.today.micros, cur)} period={fmtDay(d.today, true)} basis={`${fmtInt(k.today.total)} mensagens`} caveat="Estimativa do dia até agora" />
        <StatCard level="summary" label="Ontem" value={money(k.yesterday.micros, cur)} basis={`${fmtInt(k.yesterday.total)} mensagens`} />
        <StatCard level="summary" icon={TrendingUp} label="Este mês" value={money(k.month.micros, cur)} delta={vsPrev ? { ...vsPrev, good: vsPrev.dir === "down" ? true : vsPrev.dir === "up" ? false : undefined } : null}
          basis={vsPrev ? "em relação aos mesmos dias do mês anterior" : "sem base no mês anterior para comparar"} />
        <StatCard level="summary" label="Mês anterior (fechado)" value={k.prev_month.total === 0 ? "sem registro" : money(k.prev_month.micros, cur)} unavailable={k.prev_month.total === 0} basis={k.prev_month.total === 0 ? "ainda não havia custos registrados" : `${fmtInt(k.prev_month.total)} mensagens`} />
        <StatCard level="summary" icon={Gift} label="Franquia gratuita do mês" value={free ? `${fmtInt(free.used)}/${fmtInt(free.limit)}` : "—"} basis={free ? `${free.label ?? ""} · ${freeTierText(free.used, free.limit)}`.replace(/^ · /, "") : "sem número ativo"}
          caveat={free && free.meta_free > 0 ? `${fmtInt(free.meta_free)} confirmadas pela Meta` : "contagem estimada pelo HP"} />
      </ul>

      <section aria-label={`Níveis do dado — ${periodLabel}`}>
        <h3 className="text-[0.9375rem] font-bold">Quanto cada número é confiável <span className="font-normal text-muted-foreground">· {periodLabel}</span></h3>
        <p className="text-xs text-muted-foreground mt-0.5 mb-3">Os níveis nunca se misturam: um valor estimado não é tratado como cobrado.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="custos-levels">
          {(["estimado", "classificado"] as const).map((lv) => (
            <div key={lv} className="hp-card p-4" data-level={lv}>
              <div className="flex items-center justify-between gap-2"><b className="text-sm">{LEVEL_INFO[lv].label}</b><Badge tone={lv === "classificado" ? "info" : "neutral"}>{fmtInt(d.by_level[lv].n)} msg</Badge></div>
              <p className="mt-1 text-xl font-extrabold tabular">{money(d.by_level[lv].micros, cur)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{LEVEL_INFO[lv].help}</p>
            </div>
          ))}
          {(["conciliado", "faturado"] as const).map((lv) => {
            const row = recon.find((r) => (lv === "conciliado" ? r.meta_micros != null : r.invoice_count > 0));
            const v = row ? (lv === "conciliado" ? row.meta_micros : row.invoiced_net_micros) : null;
            return (
              <div key={lv} className="hp-card p-4" data-level={lv} data-month-based="1">
                <div className="flex items-center justify-between gap-2"><b className="text-sm">{LEVEL_INFO[lv].label}</b><Badge tone="neutral">{row ? fmtMonth(row.period) : "por mês"}</Badge></div>
                <p className={`mt-1 text-xl font-extrabold tabular ${v == null ? "text-muted-foreground" : ""}`}>{v == null ? "sem dados" : money(v, cur)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{LEVEL_INFO[lv].help}</p>
                <button type="button" className="mt-1 text-xs text-accent hover:underline font-medium" onClick={() => onGo("conciliacao")} data-testid={`custos-lv-${lv}-ir`}>Abrir a Conciliação</button>
              </div>
            );
          })}
        </div>
        {unknownN > 0 && <p className="mt-3 text-sm" data-testid="custos-unknown"><Badge tone="warning">{fmtInt(unknownN)} com custo desconhecido</Badge> <span className="text-muted-foreground">— sem informação suficiente (tarifa ou país não cadastrado). Não entram nos totais e nunca viram R$ 0,00. </span><button type="button" className="text-accent hover:underline font-medium" onClick={() => onGo("conta")}>Ver o que fazer</button></p>}
      </section>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <ChartCard title="Custo por dia" hint="Clique em uma barra para ver só aquele dia" height={260} isEmpty={noData || daily.length === 0} empty="Nenhuma mensagem com custo no período."
            legend={[{ label: "Classificado pela Meta", color: NAVY }, { label: "Estimado", color: SLATE }]}>
            <BarChart data={daily} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="20%">
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
              <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={14} />
              <YAxis {...axis} tickFormatter={reaisAxis} width={70} />
              <Tooltip {...tooltipStyle} formatter={(v: number, n: string) => [fmtMoney(v * MICROS, cur), n]} labelFormatter={(l: string) => `Dia ${l}`} />
              <Bar dataKey="Classificado" stackId="a" fill={NAVY} cursor="pointer" onClick={(p: unknown) => onPickDay((p as { payload: { day: string } }).payload.day)} />
              <Bar dataKey="Estimado" stackId="a" fill={SLATE} radius={[6, 6, 0, 0]} cursor="pointer" onClick={(p: unknown) => onPickDay((p as { payload: { day: string } }).payload.day)} />
            </BarChart>
          </ChartCard>
        </div>
        <div className="lg:col-span-2">
          <ChartCard title="Por categoria da mensagem" hint="Categoria informada pela Meta; senão a prevista no envio" height={260} isEmpty={cats.length === 0} empty="Sem mensagens no período.">
            <BarChart data={cats} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
              <XAxis type="number" {...axis} tickFormatter={reaisAxis} />
              <YAxis type="category" dataKey="label" {...axis} width={112} />
              <Tooltip {...tooltipStyle} formatter={(v: number) => [fmtMoney(v * MICROS, cur), "Custo"]} />
              <Bar dataKey="valor" radius={[0, 6, 6, 0]} maxBarSize={26}>{cats.map((c, i) => <Cell key={c.category} fill={c.valor === catMax && catMax > 0 ? NAVY : i % 2 ? SLATE : "hsl(213 40% 48%)"} />)}</Bar>
            </BarChart>
          </ChartCard>
        </div>
      </div>

      <ChartCard title="Mensagens por dia: gratuitas, tarifadas e com custo desconhecido" hint="Mostra por que o valor sobe ou desce" height={220} isEmpty={noData || daily.length === 0} empty="Sem mensagens no período.">
        <BarChart data={daily} margin={{ top: 4, right: 4, left: -16, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
          <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={14} /><YAxis {...axis} allowDecimals={false} />
          <Tooltip {...tooltipStyle} /><Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="free" name="Gratuitas" stackId="m" fill="hsl(150 35% 45%)" /><Bar dataKey="charged" name="Tarifadas" stackId="m" fill={NAVY} /><Bar dataKey="unknown" name="Custo desconhecido" stackId="m" fill="hsl(38 90% 55%)" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ChartCard>

      <section aria-label="Médias do período">
        <h3 className="text-[0.9375rem] font-bold mb-3">Custo médio <span className="font-normal text-muted-foreground">· {periodLabel}</span></h3>
        <KpiGrid kind="compact">
          <StatCard level="compact" label="Por conversa" value={d.averages.per_conversation === null ? "sem dados" : money(d.averages.per_conversation, cur)} unavailable={d.averages.per_conversation === null} basis={`${fmtInt(d.averages.conversations)} conversas com custo`} />
          <StatCard level="compact" label="Por lead atendido" value={d.averages.per_lead === null ? "sem dados" : money(d.averages.per_lead, cur)} unavailable={d.averages.per_lead === null} basis={`${fmtInt(d.averages.leads)} pessoas`} />
          <StatCard level="compact" label="Por paciente convertido" value={d.averages.per_patient === null ? "sem dados" : money(d.averages.per_patient, cur)} unavailable={d.averages.per_patient === null} basis={d.averages.patients > 0 ? `${fmtInt(d.averages.patients)} pacientes` : "nenhum no período"} caveat="Só WhatsApp; sem anúncios" />
          <StatCard level="compact" label="Mensagens gratuitas × tarifadas" value={`${fmtInt(t.free)} × ${fmtInt(t.charged)}`} basis={t.not_charged > 0 ? `${fmtInt(t.not_charged)} não cobradas (falha de entrega)` : "no período"} />
        </KpiGrid>
      </section>

      <section className="hp-card p-4" aria-label="Preparado para as próximas etapas" data-testid="custos-futuro">
        <h3 className="text-[0.9375rem] font-bold">Preparado para as próximas etapas <Badge tone="neutral">ainda não ativo</Badge></h3>
        <p className="text-xs text-muted-foreground mt-1">Cada mensagem já guarda a conversa, a pessoa, a unidade e o atendente, o que permite ligar o custo a estas visões no futuro. Nada abaixo é calculado hoje, e por isso nenhum número aparece.</p>
        <ul className="mt-3 flex flex-wrap gap-2 text-xs">{["Custo por campanha do HP Growth", "Custo por anúncio", "Custo por origem do lead", "Agentes do OpenBot", "Custos de IA", "Custo total por paciente adquirido", "Integração com o financeiro / DRE"].map((x) => <li key={x} className="rounded-full border border-border px-2.5 py-1 text-muted-foreground">{x}</li>)}</ul>
      </section>
    </div>
  );
};
export default VisaoGeral;
