import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

/** Tipos do que as funções da Sprint 03 devolvem (migrations 265–270). Dinheiro em "micros" (1 R$ = 1.000.000); nulo = "sem dado", nunca zero. */
export type KState = "ok" | "amostra_pequena" | "sem_dados" | "nao_configurado" | "nao_aplicavel_ao_filtro" | "incompleto" | "dados_insuficientes" | "sem_origem_paga";
export interface Kpi { value: number | null; unit: "n" | "micros" | "x" | "razão" | "horas" | "dias" | "meses"; formula: string; source: string; basis: "evento" | "coorte"; n: number | null; state: KState; min_sample: number; note: string | null }
export interface Kpis {
  period: { from: string; to: string }; model: string; window_days: number; filters: Filters; media_scope: string; currency: string;
  funil: Record<"leads" | "conversas" | "qualificados" | "agendamentos" | "comparecimentos" | "contratos" | "perdidas", Kpi>;
  custos: Record<"midia" | "mensagens" | "monitorados", Kpi>;
  custo_por_etapa: Record<"cpl" | "custo_por_conversa" | "custo_por_qualificado" | "custo_por_agendamento" | "custo_por_comparecimento", Kpi>;
  aquisicao: Record<"clientes_novos" | "cac_midia" | "cac_monitorado" | "cac_completo", Kpi>;
  retorno: Record<"receita_contratada" | "receita_creditavel_paga" | "receita_recebida_paga" | "roas_contratado" | "roas_recebido" | "receita_sobre_custos_monitorados" | "roi" | "ticket_medio" | "ltv_realizado" | "ltv_projetado" | "ltv_cac" | "payback_meses", Kpi>;
  conversao: Record<"lead_para_contrato" | "lead_para_agendamento" | "agendamento_para_comparecimento" | "no_show" | "renovacao", Kpi>;
  atendimento: Record<"primeira_resposta_horas" | "tempo_ate_agendar_horas" | "tempo_ate_fechar_dias", Kpi>;
}
export interface Filters {
  unit?: string; owner?: string; product_id?: string; campaign_id?: string; adset_id?: string; ad_id?: string; platform?: string; customer_type?: string; channel?: string; source?: string; paid?: boolean;
}
export interface Query { from: string; to: string; model: string; window?: number | null; filters: Filters }
export interface Opts {
  units: { id: string; name: string }[]; owners: { id: string; name: string }[]; products: { id: string; name: string }[]; campaigns: { id: string; name: string }[];
  adsets: { id: string; name: string; campaign_id: string }[]; ads: { id: string; name: string; adset_id: string }[]; platforms: string[]; sources: string[]; models: { id: string; name: string }[];
}
export type Level = "account" | "campaign" | "adset" | "ad" | "creative";
export interface DrillRow {
  key: string; id: string | null; name: string; status: string | null; external_id: string | null; extra: Record<string, unknown>;
  spend_micros: number | null; spend_state: "ok" | "sem_dados" | "nao_aplicavel_ao_filtro"; impressions: number | null; reach_daily_sum: number | null; link_clicks: number | null; frequency: number | null; ctr: number | null;
  cpc_micros: number | null; cpm_micros: number | null; leads: number; conversations: number; qualified: number; scheduled: number; attended: number; contracts: number; lost: number;
  message_micros: number | null; message_unknown: number; first_response_hours: number | null; new_customers: number; sales: number; contracted_micros: number | null; received_micros: number | null;
  cpl_micros: number | null; cost_per_conversation_micros: number | null; cac_micros: number | null; roas_contracted: number | null; roas_received: number | null;
}
export interface Drill { level: Level; parent: string | null; model: string; period: { from: string; to: string }; currency: string; rows: DrillRow[]; leads_total: number; leads_without_paid_origin: number; notes: string[]; media_applicable: boolean }
export type Dim = "owner" | "unit" | "product" | "source" | "channel" | "customer_type";
export interface BreakRow { key: string | null; name: string; leads: number; conversations: number; qualified: number; scheduled: number; attended: number; contracts: number; lost: number; without_first_response: number; first_response_hours: number | null; contracted_micros: number | null; received_micros: number | null; message_micros: number; conversion: number | null }
export interface Breakdown { dim: Dim; model: string; period: { from: string; to: string }; rows: BreakRow[]; notes: string[] }
export type RecKind = "lead" | "conversation" | "qualified" | "scheduled" | "attended" | "won" | "lost" | "paid_lead" | "sale";
export interface RecRow {
  person_id: string; person: string; opportunity_id?: string; sale_id?: string; at: string; status?: string; stage?: string | null; owner?: string | null; paid_touch: boolean; campaign: string | null; adset?: string | null; ad?: string | null;
  first_response_hours?: number | null; contracted_micros: number | null; received_micros: number | null; class?: string; creditable?: boolean;
}
export interface Records { kind: RecKind; total: number; shown: number; rows: RecRow[]; privacy: string }
export interface JourneyEvent { at: string; kind: string; label: string; data: Record<string, unknown> | null }
export interface JourneyMetrics {
  first_response_hours: number | null; first_schedule_hours: number | null; first_attendance_days: number | null; close_days: number | null; first_payment_days: number | null; owners: string[];
  origin_history: { at: string; tipo: string; plataforma: string | null; pago: boolean; campanha: string | null }[];
  costs: { messages_micros: number; messages_unknown_items: number; media_per_lead_micros_estimated: number | null; note: string };
  revenue: { contracted_cents: number; received_net_cents: number; note: string };
}
export interface Journey { person_id: string; events: JourneyEvent[]; metrics: JourneyMetrics; privacy: string }
export interface BizSettings { ctwa_origin_enabled: boolean; ctwa_click_id_enabled: boolean; click_id_legal_validated_at: string | null; attribution_model: string; attribution_window_days: number }
export interface OriginSummary { enabled: boolean; total: number; ads: number; posts: number; linked_to_imported_ad: number; not_linked: number; contacts: number }
export interface Revenue { has_data: boolean; period: { from: string; to: string }; [k: string]: unknown }

