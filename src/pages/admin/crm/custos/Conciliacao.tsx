import { useState } from "react";
import Faturas from "./Faturas";
import Fechamento from "./Fechamento";
import MetaOficial from "./MetaOficial";
import Propostas from "./Propostas";

const SECTIONS: [string, string][] = [["fechamento", "Fechamento mensal"], ["faturas", "Faturas"], ["propostas", "Propostas de lançamento"], ["meta", "Dados da Meta"]];

/** Conciliação: fechamento do mês (consumo × fatura), faturas importadas, propostas de lançamento e os dados oficiais da Meta. */
const Conciliacao = () => {
  const [sec, setSec] = useState("fechamento");
  return (
    <div className="grid gap-5" data-testid="custos-conciliacao">
      <div role="tablist" aria-label="Seções da conciliação" className="flex flex-wrap gap-2">
        {SECTIONS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={sec === k} className={`px-3 py-1.5 rounded-lg border text-sm font-medium ${sec === k ? "bg-accent text-white border-accent" : "border-border"}`} onClick={() => setSec(k)} data-testid={`conc-${k}`}>{label}</button>)}
      </div>
      {sec === "fechamento" && <Fechamento />}{sec === "faturas" && <Faturas />}{sec === "propostas" && <Propostas />}{sec === "meta" && <MetaOficial />}
    </div>
  );
};
export default Conciliacao;
