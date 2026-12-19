// HP Group Hub · Central de notificações dos alertas comerciais (migration 276). Só administradores.
// Cada situação é UMA ocorrência (não se repete a cada atualização da página); a pessoa lê, resolve e consulta a evidência; o sino do cabeçalho mostra as não lidas.
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";

export type OccStatus = "aberta" | "resolvida" | "encerrada";
export type OccFilter = "abertas" | "resolvidas" | "encerradas" | "todas";
export type OccPriority = "alta" | "media" | "baixa";
export interface BizOccurrence {
  id: string; rule: string; title: string; severity: "atencao" | "positivo" | "info"; priority: OccPriority; entity: { type?: string; id?: string; name?: string }; indicator: string | null; tab: string; status: OccStatus;
  evidence: string[]; action: string | null; period: { from: string; to: string } | null; comparison_period: { from: string; to: string } | null; current: number | null; previous: number | null; unit: string | null; sample: number | null; min_sample: number | null;
  first_seen_at: string; last_seen_at: string; seen_count: number; notified_at: string | null; condition_active: boolean; resolved_at: string | null; resolved_note: string | null; resolved_by: string | null; closed_at: string | null;
  recipient: boolean; read_at: string | null;
}
export interface OccEvent { at: string; kind: "aberta" | "notificada" | "lida" | "resolvida" | "encerrada"; note: string | null; by: string | null }
export interface OccurrenceDetail extends BizOccurrence { events: OccEvent[] }
export interface AlertInbox { unread: number; open: number; items: BizOccurrence[] }
export interface OccurrenceList { total: number; items: BizOccurrence[] }
export interface SyncResult { ran: boolean; reason?: string; last_run_at?: string; evaluated?: number; opened?: number; updated?: number; closed?: number; notified?: number; notifications?: number; email_queued?: number }

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> { const { data, error } = await supabase.rpc(name, args); if (error) throw error; return data as T; }

export const PRIORITY_LABEL: Record<OccPriority, string> = { alta: "Prioridade alta", media: "Prioridade média", baixa: "Prioridade baixa" };
export const STATUS_LABEL: Record<OccStatus, string> = { aberta: "Aberta", resolvida: "Resolvida", encerrada: "Encerrada sozinha" };
export const EVENT_LABEL: Record<OccEvent["kind"], string> = { aberta: "Ocorrência aberta", notificada: "Administradores notificados", lida: "Lida", resolvida: "Resolvida", encerrada: "Encerrada: a condição deixou de aparecer" };

/** Para onde o aviso leva: a aba do indicador na Central de Inteligência (e a ocorrência em foco). */
export const alertLink = (o: Pick<BizOccurrence, "tab" | "id">) => `/admin/crm/inteligencia?aba=${encodeURIComponent(o.tab)}&alerta=${encodeURIComponent(o.id)}`;
/** Texto curto do que o aviso diz, sem dado pessoal (nome de campanha/anúncio e contagens). */
export const alertSummary = (o: Pick<BizOccurrence, "entity" | "evidence">) => [o.entity?.name, o.evidence?.[0]].filter(Boolean).join(" · ");

export const useIsAlertAdmin = () => { const { hasRole } = useAuth(); return hasRole("manager", "ops_admin"); };
const INBOX = ["biz", "alert-inbox"] as const;
export const refreshAlertCenter = (qc: QueryClient) => { for (const k of ["alert-inbox", "alert-occ", "alert-occ-detail"]) void qc.invalidateQueries({ queryKey: ["biz", k] }); };

/** Sino: avalia as regras (no servidor, no máximo a cada 10 min por organização), busca as não lidas e escuta o tempo real das próprias notificações. */
export const useAlertInbox = (enabled: boolean) => {
  const qc = useQueryClient(); const { user } = useAuth(); const uid = user?.id;
  useEffect(() => {
    if (!enabled || !uid) return;
    let alive = true;
    const sync = () => { void supabase.rpc("biz_alert_sync", { p_force: false }).then(({ error }) => { if (alive && !error) refreshAlertCenter(qc); }); };
    sync(); const t = setInterval(sync, 10 * 60_000);
    const ch = supabase.channel(`biz-alert-notifications-${uid}`).on("postgres_changes", { event: "*", schema: "public", table: "biz_alert_notifications" }, () => refreshAlertCenter(qc)).subscribe();
    return () => { alive = false; clearInterval(t); void supabase.removeChannel(ch); };
  }, [enabled, uid, qc]);
  return useQuery({ queryKey: INBOX, enabled: enabled && !!uid, staleTime: 30_000, retry: false, refetchInterval: 5 * 60_000, queryFn: () => rpc<AlertInbox>("biz_alert_inbox", { p_limit: 8 }) });
};

export const useAlertOccurrences = (status: OccFilter, rule: string | null, limit = 50) =>
  useQuery({ queryKey: ["biz", "alert-occ", status, rule, limit], retry: false, queryFn: () => rpc<OccurrenceList>("biz_alert_occurrences", { p_status: status, p_rule: rule, p_limit: limit, p_offset: 0 }) });
export const useAlertOccurrence = (id: string | null) => useQuery({ queryKey: ["biz", "alert-occ-detail", id], enabled: !!id, retry: false, queryFn: () => rpc<OccurrenceDetail>("biz_alert_occurrence", { p_id: id }) });
export const useMarkAlertsRead = () => { const qc = useQueryClient(); return useMutation({ mutationFn: (ids: string[] | null) => rpc<{ ok: boolean; marked: number }>("biz_alert_mark_read", { p_ids: ids }), onSuccess: () => refreshAlertCenter(qc) }); };
export const useResolveAlert = () => { const qc = useQueryClient(); return useMutation({ mutationFn: (v: { id: string; note: string }) => rpc<{ ok: boolean }>("biz_alert_resolve", { p_occurrence: v.id, p_note: v.note.trim() || null }), onSuccess: () => refreshAlertCenter(qc) }); };
export const useSyncAlerts = () => { const qc = useQueryClient(); return useMutation({ mutationFn: () => rpc<SyncResult>("biz_alert_sync", { p_force: true }), onSuccess: () => refreshAlertCenter(qc) }); };
export const useSetAlertEmail = () => { const qc = useQueryClient(); return useMutation({ mutationFn: (enabled: boolean) => rpc<{ ok: boolean; email_enabled: boolean }>("biz_alert_email_set", { p_enabled: enabled }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["biz", "alert-config"] }); } }); };
