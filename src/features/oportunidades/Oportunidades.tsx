import { Link, useSearchParams } from "react-router-dom";
import { Handshake } from "lucide-react";
import PortalShell from "@/pages/portal/PortalShell";
import { State, Tabs } from "@/lib/ui";
import { useMyStatus } from "./data";
import { Carteira } from "./Carteira";
import { Explorar } from "./Explorar";
import { Extrato } from "./Extrato";
import { Inicio } from "./Inicio";
import { Minhas } from "./Minhas";

const TABS: [string, string][] = [["inicio", "Início"], ["explorar", "Explorar"], ["carteira", "Carteira"], ["minhas", "Minhas oportunidades"], ["extrato", "Extrato"]];

/** HP Oportunidades — um único módulo para parceiros e alunos da Academy habilitados (mesmo login, mesma organização). A guarda de acesso é do servidor: sem habilitação só o "Início" funciona. */
const Oportunidades = () => {
  const [sp, setSp] = useSearchParams(); const st = useMyStatus(); const s = st.data;
  const unlocked = !!s && ["approved", "suspended"].includes(s.enablement_status);
  const raw = sp.get("aba") ?? "inicio"; const aba = TABS.some(([k]) => k === raw) && (unlocked || raw === "inicio") ? raw : "inicio";
  const set = (v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set("aba", v); n.delete("abrir"); return n; });
  const noModule = s?.reasons.includes("module_disabled");
  return (
    <PortalShell title="HP Oportunidades" subtitle="Compre créditos e acesse contatos de pessoas que procuram fisioterapia. Parceiros e alunos da Academy habilitados.">
      <State loading={st.isLoading} error={st.error} />
      {s && noModule && <div className="hp-card p-6 text-center grid grid-cols-1 gap-2" data-testid="mkt-off"><Handshake size={24} aria-hidden className="mx-auto text-accent" /><p className="font-semibold">O HP Oportunidades ainda não foi liberado para a sua organização.</p><p className="text-sm text-muted-foreground">Quando a HP ativar o módulo, você verá aqui como se habilitar. <Link to="/academy" className="underline">Voltar à Academy</Link></p></div>}
      {s && !noModule && <>
        <Tabs tabs={TABS.filter(([k]) => unlocked || k === "inicio")} value={aba} onChange={set} />
        {!unlocked && <p className="sr-only">Explorar, Carteira e Extrato ficam disponíveis depois da habilitação.</p>}
        {aba === "inicio" && <Inicio status={s} />}
        {aba === "explorar" && <Explorar />}
        {aba === "carteira" && <Carteira />}
        {aba === "minhas" && <Minhas />}
        {aba === "extrato" && <Extrato />}
      </>}
    </PortalShell>
  );
};
export default Oportunidades;
