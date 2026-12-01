import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Banknote, Clock, Coins, Layers, Percent, ShoppingBag, Undo2, Users } from "lucide-react";
import { brl } from "@/lib/format";
import { EmptyState, KpiGrid, State, StatCard } from "@/lib/ui";
import { NUM, isoDay, pct, rpc, type Ratio } from "@/features/oportunidades/data";

interface AdminKpis { mode: string; from: string; to: string; has_data: boolean;
  revenue_received: { cents: number; orders: number; reversed_cents: number; note: string }; credits_issued: number; credits_consumed: number; credits_refunded: number; consumed_value_cents: number;
  credits_in_circulation: { credits: number; value_cents: number; note: string }; opportunities_published: number; opportunities_acquired: number; hours_to_first_unlock: { value: number | null; basis: string };
  review_rate: Ratio; refund_rate: Ratio; capture_cost_and_margin: { value: null; reason: string };
  conversion_by_origin: { origin: string; acquired: number; converted: number; rate: number | null }[]; buyers_participation: { partners_only: number; academy_only: number; both: number; neither: number; distinct_buyers: number } }
const ORIGIN: Record<string, string> = { crm_lead: "Lead do CRM", quiz: "Quiz", referral: "Indicação", manual: "Manual", demo: "Demonstração" };

