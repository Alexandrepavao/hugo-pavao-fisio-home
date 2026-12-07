import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, Check, ChevronDown, ExternalLink, FileText, PanelRightClose, PanelRightOpen, Play, SkipForward } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { safeUrl } from "@/features/pages/blocks";
import { errText } from "@/lib/ui";
import { fmtDateTime } from "@/lib/format";
import { TIPO_AULA, type Andamento, type Aula, type Biblioteca } from "./data";

const VELOCIDADES = [1, 1.25, 1.5, 2];

/** Vídeo protegido (link temporário). Nunca toca sozinho; retoma de onde parou e salva a posição sem concluir a aula. */
const Player = ({ aula, src, inicio, salvar }: { aula: Aula; src: string; inicio: number; salvar: (id: string, s: number) => void }) => {
  const ref = useRef<HTMLVideoElement>(null); const [vel, setVel] = useState(1); const ultimo = useRef(inicio); const comecar = useRef(inicio);
  const gravar = useCallback(() => { const v = ref.current; if (!v || !v.currentTime) return; const s = Math.floor(v.currentTime); if (s === ultimo.current) return; ultimo.current = s; salvar(aula.id, s); }, [aula.id, salvar]);
  useEffect(() => { const sair = () => gravar(); window.addEventListener("pagehide", sair); return () => { window.removeEventListener("pagehide", sair); gravar(); }; }, [gravar]);
  return (<>
    <video ref={ref} className="acx-video" controls controlsList="nodownload" playsInline preload="metadata" src={src}
      onLoadedMetadata={(e) => { const v = e.currentTarget; v.playbackRate = vel; if (comecar.current > 5 && comecar.current < v.duration - 5) v.currentTime = comecar.current; }}
      onTimeUpdate={(e) => { if (Math.abs(e.currentTarget.currentTime - ultimo.current) >= 10) gravar(); }} onPause={gravar} />
    <div className="acx-vel" role="group" aria-label="Velocidade do vídeo"><span>Velocidade</span>{VELOCIDADES.map((x) => <button key={x} type="button" aria-pressed={vel === x} onClick={() => { setVel(x); if (ref.current) ref.current.playbackRate = x; }}>{x}x</button>)}</div>
  </>);
};

