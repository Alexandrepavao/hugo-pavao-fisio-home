import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

/** HP Oportunidades — dados do comprador (parceiro/aluno habilitado). Toda regra (elegibilidade, preço, limite, saldo) é decidida no banco; aqui só se lê e se pede.
 *  Preço NUNCA aparece como constante: tudo vem de `mkt_catalog` e dos cartões das oportunidades. */
export const rpc = async <T,>(fn: string, args?: Record<string, unknown>): Promise<T> => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data as T; };

export type EnablementStatus = "none" | "draft" | "submitted" | "approved" | "rejected" | "suspended";
export interface ChecklistItem { code: string; label: string; status: "pending" | "ok" | "rejected"; note: string | null }
export interface MyStatus {
  person_id: string; partner_active: boolean; enrollment_active: boolean; enrolled_ever: boolean; enablement_status: EnablementStatus; can_buy_credits: boolean; can_acquire: boolean; reasons: string[];
  checklist: ChecklistItem[]; sandbox_only: boolean; policy_status: "pending_validation" | "validated"; areas_catalog: string[];
  enablement: null | { council_body: string; council_number: string | null; council_uf: string | null; areas: string[]; service_cities: string[]; modalities: string[]; availability: string[]; submitted_at: string | null; decided_at: string | null; decision_note: string | null; suspended_at: string | null; suspended_reason: string | null; resolution_channel: string | null; block_reason: string | null };
}
export interface Catalog { credit_value_cents: number; price_version: number; cost_tiers: { code: string; label: string; credits: number }[];
  packages: { package_id: string; code: string; name: string; version_id: string; version: number; credits: number; bonus_credits: number; price_cents: number; active: boolean }[] }
export interface Wallet { exists: boolean; balance_credits: number | null; reserved_credits: number | null; available_credits: number | null; credit_value_cents: number | null; sandbox_payments_enabled: boolean; payment_mode?: "sandbox" | "infinitepay"; pending_orders: number }
export type OppState = "available" | "acquired" | "exhausted" | "closed";
export interface OppCard { id: string; state: OppState; area: string; modality: string; city: string; state_uf: string; summary: string | null; region: string | null; availability_pref: string | null; requested_at: string; cost_credits: number | null; cost_cents: number | null;
  max_buyers: number; buyers_count: number; sharing_regime: "shared" | "exclusive"; expires_at: string | null; compatible: boolean; block_reason: string | null; purchase_id: string | null; is_demo: boolean }
export interface OppDetail extends OppCard { balance_credits: number; balance_after: number; enough_balance: boolean; notice: string }
export interface Deal { deal_id: string; opportunity_id: string; title: string; stage_key: string; stage_name: string; stage_kind: "open" | "won" | "lost"; stage_position: number; acquired_at: string; credits_charged: number; purchase_id: string; purchase_status: "completed" | "refunded";
  next_task_title: string | null; next_task_due_at: string | null; lost_reason: string | null; converted_value_cents: number | null; stage_changed_at: string; has_access: boolean; review_status: string | null; review_window_ends: string }
export interface LedgerRow { id: number; created_at: string; entry_type: string; credits: number; balance_after: number; reason: string | null; order_id: string | null; purchase_id: string | null; is_sandbox: boolean; value_cents: number | null;
  package_name: string | null; order_amount_cents: number | null; order_status: string | null; opportunity_label: string | null; purchase_status: string | null }
export interface OrderRow { id: string; created_at: string; status: string; package_name: string; credits: number; bonus_credits: number; amount_cents: number; expires_at: string; paid_at: string | null; is_sandbox: boolean; expired: boolean; provider?: string; checkout_url?: string | null; receipt_url?: string | null }
export interface Ratio { numerator: number | null; denominator: number | null; value: number | null }
export interface PartnerKpis { mode: string; from: string; to: string; basis: string; credits_available: number | null; contacts_acquired: number; credits_consumed: number; credits_refunded: number; reviews_refunded: number; evaluations_scheduled: number; conversions: number;
  conversion_rate: Ratio; cost_per_evaluation: { numerator_credits: number; denominator: number; value_credits: number | null; value_cents: number | null }; cost_per_conversion: { numerator_credits: number; denominator: number; value_credits: number | null; value_cents: number | null }; has_data: boolean }

