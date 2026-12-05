import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Eye, LifeBuoy, PhoneCall, Target } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, fmtDate, fmtDateTime } from "@/lib/format";
import { Badge, EmptyState, errText, Msg, State, useMsg, btnGhost, btnPrimary, inputCls } from "@/lib/ui";
import { NUM, pct, rpc, useDeals, useMyStatus, usePartnerKpis, type Deal } from "./data";
import { BarSeries, BigNumbers, ChartCard, Funnel, RANGES, RowList, deltaOf, deltaPp, rangeFor, type SeriesRow } from "./kpi";
import { useQuery } from "@tanstack/react-query";
import { Link as RLink } from "react-router-dom";

const STAGES: [string, string][] = [["acquired", "Contato adquirido"], ["attempt", "Tentativa de contato"], ["conversation", "Em conversa"], ["eval_scheduled", "Avaliação agendada"], ["eval_done", "Avaliação realizada"], ["proposal", "Proposta apresentada"], ["converted", "Convertido"], ["lost", "Perdido"]];
const REVIEW: Record<string, string> = { wrong_contact: "Contato incorreto", duplicate: "Oportunidade duplicada para mim", withdrawn_before: "Solicitação inexistente ou retirada antes da aquisição", divergent_info: "Divergência relevante das informações publicadas" };

interface Contact { name: string; phone: string | null; email: string | null; address: string | null }

