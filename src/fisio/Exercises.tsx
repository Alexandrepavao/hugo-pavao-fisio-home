import { useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dumbbell, ImageOff, Plus, Video } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { confirmDialog, errText, inputCls, Msg, useMsg } from "@/lib/ui";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import type { Exercise } from "@/portal/Training";
import { normalizeSearch } from "./search";
import { Drawer, Empty, ErrorBox, Loading, Note, SearchBox, StatusPill } from "./ui";

const LEVEL: Record<string, string> = { iniciante: "Iniciante", intermediario: "Intermediário", avancado: "Avançado" };
const EMPTY = { title: "", region: "", level: "", equipment: "", instructions: "", contra: "", specs: [] as string[] };

/** Biblioteca de exercícios da clínica: busca, filtros, cards com metadados e mídia, detalhes antes de editar; cadastro e edição em gaveta; arquivar preserva as prescrições existentes. */
const ExerciseLibrary = () => {
  useRegisterPageMeta({ title: "Biblioteca de exercícios", description: "Exercícios da clínica para montar as prescrições dos pacientes." });
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [sp, setSp] = useSearchParams();
  const q = useQuery({ queryKey: ["exercise-lib"], retry: false, queryFn: async () => { const { data, error } = await supabase.rpc("exercise_list"); if (error) throw error; return (data ?? []) as Exercise[]; } });
  const specs = useQuery({ queryKey: ["specialties"], staleTime: 10 * 60_000, queryFn: async () => ((await supabase.from("specialties").select("key, label").order("sort")).data ?? []) as { key: string; label: string }[] });
  const [detail, setDetail] = useState<Exercise | null>(null); const [form, setForm] = useState<{ id: string | null } | null>(null); const [f, setF] = useState(EMPTY);
  const text = sp.get("q") ?? ""; const region = sp.get("regiao") ?? ""; const level = sp.get("nivel") ?? ""; const equip = sp.get("material") ?? ""; const area = sp.get("area") ?? "";
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const all = q.data ?? [];
  const opts = (pick: (x: Exercise) => string | null) => [...new Set(all.map(pick).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const list = useMemo(() => { const n = normalizeSearch(text); return all.filter((x) => (!n || normalizeSearch(`${x.title} ${x.region ?? ""} ${x.equipment ?? ""}`).includes(n)) && (!region || x.region === region) && (!level || x.level === level) && (!equip || x.equipment === equip) && (!area || x.specialties.includes(area))); }, [all, text, region, level, equip, area]);
  const specLabel = (k: string) => specs.data?.find((s) => s.key === k)?.label.replace("Fisioterapia ", "") ?? k;
  const openForm = (x?: Exercise) => { setDetail(null); setF(x ? { title: x.title, region: x.region ?? "", level: x.level ?? "", equipment: x.equipment ?? "", instructions: x.instructions ?? "", contra: x.contraindications ?? "", specs: x.specialties } : EMPTY); setForm({ id: x?.id ?? null }); };
  const save = async (e: FormEvent) => { e.preventDefault(); if (!form) return;
    const { error } = await supabase.rpc("exercise_save", { p_id: form.id, p_title: f.title, p_instructions: f.instructions || null, p_region: f.region || null, p_level: f.level || null, p_equipment: f.equipment || null, p_contra: f.contra || null, p_specialties: f.specs });
    if (error) return m.err(errText(error)); m.ok(form.id ? "Exercício atualizado." : "Exercício cadastrado."); setForm(null); void qc.invalidateQueries({ queryKey: ["exercise-lib"] }); };
  const archive = async (x: Exercise) => { if (!(await confirmDialog("Arquivar exercício?", "Ele deixa de aparecer para novas prescrições; prescrições existentes continuam.", "Arquivar", true))) return; const { error } = await supabase.rpc("exercise_archive", { p_id: x.id }); if (error) return m.err(errText(error)); setDetail(null); m.ok("Exercício arquivado."); void qc.invalidateQueries({ queryKey: ["exercise-lib"] }); };
  const sel = (id: string, label: string, v: string, values: string[], on: (s: string) => void, show: (s: string) => string = (s) => s) => <div><label htmlFor={id} className="sr-only">{label}</label><select id={id} className="hp-input" style={{ height: "2.5rem" }} value={v} onChange={(e) => on(e.target.value)}><option value="">{label}</option>{values.map((x) => <option key={x} value={x}>{show(x)}</option>)}</select></div>;

  return (
    <div className="fx-stack-lg" data-testid="exercise-library">
      <Msg m={msg} />
      <div className="fx-filters">
        <SearchBox value={text} onChange={(v) => set("q", v)} label="Buscar exercício" placeholder="Buscar por nome, região ou material" />
        {sel("fl-reg", "Região do corpo", region, opts((x) => x.region), (v) => set("regiao", v))}
        {sel("fl-lvl", "Nível", level, opts((x) => x.level), (v) => set("nivel", v), (v) => LEVEL[v] ?? v)}
        {sel("fl-mat", "Material", equip, opts((x) => x.equipment), (v) => set("material", v))}
        {specs.data && sel("fl-area", "Especialidade", area, specs.data.map((s) => s.key), (v) => set("area", v), specLabel)}
        <button type="button" className="fx-btn" onClick={() => openForm()} data-testid="novo-exercicio"><Plus size={16} aria-hidden />Novo exercício</button>
      </div>
      {q.isLoading ? <Loading rows={3} h="7rem" /> : q.error ? <ErrorBox onRetry={() => void q.refetch()} /> : all.length === 0 ? <Empty icon={Dumbbell} title="A biblioteca está vazia" action={<button type="button" className="fx-btn fx-btn-sm" onClick={() => openForm()}>Cadastrar o primeiro exercício</button>}>Cadastre exercícios para poder prescrevê-los aos pacientes. Nada é prescrito automaticamente.</Empty> : list.length === 0 ? <Empty title="Nenhum exercício com estes filtros" action={<button type="button" className="fx-btn fx-btn-ghost fx-btn-sm" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Limpar filtros</button>} /> : (<>
        <p className="m-0 text-[13px] text-muted-foreground" role="status">{list.length} de {all.length} exercício(s)</p>
        <ul className="fx-grid m-0 p-0">{list.map((x) => (
          <li key={x.id} className="list-none" data-testid="exercise-row"><button type="button" className="fx-surface fx-pcard fx-cardlink w-full text-left" onClick={() => setDetail(x)} aria-label={`Ver detalhes de ${x.title}`}>
            <div className="fx-media" data-has={x.has_video ? "1" : undefined}>{x.has_video ? <><Video size={22} aria-hidden /><span>Vídeo disponível</span></> : <><ImageOff size={22} aria-hidden /><span>Sem mídia</span></>}</div>
            <div className="fx-pcard-head"><div className="min-w-0 flex-1"><b>{x.title}</b><small>{[x.region, x.level && LEVEL[x.level], x.equipment].filter(Boolean).join(" · ") || "Sem metadados"}</small></div></div>
            {x.specialties.length > 0 && <div className="flex flex-wrap gap-1">{x.specialties.slice(0, 3).map((s) => <StatusPill key={s} tone="info">{specLabel(s)}</StatusPill>)}</div>}
          </button></li>))}</ul>
      </>)}

      <Drawer open={!!detail} onOpenChange={(o) => !o && setDetail(null)} title={detail?.title ?? ""} description={detail ? [detail.region, detail.level && LEVEL[detail.level], detail.equipment].filter(Boolean).join(" · ") : undefined}>
        {detail && (<>
          <div className="fx-media" data-has={detail.has_video ? "1" : undefined}>{detail.has_video ? <><Video size={22} aria-hidden /><span>Vídeo disponível para o paciente</span></> : <><ImageOff size={22} aria-hidden /><span>Sem mídia</span></>}</div>
          <section><h3 className="text-sm">Como fazer <span className="fx-tag" data-k="pac">o paciente vê</span></h3><p className="m-0 whitespace-pre-line text-sm">{detail.instructions || "Sem instruções escritas."}</p></section>
          <section><h3 className="text-sm">Contraindicações <span className="fx-tag" data-k="int">só o fisio vê</span></h3><p className="m-0 whitespace-pre-line text-sm">{detail.contraindications || "Nenhuma registrada."}</p></section>
          {detail.specialties.length > 0 && <div className="flex flex-wrap gap-1">{detail.specialties.map((s) => <StatusPill key={s} tone="info">{specLabel(s)}</StatusPill>)}</div>}
          <div className="flex flex-wrap gap-2 pt-2"><button type="button" className="fx-btn" onClick={() => openForm(detail)}>Editar</button><button type="button" className="fx-btn fx-btn-ghost" onClick={() => void archive(detail)}>Arquivar</button></div>
          <Note>Para prescrever, abra a ficha do paciente › Plano e exercícios. Prescrição é sempre uma decisão sua.</Note>
        </>)}
      </Drawer>
      <Drawer open={!!form} onOpenChange={(o) => !o && setForm(null)} title={form?.id ? "Editar exercício" : "Novo exercício"} description="Contraindicações e notas internas ficam restritas ao profissional.">
        <form onSubmit={save} className="grid gap-3 text-sm" aria-label="Exercício">
          <div><label htmlFor="ex-t" className="mb-1 block text-xs">Nome</label><input id="ex-t" className={inputCls} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required maxLength={120} /></div>
          <div><label htmlFor="ex-r" className="mb-1 block text-xs">Região do corpo</label><input id="ex-r" className={inputCls} value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} maxLength={60} /></div>
          <div><label htmlFor="ex-l" className="mb-1 block text-xs">Nível</label><select id="ex-l" className={inputCls} value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}><option value="">—</option>{Object.entries(LEVEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label htmlFor="ex-e" className="mb-1 block text-xs">Material</label><input id="ex-e" className={inputCls} value={f.equipment} onChange={(e) => setF({ ...f, equipment: e.target.value })} maxLength={120} /></div>
          <div><label htmlFor="ex-i" className="mb-1 block text-xs">Como fazer (o paciente vê)</label><textarea id="ex-i" rows={4} className={inputCls} value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} maxLength={3000} /></div>
          <div><label htmlFor="ex-c" className="mb-1 block text-xs">Contraindicações (só o fisio vê)</label><input id="ex-c" className={inputCls} value={f.contra} onChange={(e) => setF({ ...f, contra: e.target.value })} maxLength={1000} /></div>
          <fieldset><legend className="mb-1 text-xs">Especialidades</legend><div className="flex flex-wrap gap-3">{specs.data?.map((s) => <label key={s.key} className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={f.specs.includes(s.key)} onChange={(e) => setF({ ...f, specs: e.target.checked ? [...f.specs, s.key] : f.specs.filter((x) => x !== s.key) })} />{s.label.replace("Fisioterapia ", "")}</label>)}</div></fieldset>
          <div className="flex gap-2"><button className="fx-btn">{form?.id ? "Salvar" : "Cadastrar"}</button><button type="button" className="fx-btn fx-btn-ghost" onClick={() => setForm(null)}>Cancelar</button></div>
        </form>
      </Drawer>
    </div>
  );
};
export default ExerciseLibrary;
