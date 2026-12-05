import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Banknote, CalendarClock, Hourglass, Undo2, Wallet } from "lucide-react";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { brl, openPayoutDispute, plural, useStatement, usePayoutDisputes } from "./data";
import { errText } from "@/lib/ui";
import { PERIODS, periodLabel, rangeOf } from "./period";
import { Bars, ChartCard, ChipGroup, Drawer, Empty, ErrorBox, Kpi, KpiRow, Loading, Note, Section, StatusPill, dateBR, type FxTone } from "./ui";

const KIND: Record<string, string> = { session: "Sessão atendida", residual: "Sessões pagas e não atendidas", adjustment: "Ajuste", reversal: "Estorno de sessão devolvida" };
const ST: Record<string, [string, FxTone]> = { pending: ["Pendente", "warn"], authorized: ["Autorizado", "info"], paid: ["Pago", "done"], void: ["Anulado", "neutral"] };

/** Repasses: extrato por atendimento do PRÓPRIO profissional, a partir do mecanismo financeiro real (regra configurada, status e ajustes). Nada de valor fixo no código.
 *  Previsto NUNCA é mostrado como pago; remuneração do profissional não se confunde com a receita da clínica. */
const Payouts = () => {
  useRegisterPageMeta({ title: "Repasses", description: "O que você tem a receber: previsto, apurado, autorizado e pago." });
  const [sp, setSp] = useSearchParams(); const per = PERIODS.some((p) => p.id === sp.get("periodo")) ? sp.get("periodo")! : "30"; const { from, to } = rangeOf(per);
  const q = useStatement(from, to); const disputes = usePayoutDisputes(); const qc = useQueryClient();
  const s = q.data; const [dsp, setDsp] = useState<{ id: string; label: string } | null>(null); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [dErr, setDErr] = useState<string | null>(null); const [dOk, setDOk] = useState<string | null>(null);
  const byPayout = useMemo(() => { const m = new Map<string, NonNullable<typeof disputes.data>[number]>(); for (const d of disputes.data ?? []) if (!m.has(d.payout_id)) m.set(d.payout_id, d); return m; }, [disputes.data]);   // a lista vem da mais recente para a mais antiga: vale a mais recente
  const send = async () => { if (!dsp) return; setBusy(true); setDErr(null); try { await openPayoutDispute(dsp.id, note); setDOk("Contestação enviada à gestão. Acompanhe a resposta aqui no extrato."); setDsp(null); setNote(""); void qc.invalidateQueries({ queryKey: ["prof-payout-disputes"] }); } catch (e) { setDErr(errText(e as { message: string; code?: string })); } finally { setBusy(false); } };
  const byMonth = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of s?.entries ?? []) if (e.status !== "void") { const k = e.at.slice(0, 7); m.set(k, (m.get(k) ?? 0) + e.amount_cents); }
    return [...m.entries()].sort().map(([k, v]) => ({ label: `${k.slice(5)}/${k.slice(2, 4)}`, value: Math.round(v / 100) }));
  }, [s]);
  const adj = (s?.entries ?? []).filter((e) => e.status !== "void" && (e.kind === "adjustment" || e.kind === "reversal")).reduce((a, e) => a + e.amount_cents, 0);
  const expected = (s?.upcoming ?? []).reduce((a, u) => a + u.expected_cents, 0);
  const byStatus = (st: string) => Math.round((s?.entries ?? []).filter((e) => e.status === st).reduce((a, e) => a + e.amount_cents, 0) / 100);
  const P = { period: periodLabel(per) + ", fuso de Brasília", scope: "somente os seus lançamentos" };
  return (
    <div className="fx-stack-lg">
      <div className="fx-filters"><ChipGroup label="Período" value={per} onChange={(v) => { const n = new URLSearchParams(sp); if (v === "30") n.delete("periodo"); else n.set("periodo", v); setSp(n, { replace: true }); }} options={PERIODS} /></div>
      {q.isLoading ? <Loading rows={3} h="7rem" /> : q.error || !s ? <ErrorBox onRetry={() => void q.refetch()} /> : (
        <div className="fx-stack-lg" data-testid="physio-kpis">
          <Section title="Resumo do período" hint={s.basis}>
            <KpiRow cols={5}>
              <Kpi label="Previsto" value={s.upcoming.length ? brl(expected) : null} icon={CalendarClock} sub="sessões ainda a atender — não é lançamento" na="Nenhuma sessão paga a atender" def={{ formula: "sessões pagas restantes × valor do repasse por sessão da regra do produto", source: "pacotes do paciente + regra de repasse configurada", period: "situação de hoje", scope: "somente os seus pacientes", note: "Previsão: pode mudar com faltas, cancelamentos e devoluções de sessão." }} />
              <Kpi label="Repasse pendente" value={brl(s.totals.pending_cents)} icon={Hourglass} tone={s.totals.pending_cents > 0 ? "warn" : undefined} sub={`${plural(s.totals.sessions, "sessão", "sessões")} no período`} def={{ formula: "soma dos lançamentos com situação pendente", source: "repasses por sessão", ...P }} />
              <Kpi label="Autorizado" value={brl(s.totals.authorized_cents)} icon={Banknote} sub="aguardando pagamento" def={{ formula: "soma dos lançamentos autorizados pela gestão", source: "repasses por sessão", ...P }} />
              <Kpi label="Pago" value={brl(s.totals.paid_cents)} icon={Wallet} sub="já pago a você" def={{ formula: "soma dos lançamentos pagos", source: "repasses por sessão", ...P }} />
              <Kpi label="Ajustes e estornos" value={brl(adj)} icon={Undo2} sub="soma de ajustes e estornos do período" def={{ formula: "soma dos lançamentos do tipo ajuste e estorno (não anulados)", source: "repasses por sessão", ...P, note: "Estorno nasce quando uma sessão é devolvida ao paciente." }} />
            </KpiRow>
            {s.upcoming.length > 0 && <p className="mt-3 text-sm text-muted-foreground" data-testid="upcoming">Previsto (não é lançamento): {s.upcoming.map((u) => `${u.product}: ${u.remaining_sessions} sessão(ões) × ${brl(u.share_cents)} = ${brl(u.expected_cents)}`).join(" · ")}</p>}
          </Section>
          <div className="fx-cols fx-cols-even">
            <ChartCard title="Por competência" sub="Valor dos lançamentos por mês do lançamento (R$)" empty={byMonth.length === 0} emptyText="Sem lançamentos no período." base={`${plural(s.entries.filter((e) => e.status !== "void").length, "lançamento", "lançamentos")} · anulados fora`} help={<><p><b>Fórmula:</b> soma dos lançamentos não anulados por mês em que foram gerados (competência).</p><p><b>Fonte:</b> repasses por sessão. {periodLabel(per)}.</p></>}><Bars data={byMonth} /></ChartCard>
            <ChartCard title="Por situação do pagamento" sub="Valor por situação (R$) — o que já foi pago é separado do que ainda não foi" empty={s.entries.length === 0} emptyText="Sem lançamentos no período." base="O extrato não traz a data do pagamento; por isso não há gráfico de “por data paga”." help={<><p><b>Fórmula:</b> soma por situação (pendente, autorizado, pago).</p></>}>
              <Bars data={[{ label: "Pendente", value: byStatus("pending"), tone: "warn" }, { label: "Autorizado", value: byStatus("authorized"), tone: "info" }, { label: "Pago", value: byStatus("paid") }]} />
            </ChartCard>
          </div>
          <Section title="Extrato por atendimento" hint={`${dateBR(s.from + "T12:00:00Z", { day: "2-digit", month: "2-digit", year: "numeric" })} a ${dateBR(s.to + "T12:00:00Z", { day: "2-digit", month: "2-digit", year: "numeric" })} — sem o nome do paciente.`}>
            {s.entries.length === 0 ? <Empty icon={Wallet} title="Nenhum lançamento no período">Quando você atender sessões de pacotes com repasse configurado, elas aparecem aqui.</Empty> : (
              <div className="fx-surface" style={{ overflowX: "auto" }}><table className="fx-tbl"><thead><tr><th scope="col">Quando</th><th scope="col">Origem</th><th scope="col">Produto</th><th scope="col" className="num">Valor</th><th scope="col">Situação</th><th scope="col"><span className="sr-only">Contestação</span></th></tr></thead>
                <tbody>{s.entries.map((x) => { const [l, tone] = ST[x.status] ?? [x.status, "neutral" as FxTone];
                  return <tr key={x.id} data-testid="stmt-row" data-payout={x.id}><td>{dateBR(x.at, { day: "2-digit", month: "2-digit", year: "2-digit" })}</td><td>{KIND[x.kind] ?? x.kind}{x.reason && <span className="block text-xs text-muted-foreground">{x.reason}</span>}</td><td>{x.product ?? "—"}</td><td className="num">{brl(x.amount_cents)}</td><td><StatusPill tone={tone}>{l}</StatusPill></td>
                    <td>{(() => { const d = byPayout.get(x.id); const ask = (label: string) => <button type="button" className="fx-link" onClick={() => { setDsp({ id: x.id, label: `${KIND[x.kind] ?? x.kind} · ${brl(x.amount_cents)}` }); setNote(""); setDErr(null); setDOk(null); }}>{label}</button>; if (d) return <span className="block text-xs" data-testid="dispute-status"><StatusPill tone={d.status === "open" ? "warn" : "info"}>{d.status === "open" ? "Contestação em análise" : "Contestação respondida"}</StatusPill>{d.response && <span className="mt-1 block text-muted-foreground">{d.response}</span>}{d.status === "resolved" && x.status !== "void" && <span className="mt-1 block">{ask("Contestar novamente")}</span>}</span>; return x.status === "void" ? null : ask("Contestar"); })()}</td></tr>; })}</tbody></table></div>)}
          </Section>
          {dOk && <Note>{dOk}</Note>}
          <Note>O valor de cada sessão vem da regra de repasse configurada para o produto no momento do lançamento; mudar a regra depois não altera lançamentos antigos. Discorda de um lançamento? Use “Contestar” na linha: a gestão financeira recebe, responde aqui e, se for o caso, faz o ajuste.</Note>
        </div>)}
      <Drawer open={!!dsp} onOpenChange={(o) => !o && setDsp(null)} title="Contestar lançamento" description={dsp?.label}>
        <p className="m-0 text-sm text-muted-foreground">Explique o que não confere. A contestação não altera o valor: a gestão financeira analisa e responde. Não inclua dados clínicos do paciente.</p>
        <label htmlFor="dsp-note" className="text-sm font-semibold">Motivo</label>
        <textarea id="dsp-note" rows={5} maxLength={1000} className="hp-input" value={note} onChange={(e) => setNote(e.target.value)} />
        {dErr && <p role="alert" className="m-0 text-sm" style={{ color: "hsl(var(--fx-red))" }}>{dErr}</p>}
        <div className="flex gap-2"><button type="button" className="fx-btn" disabled={busy || note.trim().length < 5} onClick={() => void send()} data-testid="dispute-send">{busy ? "Enviando…" : "Enviar contestação"}</button><button type="button" className="fx-btn fx-btn-ghost" onClick={() => setDsp(null)}>Cancelar</button></div>
      </Drawer>
    </div>
  );
};
export default Payouts;
