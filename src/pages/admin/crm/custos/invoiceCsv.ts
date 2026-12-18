// Leitura de faturas da Meta a partir de um CSV simples (modelo do Hub). Só texto puro: nada é executado e nada vai para a rede aqui.
// PDF NÃO é lido automaticamente (não há leitura segura de layout): o documento é guardado e os campos são preenchidos à mão.

export interface InvoicePayload {
  account: string; number: string; period_from: string; period_to: string; issue_date?: string; due_date?: string; currency: string;
  original: number; taxes: number; credits: number; adjustments: number; total: number; fx_rate?: number; fx_source?: string; fx_date?: string; source: "csv";
}
export interface CsvRow { line: number; payload: InvoicePayload | null; errors: string[] }

export const CSV_MAX_ROWS = 200; export const CSV_MAX_BYTES = 1_000_000;
export const CSV_TEMPLATE = "conta;numero;periodo_inicio;periodo_fim;emissao;vencimento;moeda;valor;impostos;creditos;ajustes;total;cambio;fonte_cambio\r\nBA-0001;INV-0001;2026-11-01;2026-11-30;2026-12-01;2026-12-15;BRL;1700,00;170,00;50,00;0,00;1820,00;;\r\n";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/[\s-]+/g, "_");
const ALIAS: Record<string, string> = { conta: "account", conta_de_cobranca: "account", billing_account: "account", account: "account", numero: "number", numero_da_fatura: "number", fatura: "number", invoice: "number", invoice_number: "number",
  periodo_inicio: "period_from", inicio: "period_from", period_from: "period_from", periodo_fim: "period_to", fim: "period_to", period_to: "period_to", emissao: "issue_date", issue_date: "issue_date", vencimento: "due_date", due_date: "due_date",
  moeda: "currency", currency: "currency", valor: "original", valor_original: "original", original: "original", impostos: "taxes", taxes: "taxes", creditos: "credits", credits: "credits", ajustes: "adjustments", adjustments: "adjustments",
  total: "total", cambio: "fx_rate", fx_rate: "fx_rate", fonte_cambio: "fx_source", fonte_do_cambio: "fx_source", fx_source: "fx_source", data_cambio: "fx_date", fx_date: "fx_date" };

/** "1.234,56" · "1234,56" · "1234.56" · "R$ 1.234,56" → número; vazio → null; texto inválido → NaN. Sem float no cálculo: só leitura do texto. */
export function parseMoneyInput(s: string | null | undefined): number | null {
  const t = String(s ?? "").replace(/[R$\s]/g, ""); if (!t) return null;
  if (!/^-?[\d.,]+$/.test(t)) return NaN;
  const lastComma = t.lastIndexOf(","), lastDot = t.lastIndexOf(".");
  const dec = lastComma > lastDot ? "," : lastDot > lastComma ? "." : "";                            // o último separador é o decimal, se houver os dois
  let out = t;
  if (dec === ",") out = t.replace(/\./g, "").replace(",", "."); else if (dec === ".") out = (t.split(".").length > 2 ? t.replace(/\./g, "") : t).replace(/,/g, "");
  else out = t.replace(/[.,]/g, "");
  const n = Number(out); return Number.isFinite(n) ? n : NaN;
}
/** "2026-11-30" ou "30/11/2026" → "2026-11-30"; inválida → null. */
export function parseDateInput(s: string | null | undefined): string | null {
  const t = String(s ?? "").trim(); if (!t) return null; let y = "", m = "", d = "";
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t), b = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (a) [, y, m, d] = a; else if (b) [, d, m, y] = b; else return null;
  const dt = new Date(Date.UTC(+y, +m - 1, +d)); return dt.getUTCFullYear() === +y && dt.getUTCMonth() === +m - 1 && dt.getUTCDate() === +d ? `${y}-${m}-${d}` : null;
}
function splitLine(line: string, sep: string): string[] {
  const out: string[] = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) { const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ""; } else cur += c; }
  out.push(cur); return out.map((x) => x.trim());
}
export function parseInvoiceCsv(text: string): { rows: CsvRow[]; fatal: string | null } {
  if (text.length > CSV_MAX_BYTES) return { rows: [], fatal: "Arquivo grande demais para importar (limite de 1 MB)." };
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length < 2) return { rows: [], fatal: "O arquivo precisa ter o cabeçalho e ao menos uma fatura." };
  if (lines.length - 1 > CSV_MAX_ROWS) return { rows: [], fatal: `Muitas linhas (limite de ${CSV_MAX_ROWS} faturas por arquivo).` };
  const sep = (lines[0].match(/;/g) ?? []).length >= (lines[0].match(/,/g) ?? []).length ? ";" : ",";
  const cols = splitLine(lines[0], sep).map((h) => ALIAS[norm(h)] ?? null);
  const need = ["account", "number", "period_from", "period_to", "original"]; const miss = need.filter((k) => !cols.includes(k));
  if (miss.length) return { rows: [], fatal: `Faltam colunas obrigatórias: ${miss.join(", ")}. Baixe o modelo para ver o formato.` };
  const rows: CsvRow[] = lines.slice(1).map((ln, idx) => {
    const cells = splitLine(ln, sep); const g: Record<string, string> = {}; cols.forEach((k, i) => { if (k) g[k] = cells[i] ?? ""; });
    const errors: string[] = []; const num = (k: string, req = false) => { const v = parseMoneyInput(g[k]); if (Number.isNaN(v)) { errors.push(`valor inválido em “${k}”`); return 0; } if (v === null && req) errors.push(`falta “${k}”`); return v ?? 0; };
    const dt = (k: string, req = false) => { if (!g[k]) { if (req) errors.push(`falta “${k}”`); return undefined; } const v = parseDateInput(g[k]); if (!v) errors.push(`data inválida em “${k}”`); return v ?? undefined; };
    const original = num("original", true), taxes = num("taxes"), credits = num("credits"), adjustments = num("adjustments"); const total = g.total ? num("total") : Math.round((original - credits + adjustments + taxes) * 1e6) / 1e6;
    const currency = (g.currency || "BRL").toUpperCase(); if (!/^[A-Z]{3}$/.test(currency)) errors.push("moeda inválida");
    const fx = g.fx_rate ? num("fx_rate") : undefined; if (currency !== "BRL" && (!fx || fx <= 0 || !g.fx_source)) errors.push("moeda estrangeira precisa de câmbio e da fonte do câmbio");
    const from = dt("period_from", true), to = dt("period_to", true); if (!g.account) errors.push("falta “account”"); if (!g.number) errors.push("falta “number”");
    const payload: InvoicePayload | null = errors.length ? null : { account: g.account, number: g.number, period_from: from!, period_to: to!, issue_date: dt("issue_date"), due_date: dt("due_date"), currency, original, taxes, credits, adjustments, total, ...(fx ? { fx_rate: fx } : {}), ...(g.fx_source ? { fx_source: g.fx_source } : {}), ...(g.fx_date ? { fx_date: parseDateInput(g.fx_date) ?? undefined } : {}), source: "csv" };
    return { line: idx + 2, payload, errors };
  });
  return { rows, fatal: null };
}
