import { useState } from "react";
import { Search } from "lucide-react";
import { Badge, EmptyState, State, inputCls } from "@/lib/ui";
import { useJourney, usePeopleSearch } from "./api";
import { fmtCents, fmtDateTime, fmtMoney, fmtNum } from "./fmt";

const KIND_TONE: Record<string, "info" | "success" | "warning" | "danger" | "neutral" | "gold"> = {
  touch: "info", ad_click: "info", whatsapp_entry: "info", signup: "neutral", opportunity: "neutral", first_response: "success", stage: "neutral", lost: "danger",
  appointment: "gold", confirmed: "gold", attended: "success", no_show: "danger", cancelled: "warning", plan_start: "success", proposal: "gold", sale: "success", sale_cancelled: "danger", contract: "success", payment: "success", refund: "warning",
};
const fmtH = (h: number | null) => (h === null ? "—" : h < 1 ? `${fmtNum(h * 60)} min` : `${fmtNum(h, 1)} h`);

/** Jornada comercial do paciente: linha do tempo integrada com os eventos dos módulos. SEM dados clínicos (prontuário, exame, diagnóstico). */
const Jornada = ({ person, setPerson }: { person: { id: string; name: string } | null; setPerson: (p: { id: string; name: string } | null) => void }) => {
  const [term, setTerm] = useState(""); const s = usePeopleSearch(term); const j = useJourney(person?.id ?? null); const d = j.data; const m = d?.metrics;
  return (
    <div className="space-y-5" data-testid="biz-jornada">
      <section className="hp-card p-3" aria-label="Escolher paciente">
        <label htmlFor="biz-pessoa" className="block text-xs text-muted-foreground mb-1">Buscar paciente ou lead pelo nome</label>
        <div className="relative max-w-md"><Search size={15} aria-hidden className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input id="biz-pessoa" className={`${inputCls} pl-8`} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Digite ao menos 2 letras" autoComplete="off" /></div>
        {s.data && s.data.length > 0 && term.trim().length >= 2 && (
          <ul className="mt-2 divide-y border rounded-md max-w-md" role="listbox" aria-label="Resultados">
            {s.data.map((p) => <li key={p.id}><button type="button" className="w-full text-left px-3 py-2 hover:bg-muted text-sm" onClick={() => { setPerson({ id: p.id, name: p.full_name }); setTerm(""); }}>{p.full_name}</button></li>)}
          </ul>)}
        {s.data && s.data.length === 0 && term.trim().length >= 2 && <p className="text-xs text-muted-foreground mt-2">Ninguém encontrado com esse nome.</p>}
      </section>
      {!person && <EmptyState title="Escolha uma pessoa para ver a jornada comercial">Toques de origem, conversa, primeira resposta, agendamentos, venda, contrato e pagamentos em uma linha do tempo. Nenhum dado clínico é lido.</EmptyState>}
      {person && (<>
        <State loading={j.isLoading} error={j.error} />
        {d && m && (<>
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-semibold">{person.name}</h3><Badge tone="neutral">Jornada comercial</Badge><button type="button" className="text-accent text-sm hover:underline ml-auto" onClick={() => setPerson(null)}>Escolher outra pessoa</button></div>
          <ul className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Tempos e valores da jornada">
            {[["Primeira resposta", fmtH(m.first_response_hours)], ["Até o 1º agendamento", fmtH(m.first_schedule_hours)], ["Até o 1º atendimento", m.first_attendance_days === null ? "—" : `${fmtNum(m.first_attendance_days, 1)} dias`], ["Até fechar", m.close_days === null ? "—" : `${fmtNum(m.close_days, 1)} dias`],
              ["Até o 1º pagamento", m.first_payment_days === null ? "—" : `${fmtNum(m.first_payment_days, 1)} dias`], ["Receita contratada", m.revenue.contracted_cents === 0 ? "sem vendas" : fmtCents(m.revenue.contracted_cents)], ["Receita recebida (líquida)", m.revenue.received_net_cents === 0 && m.revenue.contracted_cents === 0 ? "sem pagamentos" : fmtCents(m.revenue.received_net_cents)],
              ["Custo de mensagens", m.costs.messages_micros === 0 && m.costs.messages_unknown_items === 0 ? "sem mensagens com custo" : `${fmtMoney(m.costs.messages_micros)}${m.costs.messages_unknown_items ? ` + ${m.costs.messages_unknown_items} sem custo conhecido` : ""}`], ["Mídia por lead (estimado)", m.costs.media_per_lead_micros_estimated === null ? "sem dados" : fmtMoney(m.costs.media_per_lead_micros_estimated)]].map(([l, v]) => (
              <li key={l} className="hp-card p-3 list-none min-w-0"><p className="text-xs text-muted-foreground">{l}</p><p className="font-semibold tabular break-words">{v}</p></li>))}
          </ul>
          <p className="text-xs text-muted-foreground">Responsável(is): {m.owners.length ? m.owners.join(", ") : "sem responsável registrado"} · Mídia por lead é ESTIMADA (gasto da campanha ÷ oportunidades atribuídas). Contratada e recebida são medidas diferentes e não se somam.</p>
          <section aria-label="Linha do tempo"><h4 className="font-semibold mb-2">Linha do tempo</h4>
            {d.events.length === 0 ? <EmptyState title="Sem eventos comerciais registrados para esta pessoa." /> : (
              <ol className="relative border-l border-border ml-2 space-y-3" data-testid="biz-timeline">
                {d.events.map((e, i) => (
                  <li key={`${e.at}-${i}`} className="ml-4"><span aria-hidden className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-primary" />
                    <p className="text-xs text-muted-foreground">{fmtDateTime(e.at)}</p>
                    <p className="text-sm"><Badge tone={KIND_TONE[e.kind] ?? "neutral"}>{e.kind.replace(/_/g, " ")}</Badge> <span className="ml-1">{e.label}</span></p>
                  </li>))}
              </ol>)}
          </section>
          <section aria-label="Histórico de origem"><h4 className="font-semibold mb-2">Histórico de origem (toques)</h4>
            {m.origin_history.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum toque de marketing registrado — a origem original é preservada quando houver.</p> : (
              <ul className="text-sm space-y-1">{m.origin_history.map((o, i) => <li key={i}>{fmtDateTime(o.at)} · {o.tipo}{o.plataforma ? ` · ${o.plataforma}` : ""} · {o.pago ? <Badge tone="info">paga</Badge> : <Badge>não paga</Badge>}{o.campanha ? ` · ${o.campanha}` : ""}</li>)}</ul>)}
          </section>
          <p className="text-xs text-muted-foreground">{d.privacy}</p>
        </>)}
      </>)}
    </div>
  );
};
export default Jornada;
