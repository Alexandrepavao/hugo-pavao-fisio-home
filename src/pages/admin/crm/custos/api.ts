import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { callFn } from "../../marketing/mktApi";
import type { BudgetProjection, Preview, Projection, StatementRow } from "./format";

/** Tipos do que as funções do banco devolvem (migration 259). Valores monetários em "micros" (1 R$ = 1.000.000). */
export interface CostSum { micros: number; free: number; charged: number; unknown: number; not_charged: number; total: number }
export interface DayRow { day: string; classificado: number; estimado: number; free: number; charged: number; unknown: number }
export interface CategoryRow { category: string; n: number; micros: number; free: number; unknown: number }
export interface FreeTier { account_id: string; label: string; phone: string | null; unit: string; limit: number; used: number; meta_free: number; month: string }
export interface Overview {
  timezone: string; currency: string; today: string; period: { from: string; to: string };
  billing: { currency: string; currency_source: "assumida" | "meta" | "manual"; timezone: string; timezone_source: "assumida" | "meta" | "manual"; meta_timezone_id: string | null; verified_at: string | null } | null;
  kpi: { today: CostSum; yesterday: CostSum; week: CostSum; month: CostSum; prev_month_same_days: CostSum; prev_month: CostSum };
  budget: { amount_micros: number; spent_micros: number; balance_micros: number; percent: number; at_limit: "avisar"; alerts: { threshold: number; reached_at: string; percent: number }[] } | null;
  projection: Projection | null; free_tier: FreeTier[]; period_totals: CostSum;
  by_level: { estimado: { n: number; micros: number }; classificado: { n: number; micros: number }; desconhecido: { n: number }; nao_cobrada: { n: number }; conciliado: { available: false }; faturado: { available: false } };
  by_category: CategoryRow[]; daily: DayRow[];
  averages: { conversations: number; per_conversation: number | null; leads: number; per_lead: number | null; patients: number; per_patient: number | null };
  issues: number; filters: { units: { id: string; name: string }[]; attendants: { id: string; name: string }[] };
}
export interface BreakdownRow { key: string | null; label: string; n: number; free: number; charged: number; unknown: number; micros: number; conversations: number }
export type Dim = "attendant" | "unit" | "conversation" | "lead";
export interface RateRow { id: string; source_id: string; currency: string; market: string; category: string; rate_type: "list" | "tier"; tier_from: number; tier_to: number | null; price_micros: number; valid_from: string; valid_to: string | null; current: boolean; future: boolean }
export interface RateSource { id: string; kind: string; currency: string; file_name: string; sha256: string; origin_url: string | null; effective_from: string; retrieved_on: string; note: string | null }
export interface RatesOverview { today: string; sources: RateSource[]; rates: RateRow[]; markets: { prefix: string; market: string }[] }
export interface BudgetInfo {
  current: { amount_micros: number; currency: string; at_limit: string; since: string } | null;
  history: { amount_micros: number; currency: string; note: string | null; at: string; by: string | null }[];
  recipients: { user_id: string; name: string }[]; recipients_default: boolean; candidates: { user_id: string; name: string }[];
  alerts: { id: string; month: string; threshold: number; percent: number; spent_micros: number; budget_micros: number; reached_at: string; read: boolean }[];
}
export interface BillingInfo { account: { currency: string; currency_source: "assumida" | "meta" | "manual"; billing_timezone: string; timezone_source: "assumida" | "meta" | "manual"; meta_timezone_id: string | null; free_tier_monthly: number; verified_at: string | null } | null; fx: { from_currency: string; rate: number; source: string; quoted_on: string } | null }
export interface PendingAlert { id: string; threshold: number; percent: number; spent_micros: number; budget_micros: number; reached_at: string; month: string; label?: string; scope?: "org" | "unit" | "account"; scope_name?: string | null }
export interface ScopeRow { scope_type: "unit" | "account"; scope_id: string; name: string | null; amount_micros: number; since: string; spent_micros: number; alerts: { threshold: number; label: string; reached_at: string; percent: number }[] }
export interface ScopesInfo {
  month: string; scopes: ScopeRow[]; history: { scope_type: string; scope_id: string; removed: boolean; amount_micros: number | null; note: string | null; at: string; by: string | null; name: string | null }[];
  options: { units: { id: string; name: string }[]; accounts: { id: string; name: string }[] };
}
export interface NotifyInfo {
  email_enabled: boolean; delivery: "simulada"; delivery_note: string; counts: Record<string, number> | null;
  outbox: { id: string; status: "pendente" | "simulado" | "enviado" | "falha" | "ignorado"; subject: string; body: string; created_at: string; processed_at: string | null; threshold: number; label: string; scope: string; recipient: string }[];
}
export interface Filters { from?: string; to?: string; unit?: string; user?: string }
/** Filtros completos da Central (02.6.2): valem para Consumo, Mensagens e exportação. Vazio = sem filtro. */
export interface CostFilters extends Filters { account?: string; category?: string; charge?: string; status?: string; origin?: string }
export interface FilterLists { units: { id: string; name: string }[]; attendants: { id: string; name: string }[]; accounts: { id: string; name: string; phone: string | null; unit_id: string }[]; origins: string[] }
interface Cnt { micros: number; total: number; free: number; charged: number; unknown: number; not_charged: number; delivered: number; read: number; failed: number; conversations: number; leads: number; patients: number; patients_micros: number }
export interface Consumption {
  timezone: string; period: { from: string; to: string; days: number }; previous: { from: string; to: string };
  current: Cnt; prev: { micros: number; total: number; charged: number; conversations: number };
  kpi: Record<"today" | "yesterday" | "d7" | "d30" | "month" | "prev_month" | "prev_month_same_days", { micros: number; total: number; charged: number; unknown: number }>;
  daily: { day: string; micros: number; n: number; charged: number }[];
  month_cumulative: { month: string; days_in_month: number; budget_micros: number | null; series: { day: string; micros: number; cumulative: number; pace: number | null }[] };
  by_hour: { hour: number; micros: number; n: number }[]; by_weekday: { dow: number; micros: number; n: number }[]; by_category: { category: string; n: number; micros: number; free: number; unknown: number }[];
  average_per_day: number | null; average_per_charged: number | null; average_per_conversation: number | null; average_per_lead: number | null; average_per_patient: number | null;
}
export interface Statement { period: { from: string; to: string }; total: number; rows: StatementRow[] }

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args); if (error) throw error; return data as T;
}
const full = (x: CostFilters) => ({ from: x.from, to: x.to, unit: x.unit || undefined, user: x.user || undefined, account: x.account || undefined, category: x.category || undefined, charge: x.charge || undefined, status: x.status || undefined, origin: x.origin || undefined });
const f = (x: Filters) => ({ p_from: x.from ?? null, p_to: x.to ?? null, p_unit: x.unit || null, p_user: x.user || null });

