import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Activity, CalendarCheck, CalendarClock, CalendarX2, Clock, Gauge, HeartPulse, MessageSquareHeart, Percent, Repeat, UserPlus, Users, Wallet } from "lucide-react";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import MySummary from "@/pages/admin/MySummary";
import { addDays, brl, dayOf, dayStartIso, periodBounds, pct, plural, useHome, useKpis, useKpisExtra, useMyAppointments, useOccupancyWeekly, usePortfolio, weekStart, ymd } from "./data";
import { PERIODS, periodLabel, rangeOf } from "./period";
import { useAuth } from "@/auth/AuthProvider";
import { Bars, ChartCard, ChipGroup, Empty, ErrorBox, HBars, Kpi, KpiRow, Loading, Meter, Note, Section, Tabs, dateBR } from "./ui";

const num = (v: number | null | undefined) => (v == null ? null : String(v).replace(".", ","));

/** Desempenho: indicadores do PRÓPRIO profissional, agrupados por área. Descritivo, sem ranking entre profissionais e sem interpretar causa.
 *  Cada cartão traz fórmula, fonte, período, fuso e escopo; sem base mostra “—”, nunca zero inventado. */
const Performance = () => {
  const [sp, setSp] = useSearchParams(); const tab = sp.get("aba") === "atendimentos" ? "atendimentos" : "indicadores"; const per = PERIODS.some((p) => p.id === sp.get("periodo")) ? sp.get("periodo")! : "30"; const { from, to } = rangeOf(per);
  useRegisterPageMeta(tab === "atendimentos" ? { title: "Meu resumo", description: "Seus atendimentos no período, separados por situação." } : { title: "Desempenho", description: "Seus números do período, sem ranking com colegas." });
  const set = (k: string, v: string, def: string) => { const n = new URLSearchParams(sp); if (v === def) n.delete(k); else n.set(k, v); setSp(n, { replace: true }); };
  return (
    <div className="fx-stack-lg" data-testid="physio-performance">
      <Tabs tabs={[{ id: "indicadores", label: "Indicadores" }, { id: "atendimentos", label: "Meus atendimentos" }]} value={tab} onChange={(v) => set("aba", v, "indicadores")} label="Desempenho" />
      {tab === "indicadores" ? <Indicators from={from} to={to} per={per} onPer={(v) => set("periodo", v, "30")} /> : <MySummary />}
    </div>
  );
};

