/** PRÉVIA VISUAL da HP Group Academy — dados FICTÍCIOS e isolados (nada vem do banco, nada é gravado no banco, nenhum acesso ou cobrança é criado).
 *  Só existe fora de produção (ver rotas em App.tsx). As capas usam fotos que a HP já publica no próprio site; nomes de cursos, aulas e andamento são exemplos. */
import fisio from "@/assets/hero-fisioterapia.jpg";
import atendimento from "@/assets/hero-atendimento.jpg";
import homecare from "@/assets/hero-home-care.jpg";
import manual from "@/assets/terapia-manual.jpg";
import idoso from "@/assets/reabilitacao-idoso.jpg";
import hugo from "@/assets/ebook-capa-hp.jpg";   // foto real do Hugo (a mesma da apresentação)

export type Area = "clinica" | "gestao";
export type Estado = "andamento" | "disponivel" | "concluido" | "nao-incluido" | "encerrado" | "em-breve";
export interface Aula { id: string; titulo: string; minutos: number; tipo: "video" | "leitura"; resumo: string }
export interface Modulo { titulo: string; aulas: Aula[] }
export interface Curso { slug: string; area: Area; titulo: string; chamada: string; objetivo: string; categoria: string; foto: string; foco: string; tom: "azul" | "petroleo" | "noite" | "indigo" | "ambar"; estado: Estado; modulos: Modulo[]; materiais: string[] }

const a = (id: string, titulo: string, minutos: number, tipo: Aula["tipo"] = "video", resumo = "Resumo de exemplo: o que a aula cobre e o que aplicar no próximo atendimento."): Aula => ({ id, titulo, minutos, tipo, resumo });

export const CURSOS: Curso[] = [
  { slug: "raciocinio-clinico", area: "clinica", titulo: "Raciocínio Clínico na Prática", chamada: "Da queixa ao plano: decida com critério.", objetivo: "Organizar a avaliação, levantar hipóteses e escolher condutas com clareza do que está sendo medido.", categoria: "Avaliação", foto: fisio, foco: "60% 30%", tom: "azul", estado: "andamento",
    modulos: [{ titulo: "Avaliação que orienta a conduta", aulas: [a("rc1", "O que a anamnese precisa responder", 14), a("rc2", "Hipóteses e testes que mudam decisão", 22), a("rc3", "Roteiro de avaliação", 6, "leitura")] }, { titulo: "Plano e acompanhamento", aulas: [a("rc4", "Metas funcionais mensuráveis", 18), a("rc5", "Quando reavaliar", 12), a("rc6", "Discussão de caso de exemplo", 26)] }],
    materiais: ["Roteiro de avaliação (exemplo)", "Modelo de metas funcionais (exemplo)"] },
  { slug: "atendimento-domiciliar", area: "clinica", titulo: "Atendimento Domiciliar", chamada: "Segurança e método na casa do paciente.", objetivo: "Preparar a visita, adaptar a conduta ao ambiente e registrar o que importa.", categoria: "Prática", foto: homecare, foco: "50% 20%", tom: "petroleo", estado: "disponivel",
    modulos: [{ titulo: "Antes da visita", aulas: [a("ad1", "Triagem e segurança", 16), a("ad2", "O que levar", 9)] }, { titulo: "Na casa do paciente", aulas: [a("ad3", "Ambiente e adaptações", 21), a("ad4", "Família e cuidadores", 17)] }],
    materiais: ["Checklist da visita (exemplo)"] },
  { slug: "terapia-manual", area: "clinica", titulo: "Terapia Manual com Critério", chamada: "Técnica a serviço do objetivo funcional.", objetivo: "Escolher quando usar terapia manual e como combiná-la com exercício.", categoria: "Aperfeiçoamento", foto: manual, foco: "50% 50%", tom: "indigo", estado: "disponivel",
    modulos: [{ titulo: "Fundamentos", aulas: [a("tm1", "Indicações e cuidados", 19), a("tm2", "Integração com exercício", 23)] }], materiais: [] },
  { slug: "reabilitacao-do-idoso", area: "clinica", titulo: "Reabilitação do Idoso", chamada: "Autonomia como medida de progresso.", objetivo: "Planejar o cuidado a partir da função e do que a pessoa quer voltar a fazer.", categoria: "Aperfeiçoamento", foto: idoso, foco: "50% 40%", tom: "noite", estado: "concluido",
    modulos: [{ titulo: "Função em primeiro lugar", aulas: [a("ri1", "Avaliação funcional", 20), a("ri2", "Prevenção de quedas", 24)] }], materiais: ["Escalas utilizadas (exemplo)"] },
  { slug: "modelo-de-negocio", area: "gestao", titulo: "Sua Clínica no Papel", chamada: "Modelo de negócio antes do ponto comercial.", objetivo: "Desenhar proposta, público, serviços e a conta que precisa fechar.", categoria: "Planejamento", foto: hugo, foco: "72% 20%", tom: "azul", estado: "andamento",
    modulos: [{ titulo: "Proposta", aulas: [a("mn1", "Para quem e para quê", 15), a("mn2", "Serviços e posicionamento", 19)] }, { titulo: "Números", aulas: [a("mn3", "Custos fixos e variáveis", 22), a("mn4", "Ponto de equilíbrio", 18)] }], materiais: ["Planilha de custos (exemplo)"] },
  { slug: "precificacao", area: "gestao", titulo: "Preço e Finanças", chamada: "Cobrar com base no custo e no valor.", objetivo: "Formar preço, organizar o caixa e acompanhar indicadores simples.", categoria: "Finanças", foto: atendimento, foco: "50% 30%", tom: "ambar", estado: "disponivel",
    modulos: [{ titulo: "Preço", aulas: [a("pr1", "Hora clínica de verdade", 17), a("pr2", "Pacotes sem armadilha", 16)] }], materiais: ["Calculadora de preço (exemplo)"] },
  { slug: "captacao-e-relacionamento", area: "gestao", titulo: "Captação e Relacionamento", chamada: "CRM, comunicação e experiência do paciente.", objetivo: "Montar um processo comercial ético e acompanhável.", categoria: "Comercial", foto: homecare, foco: "70% 60%", tom: "petroleo", estado: "disponivel",
    modulos: [{ titulo: "Processo", aulas: [a("cr1", "Do primeiro contato à avaliação", 20)] }], materiais: [] },
  { slug: "equipe-e-processos", area: "gestao", titulo: "Equipe e Processos", chamada: "Rotinas que não dependem de memória.", objetivo: "Padronizar o essencial antes de contratar.", categoria: "Operação", foto: fisio, foco: "20% 50%", tom: "noite", estado: "em-breve", modulos: [], materiais: [] },
];

