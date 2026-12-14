// Fecho "Não espere perder movimentos…": o mesmo desenho na HEART, na HP Performance e na HP Care, cada uma na sua cor.
import type { ReactNode } from "react";
import { domAnimation, LazyMotion } from "framer-motion";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/archivo/wdth-italic.css";
import "@fontsource-variable/figtree";
import simbolo from "@/assets/site/brand/hp-simbolo-claro.svg";
import FilmWord from "./FilmWord";
import Threads from "./Threads";
import { Reveal, useReducedMotionPref } from "./Smart";
import "./movement.css";

/** Cada tom tem o seu filme dentro da palavra; as cores ficam em `movement.css`. */
const FILM = { heart: "mov-loop", performance: "mov-loop-lima", care: "mov-loop-areia" } as const;

export const MovementClose = ({ tone, className = "", children }: { tone: keyof typeof FILM; className?: string; children?: ReactNode }) => {
  const still = useReducedMotionPref();
  return (
    <section className={`mv ${className}`} data-tone={tone} aria-label="Assinatura da HP">
      <LazyMotion features={domAnimation}>
        <Reveal className="mv-in">
          <img src={simbolo} alt="Símbolo da HP" />
          <FilmWord word="movimentar." film={FILM[tone]} still={still}>
            <span className="mv-lead">Não espere perder movimentos para descobrir</span>{" "}
            <span className="mv-light">o valor de se</span>
          </FilmWord>
          <Threads className="mv-fios" count={7} still={still} />
          {children}
        </Reveal>
      </LazyMotion>
    </section>
  );
};

export default MovementClose;
