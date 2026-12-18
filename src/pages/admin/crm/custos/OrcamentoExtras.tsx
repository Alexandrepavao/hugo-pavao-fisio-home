import { useState } from "react";
import { Mail } from "lucide-react";
import { Badge, Msg, State, Table, Td, btnGhost, btnPrimary, errText, inputCls, useMsg } from "@/lib/ui";
import { useNotify, useNotifySave, useNotifySimulate, useProjection, useScopeRemove, useScopeSave, useScopes } from "./api";
import { RISK_LABEL, alertLabel, deltaPct, exhaustionText, fmtDay, fmtInt, fmtMoney, fmtPct } from "./format";

const toneOf = (t: number) => (t >= 90 ? "danger" : t >= 75 ? "warning" : "info") as "danger" | "warning" | "info";

/** Projeção do mês: ritmo, fechamento, esgotamento, saldo diário e risco, ou “histórico insuficiente” (nunca um número inventado). */
export const Projecao = ({ currency = "BRL" }: { currency?: string }) => {
  const q = useProjection(); const p = q.data;
  return (
    <section className="grid gap-3" aria-label="Projeção do mês" data-testid="orc-projecao">
      <div><h3 className="text-[0.9375rem] font-bold">Projeção do mês</h3><p className="text-xs text-muted-foreground">Calculada com o ritmo dos últimos 7 dias completos e comparada com o mês anterior.</p></div>
      <State loading={q.isLoading} error={q.error} />
      {p && p.insufficient_history && <div className="hp-card p-4 text-sm" data-testid="orc-projecao-vazia"><Badge tone="neutral">histórico insuficiente</Badge> <span className="ml-1">{p.message}</span></div>}
      {p && !p.insufficient_history && (() => {
        const risk = p.risk ? RISK_LABEL[p.risk] : null; const vs = deltaPct(p.spent_micros, p.previous.same_days_micros > 0 ? p.previous.same_days_micros : null);
        return (
          <div className="hp-card p-4 grid gap-4">
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div><dt className="text-muted-foreground">Fechamento projetado</dt><dd className="text-lg font-extrabold tabular" data-testid="proj-fechamento">{fmtMoney(p.projected_close_micros, currency)}</dd>
                {p.projected_close_month_pace_micros != null && <dd className="text-xs text-muted-foreground">pelo ritmo médio do mês: {fmtMoney(p.projected_close_month_pace_micros, currency)}</dd>}</div>
              <div><dt className="text-muted-foreground">Ritmo atual</dt><dd className="text-lg font-extrabold tabular" data-testid="proj-ritmo">{fmtMoney(p.pace_recent_micros, currency)} <span className="text-xs font-normal text-muted-foreground">por dia</span></dd></div>
              <div><dt className="text-muted-foreground">Saldo médio diário disponível</dt><dd className="text-lg font-extrabold tabular" data-testid="proj-saldo-dia">{p.daily_balance_micros == null ? "—" : fmtMoney(p.daily_balance_micros, currency)}</dd>
                <dd className="text-xs text-muted-foreground">{fmtInt(p.days_left)} {p.days_left === 1 ? "dia restante" : "dias restantes"} no mês</dd></div>
              <div><dt className="text-muted-foreground">Esgotamento estimado</dt><dd className="font-bold" data-testid="proj-esgotamento">{exhaustionText(p)}</dd></div>
            </dl>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {risk && <Badge tone={risk.tone}>{risk.label}</Badge>}
              <span className="text-muted-foreground" data-testid="proj-anterior">Mesmos dias do mês anterior: {fmtMoney(p.previous.same_days_micros, currency)}{vs ? ` · este mês está ${vs.text}` : ""} · mês anterior inteiro: {fmtMoney(p.previous.month_micros, currency)}</span>
            </div>
          </div>
        );
      })()}
    </section>
  );
};

