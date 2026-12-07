import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Briefcase, Stethoscope } from "lucide-react";
import logo from "@/assets/hp-logo.png";

/** Abertura "Marca viva": o monograma do logotipo oficial formado por partículas que reagem ao cursor
 *  e se reorganizam nos nomes das duas áreas. Canvas 2D, sem bibliotecas novas. */
type Forma = "marca" | "clinica" | "gestao";
type P = { x: number; y: number; vx: number; vy: number; tx: number; ty: number; r: number; s: number; g: number };
const CORES: Record<Forma, string[]> = { marca: ["#dff1ff", "#8acbee", "#2f8fd0"], clinica: ["#e6fbff", "#6fd6ee", "#1f9fc4"], gestao: ["#fff4de", "#ffd58a", "#d99a3d"] };

const pontosDe = (cv: HTMLCanvasElement, passo: number) => {
  const d = cv.getContext("2d")!.getImageData(0, 0, cv.width, cv.height).data; const out: [number, number][] = [];
  for (let y = 0; y < cv.height; y += passo) for (let x = 0; x < cv.width; x += passo) if (d[(y * cv.width + x) * 4 + 3] > 130) out.push([(x - cv.width / 2) / cv.width, (y - cv.height / 2) / cv.width]);
  for (let i = out.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [out[i], out[k]] = [out[k], out[i]]; }
  return out;
};
const palavra = (t: string) => {
  const cv = document.createElement("canvas"); cv.width = 760; cv.height = 190; const c = cv.getContext("2d")!;
  c.font = "800 150px Manrope, Inter, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#fff"; c.fillText(t, 380, 100, 740);
  return pontosDe(cv, 3);
};

