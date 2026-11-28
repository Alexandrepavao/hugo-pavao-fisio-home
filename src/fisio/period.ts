import { addDays, ymd } from "./data";
export const PERIODS: { id: string; label: string }[] = [{ id: "7", label: "Últimos 7 dias" }, { id: "30", label: "Últimos 30 dias" }, { id: "mes", label: "Mês atual" }, { id: "90", label: "Últimos 90 dias" }];
/** Período em datas de Brasília (início e fim inclusivos). */
export const rangeOf = (p: string) => { const to = ymd(new Date()); const from = p === "mes" ? `${to.slice(0, 8)}01` : addDays(to, -(Number(p === "7" || p === "90" ? p : "30") - 1)); return { from, to }; };
export const periodLabel = (p: string) => PERIODS.find((x) => x.id === p)?.label ?? "Últimos 30 dias";
