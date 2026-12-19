import { useState } from "react";
import { History, RotateCcw } from "lucide-react";
import { Badge, Msg, State, errText, inputCls, useMsg } from "@/lib/ui";
import { useSetAlertEmail } from "@/lib/bizAlertCenter";
import { useAlertConfig, useAlertHistory, useResetAlertConfig, useSaveAlertConfig, type AlertCfgRule, type AlertParam, type Frequency, type Priority } from "./api";
import { fmtDateTime } from "./fmt";

const UNIT: Record<AlertParam["unit"], string> = { n: "", brl: "R$", pct: "%", pp: "p.p.", h: "h", min: "min" };
const PRIO: Record<Priority, string> = { alta: "Alta", media: "Média", baixa: "Baixa" };
const FREQ: Record<Frequency, string> = { sempre: "Sempre que abrir a Central", diaria: "Resumo diário", semanal: "Resumo semanal" };

interface Draft { enabled: boolean; priority: Priority; frequency: Frequency; window_days: number | null; recipients: string[]; params: Record<string, string> }
const toDraft = (r: AlertCfgRule): Draft => ({ enabled: r.enabled, priority: r.priority, frequency: r.frequency, window_days: r.window_days, recipients: r.recipients, params: Object.fromEntries(r.params.map((p) => [p.key, String(p.value)])) });

const Regra = ({ r, windows, admins, busy, onSave, onReset }: { r: AlertCfgRule; windows: number[]; admins: { id: string; name: string }[]; busy: boolean; onSave: (rule: string, cfg: Record<string, unknown>) => void; onReset: (rule: string) => void }) => {
  const [d, setD] = useState<Draft>(toDraft(r));
  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(r));
  const bad = r.params.find((p) => { const v = Number(d.params[p.key]); return !Number.isFinite(v) || v < p.min || v > p.max || (["n", "h", "min"].includes(p.unit) && !Number.isInteger(v)); });
  const save = () => onSave(r.rule, { enabled: d.enabled, priority: d.priority, frequency: d.frequency, window_days: d.window_days, recipients: d.recipients, params: Object.fromEntries(r.params.map((p) => [p.key, Number(d.params[p.key])])) });
  return (
    <li className="hp-card p-4 space-y-3" data-testid="biz-alert-cfg-rule" data-rule={r.rule}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={d.enabled} onChange={(e) => setD({ ...d, enabled: e.target.checked })} aria-label={`Regra ligada: ${r.name}`} />{r.name}</label>
        {r.is_default ? <Badge>Padrão</Badge> : <Badge tone="info">Personalizada</Badge>}
        {!r.enabled && <Badge tone="warning">Desativada</Badge>}
      </div>
      <p className="text-sm text-muted-foreground break-words">{r.when}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {r.params.map((p) => (
          <label key={p.key} className="text-sm space-y-1 block"><span className="text-xs text-muted-foreground">{p.label}{UNIT[p.unit] ? ` (${UNIT[p.unit]})` : ""} · {p.min} a {p.max} · padrão {p.def}</span>
            <input className={inputCls} type="number" inputMode="decimal" min={p.min} max={p.max} step={["n", "h", "min"].includes(p.unit) ? 1 : "any"} value={d.params[p.key] ?? ""} onChange={(e) => setD({ ...d, params: { ...d.params, [p.key]: e.target.value } })} aria-label={`${r.name}: ${p.label}`} /></label>
        ))}
        <label className="text-sm space-y-1 block"><span className="text-xs text-muted-foreground">Janela de análise</span>
          <select className={inputCls} value={d.window_days ?? ""} onChange={(e) => setD({ ...d, window_days: e.target.value ? Number(e.target.value) : null })} aria-label={`${r.name}: janela de análise`}>
            <option value="">Período escolhido na tela</option>{windows.map((w) => <option key={w} value={w}>Últimos {w} dias</option>)}</select></label>
        <label className="text-sm space-y-1 block"><span className="text-xs text-muted-foreground">Prioridade (padrão: {PRIO[r.default_priority]})</span>
          <select className={inputCls} value={d.priority} onChange={(e) => setD({ ...d, priority: e.target.value as Priority })} aria-label={`${r.name}: prioridade`}>{(Object.keys(PRIO) as Priority[]).map((k) => <option key={k} value={k}>{PRIO[k]}</option>)}</select></label>
        <label className="text-sm space-y-1 block"><span className="text-xs text-muted-foreground">Frequência</span>
          <select className={inputCls} value={d.frequency} onChange={(e) => setD({ ...d, frequency: e.target.value as Frequency })} aria-label={`${r.name}: frequência`}>{(Object.keys(FREQ) as Frequency[]).map((k) => <option key={k} value={k}>{FREQ[k]}</option>)}</select></label>
      </div>
      <fieldset className="text-sm"><legend className="text-xs text-muted-foreground">Destinatários (administradores)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">{admins.length === 0 ? <span className="text-muted-foreground">Nenhum administrador encontrado.</span> : admins.map((a) => (
          <label key={a.id} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={d.recipients.includes(a.id)} onChange={(e) => setD({ ...d, recipients: e.target.checked ? [...d.recipients, a.id] : d.recipients.filter((x) => x !== a.id) })} />{a.name}</label>))}</div>
        <p className="text-xs text-muted-foreground mt-1">Vazio = todos os administradores veem na Central.</p></fieldset>
      {bad && <p className="text-sm text-destructive" role="alert">{bad.label}: informe um valor entre {bad.min} e {bad.max}{["n", "h", "min"].includes(bad.unit) ? " (número inteiro)" : ""}.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="hp-btn" disabled={!dirty || !!bad || busy} onClick={save}>Salvar regra</button>
        <button type="button" className="hp-btn hp-btn-secondary inline-flex items-center gap-1.5" disabled={r.is_default || busy} onClick={() => onReset(r.rule)}><RotateCcw size={14} aria-hidden />Restaurar padrão</button>
        {r.updated_at && <span className="text-xs text-muted-foreground">Última alteração: {fmtDateTime(r.updated_at)}{r.updated_by ? ` por ${r.updated_by}` : ""}</span>}
      </div>
    </li>
  );
};