const Indicators = ({ from, to, per, onPer }: { from: string; to: string; per: string; onPer: (v: string) => void }) => {
  const physio = useAuth().hasRole("physio"); const k = useKpis(from, to); const x = useKpisExtra(from, to); const occ = useOccupancyWeekly(8); const port = usePortfolio(); const home = useHome();
  const today = ymd(new Date()); const w0 = addDays(weekStart(today), -49);   // 8 semanas (a atual + 7 anteriores)
  const appts = useMyAppointments(home.data?.professional.id, dayStartIso(w0), dayStartIso(addDays(weekStart(today), 7)));
  const weeks = useMemo(() => {
    const starts = Array.from({ length: 8 }, (_, i) => addDays(w0, i * 7)); const c = new Map(starts.map((s) => [s, 0])); let n = 0;
    for (const a of appts.data ?? []) if (a.status === "attended") { const s = weekStart(dayOf(periodBounds(a.period)[0])); if (c.has(s)) { c.set(s, c.get(s)! + 1); n++; } }
    return { data: starts.map((s) => ({ label: dateBR(`${s}T12:00:00Z`), value: c.get(s) ?? 0, tone: s === weekStart(today) ? ("info" as const) : ("primary" as const) })), n };
  }, [appts.data, w0, today]);
  if (k.isLoading) return <Loading rows={3} h="7rem" />;
  if ((k.error || !k.data) && !physio) return <Empty title="Sem indicadores de atendimento">Os indicadores aparecem para quem atende pacientes na HP.</Empty>;
  if (k.error || !k.data) return <ErrorBox onRetry={() => void k.refetch()} />;
  const d = k.data; const A = d.agenda; const scope = `somente os seus atendimentos · ${periodLabel(per).toLowerCase()} (${dateBR(from + "T12:00:00Z", { day: "2-digit", month: "2-digit", year: "2-digit" })} a ${dateBR(to + "T12:00:00Z", { day: "2-digit", month: "2-digit", year: "2-digit" })})`;
  const P = { period: periodLabel(per) + ", fuso de Brasília", scope: "somente os seus atendimentos" };
  const pend = port.data?.filter((p) => p.enrollment === "pending").length; const noReturn = port.data?.filter((p) => !p.next_at).length;
  const free = d.occupancy ? Math.max(0, Math.round((d.occupancy.available_min - d.occupancy.booked_min) / 60)) : null;
  const agendaTotal = A.scheduled + A.attended + A.no_show + A.cancelled;
  return (
    <>
      <div className="fx-filters"><ChipGroup label="Período" value={per} onChange={onPer} options={PERIODS} /></div>
      <div className="fx-stack-lg" data-testid="physio-kpis">
        <Section title="Agenda" hint="Atendimentos pela data da consulta.">
          <KpiRow cols={5}>
            <Kpi label="Agendados" value={A.scheduled} icon={CalendarClock} sub="ainda por realizar" def={{ formula: "contagem com situação agendado ou confirmado", source: "agenda", ...P }} />
            <Kpi label="Realizados" value={A.attended} icon={CalendarCheck} sub="atendimentos concluídos" def={{ formula: "contagem com situação realizado", source: "agenda", ...P }} />
            <Kpi label="Cancelados" value={A.cancelled} icon={CalendarX2} sub="pelo paciente ou pela clínica" def={{ formula: "contagem cancelado pelo paciente + cancelado pela clínica", source: "agenda", ...P, note: "Remarcações não entram." }} />
            <Kpi label="Faltas do paciente" value={A.no_show} icon={CalendarX2} tone={A.no_show > 0 ? "warn" : undefined} sub="paciente não compareceu" def={{ formula: "contagem com situação “faltou”", source: "agenda", ...P }} />
            <Kpi label="Comparecimento" value={pct(A.attendance_rate)} icon={Percent} sub="realizados ÷ (realizados + faltas)" na="Sem atendimentos realizados nem faltas no período" def={{ formula: "realizados ÷ (realizados + faltas) × 100", source: "agenda", ...P, note: "Cancelamentos ficam fora do cálculo." }} />
          </KpiRow>
          <div className="fx-cols fx-cols-even mt-4">
            <ChartCard title="Situação dos atendimentos" sub={periodLabel(per)} empty={agendaTotal === 0} emptyText="Sem atendimentos no período." base={`${plural(agendaTotal, "atendimento", "atendimentos")} no período (remarcados não contam)`} help={<><p><b>Fórmula:</b> contagem por situação; as barras somam o total do período.</p><p><b>Fonte:</b> agenda. {scope}</p></>}>
              <HBars data={[{ label: "A realizar", value: A.scheduled, of: agendaTotal }, { label: "Realizados", value: A.attended, of: agendaTotal }, { label: "Faltas", value: A.no_show, of: agendaTotal }, { label: "Cancelados", value: A.cancelled, of: agendaTotal }]} />
            </ChartCard>
            <ChartCard title="Realizados por semana" sub="Últimas 8 semanas (segunda a domingo)" empty={appts.isLoading ? false : weeks.n === 0} emptyText={appts.error ? "Não foi possível carregar as semanas." : "Sem atendimentos realizados nas últimas 8 semanas."} base={`${plural(weeks.n, "atendimento realizado", "atendimentos realizados")} · a barra azul-clara é a semana em curso (incompleta)`} help={<><p><b>Fórmula:</b> contagem de atendimentos realizados por semana, no fuso de Brasília.</p><p><b>Fonte:</b> agenda. Independe do período escolhido acima.</p></>}>
              <Bars data={weeks.data} />
            </ChartCard>
          </div>
          <div className="mt-4"><ChartCard title="Ocupação da disponibilidade por semana" sub="Minutos marcados ÷ minutos de disponibilidade cadastrada · últimas 8 semanas" empty={occ.isLoading ? false : !occ.data?.some((w) => w.pct != null)} emptyText={occ.error ? "Não foi possível carregar a ocupação." : "Cadastre a sua disponibilidade para calcular a ocupação por semana."}
            base={d.occupancy ? `Período escolhido: ${pct(d.occupancy.pct)} (${Math.round(d.occupancy.booked_min / 60)} h marcadas de ${Math.round(d.occupancy.available_min / 60)} h · ${free} h livres). Semana sem disponibilidade cadastrada não entra.` : "Semanas sem disponibilidade cadastrada não aparecem."}
            help={<><p><b>Fórmula:</b> minutos marcados (agendado, confirmado, realizado) ÷ minutos de disponibilidade cadastrada na semana.</p><p><b>Fonte:</b> agenda e regras de disponibilidade (prof_occupancy_weekly). Semana atual incompleta.</p></>}>
            <Bars data={(occ.data ?? []).filter((w) => w.pct != null).map((w) => ({ label: dateBR(`${w.week_start}T12:00:00Z`), value: w.pct as number, tone: w.week_start === weekStart(today) ? ("info" as const) : ("primary" as const) }))} unit="%" />
          </ChartCard></div>
        </Section>

        <Section title="Pacientes" hint="Situação atual da carteira (não depende do período), exceto novos vínculos.">
          <KpiRow cols={5}>
            <Kpi label="Ativos vinculados" value={d.portfolio.active} icon={Users} sub="com vínculo ativo com você" to="/fisio/pacientes" def={{ formula: "vínculos assistenciais ativos com você", source: "vínculos assistenciais", period: "situação de hoje", scope: "inclui pendentes de pagamento; no Início os pendentes aparecem à parte" }} />
            <Kpi label="Novos vínculos" value={d.portfolio.new_in_period} icon={UserPlus} sub={periodLabel(per).toLowerCase()} def={{ formula: "vínculos criados no período", source: "vínculos assistenciais", ...P }} />
            <Kpi label="Avaliações pendentes de pagamento" value={port.data ? pend! : null} icon={Clock} sub="aguardando a 1ª parcela quitada" to="/fisio/pacientes?estado=pendentes" na="Carregando…" def={{ formula: "pacientes seus com matrícula pendente", source: "matrículas (prof_carteira)", period: "situação de hoje", note: "“Venda feita” não ativa o paciente; só a 1ª parcela quitada." }} />
            <Kpi label="Sem retorno marcado" value={port.data ? noReturn! : null} icon={CalendarX2} tone={noReturn ? "warn" : undefined} sub="nenhuma consulta futura" to="/fisio/pacientes?estado=sem-retorno" na="Carregando…" def={{ formula: "pacientes seus sem consulta futura agendada ou confirmada", source: "agenda (prof_carteira)", period: "situação de hoje" }} />
            <Kpi label="Planos perto do fim" value={d.portfolio.near_end} icon={Repeat} tone={d.portfolio.near_end > 0 ? "warn" : undefined} sub={`${d.portfolio.plans_active} plano(s) ativo(s)`} to="/fisio/pacientes?estado=plano-fim" def={{ formula: "planos ativos com sessões realizadas ≥ 80% das previstas", source: "plano de sessões + agenda", period: "situação de hoje", note: "O plano é definido por você; o 80% é só um aviso para pensar na reavaliação." }} />
          </KpiRow>
          <div className="mt-4"><KpiRow cols={3}>
            <Kpi label="Continuidade após reavaliação" value={pct(d.continuity.continuity_rate)} icon={Repeat} sub={`${d.continuity.continuity} de ${d.continuity.decisions} reavaliação(ões); ${d.continuity.discharged} alta(s)`} na="Nenhuma reavaliação decidida no período" def={{ formula: "reavaliações com decisão de continuidade ou manutenção ÷ total de reavaliações decididas", source: "reavaliações", ...P }} />
            <Kpi label="Avaliações que viraram contratação" value={x.data ? (x.data.conversion ? `${x.data.conversion.contracted} de ${x.data.conversion.evaluations}` : null) : null} icon={Gauge} sub={x.data?.conversion ? `${pct(Math.round((1000 * x.data.conversion.contracted) / x.data.conversion.evaluations) / 10)} · conforme o estado do CRM` : undefined} na={x.isLoading ? "Carregando…" : x.error ? "Não foi possível calcular" : "Nenhuma avaliação sua no período"}
              def={{ formula: "avaliações suas (matrículas criadas no período) cuja oportunidade está como “ganha” no CRM ÷ avaliações no período", source: "matrículas + CRM (prof_kpis_extra)", ...P, note: "Contratação ≠ ativação: o paciente só é ativado quando a 1ª parcela é quitada (cartão ao lado). Poucas avaliações oscilam muito: confira a base." }} />
            <Kpi label="Avaliações ativadas por pagamento" value={x.data ? (x.data.conversion ? `${x.data.conversion.activated} de ${x.data.conversion.evaluations}` : null) : null} icon={Clock} sub={x.data?.conversion?.avg_days_to_activation != null ? `tempo médio avaliação → ativação: ${num(x.data.conversion.avg_days_to_activation)} dia(s) (entre as ${x.data.conversion.activated} ativadas)` : "ativadas = 1ª parcela quitada"} na={x.isLoading ? "Carregando…" : "Nenhuma avaliação sua no período"}
              def={{ formula: "avaliações do período cuja matrícula está ativa (1ª parcela quitada) ÷ avaliações no período; tempo = média entre a avaliação e a ativação, só das ativadas", source: "matrículas (prof_kpis_extra)", ...P, note: "Separado da contratação, de propósito." }} />
            <Kpi label="Objetivos alcançados" value={x.data ? x.data.goals.achieved : null} icon={HeartPulse} sub={x.data ? `${x.data.goals.tracked} em acompanhamento hoje` : undefined} na={x.isLoading ? "Carregando…" : "Não foi possível calcular"}
              def={{ formula: "objetivos dos seus pacientes marcados como alcançados no período; “em acompanhamento” = objetivos ativos hoje", source: "objetivos do paciente (prof_kpis_extra)", ...P, note: "Só conta o que foi registrado como alcançado; não é taxa de sucesso do tratamento." }} />
          </KpiRow></div>
        </Section>

        <Section title="Resultado e qualidade" hint="Descritivo. Variação de dor e adesão não provam eficácia do tratamento.">
          <KpiRow cols={5}>
            <Kpi label="Variação média de dor" value={d.outcome.avg_pain_change == null ? null : `${d.outcome.avg_pain_change > 0 ? "+" : ""}${num(d.outcome.avg_pain_change)}`} icon={Activity} sub={`média de ${plural(d.outcome.patients_with_pain_series, "paciente", "pacientes")} com 2+ registros`} na="Menos de 1 paciente com 2 ou mais registros de dor no período" def={{ formula: "média, entre os seus pacientes, de (último − primeiro) valor de dor no período", source: "medidas (escala numérica de dor)", ...P, note: "Descreve a variação; não diz se houve melhora clínica nem a causa." }} />
            <Kpi label="Adesão registrada aos exercícios" value={d.adherence == null ? null : pct(d.adherence)} icon={HeartPulse} sub="dias com treino registrado ÷ meta semanal" na={d.adherence_note} def={{ formula: "média, entre as suas prescrições ativas, de dias com treino registrado ÷ meta no período (limitada a 100%)", source: "registros de treino dos pacientes", ...P, note: "Falta de registro não prova que o paciente não fez o exercício." }} />
            <Kpi label="Nota média dos pacientes" value={num(d.quality.avg_score)} icon={MessageSquareHeart} sub={`${plural(d.quality.answers, "resposta", "respostas")} (0 a 10)`} na="Nenhuma resposta de satisfação no período" def={{ formula: "média das notas de 0 a 10 das pesquisas ligadas aos seus atendimentos", source: "pesquisas de satisfação", ...P }} />
            <Kpi label="Chamados clínicos dos seus pacientes" value={x.data ? x.data.tickets.open_now : null} icon={MessageSquareHeart} tone={x.data && x.data.tickets.open_now > 0 ? "warn" : undefined} sub={x.data ? `${x.data.tickets.opened} aberto(s) e ${x.data.tickets.resolved} resolvido(s) no período${x.data.tickets.avg_first_response_h != null ? ` · 1ª resposta em ${num(x.data.tickets.avg_first_response_h)} h (média de ${plural(x.data.tickets.answered, "respondido", "respondidos")})` : ""}` : undefined} to="/fisio/chamados" na={x.isLoading ? "Carregando…" : "Não foi possível calcular"}
              def={{ formula: "abertos hoje = chamados clínicos de pacientes seus ainda não resolvidos; abertos/resolvidos = no período; tempo = média entre a abertura e a 1ª resposta, só dos chamados abertos no período e já respondidos", source: "chamados (prof_kpis_extra)", ...P, note: "Sem ranking; tempo só aparece se houver chamado respondido." }} />
            <Kpi label="NPS" value={d.quality.nps == null ? null : d.quality.nps} icon={MessageSquareHeart} sub={`base: ${plural(d.quality.answers, "resposta", "respostas")}`} na="Sem respostas para calcular" def={{ formula: "% de notas 9–10 menos % de notas 0–6", source: "pesquisas de satisfação", ...P, note: "Poucas respostas oscilam muito; confira a base." }} />
          </KpiRow>
        </Section>

        <Section title="Financeiro" action={<Link to="/fisio/repasses" className="fx-link">Abrir repasses</Link>}>
          <div className="mb-3"><KpiRow cols={3}><Kpi label="Receita gerada (da clínica)" value={d.revenue_generated_cents > 0 ? brl(d.revenue_generated_cents) : null} na="Nenhuma sessão sua com repasse lançado no período" icon={Wallet} sub="valor das sessões que você atendeu — NÃO é o seu repasse" def={{ formula: "soma do valor de tabela das sessões atendidas por você que geraram lançamento de repasse", source: "repasses por sessão + preço do produto", ...P, note: "É receita da clínica. Sua remuneração está em Repasses." }} /></KpiRow></div>
          <Note icon={Wallet}>Receita da clínica e remuneração do profissional são coisas diferentes. Valores de repasse (previsto, apurado, pago) ficam em <Link to="/fisio/repasses" className="fx-link">Repasses</Link>, com o extrato por atendimento.</Note>
        </Section>
      </div>
      <p className="text-xs text-muted-foreground m-0">Sem ranking clínico entre profissionais. Escopo: {scope}.</p>
    </>
  );
};
export default Performance;
