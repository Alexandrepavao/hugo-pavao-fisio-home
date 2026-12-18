import { useState } from "react";
import { FileText } from "lucide-react";
import { Badge, Msg, State, Table, Td, btnGhost, btnPrimary, errText, inputCls, useMsg } from "@/lib/ui";
import { FIN_DOC_MAX, FIN_DOC_MIME, invoiceCheck, openInvoiceDoc, removeInvoiceDoc, sha256Hex, uploadInvoiceDoc, useInvoiceImport, useInvoices, useProposalBuild, useReconSettings } from "./api";
import { PROPOSAL_STATE, fmtDay, fmtMonth, fmtMoney } from "./format";
import { CSV_TEMPLATE, parseInvoiceCsv, parseMoneyInput, type CsvRow } from "./invoiceCsv";

const when = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
type Res = { ok?: boolean; reason?: string; message?: string };
const asRes = (r: unknown) => (r ?? {}) as Res;
const REASON: Record<string, string> = { duplicada: "já importada", periodo: "período fora de um mês", total: "total não confere", cambio: "falta câmbio", identificacao: "identificação inválida", valor: "valor inválido", formato: "formato inválido", documento: "documento inválido" };

const FormManual = ({ orgId }: { orgId: string | undefined }) => {
  const imp = useInvoiceImport(); const [m, msg] = useMsg(); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ account: "", number: "", from: "", to: "", issue: "", due: "", currency: "BRL", original: "", taxes: "", credits: "", adjustments: "", total: "", fx: "", fxSource: "", fxDate: "", note: "" });
  const [file, setFile] = useState<File | null>(null); const [totalEdited, setTotalEdited] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const n = (s: string) => parseMoneyInput(s) ?? 0; const auto = Math.round((n(f.original) - n(f.credits) + n(f.adjustments) + n(f.taxes)) * 1e6) / 1e6;
  const totalShown = totalEdited ? f.total : String(auto).replace(".", ",");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); msg.clear();
    if (!orgId) { msg.err("Ainda carregando as permissões. Tente de novo."); return; }
    if ([f.original, f.taxes, f.credits, f.adjustments, totalShown].some((x) => Number.isNaN(parseMoneyInput(x)))) { msg.err("Confira os valores."); return; }
    if (file && (file.size > FIN_DOC_MAX || !FIN_DOC_MIME.includes(file.type))) { msg.err("O documento precisa ser PDF, CSV, PNG ou JPG, com até 10 MB."); return; }
    setBusy(true); let path: string | null = null;
    try {
      const sha = file ? await sha256Hex(file) : null; const dup = await invoiceCheck(f.account, f.number, sha);
      if (dup?.duplicate) { msg.err(`Esta fatura já foi importada (${dup.by === "documento" ? "o mesmo documento" : "mesmo número"}).`); return; }
      if (file) path = await uploadInvoiceDoc(orgId, file);
      const payload = { account: f.account, number: f.number, period_from: f.from, period_to: f.to, issue_date: f.issue || null, due_date: f.due || null, currency: f.currency, original: n(f.original), taxes: n(f.taxes), credits: n(f.credits), adjustments: n(f.adjustments), total: parseMoneyInput(totalShown) ?? 0,
        fx_rate: f.fx ? n(f.fx) : null, fx_source: f.fxSource || null, fx_date: f.fxDate || null, note: f.note || null, source: "manual", document: file && path ? { path, sha256: sha, name: file.name, size: file.size, mime: file.type } : null };
      const r = asRes(await imp.mutateAsync(payload));
      if (r.ok === false) { if (path) await removeInvoiceDoc(path); msg.err(r.message ?? "Não foi possível importar."); return; }
      msg.ok("Fatura importada. O mês foi reconciliado com ela."); setF((p) => ({ ...p, number: "", original: "", taxes: "", credits: "", adjustments: "", total: "", note: "" })); setTotalEdited(false); setFile(null);
    } catch (er) { if (path) await removeInvoiceDoc(path).catch(() => undefined); msg.err(errText(er as Error)); } finally { setBusy(false); }
  };
  const L = ({ label, children, cls = "" }: { label: string; children: React.ReactNode; cls?: string }) => <label className={`grid gap-1 text-sm ${cls}`}><span className="font-medium">{label}</span>{children}</label>;
  return (
    <form onSubmit={submit} className="hp-card p-4 grid gap-3" data-testid="fat-form" aria-label="Importar fatura manualmente">
      <h4 className="text-sm font-bold">Importar fatura (preenchimento manual)</h4><Msg m={m} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <L label="Conta de cobrança"><input className={inputCls} required maxLength={60} value={f.account} onChange={set("account")} data-testid="fat-conta" /></L>
        <L label="Número da fatura"><input className={inputCls} required maxLength={80} value={f.number} onChange={set("number")} data-testid="fat-numero" /></L>
        <L label="Período — início"><input type="date" className={inputCls} required value={f.from} onChange={set("from")} data-testid="fat-de" /></L>
        <L label="Período — fim"><input type="date" className={inputCls} required value={f.to} onChange={set("to")} data-testid="fat-ate" /></L>
        <L label="Emissão"><input type="date" className={inputCls} value={f.issue} onChange={set("issue")} /></L>
        <L label="Vencimento"><input type="date" className={inputCls} value={f.due} onChange={set("due")} /></L>
        <L label="Moeda da fatura"><select className={inputCls} value={f.currency} onChange={set("currency")} data-testid="fat-moeda"><option>BRL</option><option>USD</option><option>EUR</option></select></L>
        <L label="Valor original"><input className={inputCls} required inputMode="decimal" value={f.original} onChange={set("original")} data-testid="fat-original" /></L>
        <L label="Créditos"><input className={inputCls} inputMode="decimal" value={f.credits} onChange={set("credits")} data-testid="fat-creditos" /></L>
        <L label="Ajustes (pode ter sinal)"><input className={inputCls} inputMode="decimal" value={f.adjustments} onChange={set("adjustments")} /></L>
        <L label="Impostos"><input className={inputCls} inputMode="decimal" value={f.taxes} onChange={set("taxes")} data-testid="fat-impostos" /></L>
        <L label="Total da fatura"><input className={inputCls} inputMode="decimal" value={totalShown} onChange={(e) => { setTotalEdited(true); setF((p) => ({ ...p, total: e.target.value })); }} data-testid="fat-total" /></L>
        {f.currency !== "BRL" && (<>
          <L label="Câmbio (R$ por 1 unidade)"><input className={inputCls} inputMode="decimal" value={f.fx} onChange={set("fx")} data-testid="fat-cambio" /></L>
          <L label="Fonte do câmbio"><input className={inputCls} maxLength={120} value={f.fxSource} onChange={set("fxSource")} data-testid="fat-fonte" /></L>
          <L label="Data do câmbio"><input type="date" className={inputCls} value={f.fxDate} onChange={set("fxDate")} /></L></>)}
        <L label="Documento (PDF, CSV, PNG ou JPG até 10 MB)" cls="sm:col-span-2"><input type="file" accept=".pdf,.csv,.png,.jpg,.jpeg" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="fat-arquivo" /></L>
        <L label="Observação" cls="sm:col-span-2"><input className={inputCls} maxLength={500} value={f.note} onChange={set("note")} /></L>
      </div>
      <p className="text-xs text-muted-foreground">O PDF não é lido automaticamente: ele é guardado em área privada (acesso por link temporário) e os campos acima são a fonte dos valores. O período precisa estar dentro de um único mês.</p>
      <div><button className={btnPrimary} disabled={busy || imp.isPending} data-testid="fat-importar">{busy ? "Importando…" : "Importar fatura"}</button></div>
    </form>
  );
};

