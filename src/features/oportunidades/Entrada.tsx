import { Link } from "react-router-dom";
import { Handshake } from "lucide-react";
import { useMyStatus } from "./data";

const LABEL: Record<string, string> = { none: "Habilitação não iniciada", draft: "Cadastro em rascunho", submitted: "Habilitação em análise", approved: "Habilitado", rejected: "Ajustes solicitados", suspended: "Habilitação suspensa" };

/** Entrada "Oportunidades" na Academy e no portal do parceiro: leva ao MESMO módulo. Mostra só o status; qualquer regra é do servidor. */
export const OportunidadesEntrada = () => {
  const q = useMyStatus(); const s = q.data;
  if (q.isLoading) return null;
  if (s?.reasons.includes("module_disabled")) return null;
  return (
    <section aria-label="HP Oportunidades" className="hp-card p-4 mb-6 flex flex-wrap items-center justify-between gap-3" data-testid="mkt-entry">
      <div className="flex items-start gap-3"><Handshake size={20} aria-hidden className="text-accent mt-0.5" /><div><p className="font-semibold">HP Oportunidades</p><p className="text-[13px] text-muted-foreground">Acesse contatos de pessoas que procuram fisioterapia usando créditos. {s ? LABEL[s.enablement_status] : "Veja como funciona e se habilite."}</p></div></div>
      <Link to="/academy/oportunidades" className="hp-btn hp-btn-primary">{s?.enablement_status === "approved" ? "Abrir" : "Ver como funciona"}</Link>
    </section>
  );
};
