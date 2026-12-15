import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Coins, Hourglass, ShieldCheck } from "lucide-react";
import { brl, fmtDateTime, newKey } from "@/lib/format";
import { Badge, EmptyState, errText, Msg, State, StatCard, KpiGrid, useMsg, btnGhost, btnPrimary } from "@/lib/ui";
import { NUM, ORDER_ST, REASON_TEXT, rpc, useCatalog, useMyStatus, useOrders, useWallet, type Catalog } from "./data";
import { RETURN_TEXT, confirmReturn, goToCheckout, startCheckout } from "./infinitepay";

type Pkg = Catalog["packages"][number];

/** Carteira: saldo, compra de pacote (preço vem do servidor), pedido, pagamento e pendências. Crédito só entra quando o SERVIDOR confirma o pagamento (webhook autenticado ou, em teste, sandbox):
 *  esta tela nunca credita nada sozinha, nem pelo retorno do navegador. */
export const Carteira = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [sp, setSp] = useSearchParams(); const status = useMyStatus(); const eligible = !!status.data?.can_buy_credits;
  const wallet = useWallet(); const catalog = useCatalog(); const orders = useOrders();
  const [sel, setSel] = useState<Pkg | null>(null); const keyRef = useRef(""); const [created, setCreated] = useState<{ order_id: string; amount_cents: number; credits: number; sandbox_payment_available?: boolean } | null>(null);
  const back = sp.get("oportunidade");
  const refresh = () => { for (const k of ["mkt-wallet", "mkt-orders", "mkt-ledger", "mkt-status"]) void qc.invalidateQueries({ queryKey: [k] }); };
  const create = useMutation({ mutationFn: (p: Pkg) => rpc<{ order_id: string; amount_cents: number; credits: number; bonus_credits: number; sandbox_payment_available: boolean }>("credit_order_create", { p_package: p.package_id, p_idempotency_key: keyRef.current }),
    onSuccess: (r) => { setCreated(r); refresh(); }, onError: (e) => m.err(errText(e as { message: string }, "Não foi possível criar o pedido.")) });
  const pay = useMutation({ mutationFn: (id: string) => rpc<{ status: string }>("credit_sandbox_pay", { p_order: id }), onSuccess: (r) => { setCreated(null); setSel(null); refresh(); m.ok(r.status === "processed" ? "Pagamento de TESTE confirmado: créditos adicionados ao saldo." : "Este pedido já havia sido confirmado."); }, onError: (e) => m.err(errText(e as { message: string })) });
  const cancel = useMutation({ mutationFn: (id: string) => rpc("credit_order_cancel", { p_order: id }), onSuccess: () => { refresh(); setCreated(null); m.ok("Pedido cancelado."); }, onError: (e) => m.err(errText(e as { message: string })) });
  const w = wallet.data; const cv = w?.credit_value_cents ?? catalog.data?.credit_value_cents ?? null;
  const real = w?.payment_mode === "infinitepay";
  const checkout = useMutation({ mutationFn: (p: Pkg) => startCheckout(p.package_id, keyRef.current).then((r) => goToCheckout(r.checkout_url)), onSettled: refresh, onError: (e) => m.err((e as Error).message) });
  // Volta do checkout: os parâmetros do endereço NÃO provam pagamento; só pedem ao servidor que reconsulte a InfinitePay. São removidos do endereço depois.
  const back_ = { order_nsu: sp.get("order_nsu"), transaction_nsu: sp.get("transaction_nsu"), slug: sp.get("slug") };
  const [returned, setReturned] = useState<{ tone: "wait" | "ok" | "info" | "err"; text: string } | null>(null); const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !back_.order_nsu || !back_.transaction_nsu || !back_.slug) return; asked.current = true;
    setReturned({ tone: "wait", text: "Conferindo seu pagamento com a InfinitePay…" });
    confirmReturn({ order_nsu: back_.order_nsu, transaction_nsu: back_.transaction_nsu, slug: back_.slug })
      .then((r) => setReturned({ tone: r.status === "confirmed" ? "ok" : "info", text: RETURN_TEXT[r.status] }))
      .catch((e) => setReturned({ tone: "err", text: (e as Error).message }))
      .finally(() => { refresh(); setSp((p) => { const n = new URLSearchParams(p); for (const k of ["order_nsu", "transaction_nsu", "slug", "capture_method", "receipt_url"]) n.delete(k); n.set("aba", "carteira"); return n; }, { replace: true }); });
  });
  const pending = (orders.data ?? []).filter((o) => o.status === "pending" && !o.expired);
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="mkt-carteira">
      <Msg m={msg} />
      <div className="rounded-lg border border-border p-3 text-[13px] flex gap-2" role="note" style={{ background: "hsl(var(--muted))" }}><ShieldCheck size={16} aria-hidden className="shrink-0 mt-0.5" />{real
        ? <span><strong>Pagamento pela InfinitePay.</strong> Você é levado à página de pagamento deles. Os créditos entram só depois que a HP confirma o pagamento diretamente com a InfinitePay.</span>
        : <span><strong>Ambiente de testes (sandbox).</strong> Nenhum pagamento real é cobrado: o pagamento real está bloqueado. Os créditos desta etapa não têm valor financeiro real.</span>}</div>
      {returned && <div className="hp-card p-3 text-sm" role={returned.tone === "err" ? "alert" : "status"} data-testid="ip-return">{returned.text}</div>}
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
            <div className="flex flex-wrap gap-2">{real
              ? <button className={btnPrimary} disabled={checkout.isPending} onClick={() => checkout.mutate(sel)} data-testid="ip-pay">{checkout.isPending ? "Abrindo o pagamento…" : "Pagar com InfinitePay"}</button>
              : <button className={btnPrimary} disabled={create.isPending} onClick={() => create.mutate(sel)} data-testid="order-create">{create.isPending ? "Criando…" : "Criar pedido e pagar"}</button>}<button className={btnGhost} onClick={() => setSel(null)}>Cancelar</button></div></div>)}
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
          <tbody>{orders.data.map((o) => <tr key={o.id} className="border-t border-border"><td className="p-2 whitespace-nowrap">{fmtDateTime(o.created_at)}</td><td className="p-2">{o.package_name}{o.is_sandbox ? <span className="ml-1 text-[11px] text-muted-foreground">teste</span> : <span className="ml-1 text-[11px] text-muted-foreground">InfinitePay</span>}{o.receipt_url && <a className="ml-2 text-[12px] underline" href={o.receipt_url} target="_blank" rel="noreferrer noopener">comprovante</a>}</td><td className="p-2 text-right tabular">{NUM(o.credits + o.bonus_credits)}</td><td className="p-2 text-right tabular">{brl(o.amount_cents)}</td>
            <td className="p-2"><Badge tone={o.status === "paid" ? "info" : o.status === "pending" && !o.expired ? "gold" : "neutral"}>{o.expired ? "Expirado" : ORDER_ST[o.status] ?? o.status}</Badge></td>
            <td className="p-2 text-right">{o.status === "pending" && !o.expired && (o.provider === "infinitepay"
              ? (o.checkout_url && <a className="hp-btn hp-btn-primary hp-btn-sm" href={o.checkout_url} rel="noreferrer">Continuar pagamento</a>)
              : <span className="inline-flex gap-1">{w?.sandbox_payments_enabled && <button className="hp-btn hp-btn-primary hp-btn-sm" disabled={pay.isPending} onClick={() => pay.mutate(o.id)}>Simular pagamento</button>}<button className="hp-btn hp-btn-outline hp-btn-sm" onClick={() => cancel.mutate(o.id)}>Cancelar</button></span>)}</td></tr>)}</tbody></table></div>}
      </section>
    </div>
  );
};
