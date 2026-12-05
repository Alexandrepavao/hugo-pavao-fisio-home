import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { brl, fmtDateTime } from "@/lib/format";
import { Badge, errText, Msg, State, Table, Td, promptText, useMsg, btnGhost, btnPrimary } from "@/lib/ui";
import { ENTRY, NUM, ORDER_ST, rpc } from "@/features/oportunidades/data";

interface W { id: string; person_id: string; balance_credits: number; reserved_credits: number; person: { full_name: string } | null }
interface O { id: string; created_at: string; status: string; package_name: string; credits: number; bonus_credits: number; amount_cents: number; is_sandbox: boolean; credited_at: string | null; provider: string; refund_reference: string | null; paid_amount_cents: number | null; person: { full_name: string } | null }
interface L { id: number; created_at: string; entry_type: string; credits: number; balance_after: number; reason: string | null; is_sandbox: boolean }
interface C { id: string; kind: string; status: string; credits_total: number; credits_debited: number; shortfall_credits: number; acquisition_blocked: boolean; created_at: string; resolution_note: string | null; person: { full_name: string } | null }
interface E { id: string; provider_event_id: string; event_type: string; processing_status: string; result: string | null; received_at: string }

/** Carteiras, extratos, pedidos, reembolso da recarga, chargeback e ajustes COMPENSATÓRIOS. Ajuste, reembolso e tratamento de chargeback exigem a permissão financeira específica (Política e acessos). */
const Financeiro = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [wallet, setWallet] = useState<W | null>(null);
  const wallets = useQuery({ queryKey: ["mkt-a-wallets"], queryFn: async () => (await supabase.from("credit_wallets").select("id, person_id, balance_credits, reserved_credits, person:people(full_name)").order("balance_credits", { ascending: false }).limit(300)).data as unknown as W[] ?? [] });
  const ledger = useQuery({ queryKey: ["mkt-a-ledger", wallet?.id], enabled: !!wallet, queryFn: async () => (await supabase.from("credit_ledger").select("id, created_at, entry_type, credits, balance_after, reason, is_sandbox").eq("wallet_id", wallet!.id).order("id", { ascending: false }).limit(200)).data as L[] ?? [] });
  const orders = useQuery({ queryKey: ["mkt-a-orders"], queryFn: async () => (await supabase.from("credit_payment_orders").select("id, created_at, status, package_name, credits, bonus_credits, amount_cents, is_sandbox, credited_at, provider, refund_reference, paid_amount_cents, person:people(full_name)").order("created_at", { ascending: false }).limit(200)).data as unknown as O[] ?? [] });
  const cbs = useQuery({ queryKey: ["mkt-a-cb"], queryFn: async () => (await supabase.from("credit_chargebacks").select("id, kind, status, credits_total, credits_debited, shortfall_credits, acquisition_blocked, created_at, resolution_note, person:people(full_name)").order("created_at", { ascending: false }).limit(100)).data as unknown as C[] ?? [] });
  const events = useQuery({ queryKey: ["mkt-a-events"], queryFn: async () => (await supabase.from("credit_webhook_events").select("id, provider_event_id, event_type, processing_status, result, received_at").order("received_at", { ascending: false }).limit(50)).data as E[] ?? [] });
  const recon = useQuery({ queryKey: ["mkt-a-recon"], retry: false, queryFn: () => rpc<{ wallet_id: string }[]>("mkt_wallet_reconcile") });
  const refresh = () => { for (const k of ["mkt-a-wallets", "mkt-a-ledger", "mkt-a-orders", "mkt-a-cb", "mkt-a-recon", "mkt-a-events"]) void qc.invalidateQueries({ queryKey: [k] }); };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); m.ok(ok); refresh(); } catch (e) { m.err(errText(e as { message: string })); } };
  const adjust = async (w: W) => { const v = await promptText("Ajuste manual (lançamento compensatório)", "Créditos (positivo credita, negativo debita)", { kind: "number", required: true }); if (!v) return; const r = await promptText("Motivo do ajuste", "Obrigatório e fica no extrato", { required: true, multiline: true }); if (!r) return; await act(() => rpc("mkt_wallet_adjust", { p_wallet: w.id, p_credits: Number(v), p_reason: r, p_idempotency_key: crypto.randomUUID() }), "Ajuste lançado no extrato."); };
  const refund = async (o: O) => {
    if (o.provider === "infinitepay") {   // não existe estorno por API: o reembolso é feito no app da InfinitePay e aqui só se registra o resultado
      const ref = await promptText("Reembolso manual (InfinitePay)", "Referência do reembolso que você JÁ fez no app ou na Conta Web da InfinitePay", { required: true }); if (!ref) return;
      const why = await promptText("Motivo do reembolso", "Os créditos não consumidos desta recarga saem da carteira", { required: true }); if (why) await act(() => rpc("mkt_order_refund_manual", { p_order: o.id, p_reason: why, p_reference: ref }), "Reembolso manual registrado."); return;
    }
    const r = await promptText("Reembolso financeiro da recarga", "Motivo (os créditos não consumidos desta recarga saem da carteira)", { required: true }); if (r) await act(() => rpc("mkt_order_refund", { p_order: o.id, p_reason: r }), "Recarga reembolsada."); };
  const resolve = async (c: C) => { const n = await promptText("Tratamento do chargeback", "O que foi feito (obrigatório)", { required: true, multiline: true }); if (n) await act(() => rpc("mkt_chargeback_resolve", { p_id: c.id, p_note: n, p_unblock: true }), "Ocorrência tratada; bloqueio removido."); };
  return (
    <div className="grid grid-cols-1 gap-6" data-testid="mkt-a-fin">
      <Msg m={msg} />
      <section className="grid grid-cols-1 gap-2"><div className="flex items-center justify-between"><h2 className="text-lg">Carteiras</h2>{recon.data && <Badge tone={recon.data.length === 0 ? "info" : "danger"}>{recon.data.length === 0 ? "Reconciliado: saldo = soma do extrato" : `${recon.data.length} divergência(s) a investigar`}</Badge>}</div>
        <State loading={wallets.isLoading} error={wallets.error} empty={wallets.data?.length === 0} emptyText="Nenhuma carteira criada ainda." />
        {wallets.data && wallets.data.length > 0 && <Table head={["Comprador", "Saldo (créditos)", "Reservado", "Ações"]} right={[1, 2]}>{wallets.data.map((w) => <tr key={w.id}><Td>{w.person?.full_name ?? "—"}</Td><Td num>{NUM(w.balance_credits)}</Td><Td num>{NUM(w.reserved_credits)}</Td><Td><div className="flex gap-1"><button className={btnGhost + " hp-btn-sm"} onClick={() => setWallet(w)}>Extrato</button><button className={btnGhost + " hp-btn-sm"} onClick={() => void adjust(w)}>Ajustar</button></div></Td></tr>)}</Table>}
        {wallet && <div className="hp-card p-3 grid grid-cols-1 gap-2"><div className="flex justify-between"><h3 className="text-sm font-semibold">Extrato de {wallet.person?.full_name}</h3><button className="underline text-sm" onClick={() => setWallet(null)}>Fechar</button></div>
          <State loading={ledger.isLoading} error={ledger.error} />
          <ul className="text-sm grid grid-cols-1 gap-1">{ledger.data?.map((l) => <li key={l.id} className="flex flex-wrap justify-between gap-2 border-t border-border pt-1"><span>{fmtDateTime(l.created_at)} · {ENTRY[l.entry_type]}{l.is_sandbox && " (teste)"} {l.reason && <span className="text-muted-foreground">— {l.reason}</span>}</span><span className="tabular">{l.credits > 0 ? "+" : "−"}{NUM(Math.abs(l.credits))} → {NUM(l.balance_after)}</span></li>)}</ul></div>}
      </section>
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Pedidos e pagamentos</h2>
        <p className="text-[12px] text-muted-foreground">Pedidos de teste (sandbox) e, quando o pagamento real for aberto, da InfinitePay. Reembolso da InfinitePay é feito no app deles e registrado aqui com a referência.</p>
        {orders.data && orders.data.length > 0 && <Table head={["Data", "Comprador", "Pacote", "Valor", "Situação", ""]} right={[3]}>{orders.data.map((o) => <tr key={o.id}><Td>{fmtDateTime(o.created_at)}</Td><Td>{o.person?.full_name ?? "—"}</Td><Td>{o.package_name} · {NUM(o.credits + o.bonus_credits)} cr.{o.is_sandbox ? " (teste)" : " · InfinitePay"}{o.paid_amount_cents != null && o.paid_amount_cents !== o.amount_cents && <span className="block text-xs text-muted-foreground">pago {brl(o.paid_amount_cents)} (inclui taxas repassadas)</span>}{o.refund_reference && <span className="block text-xs text-muted-foreground">reembolso: {o.refund_reference}</span>}</Td><Td num>{brl(o.amount_cents)}</Td><Td><Badge tone={o.status === "paid" ? "info" : "neutral"}>{ORDER_ST[o.status] ?? o.status}</Badge></Td><Td>{o.status === "paid" && <button className={btnGhost + " hp-btn-sm"} onClick={() => void refund(o)}>{o.provider === "infinitepay" ? "Registrar reembolso" : "Reembolsar"}</button>}</Td></tr>)}</Table>}
        {orders.data?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum pedido.</p>}
      </section>
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Reembolsos e chargebacks</h2>
        {cbs.data?.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma ocorrência.</p>}
        {cbs.data && cbs.data.length > 0 && <Table head={["Data", "Comprador", "Tipo", "Créditos", "Parte já consumida", "Situação", ""]} right={[3, 4]}>{cbs.data.map((c) => <tr key={c.id}><Td>{fmtDateTime(c.created_at)}</Td><Td>{c.person?.full_name ?? "—"}</Td><Td>{c.kind === "chargeback" ? "Chargeback" : "Reembolso"}</Td><Td num>{NUM(c.credits_debited)} de {NUM(c.credits_total)}</Td><Td num>{NUM(c.shortfall_credits)}</Td><Td><Badge tone={c.status === "open" ? "gold" : "neutral"}>{c.status === "open" ? "Em tratamento" : "Tratada"}</Badge>{c.acquisition_blocked && <span className="block text-xs">aquisições bloqueadas</span>}</Td><Td>{c.status === "open" && <button className={btnPrimary + " hp-btn-sm"} onClick={() => void resolve(c)}>Tratar</button>}</Td></tr>)}</Table>}
      </section>
      <section className="grid grid-cols-1 gap-2"><h2 className="text-lg">Eventos recebidos do provedor</h2>
        <p className="text-[12px] text-muted-foreground">Registro de auditoria dos webhooks: duplicados, rejeitados (valor/moeda/recebedor divergente) e retidos (fora de ordem) ficam visíveis aqui. Nenhum dado pessoal é guardado.</p>
        {events.data && events.data.length > 0 && <Table head={["Recebido", "Evento", "Tipo", "Resultado"]}>{events.data.map((e) => <tr key={e.id}><Td>{fmtDateTime(e.received_at)}</Td><Td><code className="text-xs">{e.provider_event_id}</code></Td><Td>{e.event_type}</Td><Td><Badge tone={e.processing_status === "rejected" ? "danger" : e.processing_status === "held" ? "gold" : "neutral"}>{e.processing_status}</Badge> <span className="text-xs text-muted-foreground">{e.result}</span></Td></tr>)}</Table>}
        {events.data?.length === 0 && <p className="text-sm text-muted-foreground">Nenhum evento.</p>}
      </section>
    </div>
  );
};
export default Financeiro;
