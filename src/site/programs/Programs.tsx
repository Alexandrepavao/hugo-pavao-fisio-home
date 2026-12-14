// "Escolha o cuidado para o seu momento": um fio que se abre em três caminhos. Cada caminho é uma aba; a explicação aparece
// ao lado (no celular, abaixo). Tudo é texto na página: o movimento só enfeita e respeita "reduzir movimento".
import { useId, useRef, useState } from "react";
import { LazyMotion, domAnimation, m } from "framer-motion";
import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/archivo/wdth-italic.css";
import { Loop, useReducedMotionPref } from "../motion/Smart";
import { PARTNERSHIP_URL } from "../brands";
import type { Program } from "../data";
import { PROGRAMS } from "./content";
import "./programs.css";

/** Um trecho para cada caminho, saindo do mesmo ponto (viewBox 100 × 300: cada aba ocupa um terço). */
const BRANCHES = ["M0,150 C60,150 40,50 100,50", "M0,150 C40,150 60,150 100,150", "M0,150 C60,150 40,250 100,250"];
const EASE = [0.2, 0.7, 0.2, 1] as const;
const THREAD = { fechado: { clipPath: "inset(-4px 100% -4px 0%)" }, aberto: { clipPath: "inset(-4px -4px -4px 0%)", transition: { duration: 1.2, ease: EASE } } };

interface Props {
  tone: "performance" | "heart";
  selected: Program;
  onSelect: (p: Program) => void;
  onTalk: (p: Program) => void;
  /** Só na landing do evento: ação ligada à condição comercial. */
  onOffer?: (p: Program) => void;
  offerLabel?: string;
  intro?: string;
  children?: React.ReactNode;
}

const Programs = ({ tone, selected, onSelect, onTalk, onOffer, offerLabel, intro = "Três caminhos, um mesmo ponto de partida: a avaliação.", children }: Props) => {
  const still = useReducedMotionPref();
  const uid = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [how, setHow] = useState(false);
  const index = Math.max(0, PROGRAMS.findIndex((p) => p.id === selected));
  const p = PROGRAMS[index];

  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const next = e.key === "Home" ? 0 : e.key === "End" ? PROGRAMS.length - 1 : step ? (index + step + PROGRAMS.length) % PROGRAMS.length : null;
    if (next === null) return;
    e.preventDefault();
    onSelect(PROGRAMS[next].id);
    tabs.current[next]?.focus();
  };

  return (
    <LazyMotion features={domAnimation}>
      <section id="programas" className="pg" data-tone={tone} aria-labelledby={`${uid}-t`}>
        <div className="pg-head">
          <p className="pg-kicker">Programas HP Performance</p>
          <h2 id={`${uid}-t`}>Escolha o cuidado para o seu momento</h2>
          <p className="pg-intro">{intro}</p>
        </div>

        <div className="pg-body">
          {/* o fio se desenha uma vez, da esquerda para a direita, quando o conjunto entra na tela */}
          <m.div className="pg-paths" {...(still ? {} : { initial: "fechado", whileInView: "aberto", viewport: { once: true, amount: 0.3 } })}>
            <m.svg className="pg-thread" viewBox="0 0 100 300" preserveAspectRatio="none" aria-hidden focusable="false" variants={THREAD}>
              {BRANCHES.map((d, i) => <path key={d} d={d} className="pg-branch" data-on={i === index || undefined} vectorEffect="non-scaling-stroke" />)}
            </m.svg>
            <div className="pg-tabs" role="tablist" aria-label="Programas" aria-orientation="vertical" onKeyDown={move}>
              {PROGRAMS.map((x, i) => (
                <button key={x.id} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab" id={`${uid}-${x.id}`} className="pg-tab"
                  aria-selected={i === index} aria-controls={`${uid}-panel`} tabIndex={i === index ? 0 : -1} onClick={() => onSelect(x.id)}>
                  <b>{x.name}</b><span>{x.moment}</span>
                </button>
              ))}
            </div>
          </m.div>

          <div className="pg-panel" role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-${p.id}`}>
            <m.div key={p.id} {...(still ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, ease: EASE } })}>
              <figure className="pg-media"><Loop key={p.video} name={p.video} alt={p.alt} /></figure>
              <h3>{p.lead}</h3>
              <div className="pg-cols">
                <div><h4>Para quem é</h4><p>{p.who}</p></div>
                <div><h4>O que pode incluir</h4><ul>{p.includes.map((x) => <li key={x}>{x}</li>)}</ul></div>
              </div>
              <p className="pg-note">{p.note}</p>

              <button type="button" className="pg-how" aria-expanded={how} aria-controls={`${uid}-how`} onClick={() => setHow((v) => !v)}>
                Entender como funciona<ChevronDown size={18} aria-hidden />
              </button>
              <ol id={`${uid}-how`} className="pg-steps" hidden={!how}>{p.steps.map((x) => <li key={x}>{x}</li>)}</ol>

              <p className="pg-next">Próximo passo: deixe seu contato e a equipe HP combina a avaliação.</p>
              <div className="pg-actions">
                {onOffer && <button type="button" className="pg-btn" onClick={() => onOffer(p.id)}>{offerLabel}<ArrowRight size={18} aria-hidden /></button>}
                <button type="button" className={onOffer ? "pg-btn pg-btn-line" : "pg-btn"} onClick={() => onTalk(p.id)}>Falar com a HP<ArrowRight size={18} aria-hidden /></button>
              </div>
            </m.div>
          </div>
        </div>

        {children}
        <p className="pg-more">
          <a href={`${PARTNERSHIP_URL}#fisioterapia`} target="_blank" rel="noopener noreferrer">Ver a fisioterapia na parceria HP Performance<ArrowUpRight size={16} aria-hidden /></a>
        </p>
      </section>
    </LazyMotion>
  );
};

export default Programs;