export const useOverview = (x: Filters) => useQuery({ queryKey: ["chat-costs", "overview", x], retry: false, refetchInterval: 60_000, queryFn: () => rpc<Overview>("chat_costs_overview", f(x)) });
export const useBreakdown = (dim: Dim, x: Filters, enabled = true) => useQuery({ queryKey: ["chat-costs", "breakdown", dim, x], enabled, retry: false, queryFn: () => rpc<BreakdownRow[]>("chat_costs_breakdown", { p_dim: dim, ...f(x) }) });
export const useCostFilters = () => useQuery({ queryKey: ["chat-costs", "filters"], retry: false, staleTime: 60_000, queryFn: () => rpc<FilterLists>("chat_costs_filters") });
export const useConsumption = (x: CostFilters, enabled = true) => useQuery({ queryKey: ["chat-costs", "consumption", x], enabled, retry: false, refetchInterval: 60_000, queryFn: () => rpc<Consumption>("chat_costs_consumption", { p: full(x) }) });
export const PAGE = 50;
export const useStatement = (x: CostFilters, page: number, enabled = true) => useQuery({ queryKey: ["chat-costs", "statement", x, page], enabled, retry: false, placeholderData: (prev) => prev,
  queryFn: () => rpc<Statement>("chat_costs_statement", { p: full(x), p_limit: PAGE, p_offset: page * PAGE }) });
