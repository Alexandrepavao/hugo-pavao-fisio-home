import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Landing from "../Landing";
import { BASE } from "../parts";
import Estante from "./Estante";
import MarcaViva from "./MarcaViva";
import Mergulho from "./Mergulho";
import "./abertura.css";

/** Estudo de aberturas imersivas: cada uma entra ACIMA da landing aprovada, que continua igual em /previa/academy. */
const OPCOES = [["mergulho", "Mergulho", Mergulho], ["estante", "Estante", Estante], ["marca", "Marca viva", MarcaViva]] as const;

export default function Abertura() {
  const [q] = useSearchParams(); const [id, , El] = OPCOES.find((o) => o[0] === q.get("v")) ?? OPCOES[0];
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior }); }, [id]);
  return (
    <>
      <Landing key={id} abertura={<El />} />
      <nav className="ab-escolha" aria-label="Escolher a abertura">
        <span>Abertura</span>
        {OPCOES.map(([v, nome], i) => <Link key={v} to={`${BASE}/abertura?v=${v}`} replace aria-current={v === id ? "page" : undefined}><b>{i + 1}</b>{nome}</Link>)}
        <Link to={BASE}>Atual</Link>
      </nav>
    </>
  );
}
