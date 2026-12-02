import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { errText } from "@/lib/ui";
import { normalizeSearch } from "./search";
import { ymd, useHome, usePortfolio } from "./data";
import { Drawer, Note } from "./ui";

interface Unit { id: string; name: string; timezone: string }
interface Svc { id: string; name: string; duration_min: number }
const MODES: [string, string][] = [["in_clinic", "Na unidade"], ["home_visit", "Domiciliar"], ["remote", "Remoto"]];

/** Novo agendamento em gaveta, no próprio calendário. Usa as MESMAS funções e regras da tela “Agendar e gerir”: horários livres (`available_slots`, que já respeita disponibilidade e
 *  conflito), `book_appointment` (conflito, sessões do pacote, fuso da unidade) e `appointment_set_mode` (formato). O paciente é escolhido entre os da sua carteira. Nada é enviado ao paciente. */
const NewAppointment = ({ open, onOpenChange, initialDate, onBooked }: { open: boolean; onOpenChange: (o: boolean) => void; initialDate?: string; onBooked: (note: string) => void }) => {
  const qc = useQueryClient(); const home = useHome(); const port = usePortfolio(); const profId = home.data?.professional.id;
  const units = useQuery({ queryKey: ["fx-units"], enabled: open, staleTime: 300_000, queryFn: async () => (await supabase.from("units").select("id, name, timezone").eq("active", true)).data as Unit[] });
  const mine = useQuery({ queryKey: ["fx-my-units", profId], enabled: open && !!profId, staleTime: 300_000, queryFn: async () => ((await supabase.from("professional_units").select("unit_id").eq("professional_id", profId!)).data ?? []).map((r) => (r as { unit_id: string }).unit_id) });
  const services = useQuery({ queryKey: ["services"], enabled: open, staleTime: 300_000, queryFn: async () => (await supabase.from("services").select("id, name, duration_min").eq("active", true)).data as Svc[] });
  const [unitId, setUnitId] = useState(""); const [svcId, setSvcId] = useState(""); const [date, setDate] = useState(initialDate ?? ymd(new Date())); const [slot, setSlot] = useState(""); const [mode, setMode] = useState("in_clinic");
  const [q, setQ] = useState(""); const [person, setPerson] = useState<{ id: string; name: string } | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const myUnits = useMemo(() => { const all = units.data ?? []; return mine.data && mine.data.length ? all.filter((u) => mine.data!.includes(u.id)) : all; }, [units.data, mine.data]);
  const unit = myUnits.find((u) => u.id === (unitId || myUnits[0]?.id));
  const slots = useQuery({ queryKey: ["fx-slots", profId, unit?.id, svcId, date], enabled: open && !!profId && !!unit && !!svcId, retry: false, queryFn: async () => { const { data, error } = await supabase.rpc("available_slots", { p_professional: profId, p_unit: unit!.id, p_service: svcId, p_date: date }); if (error) throw error; return (data as { slot_start: string }[]).map((r) => r.slot_start); } });
  const found = useMemo(() => { const n = normalizeSearch(q); return !n || person ? [] : (port.data ?? []).filter((p) => normalizeSearch(p.name).includes(n)).slice(0, 6); }, [q, port.data, person]);
  const reset = () => { setSlot(""); setPerson(null); setQ(""); setErr(null); setMode("in_clinic"); };

  const book = async () => {
    if (!person || !slot || !profId || !svcId || !unit) return setErr("Escolha paciente, serviço e horário.");
    setBusy(true); setErr(null);
    const { data: newId, error } = await supabase.rpc("book_appointment", { p_person: person.id, p_unit: unit.id, p_professional: profId, p_service: svcId, p_start: slot, p_package: null, p_opportunity: null });
    if (error) { setBusy(false); return setErr(errText(error)); }
    let note = "";
    if (mode !== "in_clinic" && newId) { const r = await supabase.rpc("appointment_set_mode", { p_id: newId as string, p_mode: mode }); if (r.error) note = ` Mas o formato não foi gravado: ${errText(r.error)}`; else if (mode === "home_visit" && !(r.data as { has_place?: boolean })?.has_place) note = " O paciente ainda não tem local definido: defina na ficha para estimar o deslocamento."; }
    setBusy(false); reset();
    for (const k of ["fx-cal", "fx-slots", "prof-home", "prof-carteira", "file-appts", "prof-registros-pendentes"]) void qc.invalidateQueries({ queryKey: [k] });
    onBooked(`Agendamento criado.${note}`); onOpenChange(false);
  };

  return (
    <Drawer open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }} title="Novo agendamento" description="As regras de disponibilidade, conflito e sessões do pacote são as mesmas da agenda. O horário segue o fuso da unidade.">
      <form className="grid gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); void book(); }} noValidate aria-label="Novo agendamento">
        <div><label htmlFor="na-pac" className="mb-1 block text-xs">Paciente (da sua carteira)</label>
          <input id="na-pac" className="hp-input" autoComplete="off" value={person ? person.name : q} onChange={(e) => { setPerson(null); setQ(e.target.value); }} placeholder="Digite o nome" />
          {found.length > 0 && <ul className="m-0 mt-1 grid gap-1 p-0" role="listbox" aria-label="Pacientes encontrados">{found.map((p) => <li key={p.person_id} className="list-none"><button type="button" className="fx-surface w-full p-2 text-left" onClick={() => { setPerson({ id: p.person_id, name: p.name }); setQ(""); }}>{p.name}<span className="block text-xs text-muted-foreground">{[p.unit, p.enrollment === "pending" ? "pendente de pagamento" : null].filter(Boolean).join(" · ")}</span></button></li>)}</ul>}
          {q.length > 1 && !person && found.length === 0 && <p className="m-0 mt-1 text-xs text-muted-foreground">Nenhum paciente seu com esse nome. Só pacientes com vínculo ativo com você aparecem.</p>}</div>
        {myUnits.length > 1 && <div><label htmlFor="na-un" className="mb-1 block text-xs">Unidade</label><select id="na-un" className="hp-input" value={unit?.id ?? ""} onChange={(e) => { setUnitId(e.target.value); setSlot(""); }}>{myUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>}
        <div><label htmlFor="na-svc" className="mb-1 block text-xs">Serviço</label><select id="na-svc" className="hp-input" value={svcId} onChange={(e) => { setSvcId(e.target.value); setSlot(""); }}><option value="">Selecione…</option>{services.data?.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.duration_min} min)</option>)}</select></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="na-dia" className="mb-1 block text-xs">Dia</label><input id="na-dia" type="date" className="hp-input" value={date} min={ymd(new Date())} onChange={(e) => { setDate(e.target.value); setSlot(""); }} /></div>
          <div><label htmlFor="na-slot" className="mb-1 block text-xs">Horário livre {unit ? `(${unit.timezone})` : ""}</label>
            <select id="na-slot" className="hp-input" value={slot} onChange={(e) => setSlot(e.target.value)}><option value="">{svcId ? (slots.isLoading ? "Carregando…" : slots.error ? "Não foi possível carregar" : slots.data?.length ? "Selecione…" : "Sem horários livres") : "Escolha o serviço"}</option>
              {slots.data?.map((s) => <option key={s} value={s}>{new Date(s).toLocaleTimeString("pt-BR", { timeZone: unit?.timezone, hour: "2-digit", minute: "2-digit" })}</option>)}</select></div>
        </div>
        <div><label htmlFor="na-mode" className="mb-1 block text-xs">Formato</label><select id="na-mode" className="hp-input" value={mode} onChange={(e) => setMode(e.target.value)}>{MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        {err && <p role="alert" className="m-0 text-sm" style={{ color: "hsl(var(--fx-red))" }}>{err}</p>}
        <Note>Agendar não envia nada ao paciente e não confirma presença. Cancelamento e falta seguem as regras de sessões do pacote.</Note>
        <div className="flex gap-2"><button type="submit" className="fx-btn" disabled={busy || !person || !slot} data-testid="na-salvar">{busy ? "Agendando…" : "Agendar"}</button><button type="button" className="fx-btn fx-btn-ghost" onClick={() => onOpenChange(false)}>Cancelar</button></div>
      </form>
    </Drawer>
  );
};
export default NewAppointment;
