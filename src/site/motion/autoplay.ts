import { useCallback, useEffect, useState, type CSSProperties, type RefObject } from "react";

/** Enquanto o navegador recusa a reprodução, o vídeo sai da tela (e o play que ele desenha vai junto). */
export const HIDDEN: CSSProperties = { display: "none" };

/**
 * iPhone em Modo Pouca Energia (e alguns navegadores de aplicativo) recusa a reprodução automática e
 * desenha um botão de play por cima do vídeo. Nesse caso fica a foto, sem botão, e o primeiro toque em
 * qualquer lugar da página liga o loop.
 */
export function useAutoplay(ref: RefObject<HTMLVideoElement>) {
  const [blocked, setBlocked] = useState(false);
  const play = useCallback(() => {
    void ref.current?.play()?.then(() => setBlocked(false)).catch((e: unknown) => {
      // AbortError é só um pause() no meio do caminho: não é recusa
      if ((e as DOMException)?.name === "NotAllowedError") setBlocked(true);
    });
  }, [ref]);
  useEffect(() => {
    if (!blocked) return;
    const events = ["touchend", "click", "keydown"] as const;
    events.forEach((n) => document.addEventListener(n, play, { capture: true, passive: true }));
    return () => events.forEach((n) => document.removeEventListener(n, play, { capture: true }));
  }, [blocked, play]);
  return { blocked, play };
}
