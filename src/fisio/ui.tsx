import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, ArrowRight, ChevronRight, Info, Inbox, RefreshCw, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** Componentes do Portal do Fisioterapeuta v2 (estilos em src/styles/fisio.css, escopados em .fx). Mesmos blocos para todas as telas do portal. */
export type FxTone = "neutral" | "info" | "done" | "warn" | "danger" | "lilac";

/** Estado por TEXTO + cor (nunca só cor). "done" usa o azul-marinho da marca; o portal não usa verde. */
export const StatusPill = ({ tone = "neutral", children }: { tone?: FxTone; children: ReactNode }) => <span className="fx-pill" data-tone={tone}>{children}</span>;

export const Section = ({ title, hint, action, children, id }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; id?: string }) => (
  <section aria-labelledby={id ? `${id}-t` : undefined} id={id}>
    <div className="fx-sec-head"><div><h2 id={id ? `${id}-t` : undefined}>{title}</h2>{hint && <p>{hint}</p>}</div>{action}</div>
    {children}
  </section>
);

/** “Como é calculado”: sempre acessível por botão (teclado e toque), nunca só por hover. */
export const HowItWorks = ({ label, children, className = "fx-kpi-info" }: { label: string; children: ReactNode; className?: string }) => (
  <Popover>
    <PopoverTrigger asChild><button type="button" className={className} aria-label={`Como é calculado: ${label}`}><Info size={15} aria-hidden /></button></PopoverTrigger>
    <PopoverContent align="end" collisionPadding={12} className="w-80 text-sm"><p className="mb-1 font-semibold">Como é calculado</p><p className="mb-2 text-muted-foreground">{label}</p><div className="grid gap-1">{children}</div></PopoverContent>
  </Popover>
);

export interface KpiDef { formula: string; source: string; period: string; scope?: string; note?: string }
/** Indicador compacto. `value = null` → “sem base” (nunca zero inventado). Com `to`/`onClick` o cartão abre os registros que compõem o número. */
export const Kpi = ({ label, value, sub, icon: Icon, tone, def, to, onClick, na }: { label: string; value: ReactNode; sub?: ReactNode; icon?: LucideIcon; tone?: "warn" | "danger"; def: KpiDef; to?: string; onClick?: () => void; na?: string }) => {
  const unavailable = value === null || value === undefined;
  const body = (<>
    <div className="fx-kpi-head">{Icon && <span className="fx-kpi-ico" aria-hidden><Icon /></span>}<span>{label}</span></div>
    <p className={`fx-kpi-value${unavailable ? " is-na" : ""}`}>{unavailable ? "—" : value}</p>
    <p className="fx-kpi-sub">{unavailable ? (na ?? "Sem base para calcular") : sub}</p>
  </>);
  const cls = "fx-kpi fx-surface";
  return (
    <li className="fx-kpi-li">
      {to ? <Link to={to} className={cls} data-tone={tone}>{body}</Link> : onClick ? <button type="button" className={cls} data-tone={tone} onClick={onClick}>{body}</button> : <div className={cls} data-tone={tone}>{body}</div>}
      <HowItWorks label={label}>
        <p><b>Fórmula:</b> {def.formula}</p><p><b>Fonte:</b> {def.source}</p><p><b>Período:</b> {def.period}</p>{def.scope && <p><b>Escopo:</b> {def.scope}</p>}{def.note && <p className="text-muted-foreground">{def.note}</p>}
        {(to || onClick) && <p className="text-muted-foreground">Clique no cartão para abrir os registros deste número.</p>}
      </HowItWorks>
    </li>
  );
};
export const KpiRow = ({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 | 5 }) => <ul className={`fx-kpis${cols === 3 ? " fx-kpis-3" : cols === 5 ? " fx-kpis-5" : ""}`}>{children}</ul>;

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
export const Avatar = ({ name, size }: { name: string; size?: "lg" }) => <span className={`fx-avatar${size === "lg" ? " fx-avatar-lg" : ""}`} aria-hidden>{initials(name)}</span>;