/** Exporta TODAS as linhas do filtro (até 20 mil) e registra a exportação na auditoria (só filtros e quantidade, nunca o conteúdo). */
export async function exportStatement(x: CostFilters): Promise<Statement> {
  const r = await rpc<Statement>("chat_costs_statement", { p: full(x), p_limit: 20000, p_offset: 0 });
  await rpc<void>("chat_costs_export_log", { p: full(x), p_rows: r.rows.length });
  return r;
}
export const useProjection = (enabled = true) => useQuery({ queryKey: ["chat-costs", "projection"], enabled, retry: false, refetchInterval: 120_000, queryFn: () => rpc<BudgetProjection>("chat_budget_projection") });
export const useScopes = (enabled = true) => useQuery({ queryKey: ["chat-costs", "scopes"], enabled, retry: false, queryFn: () => rpc<ScopesInfo>("chat_budget_scopes_get") });
export const useNotify = (enabled = true) => useQuery({ queryKey: ["chat-costs", "notify"], enabled, retry: false, queryFn: () => rpc<NotifyInfo>("chat_notify_get") });
export const useRates = (enabled = true) => useQuery({ queryKey: ["chat-costs", "rates"], enabled, retry: false, queryFn: () => rpc<RatesOverview>("chat_rates_overview") });
export const useBudget = (enabled = true) => useQuery({ queryKey: ["chat-costs", "budget"], enabled, retry: false, queryFn: () => rpc<BudgetInfo>("chat_budget_get") });
export const useBilling = (enabled = true) => useQuery({ queryKey: ["chat-costs", "billing"], enabled, retry: false, queryFn: () => rpc<BillingInfo>("chat_billing_get") });
/** Prévia de custo no compositor: some em silêncio se não houver acesso (quem não é administrador, conta não configurada). */
export const useCostPreview = (conversationId: string, kind: "text" | "template", template: string | null, enabled: boolean) =>
  useQuery({ queryKey: ["chat-cost-preview", conversationId, kind, template], enabled, retry: false, staleTime: 30_000, queryFn: () => rpc<Preview>("chat_cost_preview", { p_conversation: conversationId, p_kind: kind, p_template: template }) });
export const usePendingAlerts = (enabled: boolean) => useQuery({ queryKey: ["chat-costs", "alerts-pending"], enabled, retry: false, refetchInterval: 120_000, queryFn: () => rpc<PendingAlert[]>("chat_budget_alerts_pending") });

type Res = { ok?: boolean; reason?: string; message?: string; [k: string]: unknown };
/** Mutação que devolve {ok, message}: mensagem de negócio vira erro legível. */
function useAction<A>(fn: (a: A) => Promise<Res | void>, keys: string[][]) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: async (a: A) => { const r = await fn(a); if (r && r.ok === false) throw Object.assign(new Error(r.message ?? "Não foi possível concluir."), { reason: r.reason }); return r; }, onSuccess: () => { for (const k of keys) void qc.invalidateQueries({ queryKey: k }); } });
}
export const useBudgetSave = () => useAction((a: { amount: number; note: string }) => rpc<Res>("chat_budget_save", { p_amount: a.amount, p_note: a.note || null }), [["chat-costs"]]);
export const useRecipientsSave = () => useAction((users: string[]) => rpc<Res>("chat_budget_recipients_save", { p_users: users }), [["chat-costs", "budget"]]);
export const useAlertRead = () => useAction((id: string) => rpc<void>("chat_budget_alert_read", { p_alert: id }), [["chat-costs", "alerts-pending"], ["chat-costs", "budget"]]);
export interface TzCheck { meta_id: string | null; meta_name?: string; iana?: string; billing_timezone?: string; matches: boolean; confirmed: boolean; source?: string }
export const useTzCheck = (enabled = true) => useQuery({ queryKey: ["chat-costs", "billing", "tz"], enabled, retry: false, queryFn: () => rpc<TzCheck>("chat_billing_timezone_check") });
export const useTzConfirm = () => useAction(() => rpc<Res>("chat_billing_timezone_confirm"), [["chat-costs"]]);
export const useBillingSave = () => useAction((a: { currency: string; timezone: string }) => rpc<Res>("chat_billing_save", { p_currency: a.currency, p_timezone: a.timezone, p_meta_timezone_id: null, p_source: "manual" }), [["chat-costs"]]);
export const useFxSave = () => useAction((a: { from: string; rate: number; source: string; on: string }) => rpc<Res>("chat_fx_save", { p_from: a.from, p_rate: a.rate, p_source: a.source, p_quoted_on: a.on }), [["chat-costs", "billing"]]);
export const useReprocess = () => useAction(() => rpc<Res>("chat_cost_reprocess_unknown"), [["chat-costs"]]);
export const useMetaSync = () => useAction(async () => {
  const r = await callFn<{ ok?: boolean; message?: string; currency?: string; error?: string }>("hp-chat", "billing/sync", "POST");
  if (!r.ok) throw new Error(r.data?.message ?? r.data?.error ?? "Não foi possível consultar a Meta.");
  return r.data as Res;
}, [["chat-costs"]]);
export const useScopeSave = () => useAction((a: { type: "unit" | "account"; scope: string; amount: number; note: string }) => rpc<Res>("chat_budget_scope_save", { p_type: a.type, p_scope: a.scope, p_amount: a.amount, p_note: a.note || null }), [["chat-costs", "scopes"], ["chat-costs", "alerts-pending"], ["chat-costs", "notify"]]);
export const useScopeRemove = () => useAction((a: { type: "unit" | "account"; scope: string; note: string }) => rpc<Res>("chat_budget_scope_remove", { p_type: a.type, p_scope: a.scope, p_note: a.note || null }), [["chat-costs", "scopes"]]);
export const useNotifySave = () => useAction((on: boolean) => rpc<Res>("chat_notify_save", { p_email_enabled: on }), [["chat-costs", "notify"]]);
export const useNotifySimulate = () => useAction(() => rpc<Res>("chat_notify_simulate"), [["chat-costs", "notify"]]);