export const useMyStatus = () => useQuery({ queryKey: ["mkt-status"], retry: false, queryFn: () => rpc<MyStatus>("mkt_my_status") });
export const useCatalog = (enabled = true) => useQuery({ queryKey: ["mkt-catalog"], enabled, retry: false, queryFn: () => rpc<Catalog>("mkt_catalog") });
export const useWallet = (enabled = true) => useQuery({ queryKey: ["mkt-wallet"], enabled, retry: false, queryFn: () => rpc<Wallet>("mkt_my_wallet") });
export const useOpps = (filters: Record<string, unknown>, enabled = true) => useQuery({ queryKey: ["mkt-opps", filters], enabled, retry: false, queryFn: () => rpc<OppCard[]>("mkt_opp_list", { p_filters: filters }) });
export const useOppDetail = (id: string | null) => useQuery({ queryKey: ["mkt-opp", id], enabled: !!id, retry: false, queryFn: () => rpc<OppDetail>("mkt_opp_detail", { p_id: id }) });
export const useDeals = (enabled = true) => useQuery({ queryKey: ["mkt-deals"], enabled, retry: false, queryFn: () => rpc<Deal[]>("mkt_my_deals") });
export const useLedger = (enabled = true) => useQuery({ queryKey: ["mkt-ledger"], enabled, retry: false, queryFn: () => rpc<LedgerRow[]>("mkt_my_ledger", { p_limit: 300 }) });
export const useOrders = (enabled = true) => useQuery({ queryKey: ["mkt-orders"], enabled, retry: false, queryFn: () => rpc<OrderRow[]>("mkt_my_orders") });
export const usePartnerKpis = (from: string, to: string, mode: "real" | "sandbox", enabled = true) => useQuery({ queryKey: ["mkt-kpis", from, to, mode], enabled, retry: false, queryFn: () => rpc<PartnerKpis>("mkt_kpis_partner", { p_from: from, p_to: to, p_mode: mode }) });

export const REASON_TEXT: Record<string, string> = {
  module_disabled: "O módulo ainda não está disponível para a sua organização.", no_enablement: "Você ainda não enviou o cadastro profissional.", enablement_pending: "Seu cadastro está em análise pela HP.",
  enablement_rejected: "Seu cadastro precisa de ajustes (veja a observação da HP).", suspended: "Sua habilitação está suspensa.", acquisition_blocked: "Novas aquisições estão bloqueadas por pendência administrativa.",
  no_partnership_or_enrollment: "É preciso ter parceria ativa ou matrícula vigente na Academy para novas compras.",
};
export const MODALITY: Record<string, string> = { presencial: "Presencial", domiciliar: "Domiciliar", online: "Online" };
export const AVAIL: Record<string, string> = { manha: "Manhã", tarde: "Tarde", noite: "Noite", fim_de_semana: "Fim de semana" };
export const ENTRY: Record<string, string> = { recharge: "Recarga", consumption: "Contato liberado", opportunity_refund: "Estorno em créditos", recharge_reversal: "Reembolso da recarga", chargeback: "Chargeback", adjustment_credit: "Ajuste (crédito)", adjustment_debit: "Ajuste (débito)", promo_grant: "Benefício" };
export const ORDER_ST: Record<string, string> = { pending: "Aguardando pagamento", paid: "Pago", failed: "Falhou", expired: "Expirado", cancelled: "Cancelado", refunded: "Reembolsado", chargeback: "Chargeback" };
export const NUM = (n: number | null | undefined) => (n == null ? "—" : n.toLocaleString("pt-BR"));
export const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
export const isoDay = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