export const APPT_STATUS: Record<string, [string, FxTone]> = {
  scheduled: ["Agendado", "neutral"], confirmed: ["Confirmado", "info"], attended: ["Realizado", "done"], no_show: ["Faltou", "danger"],
  cancelled_by_patient: ["Cancelado pelo paciente", "warn"], cancelled_by_clinic: ["Cancelado pela clínica", "warn"], professional_no_show: ["Ausência do profissional", "warn"], rescheduled: ["Remarcado", "neutral"],
};
export const timeBR = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
export const dateBR = (iso: string, opt: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit" }) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", ...opt });

/** Card de atendimento: horário, paciente, serviço/unidade, estado por texto e ação concreta. */
export const AppointmentCard = ({ at, patient, service, unit, status, state, action, highlight }: { at: string; patient: string; service: string; unit: string; status: string; state?: "next" | "done" | "bad"; action?: ReactNode; highlight?: boolean }) => {
  const [label, tone] = APPT_STATUS[status] ?? [status, "neutral" as FxTone];
  return (
    <li className="fx-appt fx-surface list-none" data-state={state} data-testid="appt-card" aria-current={highlight ? "true" : undefined}>
      <span className="fx-appt-time">{timeBR(at)}</span>
      <span className="fx-appt-main"><b>{patient}</b><span>{service} · {unit}</span></span>
      <div className="fx-appt-end"><StatusPill tone={tone}>{label}</StatusPill>{action}</div>
    </li>
  );
};

export const Meter = ({ value, max, label }: { value: number; max: number; label: string }) => <div className="fx-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}><i style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }} /></div>;

/** Card de paciente da carteira (nome, estado, último e próximo atendimento). Não confunde homônimos: mostra unidade e ano de nascimento quando existem. */
export const PatientCard = ({ to, name, sub, status, rows, extra }: { to: string; name: string; sub?: string; status: ReactNode; rows: [string, ReactNode][]; extra?: ReactNode }) => (
  <li className="list-none"><Link to={to} className="fx-pcard fx-surface fx-cardlink" data-testid="patient-card">
    <div className="fx-pcard-head"><Avatar name={name} /><div className="min-w-0 flex-1"><b>{name}</b>{sub && <small>{sub}</small>}</div></div>
    <div>{status}</div>
    <dl className="fx-dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{extra}
  </Link></li>
);

export interface AttentionItem { text: string; when?: string; high?: boolean }
/** Card de atenção: UM por paciente, com os motivos agrupados, referência temporal em cada motivo e uma ação concreta. */
export const AttentionCard = ({ patient, items, to, actionLabel = "Abrir ficha" }: { patient: string; items: AttentionItem[]; to?: string; actionLabel?: string }) => (
  <li className="fx-att fx-surface list-none" data-sev={items.some((i) => i.high) ? "high" : undefined} data-testid="attention-card">
    <div className="flex items-center gap-2"><Avatar name={patient} /><b className="min-w-0 flex-1 truncate">{patient}</b>{to && <Link to={to} className="fx-link">{actionLabel}<ChevronRight size={14} aria-hidden /></Link>}</div>
    <ul>{items.map((i) => <li key={i.text}><AlertTriangle size={13} aria-hidden className="mt-0.5 shrink-0" style={{ color: `hsl(var(${i.high ? "--fx-red" : "--fx-amber"}))` }} /><span>{i.text}</span>{i.when && <i>{i.when}</i>}</li>)}</ul>
  </li>
);

export const Note = ({ children, tone, icon: Icon = Info }: { children: ReactNode; tone?: "warn" | "danger" | "lilac"; icon?: LucideIcon }) => <div className="fx-note" data-tone={tone} role={tone === "danger" ? "alert" : "note"}><Icon size={15} aria-hidden /><div>{children}</div></div>;

