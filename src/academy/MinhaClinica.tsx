import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, GraduationCap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { errText } from "@/lib/ui";
import { useEquipe, type Biblioteca } from "./data";

interface Etapa { id: string; title: string; objective: string | null; course_id: string | null; tarefas: { id: string; title: string }[] }

/** Minha clínica: a formação aplicada ao negócio. Aulas assistidas e tarefas feitas são medidas separadas. */
export default function MinhaClinica({ b }: { b: Biblioteca }) {
  const qc = useQueryClient(); const [aberta, setAberta] = useState<string | null>(null); const [erro, setErro] = useState(""); const person = b.acesso?.person;
  const etapas = useQuery({ queryKey: ["academy-etapas", person], queryFn: async () => {
    const e = await supabase.from("academy_clinic_steps").select("id, title, objective, course_id").eq("published", true).order("position"); if (e.error) throw e.error;
    const t = await supabase.from("academy_clinic_tasks").select("id, title, step_id").order("position"); if (t.error) throw t.error;
    return e.data.map((s) => ({ ...s, tarefas: t.data.filter((x) => x.step_id === s.id) })) as Etapa[];
  } });
  const feitas = useQuery({ queryKey: ["academy-tarefas", person], enabled: !!person, queryFn: async () => { const { data, error } = await supabase.from("academy_clinic_done").select("task_id").eq("person_id", person!); if (error) throw error; return new Set(data.map((x) => x.task_id as string)); } });
  const equipe = useEquipe();   // a equipe confere as etapas sem precisar de produto
  const temGestao = equipe || b.cursos.some((c) => c.area === "gestao") || !!b.acesso?.areas.some((x) => x.area === "gestao" && x.status === "active");
  const done = feitas.data ?? new Set<string>();
  const lista = etapas.data ?? [];
  const totalT = lista.reduce((t, e) => t + e.tarefas.length, 0); const nFeitas = lista.reduce((t, e) => t + e.tarefas.filter((x) => done.has(x.id)).length, 0);
  const gestao = b.cursos.filter((c) => c.area === "gestao").map((c) => b.contagem(c.id)); const aulasT = gestao.reduce((t, x) => t + x.total, 0);
  const pa = aulasT ? Math.round((gestao.reduce((t, x) => t + x.feitas, 0) * 100) / aulasT) : 0;
  const atual = aberta ?? lista.find((e) => e.tarefas.some((x) => !done.has(x.id)))?.id ?? "";
  const marcar = async (id: string, valor: boolean) => {
    setErro("");
    // marca na hora; se o servidor recusar, a releitura desfaz
    qc.setQueryData<Set<string>>(["academy-tarefas", person], (antes) => { const novo = new Set(antes); if (valor) novo.add(id); else novo.delete(id); return novo; });
    // a etapa fica aberta mesmo quando a última tarefa dela é marcada
    setAberta(atual);
    const { error } = await supabase.rpc("academy_clinic_set", { p_task: id, p_done: valor });
    if (error) setErro(errText(error));
    await qc.invalidateQueries({ queryKey: ["academy-tarefas", person] });
  };
  return (<div className="acx-page"><p className="acx-eyebrow">Academy Gestão</p><h1>Minha clínica</h1><p className="acx-lead">Aplique a formação no seu negócio. Aulas assistidas e tarefas feitas são medidas separadas.</p>
    {!temGestao ? <p className="acx-vazio">Esta jornada faz parte da Academy Gestão. <Link className="acx-link" to="/academy#interesse">Solicitar informações</Link></p> : <>
      {(etapas.error || feitas.error) && <p role="alert" className="acx-erro">Não foi possível carregar agora. Atualize a página.</p>}
      {etapas.data && !lista.length && <p className="acx-vazio">A HP está preparando as etapas. Elas aparecem aqui quando forem publicadas.</p>}
      {lista.length > 0 && <>
        <div className="acx-duo"><div><span>Aulas assistidas</span><b>{pa}%</b><span className="acx-bar"><i style={{ width: `${pa}%` }} /></span></div><div><span>Execução no negócio</span><b>{nFeitas} de {totalT} tarefas</b><span className="acx-bar"><i style={{ width: `${totalT ? Math.round((nFeitas * 100) / totalT) : 0}%` }} /></span></div></div>
        {erro && <p role="alert" className="acx-erro">{erro}</p>}
        <ol className="acx-trilha">{lista.map((e, k) => { const f = e.tarefas.filter((x) => done.has(x.id)).length; const completa = e.tarefas.length > 0 && f === e.tarefas.length; const curso = b.cursos.find((c) => c.id === e.course_id); return (
          <li key={e.id} data-open={atual === e.id} data-ok={completa}><button type="button" onClick={() => setAberta(atual === e.id ? "" : e.id)} aria-expanded={atual === e.id}><i>{completa ? <Check size={15} aria-hidden /> : k + 1}</i><span><b>{e.title}</b><small>{f === 0 ? "Não iniciada" : completa ? "Tarefas feitas" : "Em andamento"} · {f}/{e.tarefas.length}</small></span><ChevronDown size={18} aria-hidden /></button>
            {atual === e.id && <div className="acx-etapa">{e.objective && <p>{e.objective}</p>}
              <div className="acx-etapa-cols"><div><h3>Tarefas</h3>{e.tarefas.map((x) => <label key={x.id}><input type="checkbox" checked={done.has(x.id)} onChange={(ev) => void marcar(x.id, ev.target.checked)} />{x.title}</label>)}{!e.tarefas.length && <p className="acx-vazio">Sem tarefas nesta etapa.</p>}</div>
                <div><h3>Formação relacionada</h3>{curso ? <Link to={`/aluno/formacao/${curso.slug}`} className="acx-mat"><GraduationCap size={16} aria-hidden /><span>{curso.title}</span></Link> : <p className="acx-vazio">Sem formação vinculada.</p>}</div></div></div>}
          </li>); })}</ol>
      </>}
      <p className="acx-nota">Concluir tarefas não garante abertura nem regularização de uma clínica. Software, ERP, franquia, abertura de empresa e consultoria dependem de ofertas próprias.</p>
    </>}
  </div>);
}
