import { ArrowRight } from "lucide-react";
import Divider from "./Divider";
import { useStartJourney } from "@/lib/useStartJourney";
import BrazilMap from "./BrazilMap";

const regioes = [
  { nome: "São Paulo (capital)", tag: "Atendimento direto" },
  { nome: "Grande ABC", tag: "Atendimento direto" },
  { nome: "Grande São Paulo", tag: "Sob consulta" },
  { nome: "Campinas e interior de SP", tag: "Sob consulta" },
  { nome: "Rio de Janeiro", tag: "Sob consulta" },
  { nome: "Belo Horizonte", tag: "Sob consulta" },
  { nome: "Curitiba e Porto Alegre", tag: "Sob consulta" },
  { nome: "Demais estados do Brasil", tag: "Sob consulta" },
];

const Coverage = () => {
  const startAtendimento = useStartJourney("atendimento");
  return (
  <section id="cobertura" className="section bg-card border-y border-border">
    <div className="container-hp grid lg:grid-cols-2 gap-14 lg:gap-20 items-center">
      <div>
        <p className="eyebrow">Área de atendimento</p>
        <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl text-navy-900 mt-5">
          Onde atendemos
        </h2>
        <Divider className="justify-start my-8 [&::before]:hidden" />
        <p className="text-navy-400">
          São Paulo capital e o Grande ABC são a praça de origem do grupo, com
          <strong className="text-navy-900 font-normal"> atendimento direto</strong>.
        </p>
        <p className="text-navy-400 mt-5">
          Em outras regiões do Brasil, a HP atua por uma rede de fisioterapeutas
          parceiros, selecionados e alinhados ao padrão do grupo. A disponibilidade
          depende da cidade: confirmamos antes de qualquer agendamento.
        </p>

        <BrazilMap className="mt-10" />

        <button onClick={startAtendimento} className="btn-primary mt-10">
          Consultar disponibilidade na minha cidade
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <div className="border border-border bg-background p-6 sm:p-10">
        <p className="text-[12px] uppercase tracking-[0.24em] text-navy-400">
          Regiões
        </p>
        <ul className="mt-6 divide-y divide-border">
          {regioes.map((r) => (
            <li
              key={r.nome}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4 py-4"
            >
              <span className="flex items-center gap-3 sm:gap-4">
                <span className="h-px w-4 sm:w-6 bg-border shrink-0" />
                <span className="h-[5px] w-[5px] rounded-full bg-accent shrink-0" />
                <span className="text-navy-900">{r.nome}</span>
              </span>
              <span className="pl-7 sm:pl-0 text-[11px] uppercase tracking-[0.14em] text-accent sm:whitespace-nowrap">
                {r.tag}
              </span>
            </li>
          ))}
        </ul>

        <p className="text-[13px] text-navy-400 mt-6">
          Não encontrou a sua cidade? Informe qual é e confirmamos se há um
          profissional disponível na região.
        </p>
      </div>
    </div>
  </section>
  );
};

export default Coverage;