const Historico = () => {
  const h = useAlertHistory(null);
  return (
    <section className="hp-card p-4 space-y-2" aria-label="Histórico de alterações" data-testid="biz-alert-history">
      <h3 className="font-semibold inline-flex items-center gap-2"><History size={16} aria-hidden />Histórico de alterações</h3>
      <State loading={h.isLoading} error={h.error} empty={!!h.data && h.data.length === 0} emptyText="Nenhuma alteração feita ainda: todas as regras estão nos padrões." />
      {h.data && h.data.length > 0 && <ul className="divide-y text-sm">{h.data.map((x) => (
        <li key={x.id} className="py-2 space-y-0.5"><p><b>{x.name ?? x.rule}</b> · {x.action === "reset" ? "restaurada aos padrões" : "alterada"} · {fmtDateTime(x.changed_at)}{x.changed_by ? ` · ${x.changed_by}` : ""}</p>
          <p className="text-xs text-muted-foreground break-words">{diff(x.old, x.new)}</p></li>))}</ul>}
    </section>
  );
};
const flat = (o: Record<string, unknown> | null, p = ""): Record<string, string> => Object.entries(o ?? {}).reduce<Record<string, string>>((a, [k, v]) => (v && typeof v === "object" && !Array.isArray(v) ? { ...a, ...flat(v as Record<string, unknown>, `${p}${k}.`) } : { ...a, [`${p}${k}`]: Array.isArray(v) ? `${v.length} destinatário(s)` : v === null ? "padrão" : String(v) }), {});
const NAMES: Record<string, string> = { enabled: "ligada", priority: "prioridade", frequency: "frequência", window_days: "janela", recipients: "destinatários" };
const diff = (a: Record<string, unknown> | null, b: Record<string, unknown> | null) => { const x = flat(a), y = flat(b); const out = Object.keys({ ...x, ...y }).filter((k) => x[k] !== y[k]).map((k) => `${k.startsWith("params.") ? k.slice(7) : NAMES[k] ?? k}: ${x[k] ?? "—"} → ${y[k] ?? "—"}`); return out.length ? out.join(" · ") : "sem diferenças"; };

/** Configuração dos alertas (Configurações da Central). Só administradores; por organização; nenhuma opção altera campanhas, orçamentos ou mensagens. */
const AlertasConfig = () => {
  const q = useAlertConfig(); const email = useSetAlertEmail(); const save = useSaveAlertConfig(); const reset = useResetAlertConfig(); const [msg, m] = useMsg(); const d = q.data;
  if (q.isLoading || q.error || !d) return <State loading={q.isLoading} error={q.error} />;
  const busy = save.isPending || reset.isPending;
  const onSave = (rule: string, cfg: Record<string, unknown>) => save.mutate({ rule, cfg }, { onSuccess: (r) => m.ok(r.changed ? "Regra salva." : "Nada mudou."), onError: (e) => m.err(errText(e)) });
  const onReset = (rule: string | null) => { if (rule === null && !window.confirm("Restaurar os padrões de TODAS as regras de alerta? O histórico é mantido.")) return; reset.mutate(rule, { onSuccess: (r) => m.ok(r.restored ? "Padrões restaurados." : "Já estava nos padrões."), onError: (e) => m.err(errText(e)) }); };
  return (
    <div className="space-y-4" data-testid="biz-alert-config">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Alertas comerciais — limites da sua organização</h3>
        <button type="button" className="hp-btn hp-btn-secondary inline-flex items-center gap-1.5" disabled={busy || d.rules.every((r) => r.is_default)} onClick={() => onReset(null)}><RotateCcw size={14} aria-hidden />Restaurar todos os padrões</button></div>
      <p className="text-sm text-muted-foreground">{d.note}</p>
      <p className="hp-card p-3 text-sm" role="note"><b>Envio de avisos:</b> {d.delivery.note}</p>
      <div className="hp-card p-3 text-sm space-y-1" data-testid="biz-alert-email">
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={!!d.delivery.email_enabled} disabled={email.isPending} data-testid="biz-alert-email-toggle"
          onChange={(e) => email.mutate(e.target.checked, { onSuccess: () => m.ok(e.target.checked ? "E-mails passam a entrar na fila (simulação)." : "Fila de e-mail desligada."), onError: (er) => m.err(errText(er)) })} /> Registrar avisos na fila de e-mail (preparação)</label>
        <p className="text-muted-foreground">Ligado, cada aviso novo entra numa fila de e-mail <b>sem endereço</b>; o envio real pelo Resend continua desligado e depende de uma etapa de homologação autorizada. Desligado (padrão), os avisos aparecem só no Hub.</p>
      </div>
      <Msg m={msg} />
      <ul className="space-y-3">{d.rules.map((r) => <Regra key={`${r.rule}-${r.updated_at ?? "padrao"}`} r={r} windows={d.windows} admins={d.admins} busy={busy} onSave={onSave} onReset={onReset} />)}</ul>
      <Historico />
    </div>
  );
};
export default AlertasConfig;
