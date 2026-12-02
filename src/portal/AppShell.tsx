import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { ArrowLeftRight, Download, LogOut, PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import logo from "@/assets/hp-logo.png";
import { useAuth } from "@/auth/AuthProvider";
import { useAppTheme } from "@/components/hp/theme";
import ThemeMenu from "@/components/hp/ThemeMenu";
import SelectEnhancer from "@/components/hp/SelectEnhancer";
import { ROLE_LABEL } from "@/components/hp/nav";
import { PageMetaProvider, useRegisterPageMeta, usePageMetaContext } from "@/components/hp/pageMeta";
import { DEFAULT_BANNER_BRAND } from "@/components/hp/PageBanner";
import { initialsOf, shownName, useMyAccount } from "@/components/hp/useMyAccount";
import { greeting } from "@/fisio/data";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePwaInstall } from "./usePwaInstall";
import { useActing } from "./acting";

export interface ShellItem { to: string; label: string; icon: LucideIcon; end?: boolean; /** false = só na barra lateral do computador (a barra inferior do celular tem no máximo 5 abas) */ mobile?: boolean }
export interface ShellLink { to: string; label: string }

const COLLAPSE_KEY = "hp-sb-collapsed-portal";
const InShell = createContext(false);

/** Casca única dos portais (paciente): cápsula de vidro no computador (recolhida ≈ 76 px / expandida ≈ 248 px), barra INFERIOR no celular, cabeçalho translúcido e BANNER por página
 *  (saudação com o nome da pessoa na página inicial; título da rota nas demais). O conteúdo vem das rotas filhas (Outlet).
 *  A autorização real continua nas rotas (RequireAuth), no RLS e nas funções do banco; a casca só organiza a navegação. */
const AppShell = (props: { brand: string; items: ShellItem[]; links?: ShellLink[]; menuExtra?: ReactNode; banner?: ReactNode; /** atalho sempre visível na barra lateral (ex.: gestão que também é fisioterapeuta) */ switchLink?: ShellLink & { testId?: string }; /** títulos de rotas que não estão no menu (ex.: /paciente/proposta) */ routeTitles?: Record<string, string>; children?: ReactNode }) =>
  <PageMetaProvider><InShell.Provider value><Inner {...props} /></InShell.Provider></PageMetaProvider>;

