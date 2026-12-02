import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CardDelta } from "@/lib/ui";
import { brl } from "@/lib/format";
import { NUM, isoDay, pct } from "./data";

/** Cores dos gráficos: azul-marinho da HP e dourado do sistema (nenhum verde). */
export const NAVY = "hsl(212 50% 21%)"; export const GOLD = "hsl(40 45% 45%)"; export const SLATE = "hsl(213 26% 60%)";

export interface Range { id: string; label: string; from: string; to: string; pFrom: string; pTo: string; bucket: "day" | "week" | "month"; days: number }
const DAY = 86400000;
/** Período escolhido + período anterior de MESMO tamanho, imediatamente antes (para comparar). */
export function rangeFor(id: string, now = new Date()): Range {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start: Date; let label: string;
  if (id === "mes") { start = new Date(today.getFullYear(), today.getMonth(), 1); label = "Este mês"; }
  else { const n = Number(id) || 30; start = new Date(today.getTime() - (n - 1) * DAY); label = `Últimos ${n} dias`; }
  const days = Math.round((today.getTime() - start.getTime()) / DAY) + 1;
  const pTo = new Date(start.getTime() - DAY); const pFrom = new Date(pTo.getTime() - (days - 1) * DAY);
  return { id, label, from: isoDay(start), to: isoDay(today), pFrom: isoDay(pFrom), pTo: isoDay(pTo), days, bucket: days <= 14 ? "day" : days <= 120 ? "week" : "month" };
}
export const RANGES: [string, string][] = [["mes", "Este mês"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["365", "Últimos 12 meses"]];

/** Variação neutra (sem verde/vermelho): só mostra quando há base no período anterior; com base zero diz que não há comparação. */
export function deltaOf(cur: number | null | undefined, prev: number | null | undefined, fmt: (n: number) => string = NUM): CardDelta | null {
  if (cur == null || prev == null) return null;
  if (prev === 0) return cur === 0 ? null : { dir: "flat", text: "sem base no período anterior" };
  const d = (cur - prev) / Math.abs(prev); if (Math.abs(d) < 0.005) return { dir: "flat", text: `igual ao período anterior (${fmt(prev)})` };
  return { dir: d > 0 ? "up" : "down", text: `${d > 0 ? "+" : "−"}${Math.abs(d * 100).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}% vs. período anterior (${fmt(prev)})` };
}
/** Diferença em pontos percentuais para taxas. */
export function deltaPp(cur: number | null | undefined, prev: number | null | undefined): CardDelta | null {
  if (cur == null || prev == null) return null; const d = (cur - prev) * 100; if (Math.abs(d) < 0.05) return { dir: "flat", text: `igual ao período anterior (${pct(prev)})` };
  return { dir: d > 0 ? "up" : "down", text: `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p. vs. período anterior (${pct(prev)})` };
}
export const fmtDuration = (hours: number | null | undefined): { value: string; unit?: string } => {
  if (hours == null) return { value: "—" };
  const one = (v: number, s: string, p: string) => ({ value: v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }), unit: Math.abs(v - 1) < 0.05 ? s : p });
  if (hours < 1) return one(Math.max(1, Math.round(hours * 60)), "minuto", "minutos");
  if (hours < 48) return one(hours, "hora", "horas");
  return one(hours / 24, "dia", "dias");
};
/** Série para o minigráfico só quando há ao menos 2 pontos e algum valor diferente de zero (série real, nunca inventada). */
export const sparkOf = (rows: Record<string, unknown>[] | undefined, key: string): number[] | undefined => {
  const v = (rows ?? []).map((r) => Number(r[key] ?? 0)); return v.length >= 2 && v.some((x) => x !== 0) ? v : undefined;
};
export const bucketLabel = (iso: string, bucket: "day" | "week" | "month") => { const [y, m, d] = iso.split("-"); return bucket === "month" ? `${m}/${y.slice(2)}` : `${d}/${m}`; };

/** Funil horizontal: barra proporcional à 1ª etapa; cada etapa mostra a contagem e a taxa em relação à ANTERIOR. Denominador zero → "—". */
export const Funnel = ({ steps, note, empty }: { steps: { key: string; label: string; count: number }[]; note?: string; empty?: string }) => {
  const top = Math.max(...steps.map((s) => s.count), 0);
  if (top === 0) return <p className="text-sm text-muted-foreground">{empty ?? "Sem dados no período."}</p>;
  return (
    <div>
      <ol className="grid grid-cols-1 gap-2" data-testid="funnel">
        {steps.map((s, i) => { const prev = i > 0 ? steps[i - 1].count : null; const rate = prev ? s.count / prev : null; return (
          <li key={s.key} className="grid grid-cols-1 gap-1">
            <div className="flex items-baseline justify-between gap-2 text-[13px]"><span>{s.label}</span><span className="tabular"><strong>{NUM(s.count)}</strong>{i > 0 && <span className="text-muted-foreground"> · {prev ? pct(rate) : "—"} da etapa anterior</span>}</span></div>
            <div className="h-2.5 rounded-full" style={{ background: "hsl(var(--muted))" }} aria-hidden><div className="h-2.5 rounded-full" style={{ width: `${Math.max((s.count / top) * 100, s.count > 0 ? 2 : 0)}%`, background: i === steps.length - 1 ? GOLD : NAVY }} /></div>
          </li>); })}
      </ol>
      {note && <p className="text-[11px] text-muted-foreground mt-3">{note}</p>}
    </div>
  );
};

