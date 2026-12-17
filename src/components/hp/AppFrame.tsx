import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronsUpDown, LayoutDashboard, PanelLeftClose, PanelLeftOpen, Settings, Stethoscope, type LucideIcon } from "lucide-react";
import logo from "@/assets/hp-logo.png";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth, type AppRole } from "@/auth/AuthProvider";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { featureOn, type FeatureKey } from "@/lib/release";
import CommandMenu from "./CommandMenu";
import HeaderBar, { AppTile } from "./HeaderBar";
import PageBanner from "./PageBanner";
import { PageMetaProvider, usePageMetaContext, type PageMeta } from "./pageMeta";
import { HelpInvite, HelpProvider } from "./ajuda/ajuda";
import ReturnLink from "./ReturnLink";
import { APPS, appById, appVisible, type AppId } from "./apps";
import { useAppTheme } from "./theme";
import { usePfAccess } from "@/pages/admin/finance/personal/pf";

export interface FrameNavItem { to: string; label: string; icon: LucideIcon; end?: boolean; managerOnly?: boolean; roles?: AppRole[]; feature?: FeatureKey; keywords?: string; /** só para quem tem acesso individual às finanças pessoais (não depende de papel) */ pfOnly?: boolean }
export interface FrameNavSection { label?: string; items: FrameNavItem[] }

/** Moldura única dos aplicativos: cabeçalho em largura total (marca HP, aplicativo ▸ seção, busca, notificações, tema, perfil) e, abaixo, a sidebar CONTEXTUAL do
 *  aplicativo atual (nunca a de outro aplicativo) — identidade do app com seletor, “Voltar ao Hub”, grupos, item ativo em destaque, recolhimento no desktop e
 *  gaveta no celular. Cada aplicativo só passa a própria navegação. */
type FrameProps = { appId: AppId; nav: FrameNavSection[]; managerRoles?: AppRole[]; footer?: ReactNode; profileExtra?: ReactNode; children: ReactNode };
const AppFrame = (props: FrameProps) => <PageMetaProvider><HelpProvider><AppFrameInner {...props} /></HelpProvider></PageMetaProvider>;

