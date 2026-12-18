import { Link } from "react-router-dom";
import { Badge, State, Table, Td } from "@/lib/ui";
import { ChartCard, tooltipStyle } from "@/lib/IndicatorCharts";
import { Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from "recharts";
import { useBreakdown, type BreakdownRow, type Dim, type Filters } from "./api";
import { MICROS, fmtInt, fmtMoney } from "./format";

const NAVY = "hsl(var(--primary))"; const SLATE = "hsl(213 26% 62%)";

/** Tabela de custos por uma dimensão. `onPick` abre o recorte (filtra a tela inteira por aquela linha). */
const Breakdown = ({ dim, title, hint, filters, currency, onPick, link, testid }: {
  dim: Dim; title: string; hint: string; filters: Filters; currency: string; onPick?: (r: BreakdownRow) => void; link?: (r: BreakdownRow) => string; testid: string;
}) => {
  const q = useBreakdown(dim, filters); const rows = q.data ?? [];
  const chart = rows.slice(0, 8).map((r) => ({ label: r.label.length > 22 ? `${r.label.slice(0, 21)}…` : r.label, valor: r.micros / MICROS, full: r.label }));
  return (
    <section className="grid gap-3" aria-label={title} data-testid={testid}>
      <div><h3 className="text-[0.9375rem] font-bold">{title}</h3><p className="text-xs text-muted-foreground">{hint}</p></div>
      <State loading={q.isLoading} error={q.error} empty={!q.isLoading && !q.error && rows.length === 0} emptyText="Nenhuma mensagem com custo no período." />
      {rows.length > 0 && dim !== "conversation" && (
        <ChartCard title="Maiores custos" height={Math.max(150, chart.length * 34)} isEmpty={false}>
          <BarChart data={chart} layout="vertical" margin={{ top: 0, right: 12, left: 4, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--chart-grid))" horizontal={false} />
            <XAxis type="number" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v: number) => `R$ ${v.toLocaleString("pt-BR")}`} />
            <YAxis type="category" dataKey="label" fontSize={11} tickLine={false} axisLine={false} width={120} />
            <Tooltip {...tooltipStyle} formatter={(v: number) => [fmtMoney(v * MICROS, currency), "Custo"]} labelFormatter={(_l, p) => (p?.[0]?.payload as { full?: string } | undefined)?.full ?? ""} />
            <Bar dataKey="valor" radius={[0, 6, 6, 0]} maxBarSize={22}>{chart.map((c, i) => <Cell key={c.full} fill={i === 0 ? NAVY : SLATE} />)}</Bar>
          </BarChart>
        </ChartCard>
      )}
      {rows.length > 0 && (
        <Table head={[dim === "attendant" ? "Atendente" : dim === "unit" ? "Unidade" : dim === "lead" ? "Lead" : "Conversa", "Mensagens", "Gratuitas", "Tarifadas", "Desconhecidas", "Custo", "Médio / conversa"]} right={[1, 2, 3, 4, 5, 6]}>
          {rows.map((r) => (
            <tr key={r.key ?? r.label} data-testid={`${testid}-row`}>
              <Td>
                {link && r.key ? <Link to={link(r)} className="text-accent hover:underline font-medium">{r.label}</Link>
                  : onPick && r.key ? <button type="button" className="text-accent hover:underline font-medium text-left" onClick={() => onPick(r)} title="Filtrar a tela por esta linha">{r.label}</button> : r.label}
              </Td>
              <Td num>{fmtInt(r.n)}</Td><Td num>{fmtInt(r.free)}</Td><Td num>{fmtInt(r.charged)}</Td>
              <Td num>{r.unknown > 0 ? <Badge tone="warning">{fmtInt(r.unknown)}</Badge> : "0"}</Td>
              <Td num><b>{fmtMoney(r.micros, currency)}</b></Td>
              <Td num>{r.conversations > 0 ? fmtMoney(Math.round(r.micros / r.conversations), currency) : "—"}</Td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
};

export const AtendentesTab = ({ filters, currency, onUser }: { filters: Filters; currency: string; onUser: (id: string) => void }) => (
  <div className="grid gap-8" data-testid="custos-atendimento">
    <Breakdown dim="attendant" title="Por atendente" hint="Quem enviou a mensagem. Avisos automáticos e mensagens sem autor ficam em “Sem atendente”. Clique no nome para filtrar." filters={filters} currency={currency} onPick={(r) => r.key && onUser(r.key)} testid="custos-attendant" />
  </div>
);

export const UnidadesTab = ({ filters, currency, onUnit }: { filters: Filters; currency: string; onUnit: (id: string) => void }) => (
  <div className="grid gap-8" data-testid="custos-unidades">
    <Breakdown dim="unit" title="Por unidade" hint="Unidade da conversa que originou a mensagem. Clique no nome para filtrar." filters={filters} currency={currency} onPick={(r) => r.key && onUnit(r.key)} testid="custos-unit" />
  </div>
);

export const LeadsTab = ({ filters, currency }: { filters: Filters; currency: string }) => (
  <div className="grid gap-8" data-testid="custos-leads">
    <Breakdown dim="lead" title="Por lead (pessoa)" hint="Os 50 maiores custos do período. O nome abre a conversa dessa pessoa." filters={filters} currency={currency} link={(r) => `/admin/crm/conversas?pessoa=${r.key}`} testid="custos-lead" />
    <Breakdown dim="conversation" title="Por conversa" hint="Os 50 maiores custos do período. O nome abre a conversa no HP Chat." filters={filters} currency={currency} link={(r) => `/admin/crm/conversas?c=${r.key}`} testid="custos-conversation" />
  </div>
);
