import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarCheck, ClipboardList, Eye, LifeBuoy, ListChecks, Percent, PhoneCall, Target } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, fmtDate, fmtDateTime } from "@/lib/format";
import { Badge, EmptyState, errText, Msg, State, StatCard, KpiGrid, useMsg, btnGhost, btnPrimary, inputCls } from "@/lib/ui";
import { NUM, isoDay, pct, rpc, useDeals, useMyStatus, usePartnerKpis, type Deal } from "./data";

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

/** Minhas oportunidades = CRM PRIVADO do comprador: contatos adquiridos, etapa comercial, próxima tarefa e indicadores. Ninguém (nem outros parceiros, nem a gestão) vê conversas, notas ou propostas daqui. */
export const Minhas = () => {
  const qc = useQueryClient(); const deals = useDeals(); const status = useMyStatus(); const [mode, setMode] = useState<"real" | "sandbox">("sandbox");
  const to = isoDay(new Date()); const from = isoDay(new Date(Date.now() - 89 * 86400000)); const k = usePartnerKpis(from, to, mode);
  const funnel = useMemo(() => STAGES.map(([key, label]) => ({ label, n: (deals.data ?? []).filter((d) => d.stage_key === key && d.purchase_status === "completed").length })), [deals.data]);
  const [msg] = useMsg(); const kp = k.data;
  const changed = () => { void qc.invalidateQueries({ queryKey: ["mkt-deals"] }); void qc.invalidateQueries({ queryKey: ["mkt-kpis"] }); };
  return (
    <div className="grid grid-cols-1 gap-5" data-testid="mkt-minhas">
      <Msg m={msg} />
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg">Indicadores dos últimos 90 dias</h2>
        <div role="group" aria-label="Origem dos dados" className="inline-flex gap-1"><button aria-pressed={mode === "real"} className={`hp-btn hp-btn-sm ${mode === "real" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("real")}>Dados reais</button><button aria-pressed={mode === "sandbox"} className={`hp-btn hp-btn-sm ${mode === "sandbox" ? "hp-btn-primary" : "hp-btn-outline"}`} onClick={() => setMode("sandbox")}>Simulações (teste)</button></div></div>
      {mode === "sandbox" && <p className="text-[12px] text-muted-foreground" role="note">Você está vendo dados de TESTE (sandbox). Eles não entram nos indicadores reais.</p>}
      <State loading={k.isLoading} error={k.error} />
      {kp && !kp.has_data && <EmptyState icon={Target} title={mode === "real" ? "Ainda não há dados reais" : "Sem simulações no período"}>Os indicadores aparecem quando houver aquisições. Sem dados, mostramos “—”, nunca zero.</EmptyState>}
      {kp && kp.has_data && <KpiGrid>
        <StatCard label="Créditos disponíveis" value={NUM(kp.credits_available)} icon={ListChecks} basis="saldo atual" />
        <StatCard label="Contatos adquiridos" value={NUM(kp.contacts_acquired)} icon={ClipboardList} basis="aquisições do período, sem estornadas" />
        <StatCard label="Créditos consumidos" value={NUM(kp.credits_consumed)} basis={kp.credits_refunded > 0 ? `${NUM(kp.credits_refunded)} estornados em créditos` : "no período"} />
        <StatCard label="Avaliações agendadas" value={NUM(kp.evaluations_scheduled)} icon={CalendarCheck} basis={`dos ${NUM(kp.contacts_acquired)} contatos adquiridos`} />
        <StatCard label="Conversões registradas" value={NUM(kp.conversions)} basis="itens marcados como convertidos" />
        <StatCard label="Taxa de conversão" value={pct(kp.conversion_rate.value)} icon={Percent} unavailable={kp.conversion_rate.value == null} basis={`${NUM(kp.conversion_rate.numerator)} ÷ ${NUM(kp.conversion_rate.denominator)} contatos`} />
        <StatCard label="Custo por avaliação" value={kp.cost_per_evaluation.value_credits == null ? "—" : NUM(Math.round(kp.cost_per_evaluation.value_credits))} unit={kp.cost_per_evaluation.value_credits == null ? undefined : "créditos"} unavailable={kp.cost_per_evaluation.value_credits == null} basis={kp.cost_per_evaluation.value_cents == null ? "sem avaliação agendada ainda" : `≈ ${brl(Math.round(kp.cost_per_evaluation.value_cents))}`} />
        <StatCard label="Custo por paciente convertido" value={kp.cost_per_conversion.value_credits == null ? "—" : NUM(Math.round(kp.cost_per_conversion.value_credits))} unit={kp.cost_per_conversion.value_credits == null ? undefined : "créditos"} unavailable={kp.cost_per_conversion.value_credits == null} basis={kp.cost_per_conversion.value_cents == null ? "sem conversão ainda" : `≈ ${brl(Math.round(kp.cost_per_conversion.value_cents))}`} />
      </KpiGrid>}
      {kp && <p className="text-[11px] text-muted-foreground">Base: {kp.basis}. Parceiro e aluno da Academy são a mesma pessoa aqui: uma carteira, um histórico.</p>}

      {(deals.data?.length ?? 0) > 0 && <section aria-label="Funil comercial" className="hp-card p-4"><h3 className="text-sm font-semibold mb-2">Seus contatos por etapa</h3>
        <div style={{ height: 220 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={funnel} margin={{ left: -20, right: 8 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-20} textAnchor="end" height={60} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="n" name="Contatos" fill="hsl(212 50% 21%)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
        <p className="sr-only">{funnel.map((f) => `${f.label}: ${f.n}`).join("; ")}</p></section>}

      <section aria-labelledby="meus" className="grid grid-cols-1 gap-3"><h2 id="meus" className="text-lg">Contatos adquiridos</h2>
        <State loading={deals.isLoading} error={deals.error} />
        {deals.data && deals.data.length === 0 && <EmptyState icon={ClipboardList} title="Você ainda não adquiriu nenhum contato">{status.data?.can_acquire ? <>Escolha uma oportunidade em <Link className="underline" to="?aba=explorar">Explorar</Link>.</> : "Quando estiver habilitado e com saldo, os contatos adquiridos aparecem aqui, já no seu CRM."}</EmptyState>}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{deals.data?.map((d) => <DealCard key={d.deal_id} d={d} onChanged={changed} />)}</div></section>
    </div>
  );
};