/** Orçamentos por unidade e por número de WhatsApp (opcionais, versionados). Só avisam, como o da organização. */
export const Escopos = ({ currency = "BRL" }: { currency?: string }) => {
  const q = useScopes(); const save = useScopeSave(); const rm = useScopeRemove(); const [m, msg] = useMsg();
  const [type, setType] = useState<"unit" | "account">("unit"); const [scope, setScope] = useState(""); const [amount, setAmount] = useState(""); const [note, setNote] = useState("");
  const d = q.data; const opts = d ? (type === "unit" ? d.options.units : d.options.accounts) : [];
  const num = Number(amount.replace(/\./g, "").replace(",", "."));
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); msg.clear();
    if (!scope) { msg.err("Escolha a unidade ou o número."); return; } if (!Number.isFinite(num) || num <= 0) { msg.err("Informe um valor mensal maior que zero."); return; }
    save.mutate({ type, scope, amount: num, note }, { onSuccess: () => { msg.ok("Orçamento salvo. O valor anterior continua no histórico."); setAmount(""); setNote(""); }, onError: (e2) => msg.err(errText(e2 as Error)) });
  };
  return (
    <section className="grid gap-3" aria-label="Orçamentos por unidade e por número" data-testid="orc-escopos">
      <div><h3 className="text-[0.9375rem] font-bold">Orçamentos por unidade e por número</h3>
        <p className="text-xs text-muted-foreground">Opcionais: além do orçamento da organização, cada unidade ou número de WhatsApp pode ter o seu. Os avisos de 50, 75, 90 e 100 % valem para cada um e nunca interrompem o atendimento.</p></div>
      <Msg m={m} /><State loading={q.isLoading} error={q.error} />
      {d && (<>
        <form onSubmit={submit} className="hp-card p-4 grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_9rem_minmax(0,1fr)_auto] items-end">
          <label className="grid gap-1 text-sm"><span className="font-medium">Vale para</span><select className={inputCls} value={type} onChange={(e) => { setType(e.target.value as "unit" | "account"); setScope(""); }} data-testid="esc-tipo"><option value="unit">Unidade</option><option value="account">Número de WhatsApp</option></select></label>
          <label className="grid gap-1 text-sm"><span className="font-medium">{type === "unit" ? "Unidade" : "Número"}</span><select className={inputCls} value={scope} onChange={(e) => setScope(e.target.value)} data-testid="esc-alvo"><option value="">Escolha…</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label className="grid gap-1 text-sm"><span className="font-medium">Valor mensal (R$)</span><input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="esc-valor" /></label>
          <label className="grid gap-1 text-sm"><span className="font-medium">Motivo (opcional)</span><input className={inputCls} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button className={btnPrimary} disabled={save.isPending} data-testid="esc-salvar">{save.isPending ? "Salvando…" : "Salvar"}</button>
        </form>
        {d.scopes.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="esc-vazio">Nenhum orçamento por unidade ou número. Vale só o da organização.</p> : (
          <Table head={["Item", "Orçamento", "Gasto no mês", "Uso", "Avisos", ""]} right={[1, 2, 3]}>
            {d.scopes.map((s) => { const pct = (s.spent_micros * 100) / s.amount_micros; return (
              <tr key={`${s.scope_type}-${s.scope_id}`} data-testid="esc-linha">
                <Td>{s.name ?? "—"}<span className="block text-[11px] text-muted-foreground">{s.scope_type === "unit" ? "unidade" : "número de WhatsApp"}</span></Td>
                <Td num><b>{fmtMoney(s.amount_micros, currency)}</b></Td><Td num>{fmtMoney(s.spent_micros, currency)}</Td>
                <Td num><Badge tone={pct >= 90 ? "danger" : pct >= 75 ? "warning" : pct >= 50 ? "info" : "success"}>{fmtPct(pct, 1)}</Badge></Td>
                <Td>{s.alerts.length === 0 ? <span className="text-xs text-muted-foreground">nenhum</span> : <span className="flex flex-wrap gap-1">{s.alerts.map((a) => <Badge key={a.threshold} tone={toneOf(a.threshold)}>{a.threshold}% {alertLabel(a.threshold)}</Badge>)}</span>}</Td>
                <Td><button type="button" className="text-accent hover:underline text-sm font-medium" onClick={() => rm.mutate({ type: s.scope_type, scope: s.scope_id, note: "" }, { onSuccess: () => msg.ok("Orçamento removido. Ele continua no histórico."), onError: (e) => msg.err(errText(e as Error)) })}>Remover</button></Td>
              </tr>); })}
          </Table>
        )}
        {d.history.length > 0 && (
          <details className="text-sm"><summary className="cursor-pointer font-medium">Histórico de alterações ({d.history.length})</summary>
            <Table head={["Quando", "Item", "Valor", "Por", "Motivo"]} right={[2]}>
              {d.history.map((h, i) => <tr key={`${h.at}-${i}`}><Td>{fmtDay(h.at.slice(0, 10), true)}</Td><Td>{h.name ?? "—"}</Td><Td num>{h.removed ? <Badge tone="neutral">removido</Badge> : fmtMoney(h.amount_micros, currency)}</Td><Td>{h.by ?? "—"}</Td><Td className="text-sm text-muted-foreground">{h.note ?? "—"}</Td></tr>)}
            </Table></details>
        )}
      </>)}
    </section>
  );
};

