import { Link } from "react-router-dom";
import { AlertTriangle, X } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useAlertRead, usePendingAlerts } from "./api";
import { alertLabel, fmtMoney, fmtPct } from "./format";

/** Aviso de consumo do orçamento, só para quem recebe os alertas (administradores/gestores). Só informa: nada é interrompido. */
const BudgetAlertBanner = ({ linkToCentral = true }: { linkToCentral?: boolean }) => {
  const { hasRole } = useAuth(); const admin = hasRole("manager", "ops_admin");
  const q = usePendingAlerts(admin); const read = useAlertRead(); const top = q.data?.[0];
  if (!admin || !top) return null;
  const danger = top.threshold >= 90;
  return (
    <div role="status" data-testid="budget-alert" data-threshold={top.threshold} className="flex items-start gap-3 rounded-lg border p-3 text-sm"
      style={{ borderColor: danger ? "hsl(var(--destructive) / .45)" : "hsl(var(--warning) / .5)", background: danger ? "hsl(var(--destructive-soft))" : "hsl(var(--warning-soft))" }}>
      <AlertTriangle size={18} aria-hidden className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <b>{top.scope && top.scope !== "org" ? `${top.scope === "unit" ? "A unidade" : "O número"} ${top.scope_name ?? ""}` : "O HP Chat"} já consumiu {top.threshold}% do orçamento do mês ({top.label ?? alertLabel(top.threshold)})</b> ({fmtMoney(top.spent_micros)} de {fmtMoney(top.budget_micros)}, {fmtPct(top.percent, 1)}).{" "}
        {top.threshold >= 100 ? "Só um aviso: nenhum atendimento foi interrompido." : "Os atendimentos seguem normalmente."}{" "}
        {linkToCentral && <Link to="/admin/crm/custos" className="text-accent hover:underline font-medium">Abrir a Central de Custos</Link>}
      </div>
      <button type="button" aria-label="Marcar aviso como visto" title="Marcar como visto" className="shrink-0 p-1 rounded hover:bg-black/5" onClick={() => top && read.mutate(top.id)}><X size={16} aria-hidden /></button>
    </div>
  );
};
export default BudgetAlertBanner;
