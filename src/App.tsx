import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Outlet, Navigate, useLocation, useParams } from "react-router-dom";
import { OriginCapture } from "./site/origin";
import { currentHostBrand, PARTNERSHIP_URL, type Brand } from "./site/brands";
const Group = lazy(() => import("./site/brands/Group"));
const HpCare = lazy(() => import("./site/brands/Care"));
const Performance = lazy(() => import("./site/brands/Performance"));
const EventPage = lazy(() => import("./site/EventPage"));
const GoRedirect = lazy(() => import("./site/GoRedirect"));
const HeartPage = lazy(() => import("./site/HeartPage"));
import TrabalheConosco from "./pages/TrabalheConosco";
import NotFound from "./pages/NotFound";
import FeatureGate from "./components/hp/FeatureGate";
import EnvBadge from "./components/hp/EnvBadge";
import { AuthProvider, STAFF_ROLES, type AppRole } from "./auth/AuthProvider";
import ViewAsBanner from "./components/hp/ViewAsBanner";
import RequireAuth from "./auth/RequireAuth";
import { AskProvider } from "./lib/ui";
const Login = lazy(() => import("./pages/auth/Login"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword"));
const FirstAccess = lazy(() => import("./pages/auth/FirstAccess"));
const Confirmar = lazy(() => import("./pages/auth/Confirmar"));
const AdminLayout = lazy(() => import("./pages/admin/AdminLayout"));
const AdminHome = lazy(() => import("./pages/admin/AdminHome"));
const Overview = lazy(() => import("./pages/admin/Overview"));
const People = lazy(() => import("./pages/admin/People"));
const Audit = lazy(() => import("./pages/admin/Audit"));
const ViewAs = lazy(() => import("./pages/admin/ViewAs"));
const Evidences = lazy(() => import("./pages/admin/Evidences"));
const EducationalCases = lazy(() => import("./pages/admin/EducationalCases"));
const ApresentacaoPublic = lazy(() => import("./pages/apresentacao/ApresentacaoPublic"));
const PresentationWorkspace = lazy(() => import("./pages/apresentacao/PresentationWorkspace"));
const PatientPresentation = lazy(() => import("./pages/apresentacao/PatientPresentation"));
const PatientDeck = lazy(() => import("./pages/deck/DeckPanels").then((m) => ({ default: m.PatientDeck })));
const DeckPage = lazy(() => import("./pages/deck/DeckPanels").then((m) => ({ default: m.DeckPage })));
const DemoPresenter = lazy(() => import("./portal/journey/demo/DemoPresenter"));
const Pages = lazy(() => import("./pages/admin/Pages"));
const PageEditor = lazy(() => import("./pages/admin/PageEditor"));
const PartnershipForm = lazy(() => import("./pages/admin/PartnershipForm"));
const CrmDashboard = lazy(() => import("./pages/admin/crm/CrmDashboard"));
const CrmLeads = lazy(() => import("./pages/admin/crm/Leads"));
const CrmContacts = lazy(() => import("./pages/admin/crm/Contacts"));
const CrmLists = lazy(() => import("./pages/admin/crm/Lists"));
const CrmPipeline = lazy(() => import("./pages/admin/crm/Pipeline"));
const CrmTasks = lazy(() => import("./pages/admin/crm/Tasks"));
const CrmMinhaMeta = lazy(() => import("./pages/admin/crm/MinhaMeta"));
const CrmRitmo = lazy(() => import("./pages/admin/crm/Ritmo"));
const CrmTeam = lazy(() => import("./pages/admin/crm/CrmTeam"));
const CrmConversas = lazy(() => import("./pages/admin/crm/Conversas"));
const CrmHpChat = lazy(() => import("./pages/admin/crm/HpChat"));
const CrmCustos = lazy(() => import("./pages/admin/crm/custos/CentralCustos"));
const CrmInteligencia = lazy(() => import("./pages/admin/crm/inteligencia/Inteligencia"));
const CrmMensagensAgendadas = lazy(() => import("./pages/admin/crm/MensagensAgendadas"));
const CrmDisparo = lazy(() => import("./pages/admin/crm/Disparo"));
const CrmReports = lazy(() => import("./pages/admin/crm/Reports"));
const AdmDashboard = lazy(() => import("./pages/admin/adm/AdmDashboard"));
const AdmDiretorio = lazy(() => import("./pages/admin/adm/Diretorio"));
const AdmPendencias = lazy(() => import("./pages/admin/adm/AdmPendencias"));
const Agenda = lazy(() => import("./pages/admin/Agenda"));
const FinanceOverview = lazy(() => import("./pages/admin/finance/Overview"));
const FinanceSales = lazy(() => import("./pages/admin/finance/Sales"));
const FinancePayables = lazy(() => import("./pages/admin/finance/Payables"));
const FinanceCashFlow = lazy(() => import("./pages/admin/finance/CashFlow"));
const FinanceRecurrence = lazy(() => import("./pages/admin/finance/Recurrence"));
const FinanceDre = lazy(() => import("./pages/admin/finance/Dre"));
const FinanceCommissions = lazy(() => import("./pages/admin/finance/Commissions"));
const FinanceReconciliation = lazy(() => import("./pages/admin/finance/Reconciliation"));
const FinanceReports = lazy(() => import("./pages/admin/finance/Reports"));
const FinanceCards = lazy(() => import("./pages/admin/finance/Cards"));
const FinanceSettings = lazy(() => import("./pages/admin/finance/Settings"));
const PersonalLayout = lazy(() => import("./pages/admin/finance/personal/PersonalLayout"));
const PfOverview = lazy(() => import("./pages/admin/finance/personal/PfOverview"));
const PfEntries = lazy(() => import("./pages/admin/finance/personal/PfEntries"));
const PfAccounts = lazy(() => import("./pages/admin/finance/personal/PfAccounts"));
const PfCalendar = lazy(() => import("./pages/admin/finance/personal/PfCalendar"));
const PfBudget = lazy(() => import("./pages/admin/finance/personal/PfBudget"));
const PfGoals = lazy(() => import("./pages/admin/finance/personal/PfGoals"));
const PfImport = lazy(() => import("./pages/admin/finance/personal/PfImport"));
const PfSettings = lazy(() => import("./pages/admin/finance/personal/PfSettings"));
const AcademyAdmin = lazy(() => import("./pages/admin/AcademyAdmin"));
const AcademyRevisao = lazy(() => import("./pages/admin/AcademyRevisao"));
const Care = lazy(() => import("./pages/admin/Care"));
const EventsAdmin = lazy(() => import("./pages/admin/site/EventsAdmin"));
const EventEditor = lazy(() => import("./pages/admin/site/EventEditor"));
const Partners = lazy(() => import("./pages/admin/Partners"));
const Research = lazy(() => import("./pages/admin/Research"));
const CorporateAccounts = lazy(() => import("./pages/admin/CorporateAccounts"));
const Team = lazy(() => import("./pages/admin/Team"));
const PreviewIos = lazy(() => import("./preview-ios/PreviewIos"));
const Representations = lazy(() => import("./pages/admin/Representations"));
const PhysioPricing = lazy(() => import("./pages/admin/finance/PhysioPricing"));
const ExerciseLibraryPage = lazy(() => import("./fisio/Exercises"));
const PhysioPerformance = lazy(() => import("./fisio/Performance"));
const PhysioPayouts = lazy(() => import("./fisio/Payouts"));
const Programs = lazy(() => import("./pages/admin/Programs"));
const SupportAdmin = lazy(() => import("./pages/admin/SupportAdmin"));
const PatientTicketsPage = lazy(() => import("./portal/PatientPages").then((m) => ({ default: m.PatientTicketsPage })));
const Productivity = lazy(() => import("./pages/admin/Productivity"));
const MySummary = lazy(() => import("./pages/admin/MySummary"));
const PublicPage = lazy(() => import("./pages/PublicPage"));
const Landing = lazy(() => import("./pages/portal/Landing"));
const PatientShell = lazy(() => import("./portal/PatientShell"));
const PatientHome = lazy(() => import("./portal/PatientHome"));
const PatientAgenda = lazy(() => import("./portal/PatientPages").then((m) => ({ default: m.PatientAgenda })));
const PatientEvolution = lazy(() => import("./portal/PatientPages").then((m) => ({ default: m.PatientEvolution })));
const PatientTraining = lazy(() => import("./portal/PatientPages").then((m) => ({ default: m.PatientTraining })));
const PatientMore = lazy(() => import("./portal/PatientPages").then((m) => ({ default: m.PatientMore })));
const PhysioShell = lazy(() => import("./fisio/FisioShell"));
const PhysioHome = lazy(() => import("./fisio/PartnerHome"));   // Início por papel: fisioterapeuta = painel; parceiro = atalhos
const PhysioPatients = lazy(() => import("./fisio/Patients"));
const PhysioAgenda = lazy(() => import("./fisio/Agenda"));
const PhysioSettings = lazy(() => import("./fisio/Settings"));
const Partner = lazy(() => import("./pages/portal/Partner"));
const AcademyLanding = lazy(() => import("./academy/Landing"));
const AcademyLegal = lazy(() => import("./academy/Legal"));
import CookieNotice from "@/components/CookieNotice";
const AcademyAluno = lazy(() => import("./academy/Aluno"));
const Oportunidades = lazy(() => import("./features/oportunidades/Oportunidades"));
const OportunidadesAdmin = lazy(() => import("./pages/admin/oportunidades/OportunidadesAdmin"));
const PortalResearch = lazy(() => import("./pages/portal/Research"));
const Avaliacao = lazy(() => import("./pages/quiz/Avaliacao"));
const SejaParceiro = lazy(() => import("./pages/quiz/SejaParceiro"));
const LeadCapture = lazy(() => import("./pages/admin/LeadCapture"));
const SettingsHub = lazy(() => import("./pages/admin/SettingsHub"));
const Account = lazy(() => import("./pages/admin/Account"));
const OnboardingFisio = lazy(() => import("./pages/onboarding/OnboardingFisio"));
const OnboardingPaciente = lazy(() => import("./pages/onboarding/OnboardingPaciente"));
const Welcome = lazy(() => import("./pages/portal/Welcome"));
const MarketingOverview = lazy(() => import("./pages/admin/marketing/MarketingOverview"));
const MarketingAnalytics = lazy(() => import("./pages/admin/marketing/MarketingAnalytics"));
const MarketingCampaigns = lazy(() => import("./pages/admin/marketing/MarketingCampaigns"));
const MarketingAds = lazy(() => import("./pages/admin/marketing/MarketingAds"));
const MarketingLeads = lazy(() => import("./pages/admin/marketing/MarketingLeads"));
const MarketingDashboards = lazy(() => import("./pages/admin/marketing/MarketingDashboards"));
const MarketingFunnel = lazy(() => import("./pages/admin/marketing/MarketingFunnel"));
const MarketingIntegrations = lazy(() => import("./pages/admin/marketing/MarketingIntegrations"));
const MarketingSettings = lazy(() => import("./pages/admin/marketing/MarketingSettings"));
const MetaGrowth = lazy(() => import("./pages/admin/marketing/MetaGrowth"));

const R = {
  people: ["manager", "ops_admin", "unit_manager", "sales"] as AppRole[],
  pages: ["manager", "ops_admin", "unit_manager", "sales"] as AppRole[],
  agenda: ["manager", "ops_admin", "unit_manager", "sales", "physio"] as AppRole[],
  finance: ["manager", "ops_admin", "unit_manager", "finance", "sales"] as AppRole[],
  academy: ["manager", "ops_admin", "teacher"] as AppRole[],
  care: ["manager", "ops_admin", "unit_manager", "physio"] as AppRole[],
  partners: ["manager", "ops_admin", "unit_manager", "finance", "sales"] as AppRole[],
  research: ["manager", "ops_admin"] as AppRole[],
  corporate: ["manager", "ops_admin", "unit_manager", "finance"] as AppRole[],
  leads: ["manager", "ops_admin", "unit_manager", "sales"] as AppRole[],
  team: ["manager", "ops_admin"] as AppRole[],
  crmTeam: ["manager", "ops_admin", "unit_manager"] as AppRole[],
  portal: ["member", "teacher", "manager", "ops_admin", "unit_manager", "sales", "finance", "physio", "partner"] as AppRole[],
};
/** Endereço antigo de curso (/academy/:slug) leva à formação no aplicativo do aluno. */
const HeartAntigo = () => { const { search } = useLocation(); return <Navigate to={`/go/heart${search}`} replace />; };
const EventoAntigo = () => { const { slug } = useParams(); const { search } = useLocation(); return <Navigate to={`/eventos/${slug ?? ""}${search}`} replace />; };
// subdomínio de marca: a raiz mostra a marca, e o caminho antigo dela leva à raiz (uma só versão de cada página)
const HostRoot = () => { const b = currentHostBrand(); return b === "care" ? <HpCare /> : b === "performance" ? <Performance /> : b === "academy" ? <AcademyLanding /> : <Group />; };
const BrandPath = ({ brand, children }: { brand: Brand; children: JSX.Element }) => { const { search, hash } = useLocation(); return currentHostBrand() === brand ? <Navigate to={{ pathname: "/", search, hash }} replace /> : children; };
const Apresentacao = () => { useEffect(() => { window.location.replace(PARTNERSHIP_URL + window.location.search); }, []); return <p className="p-8 text-center"><a href={PARTNERSHIP_URL} className="underline">Abrir a apresentação</a></p>; };
const CursoAntigo = () => { const { slug } = useParams(); return <Navigate to={`/aluno/formacao/${slug ?? ""}`} replace />; };

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
const g = (roles: AppRole[], el: JSX.Element) => <RequireAuth roles={roles}>{el}</RequireAuth>;

/** Endereços amigáveis por aplicativo (/admin/gestao, /admin/operacao, /admin/pages, /admin/produtividade, /admin/administrativo) levam às rotas existentes, mantendo
 *  parâmetros e âncora; as rotas antigas continuam valendo. Mapa fixo (sem laço): o destino nunca é outro alias. */
const ALIASES: Record<string, Record<string, string>> = {
  administrativo: { "": "/admin/adm", diretorio: "/admin/adm/diretorio", pendencias: "/admin/adm/pendencias" },
  gestao: { "": "/admin/adm", pessoas: "/admin/pessoas", equipe: "/admin/equipe", configuracoes: "/admin/configuracoes", auditoria: "/admin/auditoria", diretorio: "/admin/adm/diretorio", pendencias: "/admin/adm/pendencias" },
  operacao: { "": "/admin/agenda", agenda: "/admin/agenda", acompanhamento: "/admin/acompanhamento" },
  pages: { "": "/admin/paginas", paginas: "/admin/paginas", captacao: "/admin/captacao-leads", pesquisas: "/admin/pesquisas", eventos: "/admin/eventos" },
  produtividade: { "": "/admin/meu-dia" },
};
const AppAlias = ({ app }: { app: keyof typeof ALIASES }) => {
  const l = useLocation();
  const rest = l.pathname.replace(new RegExp(`^/admin/${app}/?`), "").split("/")[0];
  const to = ALIASES[app][rest] ?? ALIASES[app][""];
  return <Navigate to={`${to}${l.search}${l.hash}`} replace />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <EnvBadge />
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <ViewAsBanner />
          <CookieNotice />
          <OriginCapture />
          <AskProvider>
          <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-navy-400" role="status">Carregando…</div>}>
            <Routes>
              <Route path="/" element={<HostRoot />} />
              <Route path="/care" element={<BrandPath brand="care"><HpCare /></BrandPath>} />
              <Route path="/performance" element={<BrandPath brand="performance"><Performance /></BrandPath>} />
              <Route path="/performance/tennis/partnership/*" element={<Apresentacao />} />
              <Route path="/eventos/:slug" element={<EventPage />} />
              <Route path="/performance/eventos/:slug" element={<EventoAntigo />} />
              {/* endereço impresso no banner do evento: é a própria landing, sem redirecionamento */}
              <Route path="/go/heart" element={<HeartPage />} />
              <Route path="/eventos/heart" element={<HeartAntigo />} />
              <Route path="/go/:code" element={<GoRedirect />} />
              <Route path="/trabalhe-conosco" element={<TrabalheConosco />} />
              <Route path="/avaliacao" element={<Avaliacao />} />
              <Route path="/seja-parceiro" element={<SejaParceiro />} />
              <Route path="/onboarding-fisio" element={<OnboardingFisio />} />
              <Route path="/onboarding-paciente" element={<OnboardingPaciente />} />
              {/* Apresentação: /apresentacao é institucional/demonstrativa (sem dados pessoais); a PERSONALIZADA exige login + vínculo (fisioterapeuta com vínculo assistencial). */}
              <Route path="/apresentacao" element={<ApresentacaoPublic />} />
              <Route path="/apresentação" element={<Navigate to="/apresentacao" replace />} />
              <Route path="/apresentacao/avaliacao/:enrollmentId" element={g(["physio"], <PresentationWorkspace />)} />
              <Route path="/apresentacao/proposta/:deckId" element={g(["physio", "manager", "ops_admin"], <DeckPage />)} />
              <Route path="/login" element={<Login />} />
              <Route path="/primeiro-acesso" element={<FirstAccess />} />
              <Route path="/redefinir-senha" element={<ResetPassword />} />
              <Route path="/confirmar" element={<Confirmar />} />
              <Route path="/app" element={<Landing />} />
              {/* Preview do app iOS (dados FICTÍCIOS, área isolada; não existe em produção). */}
              <Route path="/preview-ios" element={import.meta.env.VITE_APP_ENV === "production" ? <NotFound /> : <PreviewIos />} />
              <Route path="/admin" element={<RequireAuth roles={STAFF_ROLES}><AdminLayout /></RequireAuth>}>
                <Route index element={<AdminHome />} />
                <Route path="administrativo/*" element={<AppAlias app="administrativo" />} />
                <Route path="gestao/*" element={<AppAlias app="gestao" />} />
                <Route path="operacao/*" element={<AppAlias app="operacao" />} />
                <Route path="pages/*" element={<AppAlias app="pages" />} />
                <Route path="produtividade/*" element={<AppAlias app="produtividade" />} />
                <Route path="meu-dia" element={<Productivity />} />
                <Route path="meu-resumo" element={<RequireAuth roles={["physio", "manager", "ops_admin", "unit_manager"]}><MySummary /></RequireAuth>} />
                <Route path="status" element={<FeatureGate feature="system_status"><Overview /></FeatureGate>} />
                <Route path="pessoas" element={g(R.people, <People />)} />
                <Route path="paginas" element={g(R.pages, <Pages />)} />
                <Route path="paginas/:id" element={g(R.pages, <PageEditor />)} />
                <Route path="paginas/parcerias/nova" element={g(R.pages, <PartnershipForm />)} />
                <Route path="paginas/parcerias/:id" element={g(R.pages, <PartnershipForm />)} />
                <Route path="eventos" element={g(R.pages, <EventsAdmin />)} />
                <Route path="eventos/:id" element={g(R.pages, <EventEditor />)} />
                <Route path="crm" element={g(R.people, <Outlet />)}>
                  <Route index element={<CrmDashboard />} />
                  <Route path="leads" element={<CrmLeads />} />
                  <Route path="contatos" element={<CrmContacts />} />
                  <Route path="listas" element={<CrmLists />} />
                  <Route path="oportunidades" element={<CrmPipeline />} />
                  <Route path="tarefas" element={<CrmTasks />} />
                  <Route path="metas" element={<CrmMinhaMeta />} />
                  <Route path="metas/ritmo" element={<CrmRitmo />} />
                  <Route path="metas/time" element={g(R.crmTeam, <CrmTeam />)} />
                  <Route path="conversas" element={<CrmConversas />} />
                  <Route path="hp-chat" element={g(R.team, <CrmHpChat />)} />
                  <Route path="custos" element={g(R.team, <CrmCustos />)} />
                  <Route path="inteligencia" element={g(R.team, <CrmInteligencia />)} />
                  <Route path="mensagens-agendadas" element={<FeatureGate feature="crm_scheduled_messages"><CrmMensagensAgendadas /></FeatureGate>} />
                  <Route path="disparo" element={<FeatureGate feature="crm_broadcast"><CrmDisparo /></FeatureGate>} />
                  <Route path="relatorios" element={<CrmReports />} />
                  <Route path="relatorios/desempenho" element={<CrmReports />} />
                  <Route path="configuracoes" element={<Navigate to="/admin/configuracoes" replace />} />
                </Route>
                <Route path="adm" element={g(R.people, <Outlet />)}>
                  <Route index element={<AdmDashboard />} />
                  <Route path="diretorio" element={<AdmDiretorio />} />
                  <Route path="pendencias" element={<AdmPendencias />} />
                </Route>
                <Route path="agenda" element={g(R.agenda, <Agenda />)} />
                {/* Finanças pessoais: acesso individual do proprietário (não depende de papel de gestor); a autoridade é do banco e a porta é o PfGate */}
                <Route path="financeiro/pessoal" element={<PersonalLayout />}>
                  <Route index element={<PfOverview />} />
                  <Route path="lancamentos" element={<PfEntries />} />
                  <Route path="contas" element={<PfAccounts />} />
                  <Route path="calendario" element={<PfCalendar />} />
                  <Route path="orcamento" element={<PfBudget />} />
                  <Route path="reserva" element={<PfGoals />} />
                  <Route path="importacao" element={<PfImport />} />
                  <Route path="configuracoes" element={<PfSettings />} />
                </Route>
                <Route path="financeiro" element={g(R.finance, <Outlet />)}>
                  <Route index element={<FinanceOverview />} />
                  <Route path="vendas" element={<FinanceSales />} />
                  <Route path="pagar" element={<FinancePayables />} />
                  <Route path="fluxo-caixa" element={<FinanceCashFlow />} />
                  <Route path="recorrencia" element={<FinanceRecurrence />} />
                  <Route path="dre" element={<FinanceDre />} />
                  <Route path="comissoes" element={<FinanceCommissions />} />
                  <Route path="precos-repasses" element={g(["manager", "ops_admin", "finance"], <PhysioPricing />)} />
                  <Route path="conciliacao" element={<FinanceReconciliation />} />
                  <Route path="relatorios" element={<FinanceReports />} />
                  <Route path="cartoes" element={<FinanceCards />} />
                  <Route path="config" element={<FinanceSettings />} />
                </Route>
                <Route path="academy" element={g(R.academy, <AcademyAdmin />)} />
                <Route path="academy/revisao" element={g(["manager", "ops_admin"], <AcademyRevisao />)} />
                <Route path="acompanhamento" element={g(R.care, <Care />)} />
                <Route path="parceiros" element={g(R.partners, <Partners />)} />
                <Route path="oportunidades" element={g(["manager", "ops_admin", "finance"], <OportunidadesAdmin />)} />
                <Route path="pesquisas" element={g(R.research, <Research />)} />
                <Route path="contas-corporativas" element={g(R.corporate, <CorporateAccounts />)} />
                <Route path="captacao-leads" element={g(R.leads, <LeadCapture />)} />
                <Route path="marketing" element={g(R.leads, <FeatureGate feature="marketing"><MarketingOverview /></FeatureGate>)} />
                <Route path="marketing/analises" element={g(R.leads, <FeatureGate feature="marketing"><MarketingAnalytics /></FeatureGate>)} />
                <Route path="marketing/campanhas" element={g(R.leads, <FeatureGate feature="marketing"><MarketingCampaigns /></FeatureGate>)} />
                <Route path="marketing/anuncios" element={g(R.leads, <FeatureGate feature="marketing"><MarketingAds /></FeatureGate>)} />
                <Route path="marketing/funil" element={g(R.leads, <FeatureGate feature="marketing"><MarketingFunnel /></FeatureGate>)} />
                <Route path="marketing/leads" element={g(R.leads, <FeatureGate feature="marketing"><MarketingLeads /></FeatureGate>)} />
                <Route path="marketing/paineis" element={g(R.leads, <FeatureGate feature="marketing"><MarketingDashboards /></FeatureGate>)} />
                <Route path="marketing/integracoes" element={g(R.leads, <FeatureGate feature="marketing"><MarketingIntegrations /></FeatureGate>)} />
                <Route path="marketing/integracoes/meta-growth" element={g(R.team, <FeatureGate feature="marketing"><MetaGrowth /></FeatureGate>)} />
                <Route path="marketing/configuracoes" element={g(R.team, <FeatureGate feature="marketing"><MarketingSettings /></FeatureGate>)} />
                <Route path="equipe" element={g(R.team, <Team />)} />
                <Route path="chamados" element={g(["manager", "ops_admin", "unit_manager"], <SupportAdmin />)} />
                <Route path="programas" element={g(["manager", "ops_admin"], <Programs />)} />
                <Route path="responsaveis" element={g(["manager", "ops_admin", "unit_manager"], <Representations />)} />
                <Route path="configuracoes" element={g(["manager", "ops_admin"], <SettingsHub />)} />
                <Route path="conta" element={<Account />} />
                <Route path="auditoria" element={g(["manager"], <Audit />)} />
                <Route path="ver-como" element={g(["manager"], <ViewAs />)} />
                <Route path="evidencias" element={g(["manager", "ops_admin"], <Evidences />)} />
                <Route path="casos-educativos" element={g(["manager", "ops_admin"], <EducationalCases />)} />
              </Route>
              <Route path="/boas-vindas" element={g(R.portal, <Welcome />)} />
              {/* HP Group Academy: página pública; o aplicativo do aluno fica em /aluno */}
              <Route path="/privacidade" element={<AcademyLegal doc="site" />} />
              <Route path="/academy" element={<BrandPath brand="academy"><AcademyLanding /></BrandPath>} />
              <Route path="/academy/oportunidades" element={g(R.portal, <Oportunidades />)} />
              <Route path="/academy/privacidade" element={<AcademyLegal doc="privacidade" />} />
              <Route path="/academy/termos" element={<AcademyLegal doc="termos" />} />
              <Route path="/academy/:slug" element={<CursoAntigo />} />
              <Route path="/aluno/*" element={g(R.portal, <AcademyAluno />)} />
              {/* Portal do paciente (celular: barra inferior; computador: barra lateral). A autorização real é do banco. */}
              <Route path="/paciente" element={g(["member"], <PatientShell />)}>
                <Route index element={<PatientHome />} />
                <Route path="evolucao" element={<PatientEvolution />} />
                <Route path="treinos" element={<PatientTraining />} />
                <Route path="agenda" element={<PatientAgenda />} />
                <Route path="mais" element={<PatientMore />} />
                <Route path="chamados" element={<PatientTicketsPage />} />
                <Route path="apresentacao" element={<PatientPresentation />} />
                <Route path="proposta" element={<PatientDeck />} />
              </Route>
              {/* Portal do fisioterapeuta: reaproveita as telas de agenda, acompanhamento, Meu dia e resumo dentro da casca própria. */}
              <Route path="/fisio/apresentar" element={g(["physio"], <DemoPresenter />)} />
              <Route path="/fisio" element={g(["physio", "partner"], <PhysioShell />)}>
                <Route index element={<PhysioHome />} />
                <Route path="pacientes" element={<PhysioPatients />} />
                <Route path="agenda" element={<PhysioAgenda />} />
                <Route path="dia" element={<Productivity />} />
                <Route path="desempenho" element={<PhysioPerformance />} />
                <Route path="repasses" element={<PhysioPayouts />} />
                <Route path="configuracoes" element={<PhysioSettings />} />
                <Route path="treinos" element={<ExerciseLibraryPage />} />
                <Route path="chamados" element={<SupportAdmin />} />
              </Route>
              <Route path="/parceiro" element={g(["partner"], <Partner />)} />
              <Route path="/pesquisas" element={g(R.portal, <PortalResearch />)} />
              {/* Páginas do HP Pages: /:slug (slugs reservados são impedidos no editor e no banco). Manter APÓS as rotas fixas. */}
              <Route path="/:slug" element={<PublicPage />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          </AskProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
