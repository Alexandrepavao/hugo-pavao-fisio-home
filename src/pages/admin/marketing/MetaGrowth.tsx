import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CheckCircle2, Copy, PlugZap, RefreshCw, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { presetRange, usePeriodFilterState } from "@/lib/period";
import { PeriodFilter } from "@/lib/PeriodFilter";
import { Badge, Msg, PageHead, State, Table, Td, btnGhost, btnPrimary, errText, type Tone } from "@/lib/ui";
import { callFn, callMarketingFn, money, num, useNote, useMktRpc, when } from "./mktApi";

/** Meta Growth (app "HP Growth"): estado da integração, teste de conexão, sincronização, leads recebidos, métricas somente leitura e histórico.
 *  Nenhuma credencial passa pelo navegador: a tela só recebe "configurado / não configurado" e identificadores públicos. */

interface Variable { name: string; secret: boolean; configured: boolean; value: string | null; invalid: boolean }
export interface FnStatus { variables: Variable[]; webhook_url: string; cron_ready: boolean }
interface Check { key: string; label: string; ok: boolean; message: string }
interface State_ { status: string; app_id: string | null; app_name: string | null; account_id: string | null; account_name: string | null; page_id: string | null; page_name: string | null; checks: Check[];
  leads_ready: boolean; webhook_subscribed: boolean | null; checked_at: string | null; webhook_verified_at: string | null; last_webhook_at: string | null }
interface LeadRow { id: string; leadgen_id: string; form_name: string | null; form_id: string | null; campaign_name: string | null; campaign_id: string | null; status: string; outcome: string | null; attempts: number; received_via: string; last_error: string | null; lead_created_at: string | null; received_at: string; person_id: string | null; next_attempt_at: string | null }
interface Run { id: string; kind: string; status: string; started_at: string; finished_at: string | null; found: number; created: number; duplicates: number; failed: number; error_message: string | null }
export interface Overview { state: State_ | null; settings: { lead_pipeline_id: string | null; lead_unit_id: string | null; tag_campaigns: boolean }; pipelines: { id: string; name: string; kind: string }[]; units: { id: string; name: string }[];
  connection: { status: string; auth_mode: string; enabled: boolean; last_sync_at: string | null; last_ok_at: string | null; last_error: string | null } | null; accounts_selected: number; metric_days: number;
  leads: { pending: number; failed: number; dead: number; done: number; last_received_at: string | null }; recent_leads: LeadRow[]; runs: Run[] }
interface MetricRow { id: string; external_id: string; name: string; campaign: string; status: string | null; account: string | null; currency: string; timezone: string | null; spend: number | null; impressions: number | null; reach: number | null; clicks: number | null; leads: number | null; ctr: number | null; cpc: number | null; cpm: number | null }
interface Metrics { rows: MetricRow[]; totals: { currency: string; spend: number | null; impressions: number | null; clicks: number | null; leads: number | null; ctr: number | null; cpc: number | null; cpm: number | null }[];
  campaigns: { id: string; name: string }[]; statuses: string[]; coverage: { ok_days: number; failed_days: number; expected_days: number } }

const STATUS: Record<string, [string, Tone]> = { not_configured: ["Não configurado", "neutral"], connected: ["Conectado", "success"], auth_error: ["Erro de autenticação", "danger"], warnings: ["Conectado com ressalvas", "warning"], untested: ["Ainda não testado", "info"] };
const RUN_KIND: Record<string, string> = { connection_test: "Teste de conexão", leads_backfill: "Recuperação de leads", leads_process: "Processamento de leads", ads_manual: "Campanhas (manual)", ads_scheduled: "Campanhas (horária)", ads_backfill: "Campanhas (histórico)", ads_reprocess: "Campanhas (reprocesso)", ads_discovery: "Contas de anúncios" };
const RUN_STATUS: Record<string, [string, Tone]> = { ok: ["Concluída", "success"], partial: ["Parcial", "warning"], error: ["Erro", "danger"], running: ["Em andamento", "info"], skipped: ["Ignorada", "neutral"] };
const LEAD_STATUS: Record<string, [string, Tone]> = { pending: ["Na fila", "info"], processing: ["Processando", "info"], done: ["No CRM", "success"], failed: ["Falhou — nova tentativa agendada", "warning"], dead: ["Falhou — reenvie manualmente", "danger"] };
const LEVEL: Record<string, string> = { campaign: "Campanha", adset: "Conjunto", ad: "Anúncio" };
const pct = (v: number | null) => (v == null ? "—" : `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`);

