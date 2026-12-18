import { useEffect, useState } from "react";
import { Badge, Msg, State, Table, Td, btnGhost, btnPrimary, errText, inputCls, useMsg } from "@/lib/ui";
import { useAlertRead, useBudget, useBudgetSave, useRecipientsSave } from "./api";
import { BUDGET_STEPS, alertLabel, fmtDay, fmtMoney, fmtPct } from "./format";
import { EmailAvisos, Escopos, Projecao } from "./OrcamentoExtras";

/** Orçamento mensal (valor inicial R$ 500,00, editável) com histórico de alterações, destinatários dos avisos e os avisos já emitidos.
 *  Ao chegar a 100 % o HP Chat só avisa: nada interrompe o atendimento. */
const Orcamento = () => {
  const q = useBudget(); const save = useBudgetSave(); const rec = useRecipientsSave(); const read = useAlertRead(); const [m, msg] = useMsg();
  const [amount, setAmount] = useState(""); const [note, setNote] = useState(""); const [sel, setSel] = useState<string[] | null>(null);
  const d = q.data;
  useEffect(() => { if (d?.current && amount === "") setAmount(String(d.current.amount_micros / 1_000_000).replace(".", ",")); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = sel ?? (d && !d.recipients_default ? d.recipients.map((r) => r.user_id) : []);
  const toggle = (id: string) => setSel(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const num = Number(amount.replace(/\./g, "").replace(",", "."));
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); msg.clear();
    if (!Number.isFinite(num) || num <= 0) { msg.err("Informe um valor mensal maior que zero."); return; }
    save.mutate({ amount: num, note }, { onSuccess: () => { msg.ok("Orçamento atualizado. O valor anterior continua no histórico."); setNote(""); }, onError: (e2) => msg.err(errText(e2 as Error)) });
  };
  return (
    <div className="grid gap-8" data-testid="custos-orcamento">
      <Msg m={m} /><State loading={q.isLoading} error={q.error} />
      {d && (<>
        <section className="grid gap-3" aria-label="Valor do orçamento">
          <div><h3 className="text-[0.9375rem] font-bold">Orçamento mensal do HP Chat</h3>
            <p className="text-xs text-muted-foreground">Avisos em {BUDGET_STEPS.join("%, ")}% do valor. Ao atingir 100 % o sistema <b>apenas avisa</b>; nenhum atendimento é interrompido automaticamente.</p></div>
          <form onSubmit={submit} className="hp-card p-4 grid gap-3 sm:grid-cols-[minmax(0,14rem)_1fr_auto] items-end">
            <label className="grid gap-1 text-sm"><span className="font-medium">Valor mensal (R$)</span><input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="orc-valor" aria-label="Valor mensal em reais" /></label>
            <label className="grid gap-1 text-sm"><span className="font-medium">Motivo da alteração (opcional)</span><input className={inputCls} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid="orc-motivo" /></label>
            <button className={btnPrimary} disabled={save.isPending} data-testid="orc-salvar">{save.isPending ? "Salvando…" : "Salvar orçamento"}</button>
          </form>
        </section>

        <Projecao />

        <section className="grid gap-3" aria-label="Quem recebe os avisos">
          <div><h3 className="text-[0.9375rem] font-bold">Quem recebe os avisos</h3>
            <p className="text-xs text-muted-foreground">{d.recipients_default ? "Sem lista própria: todos os administradores e gestores recebem." : "Só as pessoas marcadas recebem."} Os avisos aparecem no topo da Central de Custos e do HP Chat.</p></div>
          <div className="hp-card p-4 grid gap-2">
            {d.candidates.length === 0 && <p className="text-sm text-muted-foreground">Nenhum administrador ativo encontrado.</p>}
            {d.candidates.map((c) => (
              <label key={c.user_id} className="flex items-center gap-2 text-sm min-h-9"><input type="checkbox" checked={chosen.includes(c.user_id)} onChange={() => toggle(c.user_id)} data-testid="orc-dest" />{c.name}</label>
            ))}
            <div className="flex flex-wrap gap-2 mt-1">
              <button type="button" className={btnPrimary} disabled={rec.isPending} data-testid="orc-dest-salvar"
                onClick={() => rec.mutate(chosen, { onSuccess: () => { msg.ok(chosen.length ? "Destinatários salvos." : "Lista limpa: voltam a receber todos os administradores e gestores."); setSel(null); }, onError: (e) => msg.err(errText(e as Error)) })}>Salvar destinatários</button>
              {!d.recipients_default && <button type="button" className={btnGhost} onClick={() => setSel([])}>Voltar ao padrão (todos)</button>}
            </div>
          </div>
        </section>

        <Escopos currency={d.current?.currency} />

        <EmailAvisos />

        <section className="grid gap-3" aria-label="Avisos emitidos">
          <h3 className="text-[0.9375rem] font-bold">Avisos de consumo</h3>
          {d.alerts.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum aviso até agora.</p> : (
            <Table head={["Mês", "Limite", "Consumo no momento", "Quando", ""]} right={[2]}>
              {d.alerts.map((a) => (
                <tr key={a.id} data-testid="orc-alerta">
                  <Td>{a.month}</Td><Td><Badge tone={a.threshold >= 90 ? "danger" : a.threshold >= 75 ? "warning" : "info"}>{a.threshold}% · {alertLabel(a.threshold)}</Badge></Td>
                  <Td num>{fmtMoney(a.spent_micros)} de {fmtMoney(a.budget_micros)} ({fmtPct(a.percent, 1)})</Td><Td>{fmtDay(a.reached_at.slice(0, 10), true)}</Td>
                  <Td>{a.read ? <span className="text-xs text-muted-foreground">visto</span> : <button className="text-accent hover:underline text-sm font-medium" onClick={() => read.mutate(a.id)}>Marcar como visto</button>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </section>

        <section className="grid gap-3" aria-label="Histórico do orçamento">
          <h3 className="text-[0.9375rem] font-bold">Histórico de alterações</h3>
          <Table head={["Desde", "Valor mensal", "Alterado por", "Motivo"]} right={[1]}>
            {d.history.map((h, i) => (
              <tr key={`${h.at}-${i}`} data-testid="orc-historico"><Td>{fmtDay(h.at.slice(0, 10), true)}</Td><Td num><b>{fmtMoney(h.amount_micros, h.currency)}</b>{i === 0 && <> <Badge tone="success">atual</Badge></>}</Td><Td>{h.by ?? "Valor inicial do sistema"}</Td><Td className="text-sm text-muted-foreground">{h.note ?? "—"}</Td></tr>
            ))}
          </Table>
        </section>
      </>)}
    </div>
  );
};
export default Orcamento;
