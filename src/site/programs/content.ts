// Os três programas da HP Performance. Texto sem promessa de resultado e sem equipamentos: o que é adequado a cada pessoa
// é definido pelo fisioterapeuta depois da avaliação. Revisar com a responsável clínica antes de mudar o sentido.
// MÍDIA: vídeos de banco já usados no site; trocar por imagens próprias da HP quando existirem.
import type { Program } from "../data";

export interface ProgramInfo {
  id: Program; name: string; moment: string; lead: string; who: string; includes: string[]; note: string; steps: string[]; video: string; alt: string;
}

export const PROGRAMS: ProgramInfo[] = [
  {
    id: "reabilitacao", name: "Reabilitação", moment: "Quero voltar a me movimentar",
    lead: "Retome seus movimentos com acompanhamento profissional.",
    who: "Para quem sente dor, passou por uma lesão ou está voltando ao esporte.",
    includes: ["Avaliação clínica", "Plano individualizado", "Reabilitação progressiva e retorno por etapas", "Reavaliações conforme a necessidade clínica"],
    note: "A quantidade e a frequência das sessões são definidas pelo fisioterapeuta após a avaliação.",
    steps: ["Na avaliação, você conta o que está acontecendo e o que quer voltar a fazer.", "O fisioterapeuta define o plano com você.", "As sessões acompanham a sua resposta, com ajustes no caminho.", "A reavaliação orienta o retorno por etapas."],
    video: "heart-academy", alt: "Exercício orientado em aparelho, com acompanhamento",
  },
  {
    id: "performance", name: "Performance", moment: "Quero preparar o corpo para o meu esporte",
    lead: "Prepare o corpo para acompanhar seu esporte.",
    who: "Para quem treina ou compete e quer um trabalho alinhado à modalidade, à rotina de treino e aos objetivos.",
    includes: ["Avaliação funcional", "Mobilidade", "Força e capacidade funcional", "Acompanhamento junto à rotina de treino"],
    note: "O trabalho é individual, não substitui o treino técnico e não garante resultado.",
    steps: ["A equipe entende a modalidade, o calendário e o seu objetivo.", "A avaliação mostra como você se movimenta hoje.", "O trabalho de mobilidade e força é montado para caber na sua rotina.", "As reavaliações orientam os ajustes ao longo da temporada."],
    video: "perf-saque", alt: "Tenista se preparando para o saque",
  },
  {
    id: "recovery", name: "Recovery", moment: "Quero me recuperar entre treinos",
    lead: "Cuide da recuperação entre treinos e competições.",
    who: "Para quem tem uma rotina puxada de treino ou torneio e quer cuidar do intervalo.",
    includes: ["Cuidado no pós-treino", "Preparação antes de competições", "Recuperação muscular"],
    note: "O profissional define o que é adequado após a avaliação. Os recursos dependem da disponibilidade no local de atendimento.",
    steps: ["Você conta a sua rotina de treinos e competições.", "A avaliação indica o que faz sentido para você.", "Fica combinado quando e como cuidar da recuperação.", "O plano muda conforme a temporada."],
    video: "academy-maos", alt: "Mãos de fisioterapeuta em atendimento",
  },
];

export const programName = (id?: string) => PROGRAMS.find((p) => p.id === id)?.name;
