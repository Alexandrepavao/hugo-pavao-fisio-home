import { useMemo, useState } from "react";
import { ReceiptText } from "lucide-react";
import { brl, fmtDateTime } from "@/lib/format";
import { Badge, EmptyState, FilterBar, FilterField, State, inputCls } from "@/lib/ui";
import { ENTRY, NUM, ORDER_ST, useLedger, type LedgerRow } from "./data";

const detail = (r: LedgerRow): string => {
  if (r.entry_type === "recharge") return `${r.package_name ?? "Recarga"}${r.order_amount_cents != null ? ` · ${brl(r.order_amount_cents)}` : ""}`;
  if (r.opportunity_label) return r.opportunity_label;
  return r.reason ?? "";
};
const status = (r: LedgerRow): string => r.order_id ? (ORDER_ST[r.order_status ?? ""] ?? r.order_status ?? "") : r.purchase_id ? (r.purchase_status === "refunded" ? "Estornada" : "Concluída") : "Lançado";

/** Extrato: o histórico é imutável — correções aparecem como novos lançamentos (estorno, ajuste), nunca como edição. */
export const Extrato = () => {
  const q = useLedger(); const [type, setType] = useState("");
  const rows = useMemo(() => (q.data ?? []).filter((r) => !type || r.entry_type === type), [q.data, type]);
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="mkt-extrato">
      <FilterBar><FilterField label="Tipo de movimento" htmlFor="ex-t"><select id="ex-t" className={inputCls} value={type} onChange={(e) => setType(e.target.value)}><option value="">Todos</option>{Object.entries(ENTRY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField></FilterBar>
      <State loading={q.isLoading} error={q.error} />
      {q.data && rows.length === 0 && <EmptyState icon={ReceiptText} title="Nenhum movimento">Recargas, contatos liberados, estornos e ajustes aparecem aqui, em ordem do mais recente.</EmptyState>}
      {rows.length > 0 && <div className="hp-card relative overflow-x-auto"><table className="w-full text-sm"><caption className="sr-only">Extrato de créditos</caption><thead><tr><th scope="col" className="text-left p-2">Data</th><th scope="col" className="text-left p-2">Movimento</th><th scope="col" className="text-left p-2">Detalhamento</th><th scope="col" className="text-left p-2">Situação</th><th scope="col" className="text-right p-2">Créditos</th><th scope="col" className="text-right p-2">Saldo</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id} className="border-t border-border" data-testid="ledger-row"><td className="p-2 whitespace-nowrap">{fmtDateTime(r.created_at)}</td><td className="p-2">{ENTRY[r.entry_type] ?? r.entry_type}{r.is_sandbox && <span className="ml-1 text-[11px] text-muted-foreground">teste</span>}</td><td className="p-2 text-[13px]">{detail(r)}</td><td className="p-2"><Badge tone="neutral">{status(r)}</Badge></td>
          <td className={`p-2 text-right tabular font-medium ${r.credits < 0 ? "" : "text-primary"}`}>{r.credits > 0 ? "+" : "−"}{NUM(Math.abs(r.credits))}<span className="sr-only">{r.credits > 0 ? " (entrada)" : " (saída)"}</span></td><td className="p-2 text-right tabular text-muted-foreground">{NUM(r.balance_after)}</td></tr>)}</tbody></table></div>}
      <p className="text-[12px] text-muted-foreground">O extrato não é editável. Em caso de erro, a HP faz um lançamento compensatório com motivo registrado.</p>
    </div>
  );
};