export default function Sala({ b }: { b: Biblioteca }) {
  const { slug = "", aula = "" } = useParams(); const nav = useNavigate(); const reduzido = useReducedMotion(); const qc = useQueryClient();
  const [painel, setPainel] = useState(true); const [aviso, setAviso] = useState(""); const [erro, setErro] = useState(""); const [ocupado, setOcupado] = useState(false);
  const c = b.cursos.find((x) => x.slug === slug); const lista = c ? b.aulasDe(c.id) : []; const x = lista.find((l) => l.id === aula);
  const person = b.acesso?.person;
  const modulos = useQuery({ queryKey: ["academy-modulos", c?.id], enabled: !!c, queryFn: async () => ((await supabase.from("course_modules").select("id, title, position").eq("course_id", c!.id).order("position")).data ?? []) as { id: string; title: string }[] });
  const assinado = useQuery({ queryKey: ["academy-arquivo", x?.storage_path], enabled: !!x?.storage_path, staleTime: 50 * 60_000, queryFn: async () => { const { data, error } = await supabase.storage.from("academy-private").createSignedUrl(x!.storage_path!, 3600); if (error) throw error; return data.signedUrl; } });
  const atualizar = useCallback(() => qc.invalidateQueries({ queryKey: ["academy-andamento", person] }), [qc, person]);

  // registra que a aula foi aberta (base do "continuar"); não conclui e não mexe na posição
  useEffect(() => { setAviso(""); setErro(""); if (x?.id) void supabase.rpc("lesson_position", { p_lesson: x.id }).then(({ error }) => { if (!error) void atualizar(); }); }, [x?.id, atualizar]);
  const salvarPosicao = useCallback((id: string, segundos: number) => {
    qc.setQueryData<Andamento[]>(["academy-andamento", person], (antes) => antes?.map((p) => (p.lesson_id === id ? { ...p, position_seconds: segundos } : p)));
    void supabase.rpc("lesson_position", { p_lesson: id, p_seconds: segundos }).then(() => undefined);
  }, [qc, person]);

  if (!c || !x) return <div className="acx-page"><h1>Acesso não disponível</h1><p className="acx-lead">Esta aula não está liberada para você ou não está mais publicada.</p><div className="acx-actions"><Link to="/aluno" className="acx-btn">Voltar ao início</Link></div></div>;
  const i = lista.indexOf(x); const prox = lista[i + 1]; const ok = b.concluida(x.id);
  const mods = modulos.data ?? [];
  const soltas = lista.filter((a) => !a.module_id || !mods.some((m) => m.id === a.module_id));
  const grupos = [...(soltas.length ? [{ id: "_", title: mods.length ? "Geral" : "Aulas", itens: soltas }] : []), ...mods.map((m) => ({ ...m, itens: lista.filter((a) => a.module_id === m.id) })).filter((g) => g.itens.length)];
  const concluir = async () => {
    setOcupado(true); setErro(""); const { error } = await supabase.rpc("lesson_complete", { p_lesson: x.id }); setOcupado(false);
    if (error) setErro(errText(error)); else { setAviso("Aula concluída."); void atualizar(); }
  };
  return (
    <div className="acx-sala" data-painel={painel}>
      <div className="acx-sala-main">
        <div className="acx-sala-top"><Link to={`/aluno/formacao/${c.slug}`} className="acx-voltar"><ArrowLeft size={16} aria-hidden />{c.title}</Link><button type="button" className="acx-icon acx-so-desk" onClick={() => setPainel((v) => !v)} aria-label={painel ? "Recolher a lista de aulas" : "Mostrar a lista de aulas"}>{painel ? <PanelRightClose size={18} aria-hidden /> : <PanelRightOpen size={18} aria-hidden />}</button></div>
        {x.storage_path && x.kind === "video" && (assinado.data ? <Player key={x.id} aula={x} src={assinado.data} inicio={b.posicao(x.id)} salvar={salvarPosicao} /> : <p className={assinado.error ? "acx-erro" : "acx-vazio"} role="status">{assinado.error ? "Não foi possível abrir o vídeo. Atualize a página." : "Preparando o vídeo protegido…"}</p>)}
        <div className="acx-aula-info"><p className="acx-eyebrow">Aula {i + 1} de {lista.length} · {TIPO_AULA[x.kind]}</p><h1>{x.title}</h1>
          {x.starts_at && <p>Encontro em {fmtDateTime(x.starts_at)}</p>}
          {x.storage_path && x.kind !== "video" && (assinado.data ? <p><a className="acx-btn" href={assinado.data} target="_blank" rel="noopener noreferrer"><FileText size={16} aria-hidden />Abrir material</a></p> : <p className="acx-vazio" role="status">Preparando o material protegido…</p>)}
          {x.external_url && safeUrl(x.external_url) && <p><a className="acx-link" href={x.external_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} aria-hidden /> Abrir material externo</a> <small>(link externo, sem proteção de acesso)</small></p>}
          {x.body && <div className="acx-texto">{x.body.split(/\n{2,}/).map((p, k) => <p key={k}>{p}</p>)}</div>}
          <div className="acx-actions">
            {x.kind !== "live" && <button type="button" className={`acx-btn ${ok ? "is-done" : "is-primary"}`} onClick={concluir} disabled={ok || ocupado}><Check size={17} aria-hidden />{ok ? "Aula concluída" : "Marcar como concluída"}</button>}
            {prox && <button type="button" className="acx-btn" onClick={() => nav(`/aluno/aula/${c.slug}/${prox.id}`)}><SkipForward size={16} aria-hidden />Próxima aula</button>}
          </div>
          <AnimatePresence>{aviso && <motion.p role="status" className="acx-aviso" initial={{ opacity: 0, y: reduzido ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}><Check size={14} aria-hidden />{aviso}</motion.p>}</AnimatePresence>
          {erro && <p role="alert" className="acx-erro">{erro}</p>}
        </div>
      </div>
      <aside className="acx-sala-lista" aria-label="Módulos e aulas">{grupos.map((g) => <details key={g.id} open={g.itens.some((l) => l.id === x.id)}><summary>{g.title}<ChevronDown size={16} aria-hidden /></summary>
        {g.itens.map((l) => <Link key={l.id} to={`/aluno/aula/${c.slug}/${l.id}`} aria-current={l.id === x.id ? "page" : undefined}><span className="acx-check" data-ok={b.concluida(l.id)}>{b.concluida(l.id) ? <Check size={13} aria-hidden /> : <Play size={11} fill="currentColor" aria-hidden />}</span><span>{l.title}<small>{TIPO_AULA[l.kind]}</small></span></Link>)}</details>)}</aside>
    </div>
  );
}
