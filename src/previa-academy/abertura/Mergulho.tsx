import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { ArrowLeft, ArrowRight, Play } from "lucide-react";
import { AREA_LABEL, Arte, BASE } from "../parts";
import { aulasDe, CURSOS, duracao, minutos, porSlug } from "../data";

/** Abertura "Mergulho": a rolagem entra na tela de um aparelho até o ambiente do aluno ocupar a janela.
 *  O aparelho é a PRÓPRIA tela cheia reduzida (nitidez no final); no celular vira um telefone. */
const CENAS = ["raciocinio-clinico", "modelo-de-negocio", "atendimento-domiciliar"].map((s) => porSlug(s)!);

const FILEIRA = [...CENAS, ...CURSOS.filter((c) => !CENAS.includes(c))].slice(0, 7);   // as cenas primeiro: a ativa fica visível no celular

const useJanela = () => {
  const [j, set] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => { const f = () => set({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  return j;
};

export default function Mergulho() {
  const reduzido = !!useReducedMotion(); const ref = useRef<HTMLElement>(null); const j = useJanela();
  const retrato = j.w < j.h; const k = 0.54; const desce = j.h * (retrato ? 0.03 : 0.12);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const p = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.35 });
  const { scrollYProgress: chegada } = useScroll({ target: ref, offset: ["start end", "start start"] }); const veu = useTransform(chegada, [0.72, 1], [1, 0]);   // emenda com a abertura anterior
  const escala = useTransform(p, [0.04, 0.7], [k, 1]); const y = useTransform(p, [0.04, 0.7], [desce, 0]);
  const raio = useTransform(p, [0.45, 0.7], [26, 0]);
  const some = useTransform(p, [0.03, 0.3], [1, 0]); const sobe = useTransform(p, [0.03, 0.3], [0, -90]);
  const base = useTransform(p, [0.3, 0.55], [1, 0]);
  const [dentro, setDentro] = useState(false); const [i, setI] = useState(0);
  useMotionValueEvent(p, "change", (v) => setDentro(v > 0.66));
  const chegou = reduzido || dentro; const c = CENAS[i]; const ir = (n: number) => setI((n + CENAS.length) % CENAS.length);

  return (
    <section ref={ref} className="abm" data-estatico={reduzido} aria-label="Abertura: por dentro da HP Group Academy">
      <div className="abm-palco">
        {!reduzido && <motion.span className="abm-veu" style={{ opacity: veu }} aria-hidden />}
        {!reduzido && <motion.div className="abm-titulo" style={{ opacity: some, y: sobe }}>
          <p className="acx-eyebrow">HP Group · para fisioterapeutas parceiros</p>
          <p className="abm-nome" role="img" aria-label="HP Group Academy"><svg viewBox="0 0 1440 262" aria-hidden><defs><linearGradient id="abm-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset=".55" stopColor="#cfe6f8" stopOpacity=".92" /><stop offset="1" stopColor="#8acbee" stopOpacity=".18" /></linearGradient></defs><text x="10" y="222" textLength="1420" lengthAdjust="spacingAndGlyphs" fill="url(#abm-g)">ACADEMY</text></svg></p>
        </motion.div>}

        <motion.div className="abm-aparelho" style={reduzido ? undefined : { scale: escala, y }}>
          {!reduzido && <motion.span className="abm-base" style={{ opacity: base }} aria-hidden />}
          <motion.div className="abm-tela" data-dentro={chegou} style={reduzido ? undefined : { borderRadius: raio }}>
            <AnimatePresence initial={false}>
              <motion.div key={c.slug} className="abm-fundo" initial={{ opacity: 0, scale: reduzido ? 1 : 1.06 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduzido ? 0 : 0.6 }}><Arte curso={c} forma="banner" /></motion.div>
            </AnimatePresence>
            <div className="abm-conteudo">
              <motion.div key={`t-${c.slug}`} className="abm-texto" initial={{ opacity: 0, y: reduzido ? 0 : 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduzido ? 0 : 0.5, delay: reduzido ? 0 : 0.1 }}>
                <p className="acx-eyebrow">{AREA_LABEL[c.area]} · {c.categoria}</p>
                <h2>{c.titulo}</h2>
                <p>{c.chamada}</p>
                <div className="acx-actions"><Link to={`${BASE}/app`} className="acx-btn is-primary"><Play size={16} fill="currentColor" aria-hidden />Entrar na Academy</Link><Link to={`${BASE}/app/formacao/${c.slug}`} className="acx-btn">Ver formação</Link></div>
              </motion.div>
              <div className="abm-fileira" aria-hidden>{FILEIRA.map((x) => <span key={x.slug} data-on={x.slug === c.slug}><Arte curso={x} /></span>)}</div>
            </div>
            <AnimatePresence mode="wait">
              {chegou && <motion.aside key={c.slug} className="abm-ficha" initial={{ opacity: 0, y: reduzido ? 0 : -46, rotate: reduzido ? 0 : -6 }} animate={{ opacity: 1, y: 0, rotate: 0 }} exit={{ opacity: 0, y: reduzido ? 0 : -30, rotate: reduzido ? 0 : 4 }} transition={reduzido ? { duration: 0 } : { type: "spring", stiffness: 190, damping: 15 }}>
                <b>Nesta formação</b>
                <dl><div><dt>Área</dt><dd>{c.area === "clinica" ? "Clínica" : "Gestão"}</dd></div><div><dt>Aulas</dt><dd>{aulasDe(c).length}</dd></div><div><dt>Duração</dt><dd>{duracao(minutos(c))}</dd></div></dl>
                <small>Exemplo da prévia</small>
              </motion.aside>}
            </AnimatePresence>
            <div className="abm-setas" data-ver={chegou}>
              <button type="button" onClick={() => ir(i - 1)} aria-label="Formação anterior" tabIndex={chegou ? 0 : -1}><ArrowLeft size={20} aria-hidden /></button>
              <span>{String(i + 1).padStart(2, "0")} / {String(CENAS.length).padStart(2, "0")}</span>
              <button type="button" className="is-prox" onClick={() => ir(i + 1)} aria-label="Próxima formação" tabIndex={chegou ? 0 : -1}><ArrowRight size={20} aria-hidden /></button>
            </div>
          </motion.div>
        </motion.div>

        {!reduzido && <motion.p className="abm-dica" style={{ opacity: some }}><i aria-hidden />role para entrar</motion.p>}
      </div>
    </section>
  );
}
