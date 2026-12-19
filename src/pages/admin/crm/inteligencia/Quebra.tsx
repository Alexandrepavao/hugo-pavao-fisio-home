import { Badge, KpiGrid, LevelSection, State, StatCard, Table, Td } from "@/lib/ui";
import { useBreakdown, useRevenue, type Dim, type Kpi } from "./api";
import type { TabCtx } from "./Contexto";
import { fmtCents, fmtMoney, fmtNum, kpiBasis, kpiCaveat, kpiText } from "./fmt";

const Quebrado = ({ dim, c, title, hint }: { dim: Dim; c: TabCtx; title: string; hint?: string }) => {
  const b = useBreakdown(dim, c.q); const d = b.data;
  return (
    <section aria-label={title} data-testid={`biz-quebra-${dim}`}>
      <h3 className="font-semibold mb-1">{title}</h3>{hint && <p className="text-sm text-muted-foreground mb-2">{hint}</p>}
      <State loading={b.isLoading} error={b.error} empty={!!d && d.rows.length === 0} emptyText="Nenhum lead criado neste período e recorte." />
      {d && d.rows.length > 0 && (
        <Table head={["", "Leads", "Sem resposta", "1ª resposta (mediana)", "Conversas", "Qualif.", "Agend.", "Compar.", "Contratos", "Perdidas", "Conversão", "Receita contratada", "Receita recebida"]} right={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]}>
          {d.rows.map((r) => (
            <tr key={r.key ?? "none"}><Td className="font-medium">{r.name}</Td><Td num>{fmtNum(r.leads)}</Td><Td num>{r.without_first_response > 0 ? <Badge tone="warning">{r.without_first_response}</Badge> : "0"}</Td>
              <Td num>{r.first_response_hours === null ? "—" : r.first_response_hours < 1 ? `${fmtNum(r.first_response_hours * 60)} min` : `${fmtNum(r.first_response_hours, 1)} h`}</Td>
              <Td num>{fmtNum(r.conversations)}</Td><Td num>{fmtNum(r.qualified)}</Td><Td num>{fmtNum(r.scheduled)}</Td><Td num>{fmtNum(r.attended)}</Td><Td num>{fmtNum(r.contracts)}</Td><Td num>{fmtNum(r.lost)}</Td>
              <Td num>{r.conversion === null ? "—" : `${fmtNum(r.conversion * 100, 1)}%`}</Td><Td num>{r.contracted_micros === null ? "—" : fmtMoney(r.contracted_micros)}</Td><Td num>{r.received_micros === null ? "—" : fmtMoney(r.received_micros)}</Td></tr>
          ))}
        </Table>)}
      {d && <ul className="text-xs text-muted-foreground mt-2 list-disc pl-4 space-y-0.5">{d.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </section>
  );
};
const cards = (c: TabCtx, items: [string, Kpi | undefined][]) => (
  <KpiGrid>{items.map(([l, k]) => k && <StatCard key={l} label={l} value={kpiText(k, c.currency)} basis={kpiBasis(k)} caveat={kpiCaveat(k)} status={k.state === "amostra_pequena" ? "Amostra pequena" : undefined} />)}</KpiGrid>
);

export const Atendimento = (c: TabCtx) => !c.kpis ? <State loading={c.loading} error={c.error} /> : (
  <div className="space-y-6" data-testid="biz-atendimento">
    <LevelSection level="summary" title="Velocidade e cobertura do atendimento" hint="Mediana, não média: poucos casos muito lentos não distorcem o número.">
      {cards(c, [["Primeira resposta (mediana)", c.kpis.atendimento.primeira_resposta_horas], ["Até o 1º agendamento (mediana)", c.kpis.atendimento.tempo_ate_agendar_horas], ["Lead → agendamento", c.kpis.conversao.lead_para_agendamento], ["Lead → contrato", c.kpis.conversao.lead_para_contrato]])}
    </LevelSection>
    <Quebrado dim="owner" c={c} title="Por atendente (responsável da oportunidade)" hint="Leads sem responsável aparecem juntos. “Sem resposta” = leads sem a primeira resposta registrada." />
    <Quebrado dim="channel" c={c} title="Por canal" />
  </div>
);
export const Agendamentos = (c: TabCtx) => !c.kpis ? <State loading={c.loading} error={c.error} /> : (
  <div className="space-y-6" data-testid="biz-agendamentos">
    <LevelSection level="summary" title="Agendamentos e comparecimento">
      {cards(c, [["Lead → agendamento", c.kpis.conversao.lead_para_agendamento], ["Agendamento → comparecimento", c.kpis.conversao.agendamento_para_comparecimento], ["Faltas (no-show)", c.kpis.conversao.no_show], ["Custo por agendamento", c.kpis.custo_por_etapa.custo_por_agendamento], ["Custo por comparecimento", c.kpis.custo_por_etapa.custo_por_comparecimento], ["Renovação", c.kpis.conversao.renovacao]])}
    </LevelSection>
    <Quebrado dim="unit" c={c} title="Por unidade" />
  </div>
);
interface RevView { cents?: number | null; definition?: string; creditable_cents?: number | null; creditable_note?: string; net_cents?: number | null; mrr_end_cents?: number | null; overdue_cents?: number | null; rate?: number | null; by_class?: Record<string, number> }
const Linha = ({ l, v, def }: { l: string; v: string; def: string }) => <tr><Td className="font-medium">{l}</Td><Td num>{v}</Td><Td className="text-xs text-muted-foreground">{def}</Td></tr>;
export const Receita = (c: TabCtx) => {
  const r = useRevenue(c.q); const d = r.data as unknown as ({ has_data: boolean } & Record<string, RevView>) | undefined;
  if (!c.kpis) return <State loading={c.loading} error={c.error} />;
  return (
    <div className="space-y-6" data-testid="biz-receita">
      <LevelSection level="summary" title="Retorno do investimento" hint="ROAS: somente mídia no denominador. LTV, payback e LTV/CAC dependem de histórico e mostram o estado quando faltam dados.">
        {cards(c, [["ROAS contratado (só mídia)", c.kpis.retorno.roas_contratado], ["ROAS recebido (só mídia)", c.kpis.retorno.roas_recebido], ["Receita sobre custos monitorados", c.kpis.retorno.receita_sobre_custos_monitorados], ["ROI", c.kpis.retorno.roi], ["Ticket médio", c.kpis.retorno.ticket_medio], ["LTV realizado", c.kpis.retorno.ltv_realizado], ["LTV projetado", c.kpis.retorno.ltv_projetado], ["LTV / CAC", c.kpis.retorno.ltv_cac], ["Payback", c.kpis.retorno.payback_meses], ["CAC de mídia", c.kpis.aquisicao.cac_midia], ["CAC com custos monitorados", c.kpis.aquisicao.cac_monitorado], ["CAC completo", c.kpis.aquisicao.cac_completo]])}
      </LevelSection>
      <section aria-label="Visões da receita">
        <h3 className="font-semibold mb-1">Visões da receita — não se somam</h3>
        <p className="text-sm text-muted-foreground mb-2">Contratada é compromisso fechado; recebida é dinheiro que entrou. Somar as duas contaria o mesmo valor duas vezes.</p>
        <State loading={r.isLoading} error={r.error} />
        {d && (
          <Table head={["Visão", "Valor", "Definição"]} right={[1]}>
            <Linha l="Contratada" v={fmtCents(d.contratada?.cents)} def={d.contratada?.definition ?? ""} />
            <Linha l="  · creditável a campanhas" v={fmtCents(d.contratada?.creditable_cents)} def={d.contratada?.creditable_note ?? ""} />
            <Linha l="Recebida (líquida)" v={fmtCents(d.recebida?.net_cents)} def={d.recebida?.definition ?? ""} />
            <Linha l="Por competência" v={fmtCents(d.competencia?.cents)} def={d.competencia?.definition ?? ""} />
            <Linha l="Recorrente (MRR)" v={fmtCents(d.recorrente?.mrr_end_cents)} def={d.recorrente?.definition ?? ""} />
            <Linha l="Projetada" v={fmtCents(d.projetada?.cents)} def={d.projetada?.definition ?? ""} />
            <Linha l="Cancelada" v={fmtCents(d.cancelada?.cents)} def={d.cancelada?.definition ?? ""} />
            <Linha l="Estornos" v={fmtCents(d.estornos?.cents)} def={d.estornos?.definition ?? ""} />
            <Linha l="Inadimplência (saldo vencido)" v={`${fmtCents(d.inadimplencia?.overdue_cents)}${d.inadimplencia?.rate != null ? ` · ${fmtNum(d.inadimplencia.rate * 100, 1)}%` : ""}`} def={d.inadimplencia?.definition ?? ""} />
            <Linha l="Margem de contribuição (parcial)" v={fmtCents(d.margem_contribuicao?.cents)} def={d.margem_contribuicao?.definition ?? ""} />
          </Table>)}
        {d && !d.has_data && <p className="text-sm text-muted-foreground mt-2">Ainda não há vendas, pagamentos nem contratos neste período: os valores aparecem como “sem dados”, nunca como zero.</p>}
      </section>
      {d?.contratada?.by_class && Object.keys(d.contratada.by_class).length > 0 && (
        <section aria-label="Receita por classe"><h3 className="font-semibold mb-2">Receita contratada por tipo de venda</h3>
          <Table head={["Tipo", "Valor contratado", "Creditável a anúncio?"]} right={[1]}>
            {Object.entries(d.contratada.by_class as Record<string, number>).map(([k, v]) => <tr key={k}><Td>{({ aquisicao: "Aquisição", reativacao: "Reativação", remarketing: "Remarketing", renovacao: "Renovação", venda_adicional: "Venda adicional" } as Record<string, string>)[k] ?? k}</Td><Td num>{fmtCents(v)}</Td><Td>{["aquisicao", "reativacao", "remarketing"].includes(k) ? "Sim" : "Não — receita da base"}</Td></tr>)}
          </Table></section>)}
      <Quebrado dim="product" c={c} title="Por produto / serviço" />
      <Quebrado dim="customer_type" c={c} title="Por tipo de paciente (novo × retorno)" />
    </div>
  );
};