/** ---------- 02.6.4 · dados oficiais da Meta (migration 262). Somente leitura na Meta; dados simulados são sempre marcados. */
export type MetaStatus = "ok" | "divergente" | "sem_meta" | "sem_interno" | "sem_custo_meta";
export interface MetaRun { id: string; mode: "real" | "simulado"; trigger: "manual" | "automatica"; from: string; to: string; status: "em_andamento" | "ok" | "parcial" | "erro"; pages: number; rows: number; retries: number; http_status: number | null; error_code: string | null; error_message: string | null; started_at: string; finished_at: string | null; by: string | null }
export interface MetaOverview {
  connection: "nunca_sincronizado" | "erro" | "sincronizando" | "ok"; last_ok_at: string | null;
  last_run: { status: string; at: string; error_code: string | null; error_message: string | null; http_status: number | null } | null;
  rows: { real: number; simulated: number }; coverage: { from: string | null; to: string | null } | null;
  settings: { auto_enabled: boolean; auto_interval_hours: number; tolerance_pct: number; tolerance_abs_micros: number }; history: MetaRun[]; permission_note: string;
}
export interface MetaCompareRow {
  day: string; category: string; internal_messages: number; meta_volume: number | null; estimate_micros: number; webhook_micros: number | null; webhook_coverage: number | null; meta_micros: number | null;
  estimate_diff_micros: number | null; estimate_diff_pct: number | null; webhook_diff_micros: number | null; webhook_diff_pct: number | null; status: MetaStatus;
}
export interface MetaCompare {
  source: "real" | "simulado"; simulated: boolean; has_meta: boolean; period: { from: string; to: string }; timezone: string; tolerance: { pct: number; abs_micros: number };
  totals: { estimate_micros: number; webhook_micros: number; meta_micros: number | null; meta_volume: number | null; internal_messages: number; divergent: number; without_meta: number; without_internal: number; ok: number; estimate_diff_micros: number | null };
  rows: MetaCompareRow[];
}
export const useMetaOverview = (enabled = true) => useQuery({ queryKey: ["chat-costs", "meta", "overview"], enabled, retry: false, queryFn: () => rpc<MetaOverview>("chat_meta_sync_overview") });
export const useMetaCompare = (from: string, to: string, source: "real" | "simulado", enabled = true) =>
  useQuery({ queryKey: ["chat-costs", "meta", "compare", from, to, source], enabled: enabled && !!from && !!to && from <= to, retry: false, queryFn: () => rpc<MetaCompare>("chat_meta_compare", { p_from: from, p_to: to, p_source: source }) });
