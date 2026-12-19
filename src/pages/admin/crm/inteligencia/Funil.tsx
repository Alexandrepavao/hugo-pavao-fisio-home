import { State, Table, Td } from "@/lib/ui";
import type { RecKind } from "./api";
import type { TabCtx } from "./Contexto";
import { fmtNum, kpiText } from "./fmt";

const Funil = (c: TabCtx) => {
  const k = c.kpis; if (c.loading || c.error || !k) return <State loading={c.loading} error={c.error} />;
  const steps: { key: string; label: string; v: number | null; kind: RecKind | null; cost: typeof k.custo_por_etapa.cpl | null; why?: string }[] = [
    { key: "leads", label: "Leads", v: k.funil.leads.value, kind: "lead", cost: k.custo_por_etapa.cpl },
    { key: "conv", label: "Conversas iniciadas", v: k.funil.conversas.value, kind: "conversation", cost: k.custo_por_etapa.custo_por_conversa },
    { key: "qual", label: "Qualificados", v: k.funil.qualificados.value, kind: "qualified", cost: k.custo_por_etapa.custo_por_qualificado, why: k.funil.qualificados.state === "nao_configurado" ? "Defina em Marketing quais etapas do funil significam “qualificado”." : undefined },
    { key: "ag", label: "Agendamentos", v: k.funil.agendamentos.value, kind: "scheduled", cost: k.custo_por_etapa.custo_por_agendamento },
    { key: "comp", label: "Comparecimentos", v: k.funil.comparecimentos.value, kind: "attended", cost: k.custo_por_etapa.custo_por_comparecimento },
    { key: "ctr", label: "Contratos fechados", v: k.funil.contratos.value, kind: "won", cost: null },
  ];
  const max = Math.max(1, ...steps.map((s) => s.v ?? 0));
  return (
    <div className="space-y-5" data-testid="biz-funil">
      <section className="hp-card p-4" aria-label="Funil comercial">
        <h3 className="font-semibold mb-1">Funil comercial</h3>
        <p className="text-sm text-muted-foreground mb-4">Coorte: leads criados no período e o que aconteceu com eles depois. As etapas não são sequenciais obrigatórias (um lead pode agendar sem conversa registrada), por isso a porcentagem é sobre o total de leads.</p>
        <ol className="space-y-2">
          {steps.map((s, i) => {
            const base = steps[0].v;
            const rate = i > 0 && s.v !== null && base ? s.v / base : null;
            return (
              <li key={s.key} className="grid grid-cols-[minmax(6rem,11rem)_1fr_auto] items-center gap-3 text-sm">
                <span className="font-medium">{s.label}</span>
                <button type="button" disabled={!s.kind || s.v === null} onClick={() => s.kind && c.openRecords(s.kind)} className="text-left disabled:cursor-default" aria-label={`Ver registros: ${s.label}`}>
                  <div className="h-6 rounded bg-muted overflow-hidden"><div className="h-full rounded" style={{ width: `${s.v === null ? 0 : Math.max(2, (s.v / max) * 100)}%`, background: "hsl(var(--primary))" }} /></div>
                </button>
                <span className="tabular text-right"><b>{s.v === null ? "—" : fmtNum(s.v)}</b>{rate !== null && <span className="block text-xs text-muted-foreground">{fmtNum(rate * 100, 0)}% dos leads</span>}</span>
                {s.why && <p className="col-span-3 text-xs text-muted-foreground -mt-1">{s.why}</p>}
              </li>
            );
          })}
        </ol>
        <p className="text-xs text-muted-foreground mt-3">Perdidas no período: <b>{kpiText(k.funil.perdidas)}</b> · <button type="button" className="text-accent hover:underline" onClick={() => c.openRecords("lost")}>ver registros</button></p>
      </section>
      <section aria-label="Custo por etapa">
        <h3 className="font-semibold mb-2">Custo por etapa (somente mídia no numerador)</h3>
        <Table head={["Etapa", "Quantidade", "Custo por etapa", "Situação"]} right={[1, 2]}>
          {steps.filter((s) => s.cost).map((s) => (
            <tr key={s.key}><Td>{s.label}</Td><Td num>{s.v === null ? "—" : fmtNum(s.v)}</Td><Td num>{kpiText(s.cost!, c.currency)}</Td>
              <Td className="text-xs text-muted-foreground">{s.cost!.state === "ok" ? "ok" : s.cost!.state === "amostra_pequena" ? `amostra pequena (${s.cost!.n})` : s.cost!.note ?? s.cost!.state.replace(/_/g, " ")}</Td></tr>
          ))}
        </Table>
        <p className="text-xs text-muted-foreground mt-2">Mídia = investimento dos anúncios no período e no recorte escolhido; filtros que não se aplicam à verba (atendente, canal, origem…) mostram “não se aplica ao filtro” em vez de ratear.</p>
      </section>
    </div>
  );
};
export default Funil;
