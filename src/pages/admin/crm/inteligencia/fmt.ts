// Central de Inteligência Comercial — funções PURAS de apresentação. Regra: valor ausente nunca vira zero; o estado do indicador explica o motivo.
import { fmtMoney, fmtPct as fmtPctBase } from "../custos/format";
import type { Kpi, KState } from "./api";

export { fmtMoney };
export const nfInt = new Intl.NumberFormat("pt-BR");
export const fmtNum = (n: number | null | undefined, d = 0) => (n === null || n === undefined ? "—" : new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n));

/** Texto do valor de um indicador pela unidade; sem valor mostra o motivo curto (nunca "0"). */
export function kpiText(k: Kpi | undefined, currency = "BRL"): string {
  if (!k) return "—";
  if (k.value === null) return STATE_SHORT[k.state] ?? "sem dados";
  switch (k.unit) {
    case "n": return nfInt.format(k.value);
    case "micros": return fmtMoney(k.value, currency);
    case "x": return `${fmtNum(k.value, 2)}×`;
    case "razão": return fmtPctBase(k.value * 100, 1);
    case "horas": return k.value < 1 ? `${fmtNum(k.value * 60)} min` : `${fmtNum(k.value, 1)} h`;
    case "dias": return `${fmtNum(k.value, 1)} dias`;
    case "meses": return `${fmtNum(k.value, 1)} meses`;
  }
}
export const STATE_SHORT: Record<KState, string> = {
  ok: "", amostra_pequena: "amostra pequena", sem_dados: "sem dados", nao_configurado: "não configurado", nao_aplicavel_ao_filtro: "não se aplica ao filtro", incompleto: "incompleto", dados_insuficientes: "dados insuficientes", sem_origem_paga: "sem origem paga",
};
export const STATE_HELP: Record<KState, string> = {
  ok: "", amostra_pequena: "Poucos casos para tirar conclusão: o valor aparece, mas pode variar muito.", sem_dados: "Ainda não há registros no período para calcular este indicador.",
  nao_configurado: "Falta uma configuração para este indicador.", nao_aplicavel_ao_filtro: "A verba de mídia não é dividida por este filtro; nada foi rateado.", incompleto: "Só será exibido quando todos os custos estiverem monitorados.", dados_insuficientes: "Ainda não há base mínima de dados.",
  sem_origem_paga: "Sem lead ou venda de origem paga identificada no período.",
};
/** Texto "Como é calculado" completo para o balão do cartão. */
export const kpiBasis = (k: Kpi | undefined) => (k ? `${k.formula}. Fonte: ${k.source}. Base: ${k.basis === "coorte" ? "coorte (leads criados no período)" : "evento (ocorrido no período)"}.${k.n !== null && k.n !== undefined ? ` Amostra: ${nfInt.format(k.n)}.` : ""}${k.note ? ` ${k.note}` : ""}` : undefined);
export const kpiCaveat = (k: Kpi | undefined) => (k && k.value !== null && k.state === "amostra_pequena" ? `Amostra pequena (${k.n} de ${k.min_sample} mínimos)` : k && k.value === null ? STATE_HELP[k.state] : undefined);

export const fmtDate = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso)) : "—");
export const fmtDateTime = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "—");

export const MODEL_LABEL: Record<string, string> = { last_paid_touch: "Último toque pago", first_paid_touch: "Primeiro toque pago", first_touch: "Primeiro toque conhecido", last_touch: "Último toque conhecido" };
export const LEVEL_LABEL = { account: "Conta de anúncios", campaign: "Campanha", adset: "Conjunto", ad: "Anúncio", creative: "Criativo" } as const;
export const CLASS_LABEL: Record<string, string> = { aquisicao: "Aquisição", reativacao: "Reativação", remarketing: "Remarketing", renovacao: "Renovação", venda_adicional: "Venda adicional" };
export const KIND_LABEL: Record<string, string> = {
  lead: "Leads", conversation: "Leads com conversa", qualified: "Leads qualificados", scheduled: "Leads com agendamento", attended: "Leads que compareceram", won: "Contratos fechados", lost: "Oportunidades perdidas", paid_lead: "Leads de origem paga", sale: "Vendas confirmadas",
};

/** Variação percentual simples entre o período atual e o anterior; sem base não há percentual. */
export function delta(cur: number | null | undefined, prev: number | null | undefined, lowerIsBetter = false): { dir: "up" | "down" | "flat"; text: string; good?: boolean } | null {
  if (cur === null || cur === undefined || prev === null || prev === undefined || prev <= 0) return null;
  const p = ((cur - prev) / prev) * 100; if (Math.abs(p) < 0.5) return { dir: "flat", text: "igual ao período anterior" };
  const up = p > 0; return { dir: up ? "up" : "down", text: `${fmtNum(Math.abs(p), Math.abs(p) < 10 ? 1 : 0)}% ${up ? "a mais" : "a menos"} que o período anterior`, good: lowerIsBetter ? !up : up };
}
export const isoAdd = (iso: string, n: number) => { const [y, m, d] = iso.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d)); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const daysIn = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;
/** Período imediatamente anterior, com o mesmo número de dias. */
export const prevPeriod = (from: string, to: string) => { const n = daysIn(from, to); return { from: isoAdd(from, -n), to: isoAdd(from, -1) }; };
/** Valor em centavos (receita) → texto; nulo = "sem dados". */
export const fmtCents = (c: number | null | undefined) => (c === null || c === undefined ? "sem dados" : fmtMoney(c * 10_000));