const FormCsv = () => {
  const imp = useInvoiceImport(); const [m, msg] = useMsg(); const [rows, setRows] = useState<CsvRow[] | null>(null); const [busy, setBusy] = useState(false);
  const read = async (file: File | null) => { msg.clear(); setRows(null); if (!file) return; const p = parseInvoiceCsv(await file.text()); if (p.fatal) { msg.err(p.fatal); return; } setRows(p.rows); };
  const valid = (rows ?? []).filter((r) => r.payload);
  const run = async () => {
    setBusy(true); let ok = 0, dup = 0; const bad: string[] = [];
    for (const r of valid) {
      try { await imp.mutateAsync(r.payload as unknown as Record<string, unknown>); ok++; }
      catch (er) { const reason = (er as { reason?: string }).reason; if (reason === "duplicada") dup++; else bad.push(`linha ${r.line}: ${REASON[reason ?? ""] ?? (er as Error).message ?? "recusada"}`); }
    }
    setBusy(false); setRows(null); (bad.length ? msg.err : msg.ok)(`${ok} importada(s), ${dup} já existente(s) ignorada(s)${bad.length ? `, ${bad.length} recusada(s): ${bad.slice(0, 3).join("; ")}` : ""}.`);
  };
  const download = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + CSV_TEMPLATE], { type: "text/csv;charset=utf-8" })); a.download = "modelo-faturas-meta.csv"; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <div className="hp-card p-4 grid gap-3" data-testid="fat-csv" aria-label="Importar faturas por CSV">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-bold">Importar por CSV</h4><button type="button" className={btnGhost} onClick={download}>Baixar modelo</button></div><Msg m={m} />
      <input type="file" accept=".csv,text/csv" className={inputCls} onChange={(e) => void read(e.target.files?.[0] ?? null)} data-testid="fat-csv-arquivo" />
      {rows && (<>
        <Table head={["Linha", "Fatura", "Período", "Total", "Situação"]} right={[3]}>
          {rows.map((r) => <tr key={r.line} data-testid="fat-csv-linha"><Td>{r.line}</Td><Td>{r.payload?.number ?? "—"}</Td><Td>{r.payload ? `${fmtDay(r.payload.period_from, true)} a ${fmtDay(r.payload.period_to, true)}` : "—"}</Td><Td num>{r.payload ? fmtMoney(Math.round(r.payload.total * 1e6), r.payload.currency) : "—"}</Td>
            <Td>{r.payload ? <Badge tone="success">pronta</Badge> : <span className="text-sm text-danger">{r.errors.join("; ")}</span>}</Td></tr>)}
        </Table>
        <div><button type="button" className={btnPrimary} disabled={busy || valid.length === 0} onClick={() => void run()} data-testid="fat-csv-importar">{busy ? "Importando…" : `Importar ${valid.length} fatura(s) válida(s)`}</button></div></>)}
      <p className="text-xs text-muted-foreground">Uma fatura por linha. O sistema confere total, período e duplicidade; o que não passar é recusado com o motivo. CSV não tem documento anexo.</p>
    </div>
  );
};