const Visao = () => {
  const [days, setDays] = useState(90); const [mode, setMode] = useState<"real" | "sandbox">("sandbox");
  const to = isoDay(new Date()); const from = isoDay(new Date(Date.now() - (days - 1) * 86400000));
  const q = useQuery({ queryKey: ["mkt-admin-kpis", from, to, mode], retry: false, queryFn: () => rpc<AdminKpis>("mkt_kpis_admin", { p_from: from, p_to: to, p_mode: mode }) });
  const k = q.data; const p = k?.buyers_participation;
  const part = p ? [{ n: "Parceiros", v: p.partners_only }, { n: "Alunos Academy", v: p.academy_only }, { n: "Os dois", v: p.both }, { n: "Sem vínculo atual", v: p.neither }] : [];
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="mkt-admin-visao">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-2"><label htmlFor="v-p" className="text-xs text-muted-foreground">Período</label><select id="v-p" className="hp-input w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={30}>Últimos 30 dias</option><option value={90}>Últimos 90 dias</option><option value={365}>Últimos 12 meses</option></select></div>
        <div role="group" aria-label="Origem dos dados" className="inline-flex gap-1"><button aria-pressed={mode === "real"} className={`hp-btn hp-btn-sm ${mode === "real" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("real")}>Dados reais</button><button aria-pressed={mode === "sandbox"} className={`hp-btn hp-btn-sm ${mode === "sandbox" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("sandbox")}>Simulações (teste)</button></div>
      </div>
      {mode === "sandbox" ? <p className="text-[12px] text-muted-foreground" role="note">Dados de TESTE (sandbox): não são receita nem operação reais.</p> : <p className="text-[12px] text-muted-foreground" role="note">Somente pagamentos reais e oportunidades que não são demonstração. Sem provedor contratado, é esperado não haver dados.</p>}
      <State loading={q.isLoading} error={q.error} />
      {k && !k.has_data && <EmptyState icon={Layers} title={mode === "real" ? "Sem dados reais ainda" : "Sem simulações neste período"}>Indicadores mostram “—” quando não há base; ausência de dados não é zero confirmado.</EmptyState>}
      {k && k.has_data && <>
        <KpiGrid>
          <StatCard level="hero" label="Receita recebida (recargas)" value={brl(k.revenue_received.cents)} icon={Banknote} basis={`${NUM(k.revenue_received.orders)} pedido(s) pago(s) · ${k.revenue_received.note}`} caveat={k.revenue_received.reversed_cents > 0 ? `${brl(k.revenue_received.reversed_cents)} revertidos` : undefined} />
          <StatCard label="Créditos emitidos" value={NUM(k.credits_issued)} icon={Coins} basis="recargas, ajustes e benefícios no período" />
          <StatCard label="Créditos consumidos" value={NUM(k.credits_consumed)} basis={`≈ ${brl(k.consumed_value_cents)} · base provável de reconhecimento (regra contábil a validar)`} />
          <StatCard label="Saldo em circulação" value={NUM(k.credits_in_circulation.credits)} unit="créditos" basis={`≈ ${brl(k.credits_in_circulation.value_cents)} · ${k.credits_in_circulation.note}`} />
          <StatCard label="Oportunidades publicadas" value={NUM(k.opportunities_published)} icon={Layers} basis="no período" />
          <StatCard label="Oportunidades adquiridas" value={NUM(k.opportunities_acquired)} icon={ShoppingBag} basis="aquisições no período (inclui estornadas)" />
          <StatCard label="Tempo até o 1º desbloqueio" value={k.hours_to_first_unlock.value == null ? "—" : k.hours_to_first_unlock.value < 1 ? NUM(Math.round(k.hours_to_first_unlock.value * 60)) : k.hours_to_first_unlock.value.toLocaleString("pt-BR")} unit={k.hours_to_first_unlock.value == null ? undefined : k.hours_to_first_unlock.value < 1 ? "minutos" : "horas"} unavailable={k.hours_to_first_unlock.value == null} icon={Clock} basis={k.hours_to_first_unlock.basis} />
          <StatCard label="Taxa de revisão" value={pct(k.review_rate.value)} icon={Percent} unavailable={k.review_rate.value == null} basis={`${NUM(k.review_rate.numerator)} solicitações ÷ ${NUM(k.review_rate.denominator)} aquisições`} />
          <StatCard label="Taxa de estorno em créditos" value={pct(k.refund_rate.value)} icon={Undo2} unavailable={k.refund_rate.value == null} basis={`${NUM(k.refund_rate.numerator)} aprovados ÷ ${NUM(k.refund_rate.denominator)} aquisições`} />
          <StatCard label="Custo de captação e margem" value="—" unavailable basis={k.capture_cost_and_margin.reason} />
        </KpiGrid>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="hp-card p-4" aria-label="Conversão por origem"><h3 className="text-sm font-semibold mb-2">Conversão por origem</h3>
            {k.conversion_by_origin.length === 0 ? <p className="text-sm text-muted-foreground">Sem aquisições no período.</p> : <><div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={k.conversion_by_origin.map((o) => ({ ...o, label: ORIGIN[o.origin] ?? o.origin }))} margin={{ left: -20 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="acquired" name="Adquiridas" fill="hsl(212 50% 21%)" radius={[4, 4, 0, 0]} /><Bar dataKey="converted" name="Convertidas" fill="hsl(40 45% 45%)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
              <ul className="text-[12px] text-muted-foreground mt-2">{k.conversion_by_origin.map((o) => <li key={o.origin}>{ORIGIN[o.origin] ?? o.origin}: {o.converted} ÷ {o.acquired} = {pct(o.rate)}</li>)}</ul></>}</section>
          <section className="hp-card p-4" aria-label="Participação de parceiros e alunos"><h3 className="text-sm font-semibold mb-1 flex items-center gap-2"><Users size={15} aria-hidden />Quem compra</h3><p className="text-[12px] text-muted-foreground mb-2">Cada comprador conta uma vez, mesmo sendo parceiro e aluno. Total: {NUM(p?.distinct_buyers)}.</p>
            {p && p.distinct_buyers === 0 ? <p className="text-sm text-muted-foreground">Sem compradores no período.</p> : <div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={part} layout="vertical" margin={{ left: 30 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="n" tick={{ fontSize: 11 }} width={110} /><Tooltip /><Bar dataKey="v" name="Compradores" fill="hsl(212 50% 21%)" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div>}</section>
        </div>
      </>}
    </div>
  );
};
export default Visao;
