import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

/** Dados do Portal do Fisioterapeuta. Tudo vem de funções/consultas autorizadas no banco (vínculo assistencial, RLS); nenhuma regra de acesso é decidida aqui. */
export interface Alert { kind: "plano_acabando" | "sem_retorno" | "faltou" | "dor_subindo" | "adesao_baixa" | "duvida" | "chamado"; person_id: string; patient: string; detail: string }
export interface Today { id: string; starts_at: string; ends_at: string; status: string; service: string; unit: string; person_id: string; patient: string }
export interface HomeData { professional: { id: string; name: string; council: string | null }; today: Today[]; alerts: Alert[]; week: { scheduled: number; attended: number; no_show: number }; patients_active: number }
export interface Portfolio { person_id: string; name: string; birth_year: number | null; unit_id: string | null; unit: string | null; since: string; enrollment: "pending" | "active" | "none"; enrollment_since: string | null; last_attended: string | null; next_at: string | null; plan_planned: number | null; plan_done: number | null }
export interface PendingRecord { appointment_id: string; starts_at: string; person_id: string; patient: string; service: string }
export interface Kpis {
  from: string; to: string;
  agenda: { scheduled: number; attended: number; no_show: number; cancelled: number; attendance_rate: number | null };
  occupancy: { booked_min: number; available_min: number; pct: number } | null;
  portfolio: { active: number; new_in_period: number; plans_active: number; near_end: number; with_specialty: number };
  continuity: { decisions: number; continuity: number; discharged: number; continuity_rate: number | null };
  outcome: { patients_with_pain_series: number; avg_pain_change: number | null };
  quality: { answers: number; avg_score: number | null; nps: number | null };
  revenue_generated_cents: number; adherence: number | null; adherence_note: string;
}
export interface Stmt {
  from: string; to: string; basis: string;
  totals: { pending_cents: number; authorized_cents: number; paid_cents: number; net_cents: number; sessions: number };
  entries: { id: string; at: string; kind: string; amount_cents: number; status: "pending" | "authorized" | "paid" | "void"; product: string | null; reason: string | null }[];
  upcoming: { product: string; remaining_sessions: number; share_cents: number; expected_cents: number }[];
}
export interface KpisExtra {
  from: string; to: string; goals: { achieved: number; tracked: number };
  tickets: { opened: number; resolved: number; open_now: number; answered: number; avg_first_response_h: number | null };
  conversion: { evaluations: number; contracted: number; activated: number; avg_days_to_activation: number | null } | null;
}
export interface OccWeek { week_start: string; booked_min: number; available_min: number; pct: number | null }
export interface PayoutDispute { id: string; payout_id: string; note: string; status: "open" | "resolved"; response: string | null; created_at: string; resolved_at: string | null }
export interface WeekAppt { id: string; period: string; status: string; person_id: string; unit_id: string | null }

const rpc = async <T,>(fn: string, args?: Record<string, unknown>) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data as T; };
export const useHome = () => useQuery({ queryKey: ["prof-home"], retry: false, queryFn: () => rpc<HomeData>("prof_home") });
export const usePortfolio = () => useQuery({ queryKey: ["prof-carteira"], retry: false, staleTime: 30_000, queryFn: () => rpc<Portfolio[]>("prof_carteira") });
export const usePendingRecords = () => useQuery({ queryKey: ["prof-registros-pendentes"], retry: false, queryFn: () => rpc<PendingRecord[]>("prof_registros_pendentes", { p_days: 14 }) });
export const useKpis = (from: string, to: string) => useQuery({ queryKey: ["prof-kpis", from, to], retry: false, queryFn: () => rpc<Kpis>("prof_kpis", { p_from: from, p_to: to }) });
export const useStatement = (from: string, to: string) => useQuery({ queryKey: ["prof-stmt", from, to], retry: false, queryFn: () => rpc<Stmt>("prof_commission_statement", { p_from: from, p_to: to }) });

export const useKpisExtra = (from: string, to: string) => useQuery({ queryKey: ["prof-kpis-extra", from, to], retry: false, queryFn: () => rpc<KpisExtra>("prof_kpis_extra", { p_from: from, p_to: to }) });
export const useOccupancyWeekly = (weeks = 8) => useQuery({ queryKey: ["prof-occ-weekly", weeks], retry: false, queryFn: () => rpc<OccWeek[]>("prof_occupancy_weekly", { p_weeks: weeks }) });
export const usePayoutDisputes = () => useQuery({ queryKey: ["prof-payout-disputes"], retry: false, queryFn: () => rpc<PayoutDispute[]>("prof_payout_disputes") });
export const openPayoutDispute = (payout: string, note: string) => rpc<string>("prof_payout_dispute_open", { p_payout: payout, p_note: note });

/** Atendimentos do profissional num intervalo (RLS: só os dele). Usa o mesmo filtro por sobreposição de período da Agenda. */
export const useMyAppointments = (profId: string | undefined, fromIso: string, toIso: string) => useQuery({
  queryKey: ["prof-appts", profId, fromIso, toIso], enabled: !!profId, retry: false,
  queryFn: async () => {
    const { data, error } = await supabase.from("appointments").select("id, period, status, person_id, unit_id").eq("professional_id", profId!).overlaps("period", `[${fromIso},${toIso})`).limit(1000);
    if (error) throw error; return (data ?? []) as unknown as WeekAppt[];
  },
});
/** Início/fim de um `tstzrange` do PostgREST (`["2026-11-28 14:00:00+00","…")`) como ISO válido em qualquer navegador. */
export const periodBounds = (p: string): [string, string] => {
  const [a, b] = p.replace(/[[\]()"]/g, "").split(",").map((x) => x.trim().replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  return [a, b];
};

// ------------------------------------------------ datas no fuso de Brasília (a clínica opera em America/Sao_Paulo)
export const TZ = "America/Sao_Paulo";
export const ymd = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ });
export const brHour = (d = new Date()) => Number(d.toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: TZ }));
export const greeting = (d = new Date()) => { const h = brHour(d); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; };
export const addDays = (isoDate: string, n: number) => { const d = new Date(`${isoDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Segunda-feira da semana de uma data (YYYY-MM-DD). */
export const weekStart = (isoDate: string) => { const dow = new Date(`${isoDate}T12:00:00Z`).getUTCDay(); return addDays(isoDate, -((dow + 6) % 7)); };
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ });
export const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const pct = (v: number | null | undefined) => (v == null ? null : `${String(v).replace(".", ",")}%`);
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Início do dia (00:00 de Brasília, UTC-3 sem horário de verão desde 2019) como ISO UTC. */
export const dayStartIso = (isoDate: string) => `${isoDate}T03:00:00Z`;
