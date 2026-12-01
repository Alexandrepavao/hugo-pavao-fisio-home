import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Banknote, CalendarCheck, Clock, Coins, Gauge, Layers, Percent, Repeat, ShoppingBag, Undo2, UserCheck, Users } from "lucide-react";
import { brl } from "@/lib/format";
import { EmptyState, KpiGrid, LevelSection, State, StatCard } from "@/lib/ui";
import { NUM, pct, rpc, type Ratio } from "@/features/oportunidades/data";
import { BarSeries, ChartCard, Funnel, GOLD, NAVY, RANGES, TwoLines, deltaOf, deltaPp, fmtDuration, rangeFor, sparkOf, type SeriesRow } from "@/features/oportunidades/kpi";

interface AdminKpis { mode: string; has_data: boolean;
  revenue_received: { cents: number; orders: number; reversed_cents: number; note: string }; credits_issued: number; credits_consumed: number; credits_refunded: number; consumed_value_cents: number;
  credits_in_circulation: { credits: number; value_cents: number; note: string }; opportunities_published: number; opportunities_acquired: number; hours_to_first_unlock: { value: number | null; basis: string };
  review_rate: Ratio; refund_rate: Ratio; capture_cost_and_margin: { value: null; reason: string };
  conversion_by_origin: { origin: string; acquired: number; converted: number; rate: number | null }[]; buyers_participation: { partners_only: number; academy_only: number; both: number; neither: number; distinct_buyers: number } }
interface Funnels { buyer_funnel: { key: string; label: string; count: number }[]; buyer_funnel_note: string; opportunity_funnel: { key: string; label: string; count: number }[];
  occupancy: Ratio & { basis: string }; credit_utilization: Ratio & { basis: string }; average_recharge: { numerator_cents: number; denominator: number; value_cents: number | null; basis: string };
  conversion: { acquired: number; evaluations: number; converted: number; evaluation_rate: number | null; conversion_rate: number | null } }
const ORIGIN: Record<string, string> = { crm_lead: "Lead do CRM", quiz: "Quiz", referral: "Indicação", manual: "Manual", demo: "Demonstração" };