const DealCard = ({ d, onChanged }: { d: Deal; onChanged: () => void }) => {
  const [contact, setContact] = useState<Contact | null>(null); const [err, setErr] = useState<string | null>(null); const [dlg, setDlg] = useState<null | "lost" | "review" | "task" | "note">(null);
  const [text, setText] = useState(""); const [reason, setReason] = useState("wrong_contact"); const [due, setDue] = useState(""); const [value, setValue] = useState("");
  const wrap = (fn: () => Promise<unknown>) => async () => { setErr(null); try { await fn(); setDlg(null); setText(""); onChanged(); } catch (e) { setErr(errText(e as { message: string })); } };
  const refunded = d.purchase_status === "refunded"; const windowOpen = new Date(d.review_window_ends) > new Date() && !d.review_status && !refunded;
  const move = (k: string) => (k === "lost" ? setDlg("lost") : void wrap(() => rpc("mkt_deal_move", { p_deal: d.deal_id, p_stage_key: k, p_data: k === "converted" && value ? { value_cents: Math.round(parseFloat(value.replace(",", ".")) * 100) } : {} }))());
  return (
    <article className="hp-card p-4 grid grid-cols-1 gap-3" data-testid="deal-card">
      <div className="flex items-start justify-between gap-2"><div><p className="font-semibold leading-tight">{d.title}</p><p className="text-[12px] text-muted-foreground">Adquirida em {fmtDate(d.acquired_at)} · {NUM(d.credits_charged)} créditos</p></div>
        <Badge tone={refunded ? "neutral" : d.stage_kind === "won" ? "gold" : d.stage_kind === "lost" ? "neutral" : "info"}>{refunded ? "Estornada em créditos" : d.stage_name}</Badge></div>
      {!refunded && <div className="flex flex-wrap items-end gap-2">
        <div><label className="block text-xs mb-1" htmlFor={`st-${d.deal_id}`}>Etapa comercial</label><select id={`st-${d.deal_id}`} className={inputCls} value={d.stage_key} onChange={(e) => move(e.target.value)}>{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        {d.stage_key !== "converted" && <button className={btnGhost} onClick={() => setDlg("task")}>Próxima tarefa</button>}<button className={btnGhost} onClick={() => setDlg("note")}>Anotação privada</button>
        <button className={btnPrimary} onClick={wrap(async () => setContact(await rpc<Contact>("mkt_get_contact", { p_opportunity: d.opportunity_id })))} data-testid="show-contact"><Eye size={14} aria-hidden className="mr-1 inline" />Ver contato</button></div>}
      {contact && <div className="rounded-md p-3 text-sm grid grid-cols-1 gap-0.5" style={{ background: "hsl(var(--muted))" }} data-testid="contact-box"><p className="font-medium">{contact.name}</p>{contact.phone && <p><PhoneCall size={13} aria-hidden className="inline mr-1" />{contact.phone}</p>}{contact.email && <p>{contact.email}</p>}{contact.address && <p>{contact.address}</p>}<p className="text-[11px] text-muted-foreground mt-1">Use só para oferecer atendimento. A HP não envia mensagem ao paciente por você.</p></div>}
      <p className="text-[13px] text-muted-foreground">{d.next_task_title ? <>Próxima tarefa: <strong className="text-foreground">{d.next_task_title}</strong>{d.next_task_due_at && ` · ${fmtDateTime(d.next_task_due_at)}`}</> : "Sem tarefa agendada."}{d.lost_reason && ` · Motivo: ${d.lost_reason}`}{d.converted_value_cents != null && ` · Valor: ${brl(d.converted_value_cents)}`}</p>
      {!refunded && <div className="flex flex-wrap items-center gap-2 text-[12px]">{d.review_status ? <Badge tone="gold">Revisão: {d.review_status === "open" ? "em análise" : d.review_status === "approved" ? "aprovada" : d.review_status === "denied" ? "negada" : d.review_status}</Badge> : windowOpen ? <button className="underline" onClick={() => setDlg("review")}><LifeBuoy size={12} aria-hidden className="inline mr-1" />Solicitar revisão (até {fmtDate(d.review_window_ends)})</button> : <span className="text-muted-foreground">Prazo de revisão encerrado em {fmtDate(d.review_window_ends)}</span>}</div>}
      {err && <p role="alert" className="text-[13px] text-destructive">{err}</p>}
      <Dialog open={dlg !== null} onOpenChange={(v) => { if (!v) setDlg(null); }}>
        <DialogContent><DialogHeader><DialogTitle>{dlg === "lost" ? "Marcar como perdido" : dlg === "review" ? "Solicitar revisão" : dlg === "task" ? "Próxima tarefa" : "Anotação privada"}</DialogTitle><DialogDescription>{dlg === "review" ? "A HP analisa pelos critérios da política. Não ter fechado o atendimento não é motivo de estorno." : "Só você vê esta informação."}</DialogDescription></DialogHeader>
          {dlg === "review" && <div><label htmlFor="rv-r" className="block text-xs mb-1">Motivo</label><select id="rv-r" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>{Object.entries(REVIEW).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>}
          {dlg === "task" && <div><label htmlFor="tk-d" className="block text-xs mb-1">Quando</label><input id="tk-d" type="datetime-local" className={inputCls} value={due} onChange={(e) => setDue(e.target.value)} /></div>}
          {dlg === "lost" && <div className="hidden" />}
          <div><label htmlFor="dlg-t" className="block text-xs mb-1">{dlg === "lost" ? "Motivo da perda" : dlg === "task" ? "Tarefa" : dlg === "review" ? "Detalhes" : "Anotação"}</label><textarea id="dlg-t" rows={3} className={inputCls} value={text} onChange={(e) => setText(e.target.value)} /></div>
          {err && <p role="alert" className="text-[13px] text-destructive">{err}</p>}
          <DialogFooter><button className={btnGhost} onClick={() => setDlg(null)}>Cancelar</button>
            <button className={btnPrimary} onClick={wrap(async () => {
              if (dlg === "lost") await rpc("mkt_deal_move", { p_deal: d.deal_id, p_stage_key: "lost", p_data: { lost_reason: text } });
              else if (dlg === "review") await rpc("mkt_review_request", { p_purchase: d.purchase_id, p_reason_code: reason, p_description: text });
              else if (dlg === "task") await rpc("mkt_deal_task_set", { p_deal: d.deal_id, p_title: text, p_due: due ? new Date(due).toISOString() : null });
              else await rpc("mkt_deal_note_add", { p_deal: d.deal_id, p_body: text });
            })}>Salvar</button></DialogFooter></DialogContent>
      </Dialog>
    </article>
  );
};

interface Overview { funnel: { key: string; label: string; count: number }[]; funnel_note: string; attention: { tasks_overdue: number; stalled_7d: number; reviews_open: number; orders_pending: number; next_task: { deal_id: string; title: string; task: string; due: string } | null } }

/** Minhas oportunidades = CRM PRIVADO do comprador: contatos adquiridos, etapa comercial, próxima tarefa e indicadores. Ninguém (nem outros parceiros, nem a gestão) vê conversas, notas ou propostas daqui. */
export const Minhas = () => {
  const qc = useQueryClient(); const deals = useDeals(); const status = useMyStatus(); const [mode, setMode] = useState<"real" | "sandbox">("sandbox"); const [rid, setRid] = useState("90"); const r = rangeFor(rid);
  const k = usePartnerKpis(r.from, r.to, mode); const kp0 = usePartnerKpis(r.pFrom, r.pTo, mode); const kp = k.data; const pv = kp0.data;
  const ov = useQuery<Overview>({ queryKey: ["mkt-pov", r.from, r.to, mode], retry: false, queryFn: () => rpc<Overview>("mkt_kpis_partner_overview", { p_from: r.from, p_to: r.to, p_mode: mode }) });
  const sr = useQuery<SeriesRow[]>({ queryKey: ["mkt-psr", r.from, r.to, mode, r.bucket], retry: false, queryFn: () => rpc<SeriesRow[]>("mkt_kpis_partner_series", { p_from: r.from, p_to: r.to, p_mode: mode, p_bucket: r.bucket }) });
  const s = sr.data ?? []; const at = ov.data?.attention; const [msg] = useMsg();
  const changed = () => { void qc.invalidateQueries({ queryKey: ["mkt-deals"] }); void qc.invalidateQueries({ queryKey: ["mkt-kpis"] }); void qc.invalidateQueries({ queryKey: ["mkt-pov"] }); };
  const dl = (c: number, p: number | undefined) => (pv?.has_data ? deltaOf(c, p) : null);
  const cpe = (x: typeof kp) => (x && x.cost_per_evaluation.value_credits != null ? x.cost_per_evaluation.value_credits : null);
  const cpc = (x: typeof kp) => (x && x.cost_per_conversion.value_credits != null ? x.cost_per_conversion.value_credits : null);
  const items = at ? [at.tasks_overdue > 0 && `${at.tasks_overdue} ${at.tasks_overdue === 1 ? "tarefa atrasada" : "tarefas atrasadas"}`, at.stalled_7d > 0 && `${at.stalled_7d} ${at.stalled_7d === 1 ? "contato parado" : "contatos parados"} há mais de 7 dias`, at.reviews_open > 0 && `${at.reviews_open} ${at.reviews_open === 1 ? "revisão em análise" : "revisões em análise"}`, at.orders_pending > 0 && `${at.orders_pending} ${at.orders_pending === 1 ? "pagamento pendente" : "pagamentos pendentes"}`].filter(Boolean) as string[] : [];
  return (
    <div className="grid grid-cols-1 gap-6" data-testid="mkt-minhas">
      <Msg m={msg} />
      {items.length > 0 && at && <p className="text-[13px] rounded-lg px-3 py-2.5" style={{ background: "hsl(var(--muted))" }} data-testid="mkt-attention"><strong className="font-medium">Hoje:</strong> {items.join(" · ")}.{at.next_task && <span className="text-muted-foreground"> Próxima: {at.next_task.task} ({at.next_task.title}) em {fmtDateTime(at.next_task.due)}.</span>}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><h2 className="text-lg whitespace-nowrap">Seus indicadores</h2><label htmlFor="mk-p" className="sr-only">Período</label><select id="mk-p" className="hp-input w-auto" value={rid} onChange={(e) => setRid(e.target.value)}>{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div role="group" aria-label="Origem dos dados" className="inline-flex gap-1"><button aria-pressed={mode === "real"} className={`hp-btn hp-btn-sm ${mode === "real" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("real")}>Dados reais</button><button aria-pressed={mode === "sandbox"} className={`hp-btn hp-btn-sm ${mode === "sandbox" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("sandbox")}>Simulações (teste)</button></div></div>
      {mode === "sandbox" && <p className="text-[12px] text-muted-foreground -mt-4" role="note">Você está vendo dados de TESTE (sandbox). Eles não entram nos indicadores reais.</p>}
      <State loading={k.isLoading} error={k.error} />
      {kp && !kp.has_data && <EmptyState icon={Target} title={mode === "real" ? "Ainda não há dados reais" : "Sem simulações no período"}>Os indicadores aparecem quando houver aquisições. Sem dados, mostramos “—”, nunca zero.</EmptyState>}
      {kp && kp.has_data && <>
        <BigNumbers items={[
          { label: "Créditos disponíveis", value: NUM(kp.credits_available), note: `${NUM(kp.credits_consumed)} consumidos no período` },
          { label: "Contatos adquiridos", value: NUM(kp.contacts_acquired), note: kp.reviews_refunded > 0 ? `${NUM(kp.reviews_refunded)} estornado(s) em créditos, fora da conta` : undefined, delta: dl(kp.contacts_acquired, pv?.contacts_acquired) },
          { label: "Conversão em paciente", value: pct(kp.conversion_rate.value), unavailable: kp.conversion_rate.value == null, note: `${NUM(kp.conversions)} de ${NUM(kp.conversion_rate.denominator)} contatos`, delta: deltaPp(kp.conversion_rate.value, pv?.conversion_rate.value) },
        ]} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ChartCard title="Funil do seu CRM" hint="Contatos do período que já chegaram a cada etapa" summary={(ov.data?.funnel ?? []).map((x) => `${x.label}: ${x.count}`).join("; ")}><Funnel steps={ov.data?.funnel ?? []} empty="Nenhum contato adquirido no período." /></ChartCard>
          <ChartCard title="Contatos adquiridos" hint={`Quantos você liberou por ${r.bucket === "day" ? "dia" : r.bucket === "week" ? "semana" : "mês"}`} summary={s.map((x) => `${x.bucket}: ${x.acquisitions}`).join("; ")}><BarSeries rows={s} bucket={r.bucket} dataKey="acquisitions" name="Contatos adquiridos" /></ChartCard>
        </div>
        <RowList title="Outros indicadores" rows={[
          { label: "Avaliações agendadas", value: NUM(kp.evaluations_scheduled), note: `de ${NUM(kp.contacts_acquired)} contatos`, },
          { label: "Custo por avaliação", value: cpe(kp) == null ? "—" : `${NUM(Math.round(cpe(kp)!))} créditos`, unavailable: cpe(kp) == null, note: cpe(kp) == null ? "sem avaliação agendada ainda" : `≈ ${brl(Math.round(kp.cost_per_evaluation.value_cents ?? 0))}${cpe(pv) != null ? ` · ${deltaOf(cpe(kp), cpe(pv), (n) => `${NUM(Math.round(n))} cr.`)?.text ?? ""}` : ""}` },
          { label: "Custo por paciente convertido", value: cpc(kp) == null ? "—" : `${NUM(Math.round(cpc(kp)!))} créditos`, unavailable: cpc(kp) == null, note: cpc(kp) == null ? "sem conversão ainda" : `≈ ${brl(Math.round(kp.cost_per_conversion.value_cents ?? 0))}` },
          { label: "Créditos consumidos", value: NUM(kp.credits_consumed), note: kp.credits_refunded > 0 ? `${NUM(kp.credits_refunded)} devolvidos por estorno` : undefined },
        ]} />
        <p className="text-[11px] text-muted-foreground -mt-3">Comparação com o período imediatamente anterior, de mesmo tamanho. Parceiro e aluno da Academy são a mesma pessoa aqui: uma carteira, um histórico. Conversões contam o que você registra no CRM.</p>
      </>}

      <section aria-labelledby="meus" className="grid grid-cols-1 gap-3"><h2 id="meus" className="text-lg">Contatos adquiridos</h2>
        <State loading={deals.isLoading} error={deals.error} />
        {deals.data && deals.data.length === 0 && <EmptyState icon={ClipboardList} title="Você ainda não adquiriu nenhum contato">{status.data?.can_acquire ? <>Escolha uma oportunidade em <RLink className="underline" to="?aba=explorar">Explorar</RLink>.</> : "Quando estiver habilitado e com saldo, os contatos adquiridos aparecem aqui, já no seu CRM."}</EmptyState>}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{deals.data?.map((d) => <DealCard key={d.deal_id} d={d} onChanged={changed} />)}</div></section>
    </div>
  );
};
