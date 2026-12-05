import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { brl, fmtDateTime } from "@/lib/format";
import { Badge, btnGhost, btnPrimary, EmptyState, errText, inputCls, Msg, State, Table, Td, useMsg } from "@/lib/ui";

interface Row { id: string; professional: string; payout_id: string; amount_cents: number; kind: string; payout_status: string; note: string; status: "open" | "resolved"; response: string | null; created_at: string; resolved_at: string | null }
const PK: Record<string, string> = { session: "Sessão atendida", residual: "Sessões pagas e não atendidas", adjustment: "Ajuste", reversal: "Estorno de sessão devolvida" };

/** Financeiro › Contestações de repasse: o profissional contesta um lançamento do próprio extrato; aqui a gestão lê o motivo, responde e encerra. Responder NÃO altera o lançamento
 *  (ajustes e estornos continuam sendo feitos em “Lançamentos”). */
const PayoutDisputes = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [open, setOpen] = useState<string | null>(null); const [text, setText] = useState("");
  const q = useQuery({ queryKey: ["payout-disputes-admin"], retry: false, queryFn: async () => { const { data, error } = await supabase.rpc("payout_disputes_admin", { p_status: null }); if (error) throw error; return (data ?? []) as Row[]; } });
  const resolve = async (id: string) => { const { error } = await supabase.rpc("payout_dispute_resolve", { p_id: id, p_response: text }); if (error) return m.err(errText(error)); m.ok("Resposta enviada e contestação encerrada."); setOpen(null); setText(""); void qc.invalidateQueries({ queryKey: ["payout-disputes-admin"] }); };
  const pending = q.data?.filter((r) => r.status === "open").length ?? 0;
  return (
    <>
      <Msg m={msg} />
      <p className="mb-3 text-sm text-muted-foreground" data-testid="disputes-summary">{q.data ? `${pending} em aberto · ${q.data.length - pending} encerrada(s).` : ""} Responder registra a resposta ao profissional; para corrigir o valor use um ajuste em “Lançamentos”.</p>
      <State loading={q.isLoading} error={q.error} />
      {q.data?.length === 0 && <EmptyState title="Nenhuma contestação">Quando um profissional contestar um lançamento do extrato, ela aparece aqui.</EmptyState>}
      {q.data && q.data.length > 0 && (
        <Table head={["Quando", "Profissional", "Lançamento", "Motivo", "Situação", ""]} right={[2]}>{q.data.map((r) => (
          <tr key={r.id} data-testid="dispute-row">
            <Td>{fmtDateTime(r.created_at)}</Td><Td>{r.professional}</Td><Td num>{brl(r.amount_cents)}<span className="block text-xs text-muted-foreground">{PK[r.kind] ?? r.kind}</span></Td>
            <Td className="max-w-xs whitespace-pre-line">{r.note}{r.response && <span className="mt-1 block text-xs text-muted-foreground">Resposta: {r.response}</span>}</Td>
            <Td><Badge tone={r.status === "open" ? "warning" : "neutral"}>{r.status === "open" ? "Em aberto" : "Encerrada"}</Badge></Td>
            <Td>{r.status === "open" && (open === r.id ? (
              <div className="grid gap-2" style={{ minWidth: "14rem" }}><label className="sr-only" htmlFor={`rp-${r.id}`}>Resposta</label><textarea id={`rp-${r.id}`} rows={3} className={inputCls} value={text} onChange={(e) => setText(e.target.value)} placeholder="Resposta ao profissional" />
                <div className="flex gap-2"><button className={btnPrimary + " hp-btn-sm"} onClick={() => void resolve(r.id)}>Responder e encerrar</button><button className={btnGhost + " hp-btn-sm"} onClick={() => setOpen(null)}>Cancelar</button></div></div>
            ) : <button className={btnGhost + " hp-btn-sm"} onClick={() => { setOpen(r.id); setText(""); }}>Responder</button>)}</Td>
          </tr>))}</Table>)}
    </>
  );
};
export default PayoutDisputes;
