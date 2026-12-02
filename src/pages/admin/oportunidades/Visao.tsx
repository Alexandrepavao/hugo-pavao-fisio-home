import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Layers } from "lucide-react";
import { brl } from "@/lib/format";
import { EmptyState, State } from "@/lib/ui";
import { NUM, pct, rpc, type Ratio } from "@/features/oportunidades/data";
import { BarSeries, BigNumbers, ChartCard, Funnel, RANGES, RowList, TwoLines, deltaOf, deltaPp, fmtDuration, rangeFor, type SeriesRow } from "@/features/oportunidades/kpi";

interface AdminKpis { mode: string; has_data: boolean;
  revenue_received: { cents: number; orders: number; reversed_cents: number }; credits_issued: number; credits_consumed: number; credits_refunded: number; consumed_value_cents: number;
  credits_in_circulation: { credits: number; value_cents: number }; opportunities_published: number; opportunities_acquired: number; hours_to_first_unlock: { value: number | null; basis: string };
  review_rate: Ratio; refund_rate: Ratio; capture_cost_and_margin: { value: null; reason: string };
  conversion_by_origin: { origin: string; acquired: number; converted: number; rate: number | null }[]; buyers_participation: { partners_only: number; academy_only: number; both: number; neither: number; distinct_buyers: number } }
interface Funnels { buyer_funnel: { key: string; label: string; count: number }[]; buyer_funnel_note: string; opportunity_funnel: { key: string; label: string; count: number }[];
  occupancy: Ratio & { basis: string }; credit_utilization: Ratio & { basis: string }; average_recharge: { numerator_cents: number; denominator: number; value_cents: number | null; basis: string };
  conversion: { acquired: number; evaluations: number; converted: number; evaluation_rate: number | null; conversion_rate: number | null } }
const ORIGIN: Record<string, string> = { crm_lead: "Lead do CRM", quiz: "Quiz", referral: "Indicação", manual: "Manual", demo: "Demonstração" };

