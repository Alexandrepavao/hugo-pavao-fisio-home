import { useEffect, useRef, useState, type PointerEvent as PE } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Pause, Play } from "lucide-react";
import { BASE } from "../parts";
import { CURSOS } from "../data";

/** Abertura "Estante em arco": as capas giram como o interior de um cilindro, com arraste e inércia.
 *  Cada cartão é um quadrilátero arredondado recalculado a cada quadro. */
const ORDEM = [0, 4, 1, 5, 2, 6, 3, 7].map((i) => CURSOS[i]);
const LISTA = [...ORDEM, ...ORDEM]; const PASSO = 196; const TOTAL = LISTA.length * PASSO;
const volta = (v: number) => ((((v + TOTAL / 2) % TOTAL) + TOTAL) % TOTAL) - TOTAL / 2;

const quad = (pts: [number, number][], r: number) => {
  const rumo = (a: [number, number], b: [number, number]) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + ((b[0] - a[0]) / d) * r, a[1] + ((b[1] - a[1]) / d) * r]; };
  return pts.map((p, i) => { const e = rumo(p, pts[(i + 3) % 4]); const s = rumo(p, pts[(i + 1) % 4]); return `${i ? "L" : "M"}${e[0].toFixed(1)} ${e[1].toFixed(1)}Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${s[0].toFixed(1)} ${s[1].toFixed(1)}`; }).join("") + "Z";
};