export type AlertSeverity = "atencao" | "positivo" | "info";
export interface BizAlert {
  rule: string; severity: AlertSeverity; title: string; entity: { type: "org" | "campaign" | "ad"; id?: string; name?: string }; indicator: string; current: number | null; previous: number | null; unit: string;
  sample: number | null; min_sample: number | null; period: { from: string; to: string }; comparison_period: { from: string; to: string } | null; evidence: string[]; action: string; priority?: "alta" | "media" | "baixa";
}
export type RuleState = "disparada" | "ok" | "amostra_insuficiente" | "sem_dados" | "desativada";
export interface AlertRule { rule: string; name: string; when: string; min_sample: string; severity: AlertSeverity; enabled?: boolean; priority?: Priority; window_days?: number | null }
export interface Alerts { period: { from: string; to: string }; comparison_period: { from: string; to: string }; model: string; alerts: BizAlert[]; rules: Record<string, { status: RuleState; note: string }>; automatic_actions: false; note: string }

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> { const { data, error } = await supabase.rpc(name, args); if (error) throw error; return data as T; }
const clean = (f: Filters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "" && v !== null));
const base = (q: Query) => ({ p_from: q.from, p_to: q.to, p_model: q.model, p_filters: clean(q.filters), p_window: q.window ?? null });

export const useKpis = (q: Query, enabled = true) => useQuery({ queryKey: ["biz", "kpis", q], enabled, retry: false, queryFn: () => rpc<Kpis>("biz_kpis", base(q)) });
export const useOptions = () => useQuery({ queryKey: ["biz", "options"], retry: false, staleTime: 60_000, queryFn: () => rpc<Opts>("biz_filter_options") });
export const useDrill = (level: Level, parent: string | null, q: Query, enabled = true) =>
  useQuery({ queryKey: ["biz", "drill", level, parent, q], enabled, retry: false, queryFn: () => rpc<Drill>("biz_drilldown", { p_level: level, p_parent: parent, ...base(q) }) });
