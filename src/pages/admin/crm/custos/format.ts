// HP Chat · Central de Custos (02.6.1) — funções PURAS de apresentação (sem rede, sem React): dinheiro em "micros", níveis de dado, períodos, estados do orçamento e aviso do compositor.
// Regra de honestidade: custo ausente é "desconhecido", nunca R$ 0,00; só o que a Meta classificou vira "classificado"; "conciliado" e "faturado" ficam indisponíveis até a 02.7.

export const MICROS = 1_000_000;

const nf = (currency: string, min: number, max: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency, minimumFractionDigits: min, maximumFractionDigits: max });

/** Valor de painel (2 casas). Nulo/indefinido = "desconhecido" (nunca zero). */
export function fmtMoney(micros: number | null | undefined, currency = "BRL"): string {
  if (micros === null || micros === undefined || Number.isNaN(micros)) return "desconhecido";
  return nf(currency, 2, 2).format(micros / MICROS);
}
/** Tarifa por mensagem: de 2 a 4 casas (R$ 0,035 · R$ 0,3217). */
export function fmtRate(micros: number | null | undefined, currency = "BRL"): string {
  if (micros === null || micros === undefined || Number.isNaN(micros)) return "—";
  return nf(currency, 2, 4).format(micros / MICROS);
}
export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? "—" : new Intl.NumberFormat("pt-BR").format(n));
export const fmtPct = (p: number | null | undefined, digits = 0) => (p === null || p === undefined || Number.isNaN(p) ? "—" : `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(p)}%`);

/** "2026-12-18" → "18/12" (ou "18/12/2026"). Só texto: sem fuso do navegador. */
export function fmtDay(iso: string, withYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); if (!m) return iso;
  return withYear ? `${m[3]}/${m[2]}/${m[1]}` : `${m[3]}/${m[2]}`;
}

export const CATEGORY_LABEL: Record<string, string> = {
  marketing: "Marketing", marketing_lite: "Marketing (lite)", utility: "Utilidade", authentication: "Autenticação", authentication_international: "Autenticação internacional",
  service: "Serviço (resposta ao contato)", desconhecida: "Categoria não informada",
};
export const categoryLabel = (c: string | null | undefined) => CATEGORY_LABEL[c ?? "desconhecida"] ?? c ?? "Categoria não informada";

export type Level = "estimado" | "classificado" | "conciliado" | "faturado";
export const LEVEL_INFO: Record<Level, { label: string; short: string; help: string }> = {
  estimado: { label: "Estimado", short: "Estimado", help: "Calculado no envio com a tarifa oficial vigente. Ainda não confirmado pela Meta." },
  classificado: { label: "Classificado pela Meta", short: "Classificado", help: "A Meta informou a categoria e o tipo da mensagem no aviso de status; o valor é a tarifa oficial × essa categoria." },
  conciliado: { label: "Conciliado", short: "Conciliado", help: "Conferido com a análise de preços da Meta. Disponível na Sprint 02.7." },
  faturado: { label: "Faturado", short: "Faturado", help: "Igual à fatura da Meta. Disponível na Sprint 02.7." },
};

// ---------------------------------------------------------------- períodos (sempre em datas ISO de America/Sao_Paulo, a partir do "hoje" que o servidor informa)
export type Preset = "hoje" | "7d" | "30d" | "mes" | "mes_anterior";
export const PRESET_LABEL: Record<Preset, string> = { hoje: "Hoje", "7d": "Últimos 7 dias", "30d": "Últimos 30 dias", mes: "Este mês", mes_anterior: "Mês anterior" };
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
export function periodFor(preset: Preset, today: string): { from: string; to: string } {
  const t = parse(today); const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
  switch (preset) {
    case "hoje": return { from: today, to: today };
    case "7d": return { from: addDays(today, -6), to: today };
    case "30d": return { from: addDays(today, -29), to: today };
    case "mes": return { from: toIso(first), to: today };
    case "mes_anterior": { const prev = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1)); return { from: toIso(prev), to: addDays(toIso(first), -1) }; }
  }
}
/** "Hoje" no fuso operacional do HP (America/Sao_Paulo), independente do fuso do computador. */
export const todaySP = (now: Date = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);

