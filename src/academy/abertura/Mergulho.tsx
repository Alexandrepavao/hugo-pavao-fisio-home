import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { ArrowLeft, ArrowRight, Play } from "lucide-react";
import { Arte } from "../parts";
import type { Visual } from "../data";

/** Abertura "Mergulho": a rolagem entra na tela de um aparelho até o ambiente do aluno ocupar a janela.
 *  O aparelho é a PRÓPRIA tela cheia reduzida (nitidez no final); no celular vira um telefone. */
export interface Cena { v: Visual; eyebrow: string; titulo: string; chamada: string; fichaTitulo: string; ficha: [string, string][]; acao: { to: string; label: string } }

const useJanela = () => {
  const [j, set] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => { const f = () => set({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  return j;
};

export default function Mergulho({ cenas, fileira }: { cenas: Cena[]; fileira: Visual[] }) {
  // as cenas primeiro: a ativa fica visível no celular
  const FILEIRA = [...cenas.map((c) => c.v), ...fileira.filter((x) => !cenas.some((c) => c.v.chave === x.chave))].slice(0, 7);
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
  const chegou = reduzido || dentro; const c = cenas[i % cenas.length]; const ir = (n: number) => setI((n + cenas.length) % cenas.length);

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
              <motion.div key={c.v.chave} className="abm-fundo" initial={{ opacity: 0, scale: reduzido ? 1 : 1.06 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduzido ? 0 : 0.6 }}><Arte v={c.v} forma="banner" /></motion.div>
            </AnimatePresence>
            <div className="abm-conteudo">
              <motion.div key={`t-${c.v.chave}`} className="abm-texto" initial={{ opacity: 0, y: reduzido ? 0 : 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduzido ? 0 : 0.5, delay: reduzido ? 0 : 0.1 }}>
                <p className="acx-eyebrow">{c.eyebrow}</p>
                <h2>{c.titulo}</h2>
                <p>{c.chamada}</p>
                <div className="acx-actions"><Link to="/aluno" className="acx-btn is-primary" tabIndex={chegou ? 0 : -1}><Play size={16} fill="currentColor" aria-hidden />Entrar na Academy</Link>{c.acao.to.startsWith("#") ? <a href={c.acao.to} className="acx-btn" tabIndex={chegou ? 0 : -1}>{c.acao.label}</a> : <Link to={c.acao.to} className="acx-btn" tabIndex={chegou ? 0 : -1}>{c.acao.label}</Link>}</div>
              </motion.div>
              <div className="abm-fileira" aria-hidden>{FILEIRA.map((x) => <span key={x.chave} data-on={x.chave === c.v.chave}><Arte v={x} /></span>)}</div>
            </div>
            <AnimatePresence mode="wait">
              {chegou && <motion.aside key={c.v.chave} className="abm-ficha" initial={{ opacity: 0, y: reduzido ? 0 : -46, rotate: reduzido ? 0 : -6 }} animate={{ opacity: 1, y: 0, rotate: 0 }} exit={{ opacity: 0, y: reduzido ? 0 : -30, rotate: reduzido ? 0 : 4 }} transition={reduzido ? { duration: 0 } : { type: "spring", stiffness: 190, damping: 15 }}>
                <b>{c.fichaTitulo}</b>
                <dl>{c.ficha.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              </motion.aside>}
            </AnimatePresence>
            <div className="abm-setas" data-ver={chegou && cenas.length > 1}>
              <button type="button" onClick={() => ir(i - 1)} aria-label="Anterior" tabIndex={chegou ? 0 : -1}><ArrowLeft size={20} aria-hidden /></button>
              <span>{String((i % cenas.length) + 1).padStart(2, "0")} / {String(cenas.length).padStart(2, "0")}</span>
              <button type="button" className="is-prox" onClick={() => ir(i + 1)} aria-label="Próximo" tabIndex={chegou ? 0 : -1}><ArrowRight size={20} aria-hidden /></button>
            </div>
          </motion.div>
        </motion.div>

        {!reduzido && <motion.p className="abm-dica" style={{ opacity: some }}><i aria-hidden />role para entrar</motion.p>}
      </div>
    </section>
  );
}