export const Empty = ({ icon: Icon = Inbox, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="fx-empty fx-surface"><Icon size={22} aria-hidden /><b>{title}</b>{children && <span className="max-w-md">{children}</span>}{action}</div>
);
export const Loading = ({ rows = 3, h = "4.5rem" }: { rows?: number; h?: string }) => <div role="status" aria-live="polite" aria-label="Carregando" className="fx-stack">{Array.from({ length: rows }, (_, i) => <div key={i} className="fx-skel" style={{ height: h }} />)}</div>;
export const ErrorBox = ({ onRetry, children }: { onRetry?: () => void; children?: ReactNode }) => (
  <div className="fx-err" role="alert"><span>{children ?? "Não foi possível carregar agora. Seus dados não foram alterados."}</span>{onRetry && <button type="button" className="fx-btn fx-btn-ghost fx-btn-sm" onClick={onRetry}><RefreshCw size={14} aria-hidden />Tentar de novo</button>}</div>
);
/** Padrão de carregamento/erro/vazio de uma consulta. */
export const QueryState = ({ q, empty, emptyNode, rows, children }: { q: { isLoading: boolean; error: unknown; refetch: () => unknown }; empty?: boolean; emptyNode?: ReactNode; rows?: number; children: ReactNode }) => {
  if (q.isLoading) return <Loading rows={rows} />;
  if (q.error) return <ErrorBox onRetry={() => void q.refetch()} />;
  if (empty) return <>{emptyNode}</>;
  return <>{children}</>;
};

/** Gráfico com estado vazio: sem série real não há desenho. Mostra sempre a BASE (quantos registros/pacientes entraram). */
export const ChartCard = ({ title, sub, base, empty, emptyText = "Ainda não há registros suficientes para este gráfico.", help, children, legend }: { title: string; sub?: string; base?: string; empty?: boolean; emptyText?: string; help?: ReactNode; children?: ReactNode; legend?: { label: string; tone?: string }[] }) => (
  <figure className="fx-chart fx-surface relative m-0" aria-label={title}>
    <div><h3>{title}</h3>{sub && <p className="fx-chart-sub">{sub}</p>}</div>
    {help && <HowItWorks label={title}>{help}</HowItWorks>}
    {empty ? <div className="fx-empty"><span>{emptyText}</span></div> : children}
    {legend && !empty && <div className="fx-legend">{legend.map((l) => <span key={l.label}><i style={{ background: l.tone ?? "hsl(var(--primary))" }} />{l.label}</span>)}</div>}
    {base && <p className="fx-chart-sub">{base}</p>}
  </figure>
);
const TONE_VAR: Record<string, string> = { info: "info", warn: "warn", danger: "danger", muted: "muted" };
/** Barras verticais acessíveis (valores em texto sob cada barra). Escala única: só use com a MESMA unidade. */
export const Bars = ({ data, unit = "" }: { data: { label: string; value: number; tone?: keyof typeof TONE_VAR | "primary" }[]; unit?: string }) => {
  const max = Math.max(1, ...data.map((d) => d.value));
  return <div className="fx-bars" role="img" aria-label={data.map((d) => `${d.label}: ${d.value}${unit}`).join("; ")}>{data.map((d) => (
    <div key={d.label} className="fx-bar"><b>{d.value}{unit}</b><div className="fx-bar-fill" data-tone={d.tone && d.tone !== "primary" ? d.tone : undefined} style={{ height: `${(d.value / max) * 100 * 0.62}%` }} /><span>{d.label}</span></div>))}</div>;
};
export const HBars = ({ data }: { data: { label: string; value: number; of?: number }[] }) => {
  const max = Math.max(1, ...data.map((d) => d.of ?? d.value));
  return <div className="grid gap-2">{data.map((d) => <div key={d.label} className="fx-hbar"><span>{d.label}</span><div className="fx-hbar-track"><i style={{ width: `${(d.value / max) * 100}%` }} /></div><b className="tabular-nums">{d.value}</b></div>)}</div>;
};
/** Linha simples de uma série real (≥ 2 pontos). `invert`: para escalas em que MENOR é melhor (dor). */
export const Line = ({ points, min = 0, max = 10, label }: { points: { x: string; y: number }[]; min?: number; max?: number; label: string }) => {
  if (points.length < 2) return null;
  const W = 320, H = 120, p = 14; const sx = (i: number) => p + (i * (W - 2 * p)) / (points.length - 1); const sy = (v: number) => H - p - ((v - min) / (max - min || 1)) * (H - 2 * p);
  const d = points.map((pt, i) => `${i ? "L" : "M"}${sx(i).toFixed(1)} ${sy(pt.y).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.map((x) => `${x.x} = ${x.y}`).join("; ")}`} className="w-full" style={{ maxHeight: 160 }}>
      {[min, (min + max) / 2, max].map((g) => <g key={g}><line x1={p} x2={W - p} y1={sy(g)} y2={sy(g)} stroke="hsl(var(--border))" strokeWidth="1" /><text x={2} y={sy(g) + 3} fontSize="9" fill="hsl(var(--muted-foreground))">{g}</text></g>)}
      <path d={d} fill="none" stroke="hsl(var(--primary))" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((pt, i) => <circle key={i} cx={sx(i)} cy={sy(pt.y)} r="3.2" fill="hsl(var(--card))" stroke="hsl(var(--primary))" strokeWidth="2" />)}
    </svg>
  );
};

