import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { ArrowLeftRight, Handshake, CalendarCheck, CalendarDays, Download, Dumbbell, Home, LifeBuoy, LogOut, Moon, Sun, TrendingUp, Users, Wallet, type LucideIcon } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useAppTheme, applyTheme, readTheme, THEME_KEY, type ThemeMode } from "@/components/hp/theme";
import { ROLE_LABEL } from "@/components/hp/nav";
import { PageMetaProvider, usePageMetaContext } from "@/components/hp/pageMeta";
import { DEFAULT_BANNER_BRAND } from "@/components/hp/PageBanner";
import { HelpInvite, HelpMenu, HelpProvider } from "@/components/hp/ajuda/ajuda";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { usePwaInstall } from "@/portal/usePwaInstall";
import "@/styles/fisio.css";

interface Item { to: string; label: string; icon: LucideIcon; end?: boolean; tab?: boolean }
export const FISIO_NAV: Item[] = [
  { to: "/fisio", label: "Início", icon: Home, end: true, tab: true },
  { to: "/fisio/pacientes", label: "Pacientes", icon: Users, tab: true },
  { to: "/fisio/agenda", label: "Agenda", icon: CalendarDays, tab: true },
  { to: "/fisio/dia", label: "Meu dia", icon: CalendarCheck, tab: true },
  { to: "/fisio/desempenho", label: "Desempenho", icon: TrendingUp, tab: true },
  { to: "/fisio/repasses", label: "Repasses", icon: Wallet },
  { to: "/fisio/treinos", label: "Biblioteca de exercícios", icon: Dumbbell },
  { to: "/fisio/chamados", label: "Chamados", icon: LifeBuoy },
  { to: "/academy/oportunidades", label: "Oportunidades", icon: Handshake },   // mesmo módulo da Academy (HP Oportunidades)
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
  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  useEffect(() => { applyTheme(theme); try { localStorage.setItem(THEME_KEY, theme); } catch { /* sem storage */ } }, [theme]);
  const gestao = hasRole("manager", "ops_admin", "unit_manager");
  const active = FISIO_NAV.find((i) => (i.end ? loc.pathname === i.to : loc.pathname === i.to || loc.pathname.startsWith(i.to + "/")));
  const title = meta?.title ?? active?.label ?? "Portal do fisioterapeuta"; const desc = meta?.description;
  const side = FISIO_NAV; const tabs = FISIO_NAV.filter((i) => i.tab);
  return (
    <div className="fx fx-root" data-testid="fisio-shell">
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">Ir para o conteúdo</a>
      <aside className="fx-side" aria-label="Menu Portal do fisioterapeuta">
        <div className="fx-brand"><Link to="/fisio" aria-label={brand.name}><img src={brand.logoSrc} alt={brand.name} /></Link><span>Portal do<br />fisioterapeuta</span></div>
        <nav className="fx-nav" aria-label="Seções do portal">{side.map((i) => <NavLink key={i.to} to={i.to} end={i.end}><i.icon size={18} aria-hidden />{i.label}</NavLink>)}</nav>
        {gestao && <div className="fx-side-foot"><Link to="/admin" data-testid="go-gestao" className="fx-btn fx-btn-ghost"><ArrowLeftRight size={16} aria-hidden />Alterar para a gestão</Link></div>}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="fx-top" data-testid="page-banner">
          <Link to="/fisio" className="fx-top-brand" aria-label={brand.name}><img src={brand.logoSrc} alt="" /></Link>
          <div className="fx-top-title"><h1 id="titulo-secao" data-testid="banner-title">{title}</h1>{desc && <p title={desc} data-testid="banner-desc">{desc}</p>}</div>
          <div className="fx-top-actions">
            <HelpMenu />
            <button type="button" className="fx-iconbtn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "Usar tema claro" : "Usar tema escuro"}>{theme === "dark" ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}</button>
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
          {desc && <p className="fx-mdesc">{desc}</p>}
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
