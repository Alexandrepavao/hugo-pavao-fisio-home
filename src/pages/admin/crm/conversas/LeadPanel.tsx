import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { sourceLabel } from "@/lib/quizProfile";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, ChevronRight, ExternalLink, PanelRight, ShoppingCart } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { brl, fmtDate, fmtDateTime } from "@/lib/format";
import { Badge, errText } from "@/lib/ui";
import PersonFormAnswers from "@/components/hp/PersonFormAnswers";
import { initials, isStale, type Stage, type Task } from "../types";
import { nicheOf } from "../niches";
import { fetchChatState, fmtPhone, refreshConversations, useStaff } from "./api";

interface LeadOpp {
  id: string; title: string; value_cents: number; status: string; stage_id: string; owner_user_id: string | null; unit_id: string; person_id: string; pipeline_id: string;
  next_contact_at: string | null; last_contact_at: string | null; created_at: string; source: string | null; campaign: string | null; profile: Record<string, string>;
  pipeline: { id: string; name: string; kind: string } | null;
}

const startOf = (range: string) => { const m = /^[[(]?"?([^",]+)/.exec(range); if (!m) return null; const s = m[1].replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"); const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d; };
const APPT_LABEL: Record<string, string> = { scheduled: "Agendado", confirmed: "Confirmado", attended: "Realizado", no_show: "Faltou", cancelled_by_patient: "Cancelado pelo paciente", cancelled_by_clinic: "Cancelado pela clínica", rescheduled: "Remarcado" };
const EV_LABEL: Record<string, string> = { stage_changed: "Mudança de etapa", owner_changed: "Troca de responsável", created: "Oportunidade criada" };
const CH_LABEL: Record<string, string> = { note: "Nota", call: "Ligação", meeting: "Reunião", whatsapp: "WhatsApp", email: "E-mail", system: "Sistema" };

/** Quais seções da ficha estão abertas fica guardado neste navegador (cada pessoa organiza a sua). */
const SEC_KEY = "hp-conv-sec-v1";
const readSections = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(SEC_KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; } };
const Section = ({ id, title, summary, defaultOpen = false, testid, children }: { id: string; title: string; summary?: ReactNode; defaultOpen?: boolean; testid?: string; children: ReactNode }) => {
  const [open, setOpen] = useState(() => readSections()[id] ?? defaultOpen);
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem(SEC_KEY, JSON.stringify({ ...readSections(), [id]: v })); } catch { /* sem storage */ } };
  return (
    <section className="cv-acc" data-open={open ? "1" : "0"} data-testid={testid}>
      <button type="button" onClick={toggle} aria-expanded={open} aria-controls={`sec-${id}`}><ChevronRight aria-hidden />{title}{summary != null && <span className="sm">{summary}</span>}</button>
      {open && <div className="cv-acc-body" id={`sec-${id}`}>{children}</div>}
    </section>
  );
};

/** Coluna da direita: ficha contextual do lead, com seções que recolhem (e a ficha inteira pode ser ocultada). Cabeçalho, etapa e tarefas valem para todos; os campos e o contexto mudam conforme o NICHO (tipo do funil).
 *  Etapa e tarefas usam as mesmas funções do Pipeline: nada é duplicado nem paralelo. */
