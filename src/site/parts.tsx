import symbol from "@/assets/site/hp-symbol.svg";
import "./site.css";

/** Monograma oficial HP + composição tipográfica da frente (as frentes ainda não têm logotipo próprio aprovado). */
export const HpMark = ({ front }: { front?: "Care" | "Performance" | "Academy" }) => (
  <span className="hpg-mark">
    <img src={symbol} alt="" aria-hidden />
    <span>HP {front ?? "Group"}{front && <small>HP GROUP</small>}</span>
  </span>
);