export const useBreakdown = (dim: Dim, q: Query, enabled = true) => useQuery({ queryKey: ["biz", "break", dim, q], enabled, retry: false, queryFn: () => rpc<Breakdown>("biz_breakdown", { p_dim: dim, ...base(q) }) });
export const useRecords = (kind: RecKind | null, q: Query) =>
  useQuery({ queryKey: ["biz", "records", kind, q], enabled: !!kind, retry: false, queryFn: () => rpc<Records>("biz_records", { p_kind: kind, p_from: q.from, p_to: q.to, p_model: q.model, p_filters: clean(q.filters), p_limit: 100, p_window: q.window ?? null }) });
export const useJourney = (person: string | null) => useQuery({ queryKey: ["biz", "journey", person], enabled: !!person, retry: false, queryFn: () => rpc<Journey>("biz_journey", { p_person: person }) });
export const useRevenue = (q: Query, enabled = true) => useQuery({ queryKey: ["biz", "revenue", q.from, q.to], enabled, retry: false, queryFn: () => rpc<Revenue>("biz_revenue", { p_from: q.from, p_to: q.to }) });
export const useBizSettings = () => useQuery({ queryKey: ["biz", "settings"], retry: false, queryFn: () => rpc<BizSettings>("biz_settings_get") });
export const useOriginSummary = (days = 30) => useQuery({ queryKey: ["biz", "origin", days], retry: false, queryFn: () => rpc<OriginSummary>("biz_origin_summary", { p_days: days }) });
export const useSaveCtwa = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { origin: boolean; clickId: boolean; legalNote?: string }) => rpc<{ ok: boolean; message?: string }>("biz_ctwa_settings_save", { p_origin: v.origin, p_click_id: v.clickId, p_legal_note: v.legalNote ?? null }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["biz", "settings"] }); void qc.invalidateQueries({ queryKey: ["biz", "origin"] }); },
  });
};
export const usePeopleSearch = (term: string) => useQuery({
  queryKey: ["biz", "people", term], enabled: term.trim().length >= 2, retry: false,
  queryFn: async () => { const { data, error } = await supabase.from("people").select("id, full_name").ilike("full_name", `%${term.trim().replace(/[%_]/g, "")}%`).order("full_name").limit(10); if (error) throw error; return (data ?? []) as { id: string; full_name: string }[]; },
});
// ---- Criativos (migration 274): biblioteca = nível "criativo" do drill-down + metadados importados da Meta (ou o motivo de não existirem)
export interface CreativeMeta { name: string | null; status: string | null; format: "image" | "video" | "carousel" | "dynamic" | "post" | "unknown"; thumbnail_url: string | null; image_url: string | null; video_ref: string | null; body: string | null; title: string | null;
  description: string | null; cta_type: string | null; object_type: string | null; instagram_permalink_url: string | null; story_ref: string | null; variants: Record<string, number>; ad_created_at: string | null; fetched_at: string }
export interface CreativeDelivery { ads_total: number; ads_active: number; ads_paused: number; state: "ativo" | "pausado" | "inativo" | "desconhecido" }
export interface CreativeRow extends DrillRow { meta: CreativeMeta | null; meta_state: "ok" | "nao_sincronizado" | "sem_referencia"; meta_reason: string | null; delivery?: CreativeDelivery }
export interface MetaAccess { state: "ok" | "nao_sincronizado" | "sem_permissao" | "falha"; at: string | null; message: string | null }
export interface Creatives { level: "creative"; model: string; period: { from: string; to: string }; currency: string; rows: CreativeRow[]; leads_total: number; leads_without_paid_origin: number; notes: string[]; media_applicable: boolean; meta_coverage: { with_details: number; total: number; with_reference: number }; meta_access?: MetaAccess }
export interface CreativeLink { id: string; name: string; status: string | null; ads: number; spend_micros: number | null; impressions: number | null; link_clicks: number | null; ctr: number | null; cpc_micros: number | null; cpm_micros: number | null; leads: number | null; conversations: number | null;
  scheduled: number | null; attended: number | null; contracts: number | null; new_customers: number | null; contracted_micros: number | null; received_micros: number | null; cac_micros: number | null; roas_contracted: number | null; roas_received: number | null; campaign_id?: string }
