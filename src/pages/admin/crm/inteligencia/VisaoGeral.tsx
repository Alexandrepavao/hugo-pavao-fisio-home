import { CalendarCheck, CircleDollarSign, Clock, Handshake, MessageCircle, Percent, Target, TrendingUp, Users, Wallet } from "lucide-react";
import { Badge, KpiGrid, LevelSection, State, StatCard } from "@/lib/ui";
import type { Kpi } from "./api";
import type { TabCtx } from "./Contexto";
import { delta, kpiBasis, kpiCaveat, kpiText, nfInt } from "./fmt";

const VisaoGeral = (c: TabCtx) => {
  const k = c.kpis; const p = c.prevKpis;
  if (c.loading || c.error || !k) return <State loading={c.loading} error={c.error} />;
  const card = (label: string, kp: Kpi, prev: Kpi | undefined, icon: typeof Users, o: { lower?: boolean; kind?: Parameters<TabCtx["openRecords"]>[0]; level?: "hero" | "summary" } = {}) => (
    <StatCard key={label} label={label} value={kpiText(kp, c.currency)} icon={icon} level={o.level ?? "summary"}
      basis={kpiBasis(kp)} caveat={kpiCaveat(kp)} delta={c.prev ? delta(kp.value, prev?.value, o.lower) : null}
      onClick={o.kind ? () => c.openRecords(o.kind!) : undefined} action={o.kind ? "Ver registros" : undefined} status={kp.state === "amostra_pequena" ? "Amostra pequena" : undefined} />
  );
  return (
    <div className="space-y-6" data-testid="biz-visao">
      {c.currency !== "BRL" && <Badge tone="warning">Moeda da conta: {c.currency}</Badge>}
      <LevelSection level="summary" title="Resultado comercial do período" hint="Cada número mostra, no balão (i), a fórmula, a fonte e a base. Clique nos cartões com seta para ver os registros que o compõem.">
        <KpiGrid>
          {card("Leads", k.funil.leads, p?.funil.leads, Users, { kind: "lead" })}
          {card("Conversas iniciadas", k.funil.conversas, p?.funil.conversas, MessageCircle, { kind: "conversation" })}
          {card("Agendamentos", k.funil.agendamentos, p?.funil.agendamentos, CalendarCheck, { kind: "scheduled" })}
          {card("Contratos fechados", k.funil.contratos, p?.funil.contratos, Handshake, { kind: "won" })}
          {card("Conversão lead → contrato", k.conversao.lead_para_contrato, p?.conversao.lead_para_contrato, Percent)}
          {card("Primeira resposta (mediana)", k.atendimento.primeira_resposta_horas, p?.atendimento.primeira_resposta_horas, Clock, { lower: true })}
        </KpiGrid>
      </LevelSection>
      <LevelSection level="summary" title="Custo e retorno" hint="O ROAS usa SOMENTE o investimento em mídia. O indicador sobre custos monitorados (mídia + mensagens) é outro e aparece separado.">
        <KpiGrid>
          {card("Investimento em mídia", k.custos.midia, p?.custos.midia, Wallet, { lower: true })}
          {card("Custo por lead (CPL)", k.custo_por_etapa.cpl, p?.custo_por_etapa.cpl, Target, { lower: true })}
          {card("CAC de mídia", k.aquisicao.cac_midia, p?.aquisicao.cac_midia, Target, { lower: true })}
          {card("CAC com custos monitorados", k.aquisicao.cac_monitorado, p?.aquisicao.cac_monitorado, Target, { lower: true })}
          {card("Receita contratada (creditável, origem paga)", k.retorno.receita_creditavel_paga, p?.retorno.receita_creditavel_paga, CircleDollarSign, { kind: "sale" })}
          {card("Receita recebida (creditável, origem paga)", k.retorno.receita_recebida_paga, p?.retorno.receita_recebida_paga, CircleDollarSign, { kind: "sale" })}
          {card("ROAS contratado (só mídia)", k.retorno.roas_contratado, p?.retorno.roas_contratado, TrendingUp)}
          {card("ROAS recebido (só mídia)", k.retorno.roas_recebido, p?.retorno.roas_recebido, TrendingUp)}
          {card("Receita sobre custos monitorados", k.retorno.receita_sobre_custos_monitorados, p?.retorno.receita_sobre_custos_monitorados, TrendingUp)}
          {card("ROI sobre custos monitorados", k.retorno.roi, p?.retorno.roi, TrendingUp)}
        </KpiGrid>
      </LevelSection>
      <aside className="hp-card p-4 text-sm space-y-1.5" aria-label="Como ler estes números">
        <p className="font-semibold">Como ler</p>
        <p className="text-muted-foreground">Funil e custos por etapa seguem a <b>coorte</b>: leads <b>criados</b> no período e o que aconteceu com eles depois. Receita e CAC seguem o <b>evento</b>: vendas confirmadas no período.</p>
        <p className="text-muted-foreground">Origem pela regra “{k.model === "last_paid_touch" ? "último toque pago" : k.model}” em janela de {k.window_days} dias. Renovações e vendas adicionais são <b>receita da base</b> e não são creditadas a anúncio.</p>
        <p className="text-muted-foreground">Custos monitorados: mídia e mensagens ({nfInt.format(k.custos.mensagens.n ?? 0) === "0" ? "sem mensagens com custo no período" : "com custo conhecido"}). IA e outros custos ainda não são monitorados, por isso o <b>CAC completo</b> não é exibido.</p>
      </aside>
    </div>
  );
};
export default VisaoGeral;
