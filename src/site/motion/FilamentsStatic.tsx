// Versão parada dos fios (sem WebGL ou com movimento reduzido), sem carregar a biblioteca 3D.
export interface FilamentColors { ink: string; paper: string; care: string; performance: string; academy: string }

/** Mesmo gerador determinístico usado na bola: a cena é idêntica a cada carregamento. */
function random(seed: number) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}

export const webglAvailable = () => {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
};

/** Alternativa sem WebGL e com movimento reduzido: o mesmo desenho, parado, em SVG. */
export const StaticFilaments = ({ colors }: { colors: FilamentColors }) => {
  const next = random(11);
  const paths = Array.from({ length: 42 }, (_, i) => {
    const g = i % 3, jitter = (next() - 0.5) * 60, lift = (next() - 0.5) * 220, lane = [150, 400, 650][g];
    return { g, d: `M -40 ${400 + lift} C 220 ${180 + lift}, 380 ${620 - lift}, 560 ${400 + jitter} S 900 ${lane + jitter}, 1240 ${lane + jitter * 0.6}`, w: 0.6 + next() * 2.2 };
  });
  return (
    <svg className="fil-static" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {paths.map((p, i) => <path key={i} d={p.d} fill="none" strokeWidth={p.w} strokeLinecap="round" stroke={[colors.care, colors.performance, colors.academy][p.g]} opacity={0.55} />)}
    </svg>
  );
};
