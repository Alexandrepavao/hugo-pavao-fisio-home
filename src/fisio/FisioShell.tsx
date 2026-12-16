import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { ArrowLeftRight, CalendarCheck, CalendarDays, Download, Dumbbell, GraduationCap, Handshake, Home, LifeBuoy, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Settings as SettingsIcon, Sun, TrendingUp, Users, Wallet, type LucideIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/auth/AuthProvider";
import { useAppTheme } from "@/components/hp/theme";
import ThemeMenu from "@/components/hp/ThemeMenu";
import SelectEnhancer from "@/components/hp/SelectEnhancer";
import { ROLE_LABEL } from "@/components/hp/nav";
import { PageMetaProvider, usePageMetaContext } from "@/components/hp/pageMeta";
import { DEFAULT_BANNER_BRAND } from "@/components/hp/PageBanner";
import { HelpInvite, HelpMenu, HelpProvider } from "@/components/hp/ajuda/ajuda";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { usePwaInstall } from "@/portal/usePwaInstall";
import "@/styles/fisio.css";
import "@/styles/fisio-editorial.css";

interface Item { to: string; label: string; icon: LucideIcon; end?: boolean; tab?: boolean; /** rótulo do grupo no menu lateral (aparece antes do primeiro item do grupo) */ group?: string }
export const FISIO_NAV: Item[] = [
  { group: "Atendimento", to: "/fisio", label: "Início", icon: Home, end: true, tab: true },
  { to: "/fisio/pacientes", label: "Pacientes", icon: Users, tab: true },
  { to: "/fisio/agenda", label: "Agenda", icon: CalendarDays, tab: true },
  { to: "/fisio/dia", label: "Meu dia", icon: CalendarCheck, tab: true },
  { group: "Acompanhamento", to: "/fisio/desempenho", label: "Desempenho", icon: TrendingUp, tab: true },
  { to: "/fisio/repasses", label: "Repasses", icon: Wallet },
  { to: "/fisio/treinos", label: "Biblioteca de exercícios", icon: Dumbbell },
  { to: "/fisio/chamados", label: "Chamados", icon: LifeBuoy },
  { group: "Mais", to: "/aluno", label: "Academy", icon: GraduationCap },                       // cursos do próprio profissional (a administração da Academy continua na gestão)
  { to: "/academy/oportunidades", label: "Oportunidades", icon: Handshake },   // mesmo módulo da Academy (HP Oportunidades)
  { to: "/fisio/configuracoes", label: "Configurações", icon: SettingsIcon },
];

/** Casca do Portal do Fisioterapeuta: barra lateral (computador) e inferior (celular, 5 abas) com vidro discreto; cabeçalho com o título da página e a Ajuda.
 *  Fornece o PageMetaContext: as telas compartilhadas com a gestão (Agenda, Meu dia, Chamados) mandam título e frase de orientação (PageHead) para o cabeçalho daqui.
 *  A autorização real continua nas rotas (RequireAuth), no RLS e nas funções do banco; a casca só organiza a navegação. */
const FisioShell = () => <PageMetaProvider><HelpProvider><Inner /></HelpProvider></PageMetaProvider>;

const Inner = () => {
  useAppTheme();
  const { user, roles, hasRole, signOut } = useAuth(); const pwa = usePwaInstall(); const loc = useLocation();
  const meta = usePageMetaContext()?.meta ?? null;
  const brand = DEFAULT_BANNER_BRAND;   // white label: a marca da organização entra aqui (mesmo ponto do banner da gestão)
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem("hp-fx-collapsed") === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("hp-fx-collapsed", collapsed ? "1" : "0"); } catch { /* sem storage */ } }, [collapsed]);
  const Tip = ({ label, children }: { label: string; children: ReactNode }) => collapsed
    ? <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent side="right" sideOffset={10}>{label}</TooltipContent></Tooltip> : <>{children}</>;
  const gestao = hasRole("manager", "ops_admin", "unit_manager");
  const active = FISIO_NAV.find((i) => (i.end ? loc.pathname === i.to : loc.pathname === i.to || loc.pathname.startsWith(i.to + "/")));
  const title = meta?.title ?? active?.label ?? "Portal do fisioterapeuta"; const desc = meta?.description;
  const groupName = (() => { let g = ""; for (const it of FISIO_NAV) { if (it.group) g = it.group; if (it === active) return g; } return ""; })();   // grupo do item ativo (eyebrow do cabeçalho)
  const side = FISIO_NAV; const tabs = FISIO_NAV.filter((i) => i.tab);
  return (
    <div className="fx fx-root" data-testid="fisio-shell" data-collapsed={collapsed}>
      <SelectEnhancer />
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">Ir para o conteúdo</a>
      <aside className="fx-side" aria-label="Menu Portal do fisioterapeuta">
        <div className="fx-brand"><Link to="/fisio" aria-label={brand.name}><img src={brand.logoSrc} alt={brand.name} /></Link><span>Portal do<br />fisioterapeuta</span></div>
        <button type="button" className="fx-side-toggle" onClick={() => setCollapsed((v) => !v)} aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"} aria-pressed={collapsed} data-testid="sidebar-toggle">
          {collapsed ? <PanelLeftOpen size={15} aria-hidden /> : <PanelLeftClose size={15} aria-hidden />}</button>
        <nav className="fx-nav" aria-label="Seções do portal">{side.map((i) => <Fragment key={i.to}>{i.group && <p className="fx-nav-group" aria-hidden>{i.group}</p>}<Tip label={i.label}><NavLink to={i.to} end={i.end} aria-label={collapsed ? i.label : undefined}><i.icon size={18} aria-hidden /><span className="fx-label">{i.label}</span></NavLink></Tip></Fragment>)}</nav>
        {gestao && <div className="fx-side-foot"><Tip label="Alterar para a gestão"><Link to="/admin" data-testid="go-gestao" className="fx-btn fx-btn-ghost" aria-label="Alterar para a gestão"><ArrowLeftRight size={16} aria-hidden /><span className="fx-label">Alterar para a gestão</span></Link></Tip></div>}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="fx-top">
          <Link to="/fisio" className="fx-top-brand" aria-label={brand.name}><img src={brand.logoSrc} alt="" /></Link>
          <div className="fx-top-title fx-crumb"><strong>Portal do fisioterapeuta</strong>{active && !active.end && <><span aria-hidden>›</span><span>{active.label}</span></>}</div>
          <div className="fx-top-actions">
            <HelpMenu />
            <ThemeMenu className="fx-iconbtn" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="fx-iconbtn" aria-label="Menu do usuário" data-testid="portal-conta" style={{ border: "1px solid hsl(var(--border))", fontWeight: 700 }}>{(user?.email ?? "?").slice(0, 1).toUpperCase()}</button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="fx w-64">
                <DropdownMenuLabel className="font-normal"><span className="block truncate text-sm text-foreground">{user?.email}</span><span className="block text-xs text-muted-foreground">{[...new Set(roles.map((r) => ROLE_LABEL[r.role]))].join(", ")}</span></DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="md:hidden">{FISIO_NAV.filter((i) => !i.tab).map((i) => <DropdownMenuItem asChild key={i.to}><Link to={i.to}><i.icon size={14} aria-hidden className="mr-2" />{i.label}</Link></DropdownMenuItem>)}<DropdownMenuSeparator /></div>
                <DropdownMenuItem asChild><Link to="/boas-vindas" data-testid="menu-tutorial">Tutorial</Link></DropdownMenuItem>
                {gestao && <DropdownMenuItem asChild><Link to="/admin">Painel completo (gestão)</Link></DropdownMenuItem>}
                {hasRole("member") && <DropdownMenuItem asChild><Link to="/paciente">Meu acompanhamento (como paciente)</Link></DropdownMenuItem>}
                {pwa.canInstall && <DropdownMenuItem onSelect={() => void pwa.install()}><Download size={14} aria-hidden className="mr-2" />Instalar o app</DropdownMenuItem>}
                {pwa.ios && <p className="px-2 py-1.5 text-xs text-muted-foreground">No iPhone: toque em Compartilhar e em “Adicionar à Tela de Início”.</p>}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void signOut()}><LogOut size={14} aria-hidden className="mr-2" />Sair</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main id="conteudo" tabIndex={-1} className="fx-main" aria-labelledby="titulo-secao">
          <header className="fx-pagehead" data-variant={active?.end ? "hub" : "page"} data-testid="page-banner">
            <p className="fx-pagehead-eyebrow">{active?.end ? "Portal do fisioterapeuta" : groupName || "Portal do fisioterapeuta"}</p>
            <h1 id="titulo-secao" data-testid="banner-title">{title}</h1>
            {desc && <p data-testid="banner-desc">{desc}</p>}
          </header>
          <HelpInvite />
          <Outlet />
        </main>
      </div>
      <nav aria-label="Seções" className="fx-tabbar" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((i) => <NavLink key={i.to} to={i.to} end={i.end}><i.icon size={22} aria-hidden />{i.label}</NavLink>)}
      </nav>
    </div>
  );
};
export default FisioShell;
