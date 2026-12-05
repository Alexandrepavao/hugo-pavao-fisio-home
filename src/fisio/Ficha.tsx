import { lazy, Suspense, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, CalendarPlus, Gauge, HeartPulse, ListChecks } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fmtDateTime } from "@/lib/format";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { btnDanger, btnGhost, confirmDialog, errText, Msg, useMsg } from "@/lib/ui";
import JourneyPanel from "@/pages/admin/JourneyPanel";
import PlaceEditor from "@/pages/admin/route/PlaceEditor";
import PhysioJourneyEditor from "@/portal/journey/PhysioJourneyEditor";
const PostureTab = lazy(() => import("@/postura/PostureTab"));
import PresentationEntry from "@/pages/apresentacao/PresentationEntry";
import { PhysioEvolution, type EvolutionData } from "@/portal/Evolution";
import { PrescriptionManager } from "@/portal/Training";
import { periodBounds, useHome, usePendingRecords, usePortfolio, type Portfolio } from "./data";
import { AppointmentCard, Avatar, AttentionCard, ChartCard, Empty, ErrorBox, FormSection, Kpi, KpiRow, Line, Loading, Meter, Note, Section, StatusPill, TabPanel, Tabs, dateBR, timeBR, type AttentionItem } from "./ui";

export const TABS = [
  { id: "resumo", label: "Resumo" }, { id: "avaliacao", label: "Avaliação" }, { id: "evolucao", label: "Evolução" }, { id: "postura", label: "Postura" },
  { id: "plano", label: "Plano e exercícios" }, { id: "agenda", label: "Agenda" }, { id: "apresentacao", label: "Apresentação e documentos" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const KIND: Record<string, string> = { plano_acabando: "Plano perto do fim", sem_retorno: "Sem retorno marcado", faltou: "Faltou recentemente", dor_subindo: "Dor alta registrada", adesao_baixa: "Pouca adesão aos exercícios", duvida: "Dúvida do paciente", chamado: "Chamado clínico" };
const CONTENT_KIND: Record<string, string> = { guidance: "Orientação", exercise_video: "Vídeo de exercício", questionnaire: "Questionário", program: "Programa" };
const fullDate = (iso: string) => `${dateBR(iso, { day: "2-digit", month: "2-digit", year: "numeric" })} às ${timeBR(iso)}`;

/** Ficha única do paciente (não há segunda ficha paralela): cabeçalho persistente + seções. Cada seção reaproveita os formulários e funções que já existiam; o conteúdo clínico só carrega ao abrir a seção. */
const Ficha = ({ person }: { person: string }) => {
  const [sp, setSp] = useSearchParams(); const raw = sp.get("aba") as TabId | null; const tab: TabId = TABS.some((t) => t.id === raw) ? raw! : "resumo";
  const port = usePortfolio(); const p = port.data?.find((x) => x.person_id === person);
  const firstName = (p?.name ?? "").split(" ")[0];
  useRegisterPageMeta({ title: p ? `Ficha de ${firstName}` : "Ficha do paciente", description: "Resumo do que importa agora; edite em cada seção." });
  const setTab = (id: string) => { const n = new URLSearchParams(sp); if (id === "resumo") n.delete("aba"); else n.set("aba", id); setSp(n, { replace: true }); };
  const journey = useQuery({ queryKey: ["pro-journey", person], retry: false, queryFn: async () => { const { data, error } = await supabase.rpc("professional_journey", { p_person: person }); if (error) throw error; return data as { goals?: { title: string; status: string; target_date: string | null }[] }; } });
  const goal = journey.data?.goals?.find((g) => g.status === "active");

  if (port.isLoading) return <Loading rows={2} h="6rem" />;
  if (port.error) return <ErrorBox onRetry={() => void port.refetch()} />;
  if (!p) return <div className="fx-stack"><Link to="/fisio/pacientes" className="fx-link"><ArrowLeft size={14} aria-hidden />Voltar para os pacientes</Link><Empty title="Paciente não encontrado na sua carteira">Só aparecem pacientes com vínculo ativo com você. Se o vínculo foi encerrado, o acesso à ficha também foi.</Empty></div>;
  const enr = p.enrollment === "pending" ? <StatusPill tone="lilac">Pendente de pagamento</StatusPill> : p.enrollment === "active" ? <StatusPill tone="done">Paciente ativo</StatusPill> : <StatusPill>Vínculo sem matrícula</StatusPill>;
  return (
    <div className="fx-stack" data-testid="patient-file">
      <Link to="/fisio/pacientes" className="fx-link"><ArrowLeft size={14} aria-hidden />Pacientes</Link>
      <header className="fx-fichahead fx-surface" data-testid="file-head">
        <Avatar name={p.name} size="lg" />
        <div className="min-w-0"><h2>{p.name}</h2><div className="mt-1 flex flex-wrap items-center gap-2">{enr}<span className="text-[13px] text-muted-foreground">{[p.unit, p.birth_year ? `nascido(a) em ${p.birth_year}` : null].filter(Boolean).join(" · ")}</span></div></div>
        <dl className="fx-fichahead-facts m-0">
          <div><dt>Objetivo principal</dt><dd className="m-0"><b>{journey.isLoading ? "…" : goal ? goal.title : "Ainda não definido"}</b></dd></div>
          <div><dt>Próximo atendimento</dt><dd className="m-0"><b>{p.next_at ? fullDate(p.next_at) : "Sem retorno marcado"}</b></dd></div>
          <div><dt>Vínculo com você desde</dt><dd className="m-0"><b>{dateBR(p.since, { day: "2-digit", month: "2-digit", year: "numeric" })}</b></dd></div>
        </dl>
      </header>
      <Tabs tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} value={tab} onChange={setTab} label="Seções da ficha" />
      <TabPanel id={tab}>
        {tab === "resumo" && <Summary person={person} p={p} />}
        {tab === "avaliacao" && <div className="fx-stack"><Note>A <b>avaliação guiada</b> (relato, áreas, condições, medidas e plano proposto) é feita na tela própria; aqui ficam objetivos, plano de sessões e reavaliações do acompanhamento.</Note><PresentationEntry person={person} /><JourneyPanel person={person} /></div>}
        {tab === "evolucao" && <div className="fx-stack"><PhysioEvolution person={person} /><PatientRecords person={person} /></div>}
        {tab === "postura" && <Suspense fallback={<Loading rows={2} h="4rem" />}><PostureTab person={person} name={p.name} /></Suspense>}
        {tab === "plano" && <div className="fx-stack"><PrescriptionManager person={person} /><ContentRelease person={person} /></div>}
        {tab === "agenda" && <AgendaTab person={person} unit={p.unit_id} />}
        {tab === "apresentacao" && <div className="fx-stack"><PhysioJourneyEditor person={person} firstName={firstName} /><PatientQuestions person={person} /></div>}
      </TabPanel>
    </div>
  );
};

const Summary = ({ person, p }: { person: string; p: Portfolio }) => {
  const home = useHome(); const rec = usePendingRecords();
  const evo = useQuery({ queryKey: ["prof-evolution", person], retry: false, queryFn: async () => { const { data, error } = await supabase.rpc("prof_patient_evolution", { p_person: person }); if (error) throw error; return data as EvolutionData; } });
  const items: AttentionItem[] = useMemo(() => (home.data?.alerts ?? []).filter((a) => a.person_id === person).map((a) => ({ text: `${KIND[a.kind]}: ${a.detail}`, high: a.kind === "chamado" || a.kind === "dor_subindo" })), [home.data, person]);
  const myRec = (rec.data ?? []).filter((r) => r.person_id === person);
  const pain = evo.data?.series.find((s) => s.instrument === "nprs");
  const painNow = pain?.points.length ? pain.points[pain.points.length - 1] : null;
  const nearEnd = p.plan_planned != null && p.plan_done != null && p.plan_done >= Math.max(1, Math.ceil(p.plan_planned * 0.8));
  return (
    <div className="fx-stack-lg">
      <PresentationEntry person={person} />
      <KpiRow>
        <Kpi label="Sessões do plano" value={p.plan_planned == null ? null : `${p.plan_done} de ${p.plan_planned}`} na="Sem plano de sessões ativo" icon={ListChecks} tone={nearEnd ? "warn" : undefined} sub={nearEnd ? "plano perto do fim — pensar na reavaliação" : "realizadas desde o início do plano"} def={{ formula: "atendimentos realizados desde o início do plano ativo ÷ sessões previstas pelo profissional", source: "agenda + plano de sessões", period: "desde o início do plano ativo", note: "O plano é sempre definido pelo profissional; nada é calculado a partir da condição." }} />
        <Kpi label="Último atendimento" value={p.last_attended ? dateBR(p.last_attended, { day: "2-digit", month: "2-digit", year: "2-digit" }) : null} na="Nenhum atendimento realizado" icon={CalendarClock} sub={p.last_attended ? `às ${timeBR(p.last_attended)}` : undefined} def={{ formula: "data do atendimento mais recente com situação “realizado”", source: "agenda", period: "todo o histórico" }} />
        <Kpi label="Próximo atendimento" value={p.next_at ? dateBR(p.next_at) : null} na="Sem retorno marcado" icon={CalendarPlus} tone={p.next_at ? undefined : "warn"} sub={p.next_at ? `às ${timeBR(p.next_at)}` : undefined} def={{ formula: "primeira consulta futura agendada ou confirmada", source: "agenda", period: "a partir de agora" }} />
        <Kpi label="Dor (última escala 0–10)" value={painNow ? painNow.value : null} na="Sem registro de dor" icon={HeartPulse} sub={painNow ? `registrada em ${dateBR(painNow.at)} · ${painNow.author}` : undefined} def={{ formula: "último valor da escala numérica de dor (NPRS) registrado", source: "medidas do paciente", period: "todo o histórico", note: "Ausência de registro não é dor zero." }} />
      </KpiRow>
      <div className="fx-cols">
        <div className="fx-stack-lg">
          <Section title="Atenção"><div data-testid="file-attention">{items.length === 0 ? <Empty icon={Gauge} title="Nada em atenção">Nenhum alerta ativo para este paciente.</Empty> : <ul className="m-0 p-0"><AttentionCard patient={p.name} items={items} /></ul>}</div></Section>
          <Section title="Registros pendentes" hint="Atendimentos realizados (14 dias) sem registro de sessão.">{myRec.length === 0 ? <Empty title="Tudo registrado">Nenhum atendimento realizado deste paciente está sem registro.</Empty> : (
            <ul className="fx-stack m-0 p-0">{myRec.map((r) => <li key={r.appointment_id} className="fx-surface fx-pad list-none flex items-center gap-3"><div className="min-w-0 flex-1"><b>{dateBR(r.starts_at)} às {timeBR(r.starts_at)}</b><span className="block text-[13px] text-muted-foreground">{r.service}</span></div><Link to={`/fisio/pacientes?pessoa=${person}&aba=evolucao`} className="fx-btn fx-btn-sm">Registrar</Link></li>)}</ul>)}</Section>
        </div>
        <ChartCard title="Dor ao longo do tempo" sub="Escala numérica 0–10 · menor é melhor" empty={evo.isLoading ? false : (pain?.points.length ?? 0) < 2} emptyText={evo.error ? "Não foi possível carregar a evolução." : pain?.points.length === 1 ? "Só há 1 registro: o gráfico aparece a partir do segundo." : "Sem registros de dor para desenhar."}
          base={pain ? `${pain.points.length} registro(s) deste paciente — descritivo, não indica eficácia` : undefined}
          help={<><p><b>Fórmula:</b> cada ponto é um registro real da escala de dor, na ordem da data; nada é estimado entre pontos.</p><p><b>Fonte:</b> medidas do paciente (prof_patient_evolution).</p></>}>
          {pain && <Line label="Dor (NPRS)" points={pain.points.map((x) => ({ x: dateBR(x.at), y: x.value }))} />}
        </ChartCard>
      </div>
    </div>
  );
};

const AgendaTab = ({ person, unit }: { person: string; unit: string | null }) => {
  const q = useQuery({ queryKey: ["file-appts", person], retry: false, queryFn: async () => {
    const { data, error } = await supabase.from("appointments").select("id, period, status, service:services(name), unit:units(name)").eq("person_id", person).limit(80); if (error) throw error;
    return (data ?? []) as unknown as { id: string; period: string; status: string; service: { name: string } | null; unit: { name: string } | null }[];
  } });
  const rows = (q.data ?? []).map((a) => ({ ...a, start: periodBounds(a.period)[0] })).sort((a, b) => b.start.localeCompare(a.start));
  const now = new Date().toISOString(); const future = rows.filter((r) => r.start >= now).reverse(); const past = rows.filter((r) => r.start < now);
  return (
    <div className="fx-stack-lg">
      <Section title="Próximos" action={<Link to="/fisio/agenda" className="fx-btn fx-btn-sm"><CalendarPlus size={14} aria-hidden />Agendar na agenda</Link>}>
        {q.isLoading ? <Loading rows={2} h="4rem" /> : q.error ? <ErrorBox onRetry={() => void q.refetch()} /> : future.length === 0 ? <Empty icon={CalendarPlus} title="Sem retorno marcado">Use a agenda para marcar a próxima consulta; disponibilidade e conflitos são verificados lá.</Empty> : <ul className="fx-stack m-0 p-0">{future.map((a) => <AppointmentCard key={a.id} at={a.start} patient={a.service?.name ?? "Atendimento"} service={fullDate(a.start)} unit={a.unit?.name ?? ""} status={a.status} />)}</ul>}
      </Section>
      <Section title="Histórico recente" hint={q.data ? `${past.length} atendimento(s) anteriores` : undefined}>
        {past.length === 0 ? <Empty title="Sem atendimentos anteriores" /> : <ul className="fx-stack m-0 p-0">{past.slice(0, 12).map((a) => <AppointmentCard key={a.id} at={a.start} patient={a.service?.name ?? "Atendimento"} service={dateBR(a.start, { day: "2-digit", month: "2-digit", year: "numeric" })} unit={a.unit?.name ?? ""} status={a.status} state={a.status === "attended" ? "done" : undefined} />)}</ul>}
      </Section>
      <FormSection title="Local para atendimento domiciliar" hint="Usado só para calcular a rota; o endereço não é enviado a serviços de mapas."><PlaceEditor kind="person" id={person} title="Local do paciente" hint="Marque o ponto no mapa ou cole as coordenadas." /></FormSection>
      {unit == null && <Note tone="warn">Este vínculo não tem unidade definida.</Note>}
    </div>
  );
};

const PatientRecords = ({ person }: { person: string }) => {
  const q = useQuery({ queryKey: ["care-activity", person], retry: false, queryFn: async () => { const { data, error } = await supabase.from("care_activity").select("id, done_at, pain_scale, note, needs_attention").eq("person_id", person).order("done_at", { ascending: false }).limit(30); if (error) throw error; return data ?? []; } });
  return (
    <FormSection title="Registros feitos pelo paciente" hint="Relato do paciente — separado da avaliação do profissional." badge={<span className="fx-tag" data-k="pac">Relato do paciente</span>}>
      {q.isLoading ? <Loading rows={1} h="3rem" /> : q.error ? <ErrorBox onRetry={() => void q.refetch()} /> : !q.data?.length ? <p className="text-sm text-muted-foreground">O paciente ainda não registrou nada.</p> : (
        <ul className="fx-stack m-0 p-0">{q.data.map((x) => <li key={x.id} className="fx-surface fx-pad list-none text-sm" style={x.needs_attention ? { borderColor: "hsl(var(--fx-red))" } : undefined}>{fmtDateTime(x.done_at)} · dor {x.pain_scale ?? "sem registro"} {x.needs_attention && <StatusPill tone="danger">Precisa de atendimento</StatusPill>}{x.note && <span className="block text-muted-foreground">{x.note}</span>}</li>)}</ul>)}
    </FormSection>
  );
};

const ContentRelease = ({ person }: { person: string }) => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [content, setContent] = useState(""); const [phase, setPhase] = useState("program"); const [note, setNote] = useState("");
  const contents = useQuery({ queryKey: ["care-contents"], queryFn: async () => (await supabase.from("care_contents").select("id, title, kind").is("archived_at", null)).data ?? [] });
  const list = useQuery({ queryKey: ["care-assigned", person], retry: false, queryFn: async () => { const { data, error } = await supabase.from("care_assignments").select("id, phase, released_at, revoked_at, content:care_contents(title)").eq("person_id", person).order("released_at", { ascending: false }); if (error) throw error; return (data ?? []) as unknown as { id: string; phase: string; released_at: string; revoked_at: string | null; content: { title: string } }[]; } });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["care-assigned", person] });
  const assign = async (e: FormEvent) => { e.preventDefault(); if (!content) return m.err("Selecione o conteúdo."); const { error } = await supabase.rpc("care_assign", { p_person: person, p_content: content, p_phase: phase, p_valid_until: null, p_note: note || null }); if (error) m.err(errText(error)); else { m.ok("Conteúdo liberado ao paciente."); setNote(""); refresh(); } };
  const revoke = async (id: string) => { if (!(await confirmDialog("Revogar este conteúdo?", "O paciente deixa de ver o conteúdo. O histórico fica guardado.", "Revogar", true))) return; const { error } = await supabase.rpc("care_revoke_assignment", { p_id: id }); error ? m.err(errText(error)) : refresh(); };
  return (
    <FormSection title="Conteúdos liberados ao paciente" hint="Orientações, vídeos e programas definidos por você — nada é liberado automaticamente.">
      <Msg m={msg} />
      <form onSubmit={assign} className="grid items-end gap-3 sm:grid-cols-3">
        <div><label htmlFor="cc" className="mb-1 block text-xs">Conteúdo</label><select id="cc" className="hp-input" value={content} onChange={(e) => setContent(e.target.value)}><option value="">Escolha…</option>{contents.data?.map((c) => <option key={c.id} value={c.id}>{c.title} ({CONTENT_KIND[c.kind]})</option>)}</select></div>
        <div><label htmlFor="cp" className="mb-1 block text-xs">Momento</label><select id="cp" className="hp-input" value={phase} onChange={(e) => setPhase(e.target.value)}><option value="before">Antes do atendimento</option><option value="after">Depois do atendimento</option><option value="program">Programa</option></select></div>
        <div><label htmlFor="cn" className="mb-1 block text-xs">Nota ao paciente</label><input id="cn" className="hp-input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <button className="fx-btn sm:w-fit">Liberar ao paciente</button>
      </form>
      {list.isLoading ? <Loading rows={1} h="3rem" /> : list.error ? <ErrorBox onRetry={() => void list.refetch()} /> : !list.data?.length ? <p className="text-sm text-muted-foreground">Nenhum conteúdo liberado ainda.</p> : (
        <ul className="fx-stack m-0 p-0">{list.data.map((a) => <li key={a.id} className="fx-surface fx-pad list-none flex flex-wrap items-center justify-between gap-2 text-sm"><span>{a.content.title} · {fmtDateTime(a.released_at)}</span>{a.revoked_at ? <StatusPill>Revogado</StatusPill> : <button type="button" className={btnDanger + " hp-btn-sm"} onClick={() => void revoke(a.id)}>Revogar</button>}</li>)}</ul>)}
    </FormSection>
  );
};

