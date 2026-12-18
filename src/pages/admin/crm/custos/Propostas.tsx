import { useState } from "react";
import { Badge, Msg, State, Table, Td, btnGhost, btnPrimary, errText, inputCls, useMsg } from "@/lib/ui";
import { useChartEnsure, useProposalConvert, useProposalReview, useProposals, useReconSettings } from "./api";
import { PROPOSAL_STATE, centsToMicros, fmtDay, fmtMoney, fmtMonth } from "./format";

type Res = { ok?: boolean; message?: string; note?: string };
const asRes = (r: unknown) => (r ?? {}) as Res;

/** Propostas de lançamento de despesa: rascunhos para revisão humana. Converter cria contas a pagar EM ABERTO; nada é pago e a DRE não muda. */
const Propostas = () => {
  const q = useProposals(); const st = useReconSettings(); const review = useProposalReview(); const ensure = useChartEnsure(); const conv = useProposalConvert(); const [m, msg] = useMsg(); const [notes, setNotes] = useState<Record<string, string>>({});
  const run = (p: Promise<unknown>, okText: string) => { msg.clear(); p.then((r) => (asRes(r).ok === false ? msg.err(asRes(r).message ?? "Não foi possível concluir.") : msg.ok(asRes(r).note ?? okText))).catch((e) => msg.err(errText(e as Error))); };
  return (
    <section className="grid gap-4" aria-label="Propostas de lançamento" data-testid="prop-secao">
      <div><h3 className="text-[0.9375rem] font-bold">Propostas de lançamento de despesa</h3>
        <p className="text-xs text-muted-foreground max-w-3xl">Cada fatura gera um rascunho (fornecedor Meta Platforms, categoria Tecnologia e comunicação, subcategoria WhatsApp Business API), rateado por unidade conforme o consumo. Uma pessoa revisa e aprova. Converter cria <b>contas a pagar em aberto</b>: nada é pago, nenhum banco é tocado e a DRE (que só lê o que foi pago) não muda.</p></div>
      <Msg m={m} /><State loading={q.isLoading} error={q.error} />
      {q.data && q.data.length === 0 && <p className="text-sm text-muted-foreground" data-testid="prop-vazio">Nenhuma proposta. Use “Preparar proposta” na lista de faturas.</p>}
      {q.data?.map((p) => {
        const blockers = p.issues.filter((i) => i.severity === "bloqueante"); const needCat = p.issues.some((i) => i.code === "categoria"); const stt = PROPOSAL_STATE[p.status] ?? { label: p.status, tone: "neutral" as const };
        const canReview = p.status === "rascunho" || p.status === "devolvida"; const note = notes[p.id] ?? "";
        return (
          <article key={p.id} className="hp-card p-4 grid gap-3" data-testid="prop-card" data-status={p.status}>
            <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">Fatura {p.invoice_number} · {fmtMonth(p.period)} <Badge tone={stt.tone}>{stt.label}</Badge></h4><span className="text-lg font-extrabold tabular" data-testid="prop-valor">{fmtMoney(centsToMicros(p.amount_cents))}</span></div>
            <p className="text-sm">{p.description}</p>
            <dl className="grid gap-2 sm:grid-cols-4 text-sm"><div><dt className="text-xs text-muted-foreground">Fornecedor</dt><dd>{p.supplier}</dd></div><div><dt className="text-xs text-muted-foreground">Categoria</dt><dd>{p.category}</dd></div><div><dt className="text-xs text-muted-foreground">Subcategoria</dt><dd>{p.subcategory}</dd></div><div><dt className="text-xs text-muted-foreground">Vencimento</dt><dd>{p.due_date ? fmtDay(p.due_date, true) : "a definir (30 dias após o mês)"}</dd></div></dl>
            <Table head={["Unidade", "Centro de custo", "Valor"]} right={[2]}>{p.lines.map((l) => <tr key={l.unit_id} data-testid="prop-linha"><Td>{l.unit}</Td><Td>{l.cost_center}</Td><Td num>{fmtMoney(centsToMicros(l.amount_cents))}</Td></tr>)}</Table>
            {p.issues.length > 0 && <ul className="grid gap-1 text-sm" data-testid="prop-pendencias">{p.issues.map((i, k) => <li key={`${i.code}-${k}`} className="flex gap-2"><Badge tone={i.severity === "bloqueante" ? "danger" : "warning"}>{i.severity}</Badge><span>{i.text}</span></li>)}</ul>}
            {p.status === "convertida" ? <p className="text-sm text-muted-foreground" data-testid="prop-convertida">Convertida em {p.payables} conta(s) a pagar em aberto{p.converted_at ? ` em ${new Date(p.converted_at).toLocaleDateString("pt-BR")}` : ""}. Revisor: {p.reviewer ?? "—"}.</p> : (
              <div className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
                {needCat && <button type="button" className={btnGhost} disabled={!st.data?.can_manage || ensure.isPending} title={st.data?.can_manage ? "" : "Só o gestor cria categorias"} onClick={() => run(ensure.mutateAsync(undefined), "Categoria criada no plano de contas.")} data-testid="prop-categoria">Criar categoria no plano de contas</button>}
                {canReview && <button type="button" className={btnGhost} disabled={review.isPending} onClick={() => run(review.mutateAsync({ id: p.id, action: "aprovar", note }), "Proposta aprovada.")} data-testid="prop-aprovar">Aprovar</button>}
                {p.status !== "descartada" && <>
                  <label className="grid gap-1 text-sm"><span className="font-medium">Motivo (para devolver ou descartar)</span><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNotes((x) => ({ ...x, [p.id]: e.target.value }))} data-testid="prop-motivo" /></label>
                  <button type="button" className={btnGhost} disabled={review.isPending} onClick={() => run(review.mutateAsync({ id: p.id, action: "devolver", note }), "Proposta devolvida.")} data-testid="prop-devolver">Devolver</button>
                  <button type="button" className={btnGhost} disabled={review.isPending} onClick={() => run(review.mutateAsync({ id: p.id, action: "descartar", note }), "Proposta descartada.")} data-testid="prop-descartar">Descartar</button></>}
                <button type="button" className={btnPrimary} disabled={p.status !== "aprovada" || blockers.length > 0 || conv.isPending} onClick={() => run(conv.mutateAsync(p.id), "Convertida em contas a pagar em aberto.")} data-testid="prop-converter">Converter em conta a pagar (em aberto)</button>
              </div>)}
          </article>);
      })}
    </section>
  );
};
export default Propostas;
