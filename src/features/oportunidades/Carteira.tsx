import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Coins, Hourglass, ShieldCheck } from "lucide-react";
import { brl, fmtDateTime, newKey } from "@/lib/format";
import { Badge, EmptyState, errText, Msg, State, StatCard, KpiGrid, useMsg, btnGhost, btnPrimary } from "@/lib/ui";
import { NUM, ORDER_ST, REASON_TEXT, rpc, useCatalog, useMyStatus, useOrders, useWallet, type Catalog } from "./data";

type Pkg = Catalog["packages"][number];

/** Carteira: saldo, compra de pacote (preço vem do servidor), pedido, pagamento e pendências. Crédito só entra quando o SERVIDOR confirma o pagamento (webhook autenticado ou, em teste, sandbox):
 *  esta tela nunca credita nada sozinha, nem pelo retorno do navegador. */
export const Carteira = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [sp] = useSearchParams(); const status = useMyStatus(); const eligible = !!status.data?.can_buy_credits;
  const wallet = useWallet(); const catalog = useCatalog(); const orders = useOrders();
  const [sel, setSel] = useState<Pkg | null>(null); const keyRef = useRef(""); const [created, setCreated] = useState<{ order_id: string; amount_cents: number; credits: number; sandbox_payment_available?: boolean } | null>(null);
  const back = sp.get("oportunidade");
  const refresh = () => { for (const k of ["mkt-wallet", "mkt-orders", "mkt-ledger", "mkt-status"]) void qc.invalidateQueries({ queryKey: [k] }); };
  const create = useMutation({ mutationFn: (p: Pkg) => rpc<{ order_id: string; amount_cents: number; credits: number; bonus_credits: number; sandbox_payment_available: boolean }>("credit_order_create", { p_package: p.package_id, p_idempotency_key: keyRef.current }),
    onSuccess: (r) => { setCreated(r); refresh(); }, onError: (e) => m.err(errText(e as { message: string }, "Não foi possível criar o pedido.")) });
  const pay = useMutation({ mutationFn: (id: string) => rpc<{ status: string }>("credit_sandbox_pay", { p_order: id }), onSuccess: (r) => { setCreated(null); setSel(null); refresh(); m.ok(r.status === "processed" ? "Pagamento de TESTE confirmado: créditos adicionados ao saldo." : "Este pedido já havia sido confirmado."); }, onError: (e) => m.err(errText(e as { message: string })) });
  const cancel = useMutation({ mutationFn: (id: string) => rpc("credit_order_cancel", { p_order: id }), onSuccess: () => { refresh(); setCreated(null); m.ok("Pedido cancelado."); }, onError: (e) => m.err(errText(e as { message: string })) });
  const w = wallet.data; const cv = w?.credit_value_cents ?? catalog.data?.credit_value_cents ?? null;
  const pending = (orders.data ?? []).filter((o) => o.status === "pending" && !o.expired);
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="mkt-carteira">
      <Msg m={msg} />
      <div className="rounded-lg border border-border p-3 text-[13px] flex gap-2" role="note" style={{ background: "hsl(var(--muted))" }}><ShieldCheck size={16} aria-hidden className="shrink-0 mt-0.5" /><span><strong>Ambiente de testes (sandbox).</strong> Nenhum pagamento real é cobrado: o provedor de pagamento ainda não foi contratado. Os créditos desta etapa não têm valor financeiro real.</span></div>
      {back && <div className="hp-card p-3 text-sm flex flex-wrap items-center justify-between gap-2" role="status">Você estava desbloqueando uma oportunidade. Depois de recarregar, volte e confirme de novo — nenhuma compra é feita automaticamente.<Link to={`?aba=explorar&abrir=${back}`} className={btnGhost}>Voltar à oportunidade</Link></div>}
      <KpiGrid>
        <StatCard level="hero" label="Saldo disponível" value={w?.exists ? NUM(w.available_credits) : w ? "0" : "—"} unit="créditos" icon={Coins} basis={cv ? `1 crédito = ${brl(cv)} (versão de preços vigente)` : undefined} unavailable={!w} />
        {w && (w.reserved_credits ?? 0) > 0 && <StatCard label="Reservado" value={NUM(w.reserved_credits)} unit="créditos" caveat="Separado do saldo disponível" />}
        <StatCard label="Pagamentos pendentes" value={NUM(w?.pending_orders ?? null)} icon={Hourglass} tone={(w?.pending_orders ?? 0) > 0 ? "warning" : undefined} basis="pedidos aguardando confirmação do pagamento" />
      </KpiGrid>

      <section aria-labelledby="comprar" className="grid grid-cols-1 gap-3">
        <h2 id="comprar" className="text-lg">Comprar créditos</h2>
        {!eligible && status.data && <p className="text-sm text-muted-foreground" role="note" data-testid="buy-blocked">Compra indisponível agora. {status.data.reasons.map((r) => REASON_TEXT[r] ?? r).join(" ")}</p>}
        <State loading={catalog.isLoading} error={catalog.error} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {catalog.data?.packages.filter((p) => p.active).map((p) => {
            const total = p.credits + p.bonus_credits; const on = sel?.package_id === p.package_id;
            return <button key={p.package_id} type="button" disabled={!eligible} aria-pressed={on} data-testid={`pkg-${p.code}`} onClick={() => { setSel(p); setCreated(null); keyRef.current = newKey("order"); }}
              className={`hp-card p-4 text-left grid grid-cols-1 gap-1 ${on ? "ring-2 ring-primary" : "hover:border-accent"} disabled:opacity-60`}><span className="text-sm text-muted-foreground">{p.name}</span><span className="text-2xl font-semibold tabular">{NUM(total)}</span><span className="text-xs text-muted-foreground">créditos{p.bonus_credits > 0 && ` (${NUM(p.credits)} + ${NUM(p.bonus_credits)} de bônus)`}</span><span className="font-semibold tabular mt-1">{brl(p.price_cents)}</span><span className="text-[11px] text-muted-foreground tabular">{brl(Math.round(p.price_cents / total))} por crédito</span></button>;
          })}
        </div>
        {sel && !created && (
          <div className="hp-card p-4 grid grid-cols-1 gap-3" data-testid="order-review"><p className="font-semibold">Revisar pedido</p>
            <p className="text-sm">{sel.name}: <strong>{NUM(sel.credits + sel.bonus_credits)} créditos</strong> por <strong>{brl(sel.price_cents)}</strong>. O saldo só é liberado depois da confirmação do pagamento pelo provedor.</p>
            <div className="flex gap-2"><button className={btnPrimary} disabled={create.isPending} onClick={() => create.mutate(sel)} data-testid="order-create">{create.isPending ? "Criando…" : "Criar pedido e pagar"}</button><button className={btnGhost} onClick={() => setSel(null)}>Cancelar</button></div></div>)}
        {created && (
          <div className="hp-card p-4 grid grid-cols-1 gap-3" data-testid="order-pay" role="status"><p className="font-semibold">Pedido criado — aguardando pagamento</p>
            <p className="text-sm">{brl(created.amount_cents)} · {NUM(created.credits)} créditos. O pagamento real está <strong>bloqueado</strong> neste ambiente (provedor de pagamento ainda não contratado).</p>
            <div className="flex flex-wrap gap-2">
              {created.sandbox_payment_available ? <button className={btnPrimary} disabled={pay.isPending} onClick={() => pay.mutate(created.order_id)} data-testid="sandbox-pay">{pay.isPending ? "Processando…" : "Simular pagamento (teste)"}</button> : <p className="text-sm text-muted-foreground">Simulação desligada pela HP. O pedido ficará pendente até a confirmação do provedor.</p>}
              <button className={btnGhost} onClick={() => cancel.mutate(created.order_id)}>Cancelar pedido</button></div></div>)}
      </section>

      <section aria-labelledby="pedidos" className="grid grid-cols-1 gap-3"><h2 id="pedidos" className="text-lg">Pagamentos e recargas</h2>
        <State loading={orders.isLoading} error={orders.error} />
        {orders.data && orders.data.length === 0 && <EmptyState icon={Coins} title="Nenhuma recarga ainda">Quando você comprar créditos, o pedido e a situação do pagamento aparecem aqui.</EmptyState>}
        {orders.data && orders.data.length > 0 && <div className="hp-card relative overflow-x-auto"><table className="hp-table w-full text-sm"><thead><tr><th scope="col" className="text-left p-2">Data</th><th scope="col" className="text-left p-2">Pacote</th><th scope="col" className="text-right p-2">Créditos</th><th scope="col" className="text-right p-2">Valor</th><th scope="col" className="text-left p-2">Situação</th><th scope="col" className="p-2"><span className="sr-only">Ações</span></th></tr></thead>
          <tbody>{orders.data.map((o) => <tr key={o.id} className="border-t border-border"><td className="p-2 whitespace-nowrap">{fmtDateTime(o.created_at)}</td><td className="p-2">{o.package_name}{o.is_sandbox && <span className="ml-1 text-[11px] text-muted-foreground">teste</span>}</td><td className="p-2 text-right tabular">{NUM(o.credits + o.bonus_credits)}</td><td className="p-2 text-right tabular">{brl(o.amount_cents)}</td>
            <td className="p-2"><Badge tone={o.status === "paid" ? "info" : o.status === "pending" && !o.expired ? "gold" : "neutral"}>{o.expired ? "Expirado" : ORDER_ST[o.status] ?? o.status}</Badge></td>
            <td className="p-2 text-right">{o.status === "pending" && !o.expired && <span className="inline-flex gap-1">{w?.sandbox_payments_enabled && <button className="hp-btn hp-btn-primary hp-btn-sm" disabled={pay.isPending} onClick={() => pay.mutate(o.id)}>Simular pagamento</button>}<button className="hp-btn hp-btn-outline hp-btn-sm" onClick={() => cancel.mutate(o.id)}>Cancelar</button></span>}</td></tr>)}</tbody></table></div>}
      </section>
    </div>
  );
};