export interface CreativeDetail { found: boolean; creative?: CreativeRow; campaigns?: CreativeLink[]; adsets?: CreativeLink[]; currency?: string; period?: { from: string; to: string }; model?: string; notes?: string[] }
export const useCreatives = (q: Query) => useQuery({ queryKey: ["biz", "creatives", q], retry: false, queryFn: () => rpc<Creatives>("biz_creatives", base(q)) });
export const useCreativeDetail = (key: string | null, q: Query) => useQuery({ queryKey: ["biz", "creative", key, q], enabled: !!key, retry: false, queryFn: () => rpc<CreativeDetail>("biz_creative_detail", { p_key: key, ...base(q) }) });
// ---- Configuração dos alertas (migration 275)
export type Priority = "alta" | "media" | "baixa"; export type Frequency = "sempre" | "diaria" | "semanal";
export interface AlertParam { key: string; label: string; unit: "n" | "brl" | "pct" | "pp" | "h" | "min"; min: number; max: number; def: number; value: number }
export interface AlertCfgRule { rule: string; name: string; severity: AlertSeverity; default_priority: Priority; when: string; min_sample: string; enabled: boolean; priority: Priority; frequency: Frequency; window_days: number | null; recipients: string[]; is_default: boolean; params: AlertParam[]; updated_at: string | null; updated_by: string | null }
export interface AlertConfig { rules: AlertCfgRule[]; admins: { id: string; name: string }[]; windows: number[]; delivery: { active: boolean; note: string; channel?: string; email_enabled?: boolean; email_live?: boolean }; note: string }
export interface AlertHistoryRow { id: number; rule: string; name: string | null; action: "update" | "reset"; changed_at: string; changed_by: string | null; old: Record<string, unknown> | null; new: Record<string, unknown> | null }
export const useAlertConfig = () => useQuery({ queryKey: ["biz", "alert-config"], retry: false, queryFn: () => rpc<AlertConfig>("biz_alert_config_get") });
export const useAlertHistory = (rule: string | null) => useQuery({ queryKey: ["biz", "alert-history", rule], retry: false, queryFn: () => rpc<AlertHistoryRow[]>("biz_alert_config_history", { p_rule: rule, p_limit: 50 }) });
const refreshAlerts = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ["alert-config", "alert-history", "alerts", "alert-rules"]) void qc.invalidateQueries({ queryKey: ["biz", k] }); };
export const useSaveAlertConfig = () => { const qc = useQueryClient(); return useMutation({ mutationFn: (v: { rule: string; cfg: Record<string, unknown> }) => rpc<{ ok: boolean; changed: boolean }>("biz_alert_config_save", { p_rule: v.rule, p_cfg: v.cfg }), onSuccess: () => refreshAlerts(qc) }); };
export const useResetAlertConfig = () => { const qc = useQueryClient(); return useMutation({ mutationFn: (rule: string | null) => rpc<{ ok: boolean; restored: number }>("biz_alert_config_reset", { p_rule: rule }), onSuccess: () => refreshAlerts(qc) }); };
export const useAlerts = (q: Query) => useQuery({ queryKey: ["biz", "alerts", q], retry: false, queryFn: () => rpc<Alerts>("biz_alerts", { p_from: q.from, p_to: q.to, p_model: q.model, p_filters: clean(q.filters) }) });
export const useAlertRules = () => useQuery({ queryKey: ["biz", "alert-rules"], retry: false, staleTime: 300_000, queryFn: () => rpc<AlertRule[]>("biz_alert_rules") });
