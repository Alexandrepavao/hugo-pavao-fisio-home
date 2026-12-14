// Fios da campanha HEART: a linguagem dos fios soltos da bola da HP Performance (gerador determinístico, ponta que some),
// em SVG leve, desenrolando-se da cena em direção ao formulário. Ficam no próprio espaço: nunca por cima de texto ou campo.
import { useId } from "react";
import { m } from "framer-motion";

function random(seed: number) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}

/** `side`: saem soltos à esquerda e chegam juntos à direita. `down`: abrem em cima e se juntam embaixo. */
const build = (flow: "side" | "down", count: number) => {
  const next = random(11);
  return Array.from({ length: count }, (_, i) => {
    const a = next(), b = next(), c = next(), w = next();
    const width = 0.6 + w * w * 2.1;
    if (flow === "down") {
      const x = 20 + (360 * (i + a)) / count, end = 200 + (c - 0.5) * 36;
      return { width, d: `M ${x} 0 C ${x + (b - 0.5) * 120} 34, ${end + (a - 0.5) * 150} 46, ${end} 90` };
    }
    const start = 12 + a * 176, end = 74 + (c - 0.5) * 46;
    return { width, d: `M -10 ${start} C ${150 + b * 90} ${start - 90 + c * 120}, ${300 + a * 80} ${190 - b * 150}, ${500 + c * 60} ${118 + (b - 0.5) * 90} S ${700 + a * 40} ${end}, 800 ${end}` };
  });
};

const Threads = ({ flow = "side", count = 14, still, className = "" }: { flow?: "side" | "down"; count?: number; still: boolean; className?: string }) => {
  const id = useId().replace(/:/g, "");
  const paths = build(flow, count);
  const down = flow === "down";
  return (
    <svg className={className} viewBox={down ? "0 0 400 90" : "0 0 800 200"} preserveAspectRatio="none" aria-hidden focusable="false">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={down ? 0 : 800} y2={down ? 90 : 0}>
          <stop offset="0" style={{ stopColor: "var(--mv-accent, #6ef07a)" }} stopOpacity="0" />
          <stop offset=".4" style={{ stopColor: "var(--mv-accent, #6ef07a)" }} stopOpacity=".55" />
          <stop offset="1" style={{ stopColor: "var(--mv-tip, #d9ffd6)" }} stopOpacity=".95" />
        </linearGradient>
      </defs>
      {paths.map((p, i) => still
        ? <path key={i} d={p.d} fill="none" stroke={`url(#${id})`} strokeWidth={p.width} strokeLinecap="round" />
        : <m.path key={i} d={p.d} fill="none" stroke={`url(#${id})`} strokeWidth={p.width} strokeLinecap="round"
            initial={{ pathLength: 0, opacity: 0 }} whileInView={{ pathLength: 1, opacity: 1 }} viewport={{ once: true }}
            transition={{ pathLength: { duration: 1.7, delay: 0.35 + i * 0.045, ease: [0.3, 0.6, 0.2, 1] }, opacity: { duration: 0.2, delay: 0.35 + i * 0.045 } }} />)}
    </svg>
  );
};

export default Threads;