export const usePricingSync = () => useAction(async (a: { from: string; to: string }) => {
  const r = await callFn<{ ok?: boolean; status?: string; rows?: number; message?: string; error?: string }>("hp-chat", "billing/pricing-sync", "POST", { from: a.from, to: a.to, granularity: "DAILY" });
  if (!r.ok) throw new Error(r.data?.message ?? r.data?.error ?? "Não foi possível consultar a Meta.");
  return r.data as Res;
}, [["chat-costs", "meta"]]);
export const useMetaSimulate = () => useAction((a: { confirm: string; from: string; to: string }) => rpc<Res>("chat_meta_simulate", { p_confirm: a.confirm, p_from: a.from, p_to: a.to }), [["chat-costs", "meta"]]);
export const useMetaSimulateClear = () => useAction((confirm: string) => rpc<Res>("chat_meta_simulate_clear", { p_confirm: confirm }), [["chat-costs", "meta"]]);
export const useMetaSettingsSave = () => useAction((a: { auto: boolean; interval: number; pct: number; abs: number }) => rpc<Res>("chat_meta_settings_save", { p_auto: a.auto, p_interval: a.interval, p_tolerance_pct: a.pct, p_tolerance_abs_micros: a.abs }), [["chat-costs", "meta"]]);

/** ---------- 02.7 · conciliação financeira (migration 263). Valores em micros, em reais (BRL), salvo onde dito. */
export interface ReconRow { period: string; status: string; closed: boolean; estimate_micros: number; classified_micros: number; classified_coverage_pct: number | null; meta_micros: number | null; invoice_count: number; invoiced_net_micros: number; invoiced_total_micros: number; taxes_micros: number; adjustments_micros: number; remaining_micros: number | null; pending: string[]; proposal_status: string | null; closed_at: string | null; closed_by: string | null; reopened_count: number }
export interface ReconCalc {
  period: string; status: string; closed: boolean; review_flag: boolean; timezone: string;
  ledger: { messages: number; estimate_micros: number; classified_micros: number; classified_messages: number; classified_coverage_pct: number | null; reference_micros: number; unknown_messages: number };
  meta: { rows: number; cost_micros: number | null; volume: number; incomplete: boolean };
  invoices: { count: number; numbers: string[]; original_micros: number; credits_micros: number; adjustments_micros: number; net_micros: number; taxes_micros: number; total_micros: number; covered_days: number; days: number; partial: boolean; due_date: string | null };
  window: { messages: number; estimate_micros: number; reference_micros: number }; adjustments_micros: number; remaining_micros: number | null; tolerance_micros: number; within_tolerance: boolean; pending: string[]; closed_at?: string; closed_note?: string | null;
}
export interface ReconDetail { calc: ReconCalc; adjustments: { id: string; kind: string; amount_micros: number; reason: string; at: string; by: string | null }[]; events: { event: string; from: string | null; to: string | null; note: string | null; at: string; by: string | null }[] }
export interface InvoiceRow { id: string; account: string; number: string; period_from: string; period_to: string; competence: string; issue_date: string | null; due_date: string | null; currency: string; original_micros: number; taxes_micros: number; credits_micros: number; adjustments_micros: number; total_micros: number; fx_rate: number; fx_source: string | null; fx_date: string | null; net_brl_micros: number; total_brl_micros: number; has_document: boolean; document_name: string | null; source: string; note: string | null; imported_at: string; by: string | null; proposal_status: string | null }
export interface ProposalIssue { severity: "bloqueante" | "aviso"; code: string; text: string }
export interface ProposalRow { id: string; invoice_id: string; invoice_number: string; period: string; supplier: string; category: string; subcategory: string; business_line: string; description: string; amount_cents: number; due_date: string | null; status: string; note: string | null; reviewed_at: string | null; reviewer: string | null; converted_at: string | null; payables: number; lines: { unit_id: string; unit: string; cost_center: string; amount_cents: number }[]; issues: ProposalIssue[] }
export interface ReconSettings { org_id: string; tolerance_micros: number; tolerance_pct: number; conversion_enabled: boolean; can_manage: boolean }
export const FIN_BUCKET = "chat-finance-docs"; export const FIN_DOC_MAX = 10 * 1024 * 1024; export const FIN_DOC_MIME = ["application/pdf", "text/csv", "image/png", "image/jpeg"];
export const useReconOverview = (enabled = true) => useQuery({ queryKey: ["chat-costs", "recon", "overview"], enabled, retry: false, queryFn: () => rpc<ReconRow[]>("chat_recon_overview", { p_months: 12 }) });
export const useReconDetail = (period: string | null) => useQuery({ queryKey: ["chat-costs", "recon", "detail", period], enabled: !!period, retry: false, queryFn: () => rpc<ReconDetail>("chat_recon_detail", { p_period: period }) });
export const useInvoices = (enabled = true) => useQuery({ queryKey: ["chat-costs", "recon", "invoices"], enabled, retry: false, queryFn: () => rpc<InvoiceRow[]>("chat_invoice_list") });
export const useProposals = (enabled = true) => useQuery({ queryKey: ["chat-costs", "recon", "proposals"], enabled, retry: false, queryFn: () => rpc<ProposalRow[]>("chat_expense_proposals_list") });
export const useReconSettings = (enabled = true) => useQuery({ queryKey: ["chat-costs", "recon", "settings"], enabled, retry: false, queryFn: () => rpc<ReconSettings>("chat_recon_settings_get") });
const RECON = [["chat-costs", "recon"]];
export const useReconAdjust = () => useAction((a: { period: string; kind: string; amount: number; reason: string }) => rpc<Res>("chat_recon_adjust", { p_period: a.period, p_kind: a.kind, p_amount_micros: Math.round(a.amount * 1_000_000), p_reason: a.reason }), RECON);
export const useReconReview = () => useAction((a: { period: string; on: boolean; note: string }) => rpc<Res>("chat_recon_review", { p_period: a.period, p_on: a.on, p_note: a.note || null }), RECON);
export const useReconClose = () => useAction((a: { period: string; note: string }) => rpc<Res>("chat_recon_close", { p_period: a.period, p_note: a.note || null }), RECON);
export const useReconReopen = () => useAction((a: { period: string; reason: string }) => rpc<Res>("chat_recon_reopen", { p_period: a.period, p_reason: a.reason }), RECON);
export const useReconSettingsSave = () => useAction((a: { micros: number; pct: number; conversion: boolean | null }) => rpc<Res>("chat_recon_settings_save", { p_tolerance_micros: a.micros, p_tolerance_pct: a.pct, p_conversion: a.conversion }), RECON);
export const useInvoiceImport = () => useAction((p: Record<string, unknown>) => rpc<Res>("chat_invoice_import", { p }), RECON);
export const useProposalBuild = () => useAction((invoice: string) => rpc<Res>("chat_expense_proposal_build", { p_invoice: invoice }), RECON);
export const useProposalReview = () => useAction((a: { id: string; action: "aprovar" | "devolver" | "descartar"; note: string }) => rpc<Res>("chat_expense_proposal_review", { p_id: a.id, p_action: a.action, p_note: a.note || null }), RECON);
export const useChartEnsure = () => useAction(() => rpc<Res>("chat_expense_chart_ensure"), RECON);
export const useProposalConvert = () => useAction((id: string) => rpc<Res>("chat_expense_proposal_convert", { p_id: id }), [["chat-costs", "recon"], ["payables"]]);
export async function invoiceCheck(account: string, number: string, sha: string | null) { return rpc<{ duplicate: boolean; by?: string }>("chat_invoice_check", { p_account: account, p_number: number, p_sha256: sha }); }
/** SHA-256 do arquivo no navegador (evita importar duas vezes o mesmo documento). */
export async function sha256Hex(file: File): Promise<string> { const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer()); return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
/** Envia o documento ao bucket PRIVADO (pasta da organização). Devolve o caminho; o acesso depois é só por link temporário. */
export async function uploadInvoiceDoc(orgId: string, file: File): Promise<string> {
  const safe = file.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "documento";
  const path = `${orgId}/${crypto.randomUUID()}-${safe}`;
  const { error } = await supabase.storage.from(FIN_BUCKET).upload(path, file, { contentType: file.type, upsert: false }); if (error) throw new Error("Não foi possível enviar o documento.");
  return path;
}
export const removeInvoiceDoc = async (path: string) => { await supabase.storage.from(FIN_BUCKET).remove([path]); };
/** Link temporário (60 s) para abrir o documento; o pedido fica na auditoria. */
export async function openInvoiceDoc(invoice: string) {
  const a = await rpc<{ ok?: boolean; path?: string }>("chat_invoice_doc_access", { p_invoice: invoice }); if (!a?.ok || !a.path) throw new Error("Esta fatura não tem documento.");
  const { data, error } = await supabase.storage.from(FIN_BUCKET).createSignedUrl(a.path, 60); if (error || !data?.signedUrl) throw new Error("Não foi possível abrir o documento.");
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}
