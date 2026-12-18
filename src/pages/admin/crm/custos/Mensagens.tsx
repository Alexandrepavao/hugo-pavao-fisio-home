import { useState } from "react";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { Badge, State, Table, Td } from "@/lib/ui";
import { PAGE, exportStatement, useStatement, type CostFilters } from "./api";
import { CHARGE_LABEL, RECON_LABEL, STATUS_LABEL, categoryLabel, fmtInt, fmtMoney, fmtRate, statementCsv } from "./format";

const fmtWhen = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const CHARGE_TONE: Record<string, "success" | "info" | "warning" | "neutral"> = { gratuita: "success", tarifada: "info", desconhecida: "warning", nao_cobrada: "neutral" };

/** Extrato detalhado: uma linha por mensagem, sem texto de mensagem e com o contato abreviado. Exporta em CSV com os filtros ativos. */
const Mensagens = ({ filters, currency }: { filters: CostFilters; currency: string }) => {
  const [page, setPage] = useState(0); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const key = JSON.stringify(filters); const [seen, setSeen] = useState(key); if (seen !== key) { setSeen(key); setPage(0); }
  const q = useStatement(filters, page); const d = q.data; const pages = d ? Math.max(1, Math.ceil(d.total / PAGE)) : 1;
  const download = async () => {
    setBusy(true); setErr("");
    try {
      const r = await exportStatement(filters);
      const blob = new Blob([statementCsv(r.rows)], { type: "text/csv;charset=utf-8" }); const url = URL.createObjectURL(blob); const a = document.createElement("a");
      a.href = url; a.download = `hp-chat-custos-${r.period.from}_a_${r.period.to}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch (e) { setErr(e instanceof Error ? e.message : "Não foi possível exportar."); } finally { setBusy(false); }
  };

  return (
    <section className="grid gap-4" aria-label="Extrato de mensagens" data-testid="custos-mensagens">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><h3 className="text-[0.9375rem] font-bold">Extrato de mensagens</h3>
          <p className="text-xs text-muted-foreground">Uma linha por mensagem enviada pelo HP Chat. Não mostra o texto das mensagens; o contato aparece abreviado. {d ? <b data-testid="msg-total">{fmtInt(d.total)} {d.total === 1 ? "mensagem" : "mensagens"}</b> : null} com os filtros atuais.</p></div>
        <button type="button" className="hp-btn hp-btn-outline" onClick={() => void download()} disabled={busy || !d || d.total === 0} data-testid="msg-export"><Download size={14} aria-hidden /> {busy ? "Gerando…" : "Exportar CSV"}</button>
      </div>
      {err && <p role="alert" className="text-sm text-destructive" data-testid="msg-export-erro">{err}</p>}
      <State loading={q.isLoading} error={q.error} empty={!!d && d.total === 0} emptyText="Nenhuma mensagem com estes filtros." />
      {d && d.rows.length > 0 && (
        <>
          <Table head={["Data e hora", "Contato", "Atendente", "Unidade", "Categoria", "Cobrança", "Entrega", "Tarifa", "Valor", "Fonte", "Conciliação"]} right={[7, 8]}>
            {d.rows.map((r) => (
              <tr key={r.id} data-testid="msg-row">
                <Td><span className="tabular whitespace-nowrap">{fmtWhen(r.at)}</span><span className="block text-[11px] text-muted-foreground font-mono" title={r.wamid}>{r.wamid.slice(-10)}</span></Td>
                <Td>{r.conversation_id && r.contact ? <Link to={`/admin/crm/conversas?c=${r.conversation_id}`} className="text-accent hover:underline">{r.contact}</Link> : r.contact ?? "—"}</Td>
                <Td>{r.attendant}</Td><Td>{r.unit ?? "—"}</Td>
                <Td>{categoryLabel(r.category)}<span className="block text-[11px] text-muted-foreground">{r.category_source === "meta" ? "informada pela Meta" : "estimada no envio"}</span></Td>
                <Td><Badge tone={CHARGE_TONE[r.charge] ?? "neutral"}>{CHARGE_LABEL[r.charge] ?? r.charge}</Badge>{r.free_reason && <span className="block text-[11px] text-muted-foreground">{r.free_reason}</span>}</Td>
                <Td>{STATUS_LABEL[r.status] ?? r.status}</Td>
                <Td num>{r.rate_micros === null ? "—" : fmtRate(r.rate_micros, r.currency)}{r.rate_source && <span className="block text-[11px] text-muted-foreground" title={r.rate_source}>desde {r.rate_valid_from?.slice(0, 10).split("-").reverse().join("/")}</span>}</Td>
                <Td num><b>{r.amount_micros === null ? "desconhecido" : fmtMoney(r.amount_micros, r.currency)}</b>{r.currency !== currency && <span className="block text-[11px] text-muted-foreground">{r.currency} (câmbio não aplicado)</span>}</Td>
                <Td><span className="text-xs">{r.level === "classificado" ? "Classificado pela Meta" : r.level === "estimado" ? "Estimado" : r.level === "nao_cobrada" ? "Falhou (não cobrada)" : "Sem informação"}</span><span className="block text-[11px] text-muted-foreground">{r.info_source}</span></Td>
                <Td><span className="text-xs">{RECON_LABEL[r.reconciliation] ?? r.reconciliation}</span></Td>
              </tr>
            ))}
          </Table>
          <div className="flex items-center justify-between gap-3 text-sm" data-testid="msg-pager">
            <span className="text-muted-foreground">Página {page + 1} de {pages}</span>
            <span className="flex gap-2"><button type="button" className="hp-btn hp-btn-outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</button><button type="button" className="hp-btn hp-btn-outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Próxima</button></span>
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground">A exportação respeita estes filtros, não inclui texto de mensagem nem telefone completo, e fica registrada na auditoria (quem, quando, filtros e quantidade de linhas).</p>
    </section>
  );
};
export default Mensagens;