/** Faturas da Meta: importação manual ou por CSV, documento em área privada e lista com a situação da proposta de lançamento. */
const Faturas = () => {
  const q = useInvoices(); const st = useReconSettings(); const build = useProposalBuild(); const [m, msg] = useMsg();
  const doc = async (id: string) => { msg.clear(); try { await openInvoiceDoc(id); } catch (e) { msg.err(errText(e as Error)); } };
  return (
    <section className="grid gap-4" aria-label="Faturas" data-testid="fat-secao">
      <div><h3 className="text-[0.9375rem] font-bold">Faturas da Meta</h3><p className="text-xs text-muted-foreground max-w-3xl">Importe as faturas para conferir com o consumo. Uma fatura importada não muda: se houver erro, a correção é um ajuste justificado na conciliação do mês.</p></div>
      <Msg m={m} />
      <FormManual orgId={st.data?.org_id} /><FormCsv />
      <State loading={q.isLoading} error={q.error} />
      {q.data && (q.data.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="fat-vazio">Nenhuma fatura importada ainda.</p> : (
        <Table head={["Fatura", "Mês", "Período", "Moeda", "Original", "Impostos", "Total", "Total em R$", "Documento", "Proposta", "Importada", ""]} right={[4, 5, 6, 7]}>
          {q.data.map((i) => (
            <tr key={i.id} data-testid="fat-linha"><Td><b>{i.number}</b><span className="block text-[11px] text-muted-foreground">{i.account}</span></Td><Td>{fmtMonth(i.competence)}</Td><Td>{fmtDay(i.period_from)} a {fmtDay(i.period_to, true)}</Td>
              <Td>{i.currency}{i.currency !== "BRL" && <span className="block text-[11px] text-muted-foreground">× {i.fx_rate}</span>}</Td>
              <Td num>{fmtMoney(i.original_micros, i.currency)}</Td><Td num>{fmtMoney(i.taxes_micros, i.currency)}</Td><Td num>{fmtMoney(i.total_micros, i.currency)}</Td><Td num><b>{fmtMoney(i.total_brl_micros)}</b></Td>
              <Td>{i.has_document ? <button type="button" className="text-accent hover:underline text-sm font-medium inline-flex items-center gap-1" onClick={() => void doc(i.id)} data-testid="fat-doc"><FileText size={14} aria-hidden />Abrir</button> : <span className="text-xs text-muted-foreground">sem documento</span>}</Td>
              <Td>{i.proposal_status ? <Badge tone={PROPOSAL_STATE[i.proposal_status]?.tone ?? "neutral"}>{PROPOSAL_STATE[i.proposal_status]?.label ?? i.proposal_status}</Badge> : "—"}</Td>
              <Td><span className="text-xs">{when(i.imported_at)}<br />{i.by ?? ""}</span></Td>
              <Td>{!i.proposal_status && <button type="button" className="text-accent hover:underline text-sm font-medium" disabled={build.isPending} onClick={() => { msg.clear(); build.mutate(i.id, { onSuccess: (r) => (asRes(r).ok === false ? msg.err(asRes(r).message ?? "Não foi possível preparar.") : msg.ok("Proposta preparada. Veja na aba “Propostas de lançamento”.")), onError: (e) => msg.err(errText(e as Error)) }); }} data-testid="fat-proposta">Preparar proposta</button>}</Td></tr>))}
        </Table>))}
    </section>
  );
};
export default Faturas;