// ---------------------------------------------------------------- comparações
export interface Delta { dir: "up" | "down" | "flat"; text: string }
/** Variação em relação a uma base. Sem base (zero ou ausente) não há percentual: devolve null em vez de inventar. */
export function deltaPct(cur: number, base: number | null | undefined): Delta | null {
  if (base === null || base === undefined || base <= 0) return null;
  const p = ((cur - base) / base) * 100; if (Math.abs(p) < 0.5) return { dir: "flat", text: "igual" };
  return { dir: p > 0 ? "up" : "down", text: `${fmtPct(Math.abs(p), Math.abs(p) < 10 ? 1 : 0)} ${p > 0 ? "a mais" : "a menos"}` };
}

// ---------------------------------------------------------------- orçamento
export const BUDGET_STEPS = [50, 75, 90, 100] as const;
export type BudgetTone = "ok" | "attention" | "warning" | "danger";
export function budgetState(percent: number | null | undefined): { tone: BudgetTone; label: string; next: number | null } {
  const p = percent ?? 0;
  const next = BUDGET_STEPS.find((s) => p < s) ?? null;
  if (p >= 100) return { tone: "danger", label: "Orçamento ultrapassado (só aviso: nada é interrompido)", next };
  if (p >= 90) return { tone: "danger", label: "Acima de 90 %", next };
  if (p >= 75) return { tone: "warning", label: "Acima de 75 %", next };
  if (p >= 50) return { tone: "attention", label: "Acima de 50 %", next };
  return { tone: "ok", label: "Dentro do orçamento", next };
}

export interface Projection { days_used: number; expected: number | null; low?: number; high?: number }
export function projectionText(p: Projection | null | undefined, currency = "BRL"): { main: string; range: string | null; note: string } {
  if (!p) return { main: "Sem dados ainda", range: null, note: "A projeção aparece depois de 7 dias com mensagens enviadas." };
  if (p.expected === null || p.expected === undefined) return { main: "Em formação", range: null, note: `Há ${p.days_used} de 7 dias de dados necessários para projetar o mês.` };
  return { main: fmtMoney(p.expected, currency), range: p.low !== undefined && p.high !== undefined ? `entre ${fmtMoney(p.low, currency)} e ${fmtMoney(p.high, currency)}` : null, note: `Média dos últimos ${p.days_used} dias aplicada aos dias que faltam; é uma estimativa, não um compromisso.` };
}

export const freeTierText = (used: number, limit: number) => (limit <= 0 ? "sem franquia" : `${fmtInt(used)} de ${fmtInt(limit)} usadas · ${fmtInt(Math.max(limit - used, 0))} restantes`);

// ---------------------------------------------------------------- aviso do compositor (estimativa antes de enviar)
export interface Preview { ok?: boolean; charge?: "free" | "charged" | "unknown"; category?: string; micros?: number; currency?: string; reason?: string; free_tier?: { used: number; limit: number } | null; level?: string }
export function noticeFor(p: Preview | null | undefined): { tone: "free" | "charged" | "unknown"; text: string } | null {
  if (!p || p.ok === false || !p.charge) return null;
  if (p.charge === "free") return { tone: "free", text: p.free_tier ? `Sem custo · franquia mensal ${fmtInt(p.free_tier.used)}/${fmtInt(p.free_tier.limit)}` : "Sem custo" };
  if (p.charge === "charged") return { tone: "charged", text: `Custo estimado ${fmtRate(p.micros ?? null, p.currency ?? "BRL")} · ${categoryLabel(p.category)}` };
  const why = p.reason === "mercado" ? "país do destino sem tarifa cadastrada" : p.reason === "tarifa" ? "tarifa não cadastrada" : "categoria não identificada";
  return { tone: "unknown", text: `Custo desconhecido (${why})` };
}