const PatientQuestions = ({ person }: { person: string }) => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [reply, setReply] = useState("");
  const q = useQuery({ queryKey: ["care-msgs", person], retry: false, queryFn: async () => { const { data, error } = await supabase.from("care_messages").select("id, sender, body, created_at").eq("person_id", person).order("created_at"); if (error) throw error; return data ?? []; } });
  const send = async (e: FormEvent) => { e.preventDefault(); if (!reply.trim()) return; const { error } = await supabase.rpc("care_reply", { p_person: person, p_body: reply }); if (error) m.err(errText(error)); else { setReply(""); void qc.invalidateQueries({ queryKey: ["care-msgs", person] }); } };
  return (
    <FormSection title="Canal de dúvidas" hint="Conversa com o paciente sobre o acompanhamento.">
      <Msg m={msg} />
      {q.isLoading ? <Loading rows={1} h="3rem" /> : q.error ? <ErrorBox onRetry={() => void q.refetch()} /> : !q.data?.length ? <p className="text-sm text-muted-foreground">Sem mensagens ainda.</p> : <ul className="fx-stack m-0 p-0">{q.data.map((x) => <li key={x.id} className="fx-surface fx-pad list-none max-w-lg text-sm" style={x.sender === "professional" ? { marginLeft: "auto", background: "hsl(var(--fx-blue-soft))" } : undefined}><span className="text-xs text-muted-foreground">{x.sender === "professional" ? "Você" : "Paciente"} · {fmtDateTime(x.created_at)}</span><br />{x.body}</li>)}</ul>}
      <form onSubmit={send} className="flex gap-2"><label className="sr-only" htmlFor="rp">Resposta</label><textarea id="rp" rows={2} className="hp-input" value={reply} onChange={(e) => setReply(e.target.value)} /><button className={btnGhost}>Responder</button></form>
    </FormSection>
  );
};
export default Ficha;
