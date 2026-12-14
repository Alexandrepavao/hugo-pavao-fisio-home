import { useEffect, useRef, useState, type ReactNode } from "react";
import mascara from "@/assets/site/mascara-movimentar.png";
import { HIDDEN, useAutoplay } from "./autoplay";

/**
 * "movimentar." como janela para cenas esportivas, em loop.
 *
 * MÍDIA: `public/site/<film>.mp4` + `.webp` (`mov-loop`, `mov-loop-lima`, `mov-loop-areia`: mesmas cenas, uma cor por marca) (pôster = primeiro quadro), 1536×224, sem áudio: quatro
 * blocos de 9 s (performance completa, tênis, corrida, futebol), cada um com cenas lado a lado correndo da
 * esquerda para a direita, e o último emendando no primeiro. Para usar imagens próprias da HP, troque esses
 * arquivos mantendo nome e tamanho. A palavra do recorte está em
 * `src/assets/site/mascara-movimentar.png`: se o texto mudar, o PNG precisa ser gerado de novo.
 */
const saveData = () => typeof navigator !== "undefined" && !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

export const FilmWord = ({ word, film, children, still }: { word: string; film: string; children: ReactNode; still: boolean }) => {
  const poster = still || saveData();
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  const win = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const revealed = useRef(false);
  const { blocked, play } = useAutoplay(video);

  useEffect(() => {
    const el = win.current;
    if (!el || poster) return;
    if (!("IntersectionObserver" in window)) { setNear(true); setSeen(true); return; }
    const load = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); load.disconnect(); } }, { rootMargin: "60% 0px" });
    const view = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.5 });
    load.observe(el);
    view.observe(el);
    return () => { load.disconnect(); view.disconnect(); };
  }, [poster]);

  /* toca só enquanto a palavra está visível; na primeira vez, revela da esquerda para a direita */
  useEffect(() => {
    const v = video.current;
    if (!v || !near) return;
    if (!seen) { v.pause(); return; }
    if (!revealed.current) {
      revealed.current = true;
      win.current?.animate?.([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { duration: 1500, easing: "cubic-bezier(.6,0,.2,1)" });
    }
    play(); // reprodução automática recusada: fica o pôster até o primeiro toque
  }, [near, seen, blocked, play]);

  return (
    <h2 className="mv-title">
      {children}{" "}
      <span className="mv-key">
        <span className="sr-only">{word}</span>
        <span ref={win} className="mv-film" aria-hidden style={{ WebkitMaskImage: `url(${mascara})`, maskImage: `url(${mascara})` }}>
          {poster ? (
            <img src={`/site/${film}.webp`} alt="" loading="lazy" />
          ) : (
            <>
              {blocked && <img src={`/site/${film}.webp`} alt="" />}
              <video ref={video} style={blocked ? HIDDEN : undefined} muted loop playsInline preload={near ? "auto" : "none"} src={near ? `/site/${film}.mp4` : undefined} poster={`/site/${film}.webp`} />
            </>
          )}
        </span>
      </span>
    </h2>
  );
};

export default FilmWord;
