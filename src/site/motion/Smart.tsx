import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { HIDDEN, useAutoplay } from "./autoplay";

/** Link que funciona para rota interna ou para outro subdomínio. */
export const A = ({ to, children, ...rest }: { to: string; children: ReactNode; className?: string; "aria-label"?: string; onFocus?: () => void; onClick?: () => void; "data-testid"?: string; style?: CSSProperties }) =>
  /^https?:/.test(to) ? <a href={to} {...rest}>{children}</a> : <Link to={to} {...rest}>{children}</Link>;

export const useReducedMotionPref = () => {
  const q = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
};

/** Progresso (0 a 1) de um trecho alto enquanto ele passa pela tela. É derivado só da posição: voltar a rolagem desfaz. */
export function useScrollProgress<T extends HTMLElement>(onProgress: (p: number) => void) {
  const ref = useRef<T>(null);
  const cb = useRef(onProgress);
  cb.current = onProgress;
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const span = r.height - window.innerHeight;
      cb.current(span <= 0 ? 0 : Math.min(1, Math.max(0, -r.top / span)));
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", ask); window.removeEventListener("resize", ask); };
  }, []);
  return ref;
}

/** Marca o elemento quando ele entra na tela (revelação única, só com CSS). */
export const Reveal = ({ children, className = "", as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" | "li" | "figure" }) => {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: "0px 0px -12% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const T = Tag as "div";
  return <T ref={ref as never} className={`rv ${className}`} data-seen={seen}>{children}</T>;
};

/** Vídeo de fundo leve: só carrega perto da tela, pausa fora dela e vira foto com movimento reduzido ou economia de dados. */
export const Loop = ({ name, alt = "", className = "", priority = false }: { name: string; alt?: string; className?: string; priority?: boolean }) => {
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotionPref();
  const saveData = typeof navigator !== "undefined" && !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const still = reduced || saveData;
  const [near, setNear] = useState(priority);
  const { blocked, play } = useAutoplay(ref);
  useEffect(() => {
    const el = ref.current;
    if (!el || still) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setNear(true); play(); } else el.pause();
    }, { rootMargin: "25% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [still, near, blocked, play]);
  const photo = <img className={className} src={`/site/${name}.webp`} alt={alt} loading={priority ? "eager" : "lazy"} />;
  if (still) return photo;
  return (
    <>
      {blocked && photo}
      <video ref={ref} className={className} style={blocked ? HIDDEN : undefined} src={near ? `/site/${name}.mp4` : undefined} poster={`/site/${name}.webp`}
        muted loop playsInline autoPlay preload={priority ? "auto" : "none"} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} />
    </>
  );
};
