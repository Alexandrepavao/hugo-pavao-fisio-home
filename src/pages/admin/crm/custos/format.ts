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
  conciliado: { label: "Conciliado", short: "Conciliado", help: "Total do último mês conferido com a análise de preços da Meta (dados oficiais). Detalhe e divergências na Conciliação." },
  faturado: { label: "Faturado", short: "Faturado", help: "Valor líquido da última fatura da Meta importada (mês de competência). Nada é pago por aqui." },
};

// ---------------------------------------------------------------- períodos (sempre em datas ISO de America/Sao_Paulo, a partir do "hoje" que o servidor informa)
export type Preset = "hoje" | "ontem" | "7d" | "30d" | "mes" | "mes_anterior";
export const PRESET_LABEL: Record<Preset, string> = { hoje: "Hoje", ontem: "Ontem", "7d": "Últimos 7 dias", "30d": "Últimos 30 dias", mes: "Este mês", mes_anterior: "Mês anterior" };
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
export function periodFor(preset: Preset, today: string): { from: string; to: string } {
  const t = parse(today); const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
  switch (preset) {
    case "hoje": return { from: today, to: today };
    case "ontem": return { from: addDays(today, -1), to: addDays(today, -1) };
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

// ---------------------------------------------------------------- 02.6.2: rótulos do extrato e exportação
export const WEEKDAY_LABEL = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
export const CHARGE_LABEL: Record<string, string> = { gratuita: "Gratuita", tarifada: "Tarifada", desconhecida: "Custo desconhecido", nao_cobrada: "Não cobrada" };
export const STATUS_LABEL: Record<string, string> = { queued: "Na fila", sending: "Enviando", accepted: "Aceita", sent: "Enviada", delivered: "Entregue", read: "Lida", failed: "Falhou", received: "Recebida" };
export const RECON_LABEL: Record<string, string> = { nao_conciliado: "Não conciliado", aguardando_dados: "Aguardando dados", conferido: "Conferido com analytics", aguardando_fatura: "Aguardando fatura", conciliado: "Conciliado", parcial: "Parcialmente conciliado", divergente: "Divergente", em_revisao: "Em revisão" };
export const CHARGE_FILTERS: [string, string][] = [["free", "Gratuitas"], ["charged", "Tarifadas"], ["unknown", "Custo desconhecido"], ["not_charged", "Não cobradas"]];
export const STATUS_FILTERS: [string, string][] = [["sent", "Enviada"], ["delivered", "Entregue"], ["read", "Lida"], ["failed", "Falhou"]];
export const CATEGORY_FILTERS: [string, string][] = [["marketing", "Marketing"], ["utility", "Utilidade"], ["authentication", "Autenticação"], ["authentication_international", "Autenticação internacional"], ["service", "Serviço"], ["marketing_lite", "Marketing (lite)"], ["desconhecida", "Categoria não informada"]];

/** Dinheiro em micros → texto decimal exato ("0,035000"), só com inteiros: nenhum ponto flutuante entra no arquivo exportado. */
export function microsToDecimal(micros: number | null | undefined): string {
  if (micros === null || micros === undefined || Number.isNaN(micros)) return "";
  const neg = micros < 0; const a = Math.abs(Math.round(micros)); const int = Math.floor(a / MICROS); const frac = String(a % MICROS).padStart(6, "0");
  return `${neg ? "-" : ""}${int},${frac}`;
}
/** Célula de CSV: aspas duplicadas, e fórmulas (= + - @) neutralizadas para não executarem no Excel. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export interface StatementRow {
  id: string; at: string; wamid: string; contact: string | null; conversation_id: string | null; attendant: string; unit: string | null; category: string; category_source: string; charge: string; free_reason: string | null;
  status: string; level: string; market: string | null; rate_micros: number | null; rate_valid_from: string | null; rate_source: string | null; rate_source_kind: string | null;
  amount_micros: number | null; currency: string; billing_currency: string; info_source: string; reconciliation: string;
}
/** Extrato em CSV (separador ";", UTF-8 com BOM para o Excel brasileiro). Sem texto de mensagem e sem telefone completo. */
export function statementCsv(rows: StatementRow[]): string {
  const head = ["Data e hora (America/Sao_Paulo)", "ID da mensagem", "Contato", "Atendente", "Unidade", "Categoria", "Origem da categoria", "Tipo de cobrança", "Motivo da gratuidade", "Entrega", "Nível do dado", "Mercado", "Tarifa aplicada", "Moeda original", "Valor original", "Valor na moeda de cobrança", "Fonte da informação", "Conciliação"];
  const when = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "medium" }).format(new Date(iso));
  const lines = rows.map((r) => [when(r.at), r.wamid, r.contact, r.attendant, r.unit, categoryLabel(r.category), r.category_source === "meta" ? "informada pela Meta" : "estimada no envio", CHARGE_LABEL[r.charge] ?? r.charge, r.free_reason, STATUS_LABEL[r.status] ?? r.status,
    r.level, r.market, microsToDecimal(r.rate_micros), r.currency, r.amount_micros === null ? "desconhecido" : microsToDecimal(r.amount_micros), r.amount_micros === null ? "desconhecido" : (r.currency === r.billing_currency ? microsToDecimal(r.amount_micros) : "câmbio não aplicado"),
    r.info_source, RECON_LABEL[r.reconciliation] ?? r.reconciliation].map(csvCell).join(";"));
  return `\uFEFF${[head.map(csvCell).join(";"), ...lines].join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------- 02.6.3: rótulos dos avisos, risco e projeção inteligente
export const ALERT_LABEL: Record<number, string> = { 50: "acompanhamento", 75: "atenção", 90: "crítico", 100: "atingido" };
export const alertLabel = (t: number) => ALERT_LABEL[t] ?? `${t}%`;
export const RISK_LABEL: Record<string, { label: string; tone: "success" | "info" | "warning" | "danger" }> = {
  baixo: { label: "Risco baixo", tone: "success" }, medio: { label: "Risco médio", tone: "warning" }, alto: { label: "Risco alto de estourar", tone: "danger" }, estourado: { label: "Orçamento já estourado", tone: "danger" },
};
export interface BudgetProjection {
  month: string; budget_micros: number | null; spent_micros: number; insufficient_history: boolean; history_days: number; days_left: number; days_elapsed?: number; message?: string;
  balance_micros: number | null; daily_balance_micros?: number | null; pace_recent_micros?: number; pace_month_micros?: number | null;
  projected_close_micros?: number; projected_close_month_pace_micros?: number | null; exhaustion_date?: string | null; exhausts_this_month?: boolean; risk?: "baixo" | "medio" | "alto" | "estourado";
  previous: { same_days_micros: number; month_micros: number; change_pct?: number | null };
}
/** Frase da data de esgotamento: nunca inventa data quando o ritmo não esgota o orçamento no mês. */
export function exhaustionText(p: BudgetProjection): string {
  if (p.insufficient_history) return "sem projeção (histórico insuficiente)";
  if (p.risk === "estourado") return "o orçamento do mês já foi consumido";
  if (!p.exhaustion_date) return p.budget_micros === null ? "sem orçamento cadastrado" : "não se esgota neste mês no ritmo atual";
  return `por volta de ${fmtDay(p.exhaustion_date, true)} no ritmo dos últimos 7 dias`;
}

/** ---------- 02.6.4 · rótulos dos dados oficiais da Meta */
export const META_STATUS: Record<string, { label: string; tone: "success" | "danger" | "warning" | "neutral" | "info" }> = {
  ok: { label: "dentro da tolerância", tone: "success" }, divergente: { label: "divergente", tone: "danger" }, sem_meta: { label: "Meta não informou", tone: "warning" },
  sem_interno: { label: "sem lançamento no HP", tone: "warning" }, sem_custo_meta: { label: "custo não informado pela Meta", tone: "neutral" },
};
export const META_CONNECTION: Record<string, { label: string; tone: "success" | "danger" | "warning" | "neutral" | "info" }> = {
  nunca_sincronizado: { label: "nunca sincronizado", tone: "neutral" }, ok: { label: "conectado", tone: "success" }, erro: { label: "erro na última leitura", tone: "danger" }, sincronizando: { label: "sincronizando", tone: "info" },
};
export const META_RUN: Record<string, { label: string; tone: "success" | "danger" | "warning" | "neutral" | "info" }> = {
  ok: { label: "concluída", tone: "success" }, parcial: { label: "parcial", tone: "warning" }, erro: { label: "erro", tone: "danger" }, em_andamento: { label: "em andamento", tone: "info" },
};
/** Diferença com sinal: "+R$ 0,03" / "−R$ 0,03"; vazia quando não dá para comparar (nunca zero inventado). */
export const signedMoney = (micros: number | null | undefined, currency = "BRL") => {
  if (micros === null || micros === undefined) return "—";
  const abs = Math.abs(micros); const txt = abs > 0 && abs < 10_000 ? fmtRate(abs, currency) : fmtMoney(abs, currency);       // abaixo de 1 centavo: 4 casas, para não aparecer “−R$ 0,00”
  return `${micros > 0 ? "+" : micros < 0 ? "−" : ""}${txt}`;
};
export const signedPct = (p: number | null | undefined) => (p === null || p === undefined ? "—" : `${p > 0 ? "+" : p < 0 ? "−" : ""}${fmtPct(Math.abs(p), 1)}`);
/** Hoje em America/Sao_Paulo (AAAA-MM-DD) e N dias antes. */
export const todayBr = (now = Date.now()) => new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
export const daysAgoBr = (n: number, now = Date.now()) => new Date(now - 3 * 3600_000 - n * 86_400_000).toISOString().slice(0, 10);

/** ---------- 02.7 · conciliação financeira */
type Tone = "success" | "danger" | "warning" | "neutral" | "info";
export const RECON_STATE: Record<string, { label: string; tone: Tone; hint: string }> = {
  aguardando_dados: { label: "Aguardando dados", tone: "neutral", hint: "Ainda não há mensagens, dados da Meta nem fatura neste mês." },
  estimado: { label: "Estimado", tone: "info", hint: "Só há a estimativa do HP." },
  classificado: { label: "Classificado pela Meta", tone: "info", hint: "Todas as mensagens já foram classificadas pelo aviso de status da Meta." },
  conferido_analytics: { label: "Conferido com analytics", tone: "info", hint: "A estimativa bate com os dados oficiais de preços da Meta, dentro da tolerância." },
  aguardando_fatura: { label: "Aguardando fatura", tone: "warning", hint: "O mês já terminou e ainda não há fatura importada." },
  conciliado: { label: "Conciliado", tone: "success", hint: "A fatura bate com o consumo, dentro da tolerância." },
  parcialmente_conciliado: { label: "Parcialmente conciliado", tone: "warning", hint: "A fatura cobre só parte do mês, ou ainda há diferença na parte coberta." },
  divergente: { label: "Divergente", tone: "danger", hint: "A diferença entre a fatura e o consumo passa da tolerância." },
  em_revisao: { label: "Em revisão", tone: "warning", hint: "Marcado para conferência manual." },
};
export const ADJ_KIND: Record<string, string> = { arredondamento: "Arredondamento", credito: "Crédito", imposto: "Imposto", cambio: "Câmbio", taxa_meta: "Taxa da Meta", outro: "Outro" };
export const PROPOSAL_STATE: Record<string, { label: string; tone: Tone }> = { rascunho: { label: "rascunho", tone: "neutral" }, aprovada: { label: "aprovada", tone: "info" }, devolvida: { label: "devolvida", tone: "warning" }, descartada: { label: "descartada", tone: "neutral" }, convertida: { label: "convertida em conta a pagar", tone: "success" } };
export const EVENT_LABEL: Record<string, string> = { aberta: "Mês aberto", fatura: "Fatura importada", ajuste: "Ajuste manual", status: "Situação recalculada", revisao: "Revisão", fechada: "Mês fechado", reaberta: "Mês reaberto", proposta: "Proposta de lançamento" };
/** "2026-11-01" → "nov/2026" */
export const fmtMonth = (iso: string) => { const [y, m] = iso.split("-"); return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][+m - 1]}/${y}`; };
export const centsToMicros = (c: number) => c * 10_000;
