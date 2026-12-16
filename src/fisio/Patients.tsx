import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Users } from "lucide-react";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { normalizeSearch } from "./search";
import { useAuth } from "@/auth/AuthProvider";
import { usePortfolio, type Portfolio } from "./data";
import Ficha from "./Ficha";
import { ChipGroup, Empty, ErrorBox, Loading, Meter, Note, PatientCard, SearchBox, StatusPill, dateBR, timeBR } from "./ui";

const PAGE = 24;
const nearEnd = (p: Portfolio) => p.plan_planned != null && p.plan_done != null && p.plan_done >= Math.max(1, Math.ceil(p.plan_planned * 0.8));
const FILTERS: { id: string; label: string; test: (p: Portfolio) => boolean }[] = [
  { id: "todos", label: "Todos", test: () => true },
  { id: "ativos", label: "Ativos", test: (p) => p.enrollment !== "pending" },
  { id: "pendentes", label: "Pendentes de pagamento", test: (p) => p.enrollment === "pending" },
  { id: "sem-retorno", label: "Sem retorno marcado", test: (p) => !p.next_at },
  { id: "plano-fim", label: "Plano perto do fim", test: nearEnd },
];

/** Carteira: só pacientes com vínculo ativo com o profissional (decidido no servidor). Com `?pessoa=` abre a ficha. */
const Patients = () => {
  const [sp, setSp] = useSearchParams(); const person = sp.get("pessoa");
  if (person) return <Ficha person={person} />;
  return <Wallet sp={sp} setSp={setSp} />;
};

const Wallet = ({ sp, setSp }: { sp: URLSearchParams; setSp: (n: URLSearchParams, o?: { replace?: boolean }) => void }) => {
  useRegisterPageMeta({ title: "Pacientes", description: "Sua carteira: quem atender, quem acompanhar e quem precisa de retorno." });
  const q = usePortfolio(); const { hasRole } = useAuth();
  const text = sp.get("q") ?? ""; const estado = FILTERS.some((f) => f.id === sp.get("estado")) ? sp.get("estado")! : "todos"; const unit = sp.get("unidade") ?? ""; const page = Math.max(1, Number(sp.get("pagina")) || 1);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v && !(k === "estado" && v === "todos")) n.set(k, v); else n.delete(k); if (k !== "pagina") n.delete("pagina"); setSp(n, { replace: true }); };
  const all = useMemo(() => q.data ?? [], [q.data]);
  const units = useMemo(() => [...new Map(all.filter((p) => p.unit_id).map((p) => [p.unit_id!, p.unit ?? "Unidade"])).entries()], [all]);
  const base = useMemo(() => { const n = normalizeSearch(text); return all.filter((p) => (!unit || p.unit_id === unit) && (!n || normalizeSearch(p.name).includes(n))); }, [all, text, unit]);
  const list = useMemo(() => base.filter(FILTERS.find((f) => f.id === estado)!.test), [base, estado]);
  const shown = list.slice(0, page * PAGE);
  const homonyms = useMemo(() => { const c = new Map<string, number>(); for (const p of all) c.set(normalizeSearch(p.name), (c.get(normalizeSearch(p.name)) ?? 0) + 1); return c; }, [all]);

  return (
    <div className="fx-stack-lg" data-testid="wallet">
      <div className="fx-stack">
        <div className="fx-filters"><SearchBox value={text} onChange={(v) => set("q", v)} label="Buscar paciente por nome" placeholder="Buscar paciente por nome" />
          {units.length > 1 && <div><label htmlFor="f-un" className="sr-only">Unidade</label><select id="f-un" className="hp-input" style={{ height: "2.5rem", minWidth: "11rem" }} value={unit} onChange={(e) => set("unidade", e.target.value)}><option value="">Todas as unidades</option>{units.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></div>}
        </div>
        <ChipGroup label="Filtrar por situação" value={estado} onChange={(v) => set("estado", v)} options={FILTERS.map((f) => ({ id: f.id, label: f.label, count: q.data ? base.filter(f.test).length : undefined }))} />
      </div>
      {q.isLoading ? <Loading rows={4} h="7rem" /> : q.error ? (hasRole("physio") ? <ErrorBox onRetry={() => void q.refetch()} /> : <Empty title="Ainda não há pacientes vinculados a você">Quem entra como parceiro não tem carteira de atendimento. Seus pacientes aparecem aqui quando houver vínculo com você.</Empty>) : all.length === 0 ? (
        <Empty icon={Users} title="Você ainda não tem pacientes vinculados">O vínculo é criado pelo gestor da unidade ou quando uma avaliação sua é agendada. Só pacientes com vínculo ativo aparecem aqui.</Empty>
      ) : list.length === 0 ? <Empty icon={Users} title="Nenhum paciente com estes filtros" action={<button type="button" className="fx-btn fx-btn-ghost fx-btn-sm" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Limpar filtros</button>}>Tente outro nome ou outra situação.</Empty> : (<>
        <p className="m-0 text-[13px] text-muted-foreground" role="status">{list.length} de {all.length} paciente(s)</p>
        <ul className="fx-grid m-0 p-0" data-testid="patient-list">{shown.map((p) => (
          <PatientCard key={p.person_id} to={`/fisio/pacientes?pessoa=${p.person_id}`} name={p.name}
            sub={[p.unit, homonyms.get(normalizeSearch(p.name))! > 1 && p.birth_year ? `nasc. ${p.birth_year}` : null, homonyms.get(normalizeSearch(p.name))! > 1 && !p.birth_year ? `vínculo desde ${dateBR(p.since, { day: "2-digit", month: "2-digit", year: "2-digit" })}` : null].filter(Boolean).join(" · ")}
            status={p.enrollment === "pending" ? <StatusPill tone="lilac">Pendente</StatusPill> : p.enrollment === "active" ? <StatusPill tone="done">Ativo</StatusPill> : <StatusPill>Sem matrícula</StatusPill>}
            rows={[["Último atendimento", p.last_attended ? dateBR(p.last_attended, { day: "2-digit", month: "2-digit", year: "2-digit" }) : "Nenhum realizado"], ["Próximo", p.next_at ? `${dateBR(p.next_at)} · ${timeBR(p.next_at)}` : "Sem retorno marcado"]]}
            extra={p.plan_planned != null && p.plan_done != null ? <div><div className="mb-1 flex justify-between text-[12px] text-muted-foreground"><span>Plano de sessões</span><b className="text-foreground">{p.plan_done} de {p.plan_planned}</b></div><Meter value={p.plan_done} max={p.plan_planned} label="Sessões realizadas do plano" /></div> : undefined} />))}</ul>
        {shown.length < list.length && <div className="fx-pager"><span>Mostrando {shown.length} de {list.length}</span><button type="button" className="fx-btn fx-btn-ghost fx-btn-sm" onClick={() => set("pagina", String(page + 1))}>Mostrar mais {Math.min(PAGE, list.length - shown.length)}</button></div>}
      </>)}
      <Note>“Pendente” = avaliação feita, aguardando a 1ª parcela quitada. “Venda feita” no CRM não ativa o paciente.</Note>
    </div>
  );
};
export default Patients;
