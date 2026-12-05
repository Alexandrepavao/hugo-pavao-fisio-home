import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import useEmblaCarousel from "embla-carousel-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import logo from "@/assets/hp-logo.png";
import { Check, ChevronLeft, ChevronRight, Clock, Lock, Pause, Play } from "lucide-react";
import { aulaAtual, aulasDe, duracao, lerAndamento, minutos, progresso, type Curso } from "./data";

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

export const AREA_LABEL = { clinica: "Academy Clínica", gestao: "Academy Gestão" } as const;
const ESTADO_LABEL: Record<Curso["estado"], string> = { andamento: "Em andamento", disponivel: "Disponível", concluido: "Concluído", "nao-incluido": "Não incluído", encerrado: "Acesso encerrado", "em-breve": "Em breve" };
export const BASE = "/previa/academy";

/** Capa composta: fotografia + gradiente da marca + selo de área. O nome do curso fica FORA da imagem (texto de verdade) e repetido na composição só como reforço visual. */
export const Arte = ({ curso, forma = "retrato" }: { curso: Curso; forma?: "retrato" | "paisagem" | "banner" }) => (
  <span className={`acx-art is-${forma} tom-${curso.tom}`} aria-hidden>
    <img src={curso.foto} alt="" loading={forma === "banner" ? "eager" : "lazy"} style={{ objectPosition: curso.foco }} />
    <span className="acx-art-veu" />
    {forma !== "banner" && <><span className="acx-art-area">{curso.area === "clinica" ? "CLÍNICA" : "GESTÃO"}</span><span className="acx-art-nome">{curso.titulo}</span></>}
  </span>
);

export const Capa = ({ curso, bloqueada }: { curso: Curso; bloqueada?: boolean }) => {
  const a = lerAndamento(); const p = progresso(curso, a);
  const estado: Curso["estado"] = bloqueada ? "nao-incluido" : curso.estado === "em-breve" ? "em-breve" : p === 100 ? "concluido" : p > 0 ? "andamento" : "disponivel";
  return (
    <Link to={bloqueada ? `${BASE}#planos` : `${BASE}/app/formacao/${curso.slug}`} className="acx-card" data-estado={estado}>
      <span className="acx-card-media"><Arte curso={curso} />
        {(estado === "nao-incluido" || estado === "em-breve") && <span className="acx-card-lock">{estado === "em-breve" ? <Clock size={18} aria-hidden /> : <Lock size={18} aria-hidden />}</span>}
        {estado === "andamento" && <span className="acx-bar"><i style={{ width: `${p}%` }} /></span>}
      </span>
      <span className="acx-card-t">{curso.titulo}</span>
      <span className="acx-card-m">{estado === "andamento" ? `${p}% concluído` : estado === "disponivel" ? `${curso.categoria} · ${duracao(minutos(curso))}` : ESTADO_LABEL[estado]}{estado === "concluido" && <Check size={13} aria-hidden />}</span>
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
export const Destaque = ({ cursos }: { cursos: Curso[] }) => {
  const reduzido = useReducedMotion(); const [i, setI] = useState(0); const [pausado, setPausado] = useState(false); const [sobre, setSobre] = useState(false);
  const c = cursos[i]; const a = lerAndamento(); const p = progresso(c, a); const atual = aulaAtual(c, a);
  useEffect(() => { if (reduzido || pausado || sobre || cursos.length < 2) return; const t = setTimeout(() => setI((x) => (x + 1) % cursos.length), 6500); return () => clearTimeout(t); }, [i, reduzido, pausado, sobre, cursos.length]);
  const ir = (n: number) => setI((n + cursos.length) % cursos.length);
  return (
    <section className="acx-hero" aria-roledescription="carrossel" aria-label="Formações em destaque" onMouseEnter={() => setSobre(true)} onMouseLeave={() => setSobre(false)} onFocusCapture={() => setSobre(true)} onBlurCapture={() => setSobre(false)}>
      <AnimatePresence initial={false}>
        <motion.div key={c.slug} className="acx-hero-media" initial={{ opacity: 0, scale: reduzido ? 1 : 1.06 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduzido ? 0 : 0.7, ease: "easeOut" }}><Arte curso={c} forma="banner" /></motion.div>
      </AnimatePresence>
      <motion.div key={`t-${c.slug}`} className="acx-hero-text" initial="h" animate="v" variants={{ v: { transition: { staggerChildren: reduzido ? 0 : 0.07 } } }}>
        {[<p key="e" className="acx-eyebrow">{AREA_LABEL[c.area]} · {c.categoria}</p>, <h1 key="h">{c.titulo}</h1>, <p key="d" className="acx-hero-desc">{c.chamada}</p>,
          <div key="b" className="acx-actions"><Link className="acx-btn is-primary" to={`${BASE}/app/aula/${c.slug}/${atual?.id ?? ""}`}><Play size={17} fill="currentColor" aria-hidden />{p > 0 && p < 100 ? "Continuar estudando" : "Começar"}</Link><Link className="acx-btn" to={`${BASE}/app/formacao/${c.slug}`}>Ver formação</Link></div>,
        ].map((el, k) => <motion.div key={k} variants={{ h: { opacity: 0, y: reduzido ? 0 : 14 }, v: { opacity: 1, y: 0 } }}>{el}</motion.div>)}
      </motion.div>
      <div className="acx-hero-ctrl">
        <button type="button" onClick={() => ir(i - 1)} aria-label="Destaque anterior"><ChevronLeft size={18} aria-hidden /></button>
        <span className="acx-dots">{cursos.map((x, k) => <button key={x.slug} type="button" onClick={() => ir(k)} aria-current={k === i} aria-label={`Destaque ${k + 1}: ${x.titulo}`} />)}</span>
        <button type="button" onClick={() => ir(i + 1)} aria-label="Próximo destaque"><ChevronRight size={18} aria-hidden /></button>
        {!reduzido && <button type="button" onClick={() => setPausado((v) => !v)} aria-pressed={pausado} aria-label={pausado ? "Retomar a troca automática" : "Pausar a troca automática"}>{pausado ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}</button>}
      </div>
    </section>
  );
};

export const Continuar = ({ cursos }: { cursos: Curso[] }) => {
  const a = lerAndamento();
  return (<Prateleira titulo="Continuar estudando" forma="paisagem">{cursos.map((c) => { const x = aulaAtual(c, a); const p = progresso(c, a); return (
    <Link key={c.slug} to={`${BASE}/app/aula/${c.slug}/${x.id}`} className="acx-card is-wide">
      <span className="acx-card-media"><Arte curso={c} forma="paisagem" /><span className="acx-card-play"><Play size={18} fill="currentColor" aria-hidden /></span><span className="acx-bar"><i style={{ width: `${a.posicao[x.id] ?? p}%` }} /></span></span>
      <span className="acx-card-t">{c.titulo}</span><span className="acx-card-m">Aula: {x.titulo} · {p}% do curso</span>
    </Link>); })}</Prateleira>);
};

export const totalAulas = (c: Curso) => aulasDe(c).length;
