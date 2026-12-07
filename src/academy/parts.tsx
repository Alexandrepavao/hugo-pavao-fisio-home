import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import useEmblaCarousel from "embla-carousel-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import logo from "@/assets/hp-logo.png";
import { Check, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { AREA_LABEL, visualDe, type Biblioteca, type Curso, type Visual } from "./data";

/** Assinatura da Academy no cabeçalho: o monograma do logotipo OFICIAL (recorte do arquivo, sem redesenhar) + o nome em texto de verdade. */
export const Marca = ({ vertical }: { vertical?: boolean }) => (
  <span className={`acx-brand ${vertical ? "is-vertical" : ""}`}>
    <span className="acx-mono" role="img" aria-label="HP Fisioterapia" style={{ backgroundImage: `url(${logo})` }} />
    <span className="acx-brand-t"><small>HP Group</small><b>Academy</b></span>
  </span>
);

/** true depois de rolar um pouco: o cabeçalho fica mais opaco e baixo. */
export const useRolou = () => {
  const [r, setR] = useState(false);
  useEffect(() => { const f = () => setR(window.scrollY > 18); f(); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f); }, []);
  return r;
};

/** Capa composta: foto + gradiente da marca + selo de área. O nome fica repetido na composição só como reforço visual (o texto de verdade vem fora). */
export const Arte = ({ v, forma = "retrato" }: { v: Visual; forma?: "retrato" | "paisagem" | "banner" }) => (
  <span className={`acx-art is-${forma} tom-${v.tom}`} aria-hidden>
    <img src={v.foto} alt="" loading={forma === "banner" ? "eager" : "lazy"} style={{ objectPosition: v.foco }} />
    <span className="acx-art-veu" />
    {forma !== "banner" && <>{v.area && <span className="acx-art-area">{v.area === "clinica" ? "CLÍNICA" : "GESTÃO"}</span>}<span className="acx-art-nome">{v.titulo}</span></>}
  </span>
);

const rotulo = (c: Curso) => (c.area ? AREA_LABEL[c.area] : "HP Group Academy");

export const Capa = ({ curso, b }: { curso: Curso; b: Biblioteca }) => {
  const p = b.pct(curso.id); const n = b.aulasDe(curso.id).length;
  const estado = p === 100 ? "concluido" : p > 0 ? "andamento" : "disponivel";
  return (
    <Link to={`/aluno/formacao/${curso.slug}`} className="acx-card" data-estado={estado}>
      <span className="acx-card-media"><Arte v={visualDe(curso)} />{estado === "andamento" && <span className="acx-bar"><i style={{ width: `${p}%` }} /></span>}</span>
      <h3 className="acx-card-t">{curso.title}</h3>
      <span className="acx-card-m">{estado === "andamento" ? `${p}% concluído` : estado === "concluido" ? "Concluído" : n ? `${n} ${n === 1 ? "aula" : "aulas"}` : "Sem aulas publicadas"}{estado === "concluido" && <Check size={13} aria-hidden />}</span>
    </Link>
  );
};

/** Prateleira com setas, toque/arraste e teclado (as setas rolam; os cartões são links comuns). */
export const Prateleira = ({ titulo, verTodos, children, forma = "retrato" }: { titulo: string; verTodos?: string; children: ReactNode; forma?: "retrato" | "paisagem" }) => {
  const [ref, api] = useEmblaCarousel({ align: "start", containScroll: "trimSnaps", dragFree: true });
  const [pode, setPode] = useState({ ant: false, prox: false });
  const atualizar = useCallback(() => { if (api) setPode({ ant: api.canScrollPrev(), prox: api.canScrollNext() }); }, [api]);
  useEffect(() => { if (!api) return; atualizar(); api.on("select", atualizar).on("reInit", atualizar).on("scroll", atualizar); }, [api, atualizar]);
  return (
    <section className="acx-shelf" aria-label={titulo}>
      <div className="acx-shelf-h"><h2>{titulo}</h2>{verTodos && <Link to={verTodos} className="acx-link">Ver todos</Link>}
        <span className="acx-shelf-nav"><button type="button" onClick={() => api?.scrollPrev()} disabled={!pode.ant} aria-label={`${titulo}: anterior`}><ChevronLeft size={18} aria-hidden /></button><button type="button" onClick={() => api?.scrollNext()} disabled={!pode.prox} aria-label={`${titulo}: próximo`}><ChevronRight size={18} aria-hidden /></button></span></div>
      <div className="acx-viewport" ref={ref}><div className={`acx-track is-${forma}`}>{children}</div></div>
    </section>
  );
};

