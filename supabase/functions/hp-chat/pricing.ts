// Leitura do que a Meta informa sobre custo (pricing_analytics). SOMENTE LEITURA. Funções puras (sem rede, sem banco): fáceis de testar.
// Fatos conferidos na documentação oficial em 18/12/2026: o custo vem na moeda da conta e a consulta aceita até 1 ano de histórico.
// NÃO confirmados na documentação lida (ficam como dependência): a permissão exata exigida do token e o fuso usado para fechar o dia.
// Por isso o início de cada dia é enviado à meia-noite de America/Sao_Paulo (03:00 UTC), igual ao horário operacional do Hub.

export interface PricingRow { start: string; end: string; country: string | null; category: string | null; type: string | null; tier: string | null; phone: string | null; volume: number; cost_micros: number | null }

export const DAY_MS = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-12-18" → segundos Unix de 00:00 em America/Sao_Paulo (UTC-3, sem horário de verão). Nulo se a data não existe. */
export function dayStartUnix(iso: string): number | null {
  if (!ISO.test(iso)) return null;
  const t = Date.parse(`${iso}T03:00:00Z`); if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10) === iso ? t / 1000 : null;          // recusa 2026-02-31 e afins
}
export const unixToIso = (s: number) => new Date(s * 1000).toISOString();
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS);

/** Quebra o período em janelas de até `size` dias (consultas menores = respostas menores e menos risco de limite de taxa). */
export function chunkPeriod(from: string, to: string, size = 31): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = []; let cur = from;
  while (cur <= to) { const end = addDays(cur, size - 1); const e = end < to ? end : to; out.push({ from: cur, to: e }); cur = addDays(e, 1); }
  return out;
}

/** Valor da Meta (número ou texto decimal) → micros inteiros, sem acumular erro de ponto flutuante. Inválido/negativo → nulo (nunca zero por omissão). */
export function toMicros(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 1e9) return null;
  return Math.round(Number(n.toFixed(9)) * 1_000_000);
}

const word = (v: unknown, max = 40): string | null => { const s = String(v ?? "").trim(); return s && s.length <= max && /^[A-Za-z0-9_:.-]+$/.test(s) ? s : null; };

/** Converte os pontos da resposta da Meta, soma os que caem na mesma chave e devolve linhas prontas para gravar. Ignora o que não tem período válido. */
export function normalizeDataPoints(points: unknown, wantCost = true): PricingRow[] {
  const acc = new Map<string, PricingRow>();
  for (const p of Array.isArray(points) ? points : []) {
    const s = Number((p as any)?.start), e = Number((p as any)?.end); if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || s < 0) continue;
    const country = word((p as any).country, 2); const phoneRaw = String((p as any).phone_number ?? (p as any).phone ?? "").replace(/[^0-9+]/g, "");
    const row: PricingRow = { start: unixToIso(s), end: unixToIso(e), country: country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null,
      category: word((p as any).pricing_category)?.toLowerCase().replace(/-/g, "_") ?? null, type: word((p as any).pricing_type)?.toLowerCase() ?? null, tier: word((p as any).tier),
      phone: /^[0-9+]{5,20}$/.test(phoneRaw) ? phoneRaw : null, volume: Math.max(0, Math.trunc(Number((p as any).volume) || 0)), cost_micros: wantCost ? toMicros((p as any).cost) : null };
    const k = [row.start, row.country, row.category, row.type, row.tier, row.phone].join("|"); const prev = acc.get(k);
    if (!prev) acc.set(k, row);
    else { prev.volume += row.volume; prev.cost_micros = prev.cost_micros == null || row.cost_micros == null ? null : prev.cost_micros + row.cost_micros; }   // custo ausente em qualquer parte → desconhecido
  }
  return [...acc.values()];
}

/** Códigos de limite de taxa da Meta (o mesmo conjunto já usado nos envios, mais os de análises da conta). */
export const RATE_LIMIT_CODES = new Set(["4", "17", "32", "613", "80004", "80007", "80008", "130429", "131056", "limite"]);
export const retryDelay = (attempt: number) => Math.min(8000, 1000 * 2 ** attempt);        // 1 s, 2 s, 4 s… (teto de 8 s)

/** Campo da consulta, no formato da documentação: pricing_analytics.start(…).end(…).granularity(…).dimensions([…]).metric_types([…]) */
export function analyticsField(startUnix: number, endUnix: number, granularity: string): string {
  return `pricing_analytics.start(${startUnix}).end(${endUnix}).granularity(${granularity}).dimensions(["COUNTRY","PRICING_CATEGORY","PRICING_TYPE","TIER"]).metric_types(["COST","VOLUME"])`;
}
