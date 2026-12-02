import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHead, Tabs } from "@/lib/ui";

const Visao = lazy(() => import("./Visao"));
const Publicacao = lazy(() => import("./Publicacao"));
const Habilitacoes = lazy(() => import("./Habilitacoes"));
const Financeiro = lazy(() => import("./Financeiro"));
const Revisoes = lazy(() => import("./Revisoes"));
const Precos = lazy(() => import("./Precos"));
const Politica = lazy(() => import("./Politica"));

const TABS: [string, string][] = [["visao", "Visão geral"], ["oportunidades", "Oportunidades"], ["habilitacoes", "Habilitações"], ["financeiro", "Carteiras e pagamentos"], ["revisoes", "Aquisições e revisões"], ["precos", "Pacotes e preços"], ["politica", "Política e acessos"]];

/** Administração do HP Oportunidades: um só lugar para curadoria, habilitação, carteira, pagamentos, revisões e política. Cada ação passa por função do banco com permissão; nada é editado direto. */
const OportunidadesAdmin = () => {
  const [sp, setSp] = useSearchParams(); const raw = sp.get("aba") ?? "visao"; const aba = TABS.some(([k]) => k === raw) ? raw : "visao";
  return (
    <div>
      <PageHead eyebrow="Parceiros" title="HP Oportunidades" hint="Créditos, oportunidades e aquisições de parceiros e alunos habilitados — só em ambiente de testes até a política comercial ser validada." />
      <Tabs tabs={TABS} value={aba} onChange={(v) => setSp({ aba: v }, { replace: true })} />
      <Suspense fallback={<p role="status" className="text-muted-foreground">Carregando…</p>}>
        {aba === "visao" && <Visao />}{aba === "oportunidades" && <Publicacao />}{aba === "habilitacoes" && <Habilitacoes />}{aba === "financeiro" && <Financeiro />}
        {aba === "revisoes" && <Revisoes />}{aba === "precos" && <Precos />}{aba === "politica" && <Politica />}
      </Suspense>
    </div>
  );
};
export default OportunidadesAdmin;