/** E-mail dos avisos: desligado por padrão e, nesta etapa, apenas SIMULADO. Nenhum e-mail real é enviado. */
export const EmailAvisos = () => {
  const q = useNotify(); const save = useNotifySave(); const sim = useNotifySimulate(); const [m, msg] = useMsg(); const d = q.data;
  return (
    <section className="grid gap-3" aria-label="Avisos por e-mail" data-testid="orc-email">
      <div><h3 className="text-[0.9375rem] font-bold">Avisos por e-mail <Badge tone="neutral">simulado</Badge></h3>
        <p className="text-xs text-muted-foreground">Os avisos já aparecem dentro do Hub. O e-mail está preparado, mas <b>nenhum e-mail real é enviado nesta etapa</b>: os avisos entram em uma fila e são apenas marcados como “simulado”.</p></div>
      <Msg m={m} /><State loading={q.isLoading} error={q.error} />
      {d && (
        <div className="hp-card p-4 grid gap-3">
          <label className="flex items-center gap-2 text-sm min-h-9"><input type="checkbox" checked={d.email_enabled} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked, { onSuccess: () => msg.ok(e.target.checked ? "Fila de e-mail ligada (simulada)." : "Fila de e-mail desligada."), onError: (er) => msg.err(errText(er as Error)) })} data-testid="mail-ligar" />
            <span><Mail size={14} aria-hidden className="inline mr-1" />Registrar os avisos na fila de e-mail dos destinatários</span></label>
          <p className="text-xs text-muted-foreground">{d.delivery_note}</p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {Object.entries(d.counts ?? {}).map(([k, v]) => <Badge key={k} tone={k === "pendente" ? "warning" : "neutral"}>{k}: {v}</Badge>)}
            <button type="button" className={btnGhost} disabled={sim.isPending || !(d.counts?.pendente > 0)} onClick={() => sim.mutate(undefined, { onSuccess: (r) => msg.ok(`${(r as { simulated?: number } | undefined)?.simulated ?? 0} aviso(s) marcados como simulados. Nada foi enviado.`), onError: (e) => msg.err(errText(e as Error)) })} data-testid="mail-simular">Simular envio da fila</button>
          </div>
          {d.outbox.length > 0 && (
            <Table head={["Quando", "Destinatário", "Aviso", "Situação"]}>
              {d.outbox.slice(0, 8).map((o) => <tr key={o.id} data-testid="mail-linha"><Td>{fmtDay(o.created_at.slice(0, 10), true)}</Td><Td>{o.recipient}</Td><Td><span className="text-sm">{o.subject}</span></Td><Td><Badge tone={o.status === "simulado" ? "info" : "warning"}>{o.status}</Badge></Td></tr>)}
            </Table>
          )}
        </div>
      )}
    </section>
  );
};