/** Visão geral enxuta: 3 números, gráficos de tendência e funis, e o resto numa lista. Tudo vem do banco (numerador/denominador); sem base mostra “—”. */
const Visao = () => {
  const [rid, setRid] = useState("90"); const [mode, setMode] = useState<"real" | "sandbox">("sandbox"); const r = rangeFor(rid);
  const q = (k: string, fn: string, from: string, to: string, extra: Record<string, unknown> = {}) => ({ queryKey: [k, from, to, mode, r.bucket], retry: false, queryFn: () => rpc<never>(fn, { p_from: from, p_to: to, p_mode: mode, ...extra }) });
  const cur = useQuery<AdminKpis>(q("mkt-ak", "mkt_kpis_admin", r.from, r.to)); const prev = useQuery<AdminKpis>(q("mkt-ak", "mkt_kpis_admin", r.pFrom, r.pTo));
  const series = useQuery<SeriesRow[]>(q("mkt-as", "mkt_kpis_series", r.from, r.to, { p_bucket: r.bucket }));
  const fun = useQuery<Funnels>(q("mkt-af", "mkt_kpis_funnel", r.from, r.to)); const funPrev = useQuery<Funnels>(q("mkt-af", "mkt_kpis_funnel", r.pFrom, r.pTo));
  const k = cur.data; const p = prev.data; const f = fun.data; const fp = funPrev.data; const s = series.data ?? [];
  const dl = (c: number, pr: number | undefined) => (p?.has_data ? deltaOf(c, pr) : null);
  const ttf = fmtDuration(k?.hours_to_first_unlock.value); const bp = k?.buyers_participation;
  const cmp = (d: { text: string } | null | undefined) => d?.text;
  return (
    <div className="grid grid-cols-1 gap-6" data-testid="mkt-admin-visao">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-2"><label htmlFor="v-p" className="text-xs text-muted-foreground">Período</label><select id="v-p" className="hp-input w-auto" value={rid} onChange={(e) => setRid(e.target.value)}>{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <span className="text-[12px] text-muted-foreground hidden sm:inline">comparado com {r.pFrom.split("-").reverse().slice(0, 2).join("/")} a {r.pTo.split("-").reverse().slice(0, 2).join("/")}</span></div>
        <div role="group" aria-label="Origem dos dados" className="inline-flex gap-1"><button aria-pressed={mode === "real"} className={`hp-btn hp-btn-sm ${mode === "real" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("real")}>Dados reais</button><button aria-pressed={mode === "sandbox"} className={`hp-btn hp-btn-sm ${mode === "sandbox" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("sandbox")}>Simulações (teste)</button></div>
      </div>
      <p className="text-[12px] text-muted-foreground -mt-4" role="note">{mode === "sandbox" ? "Dados de TESTE (sandbox): não são receita nem operação reais." : "Somente pagamentos reais e oportunidades que não são demonstração. Sem provedor contratado, é esperado não haver dados."}</p>
      <State loading={cur.isLoading} error={cur.error} />
      {k && !k.has_data && <EmptyState icon={Layers} title={mode === "real" ? "Sem dados reais ainda" : "Sem simulações neste período"}>Os indicadores mostram “—” quando não há base; ausência de dados não é zero confirmado.</EmptyState>}
      {k && k.has_data && f && <>
        <BigNumbers items={[
          { label: "Receita recebida", value: brl(k.revenue_received.cents), note: `${NUM(k.revenue_received.orders)} recarga(s) paga(s)${k.revenue_received.reversed_cents > 0 ? ` · ${brl(k.revenue_received.reversed_cents)} revertidos` : ""}`, delta: dl(k.revenue_received.cents, p?.revenue_received.cents) },
          { label: "Créditos em circulação", value: NUM(k.credits_in_circulation.credits), note: `≈ ${brl(k.credits_in_circulation.value_cents)} · posição de hoje` },
          { label: "Contatos liberados", value: NUM(k.opportunities_acquired), note: `${NUM(k.opportunities_published)} oportunidade(s) publicada(s) no período`, delta: dl(k.opportunities_acquired, p?.opportunities_acquired) },
        ]} />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ChartCard title="Receita recebida" hint={`Pagamentos confirmados de recarga, por ${r.bucket === "day" ? "dia" : r.bucket === "week" ? "semana" : "mês"}`} summary={s.map((x) => `${x.bucket}: ${brl(Number(x.revenue_cents))}`).join("; ")}><BarSeries rows={s} bucket={r.bucket} dataKey="revenue_cents" name="Receita recebida" money /></ChartCard>
          <ChartCard title="Créditos emitidos e consumidos" hint="Entrou na carteira × virou contato" summary={s.map((x) => `${x.bucket}: emitidos ${x.credits_issued}, consumidos ${x.credits_consumed}`).join("; ")}><TwoLines rows={s} bucket={r.bucket} a={{ key: "credits_issued", name: "Emitidos" }} b={{ key: "credits_consumed", name: "Consumidos" }} /></ChartCard>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ChartCard title="Do cadastro ao contato" hint="Pessoas que chegaram em cada etapa no período"><Funnel steps={f.buyer_funnel} empty="Nenhum cadastro, recarga ou aquisição no período." /></ChartCard>
          <ChartCard title="Aproveitamento das oportunidades" hint="Do que foi publicado no período"><Funnel steps={f.opportunity_funnel} empty="Nenhuma oportunidade publicada no período." note={f.occupancy.value != null ? `Ocupação das vagas: ${pct(f.occupancy.value)} (${NUM(f.occupancy.numerator)} preenchidas ÷ ${NUM(f.occupancy.denominator)} oferecidas)` : undefined} /></ChartCard>
        </div>

        <RowList title="Outros indicadores" rows={[
          { label: "Créditos emitidos", value: NUM(k.credits_issued), note: cmp(dl(k.credits_issued, p?.credits_issued)) },
          { label: "Créditos consumidos", value: NUM(k.credits_consumed), note: `≈ ${brl(k.consumed_value_cents)} · base provável de reconhecimento (regra contábil a validar)` },
          { label: "Ticket médio da recarga", value: f.average_recharge.value_cents == null ? "—" : brl(Math.round(f.average_recharge.value_cents)), unavailable: f.average_recharge.value_cents == null, note: fp?.average_recharge.value_cents != null && f.average_recharge.value_cents != null ? cmp(deltaOf(f.average_recharge.value_cents, fp.average_recharge.value_cents, (n) => brl(Math.round(n)))) : undefined },
          { label: "Aproveitamento dos créditos", value: pct(f.credit_utilization.value), unavailable: f.credit_utilization.value == null, note: `${NUM(f.credit_utilization.numerator)} consumidos ÷ ${NUM(f.credit_utilization.denominator)} emitidos` },
          { label: "Ocupação das vagas", value: pct(f.occupancy.value), unavailable: f.occupancy.value == null, note: cmp(deltaPp(f.occupancy.value, fp?.occupancy.value)) },
          { label: "Tempo até o 1º desbloqueio", value: ttf.unit ? `${ttf.value} ${ttf.unit}` : ttf.value, unavailable: k.hours_to_first_unlock.value == null, note: k.hours_to_first_unlock.value == null ? "nenhuma oportunidade do período foi adquirida" : undefined },
          { label: "Solicitações de revisão", value: pct(k.review_rate.value), unavailable: k.review_rate.value == null, note: `${NUM(k.review_rate.numerator)} de ${NUM(k.review_rate.denominator)} aquisições` },
          { label: "Estornos em créditos", value: pct(k.refund_rate.value), unavailable: k.refund_rate.value == null, note: `${NUM(k.refund_rate.numerator)} de ${NUM(k.refund_rate.denominator)} aquisições` },
          { label: "Contatos que viraram avaliação", value: pct(f.conversion.evaluation_rate), unavailable: f.conversion.evaluation_rate == null, note: `${NUM(f.conversion.evaluations)} de ${NUM(f.conversion.acquired)}` },
          { label: "Contatos que viraram paciente", value: pct(f.conversion.conversion_rate), unavailable: f.conversion.conversion_rate == null, note: `${NUM(f.conversion.converted)} de ${NUM(f.conversion.acquired)} · depende do parceiro registrar no CRM` },
          { label: "Conversão por origem", value: k.conversion_by_origin.length === 0 ? "—" : k.conversion_by_origin.map((o) => `${ORIGIN[o.origin] ?? o.origin} ${o.converted} de ${o.acquired}`).join(" · "), unavailable: k.conversion_by_origin.length === 0 },
          { label: "Quem compra", value: bp && bp.distinct_buyers > 0 ? `${bp.partners_only} parceiro(s) · ${bp.academy_only} aluno(s) · ${bp.both} os dois` : "—", unavailable: !bp || bp.distinct_buyers === 0, note: "cada pessoa conta uma vez" },
          { label: "Custo de captação e margem", value: "—", unavailable: true, note: "custo de captação não é registrado" },
        ]} />
      </>}
    </div>
  );
};
export default Visao;