/** Banner com troca animada, setas, indicadores e pausa; para sozinho ao passar o mouse, focar ou com movimento reduzido. Sem áudio e sem vídeo. */
export const Destaque = ({ cursos, b }: { cursos: Curso[]; b: Biblioteca }) => {
  const reduzido = useReducedMotion(); const [i, setI] = useState(0); const [pausado, setPausado] = useState(false); const [sobre, setSobre] = useState(false);
  useEffect(() => { if (reduzido || pausado || sobre || cursos.length < 2) return; const t = setTimeout(() => setI((x) => (x + 1) % cursos.length), 6500); return () => clearTimeout(t); }, [i, reduzido, pausado, sobre, cursos.length]);
  const c = cursos[i % cursos.length]; const p = b.pct(c.id); const atual = b.retomar(c.id);
  const ir = (n: number) => setI((n + cursos.length) % cursos.length);
  return (
    <section className="acx-hero" aria-roledescription="carrossel" aria-label="Formações em destaque" onMouseEnter={() => setSobre(true)} onMouseLeave={() => setSobre(false)} onFocusCapture={() => setSobre(true)} onBlurCapture={() => setSobre(false)}>
      <AnimatePresence initial={false}>
        <motion.div key={c.slug} className="acx-hero-media" initial={{ opacity: 0, scale: reduzido ? 1 : 1.06 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduzido ? 0 : 0.7, ease: "easeOut" }}><Arte v={visualDe(c)} forma="banner" /></motion.div>
      </AnimatePresence>
      <motion.div key={`t-${c.slug}`} className="acx-hero-text" initial="h" animate="v" variants={{ v: { transition: { staggerChildren: reduzido ? 0 : 0.07 } } }}>
        {[<p key="e" className="acx-eyebrow">{rotulo(c)}</p>, <h1 key="h">{c.title}</h1>, <p key="d" className="acx-hero-desc">{c.tagline ?? c.description ?? ""}</p>,
          <div key="b" className="acx-actions">{atual && <Link className="acx-btn is-primary" to={`/aluno/aula/${c.slug}/${atual.id}`}><Play size={17} fill="currentColor" aria-hidden />{p > 0 && p < 100 ? "Continuar estudando" : "Começar"}</Link>}<Link className="acx-btn" to={`/aluno/formacao/${c.slug}`}>Ver formação</Link></div>,
        ].map((el, k) => <motion.div key={k} variants={{ h: { opacity: 0, y: reduzido ? 0 : 14 }, v: { opacity: 1, y: 0 } }}>{el}</motion.div>)}
      </motion.div>
      {cursos.length > 1 && <div className="acx-hero-ctrl">
        <button type="button" onClick={() => ir(i - 1)} aria-label="Destaque anterior"><ChevronLeft size={18} aria-hidden /></button>
        <span className="acx-dots">{cursos.map((x, k) => <button key={x.slug} type="button" onClick={() => ir(k)} aria-current={k === i} aria-label={`Destaque ${k + 1}: ${x.title}`} />)}</span>
        <button type="button" onClick={() => ir(i + 1)} aria-label="Próximo destaque"><ChevronRight size={18} aria-hidden /></button>
        {!reduzido && <button type="button" onClick={() => setPausado((v) => !v)} aria-pressed={pausado} aria-label={pausado ? "Retomar a troca automática" : "Pausar a troca automática"}>{pausado ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}</button>}
      </div>}
    </section>
  );
};

export const Continuar = ({ b }: { b: Biblioteca }) => (
  <Prateleira titulo="Continuar estudando" forma="paisagem">{b.emAndamento.map((c) => { const x = b.retomar(c.id); const p = b.pct(c.id); return (
    <Link key={c.id} to={x ? `/aluno/aula/${c.slug}/${x.id}` : `/aluno/formacao/${c.slug}`} className="acx-card is-wide">
      <span className="acx-card-media"><Arte v={visualDe(c)} forma="paisagem" /><span className="acx-card-play"><Play size={18} fill="currentColor" aria-hidden /></span><span className="acx-bar"><i style={{ width: `${p}%` }} /></span></span>
      <span className="acx-card-t">{c.title}</span><span className="acx-card-m">{x ? `Aula: ${x.title} · ` : ""}{p}% do curso</span>
    </Link>); })}</Prateleira>
);
