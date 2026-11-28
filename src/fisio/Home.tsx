import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, CalendarClock, ClipboardList, Stethoscope, UserCheck, Wallet } from "lucide-react";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { Alert, addDays, dayOf, periodBounds, dayStartIso, greeting, plural, usePendingRecords, usePortfolio, useHome, useMyAppointments, weekStart, ymd, TZ } from "./data";
import { AppointmentCard, AttentionCard, Bars, ChartCard, Empty, ErrorBox, Kpi, KpiRow, Loading, Note, Section, StatusPill, dateBR, timeBR, type AttentionItem } from "./ui";

const KIND: Record<Alert["kind"], string> = { plano_acabando: "Plano perto do fim", sem_retorno: "Sem retorno marcado", faltou: "Faltou recentemente", dor_subindo: "Dor alta registrada", adesao_baixa: "Pouca adesão aos exercícios", duvida: "Dúvida do paciente", chamado: "Chamado clínico" };
const HIGH = new Set<Alert["kind"]>(["chamado", "dor_subindo"]);
const OPEN = ["scheduled", "confirmed"];

/** Início: painel de trabalho do dia. Cada número tem fórmula, fonte e período em “Como é calculado”; sem dado não há zero inventado. */
const FisioHome = () => {
  const home = useHome(); const port = usePortfolio(); const rec = usePendingRecords();
  const d = home.data; const first = d?.professional.name.split(" ")[0];
  const today = ymd(new Date()); const ws = weekStart(today);
  const weekQ = useMyAppointments(d?.professional.id, dayStartIso(ws), dayStartIso(addDays(ws, 7)));
  useRegisterPageMeta({ title: first ? `${greeting()}, ${first}` : "Início", description: `${new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: TZ })} · horários de Brasília` });
  const attRef = useRef<HTMLDivElement>(null); const [allAtt, setAllAtt] = useState(false);

  const now = Date.now();
  const toDo = useMemo(() => (d?.today ?? []).filter((a) => OPEN.includes(a.status) && new Date(a.ends_at).getTime() > now), [d, now]);
  const next = toDo[0];
  const active = (port.data ?? []).filter((p) => p.enrollment !== "pending").length; const pendingEnr = (port.data ?? []).filter((p) => p.enrollment === "pending").length;
  const byPatient = useMemo(() => {
    const m = new Map<string, { patient: string; items: AttentionItem[] }>();
    for (const a of d?.alerts ?? []) { const g = m.get(a.person_id) ?? { patient: a.patient, items: [] }; const text = `${KIND[a.kind]}: ${a.detail}`; if (!g.items.some((i) => i.text === text)) g.items.push({ text, high: HIGH.has(a.kind) }); m.set(a.person_id, g); }
    return [...m.entries()].map(([id, v]) => ({ id, ...v })).sort((a, b) => Number(b.items.some((i) => i.high)) - Number(a.items.some((i) => i.high)) || a.patient.localeCompare(b.patient));
  }, [d]);
  const nRec = rec.data?.length; const nAtt = d ? byPatient.length : undefined;
  const pendingTotal = nRec !== undefined && nAtt !== undefined ? nRec + nAtt : null;

  const week = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i)); const by = new Map<string, number>(); const st = { open: 0, att: 0, no: 0, canc: 0 };
    for (const a of weekQ.data ?? []) { const day = dayOf(periodBounds(a.period)[0]); by.set(day, (by.get(day) ?? 0) + (a.status === "rescheduled" ? 0 : 1)); if (OPEN.includes(a.status)) st.open++; else if (a.status === "attended") st.att++; else if (a.status === "no_show") st.no++; else if (a.status.startsWith("cancelled")) st.canc++; }
    return { days, by, st, total: st.open + st.att + st.no + st.canc };
  }, [weekQ.data, ws]);

  if (home.isLoading) return <div className="fx-stack" data-testid="physio-home"><Loading rows={1} h="8rem" /><Loading rows={2} h="6rem" /></div>;
  if (home.error || !d) return <ErrorBox onRetry={() => void home.refetch()}>Não foi possível carregar o seu painel. Nada foi alterado.</ErrorBox>;

  const primary = next ? { to: `/fisio/pacientes?pessoa=${next.person_id}`, label: `Abrir a ficha de ${next.patient.split(" ")[0]}` } : nRec ? { to: `/fisio/pacientes?pessoa=${rec.data![0].person_id}&aba=evolucao`, label: "Registrar evolução pendente" } : { to: "/fisio/agenda", label: "Ver a agenda" };
  return (
    <div className="fx-stack-lg" data-testid="physio-home">
      <section className="fx-hero" aria-label="Próximo atendimento" data-testid="next-appt">
        {next ? (<>
          <p className="fx-eyebrow">Próximo atendimento · {plural(toDo.length, "atendimento ainda por realizar hoje", "atendimentos ainda por realizar hoje")}</p>
          <h2>{timeBR(next.starts_at)} — {next.patient}</h2>
          <p>{next.service} · {next.unit}</p>
        </>) : (<>
          <p className="fx-eyebrow">Próximo atendimento</p>
          <h2>{d.today.length === 0 ? "Nenhum atendimento hoje" : "Nada mais por realizar hoje"}</h2>
          <p>{nRec ? `Você tem ${plural(nRec, "atendimento realizado sem registro", "atendimentos realizados sem registro")}.` : "Aproveite para revisar pacientes em atenção ou consultar a agenda da semana."}</p>
        </>)}
        <div className="flex flex-wrap gap-2"><Link to={primary.to} className="fx-btn">{primary.label}</Link><Link to="/fisio/agenda" className="fx-btn fx-btn-ghost">Agenda</Link></div>
      </section>

      <KpiRow>
        <Kpi label="Atendimentos de hoje" value={d.today.length} icon={CalendarCheck} sub={`${d.today.filter((a) => a.status === "attended").length} realizado(s)`} def={{ formula: "contagem dos seus atendimentos com início hoje, exceto remarcados", source: "agenda (appointments)", period: "hoje, fuso de Brasília", scope: "somente os seus atendimentos" }} />
        <Kpi label="Ainda a realizar" value={toDo.length} icon={CalendarClock} sub="agendados ou confirmados, ainda não encerrados" def={{ formula: "atendimentos de hoje com situação agendado/confirmado cujo horário final ainda não passou", source: "agenda (appointments)", period: "hoje, fuso de Brasília" }} />
        <Kpi label="Pacientes ativos" value={port.data ? active : null} na={port.isLoading ? "Carregando…" : "Não foi possível calcular"} icon={UserCheck} sub={pendingEnr ? `vinculados a você · +${pendingEnr} pendente(s) de pagamento` : "vinculados a você"} to="/fisio/pacientes?estado=ativos" def={{ formula: "pacientes com vínculo assistencial ativo com você e matrícula ativa (ou sem matrícula, vínculo anterior ao fluxo de avaliação)", source: "vínculos assistenciais + matrículas (prof_carteira)", period: "situação de hoje", scope: "os pendentes de pagamento são contados à parte e não entram aqui", note: "Matrícula pendente = avaliação feita, aguardando a 1ª parcela quitada." }} />
        <Kpi label="Pendências" value={pendingTotal} na={rec.isLoading ? "Carregando…" : "Não foi possível calcular"} icon={ClipboardList} tone={pendingTotal ? "warn" : undefined} sub={`${nRec ?? 0} para registrar · ${nAtt ?? 0} em atenção`} onClick={() => attRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })}
          def={{ formula: "atendimentos seus realizados, nos últimos 14 dias, sem registro de sessão  +  pacientes seus com ao menos um alerta (um paciente conta uma vez)", source: "registros de sessão (prof_registros_pendentes) e alertas do painel (prof_home)", period: "situação de hoje; registros dos últimos 14 dias", scope: "só pacientes com vínculo ativo com você" }} />
      </KpiRow>

      <div className="fx-cols">
        <div className="fx-stack-lg">
          <Section title="Agenda do dia" hint={d.today.length ? plural(d.today.length, "atendimento", "atendimentos") + " hoje" : undefined} action={<Link to="/fisio/agenda" className="fx-link">Abrir agenda</Link>}>
            {d.today.length === 0 ? <Empty icon={CalendarCheck} title="Nenhum atendimento hoje" action={<Link to="/fisio/agenda" className="fx-btn fx-btn-ghost fx-btn-sm">Ver a semana na agenda</Link>}>Quando houver consulta marcada para hoje, ela aparece aqui com o horário e o estado.</Empty> : (
              <ul className="fx-stack m-0 p-0" data-testid="today-list">{d.today.map((a) => (
                <AppointmentCard key={a.id} at={a.starts_at} patient={a.patient} service={a.service} unit={a.unit} status={a.status} highlight={a.id === next?.id}
                  state={a.id === next?.id ? "next" : a.status === "attended" ? "done" : ["no_show", "cancelled_by_patient", "cancelled_by_clinic", "professional_no_show"].includes(a.status) ? "bad" : undefined}
                  action={<Link to={`/fisio/pacientes?pessoa=${a.person_id}`} className="fx-link">Abrir ficha</Link>} />))}</ul>)}
          </Section>

          <div ref={attRef} tabIndex={-1} id="atencao" style={{ scrollMarginTop: "5rem" }}>
            <Section title="Pacientes que precisam de atenção" hint="Um cartão por paciente, só de pacientes com vínculo ativo com você.">
              {byPatient.length === 0 ? <Empty title="Nada pendente agora" icon={UserCheck}>Nenhum paciente seu tem alerta neste momento.</Empty> : (<>
                <ul className="fx-stack m-0 p-0" data-testid="physio-alerts">{(allAtt ? byPatient : byPatient.slice(0, 5)).map((g) => <AttentionCard key={g.id} patient={g.patient} items={g.items} to={`/fisio/pacientes?pessoa=${g.id}`} />)}</ul>
                {byPatient.length > 5 && <button type="button" className="fx-link mt-3" onClick={() => setAllAtt((v) => !v)}>{allAtt ? "Mostrar menos" : `Ver os outros ${byPatient.length - 5} pacientes`}</button>}
              </>)}
            </Section>
          </div>
        </div>

        <div className="fx-stack-lg">
          <Section title="Para registrar" hint="Atendimentos realizados (14 dias) sem registro de sessão.">
            {rec.isLoading ? <Loading rows={2} h="3.5rem" /> : rec.error ? <ErrorBox onRetry={() => void rec.refetch()} /> : !rec.data?.length ? <Empty icon={ClipboardList} title="Tudo registrado">Nenhum atendimento realizado está sem registro.</Empty> : (
              <ul className="fx-stack m-0 p-0" data-testid="pending-records">{rec.data.slice(0, 5).map((r) => (
                <li key={r.appointment_id} className="fx-surface fx-pad list-none flex items-center gap-3"><div className="min-w-0 flex-1"><b className="block truncate">{r.patient}</b><span className="text-[13px] text-muted-foreground">{dateBR(r.starts_at)} às {timeBR(r.starts_at)} · {r.service}</span></div><Link to={`/fisio/pacientes?pessoa=${r.person_id}&aba=evolucao`} className="fx-btn fx-btn-sm">Registrar</Link></li>))}
                {rec.data.length > 5 && <li className="list-none text-[13px] text-muted-foreground">+ {rec.data.length - 5} outros — abra a ficha do paciente para ver todos.</li>}</ul>)}
          </Section>

          <ChartCard title="Sua semana" sub={`${dateBR(ws + "T12:00:00Z")} a ${dateBR(addDays(ws, 6) + "T12:00:00Z")}`} empty={weekQ.isLoading ? false : week.total === 0} emptyText="Sem atendimentos nesta semana." base={weekQ.error ? "Não foi possível carregar a semana." : `${plural(week.total, "atendimento", "atendimentos")} (remarcados não contam)`}
            help={<><p><b>Fórmula:</b> contagem dos seus atendimentos por dia e por situação.</p><p><b>Fonte:</b> agenda. <b>Período:</b> segunda a domingo da semana atual, fuso de Brasília.</p></>}>
            <div className="fx-week" role="list" aria-label="Atendimentos por dia">{week.days.map((day) => (
              <div key={day} className="fx-day" role="listitem" data-today={day === today ? "1" : undefined}><span>{new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" }).replace(".", "")}</span><b>{week.by.get(day) ?? 0}</b></div>))}</div>
            <Bars data={[{ label: "A realizar", value: week.st.open, tone: "info" }, { label: "Realizados", value: week.st.att }, { label: "Faltas", value: week.st.no, tone: "danger" }, { label: "Cancelados", value: week.st.canc, tone: "warn" }]} />
          </ChartCard>

          <Section title="Continuar de onde parou">
            <div className="fx-grid" style={{ gridTemplateColumns: "1fr" }}>
              <Link to="/fisio/pacientes?estado=pendentes" className="fx-surface fx-pad flex items-center gap-3 no-underline text-inherit hover:shadow-md"><Stethoscope size={20} aria-hidden className="text-primary" /><span className="flex-1"><b className="block">Continuar avaliação</b><span className="text-[13px] text-muted-foreground">{port.data ? `${plural(pendingEnr, "paciente pendente", "pacientes pendentes")} de pagamento` : "Pacientes em avaliação e apresentação"}</span></span><StatusPill tone="lilac">Pendentes</StatusPill></Link>
              <Link to="/fisio/repasses" className="fx-surface fx-pad flex items-center gap-3 no-underline text-inherit hover:shadow-md"><Wallet size={20} aria-hidden className="text-primary" /><span className="flex-1"><b className="block">Consultar repasses</b><span className="text-[13px] text-muted-foreground">Extrato por atendimento, previsto × pago</span></span></Link>
            </div>
          </Section>
        </div>
      </div>
      {port.error && <Note tone="warn">Não foi possível carregar a sua carteira agora; os números de pacientes podem estar incompletos.</Note>}
    </div>
  );
};
export default FisioHome;