export const Tabs = ({ tabs, value, onChange, label = "Seções" }: { tabs: { id: string; label: string; badge?: ReactNode }[]; value: string; onChange: (v: string) => void; label?: string }) => (
  <div role="tablist" aria-label={label} className="fx-tabs">{tabs.map((t) => <button key={t.id} role="tab" type="button" id={`tab-${t.id}`} aria-selected={value === t.id} aria-controls={`panel-${t.id}`} onClick={() => onChange(t.id)} data-testid={`fx-tab-${t.id}`}>{t.label}{t.badge}</button>)}</div>
);
export const TabPanel = ({ id, children }: { id: string; children: ReactNode }) => <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`}>{children}</div>;

/** Seção de formulário recolhível: o conteúdo continua no DOM e acessível; `defaultOpen` evita esconder o que precisa de ação. */
export const FormSection = ({ title, hint, badge, defaultOpen, children, testId }: { title: string; hint?: string; badge?: ReactNode; defaultOpen?: boolean; children: ReactNode; testId?: string }) => (
  <details className="fx-fsec" open={defaultOpen} data-testid={testId}>
    <summary><span>{title}{hint && <small className="block text-[12px] font-normal text-muted-foreground">{hint}</small>}</span>{badge}<ChevronRight size={16} className="fx-chev" aria-hidden /></summary>
    <div className="fx-fsec-body">{children}</div>
  </details>
);

export const ChipGroup = ({ label, options, value, onChange }: { label: string; options: { id: string; label: string; count?: number }[]; value: string; onChange: (v: string) => void }) => (
  <div className="fx-filters" role="group" aria-label={label}>{options.map((o) => <button key={o.id} type="button" className="fx-chip" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}{o.count !== undefined && <small>{o.count}</small>}</button>)}</div>
);
export const SearchBox = ({ value, onChange, label = "Buscar", placeholder }: { value: string; onChange: (v: string) => void; label?: string; placeholder?: string }) => {
  const id = useId();
  return <div className="fx-search"><label htmlFor={id} className="sr-only">{label}</label><Search size={16} aria-hidden /><input id={id} type="search" className="hp-input" value={value} placeholder={placeholder ?? label} onChange={(e) => onChange(e.target.value)} /></div>;
};

export const ActionBar = ({ children, hint }: { children: ReactNode; hint?: ReactNode }) => <div className="fx-actionbar" role="region" aria-label="Ações">{hint ? <span className="text-sm text-muted-foreground">{hint}</span> : <span />}<div className="flex flex-wrap gap-2">{children}</div></div>;
export const LinkButton = ({ to, children, ghost, small }: { to: string; children: ReactNode; ghost?: boolean; small?: boolean }) => <Link to={to} className={`fx-btn${ghost ? " fx-btn-ghost" : ""}${small ? " fx-btn-sm" : ""}`}>{children}<ArrowRight size={14} aria-hidden /></Link>;

/** Gaveta lateral para criar/editar sem sair da tela. */
export const Drawer = ({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode }) => (
  <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="right" className="fx w-full overflow-y-auto sm:max-w-lg">
      <SheetHeader><SheetTitle>{title}</SheetTitle>{description ? <SheetDescription>{description}</SheetDescription> : <SheetDescription className="sr-only">{title}</SheetDescription>}</SheetHeader>
      <div className="mt-4 grid gap-3">{children}</div>
    </SheetContent>
  </Sheet>
);