export default function MarcaViva() {
  const reduzido = !!useReducedMotion(); const tela = useRef<HTMLCanvasElement>(null); const [forma, setForma] = useState<Forma>("marca");
  const formaRef = useRef<Forma>("marca"); const texto = useRef<HTMLDivElement>(null); const toque = useRef({ tipo: "", antes: "marca" as Forma }); const aplicar = useRef<() => void>(() => {});
  useEffect(() => { formaRef.current = forma; aplicar.current(); }, [forma]);

  useEffect(() => {
    const cv = tela.current!; const ctx = cv.getContext("2d")!; let W = 0, H = 0, raf = 0, visivel = true, vivo = true;
    const mouse = { x: -9999, y: -9999 }; let ps: P[] = []; const alvos: Partial<Record<Forma, [number, number][]>> = {};
    const medir = () => { const r = cv.getBoundingClientRect(); const d = Math.min(2, window.devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
    const mirar = () => {
      const f = formaRef.current; const pts = alvos[f]; if (!pts?.length) return;
      const estreito = W < 900; const livre = texto.current?.offsetTop ?? H * 0.42;   // no celular a marca ocupa só o espaço acima do texto
      const cx = estreito ? W / 2 : W * 0.725; const cy = estreito ? (72 + livre) / 2 : H * 0.52;
      const larg = f === "marca" ? (estreito ? Math.max(110, Math.min(W * 0.62, livre - 96)) : Math.min(W * 0.34, H * 0.62)) : estreito ? W * 0.9 : Math.min(W * 0.46, 700);
      ps.forEach((p, i) => { const [x, y] = pts[i % pts.length]; const j = i >= pts.length ? 2.4 : 0.9; p.tx = cx + x * larg + (Math.random() - 0.5) * j * 2; p.ty = cy + y * larg + (Math.random() - 0.5) * j * 2; });
    };
    const pintar = (t: number) => {
      ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = "lighter"; const cores = CORES[formaRef.current]; const disp = Math.max(0, Math.min(1, window.scrollY / (H * 0.8)));
      for (let g = 0; g < 3; g++) {
        ctx.fillStyle = cores[g];
        for (const p of ps) {
          if (p.g !== g) continue;
          if (!reduzido) {
            const ax = p.tx + Math.cos(p.r * 6.283) * disp * W * 0.45 * p.r - p.x; const ay = p.ty + Math.sin(p.r * 31) * disp * H * 0.5 - p.y;
            p.vx = (p.vx + ax * 0.012 * (0.6 + p.r)) * 0.86; p.vy = (p.vy + ay * 0.012 * (0.6 + p.r)) * 0.86;
            const dx = p.x - mouse.x, dy = p.y - mouse.y, q = dx * dx + dy * dy;
            if (q < 12100 && q > 0.5) { const d = Math.sqrt(q), f = (1 - d / 110) ** 2; p.vx += ((dx - dy * 0.8) / d) * f * 5.5; p.vy += ((dy + dx * 0.8) / d) * f * 5.5; }
            p.x += p.vx + Math.sin(t / 900 + p.r * 40) * 0.12; p.y += p.vy + Math.cos(t / 1100 + p.r * 25) * 0.12;
          } else { p.x = p.tx; p.y = p.ty; }
          const s = p.s * (p.r > 0.985 && !reduzido ? 1 + Math.abs(Math.sin(t / 400 + p.r * 90)) * 1.6 : 1);
          ctx.globalAlpha = 0.45 + p.r * 0.5; ctx.fillRect(p.x, p.y, s, s);
        }
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    };
    const quadro = (t: number) => { if (visivel) pintar(t); raf = requestAnimationFrame(quadro); };
    const img = new Image();
    img.onload = async () => {
      await document.fonts?.ready; if (!vivo) return;
      const m = document.createElement("canvas"); m.width = 515; m.height = 503; m.getContext("2d")!.drawImage(img, 161, 1, 515, 503, 0, 0, 515, 503);   // mesmo recorte do monograma usado no cabeçalho
      alvos.marca = pontosDe(m, 3); alvos.clinica = palavra("CLÍNICA"); alvos.gestao = palavra("GESTÃO");
      medir(); const n = W < 900 ? 2600 : 6200;
      ps = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: 0, vy: 0, tx: 0, ty: 0, r: Math.random(), s: 1 + Math.random() * 1.5, g: Math.floor(Math.random() * 3) }));
      aplicar.current = () => { mirar(); if (reduzido) pintar(0); };
      aplicar.current(); if (!reduzido) raf = requestAnimationFrame(quadro);
    };
    img.src = logo;
    const mexe = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; };
    const sai = () => { mouse.x = mouse.y = -9999; };
    const muda = () => { medir(); aplicar.current(); };
    const io = new IntersectionObserver(([e]) => { visivel = e.isIntersecting; }); io.observe(cv);
    window.addEventListener("pointermove", mexe, { passive: true }); window.addEventListener("pointerup", sai); document.addEventListener("pointerleave", sai); window.addEventListener("resize", muda);
    return () => { vivo = false; cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener("pointermove", mexe); window.removeEventListener("pointerup", sai); document.removeEventListener("pointerleave", sai); window.removeEventListener("resize", muda); };
  }, [reduzido]);

  const areas = [["clinica", Stethoscope, "Academy Clínica", "Aperfeiçoamento técnico · assinatura mensal", "#clinica"], ["gestao", Briefcase, "Academy Gestão", "Sua própria clínica · pagamento único", "#gestao"]] as const;
  const entra = (a: number) => ({ initial: { opacity: 0, y: reduzido ? 0 : 20 }, animate: { opacity: 1, y: 0 }, transition: { duration: reduzido ? 0 : 0.7, delay: reduzido ? 0 : a } });
  return (
    <section className="abv" data-forma={forma} aria-label="Abertura: a marca HP e as duas áreas">
      <canvas ref={tela} aria-hidden />
      <div ref={texto} className="abv-texto">
        <motion.p className="acx-eyebrow" {...entra(0.2)}>HP Group Academy · para fisioterapeutas parceiros</motion.p>
        <motion.h1 {...entra(0.32)}>Duas formações,<br />um só caminho.</motion.h1>
        <motion.p className="abv-sub" {...entra(0.44)}>Aponte ou toque em uma área e veja a marca se transformar. Escolha para conhecer a proposta.</motion.p>
        <motion.div className="abv-areas" {...entra(0.56)} onPointerLeave={(e) => { if (e.pointerType === "mouse") setForma("marca"); }}>
          {areas.map(([id, I, nome, desc, href]) => (
            <a key={id} href={href} data-on={forma === id} onPointerEnter={(e) => { if (e.pointerType === "mouse") setForma(id); }} onFocus={() => setForma(id)} onBlur={() => setForma("marca")}
              onPointerDown={(e) => { toque.current = { tipo: e.pointerType, antes: formaRef.current }; }}
              onClick={(e) => { if (toque.current.tipo === "touch" && toque.current.antes !== id) { e.preventDefault(); setForma(id); } }}>
              <I size={22} aria-hidden /><span><b>{nome}</b><small>{desc}</small></span>
            </a>))}
        </motion.div>
      </div>
      <div className="abv-rodape"><span className="abm-dica" aria-hidden><i />role para continuar</span><a href="#inicio">Pular a abertura</a></div>
    </section>
  );
}
