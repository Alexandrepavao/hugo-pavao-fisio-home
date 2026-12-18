import { useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Badge, Msg, State, Table, Td, btnGhost, btnPrimary, errText, inputCls, useMsg } from "@/lib/ui";
import { useMetaCompare, useMetaOverview, useMetaSettingsSave, useMetaSimulate, useMetaSimulateClear, usePricingSync } from "./api";
import { META_CONNECTION, META_RUN, META_STATUS, categoryLabel, daysAgoBr, fmtDay, fmtInt, fmtMoney, signedMoney, signedPct, todayBr } from "./format";

type R = { ok?: boolean; rows?: number; removed?: number; message?: string };
const asRes = (r: unknown) => (r ?? {}) as R;
const fmtDateTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—");
const Kpi = ({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) => (
  <div className="hp-card p-4"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-lg font-extrabold tabular mt-1" data-testid={testId}>{value}</dd>{hint && <dd className="text-xs text-muted-foreground mt-0.5">{hint}</dd>}</div>
);

/** Dados oficiais da Meta (pricing_analytics): leitura, histórico, comparação com a estimativa do HP e com a classificação do webhook. A Meta nunca é alterada daqui. */
const MetaOficial = () => {
  const [from, setFrom] = useState(() => daysAgoBr(29)); const [to, setTo] = useState(() => todayBr());
  const [source, setSource] = useState<"real" | "simulado">("real"); const [onlyDiv, setOnlyDiv] = useState(false); const [limit, setLimit] = useState(30);
  const [confirmSim, setConfirmSim] = useState(""); const [confirmClear, setConfirmClear] = useState("");
  const ov = useMetaOverview(); const cmp = useMetaCompare(from, to, source); const sync = usePricingSync(); const sim = useMetaSimulate(); const clear = useMetaSimulateClear(); const saveSet = useMetaSettingsSave(); const [m, msg] = useMsg();
  const o = ov.data; const c = cmp.data; const conn = o ? META_CONNECTION[o.connection] : null; const valid = !!from && !!to && from <= to;
  const [tolPct, setTolPct] = useState<string | null>(null); const [tolAbs, setTolAbs] = useState<string | null>(null);
  const rows = (c?.rows ?? []).filter((r) => !onlyDiv || r.status === "divergente" || r.status === "sem_meta" || r.status === "sem_interno");
  const doSync = () => { msg.clear(); sync.mutate({ from, to }, { onSuccess: (r) => msg.ok(`Leitura concluída: ${fmtInt(asRes(r).rows ?? 0)} linhas atualizadas (somente leitura; nada foi alterado na Meta).`), onError: (e) => msg.err(errText(e as Error)) }); };
  const saveTolerance = () => {
    if (!o) return; const pct = Number((tolPct ?? String(o.settings.tolerance_pct)).replace(",", ".")); const abs = Math.round(Number((tolAbs ?? String(o.settings.tolerance_abs_micros / 1_000_000)).replace(",", ".")) * 1_000_000);
    if (!Number.isFinite(pct) || !Number.isFinite(abs)) { msg.err("Confira os valores de tolerância."); return; }
    saveSet.mutate({ auto: o.settings.auto_enabled, interval: o.settings.auto_interval_hours, pct, abs }, { onSuccess: (r) => (asRes(r).ok === false ? msg.err(asRes(r).message ?? "Valores inválidos.") : msg.ok("Tolerância salva.")), onError: (e) => msg.err(errText(e as Error)) });
  };
  return (
    <section className="grid gap-4" aria-label="Dados oficiais da Meta" data-testid="meta-oficial">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-[0.9375rem] font-bold">Dados oficiais da Meta {conn && <Badge tone={conn.tone}>{conn.label}</Badge>}</h3>
          <p className="text-xs text-muted-foreground max-w-3xl">Leitura somente de consulta (análise de preços da conta do WhatsApp). O HP Chat não altera nada na Meta. Estes números servem para conferir a estimativa e a classificação do HP, e <b>não são a fatura</b>.</p></div>
        <div className="text-xs text-muted-foreground text-right" data-testid="meta-ultima">Última atualização: <b>{fmtDateTime(o?.last_ok_at)}</b>{o?.coverage?.from ? <><br />Cobre {fmtDay(o.coverage.from.slice(0, 10), true)} a {fmtDay((o.coverage.to ?? o.coverage.from).slice(0, 10), true)}</> : null}</div>
      </div>
      <Msg m={m} /><State loading={ov.isLoading} error={ov.error} />
      {o && (
        <div className="hp-card p-4 grid gap-3 text-sm" data-testid="meta-permissao">
          <div className="flex items-start gap-2"><AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-warning" /><p>{o.permission_note}</p></div>
          {o.last_run?.status === "erro" && <p className="text-danger" data-testid="meta-erro">Última tentativa com erro{o.last_run.error_code ? ` (código ${o.last_run.error_code})` : ""}: {o.last_run.error_message ?? "sem detalhes"}</p>}
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1"><span className="font-medium">De</span><input type="date" className={inputCls} value={from} max={to} onChange={(e) => setFrom(e.target.value)} data-testid="meta-de" /></label>
            <label className="grid gap-1"><span className="font-medium">Até</span><input type="date" className={inputCls} value={to} min={from} max={todayBr()} onChange={(e) => setTo(e.target.value)} data-testid="meta-ate" /></label>
            <button type="button" className={btnPrimary} disabled={!valid || sync.isPending} onClick={doSync} data-testid="meta-sincronizar"><RefreshCw size={14} aria-hidden className={`inline mr-1 ${sync.isPending ? "animate-spin" : ""}`} />{sync.isPending ? "Lendo a Meta…" : "Sincronizar com a Meta"}</button>
            <span className="text-xs text-muted-foreground">Sincronização automática: {o.settings.auto_enabled ? "ligada para esta organização (o agendador só roda com a URL e o segredo cadastrados pelo responsável técnico)" : "desligada"}. A leitura manual continua disponível.</span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div role="group" aria-label="Origem dos dados" className="inline-flex rounded-lg border border-border overflow-hidden">
          <button type="button" className={`px-3 py-1.5 ${source === "real" ? "bg-accent text-white" : ""}`} aria-pressed={source === "real"} onClick={() => setSource("real")} data-testid="meta-fonte-real">Dados da Meta ({fmtInt(o?.rows.real ?? 0)})</button>
          <button type="button" className={`px-3 py-1.5 ${source === "simulado" ? "bg-accent text-white" : ""}`} aria-pressed={source === "simulado"} onClick={() => setSource("simulado")} data-testid="meta-fonte-sim">Dados simulados ({fmtInt(o?.rows.simulated ?? 0)})</button>
        </div>
        <label className="flex items-center gap-2 min-h-9"><input type="checkbox" checked={onlyDiv} onChange={(e) => { setOnlyDiv(e.target.checked); setLimit(30); }} data-testid="meta-so-div" />Só divergências</label>
      </div>

      {source === "simulado" && <div className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm font-medium" role="status" data-testid="meta-simulado-aviso">DADOS SIMULADOS — gerados para testar esta tela. Não vêm da Meta e nunca entram na conciliação real.</div>}
      <State loading={cmp.isLoading} error={cmp.error} />
      {c && !c.has_meta && <div className="hp-card p-4 text-sm" data-testid="meta-vazio">{source === "real" ? "Nenhum dado da Meta neste período. Use “Sincronizar com a Meta” (precisa da credencial com acesso de leitura) ou veja a tela com dados simulados." : "Nenhum dado simulado neste período. Gere dados de teste abaixo."}</div>}
      {c && c.has_meta && (<>
        <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="meta-kpis">
          <Kpi label="Estimativa do HP" value={fmtMoney(c.totals.estimate_micros)} hint={`${fmtInt(c.totals.internal_messages)} mensagens`} testId="meta-k-est" />
          <Kpi label="Classificado pelo webhook" value={fmtMoney(c.totals.webhook_micros)} testId="meta-k-web" />
          <Kpi label="A Meta informou" value={c.totals.meta_micros == null ? "custo não informado" : fmtMoney(c.totals.meta_micros)} hint={c.totals.meta_micros != null && c.totals.estimate_diff_micros == null ? "total parcial: há linhas sem custo informado" : c.totals.meta_volume == null ? undefined : `${fmtInt(c.totals.meta_volume)} mensagens`} testId="meta-k-meta" />
          <Kpi label="Diferença (estimativa − Meta)" value={signedMoney(c.totals.estimate_diff_micros)} hint={`${c.totals.divergent} divergente(s) · ${c.totals.ok} dentro da tolerância`} testId="meta-k-dif" />
        </dl>
        <p className="text-xs text-muted-foreground">Tolerância: {signedPct(c.tolerance.pct).replace("+", "")} ou {fmtMoney(c.tolerance.abs_micros)} por linha. “Classificado pelo webhook” só é comparado quando todas as mensagens do dia e categoria já foram classificadas. Horário: {c.timezone}.</p>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="meta-sem-linhas">Nenhuma linha neste filtro.</p> : (
          <Table head={["Dia", "Categoria", "Mensagens HP × Meta", "Estimativa", "Webhook", "Meta", "Diferença", "%", "Situação"]} right={[2, 3, 4, 5, 6, 7]}>
            {rows.slice(0, limit).map((r) => { const st = META_STATUS[r.status]; return (
              <tr key={`${r.day}-${r.category}`} data-testid="meta-linha" data-status={r.status}>
                <Td>{fmtDay(r.day, true)}</Td><Td>{categoryLabel(r.category)}</Td>
                <Td num>{fmtInt(r.internal_messages)} × {r.meta_volume == null ? "—" : fmtInt(r.meta_volume)}</Td>
                <Td num>{fmtMoney(r.estimate_micros)}</Td>
                <Td num>{r.webhook_micros == null ? <span title={`Classificado em ${r.webhook_coverage ?? 0}% das mensagens`}>—</span> : fmtMoney(r.webhook_micros)}</Td>
                <Td num>{r.meta_micros == null ? "—" : fmtMoney(r.meta_micros)}</Td>
                <Td num>{signedMoney(r.estimate_diff_micros)}</Td><Td num>{signedPct(r.estimate_diff_pct)}</Td>
                <Td><Badge tone={st.tone}>{st.label}</Badge></Td>
              </tr>); })}
          </Table>
        )}
        {rows.length > limit && <button type="button" className={btnGhost} onClick={() => setLimit((l) => l + 50)} data-testid="meta-mais">Mostrar mais ({rows.length - limit} restantes)</button>}
      </>)}

      {o && o.history.length > 0 && (
        <div className="grid gap-2"><h4 className="text-sm font-bold">Histórico de sincronizações</h4>
          <Table head={["Quando", "Origem", "Período", "Situação", "Páginas", "Linhas", "Repetições", "Por"]} right={[4, 5, 6]}>
            {o.history.slice(0, 8).map((h) => <tr key={h.id} data-testid="meta-hist"><Td>{fmtDateTime(h.started_at)}</Td><Td>{h.mode === "simulado" ? <Badge tone="warning">simulado</Badge> : h.trigger === "automatica" ? "automática" : "manual"}</Td>
              <Td>{fmtDay(h.from, true)} a {fmtDay(h.to, true)}</Td><Td><Badge tone={META_RUN[h.status].tone}>{META_RUN[h.status].label}</Badge>{h.error_code && <span className="ml-1 text-xs text-muted-foreground">({h.error_code})</span>}</Td>
              <Td num>{fmtInt(h.pages)}</Td><Td num>{fmtInt(h.rows)}</Td><Td num>{fmtInt(h.retries)}</Td><Td>{h.by ?? "—"}</Td></tr>)}
          </Table></div>
      )}

      {o && (
        <details className="hp-card p-4 text-sm" data-testid="meta-config">
          <summary className="cursor-pointer font-medium">Tolerância e dados de teste</summary>
          <div className="grid gap-4 mt-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1"><span className="font-medium">Tolerância (%)</span><input className={inputCls} inputMode="decimal" value={tolPct ?? String(o.settings.tolerance_pct)} onChange={(e) => setTolPct(e.target.value)} data-testid="meta-tol-pct" /></label>
              <label className="grid gap-1"><span className="font-medium">Tolerância (R$ por linha)</span><input className={inputCls} inputMode="decimal" value={tolAbs ?? String(o.settings.tolerance_abs_micros / 1_000_000)} onChange={(e) => setTolAbs(e.target.value)} data-testid="meta-tol-abs" /></label>
              <button type="button" className={btnGhost} disabled={saveSet.isPending} onClick={saveTolerance} data-testid="meta-tol-salvar">Salvar tolerância</button>
            </div>
            <div className="grid gap-2 border-t border-border pt-3">
              <p className="text-xs text-muted-foreground">Dados simulados repetem o volume do HP com pequenas variações, para você ver a tela funcionando. Ficam sempre marcados como simulados e podem ser limpos sem afetar dados reais.</p>
              <div className="flex flex-wrap items-end gap-3">
                <label className="grid gap-1"><span className="font-medium">Digite SIMULAR</span><input className={inputCls} value={confirmSim} onChange={(e) => setConfirmSim(e.target.value)} data-testid="meta-sim-confirm" /></label>
                <button type="button" className={btnGhost} disabled={!valid || sim.isPending} onClick={() => { msg.clear(); sim.mutate({ confirm: confirmSim, from, to }, { onSuccess: (r) => { if (asRes(r).ok === false) msg.err(asRes(r).message ?? "Confirmação inválida."); else { msg.ok(`${fmtInt(asRes(r).rows ?? 0)} linhas simuladas geradas.`); setConfirmSim(""); setSource("simulado"); } }, onError: (e) => msg.err(errText(e as Error)) }); }} data-testid="meta-sim-gerar">Gerar dados simulados</button>
                <label className="grid gap-1"><span className="font-medium">Digite LIMPAR</span><input className={inputCls} value={confirmClear} onChange={(e) => setConfirmClear(e.target.value)} data-testid="meta-limpar-confirm" /></label>
                <button type="button" className={btnGhost} disabled={clear.isPending} onClick={() => { msg.clear(); clear.mutate(confirmClear, { onSuccess: (r) => { if (asRes(r).ok === false) msg.err(asRes(r).message ?? "Confirmação inválida."); else { msg.ok(`${fmtInt(asRes(r).removed ?? 0)} linhas simuladas removidas.`); setConfirmClear(""); } }, onError: (e) => msg.err(errText(e as Error)) }); }} data-testid="meta-sim-limpar">Limpar dados simulados</button>
              </div>
            </div>
          </div>
        </details>
      )}
    </section>
  );
};
export default MetaOficial;