const AppFrameInner = ({ appId, nav, managerRoles = ["manager", "ops_admin", "unit_manager"], footer, profileExtra, children }: FrameProps) => {
  useAppTheme();
  const app = appById(appId);
  const { hasRole } = useAuth();
  const location = useLocation();
  const storageKey = `hp-sb-collapsed-${appId}`;
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(storageKey) === "1"; } catch { return false; } });
  // Telas "imersivas" (Conversas): menu recolhido na primeira vez; a escolha de cada pessoa é guardada à parte e não altera o comportamento normal do Hub.
  const { user } = useAuth();
  const immKey = `hp-sb-collapsed-imersivo-${user?.id ?? "anon"}`;
  const [immCollapsed, setImmCollapsed] = useState(() => { try { return localStorage.getItem(immKey) !== "0"; } catch { return true; } });
  useEffect(() => { try { setImmCollapsed(localStorage.getItem(immKey) !== "0"); } catch { /* sem storage */ } }, [immKey]);
  const [drawer, setDrawer] = useState(false);
  const [cmd, setCmd] = useState(false);
  const isManagerLike = hasRole(...managerRoles);
  const pfAccess = usePfAccess().data === true;

  useEffect(() => { try { localStorage.setItem(storageKey, collapsed ? "1" : "0"); } catch { /* sem storage */ } }, [collapsed, storageKey]);
  const setImm = (v: boolean | ((x: boolean) => boolean)) => setImmCollapsed((prev) => { const next = typeof v === "function" ? v(prev) : v; try { localStorage.setItem(immKey, next ? "1" : "0"); } catch { /* sem storage */ } return next; });
  useEffect(() => { setDrawer(false); }, [location.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setCmd((v) => !v); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visible = (i: FrameNavItem) => (!i.managerOnly || isManagerLike) && (!i.roles || hasRole(...i.roles)) && (!i.feature || featureOn(i.feature)) && (!i.pfOnly || pfAccess);
  const sections = useMemo(() => nav.map((s) => ({ ...s, items: s.items.filter(visible) })).filter((s) => s.items.length), [nav, isManagerLike, hasRole, pfAccess]); // eslint-disable-line react-hooks/exhaustive-deps
  const flatItems = useMemo(() => nav.flatMap((s) => s.items), [nav]);
  // Item ativo = o que melhor casa com a URL (caminho e, quando o item tem parâmetros, os parâmetros: ex. Unidades × Configurações em /admin/configuracoes).
  const onAccount = location.pathname === "/admin/conta" || location.pathname.startsWith("/admin/conta/");
  const activeItem = useMemo(() => {
    if (onAccount) return undefined; // Configurações da conta não é item de nenhum aplicativo: nada fica marcado na lista
    const cur = new URLSearchParams(location.search);
    const scored = flatItems.map((i) => {
      const [path, qs] = i.to.split("?");
      const pathOk = i.end ? location.pathname === path : location.pathname === path || location.pathname.startsWith(path + "/");
      if (!pathOk) return null;
      const want = qs ? [...new URLSearchParams(qs)] : [];
      const queryOk = want.every(([k, v]) => cur.get(k) === v);
      return { i, queryOk, keys: want.length, len: path.length };
    }).filter(Boolean) as { i: FrameNavItem; queryOk: boolean; keys: number; len: number }[];
    const ok = scored.filter((x) => x.queryOk);
    const pool = ok.length ? ok : scored;
    pool.sort((a, b) => b.len - a.len || b.keys - a.keys);
    return pool[0]?.i ?? flatItems[0];
  }, [flatItems, location.pathname, location.search, onAccount]);
  const apps = useMemo(() => APPS.filter((a) => appVisible(a) && (a.id === "hub" || !a.roles || hasRole(...a.roles))), [hasRole]);
  const isHub = appId === "hub";
  // Banner único da página: o título declarado pela própria página (PageHead/useRegisterPageMeta) ou, sem declaração, o nome do item ativo do menu do aplicativo.
  const declared = usePageMetaContext()?.meta ?? null;
  const immersive = declared?.variant === "immersive" && !onAccount;
  const isCollapsed = immersive ? immCollapsed : collapsed;
  const toggleCollapsed = () => (immersive ? setImm((v) => !v) : setCollapsed((v) => !v));
  // Item de menu que se distingue por parâmetro de URL (Vendas × Contas a receber, Contratos, Empresas, Unidades…): o banner leva o NOME DO ITEM aberto, mantendo a descrição declarada pela página.
  const byParam = !onAccount && activeItem?.to.includes("?") ? activeItem.label : null;
  const bannerMeta: PageMeta = declared ? { ...declared, title: byParam ?? declared.title } : { title: onAccount ? "Configurações" : activeItem?.label ?? app.label, variant: isHub && !onAccount && !activeItem ? "hub" : "page" };

  const Switcher = ({ compact, onNavigate }: { compact: boolean; onNavigate?: () => void }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="hp-sb-app" aria-label={`Aplicativo atual: ${app.label}. Abrir a lista de aplicativos`} title={compact ? app.label : undefined}>
          <AppTile app={app} size="lg" />
          {!compact && <><span className="hp-sb-app-text"><strong>{app.label}</strong><small>{app.description}</small></span><ChevronsUpDown size={15} aria-hidden /></>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Aplicativos</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {apps.map((a) => <DropdownMenuItem key={a.id} asChild><Link to={a.to} onClick={onNavigate} className="gap-2.5"><AppTile app={a} size="sm" /><span className="min-w-0"><span className="block text-sm font-medium leading-4">{a.label}</span><span className="block text-[11px] text-muted-foreground truncate">{a.description}</span></span></Link></DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  /** Item da sidebar; recolhida, o nome completo aparece em tooltip (hover e foco de teclado). */
  const Tip = ({ compact, label, children }: { compact: boolean; label: string; children: ReactNode }) => compact
    ? <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent side="right" sideOffset={10}>{label}</TooltipContent></Tooltip> : <>{children}</>;

  const SidebarBody = ({ compact, onNavigate }: { compact: boolean; onNavigate?: () => void }) => (<>
    {!onNavigate && <>
      <Link to={flatItems[0]?.to ?? "/admin"} className="hp-sb-logo" aria-label="HP Group — início do aplicativo"><img src={logo} alt="" /></Link>
      <button type="button" className="hp-sb-toggle" onClick={toggleCollapsed} aria-label={isCollapsed ? "Expandir menu lateral" : "Recolher menu lateral"} aria-pressed={isCollapsed} data-testid="sidebar-toggle">
        {isCollapsed ? <PanelLeftOpen size={15} aria-hidden /> : <PanelLeftClose size={15} aria-hidden />}</button>
    </>}
    <Switcher compact={compact} onNavigate={onNavigate} />
    {isManagerLike && hasRole("physio") && (   /* gestão que também atende como fisioterapeuta: atalho sempre visível, em qualquer aplicativo */
      <div className="hp-sb-back">
        <Tip compact={compact} label="Alterar para a área de fisioterapia"><Link to="/fisio" className="hp-sb-link" onClick={onNavigate} aria-label="Ir para a Área fisio" data-testid="go-fisio"
          style={{ background: "color-mix(in srgb, var(--app-accent, #1d4ed8) 12%, transparent)", fontWeight: 600 }}><Stethoscope aria-hidden /><span className="hp-sb-text">Área fisio</span></Link></Tip>
      </div>
    )}
    {!isHub && (
      <div className="hp-sb-back">
        <Tip compact={compact} label="Voltar ao Hub"><Link to="/admin" className="hp-sb-link" onClick={onNavigate} aria-label="Voltar ao Hub"><LayoutDashboard aria-hidden /><span className="hp-sb-text">Voltar ao Hub</span></Link></Tip>
      </div>
    )}
    <nav aria-label={isHub ? "Navegação principal" : `Navegação do ${app.label}`} className="hp-sb-nav">
      {sections.map((s, si) => (
        <div key={si} className="hp-sb-group">
          {s.label && <p className="hp-sb-group-label">{s.label}</p>}
          {s.items.map((i) => (
            <Tip key={i.to} compact={compact} label={i.label}><Link to={i.to} onClick={onNavigate} aria-label={compact ? i.label : undefined} aria-current={activeItem === i ? "page" : undefined} className="hp-sb-link">
              <i.icon aria-hidden /><span className="hp-sb-text">{i.label}</span>
            </Link></Tip>
          ))}
        </div>
      ))}
    </nav>
    {footer}
    <div className="hp-sb-foot" style={footer ? { borderTop: 0, marginTop: 0, paddingTop: 0 } : undefined}>
      <Tip compact={compact} label="Configurações"><Link to="/admin/conta" onClick={onNavigate} aria-label={compact ? "Configurações" : undefined} aria-current={onAccount ? "page" : undefined} className="hp-sb-link" data-testid="sidebar-configuracoes">
        <Settings aria-hidden /><span className="hp-sb-text">Configurações</span>
      </Link></Tip>
    </div>
  </>);

  return (
    <div className="hp-shell" data-collapsed={isCollapsed} data-immersive={immersive ? "1" : undefined} data-app={app.id} style={{ ["--app-accent" as string]: app.accent }}>
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-card focus:px-3 focus:py-2 focus:rounded">Ir para o conteúdo</a>
      <HeaderBar app={app} section={onAccount ? "Configurações" : activeItem?.label ?? ""} apps={apps} collapsed={isCollapsed} onToggleCollapsed={toggleCollapsed} drawerOpen={drawer}
        onOpenDrawer={() => setDrawer(true)} onSearch={() => setCmd(true)} homeTo={flatItems[0]?.to ?? "/admin"}
        profileExtra={<>{!isHub && <DropdownMenuItem asChild><Link to="/admin">Voltar ao Hub</Link></DropdownMenuItem>}{profileExtra}</>} />

      <aside className="hp-sidebar hp-sidebar-desktop" data-collapsed={isCollapsed} aria-label={isHub ? "Barra lateral" : `Barra lateral do ${app.label}`}>
        <SidebarBody compact={isCollapsed} />
      </aside>

      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent side="left" className="hp-menu-mobile hp-sidebar hp-sidebar-sheet p-0 w-80 border-0" style={{ ["--app-accent" as string]: app.accent }}>
          <SheetTitle className="sr-only">{`Menu do ${app.label}`}</SheetTitle><SheetDescription className="sr-only">{`Navegação do ${app.label}`}</SheetDescription>
          <SidebarBody compact={false} onNavigate={() => setDrawer(false)} />
        </SheetContent>
      </Sheet>

      <div className="hp-main">
        <main id="conteudo" className="hp-content" data-immersive={immersive ? "1" : undefined} tabIndex={-1} aria-labelledby="titulo-secao">
          {immersive ? <h1 id="titulo-secao" className="sr-only" data-testid="banner-title">{bannerMeta.title}</h1> : <><PageBanner app={app} meta={bannerMeta} /><ReturnLink /><HelpInvite /></>}
          {children}</main>
      </div>
      <CommandMenu open={cmd} onOpenChange={setCmd} />
    </div>
  );
};

export default AppFrame;