const LeadPanel = ({ personId, opportunityId, name, phone, email, unitId, conversationId, myId, isManager, onClose }: {
  personId: string; opportunityId: string | null; name: string; phone: string | null; email?: string | null; unitId?: string | null; conversationId: string; myId: string | null; isManager: boolean; onClose?: () => void;
}) => {
  const qc = useQueryClient(); const staff = useStaff();
  const [flash, setFlash] = useState<{ kind: "ok" | "err"; text: string } | null>(null); const [form, setForm] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  const [taskTitle, setTaskTitle] = useState(""); const [taskDue, setTaskDue] = useState(""); const [taskOpen, setTaskOpen] = useState(false);
  const opp = useQuery({ queryKey: ["crm-lead", opportunityId], enabled: !!opportunityId, queryFn: async () => {
    const { data, error } = await supabase.from("opportunities").select("id, title, value_cents, status, stage_id, owner_user_id, unit_id, person_id, pipeline_id, next_contact_at, last_contact_at, created_at, source, campaign, profile, pipeline:pipelines(id, name, kind)").eq("id", opportunityId!).single();
    if (error) throw error; return data as unknown as LeadOpp;
  } });
  const o = opp.data; const niche = nicheOf(o?.pipeline?.kind);
  const stages = useQuery({ queryKey: ["stages", o?.pipeline_id], enabled: !!o?.pipeline_id, queryFn: async () => (await supabase.from("pipeline_stages").select("*").eq("pipeline_id", o!.pipeline_id).order("position")).data as Stage[] });
  const tasks = useQuery({ queryKey: ["opp-tasks", opportunityId], enabled: !!opportunityId, queryFn: async () => (await supabase.from("crm_tasks").select("*").eq("opportunity_id", opportunityId!).is("done_at", null).order("due_at")).data as Task[] });
  const hist = useQuery({ queryKey: ["opp-hist", opportunityId], enabled: !!opportunityId, queryFn: async () => {
    const [i, e] = await Promise.all([
      supabase.from("interactions").select("id, channel, summary, created_at").eq("opportunity_id", opportunityId!).order("created_at", { ascending: false }).limit(20),
      supabase.from("opportunity_events").select("id, kind, created_at, from_stage_id, to_stage_id").eq("opportunity_id", opportunityId!).order("created_at", { ascending: false }).limit(20)]);
    return { interactions: i.data ?? [], events: e.data ?? [] };
  } });
  const unit = useQuery({ queryKey: ["crm-unit-name", unitId], enabled: !!unitId, queryFn: async () => (await supabase.from("units").select("name").eq("id", unitId!).single()).data?.name as string | undefined });
  const appts = useQuery({ queryKey: ["crm-lead-appts", personId], enabled: o?.pipeline?.kind === "patients", queryFn: async () => (await supabase.from("appointments").select("id, period, status").eq("person_id", personId).order("created_at", { ascending: false }).limit(60)).data ?? [] });
  const sales = useQuery({ queryKey: ["crm-lead-sales", personId], queryFn: async () => (await supabase.from("sales").select("id, total_cents, status, sold_at").eq("person_id", personId).eq("status", "confirmed")).data ?? [] });
  // mesma chave da conversa: uma só chamada alimenta o compositor e esta seção
  const chat = useQuery({ queryKey: ["crm-chat-state", conversationId], staleTime: 30000, retry: false, queryFn: () => fetchChatState(conversationId) });

  useEffect(() => { setForm(o?.profile ?? {}); }, [o?.id, JSON.stringify(o?.profile)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setFlash(null); setTaskOpen(false); }, [opportunityId]);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["crm-lead", opportunityId] }); void qc.invalidateQueries({ queryKey: ["opp-tasks", opportunityId] }); void qc.invalidateQueries({ queryKey: ["opp-hist", opportunityId] }); void qc.invalidateQueries({ queryKey: ["opps"] }); refreshConversations(qc, conversationId); };
  const ownerName = staff.data?.find((u) => u.user_id === o?.owner_user_id)?.name ?? (o?.owner_user_id === myId ? "Você" : "Sem responsável");

  const patch = async (p: Record<string, unknown>, ok: string) => { const { error } = await supabase.from("opportunities").update(p).eq("id", o!.id); if (error) setFlash({ kind: "err", text: errText(error) }); else { setFlash({ kind: "ok", text: ok }); refresh(); } };
  const saveProfile = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.rpc("crm_lead_profile_save", { p_opportunity: o!.id, p_profile: form });
    setBusy(false); if (error) return setFlash({ kind: "err", text: errText(error) }); setFlash({ kind: "ok", text: "Ficha salva." }); refresh();
  };
  const finish = async (id: string) => { await supabase.from("crm_tasks").update({ done_at: new Date().toISOString() }).eq("id", id); refresh(); };
  /** mesma gravação do Pipeline (OpportunitySheet): tarefa de acompanhamento ligada à oportunidade, sem sair da conversa */
  const addTask = async (e: FormEvent) => {
    e.preventDefault(); if (!taskTitle.trim() || !o) return; setBusy(true);
    const [{ data: u }, { data: person }] = await Promise.all([supabase.auth.getUser(), supabase.from("people").select("org_id").eq("id", o.person_id).single()]);
    const { error } = await supabase.from("crm_tasks").insert({ org_id: person?.org_id, unit_id: o.unit_id, opportunity_id: o.id, person_id: o.person_id, assignee_user_id: o.owner_user_id ?? u.user?.id, kind: "follow_up", title: taskTitle.trim(), due_at: taskDue ? new Date(taskDue).toISOString() : new Date().toISOString(), created_by: u.user?.id });
    setBusy(false); if (error) return setFlash({ kind: "err", text: errText(error) });
    setTaskTitle(""); setTaskDue(""); setTaskOpen(false); setFlash({ kind: "ok", text: "Tarefa criada." }); refresh();
  };

  const now = Date.now();
  const list = (appts.data ?? []).map((a) => ({ ...a, start: startOf(a.period as string) })).filter((a) => a.start);
  const next = list.filter((a) => a.start!.getTime() > now && ["scheduled", "confirmed"].includes(a.status)).sort((a, b) => a.start!.getTime() - b.start!.getTime())[0];
  const attended = list.filter((a) => a.status === "attended").length;
  const salesTotal = (sales.data ?? []).reduce((s, x) => s + Number(x.total_cents), 0);
  const stageName = (id: string | null) => stages.data?.find((s) => s.id === id)?.name ?? "—";
  const timeline = [
    ...(hist.data?.interactions ?? []).map((i) => ({ t: i.created_at, x: `${CH_LABEL[i.channel] ?? i.channel}: ${i.summary}` })),
    ...(hist.data?.events ?? []).map((e) => ({ t: e.created_at, x: e.kind === "stage_changed" ? `${EV_LABEL[e.kind]}: ${stageName(e.from_stage_id)} → ${stageName(e.to_stage_id)}` : EV_LABEL[e.kind] ?? e.kind })),
  ].sort((a, b) => b.t.localeCompare(a.t)).slice(0, 12);
  const cs = chat.data;
  const consent = !cs?.enabled ? null : cs.opted_out_at ? { t: "Pediu para não receber", bad: true, d: `Em ${fmtDateTime(cs.opted_out_at)}` } : cs.opt_in_at ? { t: "Autorizado", bad: false, d: `Desde ${fmtDateTime(cs.opt_in_at)}` } : { t: "Sem autorização", bad: false, d: "Autorização ainda não registrada" };

  return (
    <aside aria-label="Ficha do contato" className="cv-info" data-testid="lead-panel">
      {onClose && <div className="cv-info-head"><h3>Ficha do contato</h3><button className="cv-ib" onClick={onClose} aria-label="Ocultar a ficha" title="Ocultar a ficha" data-testid="lead-panel-close"><PanelRight size={20} aria-hidden /></button></div>}
      <div className="cv-info-body">
        <div className="cv-card0">
          <span aria-hidden className="cv-av">{initials(name)}</span>
          <div className="min-w-0"><b>{name}</b>
            <span className="s">{niche ? niche.label : "Contato"}{o && o.status === "won" ? " · Ganha" : o && o.status === "lost" ? " · Perdida" : ""}</span>
            {o && isStale({ ...o, person: null }) && <span className="block pt-1"><Badge tone="danger">Sem retorno há 48h+</Badge></span>}</div>
        </div>
        {flash && <p role={flash.kind === "err" ? "alert" : "status"} className="mx-4 my-2 text-sm" style={{ color: flash.kind === "err" ? "var(--cv-bad)" : "var(--cv-ok)" }}>{flash.text}</p>}

        <Section id="contato" title="Contato" defaultOpen testid="lead-contact">
          <dl className="cv-kv">
            <dt>Telefone</dt><dd>{phone ? <a className="cv-link" href={`tel:+${phone.replace(/\D/g, "")}`}>{fmtPhone(phone)}</a> : "Sem telefone cadastrado"}</dd>
            {email && <><dt>E-mail</dt><dd>{email}</dd></>}
            {unit.data && <><dt>Unidade</dt><dd>{unit.data}</dd></>}
          </dl>
          <Link className="cv-link inline-flex items-center gap-1" to={`/admin/pessoas?q=${encodeURIComponent(name)}`}><ExternalLink size={13} aria-hidden />Cadastro da pessoa</Link>
        </Section>

        {!opportunityId && (
          <Section id="oportunidade-vazia" title="Funil" defaultOpen>
            <p className="m-0" style={{ color: "var(--cv-fg2)" }}>Esta conversa não está ligada a uma oportunidade, então não há ficha por nicho. Crie ou abra uma oportunidade no <Link className="cv-link" to="/admin/crm/oportunidades">Pipeline</Link> e abra a conversa por ela.</p>
          </Section>
        )}
        {opportunityId && opp.isLoading && <p className="p-4 text-sm" style={{ color: "var(--cv-fg2)" }}>Carregando ficha…</p>}
        {opportunityId && opp.error && <p className="p-4 text-sm" role="alert" style={{ color: "var(--cv-bad)" }}>Não foi possível carregar a oportunidade.</p>}

        {o && (<>
          <Section id="funil" title="Funil" summary={o.pipeline?.name} defaultOpen testid="lead-opp">
            <p className="m-0 font-medium">{o.title}</p>
            <div><label htmlFor="ld-stage" className="block mb-1 text-xs">Etapa</label>
              <select id="ld-stage" value={o.stage_id} disabled={o.status !== "open"} onChange={(e) => void patch({ stage_id: e.target.value }, "Etapa atualizada.")}>
                {(stages.data ?? []).filter((s) => s.kind !== "lost" || s.id === o.stage_id).map((s) => <option key={s.id} value={s.id}>{s.name}{s.kind === "won" ? " (ganha)" : s.kind === "lost" ? " (perdida)" : ""}</option>)}</select>
              <p className="text-[11px] pt-1 m-0">Para marcar como perdida (com motivo), use o <Link className="cv-link" to="/admin/crm/oportunidades">Pipeline</Link>.</p></div>
            <div><label htmlFor="ld-next" className="block mb-1 text-xs">Próximo contato</label>
              <input id="ld-next" type="datetime-local" defaultValue={o.next_contact_at ? o.next_contact_at.slice(0, 16) : ""} key={o.next_contact_at ?? "none"} onBlur={(e) => e.target.value && patch({ next_contact_at: new Date(e.target.value).toISOString() }, "Próximo contato agendado.")} /></div>
            <dl className="cv-kv">
              <dt>Responsável</dt><dd data-testid="lead-owner">{ownerName}</dd>
              <dt>Valor</dt><dd className="tabular">{o.value_cents > 0 ? brl(o.value_cents) : "—"}</dd>
              <dt>Origem</dt><dd>{sourceLabel(o.source) || "—"}</dd>
              <dt>Campanha</dt><dd>{o.campaign ?? "—"}</dd>
              <dt>Criada em</dt><dd>{fmtDate(o.created_at)}</dd>
              <dt>Último contato</dt><dd>{o.last_contact_at ? fmtDateTime(o.last_contact_at) : "—"}</dd>
            </dl>
          </Section>

          <Section id="tarefas" title="Tarefas" summary={tasks.data?.length ? tasks.data.length : undefined} defaultOpen testid="lead-tasks">
            {(tasks.data ?? []).length === 0 && <p className="m-0">Nenhuma tarefa pendente.</p>}
            <ul className="grid gap-2 m-0 p-0 list-none">{(tasks.data ?? []).map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-2"><span>{t.title}<span className="block text-xs" style={{ color: new Date(t.due_at) < new Date() ? "var(--cv-bad)" : "var(--cv-fg2)" }}>{fmtDateTime(t.due_at)}</span></span>
                <button className="cv-link" onClick={() => void finish(t.id)}>Concluir</button></li>))}</ul>
            {o.status === "open" && (taskOpen ? (
              <form onSubmit={addTask} className="grid gap-2" data-testid="lead-task-form">
                <label htmlFor="ld-task-title" className="cv-sr">Nova tarefa</label>
                <input id="ld-task-title" placeholder="O que precisa ser feito" maxLength={200} value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} autoFocus />
                <label htmlFor="ld-task-due" className="text-xs">Para quando</label>
                <input id="ld-task-due" type="datetime-local" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
                <div className="flex gap-2"><button className="cv-btn" disabled={busy || !taskTitle.trim()}>Criar tarefa</button><button type="button" className="cv-btn ghost" onClick={() => setTaskOpen(false)}>Cancelar</button></div>
              </form>
            ) : <button type="button" className="cv-link text-left" onClick={() => setTaskOpen(true)} data-testid="lead-task-new">+ Nova tarefa</button>)}
          </Section>

          {niche && (
            <Section id="nicho" title={`Ficha · ${niche.short}`} testid="lead-niche">
              <form onSubmit={saveProfile} className="grid gap-3">
                {niche.note && <p className="text-[11px] rounded-md px-2.5 py-1.5 m-0" style={{ background: "var(--cv-surface2)" }}>{niche.note}</p>}
                {niche.fields.map((f) => (
                  <div key={f.key}><label htmlFor={`pf-${f.key}`} className="block mb-1 text-xs">{f.label}</label>
                    {f.options
                      ? <select id={`pf-${f.key}`} value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}><option value="">—</option>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                      : <input id={`pf-${f.key}`} maxLength={200} placeholder={f.placeholder} value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />}
                  </div>
                ))}
                <button className="cv-btn ghost w-fit" disabled={busy} data-testid="lead-save">{busy ? "Salvando…" : "Salvar ficha"}</button>
              </form>
            </Section>
          )}

          {consent && (
            <Section id="comunicacao" title="Comunicação" summary={<span className={consent.bad ? undefined : consent.t === "Autorizado" ? "cv-okt" : undefined} style={consent.bad ? { color: "var(--cv-bad)" } : undefined}>{consent.t}</span>} testid="lead-consent">
              <dl className="cv-kv"><dt>WhatsApp</dt><dd>{consent.d}{cs?.opt_in_source ? ` · ${cs.opt_in_source.replace(/_/g, " ")}` : ""}</dd></dl>
            </Section>
          )}

          {o.pipeline?.kind === "patients" && (
            <Section id="atendimentos" title="Atendimentos" testid="lead-appts">
              <p className="m-0 flex items-start gap-2"><CalendarCheck size={15} className="mt-0.5 shrink-0" aria-hidden /><span>{next?.start ? <>Próximo: <strong>{fmtDateTime(next.start.toISOString())}</strong> <span>({APPT_LABEL[next.status]})</span></> : "Nenhum atendimento futuro agendado."}</span></p>
              <p className="text-xs m-0">Atendimentos realizados: {attended}. Dados clínicos não aparecem aqui.</p>
            </Section>
          )}

          <Section id="formulario" title="Formulário preenchido" testid="lead-form"><PersonFormAnswers personId={personId} empty="Não preencheu formulário (quiz ou página)." /></Section>

          <Section id="vendas" title="Vendas confirmadas" summary={(sales.data ?? []).length || undefined} testid="lead-sales">
            {(sales.data ?? []).length === 0
              ? <p className="m-0">Nenhuma venda confirmada para esta pessoa.</p>
              : <p className="m-0 flex items-center gap-2"><ShoppingCart size={15} aria-hidden /><span><strong>{sales.data!.length}</strong> venda{sales.data!.length > 1 ? "s" : ""} · <span className="tabular">{brl(salesTotal)}</span></span></p>}
            {o.status === "open" && <Link className="cv-link" to={`/admin/financeiro/vendas?venda=${o.id}&pessoa=${o.person_id}&unidade=${o.unit_id}`}>Converter em venda</Link>}
          </Section>

          <Section id="atividades" title="Atividades" summary={timeline.length || undefined} testid="lead-activity">
            {timeline.length === 0 ? <p className="m-0">Nenhuma atividade registrada.</p>
              : <div className="cv-tl">{timeline.map((t, i) => <div key={i}>{t.x} · {fmtDateTime(t.t)}</div>)}</div>}
          </Section>

          <Section id="atalhos" title="Atalhos">
            <div className="flex flex-wrap gap-3">
              <Link className="cv-link inline-flex items-center gap-1" to="/admin/crm/oportunidades"><ExternalLink size={13} aria-hidden />Pipeline</Link>
              {isManager && <Link className="cv-link inline-flex items-center gap-1" to="/admin/crm/tarefas"><ExternalLink size={13} aria-hidden />Tarefas do CRM</Link>}
            </div>
          </Section>
        </>)}
      </div>
    </aside>
  );
};
export default LeadPanel;
