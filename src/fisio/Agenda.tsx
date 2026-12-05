import { lazy, Suspense, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { errText, promptText } from "@/lib/ui";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { Msg, useMsg } from "@/lib/ui";
import { addDays, dayOf, dayStartIso, periodBounds, plural, useHome, usePortfolio, weekStart, ymd } from "./data";
import NewAppointment from "./NewAppointment";
import { APPT_STATUS, AppointmentCard, Drawer, Empty, ErrorBox, Loading, Note, StatusPill, Tabs, dateBR, timeBR, type FxTone } from "./ui";

const ManageAgenda = lazy(() => import("@/pages/admin/Agenda"));   // agendar, remarcar, pacotes, lista de espera e disponibilidade: as telas e regras de sempre
interface Row { id: string; period: string; status: string; person_id: string; patient: string; service: string; unit: string; start: string; end: string }
const VIEWS = [{ id: "dia", label: "Dia" }, { id: "semana", label: "Semana" }, { id: "mes", label: "Mês" }];
const ACTIONS: { status: string; label: string; hint: string; danger?: boolean }[] = [
  { status: "attended", label: "Compareceu", hint: "O paciente foi atendido." }, { status: "no_show", label: "Faltou", hint: "O paciente não compareceu e não cancelou." },
  { status: "professional_no_show", label: "Profissional ausente", hint: "Não desconta sessão do paciente." },
  { status: "cancelled_by_patient", label: "Paciente cancelou", hint: "Pede o motivo.", danger: true }, { status: "cancelled_by_clinic", label: "Clínica cancelou", hint: "Pede o motivo.", danger: true },
];
const stateOf = (s: string): "done" | "bad" | undefined => (s === "attended" ? "done" : ["no_show", "professional_no_show"].includes(s) || s.startsWith("cancelled") ? "bad" : undefined);

/** Agenda do profissional: calendário (dia, semana, mês) com os SEUS atendimentos como elemento principal; detalhes e ações ao selecionar. Agendar, remarcar, pacotes, espera e disponibilidade
 *  ficam em “Agendar e gerir” (mesmas regras de disponibilidade, conflito e sessões). Fuso: Brasília. */
const FisioAgenda = () => {
  const [sp, setSp] = useSearchParams(); const tab = sp.get("aba") === "gerir" ? "gerir" : "calendario";
  useRegisterPageMeta({ title: "Agenda", description: "Seus atendimentos por dia, semana ou mês. Horários de Brasília." });
  const setTab = (v: string) => { const n = new URLSearchParams(sp); if (v === "gerir") n.set("aba", "gerir"); else n.delete("aba"); setSp(n, { replace: true }); };
  return (
    <div className="fx-stack">
      <Tabs tabs={[{ id: "calendario", label: "Calendário" }, { id: "gerir", label: "Agendar e gerir" }]} value={tab} onChange={setTab} label="Agenda" />
      {tab === "calendario" ? <Calendar /> : <Suspense fallback={<Loading rows={2} />}><ManageAgenda /></Suspense>}
    </div>
  );
};

const Calendar = () => {
  const [sp, setSp] = useSearchParams(); const qc = useQueryClient(); const [msg, m] = useMsg();
  const view = VIEWS.some((v) => v.id === sp.get("vista")) ? sp.get("vista")! : "semana"; const today = ymd(new Date()); const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("data") ?? "") ? sp.get("data")! : today;
  const home = useHome(); const profId = home.data?.professional.id; const port = usePortfolio(); const names = useMemo(() => new Map((port.data ?? []).map((p) => [p.person_id, p.name])), [port.data]);   // nomes pela carteira (o servidor só devolve pacientes com vínculo seu)
  const [sel, setSel] = useState<Row | null>(null); const [busy, setBusy] = useState(false); const [creating, setCreating] = useState(false);
  const range = useMemo(() => {
    if (view === "dia") return { from: date, to: addDays(date, 1) };
    if (view === "semana") { const w = weekStart(date); return { from: w, to: addDays(w, 7) }; }
    const first = `${date.slice(0, 8)}01`; const g0 = weekStart(first); const next = new Date(`${first}T12:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1); const last = addDays(next.toISOString().slice(0, 10), -1);
    return { from: g0, to: addDays(weekStart(last), 7) };
  }, [view, date]);
  const q = useQuery({ queryKey: ["fx-cal", profId, range.from, range.to], enabled: !!profId, retry: false, queryFn: async () => {
    const { data, error } = await supabase.from("appointments").select("id, period, status, person_id, service:services(name), unit:units(name)").eq("professional_id", profId!).overlaps("period", `[${dayStartIso(range.from)},${dayStartIso(range.to)})`).limit(1500);
    if (error) throw error;
    return ((data ?? []) as unknown as { id: string; period: string; status: string; person_id: string; service: { name: string } | null; unit: { name: string } | null }[])
      .filter((a) => a.status !== "rescheduled").map((a) => { const [start, end] = periodBounds(a.period); return { id: a.id, period: a.period, status: a.status, person_id: a.person_id, patient: "", service: a.service?.name ?? "Atendimento", unit: a.unit?.name ?? "", start, end } as Row; })
      .sort((a, b) => a.start.localeCompare(b.start));
  } });
  const rows = useMemo(() => (q.data ?? []).map((r) => ({ ...r, patient: names.get(r.person_id) ?? "Paciente" })), [q.data, names]); const byDay = useMemo(() => { const c = new Map<string, Row[]>(); for (const r of rows) { const k = dayOf(r.start); c.set(k, [...(c.get(k) ?? []), r]); } return c; }, [rows]);
  const go = (d: string, v = view) => { const n = new URLSearchParams(sp); n.set("data", d); n.set("vista", v); setSp(n, { replace: true }); };
  const step = (dir: 1 | -1) => { if (view === "dia") go(addDays(date, dir)); else if (view === "semana") go(addDays(date, 7 * dir)); else { const d = new Date(`${date.slice(0, 8)}01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + dir); go(d.toISOString().slice(0, 10)); } };
  const title = view === "dia" ? new Date(`${date}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : view === "semana" ? `${dateBR(`${weekStart(date)}T12:00:00Z`)} a ${dateBR(`${addDays(weekStart(date), 6)}T12:00:00Z`)}` : new Date(`${date}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  const counts = useMemo(() => { const c = { open: 0, att: 0, bad: 0 }; for (const r of rows) { if (r.status === "attended") c.att++; else if (["scheduled", "confirmed"].includes(r.status)) c.open++; else c.bad++; } return c; }, [rows]);

  const setStatus = async (r: Row, s: string) => {
    let reason: string | null = null;
    if (s.startsWith("cancelled")) { reason = (await promptText("Cancelar agendamento", "Motivo do cancelamento", { multiline: true, confirmLabel: "Cancelar agendamento", danger: true })) ?? ""; if (!reason) return; }
    setBusy(true);
    const { error } = await supabase.rpc("set_appointment_status", { p_id: r.id, p_status: s, p_reason: reason }); setBusy(false);
    if (error) return m.err(errText(error)); m.ok("Situação atualizada."); setSel(null);
    void qc.invalidateQueries({ queryKey: ["fx-cal"] }); void qc.invalidateQueries({ queryKey: ["prof-home"] }); void qc.invalidateQueries({ queryKey: ["prof-registros-pendentes"] }); void qc.invalidateQueries({ queryKey: ["prof-carteira"] });
  };
  const card = (r: Row) => <AppointmentCard key={r.id} at={r.start} patient={r.patient} service={r.service} unit={r.unit} status={r.status} state={stateOf(r.status)} action={<button type="button" className="fx-link" onClick={() => setSel(r)}>Detalhes e ações</button>} />;
  const days = view === "semana" ? Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i)) : [];

  return (
    <div className="fx-stack" data-testid="fx-calendar">
      <Msg m={msg} />
      <div className="fx-filters" style={{ justifyContent: "space-between" }}>
        <div className="fx-filters"><button type="button" className="fx-iconbtn fx-surface" onClick={() => step(-1)} aria-label="Período anterior"><ChevronLeft size={18} aria-hidden /></button><button type="button" className="fx-iconbtn fx-surface" onClick={() => step(1)} aria-label="Próximo período"><ChevronRight size={18} aria-hidden /></button>
          <button type="button" className="fx-btn fx-btn-ghost fx-btn-sm" onClick={() => go(today)}>Hoje</button><h2 className="m-0 text-base first-letter:uppercase" aria-live="polite">{title}</h2></div>
        <div className="fx-filters"><button type="button" className="fx-btn fx-btn-sm" onClick={() => setCreating(true)} data-testid="novo-agendamento">Novo agendamento</button><div role="group" aria-label="Visualização" className="fx-filters">{VIEWS.map((v) => <button key={v.id} type="button" className="fx-chip" aria-pressed={view === v.id} onClick={() => go(date, v.id)}>{v.label}</button>)}</div></div>
      </div>
      <p className="m-0 text-[13px] text-muted-foreground" role="status">{q.isLoading ? "Carregando…" : `${plural(rows.length, "atendimento", "atendimentos")} · ${counts.open} a realizar · ${counts.att} realizado(s) · ${counts.bad} faltas/cancelamentos · horários de Brasília`}</p>
      {home.isLoading || q.isLoading ? <Loading rows={3} h="4.5rem" /> : home.error || q.error ? <ErrorBox onRetry={() => { void home.refetch(); void q.refetch(); }} /> : (<>
        {view === "dia" && (rows.length === 0 ? <Empty icon={CalendarDays} title="Nenhum atendimento neste dia" action={<button type="button" className="fx-btn fx-btn-sm" onClick={() => setCreating(true)}>Novo agendamento</button>}>Disponibilidade e conflitos são verificados ao agendar.</Empty> : <ul className="fx-stack m-0 p-0">{rows.map(card)}</ul>)}
        {view === "semana" && <div className="fx-weekgrid">{days.map((d) => (
          <section key={d} className="fx-daycol" data-today={d === today ? "1" : undefined} aria-label={new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}>
            <button type="button" className="fx-daycol-head" onClick={() => go(d, "dia")}><span>{new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" }).replace(".", "")}</span><b>{d.slice(8)}</b></button>
            {(byDay.get(d) ?? []).length === 0 ? <p className="fx-daycol-empty">Livre</p> : (byDay.get(d) ?? []).map((r) => { const [label, tone] = APPT_STATUS[r.status] ?? [r.status, "neutral" as FxTone]; return (
              <button key={r.id} type="button" className="fx-mini" data-state={stateOf(r.status)} onClick={() => setSel(r)} aria-label={`${timeBR(r.start)}, ${r.patient}, ${label}`}><b>{timeBR(r.start)}</b><span>{r.patient}</span><StatusPill tone={tone}>{label}</StatusPill></button>); })}
          </section>))}</div>}
        {view === "mes" && <div className="fx-month" role="grid" aria-label="Mês">{["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((d) => <span key={d} className="fx-month-h" role="columnheader">{d}</span>)}
          {Array.from({ length: Math.round((new Date(`${range.to}T12:00:00Z`).getTime() - new Date(`${range.from}T12:00:00Z`).getTime()) / 864e5) }, (_, i) => addDays(range.from, i)).map((d) => { const n = byDay.get(d)?.length ?? 0; const out = d.slice(0, 7) !== date.slice(0, 7); return (
            <button key={d} type="button" role="gridcell" className="fx-month-d" data-out={out ? "1" : undefined} data-today={d === today ? "1" : undefined} onClick={() => go(d, "dia")} aria-label={`${d.slice(8)}: ${n === 0 ? "sem atendimentos" : plural(n, "atendimento", "atendimentos")}`}><b>{d.slice(8)}</b>{n > 0 && <span className="fx-month-n">{n}</span>}</button>); })}</div>}
      </>)}
      <Note>Para remarcar ou ajustar disponibilidade use “Agendar e gerir”. Cancelar ou registrar falta aplica as regras de sessões do pacote do paciente.</Note>

      <NewAppointment open={creating} onOpenChange={setCreating} initialDate={date >= today ? date : today} onBooked={(t) => m.ok(t)} />
      <Drawer open={!!sel} onOpenChange={(o) => !o && setSel(null)} title={sel?.patient ?? ""} description={sel ? `${dateBR(sel.start, { weekday: "long", day: "2-digit", month: "long" })} às ${timeBR(sel.start)} · ${sel.service}${sel.unit ? ` · ${sel.unit}` : ""}` : undefined}>
        {sel && (<>
          <div><StatusPill tone={(APPT_STATUS[sel.status] ?? ["", "neutral"])[1] as FxTone}>{(APPT_STATUS[sel.status] ?? [sel.status])[0]}</StatusPill></div>
          <div className="flex flex-wrap gap-2"><Link to={`/fisio/pacientes?pessoa=${sel.person_id}`} className="fx-btn fx-btn-sm">Abrir ficha</Link>{["attended", "confirmed", "scheduled", "no_show"].includes(sel.status) && <Link to={`/fisio/pacientes?pessoa=${sel.person_id}&aba=evolucao`} className="fx-btn fx-btn-ghost fx-btn-sm">Registrar evolução</Link>}</div>
          <section><h3 className="text-sm">Marcar situação</h3><div className="grid gap-2">{ACTIONS.filter((a) => a.status !== sel.status).map((a) => <button key={a.status} type="button" disabled={busy} className={`fx-btn fx-btn-ghost${a.danger ? "" : ""}`} style={a.danger ? { color: "hsl(var(--fx-red))" } : undefined} onClick={() => void setStatus(sel, a.status)}>{a.label}<small className="font-normal text-muted-foreground"> — {a.hint}</small></button>)}</div></section>
          <p className="m-0 text-xs text-muted-foreground">Remarcar: use “Agendar e gerir”. O histórico de cada mudança fica registrado.</p>
        </>)}
      </Drawer>
    </div>
  );
};
export default FisioAgenda;
