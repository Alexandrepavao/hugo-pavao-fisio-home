// Pacote misto da oferta HEART: a pessoa distribui as sessões entre três tipos de atendimento.
// É uma preferência inicial, sujeita à avaliação e validação do fisioterapeuta; nunca dado de saúde, prescrição ou garantia.
// Os textos de cada tipo vieram da equipe HP (não acrescente técnica, equipamento ou resultado que não esteja aqui).
export type ProtocolId = "performance" | "recovery" | "reabilitacao";
export type Mix = Record<ProtocolId, number>;

export interface Protocol { id: ProtocolId; name: string; short: string; title: string; text: string }
/** Ordem fixa em toda a página, no banco e no CRM: Performance, Recovery, Preventive. `reabilitacao` é a chave técnica de HP Preventive (antiga Reabilitação). */
export const PROTOCOLS: Protocol[] = [
  { id: "performance", name: "HP Performance", short: "Performance", title: "Preparação pré-treino e pré-jogo",
    text: "Ativação muscular, estimulação neuromotora, exercícios proprioceptivos, mobilidade articular e treinamento sensório-motor. O objetivo é preparar o atleta para as exigências físicas do tênis, favorecendo estabilidade, coordenação e controle dos movimentos." },
  { id: "recovery", name: "HP Recovery", short: "Recovery", title: "Recuperação muscular pós-jogo",
    text: "Técnicas de massagem esportiva, liberação miofascial, compressão pneumática e crioterapia, conforme avaliação individual. O objetivo é aliviar a sensação de fadiga, reduzir o desconforto muscular e favorecer a recuperação entre partidas." },
  { id: "reabilitacao", name: "HP Preventive", short: "Preventive", title: "Fisioterapia preventiva",
    text: "Avaliação funcional e biomecânica para identificar desequilíbrios musculares, assimetrias de força, limitações de mobilidade e compensações de movimento. Intervenções direcionadas à redução dos fatores de risco de lesões e à longevidade esportiva." },
];

export const PACKAGE_NAME = "HP Full Performance Experience";

export const mixTotal = (m: Mix) => PROTOCOLS.reduce((n, p) => n + m[p.id], 0);
/** Sugestão de partida: 3 Performance + 5 Recovery + 2 Preventive. Para outro total, tudo começa em Performance. */
export const defaultMix = (sessions: number): Mix => (sessions === 10 ? { performance: 3, recovery: 5, reabilitacao: 2 } : { performance: sessions, recovery: 0, reabilitacao: 0 });
/** "3 Performance + 5 Recovery + 2 Preventive" (tipos com zero sessões não aparecem). */
export const mixText = (m: Mix) => PROTOCOLS.filter((p) => m[p.id] > 0).map((p) => `${m[p.id]} ${p.short}`).join(" + ");