export default function MetaGrowth() {
  const qc = useQueryClient(); const { msg, setMsg } = useNote(); const [busy, setBusy] = useState(""); const [days, setDays] = useState(7);
  const overview = useMktRpc<Overview>("meta_growth_overview", {});
  const status = useQuery({ queryKey: ["mkt", "meta-growth-status"], retry: false, queryFn: async () => { const r = await callFn<FnStatus>("meta-growth", "status", "GET"); if (!r.ok) throw new Error("status"); return r.data; } });
  const reload = () => { qc.invalidateQueries({ queryKey: ["mkt"] }); };
  const o = overview.data; const st = o?.state ?? null;

  const missing = (status.data?.variables ?? []).filter((v) => ["META_APP_ID", "META_APP_SECRET", "META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"].includes(v.name) && !v.configured);
  const code = missing.length ? "not_configured" : st?.status ?? "untested"; const [statusLabel, statusTone] = STATUS[code] ?? [code, "neutral" as Tone];

  const run = async (label: string, fn: () => Promise<{ kind: "ok" | "err"; text: string }>) => {
    setBusy(label); setMsg(null);
    try { setMsg(await fn()); } catch (e) { setMsg({ kind: "err", text: errText(e as Error, "Não foi possível falar com a função de integração.") }); }
    setBusy(""); reload();
  };
  const fnError = (r: { status: number; data: { message?: string; error?: string } }) => ({ kind: "err" as const, text: r.data.message ?? r.data.error ?? `Falhou (${r.status}).` });

  const test = () => run("test", async () => {
    const r = await callFn<{ status: string; checks: Check[]; message?: string; error?: string }>("meta-growth", "test", "POST");
    if (!r.ok) return fnError(r);
    return { kind: r.data.status === "auth_error" || r.data.status === "not_configured" ? "err" : "ok", text: `Teste concluído: ${STATUS[r.data.status]?.[0] ?? r.data.status}.` };
  });
  const sync = () => run("sync", async () => {
    const r = await callFn<{ ads_ready: boolean; ads_message: string | null; leads: { found?: number; created?: number; attached?: number; duplicates?: number; failed?: number; error?: string | null } | null; message?: string; error?: string }>("meta-growth", "sync", "POST", { days });
    if (!r.ok) return fnError(r);
    const parts: string[] = []; let ok = true;
    const l = r.data.leads;
    if (!l) parts.push("Leads: não sincronizados (Página ou token indisponível).");
    else { parts.push(`Leads: ${l.found ?? 0} encontrado(s), ${l.created ?? 0} novo(s) no CRM, ${l.attached ?? 0} ligado(s) a cadastro existente, ${l.duplicates ?? 0} já recebido(s), ${l.failed ?? 0} falha(s).`); if (l.error) { ok = false; parts.push(l.error); } }
    if (r.data.ads_ready) {
      const a = await callMarketingFn<{ message?: string; error?: string }>("sync", "POST", {});
      if (a.ok) parts.push("Campanhas e métricas atualizadas."); else { ok = false; parts.push(`Campanhas: ${a.data.message ?? a.data.error ?? `falhou (${a.status})`}`); }
    } else { ok = false; parts.push(`Campanhas: ${r.data.ads_message ?? "conta de anúncios indisponível."}`); }
    return { kind: ok ? "ok" : "err", text: parts.join(" ") };
  });
  const processNow = () => run("process", async () => { const r = await callFn<{ processed?: number; failed?: number; message?: string; error?: string }>("meta-growth", "process", "POST"); return r.ok ? { kind: "ok", text: `Fila processada: ${r.data.processed ?? 0} lead(s) no CRM, ${r.data.failed ?? 0} falha(s).` } : fnError(r); });
  const retry = (id: string | null) => run("retry", async () => {
    const { data, error } = await supabase.rpc("meta_lead_retry", { p_id: id }); if (error) throw error;
    const r = await callFn<{ processed?: number; failed?: number; message?: string; error?: string }>("meta-growth", "process", "POST");
    return r.ok ? { kind: "ok", text: `${data} lead(s) recolocado(s) na fila; ${r.data.processed ?? 0} entrou(aram) no CRM.` } : fnError(r);
  });
  const saveSetting = (p: Record<string, unknown>) => run("settings", async () => { const { error } = await supabase.rpc("meta_growth_settings_set", { p }); if (error) throw error; return { kind: "ok", text: "Configuração dos leads salva." }; });

  const parts = o ? [
    { key: "campanhas", label: "Campanhas", on: !!o.connection && o.connection.status === "active" && o.accounts_selected > 0, off: "Use “Sincronizar agora” para ativar a conta." },
    { key: "metricas", label: "Métricas", on: o.metric_days > 0, off: "Nenhum dia importado ainda." },
    { key: "leads", label: "Leads", on: !!st?.leads_ready && (!!st.webhook_subscribed || !!st.last_webhook_at), off: st?.leads_ready ? "Recuperação manual disponível; o webhook ainda não está assinado." : "Faltam Página, permissões ou o token de verificação." },
  ] : [];

  return (
    <div data-testid="meta-growth">
      <PageHead eyebrow="Marketing" title="Meta Growth" hint="App HP Growth: leads dos formulários da Meta no CRM e métricas de anúncios em somente leitura. O Hub não altera campanhas e não envia mensagens."
        actions={<>
          <button type="button" className={btnGhost} disabled={!!busy || !status.data} onClick={test} data-testid="meta-test"><PlugZap size={14} aria-hidden /> {busy === "test" ? "Testando…" : "Testar conexão"}</button>
          <label className="flex items-center gap-2 text-sm">Leads dos últimos
            <select className="hp-input !w-auto" aria-label="Dias de leads a recuperar" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d} dia(s)</option>)}</select></label>
          <button type="button" className={btnPrimary} disabled={!!busy || !status.data || missing.length > 0} onClick={sync} data-testid="meta-sync"><RefreshCw size={14} aria-hidden /> {busy === "sync" ? "Sincronizando…" : "Sincronizar agora"}</button>
        </>} />
      <Msg m={msg} />
      <State loading={overview.isLoading} error={overview.error} />
      {status.isError && <div className="hp-card p-4 mb-4 text-sm" role="alert">Não foi possível consultar a função <code>meta-growth</code>: ela pode não estar publicada neste ambiente ou não aceitar esta origem.</div>}

      {o && (<>
        <section className="hp-card p-5 mb-5" aria-label="Situação da integração" data-testid="meta-status">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-bold">Situação</h3><Badge tone={statusTone}>{statusLabel}</Badge></div>
          <dl className="grid gap-x-6 gap-y-2 text-[13px] mt-3 sm:grid-cols-3">
            <div><dt className="text-muted-foreground">Aplicativo</dt><dd>{st?.app_name ?? "—"}{st?.app_id && <span className="block text-xs text-muted-foreground">{st.app_id}</span>}</dd></div>
            <div><dt className="text-muted-foreground">Conta de anúncios</dt><dd>{st?.account_name ?? "—"}{st?.account_id && <span className="block text-xs text-muted-foreground">{st.account_id}</span>}</dd></div>
            <div><dt className="text-muted-foreground">Página</dt><dd>{st?.page_name ?? "—"}{st?.page_id && <span className="block text-xs text-muted-foreground">{st.page_id}</span>}</dd></div>
            <div><dt className="text-muted-foreground">Último teste</dt><dd>{when(st?.checked_at)}</dd></div>
            <div><dt className="text-muted-foreground">Última sincronização</dt><dd>{o.runs.find((r) => r.kind !== "connection_test") ? <>{when(o.runs.find((r) => r.kind !== "connection_test")!.started_at)} · {RUN_STATUS[o.runs.find((r) => r.kind !== "connection_test")!.status]?.[0]}</> : "nunca"}</dd></div>
            <div><dt className="text-muted-foreground">Último aviso do webhook</dt><dd>{when(st?.last_webhook_at)}</dd></div>
          </dl>
          <ul className="flex flex-wrap gap-2 mt-4" aria-label="Partes ativas">
            {parts.map((p) => <li key={p.key} data-testid={`meta-part-${p.key}`} title={p.on ? "" : p.off}><Badge tone={p.on ? "success" : "neutral"}>{p.label}: {p.on ? "ativo" : "inativo"}</Badge></li>)}
          </ul>
          {parts.filter((p) => !p.on).map((p) => <p key={p.key} className="text-xs text-muted-foreground mt-1">{p.label}: {p.off}</p>)}
          {o.connection?.last_error && <p className="mt-2 text-[13px]" role="alert" style={{ color: "hsl(var(--destructive))" }}><b>Último erro das campanhas:</b> {o.connection.last_error}</p>}
          {!!st?.checks?.length && <ul className="mt-4 grid gap-1.5" aria-label="Resultado do último teste">
            {st.checks.map((c) => <li key={c.key} className="flex items-start gap-2 text-[13px]">{c.ok ? <CheckCircle2 size={15} aria-label="ok" style={{ color: "hsl(var(--success))" }} className="mt-0.5 shrink-0" /> : <XCircle size={15} aria-label="falhou" style={{ color: "hsl(var(--destructive))" }} className="mt-0.5 shrink-0" />}<span><b>{c.label}.</b> {c.message}</span></li>)}
          </ul>}
        </section>

        {status.data && <section className="hp-card p-5 mb-5" aria-label="Configuração do servidor" data-testid="meta-config">
          <h3 className="text-base font-bold">Configuração do servidor</h3>
          <p className="text-[13px] text-muted-foreground mt-1">Cadastrada em <b>Supabase → Edge Functions → Secrets</b>. Os segredos nunca são exibidos nem podem ser editados por aqui. Passo a passo em <code>docs/meta-growth.md</code>.</p>
          <Table head={["Variável", "Situação", "Valor"]}>
            {status.data.variables.map((v) => <tr key={v.name}><Td><code>{v.name}</code></Td><Td><Badge tone={v.configured ? "success" : v.invalid ? "danger" : "warning"}>{v.configured ? "Configurada" : v.invalid ? "Formato inválido" : "Ausente"}</Badge></Td>
              <Td className="text-[13px]">{v.secret ? (v.configured ? "•••••••• (oculto)" : "—") : v.value ?? "—"}</Td></tr>)}
          </Table>
          <h4 className="text-sm font-bold mt-4">Webhook de leads (cadastrar no painel da Meta)</h4>
          <p className="flex items-center gap-2 mt-1 text-[13px]"><code className="break-all" data-testid="meta-webhook-url">{status.data.webhook_url}</code>
            <button type="button" className="text-accent" aria-label="Copiar URL do webhook" onClick={() => navigator.clipboard?.writeText(status.data!.webhook_url)}><Copy size={14} /></button></p>
          <p className="text-xs text-muted-foreground mt-1">Objeto <b>Page</b>, campo <b>leadgen</b>. O token de verificação é o mesmo valor salvo em <code>META_WEBHOOK_VERIFY_TOKEN</code>. {st?.webhook_verified_at ? `Verificado pela Meta em ${when(st.webhook_verified_at)}.` : "A Meta ainda não fez a verificação."}{status.data.cron_ready ? "" : " Falta MKT_SYNC_SECRET para as retentativas automáticas."}</p>
        </section>}

        <section className="hp-card p-5 mb-5" aria-label="Leads da Meta" data-testid="meta-leads">
          <h3 className="text-base font-bold">Leads da Meta no CRM</h3>
          <p className="text-[13px] text-muted-foreground mt-1">Entram com origem <b>Meta Ads</b> no <Link className="text-accent hover:underline" to="/admin/crm">CRM</Link>. Nenhum consentimento de marketing é presumido e nenhuma mensagem é enviada.</p>
          <div className="grid gap-3 sm:grid-cols-3 mt-3">
            <label className="text-sm">Funil de entrada
              <select className="hp-input w-full" aria-label="Funil de entrada" value={o.settings.lead_pipeline_id ?? ""} disabled={!!busy} onChange={(e) => saveSetting({ lead_pipeline_id: e.target.value })}>
                <option value="">Padrão (pacientes)</option>{o.pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="text-sm">Unidade
              <select className="hp-input w-full" aria-label="Unidade dos leads" value={o.settings.lead_unit_id ?? ""} disabled={!!busy} onChange={(e) => saveSetting({ lead_unit_id: e.target.value })}>
                <option value="">Sem unidade definida</option>{o.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
            <label className="flex items-end gap-2 text-sm pb-2"><input type="checkbox" checked={o.settings.tag_campaigns} disabled={!!busy} onChange={(e) => saveSetting({ tag_campaigns: e.target.checked })} /> Criar etiqueta com o nome da campanha</label>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-4">
            <Badge tone="success">{o.leads.done} no CRM</Badge><Badge tone="info">{o.leads.pending} na fila</Badge><Badge tone={o.leads.failed ? "warning" : "neutral"}>{o.leads.failed} aguardando nova tentativa</Badge><Badge tone={o.leads.dead ? "danger" : "neutral"}>{o.leads.dead} sem sucesso</Badge>
            {o.leads.pending + o.leads.failed > 0 && <button type="button" className={btnGhost} disabled={!!busy} onClick={processNow}>Processar fila agora</button>}
            {o.leads.failed + o.leads.dead > 0 && <button type="button" className={btnGhost} disabled={!!busy} onClick={() => retry(null)}>Tentar de novo os que falharam</button>}
          </div>
          {o.recent_leads.length > 0 && <div className="mt-3"><Table head={["Recebido", "Formulário", "Campanha", "Via", "Situação", ""]}>
            {o.recent_leads.map((l) => { const [label, tone] = LEAD_STATUS[l.status] ?? [l.status, "neutral" as Tone]; return (
              <tr key={l.id}><Td>{when(l.received_at)}<span className="block text-xs text-muted-foreground">id {l.leadgen_id}</span></Td><Td className="text-[13px]">{l.form_name ?? l.form_id ?? "—"}</Td><Td className="text-[13px]">{l.campaign_name ?? l.campaign_id ?? "—"}</Td>
                <Td className="text-[13px]">{l.received_via === "webhook" ? "Webhook" : "Sincronização"}</Td><Td><Badge tone={tone}>{label}</Badge>{l.last_error && l.status !== "done" && <span className="block text-xs text-muted-foreground">{l.last_error}</span>}</Td>
                <Td>{l.status === "failed" || l.status === "dead" ? <button type="button" className="text-accent hover:underline text-sm" disabled={!!busy} onClick={() => retry(l.id)}>Tentar de novo</button> : null}</Td></tr>); })}
          </Table></div>}
        </section>

        <MetricsSection />

        <h3 className="text-base font-bold mb-2">Histórico de execuções</h3>
        <Table head={["Quando", "Tipo", "Situação", "Encontrados", "Novos", "Repetidos", "Falhas", "Detalhe"]} right={[3, 4, 5, 6]}>
          {o.runs.length === 0 && <tr><Td className="text-muted-foreground">Nenhuma execução ainda.</Td>{Array.from({ length: 7 }, (_, i) => <Td key={i}>{""}</Td>)}</tr>}
          {o.runs.map((r) => { const [label, tone] = RUN_STATUS[r.status] ?? [r.status, "neutral" as Tone]; return (
            <tr key={r.id}><Td>{when(r.started_at)}</Td><Td>{RUN_KIND[r.kind] ?? r.kind}</Td><Td><Badge tone={tone}>{label}</Badge></Td><Td num>{r.found}</Td><Td num>{r.created}</Td><Td num>{r.duplicates}</Td><Td num>{r.failed}</Td><Td className="text-[12.5px]">{r.error_message ?? "—"}</Td></tr>); })}
        </Table>
      </>)}
    </div>
  );
}

