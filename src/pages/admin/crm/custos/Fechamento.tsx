import { useState } from "react";
import { Badge, Msg, State, Table, Td, btnGhost, btnPrimary, errText, inputCls, useMsg } from "@/lib/ui";
import { useReconAdjust, useReconClose, useReconDetail, useReconOverview, useReconReopen, useReconReview, useReconSettings, useReconSettingsSave, type ReconCalc } from "./api";
import { ADJ_KIND, EVENT_LABEL, RECON_STATE, fmtInt, fmtMoney, fmtMonth, fmtPct, signedMoney } from "./format";
import { parseMoneyInput } from "./invoiceCsv";

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const StateBadge = ({ s }: { s: string }) => { const x = RECON_STATE[s] ?? { label: s, tone: "neutral" as const, hint: "" }; return <span title={x.hint}><Badge tone={x.tone}>{x.label}</Badge></span>; };
const Item = ({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) => (
  <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-bold tabular" data-testid={testId}>{value}</dd>{hint && <dd className="text-[11px] text-muted-foreground">{hint}</dd>}</div>
);

const Detalhe = ({ period, onClose }: { period: string; onClose: () => void }) => {
  const q = useReconDetail(period); const adj = useReconAdjust(); const rev = useReconReview(); const close = useReconClose(); const reopen = useReconReopen(); const [m, msg] = useMsg();
  const [kind, setKind] = useState("outro"); const [amount, setAmount] = useState(""); const [reason, setReason] = useState(""); const [note, setNote] = useState(""); const [why, setWhy] = useState("");
  const d = q.data; const c: ReconCalc | undefined = d?.calc; const hasInvoice = (c?.invoices.count ?? 0) > 0; const done = (r: unknown) => ((r ?? {}) as { ok?: boolean; message?: string });
  const ok = (text: string) => (r: unknown) => (done(r).ok === false ? msg.err(done(r).message ?? "Não foi possível concluir.") : msg.ok(text));
  const submitAdj = (e: React.FormEvent) => {
    e.preventDefault(); msg.clear(); const v = parseMoneyInput(amount);
    if (v === null || Number.isNaN(v) || v === 0) { msg.err("Informe um valor diferente de zero (use − para reduzir)."); return; }
    adj.mutate({ period, kind, amount: v, reason }, { onSuccess: (r) => { ok("Ajuste registrado no histórico.")(r); if (done(r).ok !== false) { setAmount(""); setReason(""); } }, onError: (er) => msg.err(errText(er as Error)) });
  };
  return (
    <section className="hp-card p-4 grid gap-4" aria-label={`Detalhe de ${fmtMonth(period)}`} data-testid="recon-detalhe">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">{fmtMonth(period)} {c && <StateBadge s={c.status} />} {c?.closed && <Badge tone="neutral">fechado</Badge>}</h4><button type="button" className={btnGhost} onClick={onClose}>Fechar detalhe</button></div>
      <Msg m={m} /><State loading={q.isLoading} error={q.error} />
      {c && (<>
        {c.pending.length > 0 && <ul className="text-sm list-disc pl-5 text-muted-foreground" data-testid="recon-pendencias">{c.pending.map((p) => <li key={p}>{p}</li>)}</ul>}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="grid gap-2"><h5 className="text-sm font-bold">O que o HP calculou {hasInvoice && <span className="font-normal text-xs text-muted-foreground">(só os dias cobertos pela fatura)</span>}</h5>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Item label="Estimado (mês)" value={fmtMoney(c.ledger.estimate_micros)} hint={`${fmtInt(c.ledger.messages)} mensagens`} />
              <Item label="Classificado pela Meta (mês)" value={fmtMoney(c.ledger.classified_micros)} hint={c.ledger.classified_coverage_pct == null ? undefined : `${fmtPct(c.ledger.classified_coverage_pct, 1)} das mensagens`} />
              <Item label="Dados oficiais da Meta" value={c.meta.cost_micros == null ? "não lidos" : fmtMoney(c.meta.cost_micros)} hint={c.meta.incomplete ? "há linhas sem custo informado" : undefined} />
              {hasInvoice && <Item label="Referência na janela da fatura" value={fmtMoney(c.window.reference_micros)} hint={`${fmtInt(c.window.messages)} mensagens`} testId="recon-ref" />}
            </dl></div>
          <div className="grid gap-2"><h5 className="text-sm font-bold">O que a fatura diz {hasInvoice && <span className="font-normal text-xs text-muted-foreground">({c.invoices.numbers.join(", ")})</span>}</h5>
            {!hasInvoice ? <p className="text-sm text-muted-foreground" data-testid="recon-sem-fatura">Nenhuma fatura importada para este mês. Importe na aba “Faturas”.</p> : (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <Item label="Valor original" value={fmtMoney(c.invoices.original_micros)} /><Item label="Créditos" value={fmtMoney(c.invoices.credits_micros)} />
                <Item label="Ajustes da fatura" value={signedMoney(c.invoices.adjustments_micros)} /><Item label="Líquido do consumo" value={fmtMoney(c.invoices.net_micros)} testId="recon-liquido" />
                <Item label="Impostos" value={fmtMoney(c.invoices.taxes_micros)} /><Item label="Total a pagar" value={fmtMoney(c.invoices.total_micros)} testId="recon-total" />
                <Item label="Dias cobertos" value={`${c.invoices.covered_days} de ${c.invoices.days}`} hint={c.invoices.partial ? "cobertura parcial" : undefined} />
              </dl>)}</div>
        </div>
        {hasInvoice && (
          <div className="rounded-lg border border-border p-3 grid gap-1 text-sm" data-testid="recon-diferenca">
            <div>Líquido da fatura − referência do HP − ajustes manuais ({signedMoney(c.adjustments_micros)}) = <b className="tabular">{signedMoney(c.remaining_micros)}</b></div>
            <div className="text-xs text-muted-foreground">Tolerância: {fmtMoney(c.tolerance_micros)}. {c.within_tolerance ? "Dentro da tolerância." : "Acima da tolerância."} A fatura é um valor agregado: nenhuma mensagem individual é marcada como faturada.</div>
          </div>)}
        {hasInvoice && !c.closed && (
          <form onSubmit={submitAdj} className="grid gap-2 sm:grid-cols-[9rem_8rem_minmax(0,1fr)_auto] items-end" data-testid="recon-ajuste-form">
            <label className="grid gap-1 text-sm"><span className="font-medium">Tipo</span><select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(ADJ_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="grid gap-1 text-sm"><span className="font-medium">Valor (R$)</span><input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="recon-aj-valor" /></label>
            <label className="grid gap-1 text-sm"><span className="font-medium">Justificativa</span><input className={inputCls} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="recon-aj-motivo" /></label>
            <button className={btnGhost} disabled={adj.isPending} data-testid="recon-aj-salvar">Registrar ajuste</button>
          </form>)}
        {d && d.adjustments.length > 0 && (
          <Table head={["Quando", "Tipo", "Valor", "Justificativa", "Por"]} right={[2]}>
            {d.adjustments.map((a) => <tr key={a.id} data-testid="recon-ajuste"><Td>{when(a.at)}</Td><Td>{ADJ_KIND[a.kind] ?? a.kind}</Td><Td num>{signedMoney(a.amount_micros)}</Td><Td>{a.reason}</Td><Td>{a.by ?? "—"}</Td></tr>)}
          </Table>)}
        <div className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
          {!c.closed && <button type="button" className={btnGhost} disabled={rev.isPending} onClick={() => { msg.clear(); rev.mutate({ period, on: !c.review_flag, note: "" }, { onSuccess: ok(c.review_flag ? "Revisão encerrada." : "Mês colocado em revisão."), onError: (e) => msg.err(errText(e as Error)) }); }} data-testid="recon-revisao">{c.review_flag ? "Sair da revisão" : "Colocar em revisão"}</button>}
          {!c.closed && (<>
            <label className="grid gap-1 text-sm"><span className="font-medium">Observação do fechamento</span><input className={inputCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="recon-fechar-nota" /></label>
            <button type="button" className={btnPrimary} disabled={close.isPending || !["conciliado", "divergente"].includes(c.status)} onClick={() => { msg.clear(); close.mutate({ period, note }, { onSuccess: ok("Mês fechado. O retrato fica guardado no histórico."), onError: (e) => msg.err(errText(e as Error)) }); }} data-testid="recon-fechar">Fechar mês</button>
            <span className="text-xs text-muted-foreground">Só fecha mês conciliado (ou divergente, com justificativa de 10 caracteres ou mais).</span></>)}
          {c.closed && (<>
            <span className="text-sm text-muted-foreground">Fechado em {when(c.closed_at)}{c.closed_note ? ` — ${c.closed_note}` : ""}. Os valores acima são o retrato do fechamento.</span>
            <label className="grid gap-1 text-sm"><span className="font-medium">Motivo da reabertura</span><input className={inputCls} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} data-testid="recon-reabrir-motivo" /></label>
            <button type="button" className={btnGhost} disabled={reopen.isPending} onClick={() => { msg.clear(); reopen.mutate({ period, reason: why }, { onSuccess: (r) => { ok("Mês reaberto e recalculado.")(r); if (done(r).ok !== false) setWhy(""); }, onError: (e) => msg.err(errText(e as Error)) }); }} data-testid="recon-reabrir">Reabrir mês</button></>)}
        </div>
        {d && d.events.length > 0 && (
          <details className="text-sm"><summary className="cursor-pointer font-medium">Histórico do mês ({d.events.length})</summary>
            <ol className="mt-2 grid gap-1">{d.events.map((e, i) => <li key={`${e.at}-${i}`} className="flex flex-wrap gap-x-2"><span className="text-muted-foreground tabular">{when(e.at)}</span><b>{EVENT_LABEL[e.event] ?? e.event}</b>{e.to && e.from !== e.to && <span>{RECON_STATE[e.from ?? ""]?.label ?? e.from ?? "—"} → {RECON_STATE[e.to]?.label ?? e.to}</span>}{e.note && <span className="text-muted-foreground">“{e.note}”</span>}<span className="text-muted-foreground">{e.by ?? ""}</span></li>)}</ol></details>)}
      </>)}
    </section>
  );
};

const Config = () => {
  const q = useReconSettings(); const save = useReconSettingsSave(); const [m, msg] = useMsg(); const [abs, setAbs] = useState<string | null>(null); const [pct, setPct] = useState<string | null>(null); const s = q.data;
  if (!s) return <State loading={q.isLoading} error={q.error} />;
  const submit = (conv: boolean | null) => { msg.clear(); const a = parseMoneyInput(abs ?? String(s.tolerance_micros / 1_000_000)); const p = parseMoneyInput(pct ?? String(s.tolerance_pct)); if (a === null || p === null || Number.isNaN(a) || Number.isNaN(p)) { msg.err("Confira os valores."); return; }
    save.mutate({ micros: Math.round(a * 1_000_000), pct: p, conversion: conv }, { onSuccess: (r) => (((r ?? {}) as { ok?: boolean }).ok === false ? msg.err(String(((r ?? {}) as { message?: string }).message ?? "Não foi possível salvar.")) : msg.ok("Configuração salva.")), onError: (e) => msg.err(errText(e as Error)) }); };
  return (
    <details className="hp-card p-4 text-sm" data-testid="recon-config"><summary className="cursor-pointer font-medium">Configuração: tolerância de arredondamento e conversão em conta a pagar</summary>
      <div className="grid gap-3 mt-3"><Msg m={m} />
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1"><span className="font-medium">Tolerância (R$)</span><input className={inputCls} inputMode="decimal" value={abs ?? String(s.tolerance_micros / 1_000_000).replace(".", ",")} onChange={(e) => setAbs(e.target.value)} data-testid="recon-tol-abs" /></label>
          <label className="grid gap-1"><span className="font-medium">Tolerância (%)</span><input className={inputCls} inputMode="decimal" value={pct ?? String(s.tolerance_pct).replace(".", ",")} onChange={(e) => setPct(e.target.value)} data-testid="recon-tol-pct" /></label>
          <button type="button" className={btnGhost} disabled={save.isPending} onClick={() => submit(null)} data-testid="recon-tol-salvar">Salvar tolerância</button>
        </div>
        <p className="text-xs text-muted-foreground">Vale o maior entre os dois limites. Serve para absorver arredondamento sem esconder diferença real.</p>
        <label className="flex items-center gap-2 min-h-9"><input type="checkbox" checked={s.conversion_enabled} disabled={!s.can_manage || save.isPending} onChange={(e) => submit(e.target.checked)} data-testid="recon-conversao" /><span>Permitir converter propostas aprovadas em contas a pagar (em aberto). {s.can_manage ? "" : "Só o gestor liga ou desliga."}</span></label>
      </div></details>
  );
};

/** Fechamento mensal: situação de cada mês, de “aguardando dados” até “conciliado”, com detalhe, ajustes, revisão, fechamento e reabertura. */
const Fechamento = () => {
  const q = useReconOverview(); const [sel, setSel] = useState<string | null>(null);
  return (
    <section className="grid gap-4" aria-label="Fechamento mensal" data-testid="recon-fechamento">
      <div><h3 className="text-[0.9375rem] font-bold">Fechamento mensal</h3><p className="text-xs text-muted-foreground max-w-3xl">Cada mês passa por: estimado → classificado pela Meta → conferido com analytics → fatura → conciliado. Valores em reais. A fatura é um total do mês: nenhum valor individual de mensagem é marcado como faturado.</p></div>
      <State loading={q.isLoading} error={q.error} />
      {q.data && (
        <Table head={["Mês", "Situação", "Estimado", "Classificado", "Meta", "Fatura (líquido)", "Impostos", "Diferença", "Proposta", "Fechamento", ""]} right={[2, 3, 4, 5, 6, 7]}>
          {q.data.map((r) => (
            <tr key={r.period} data-testid="recon-mes" data-status={r.status} className={sel === r.period ? "bg-accent/10" : ""}>
              <Td><b>{fmtMonth(r.period)}</b></Td><Td><StateBadge s={r.status} /></Td>
              <Td num>{r.estimate_micros ? fmtMoney(r.estimate_micros) : "—"}</Td><Td num>{r.classified_micros ? fmtMoney(r.classified_micros) : "—"}</Td><Td num>{r.meta_micros == null ? "—" : fmtMoney(r.meta_micros)}</Td>
              <Td num>{r.invoice_count ? fmtMoney(r.invoiced_net_micros) : "—"}</Td><Td num>{r.invoice_count ? fmtMoney(r.taxes_micros) : "—"}</Td><Td num>{r.invoice_count ? signedMoney(r.remaining_micros) : "—"}</Td>
              <Td>{r.proposal_status ?? "—"}</Td><Td>{r.closed ? <span className="text-xs">{when(r.closed_at)}<br />{r.closed_by ?? ""}{r.reopened_count ? ` · reaberto ${r.reopened_count}×` : ""}</span> : "—"}</Td>
              <Td><button type="button" className="text-accent hover:underline text-sm font-medium" onClick={() => setSel(sel === r.period ? null : r.period)} data-testid="recon-abrir">{sel === r.period ? "Ocultar" : "Detalhes"}</button></Td>
            </tr>))}
        </Table>)}
      {sel && <Detalhe period={sel} onClose={() => setSel(null)} />}
      <Config />
    </section>
  );
};
export default Fechamento;