export default function Estante() {
  const reduzido = !!useReducedMotion(); const faixa = useRef<HTMLDivElement>(null); const cartoes = useRef<(HTMLAnchorElement | null)[]>([]);
  const [pausada, setPausada] = useState(false); const sobre = useRef(false); const foco = useRef(false); const pausaRef = useRef(false); pausaRef.current = pausada;
  const m = useRef({ pos: 0, vel: 0, desenha: () => {} }); const arrasto = useRef<{ x: number; ini: number; t: number; moveu: boolean } | null>(null); const arrastou = useRef(false);

  useEffect(() => {
    const el = faixa.current!; let raf = 0; let antes = performance.now(); let visivel = true;
    const desenha = () => {
      const W = el.clientWidth; const estreito = W < 820;
      const u = estreito ? Math.max(0.56, W / 640) : Math.max(0.66, Math.min(1.25, Math.min(W / 1440, window.innerHeight / 1000)));
      const meia = W / 2 / u; const n = Math.max(320, Math.min(760, meia)); const banda = 408;
      el.style.height = `${banda * u}px`;
      cartoes.current.forEach((c, i) => {
        if (!c) return;
        const t = volta(i * PASSO - m.current.pos); const x = t * (1 + 0.083 * (t / n) ** 2);
        const d = Math.min(1.4, Math.abs(x) / n); const w = 170 + 48 * d * d;
        if (Math.abs(x) - w / 2 > meia + 20) { c.style.visibility = "hidden"; return; }
        const alt = (borda: number) => 280 + 92 * Math.min(1.1, Math.abs(borda) / n) ** 2.6;
        const hl = alt(x - w / 2) * u; const hr = alt(x + w / 2) * u; const H = Math.max(hl, hr); const W2 = w * u;
        const a = (H - hl) / 2; const b = (H - hr) / 2; const cy = (banda / 2 - 12 * d * d) * u;
        c.style.visibility = "visible"; c.style.width = `${W2}px`; c.style.height = `${H}px`;
        c.style.transform = `translate3d(${(meia + x - w / 2) * u}px, ${cy - H / 2}px, 0)`;
        c.style.clipPath = `path('${quad([[0, a], [W2, b], [W2, H - b], [0, H - a]], 15 * u)}')`;
        c.style.setProperty("--in", `${Math.max(a, b)}px`);
      });
    };
    m.current.desenha = desenha;
    const quadro = (agora: number) => {
      const dt = Math.min(0.05, (agora - antes) / 1000); antes = agora;
      if (!arrasto.current) {
        const sozinho = !reduzido && !pausaRef.current && !sobre.current && !foco.current ? 46 : 0;
        m.current.pos += (sozinho + m.current.vel) * dt; m.current.vel *= Math.pow(0.05, dt); if (Math.abs(m.current.vel) < 2) m.current.vel = 0;
      }
      if (visivel) desenha();
      raf = requestAnimationFrame(quadro);
    };
    const io = new IntersectionObserver(([e]) => { visivel = e.isIntersecting; }); io.observe(el);
    desenha(); raf = requestAnimationFrame(quadro); window.addEventListener("resize", desenha);
    return () => { cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener("resize", desenha); };
  }, [reduzido]);

  const baixa = (e: PE) => { if (e.button !== 0) return; arrasto.current = { x: e.clientX, ini: e.clientX, t: e.timeStamp, moveu: false }; arrastou.current = false; m.current.vel = 0; };
  const move = (e: PE) => {
    const a = arrasto.current; if (!a) return;
    if (!a.moveu && Math.abs(e.clientX - a.ini) < 6) return;
    if (!a.moveu) { a.moveu = true; arrastou.current = true; faixa.current!.setPointerCapture(e.pointerId); }
    const u = faixa.current!.clientHeight / 408; const dx = (e.clientX - a.x) / u; const dt = Math.max(8, e.timeStamp - a.t) / 1000;
    m.current.pos -= dx; m.current.vel = -dx / dt; a.x = e.clientX; a.t = e.timeStamp; m.current.desenha();
  };
  const solta = (e: PE) => { const a = arrasto.current; if (a && e.timeStamp - a.t > 90) m.current.vel = 0; m.current.vel = Math.max(-2600, Math.min(2600, m.current.vel)); arrasto.current = null; };

  const entra = (atraso: number) => ({ initial: { opacity: 0, y: reduzido ? 0 : 26, filter: reduzido ? "blur(0px)" : "blur(10px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" }, transition: { duration: reduzido ? 0 : 0.75, delay: reduzido ? 0 : atraso, ease: [0.2, 0.8, 0.2, 1] as const } });

  return (
    <section className="abe" aria-label="Abertura: estante de formações">
      <div className="abe-texto">
        <motion.p className="abe-selo" {...entra(0.05)}>HP Group Academy · para fisioterapeutas parceiros</motion.p>
        <h1><motion.span {...entra(0.14)}>Da primeira avaliação</motion.span><motion.span {...entra(0.26)}>à sua própria clínica.</motion.span></h1>
        <motion.p className="abe-sub" {...entra(0.38)}>Formação clínica e de gestão em um só lugar. Arraste a estante e escolha por onde começar.</motion.p>
      </div>
      <motion.div {...{ initial: { opacity: 0, y: reduzido ? 0 : 60 }, animate: { opacity: 1, y: 0 }, transition: { duration: reduzido ? 0 : 1, delay: reduzido ? 0 : 0.42, ease: [0.2, 0.8, 0.2, 1] } }}>
        <div ref={faixa} className="abe-faixa" onPointerDown={baixa} onPointerMove={move} onPointerUp={solta} onPointerCancel={solta} onPointerLeave={(e) => { if (!arrasto.current?.moveu) arrasto.current = null; if (e.pointerType === "mouse") sobre.current = false; }} onPointerEnter={(e) => { if (e.pointerType === "mouse") sobre.current = true; }}>
          {LISTA.map((c, i) => { const copia = i >= ORDEM.length; return (
            <Link key={`${c.slug}-${i}`} ref={(el) => { cartoes.current[i] = el; }} to={`${BASE}/app/formacao/${c.slug}`} className={`abe-cartao tom-${c.tom}`} draggable={false} tabIndex={copia ? -1 : 0} aria-hidden={copia || undefined}
              onClick={(e) => { if (arrastou.current) e.preventDefault(); }} onFocus={(e) => { if (!e.currentTarget.matches(":focus-visible")) return; foco.current = true; m.current.pos = i * PASSO; m.current.vel = 0; m.current.desenha(); }} onBlur={() => { foco.current = false; }}>
              <img src={c.foto} alt="" draggable={false} style={{ objectPosition: c.foco }} /><span className="acx-art-veu" />
              <span className="abe-area">{c.area === "clinica" ? "CLÍNICA" : "GESTÃO"}</span><span className="abe-nome">{c.titulo}</span>
            </Link>); })}
        </div>
      </motion.div>
      <motion.div className="abe-acoes" {...entra(0.7)}>
        <span className="abe-anel"><Link to={`${BASE}/app`} className="acx-btn is-primary">Entrar na Academy<ArrowRight size={16} aria-hidden /></Link></span>
        <a href="#clinica" className="acx-btn">Ver as duas áreas</a>
        {!reduzido && <button type="button" className="abe-pausa" onClick={() => setPausada((v) => !v)} aria-pressed={pausada} aria-label={pausada ? "Retomar o giro da estante" : "Pausar o giro da estante"}>{pausada ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}</button>}
      </motion.div>
    </section>
  );
}
