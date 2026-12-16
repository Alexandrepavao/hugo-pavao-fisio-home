import type { CSSProperties } from "react";

/** Valor que não pode ser cortado: a fonte encolhe até o texto caber na largura do pai, que precisa da classe `hp-fit` (ver app.css).
 *  0,6em é a folga média por caractere dos números em negrito usados nos cartões. */
export const fitFont = (text: string, maxRem: number): CSSProperties => ({ fontSize: `min(${maxRem}rem, calc(100cqi / ${(Math.max(text.length, 1) * 0.6).toFixed(2)}))` });
