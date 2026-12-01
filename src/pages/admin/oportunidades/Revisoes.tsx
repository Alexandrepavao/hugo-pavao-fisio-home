import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { fmtDateTime } from "@/lib/format";
import { Badge, errText, Msg, State, Table, Td, promptText, useMsg, btnGhost, btnPrimary } from "@/lib/ui";
import { NUM, rpc } from "@/features/oportunidades/data";

interface R { id: string; created_at: string; reason_code: string; description: string | null; status: string; resolution_note: string | null; buyer: { full_name: string } | null; purchase: { credits_charged: number; opportunity: { area: string; city: string; state: string } | null } | null }
interface P { id: string; created_at: string; credits_charged: number; status: string; sharing_regime: string; is_sandbox: boolean; buyer: { full_name: string } | null; opportunity: { area: string; city: string; state: string } | null }
const CRIT: Record<string, string> = { wrong_contact: "Contato incorreto", duplicate: "Duplicada para o comprador", withdrawn_before: "Inexistente ou retirada antes da aquisição", divergent_info: "Divergência das informações publicadas" };

const Revisoes = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg();
  const reviews = useQuery({ queryKey: ["mkt-a-rev"], queryFn: async () => (await supabase.from("opportunity_review_requests").select("id, created_at, reason_code, description, status, resolution_note, buyer:people!opportunity_review_requests_buyer_person_id_fkey(full_name), purchase:opportunity_purchases(credits_charged, opportunity:marketplace_opportunities(area, city, state))").order("created_at", { ascending: false }).limit(200)).data as unknown as R[] ?? [] });
  const purchases = useQuery({ queryKey: ["mkt-a-pur"], queryFn: async () => (await supabase.from("opportunity_purchases").select("id, created_at, credits_charged, status, sharing_regime, is_sandbox, buyer:people!opportunity_purchases_buyer_person_id_fkey(full_name), opportunity:marketplace_opportunities(area, city, state)").order("created_at", { ascending: false }).limit(200)).data as unknown as P[] ?? [] });
  const resolve = async (r: R, approve: boolean) => { const n = await promptText(approve ? "Aprovar estorno em créditos" : "Negar solicitação", "Justificativa (obrigatória; o comprador verá o resultado)", { required: true, multiline: true }); if (!n) return;
    try { await rpc("mkt_review_resolve", { p_review: r.id, p_approve: approve, p_note: n }); m.ok(approve ? "Estorno em créditos lançado no extrato; acesso ao contato revogado." : "Solicitação negada."); void qc.invalidateQueries({ queryKey: ["mkt-a-rev"] }); void qc.invalidateQueries({ queryKey: ["mkt-a-pur"] }); } catch (e) { m.err(errText(e as { message: string })); } };
  return (
    <div className="grid grid-cols-1 gap-6" data-testid="mkt-a-rev">
      <Msg m={msg} />
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Solicitações de revisão</h2>
        <p className="text-[12px] text-muted-foreground max-w-3xl">Critérios da política: contato incorreto, oportunidade duplicada para o mesmo comprador, solicitação inexistente ou retirada antes da aquisição e divergência relevante das informações publicadas. Não fechar o atendimento, por si só, não gera estorno. Estorno em créditos é separado de reembolso financeiro e de chargeback.</p>
        <State loading={reviews.isLoading} error={reviews.error} empty={reviews.data?.length === 0} emptyText="Nenhuma solicitação de revisão." />
        {reviews.data && reviews.data.length > 0 && <Table head={["Data", "Comprador", "Oportunidade", "Motivo", "Situação", ""]}>{reviews.data.map((r) => <tr key={r.id} data-testid="a-review-row"><Td>{fmtDateTime(r.created_at)}</Td><Td>{r.buyer?.full_name ?? "—"}</Td><Td>{r.purchase?.opportunity ? `${r.purchase.opportunity.area} · ${r.purchase.opportunity.city}/${r.purchase.opportunity.state}` : "—"}<span className="block text-xs text-muted-foreground">{NUM(r.purchase?.credits_charged)} créditos</span></Td><Td>{CRIT[r.reason_code] ?? r.reason_code}{r.description && <span className="block text-xs text-muted-foreground">{r.description}</span>}</Td><Td><Badge tone={r.status === "open" ? "gold" : "neutral"}>{r.status === "open" ? "Em análise" : r.status === "approved" ? "Estornada" : r.status === "denied" ? "Negada" : "Cancelada"}</Badge>{r.resolution_note && <span className="block text-xs text-muted-foreground">{r.resolution_note}</span>}</Td>
          <Td>{r.status === "open" && <div className="flex gap-1"><button className={btnPrimary + " hp-btn-sm"} onClick={() => void resolve(r, true)}>Aprovar estorno</button><button className={btnGhost + " hp-btn-sm"} onClick={() => void resolve(r, false)}>Negar</button></div>}</Td></tr>)}</Table>}
      </section>
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Aquisições</h2>
        <State loading={purchases.isLoading} error={purchases.error} empty={purchases.data?.length === 0} emptyText="Nenhuma aquisição." />
        {purchases.data && purchases.data.length > 0 && <Table head={["Data", "Comprador", "Oportunidade", "Créditos", "Regime", "Situação"]} right={[3]}>{purchases.data.map((p) => <tr key={p.id}><Td>{fmtDateTime(p.created_at)}</Td><Td>{p.buyer?.full_name ?? "—"}</Td><Td>{p.opportunity ? `${p.opportunity.area} · ${p.opportunity.city}/${p.opportunity.state}` : "—"}{p.is_sandbox && <span className="text-xs text-muted-foreground"> (teste)</span>}</Td><Td num>{NUM(p.credits_charged)}</Td><Td>{p.sharing_regime === "exclusive" ? "Exclusiva" : "Compartilhada"}</Td><Td><Badge tone={p.status === "completed" ? "info" : "neutral"}>{p.status === "completed" ? "Concluída" : "Estornada em créditos"}</Badge></Td></tr>)}</Table>}
      </section>
    </div>
  );
};
export default Revisoes;