const Inner = ({ brand, items, links = [], menuExtra, banner, switchLink, routeTitles = {}, children }: { brand: string; items: ShellItem[]; links?: ShellLink[]; menuExtra?: ReactNode; banner?: ReactNode; switchLink?: ShellLink & { testId?: string }; routeTitles?: Record<string, string>; children?: ReactNode }) => {
  useAppTheme();
  const { user, roles, signOut } = useAuth(); const pwa = usePwaInstall(); const loc = useLocation(); const account = useMyAccount();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0"); } catch { /* sem storage */ } }, [collapsed]);
  const meta = usePageMetaContext()?.meta ?? null;
  const mobileItems = items.filter((i) => i.mobile !== false);
  const active = items.find((i) => (i.end ? loc.pathname === i.to : loc.pathname === i.to || loc.pathname.startsWith(i.to + "/")));
  const { current: actingFor } = useActing();   // em nome de outra pessoa (responsável): a saudação é da pessoa atendida, não de quem está logado
  const who = shownName(account.data, user?.email); const first = (actingFor?.patient_name ?? who).split(/\s+/)[0] || who;
  const home = active?.end === true;
  const title = meta?.title ?? (home ? `${greeting()}, ${first}` : active?.label ?? routeTitles[loc.pathname.replace(/\/$/, "")] ?? brand);
  const desc = meta?.description ?? (home ? "Seu acompanhamento, em um só lugar." : undefined);
  const side = ({ isActive }: { isActive: boolean }) => `gl-link ${isActive ? "is-active" : ""}`;
  const tab = ({ isActive }: { isActive: boolean }) => `gl-tab ${isActive ? "is-active" : ""}`;
  const Tip = ({ label, children: c }: { label: string; children: ReactNode }) => collapsed
    ? <Tooltip><TooltipTrigger asChild>{c}</TooltipTrigger><TooltipContent side="right" sideOffset={10}>{label}</TooltipContent></Tooltip> : <>{c}</>;
  const Account = ({ className = "" }: { className?: string }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button type="button" className={`gl-avatar ${className}`} aria-label="Menu do usuário" data-testid="portal-conta">{initialsOf(who)}</button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal"><span className="block truncate text-sm text-foreground">{who}</span><span className="block truncate text-xs text-muted-foreground">{user?.email}</span><span className="block text-xs text-muted-foreground">{[...new Set(roles.map((r) => ROLE_LABEL[r.role]))].join(", ")}</span></DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/boas-vindas" data-testid="menu-tutorial">Tutorial</Link></DropdownMenuItem>
        {links.map((l) => <DropdownMenuItem asChild key={l.to}><Link to={l.to}>{l.label}</Link></DropdownMenuItem>)}
        {menuExtra}
        {pwa.canInstall && <DropdownMenuItem onSelect={() => void pwa.install()}><Download size={14} aria-hidden className="mr-2" />Instalar o app</DropdownMenuItem>}
        {pwa.ios && <p className="px-2 py-1.5 text-xs text-muted-foreground">No iPhone: toque em Compartilhar e em “Adicionar à Tela de Início”.</p>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}><LogOut size={14} aria-hidden className="mr-2" />Sair</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const brandMark = DEFAULT_BANNER_BRAND;
  return (
    <div className="gl-root min-h-screen md:flex" data-collapsed={collapsed} data-testid="portal-shell">
      <SelectEnhancer />
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">Ir para o conteúdo</a>
      <aside className="gl-side hidden md:flex" aria-label={`Menu ${brand}`}>
        <Link to={items[0]?.to ?? "/"} className="gl-logo" aria-label={brandMark.name}><img src={logo} alt="" /></Link>
        <button type="button" className="gl-toggle" onClick={() => setCollapsed((v) => !v)} aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"} aria-pressed={collapsed} data-testid="sidebar-toggle">
          {collapsed ? <PanelLeftOpen size={15} aria-hidden /> : <PanelLeftClose size={15} aria-hidden />}</button>
        <p className="gl-brand gl-label">{brand}</p>
        <nav className="gl-nav" aria-label="Seções">{items.map((i) => <Tip key={i.to} label={i.label}><NavLink to={i.to} end={i.end} className={side} aria-label={collapsed ? i.label : undefined}><i.icon size={18} aria-hidden /><span className="gl-label">{i.label}</span></NavLink></Tip>)}</nav>
        {switchLink && <div className="gl-foot"><Tip label={switchLink.label}><Link to={switchLink.to} data-testid={switchLink.testId} className="gl-switch" aria-label={switchLink.label}><ArrowLeftRight size={18} aria-hidden /><span className="gl-label">{switchLink.label}</span></Link></Tip></div>}
      </aside>
      <div className="gl-main-col flex min-w-0 flex-1 flex-col">
        <header className="gl-top">
          <Link to="/" className="gl-top-brand md:hidden" aria-label={brandMark.name}><img src={logo} alt="" /></Link>
          <span className="gl-crumb"><strong>{brand}</strong>{!home && <><span aria-hidden className="gl-crumb-sep">›</span><span className="gl-crumb-page">{title}</span></>}</span>
          <span className="ml-auto flex items-center gap-1.5">
            <ThemeMenu className="gl-iconbtn" />
            <Account />
          </span>
        </header>
        <main id="conteudo" tabIndex={-1} className="gl-main mx-auto w-full max-w-6xl flex-1 px-4 pb-28 md:px-0 md:pb-10" aria-labelledby="titulo-secao">
          <section className="hp-banner" data-variant={home ? "hub" : "page"} data-testid="page-banner" aria-labelledby="titulo-secao">
            <img src={logo} alt="" aria-hidden className="hp-banner-mark" data-mono="1" />
            <div className="hp-banner-text">
              {!home && <p className="hp-banner-eyebrow">{brand}</p>}
              <h1 id="titulo-secao" data-testid="banner-title">{title}</h1>
              {desc && <p className="hp-banner-desc" data-testid="banner-desc" title={desc}>{desc}</p>}
            </div>
            <img src={logo} alt={brandMark.name} className="hp-banner-logo" data-mono="1" />
          </section>
          {banner}{children ?? <Outlet />}
        </main>
      </div>
      <nav aria-label="Seções" className="gl-tabbar fixed inset-x-0 bottom-0 z-30 grid md:hidden" style={{ gridTemplateColumns: `repeat(${mobileItems.length}, minmax(0, 1fr))`, paddingBottom: "env(safe-area-inset-bottom)" }}>
        {mobileItems.map((i) => <NavLink key={i.to} to={i.to} end={i.end} className={tab}><i.icon size={22} aria-hidden /><span>{i.label}</span></NavLink>)}
      </nav>
    </div>
  );
};
export default AppShell;

/** Cabeçalho de página dentro dos portais: o TÍTULO vai para o banner da casca (um h1 só); aqui ficam a frase de apoio e as ações. */
export const PortalPage = ({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) => {
  const inShell = useContext(InShell);
  useRegisterPageMeta(inShell ? { title, description: subtitle } : null);
  return (
    <>
      {inShell
        ? (actions ? <div className="mb-4 flex flex-wrap items-center justify-end gap-3">{actions}</div> : null)
        : <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl">{title}</h1>{subtitle && <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">{subtitle}</p>}</div>{actions}</div>}
      {children}
    </>
  );
};