const Visao = () => {
  const [rid, setRid] = useState("90"); const [mode, setMode] = useState<"real" | "sandbox">("sandbox"); const r = rangeFor(rid);
  const q = (k: string, fn: string, from: string, to: string, extra: Record<string, unknown> = {}) => ({ queryKey: [k, from, to, mode, r.bucket], retry: false, queryFn: () => rpc<never>(fn, { p_from: from, p_to: to, p_mode: mode, ...extra }) });
  const cur = useQuery<AdminKpis>(q("mkt-ak", "mkt_kpis_admin", r.from, r.to)); const prev = useQuery<AdminKpis>(q("mkt-ak", "mkt_kpis_admin", r.pFrom, r.pTo));
  const series = useQuery<SeriesRow[]>(q("mkt-as", "mkt_kpis_series", r.from, r.to, { p_bucket: r.bucket }));
  const fun = useQuery<Funnels>(q("mkt-af", "mkt_kpis_funnel", r.from, r.to)); const funPrev = useQuery<Funnels>(q("mkt-af", "mkt_kpis_funnel", r.pFrom, r.pTo));
  const k = cur.data; const p = prev.data; const f = fun.data; const fp = funPrev.data; const s = series.data ?? [];
  const part = k ? [{ n: "Parceiros", v: k.buyers_participation.partners_only }, { n: "Alunos Academy", v: k.buyers_participation.academy_only }, { n: "Os dois", v: k.buyers_participation.both }, { n: "Sem vínculo atual", v: k.buyers_participation.neither }] : [];
  const ttf = fmtDuration(k?.hours_to_first_unlock.value);
  const dRev = (c: number, pr: number | undefined) => (p?.has_data ? deltaOf(c, pr) : null);
  return (
    <div className="grid grid-cols-1 gap-6" data-testid="mkt-admin-visao">
      <div className="flex flex-wrap items-end gap-3 justify-between">
        <div className="flex items-center gap-2"><label htmlFor="v-p" className="text-xs text-muted-foreground">Período</label><select id="v-p" className="hp-input w-auto" value={rid} onChange={(e) => setRid(e.target.value)}>{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <span className="text-[12px] text-muted-foreground">Comparado com {r.pFrom.split("-").reverse().slice(0, 2).join("/")} a {r.pTo.split("-").reverse().slice(0, 2).join("/")}</span></div>
        <div role="group" aria-label="Origem dos dados" className="inline-flex gap-1"><button aria-pressed={mode === "real"} className={`hp-btn hp-btn-sm ${mode === "real" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("real")}>Dados reais</button><button aria-pressed={mode === "sandbox"} className={`hp-btn hp-btn-sm ${mode === "sandbox" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("sandbox")}>Simulações (teste)</button></div>
      </div>
      <p className="text-[12px] text-muted-foreground -mt-3" role="note">{mode === "sandbox" ? "Dados de TESTE (sandbox): não são receita nem operação reais." : "Somente pagamentos reais e oportunidades que não são demonstração. Sem provedor contratado, é esperado não haver dados."}</p>
      <State loading={cur.isLoading} error={cur.error} />
      {k && !k.has_data && <EmptyState icon={Layers} title={mode === "real" ? "Sem dados reais ainda" : "Sem simulações neste período"}>Os indicadores mostram “—” quando não há base; ausência de dados não é zero confirmado.</EmptyState>}
      {k && k.has_data && f && <>
        <LevelSection level="summary" title="Dinheiro e créditos" hint="Receita recebida (pagamento confirmado), saldo em circulação (acesso que a HP ainda deve aos compradores) e consumo (base provável de reconhecimento, regra contábil a validar) são medidas diferentes: não se somam.">
          <KpiGrid kind="hero">
            <StatCard level="hero" label="Receita recebida (recargas)" value={brl(k.revenue_received.cents)} icon={Banknote} spark={sparkOf(s, "revenue_cents")} delta={dRev(k.revenue_received.cents, p?.revenue_received.cents)} basis={`${NUM(k.revenue_received.orders)} pedido(s) pago(s)${k.revenue_received.reversed_cents > 0 ? ` · ${brl(k.revenue_received.reversed_cents)} revertidos` : ""}`} />
            <StatCard level="hero" label="Créditos consumidos" value={NUM(k.credits_consumed)} unit="créditos" icon={ShoppingBag} spark={sparkOf(s, "credits_consumed")} delta={dRev(k.credits_consumed, p?.credits_consumed)} basis={`≈ ${brl(k.consumed_value_cents)}`} />
            <StatCard level="hero" label="Saldo em circulação" value={NUM(k.credits_in_circulation.credits)} unit="créditos" icon={Coins} basis={`≈ ${brl(k.credits_in_circulation.value_cents)} · posição de hoje`} />
          </KpiGrid>
          <KpiGrid>
            <StatCard label="Créditos emitidos" value={NUM(k.credits_issued)} icon={Coins} spark={sparkOf(s, "credits_issued")} delta={dRev(k.credits_issued, p?.credits_issued)} basis="recargas, ajustes e benefícios" />
            <StatCard label="Ticket médio da recarga" value={f.average_recharge.value_cents == null ? "—" : brl(Math.round(f.average_recharge.value_cents))} unavailable={f.average_recharge.value_cents == null} icon={Banknote} delta={fp?.average_recharge.value_cents != null && f.average_recharge.value_cents != null ? deltaOf(f.average_recharge.value_cents, fp.average_recharge.value_cents, (n) => brl(Math.round(n))) : null} basis={f.average_recharge.basis} />
            <StatCard label="Aproveitamento dos créditos" value={pct(f.credit_utilization.value)} unavailable={f.credit_utilization.value == null} icon={Gauge} delta={deltaPp(f.credit_utilization.value, fp?.credit_utilization.value)} basis={`${NUM(f.credit_utilization.numerator)} consumidos ÷ ${NUM(f.credit_utilization.denominator)} emitidos`} />
            <StatCard label="Custo de captação e margem" value="—" unavailable basis={k.capture_cost_and_margin.reason} />
          </KpiGrid>
        </LevelSection>

        <LevelSection level="summary" title="Oportunidades" hint="O que foi publicado e o quanto foi aproveitado pelos compradores.">
          <KpiGrid>
            <StatCard label="Publicadas" value={NUM(k.opportunities_published)} icon={Layers} delta={dRev(k.opportunities_published, p?.opportunities_published)} basis="oportunidades que entraram no ar no período" />
            <StatCard label="Aquisições" value={NUM(k.opportunities_acquired)} icon={ShoppingBag} spark={sparkOf(s, "acquisitions")} delta={dRev(k.opportunities_acquired, p?.opportunities_acquired)} basis="contatos liberados (inclui os estornados)" />
            <StatCard label="Ocupação das vagas" value={pct(f.occupancy.value)} unavailable={f.occupancy.value == null} icon={Repeat} delta={deltaPp(f.occupancy.value, fp?.occupancy.value)} basis={`${NUM(f.occupancy.numerator)} vagas preenchidas ÷ ${NUM(f.occupancy.denominator)} oferecidas`} />
            <StatCard label="Tempo até o 1º desbloqueio" value={ttf.value} unit={ttf.unit} unavailable={k.hours_to_first_unlock.value == null} icon={Clock} basis={k.hours_to_first_unlock.value == null ? "nenhuma oportunidade do período foi adquirida ainda" : k.hours_to_first_unlock.basis} />
          </KpiGrid>
        </LevelSection>

        <LevelSection level="summary" title="Qualidade e resultado" hint="Estorno em créditos é por problema na oportunidade; não fechar o atendimento não gera estorno.">
          <KpiGrid>
            <StatCard label="Solicitações de revisão" value={pct(k.review_rate.value)} unavailable={k.review_rate.value == null} icon={Percent} delta={deltaPp(k.review_rate.value, p?.review_rate.value)} basis={`${NUM(k.review_rate.numerator)} solicitações ÷ ${NUM(k.review_rate.denominator)} aquisições`} />
            <StatCard label="Estornos em créditos" value={pct(k.refund_rate.value)} unavailable={k.refund_rate.value == null} icon={Undo2} delta={deltaPp(k.refund_rate.value, p?.refund_rate.value)} basis={`${NUM(k.refund_rate.numerator)} aprovados ÷ ${NUM(k.refund_rate.denominator)} aquisições`} />
            <StatCard label="Contatos que viraram avaliação" value={pct(f.conversion.evaluation_rate)} unavailable={f.conversion.evaluation_rate == null} icon={CalendarCheck} delta={deltaPp(f.conversion.evaluation_rate, fp?.conversion.evaluation_rate)} basis={`${NUM(f.conversion.evaluations)} ÷ ${NUM(f.conversion.acquired)} contatos adquiridos no período`} />
            <StatCard label="Contatos que viraram paciente" value={pct(f.conversion.conversion_rate)} unavailable={f.conversion.conversion_rate == null} icon={UserCheck} delta={deltaPp(f.conversion.conversion_rate, fp?.conversion.conversion_rate)} basis={`${NUM(f.conversion.converted)} ÷ ${NUM(f.conversion.acquired)} · conversão registrada pelo parceiro`} caveat="Depende do parceiro registrar no CRM" />
          </KpiGrid>
        </LevelSection>

        <LevelSection level="summary" title="Tendência" hint={`Um ponto por ${r.bucket === "day" ? "dia" : r.bucket === "week" ? "semana" : "mês"}; sem dados reais ou simulados nos intervalos sem movimento.`}>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Receita recebida" hint="Pagamentos confirmados de recarga (R$)" summary={s.map((x) => `${x.bucket}: ${brl(Number(x.revenue_cents))}`).join("; ")}><BarSeries rows={s} bucket={r.bucket} dataKey="revenue_cents" name="Receita recebida" money /></ChartCard>
            <ChartCard title="Créditos emitidos × consumidos" hint="Emitido = o que entrou nas carteiras; consumido = o que virou contato liberado" summary={s.map((x) => `${x.bucket}: emitidos ${x.credits_issued}, consumidos ${x.credits_consumed}`).join("; ")}><TwoLines rows={s} bucket={r.bucket} a={{ key: "credits_issued", name: "Emitidos" }} b={{ key: "credits_consumed", name: "Consumidos" }} /></ChartCard>
          </div>
        </LevelSection>

        <LevelSection level="summary" title="Funis" hint="Onde as pessoas e as oportunidades ficam pelo caminho.">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Compradores" hint="Do cadastro ao contato adquirido"><Funnel steps={f.buyer_funnel} note={f.buyer_funnel_note} empty="Nenhum cadastro, recarga ou aquisição no período." /></ChartCard>
            <ChartCard title="Oportunidades" hint="Quanto do que foi publicado foi aproveitado"><Funnel steps={f.opportunity_funnel} empty="Nenhuma oportunidade publicada no período." /></ChartCard>
          </div>
        </LevelSection>

        <LevelSection level="summary" title="Origem e quem compra" hint="Conversão por origem da oportunidade e participação de parceiros e alunos (cada pessoa conta uma vez).">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard title="Conversão por origem" summary={k.conversion_by_origin.map((o) => `${ORIGIN[o.origin] ?? o.origin}: ${o.converted} de ${o.acquired}`).join("; ")}>
              {k.conversion_by_origin.length === 0 ? <p className="text-sm text-muted-foreground">Sem aquisições no período.</p> : <><div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={k.conversion_by_origin.map((o) => ({ ...o, label: ORIGIN[o.origin] ?? o.origin }))} margin={{ left: -20 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="acquired" name="Adquiridas" fill={NAVY} radius={[4, 4, 0, 0]} isAnimationActive={false} /><Bar dataKey="converted" name="Convertidas" fill={GOLD} radius={[4, 4, 0, 0]} isAnimationActive={false} /></BarChart></ResponsiveContainer></div>
                <ul className="text-[12px] text-muted-foreground mt-2">{k.conversion_by_origin.map((o) => <li key={o.origin}>{ORIGIN[o.origin] ?? o.origin}: {o.converted} ÷ {o.acquired} = {pct(o.rate)}</li>)}</ul></>}</ChartCard>
            <ChartCard title="Quem compra" hint={`${NUM(k.buyers_participation.distinct_buyers)} comprador(es) distinto(s) no período`} summary={part.map((x) => `${x.n}: ${x.v}`).join("; ")}>
              {k.buyers_participation.distinct_buyers === 0 ? <p className="text-sm text-muted-foreground">Sem compradores no período.</p> : <div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={part} layout="vertical" margin={{ left: 30 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="n" tick={{ fontSize: 11 }} width={110} /><Tooltip /><Bar dataKey="v" name="Compradores" fill={NAVY} radius={[0, 4, 4, 0]} isAnimationActive={false} /></BarChart></ResponsiveContainer></div>}</ChartCard>
          </div>
          <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Users size={12} aria-hidden />Parceiro e aluno da Academy são a mesma pessoa; “Sem vínculo atual” = comprou antes de perder a parceria ou a matrícula.</p>
        </LevelSection>
      </>}
    </div>
  );
};
export default Visao;
