import { useEffect, useRef, useState, type PointerEvent as PE } from "react";
import { useNavigate } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { Pause, Play } from "lucide-react";
import type { Area, Visual } from "../data";

export type ItemEstante = Visual & { to: string };

/** Estante em arco: as capas giram como o interior de um cilindro, com arraste, inércia e filtro por área.
 *  Cada cartão é um quadrilátero arredondado recalculado a cada quadro. */
const PASSO = 196;
const FILTROS: [Area | "todas", string][] = [["todas", "Todas"], ["clinica", "Clínica"], ["gestao", "Gestão"]];

const quad = (pts: [number, number][], r: number) => {
  const rumo = (a: [number, number], b: [number, number]) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + ((b[0] - a[0]) / d) * r, a[1] + ((b[1] - a[1]) / d) * r]; };
  return pts.map((p, i) => { const e = rumo(p, pts[(i + 3) % 4]); const s = rumo(p, pts[(i + 1) % 4]); return `${i ? "L" : "M"}${e[0].toFixed(1)} ${e[1].toFixed(1)}Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${s[0].toFixed(1)} ${s[1].toFixed(1)}`; }).join("") + "Z";
};

export default function Estante({ itens, convite }: { itens: ItemEstante[]; convite: string }) {
  // intercala as áreas para a primeira vista mostrar as duas
  const clinica = itens.filter((c) => c.area === "clinica"); const gestao = itens.filter((c) => c.area !== "clinica");
  const ORDEM = Array.from({ length: Math.max(clinica.length, gestao.length) }, (_, i) => [clinica[i], gestao[i]]).flat().filter(Boolean) as ItemEstante[];
  const nav = useNavigate(); const reduzido = !!useReducedMotion(); const faixa = useRef<HTMLDivElement>(null); const cartoes = useRef<(HTMLAnchorElement | null)[]>([]);
  const [area, setArea] = useState<Area | "todas">("todas");
  const base = area === "todas" ? ORDEM : ORDEM.filter((c) => c.area === area);
  const lista = Array.from({ length: Math.ceil(16 / Math.max(1, base.length)) }, () => base).flat();   // repete até o giro não ter buracos
  const [pausada, setPausada] = useState(false); const sobre = useRef(false); const foco = useRef(false); const pausaRef = useRef(false); pausaRef.current = pausada;
  const m = useRef({ pos: 0, vel: 0, desenha: () => {} }); const arrasto = useRef<{ x: number; ini: number; t: number; moveu: boolean } | null>(null); const arrastou = useRef(false);

  useEffect(() => {
    const el = faixa.current!; let raf = 0; let antes = performance.now(); let visivel = true;
    const total = lista.length * PASSO; cartoes.current.length = lista.length;
    const volta = (v: number) => ((((v + total / 2) % total) + total) % total) - total / 2;
    const desenha = () => {
      const W = el.clientWidth; const estreito = W < 820;
      const u = estreito ? Math.max(0.56, W / 640) : Math.max(0.66, Math.min(1.25, Math.min(W / 1440, window.innerHeight / 940)));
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
      if (visivel) {
        if (!arrasto.current) {
          const sozinho = !reduzido && !pausaRef.current && !sobre.current && !foco.current ? 46 : 0;
          m.current.pos += (sozinho + m.current.vel) * dt; m.current.vel *= Math.pow(0.05, dt); if (Math.abs(m.current.vel) < 2) m.current.vel = 0;
        }
        desenha();
      }
      raf = requestAnimationFrame(quadro);
    };
    const io = new IntersectionObserver(([e]) => { visivel = e.isIntersecting; }); io.observe(el);
    desenha(); raf = requestAnimationFrame(quadro); window.addEventListener("resize", desenha);
    return () => { cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener("resize", desenha); };
  }, [reduzido, lista.length, area, itens.length]);

  const filtrar = (a: Area | "todas") => { m.current.pos = 0; m.current.vel = 0; setArea(a); };
  const baixa = (e: PE) => { if (e.button !== 0) return; arrasto.current = { x: e.clientX, ini: e.clientX, t: e.timeStamp, moveu: false }; arrastou.current = false; m.current.vel = 0; };
  const move = (e: PE) => {
    const a = arrasto.current; if (!a) return;
    if (!a.moveu && Math.abs(e.clientX - a.ini) < 6) return;
    if (!a.moveu) { a.moveu = true; arrastou.current = true; faixa.current!.setPointerCapture(e.pointerId); }
    const u = faixa.current!.clientHeight / 408; const dx = (e.clientX - a.x) / u; const dt = Math.max(8, e.timeStamp - a.t) / 1000;
    m.current.pos -= dx; m.current.vel = -dx / dt; a.x = e.clientX; a.t = e.timeStamp; m.current.desenha();
  };
  const solta = (e: PE) => { const a = arrasto.current; if (a && e.timeStamp - a.t > 90) m.current.vel = 0; m.current.vel = Math.max(-2600, Math.min(2600, m.current.vel)); arrasto.current = null; };

  return (
    <div className="abe">
      <div className="abe-filtros" role="group" aria-label="Filtrar formações por área">
        {clinica.length > 0 && gestao.length > 0 && FILTROS.map(([id, nome]) => <button key={id} type="button" className="acx-chip" aria-pressed={area === id} onClick={() => filtrar(id)}>{nome}</button>)}
      </div>
      <div ref={faixa} className="abe-faixa" onPointerDown={baixa} onPointerMove={move} onPointerUp={solta} onPointerCancel={solta} onPointerLeave={(e) => { if (!arrasto.current?.moveu) arrasto.current = null; if (e.pointerType === "mouse") sobre.current = false; }} onPointerEnter={(e) => { if (e.pointerType === "mouse") sobre.current = true; }}>
        {lista.map((c, i) => { const copia = i >= base.length; return (
          <a key={`${area}-${c.chave}-${i}`} ref={(el) => { cartoes.current[i] = el; }} href={c.to} className={`abe-cartao tom-${c.tom}`} draggable={false} tabIndex={copia ? -1 : 0} aria-hidden={copia || undefined}
            onClick={(e) => { if (arrastou.current) { e.preventDefault(); return; } if (c.to.startsWith("/") && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); nav(c.to); } }} onFocus={(e) => { if (!e.currentTarget.matches(":focus-visible")) return; foco.current = true; m.current.pos = i * PASSO; m.current.vel = 0; m.current.desenha(); }} onBlur={() => { foco.current = false; }}>
            <img src={c.foto} alt="" draggable={false} style={{ objectPosition: c.foco }} /><span className="acx-art-veu" />
            <span className="abe-area">{c.area === "clinica" ? "CLÍNICA" : "GESTÃO"}</span><span className="abe-nome">{c.titulo}</span>
          </a>); })}
      </div>
      <div className="abe-rodape">
        <span>{convite}</span>
        {!reduzido && <button type="button" className="abe-pausa" onClick={() => setPausada((v) => !v)} aria-pressed={pausada} aria-label={pausada ? "Retomar o giro da estante" : "Pausar o giro da estante"}>{pausada ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}</button>}
      </div>
    </div>
  );
}
