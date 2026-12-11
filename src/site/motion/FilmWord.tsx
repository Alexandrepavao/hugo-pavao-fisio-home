import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import mascara from "@/assets/site/mascara-movimentar.png";

/**
 * "movimentar." como janela para cenas esportivas.
 *
 * MÍDIA: cada filme é `public/site/mov-<id>.mp4` + `.webp` (pôster = quadro final), 1536×224, sem áudio,
 * com 4 cenas lado a lado que correm da esquerda para a direita. Para usar imagens próprias da HP,
 * troque esses arquivos mantendo nome e tamanho. A palavra do recorte está em
 * `src/assets/site/mascara-movimentar.png`: se o texto mudar, o PNG precisa ser gerado de novo.
 */
const FILMS = [
  { id: "completa", label: "Performance completa" },
  { id: "tenis", label: "Tênis" },
  { id: "corrida", label: "Corrida" },
  { id: "futebol", label: "Futebol" },
] as const;

type FilmId = (typeof FILMS)[number]["id"];
type State = "idle" | "playing" | "paused" | "ended";

const saveData = () => typeof navigator !== "undefined" && !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

export const FilmWord = ({ word, children, still }: { word: string; children: ReactNode; still: boolean }) => {
  const poster = still || saveData();
  const [film, setFilm] = useState<FilmId>("completa");
  const [state, setState] = useState<State>("idle");
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  const win = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const userPaused = useRef(false);

  /* revelação da esquerda para a direita */
  const wipe = () => {
    if (poster) return;
    win.current?.animate?.([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], { duration: 1500, easing: "cubic-bezier(.6,0,.2,1)" });
  };
  const play = () => {
    userPaused.current = false;
    void video.current?.play().catch(() => setState("paused")); // reprodução automática bloqueada: fica o pôster e o botão
  };
  const replay = () => {
    if (video.current) video.current.currentTime = 0;
    wipe();
    play();
  };

  useEffect(() => {
    const el = win.current;
    if (!el || !("IntersectionObserver" in window)) { setNear(true); setSeen(true); return; }
    const load = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); load.disconnect(); } }, { rootMargin: "60% 0px" });
    const view = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.5 });
    load.observe(el);
    view.observe(el);
    return () => { load.disconnect(); view.disconnect(); };
  }, []);

  /* toca quando a palavra está na tela; fora dela, pausa. Depois do fim, só pelo botão. */
  const started = useRef<FilmId | null>(null);
  useEffect(() => {
    const v = video.current;
    if (!v || !near) return;
    if (!seen) { v.pause(); return; }
    if (started.current !== film) { started.current = film; wipe(); play(); return; }
    if (!userPaused.current && !v.ended) play();
  }, [seen, near, film, poster]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    if (state === "playing") { userPaused.current = true; video.current?.pause(); }
    else if (state === "ended") replay();
    else play();
  };

  const control = state === "playing" ? { icon: Pause, text: "Pausar" } : state === "ended" ? { icon: RotateCcw, text: "Ver novamente" } : { icon: Play, text: "Reproduzir" };

  return (
    <>
      <h2>
        {children}{" "}
        <span className="hx-final-key">
          <span className="sr-only">{word}</span>
          <span ref={win} className="hx-film" aria-hidden style={{ WebkitMaskImage: `url(${mascara})`, maskImage: `url(${mascara})` }} data-film={film}>
            {poster ? (
              <img src={`/site/mov-${film}.webp`} alt="" loading="lazy" />
            ) : (
              <video
                ref={video} muted playsInline preload={near ? "auto" : "none"}
                src={near ? `/site/mov-${film}.mp4` : undefined} poster={`/site/mov-${film}.webp`}
                onPlay={() => setState("playing")} onPause={(e) => setState(e.currentTarget.ended ? "ended" : "paused")} onEnded={() => setState("ended")}
              />
            )}
          </span>
        </span>
      </h2>

      <div className="hx-film-controls">
        <div role="group" aria-label="Cena mostrada dentro da palavra">
          {FILMS.map((f) => (
            <button key={f.id} type="button" aria-pressed={film === f.id} onClick={() => { userPaused.current = false; if (f.id !== film) { setState("idle"); setFilm(f.id); } else if (!poster) replay(); }}>{f.label}</button>
          ))}
        </div>
        {!poster && (
          <button type="button" className="hx-film-play" onClick={toggle}>
            <control.icon size={16} aria-hidden />{control.text}
          </button>
        )}
      </div>
    </>
  );
};

export default FilmWord;