export const porSlug = (s?: string) => CURSOS.find((c) => c.slug === s);
export const aulasDe = (c: Curso) => c.modulos.flatMap((m) => m.aulas);
export const minutos = (c: Curso) => aulasDe(c).reduce((t, x) => t + x.minutos, 0);
export const duracao = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${m} min`);

/* ---------- andamento DEMONSTRATIVO: fica só no navegador, para mostrar a retomada ---------- */
const KEY = "hp-previa-academy";
export interface Andamento { concluidas: string[]; posicao: Record<string, number>; ultima: Record<string, string>; tarefas: Record<string, boolean> }
const inicial: Andamento = { concluidas: ["rc1", "mn1", "ri1", "ri2"], posicao: { rc2: 41, mn2: 18 }, ultima: { "raciocinio-clinico": "rc2", "modelo-de-negocio": "mn2" }, tarefas: { "pl-0": true } };
export const lerAndamento = (): Andamento => { try { const v = localStorage.getItem(KEY); return v ? { ...inicial, ...(JSON.parse(v) as Andamento) } : inicial; } catch { return inicial; } };
export const gravarAndamento = (a: Andamento) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* sem storage */ } };
export const progresso = (c: Curso, a: Andamento) => { const t = aulasDe(c); return t.length ? Math.round((t.filter((x) => a.concluidas.includes(x.id)).length / t.length) * 100) : 0; };
export const aulaAtual = (c: Curso, a: Andamento) => aulasDe(c).find((x) => x.id === a.ultima[c.slug]) ?? aulasDe(c).find((x) => !a.concluidas.includes(x.id)) ?? aulasDe(c)[0];

export const ETAPAS: { id: string; nome: string; objetivo: string; aulas: string[]; materiais: string[]; tarefas: string[] }[] = [
  { id: "pl", nome: "Planejamento", objetivo: "Definir o que a clínica oferece e para quem.", aulas: ["modelo-de-negocio"], materiais: ["Canvas da clínica (exemplo)"], tarefas: ["Escrever a proposta em uma página", "Listar os serviços iniciais", "Definir o público principal"] },
  { id: "po", nome: "Posicionamento", objetivo: "Explicar com clareza por que escolher você.", aulas: ["modelo-de-negocio"], materiais: [], tarefas: ["Descrever o diferencial", "Revisar a comunicação"] },
  { id: "fi", nome: "Finanças e preço", objetivo: "Saber quanto custa operar e quanto cobrar.", aulas: ["precificacao"], materiais: ["Planilha de custos (exemplo)"], tarefas: ["Levantar custos fixos", "Calcular a hora clínica", "Definir pacotes"] },
  { id: "ca", nome: "Captação", objetivo: "Ter um processo de contato e acompanhamento.", aulas: ["captacao-e-relacionamento"], materiais: [], tarefas: ["Desenhar o funil", "Definir mensagens padrão"] },
  { id: "op", nome: "Processos e operação", objetivo: "Padronizar rotinas e preparar a abertura.", aulas: ["equipe-e-processos"], materiais: [], tarefas: ["Mapear a rotina da semana", "Listar o que precisa de responsável"] },
];