/** Métricas armazenadas (somente leitura). Valores de moedas diferentes não são somados e alcance não se soma entre dias. */
function MetricsSection() {
  const period = usePeriodFilterState(); const range = period.preset === "personalizado" ? period.custom : presetRange(period.preset);
  const [level, setLevel] = useState("campaign"); const [campaign, setCampaign] = useState(""); const [state, setState] = useState("");
  const q = useMktRpc<Metrics>("meta_growth_metrics", { p_from: range.from, p_to: range.to, p_level: level, p_campaign: campaign || null, p_status: state || null });
  const key = `${range.from}|${range.to}|${level}`; const [reach, setReach] = useState<{ key: string; values: Record<string, number>; error?: string } | null>(null);
  const fetched = reach?.key === key ? reach : null; const d = q.data;
  const askReach = async () => {
    const r = await callFn<{ reach?: Record<string, number>; message?: string; error?: string }>("meta-growth", "reach", "POST", { from: range.from, to: range.to, level }).catch(() => null);
    setReach({ key, values: r?.data.reach ?? {}, error: r?.ok ? undefined : r?.data.message ?? "Não foi possível consultar o alcance." });
  };
  const extra = (
    <div className="grid gap-2">
      <label className="text-xs">Nível<select className="hp-input w-full" aria-label="Nível" value={level} onChange={(e) => { setLevel(e.target.value); setState(""); }}>{Object.entries(LEVEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="text-xs">Campanha<select className="hp-input w-full" aria-label="Campanha" value={campaign} onChange={(e) => setCampaign(e.target.value)}><option value="">Todas</option>{(d?.campaigns ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="text-xs">Situação<select className="hp-input w-full" aria-label="Situação" value={state} onChange={(e) => setState(e.target.value)}><option value="">Todas</option>{(d?.statuses ?? []).map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
    </div>);
  const active = [level !== "campaign" ? LEVEL[level] : "", campaign ? "1 campanha" : "", state].filter(Boolean);
  return (
    <section className="mb-5" aria-label="Métricas dos anúncios" data-testid="meta-metrics">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
        <h3 className="text-base font-bold">Métricas dos anúncios</h3>
        <PeriodFilter preset={period.preset} from={range.from} to={range.to} onPreset={period.onPreset} onFrom={period.onFrom} onTo={period.onTo}
          onClear={() => { period.onClear(); setLevel("campaign"); setCampaign(""); setState(""); }} extra={extra} extraCount={active.length} extraSummary={active.join(" · ")} />
      </div>
      <State loading={q.isLoading} error={q.error} />
      {d && <>
        <p className="text-xs text-muted-foreground mb-2">{d.coverage.ok_days} de {d.coverage.expected_days} dia(s) importado(s){d.coverage.failed_days ? ` · ${d.coverage.failed_days} com falha` : ""}. Datas no fuso da conta de anúncios; valores na moeda da conta. “Leads” é o total informado pela Meta, que pode diferir dos leads do CRM.
          {range.from !== range.to && d.rows.length > 0 && <> <button type="button" className="text-accent hover:underline" onClick={askReach}>Consultar alcance do período na Meta</button></>}</p>
        {fetched?.error && <p className="text-xs mb-2" role="alert" style={{ color: "hsl(var(--destructive))" }}>{fetched.error}</p>}
        <Table head={[LEVEL[level], "Situação", "Gasto", "Impressões", "Alcance", "Cliques", "CTR", "CPC", "CPM", "Leads (Meta)"]} right={[2, 3, 4, 5, 6, 7, 8, 9]}>
          {d.rows.length === 0 && <tr><Td className="text-muted-foreground">Sem métricas para os filtros escolhidos.</Td>{Array.from({ length: 9 }, (_, i) => <Td key={i}>{""}</Td>)}</tr>}
          {d.rows.map((r) => <tr key={`${r.id}-${r.currency}`}><Td><b>{r.name}</b><span className="block text-xs text-muted-foreground">{level === "campaign" ? r.account : r.campaign}{r.timezone ? ` · ${r.timezone}` : ""}</span></Td><Td className="text-[13px]">{r.status ?? "—"}</Td>
            <Td num>{money(r.spend, r.currency)}</Td><Td num>{num(r.impressions)}</Td><Td num>{num(r.reach ?? fetched?.values[r.external_id])}</Td><Td num>{num(r.clicks)}</Td><Td num>{pct(r.ctr)}</Td><Td num>{money(r.cpc, r.currency)}</Td><Td num>{money(r.cpm, r.currency)}</Td><Td num>{num(r.leads)}</Td></tr>)}
          {d.rows.length > 0 && d.totals.map((t) => <tr key={t.currency} data-testid="meta-total"><Td><b>Total ({t.currency})</b></Td><Td>{""}</Td><Td num><b>{money(t.spend, t.currency)}</b></Td><Td num>{num(t.impressions)}</Td><Td num>—</Td><Td num>{num(t.clicks)}</Td><Td num>{pct(t.ctr)}</Td><Td num>{money(t.cpc, t.currency)}</Td><Td num>{money(t.cpm, t.currency)}</Td><Td num>{num(t.leads)}</Td></tr>)}
        </Table>
      </>}
    </section>
  );
}