export const ChartCard = ({ title, hint, children, summary }: { title: string; hint?: string; children: ReactNode; summary?: string }) => (
  <section className="hp-card p-4 min-w-0" aria-label={title}><h3 className="text-sm font-semibold">{title}</h3>{hint && <p className="text-[12px] text-muted-foreground mb-2">{hint}</p>}{children}{summary && <p className="sr-only">{summary}</p>}</section>
);

/** Três números de destaque, lado a lado, separados por linhas finas (sem caixas nem ícones). A comparação com o período anterior vira texto discreto. */
export const BigNumbers = ({ items }: { items: { label: string; value: ReactNode; note?: string; delta?: CardDelta | null; unavailable?: boolean }[] }) => (
  <div className="grid grid-cols-1 sm:grid-cols-3 border-y border-border" data-testid="big-numbers">
    {items.map((it) => (
      <div key={it.label} className="py-3 border-t border-border first:border-t-0 sm:border-t-0 sm:border-l sm:first:border-l-0 sm:px-4 sm:first:pl-0">
        <p className="text-[12px] text-muted-foreground">{it.label}</p>
        <p className={`text-[1.75rem] leading-tight font-semibold tabular ${it.unavailable ? "text-muted-foreground" : ""}`}>{it.value}</p>
        {it.note && <p className="text-[12px] text-muted-foreground">{it.note}</p>}
        {it.delta && <p className="text-[12px] text-muted-foreground">{it.delta.dir === "up" ? "▲" : it.delta.dir === "down" ? "▼" : "■"} {it.delta.text}</p>}
      </div>
    ))}
  </div>
);

/** Lista simples para o que é só consulta: rótulo, observação curta e valor, em linhas com filete. */
export const RowList = ({ title, hint, rows }: { title: string; hint?: string; rows: { label: string; note?: string; value: ReactNode; unavailable?: boolean }[] }) => (
  <section aria-label={title} data-testid="row-list"><h3 className="text-sm font-semibold">{title}</h3>{hint && <p className="text-[12px] text-muted-foreground mb-1">{hint}</p>}
    <dl className="border-b border-border">{rows.map((r) => (
      <div key={r.label} className="flex justify-between gap-4 py-2 border-t border-border text-[13px]">
        <dt>{r.label}{r.note && <span className="text-muted-foreground text-[12px] ml-1.5">{r.note}</span>}</dt>
        <dd className={`font-medium tabular text-right ${r.unavailable ? "text-muted-foreground" : ""}`}>{r.value}</dd>
      </div>))}
    </dl>
  </section>
);

export interface SeriesRow { bucket: string; [k: string]: unknown }
/** Barras de uma série (ex.: receita por semana). */
export const BarSeries = ({ rows, bucket, dataKey, name, money }: { rows: SeriesRow[]; bucket: "day" | "week" | "month"; dataKey: string; name: string; money?: boolean }) => (
  <div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><BarChart data={rows.map((r) => ({ ...r, label: bucketLabel(r.bucket, bucket), v: money ? Number(r[dataKey]) / 100 : Number(r[dataKey]) }))} margin={{ left: -8, right: 8 }}>
    <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" /><YAxis tick={{ fontSize: 11 }} allowDecimals={false} tickFormatter={(v: number) => (money ? `R$ ${v.toLocaleString("pt-BR")}` : String(v))} width={money ? 62 : 36} />
    <Tooltip formatter={(v: number) => [money ? brl(Math.round(v * 100)) : NUM(v), name]} labelFormatter={(l) => `Semana/dia de ${l}`} /><Bar dataKey="v" name={name} fill={NAVY} radius={[4, 4, 0, 0]} isAnimationActive={false} /></BarChart></ResponsiveContainer></div>
);
/** Duas linhas comparadas (ex.: créditos emitidos × consumidos). */
export const TwoLines = ({ rows, bucket, a, b }: { rows: SeriesRow[]; bucket: "day" | "week" | "month"; a: { key: string; name: string }; b: { key: string; name: string } }) => (
  <div style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><LineChart data={rows.map((r) => ({ ...r, label: bucketLabel(r.bucket, bucket) }))} margin={{ left: -8, right: 8 }}>
    <CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" /><YAxis tick={{ fontSize: 11 }} allowDecimals={false} width={44} /><Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
    <Line type="linear" dataKey={a.key} name={a.name} stroke={NAVY} strokeWidth={2} dot={false} isAnimationActive={false} /><Line type="linear" dataKey={b.key} name={b.name} stroke={GOLD} strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>
);
