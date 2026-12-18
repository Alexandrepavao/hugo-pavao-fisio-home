import { useState } from "react";
import { Badge, State, Table, Td } from "@/lib/ui";
import { useRates, type RateRow } from "./api";
import { categoryLabel, fmtDay, fmtInt, fmtRate } from "./format";

const situacao = (r: RateRow) => (r.current ? <Badge tone="success">Vigente</Badge> : r.future ? <Badge tone="info">Futura</Badge> : <Badge tone="neutral">Encerrada</Badge>);
const faixa = (r: RateRow) => (r.rate_type === "list" ? "tarifa única" : `a partir de ${fmtInt(r.tier_from)}${r.tier_to ? ` até ${fmtInt(r.tier_to)}` : " em diante"} mensagens`);
const vig = (r: RateRow) => `${fmtDay(r.valid_from, true)} → ${r.valid_to ? fmtDay(r.valid_to, true) : "em aberto"}`;

/** Tarifas oficiais da Meta (histórico versionado, nunca sobrescrito). Mudar uma tarifa no futuro não altera nenhum custo já registrado. */
const Tarifas = () => {
  const q = useRates(); const [view, setView] = useState<"vigentes" | "futuras" | "historico">("vigentes");
  const d = q.data; const rates = d?.rates ?? [];
  const rows = rates.filter((r) => (view === "vigentes" ? r.current : view === "futuras" ? r.future : !r.current && !r.future));
  const count = { vigentes: rates.filter((r) => r.current).length, futuras: rates.filter((r) => r.future).length, historico: rates.filter((r) => !r.current && !r.future).length };
  const src = (id: string) => d?.sources.find((s) => s.id === id);
  return (
    <div className="grid gap-6" data-testid="custos-tarifas">
      <div className="hp-card p-4 text-sm">
        <b>Como as tarifas funcionam.</b> O HP Chat usa a tabela oficial da Meta em reais. Cada mensagem guarda a tarifa e a vigência usadas no momento do cálculo e <b>não é recalculada</b> quando uma tabela nova entra — por isso o histórico do mês passado continua exatamente como foi registrado.
        Mercados cadastrados: {(d?.markets ?? []).map((m) => `${m.market} (+${m.prefix})`).join(", ") || "—"}. Um destino fora dos mercados cadastrados aparece como <b>custo desconhecido</b>, não como gratuito.
      </div>
      <State loading={q.isLoading} error={q.error} />
      {d && (<>
        <div role="tablist" aria-label="Situação da tarifa" className="flex gap-2 flex-wrap">
          {([["vigentes", "Vigentes"], ["futuras", "Futuras"], ["historico", "Histórico"]] as const).map(([k, l]) => (
            <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setView(k)} data-testid={`tarifas-${k}`}
              className={`px-3 h-9 rounded-full text-sm font-medium border ${view === k ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>{l} <span className="opacity-70">({count[k]})</span></button>
          ))}
        </div>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">{view === "futuras" ? "Nenhuma tarifa futura cadastrada. Uma tabela nova da Meta entra pela importação, com a data em que passa a valer." : "Nada para mostrar."}</p> : (
          <Table head={["Mercado", "Categoria", "Faixa", "Preço por mensagem", "Vigência", "Situação", "Fonte"]} right={[3]}>
            {rows.map((r) => (
              <tr key={r.id} data-testid="tarifa-row">
                <Td>{r.market}</Td><Td>{categoryLabel(r.category)}</Td><Td>{faixa(r)}</Td><Td num><b>{fmtRate(r.price_micros, r.currency)}</b></Td><Td>{vig(r)}</Td><Td>{situacao(r)}</Td>
                <Td className="text-xs text-muted-foreground">{src(r.source_id)?.file_name ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        )}
        <section aria-label="Arquivos de origem">
          <h3 className="text-[0.9375rem] font-bold mb-2">Arquivos oficiais importados</h3>
          <Table head={["Arquivo", "Moeda", "Vale a partir de", "Baixado em", "Impressão digital (SHA-256)"]}>
            {d.sources.map((s) => (
              <tr key={s.id} data-testid="tarifa-fonte">
                <Td><b className="text-sm break-all">{s.file_name}</b>{s.note && <span className="block text-xs text-muted-foreground">{s.note}</span>}</Td><Td>{s.currency}</Td><Td>{fmtDay(s.effective_from, true)}</Td><Td>{fmtDay(s.retrieved_on, true)}</Td>
                <Td className="font-mono text-[11px] break-all text-muted-foreground">{s.sha256}</Td>
              </tr>
            ))}
          </Table>
        </section>
      </>)}
    </div>
  );
};
export default Tarifas;
