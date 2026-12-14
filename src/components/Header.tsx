import { useEffect, useRef, useState } from "react";
import { ChevronDown, Menu, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useStartJourney } from "@/lib/useStartJourney";
import { HpMark } from "@/site/parts";

const links = [
  { label: "O grupo", to: "/#grupo" },
  { label: "HP Care", to: "/care" },
  { label: "HP Performance", to: "/performance" },
  { label: "HP Academy", to: "/academy" },
  { label: "Seja parceiro", to: "/seja-parceiro" },
];

// Áreas que já existem; cada uma pede o próprio login. "Paciente" segue como nome da área de quem é atendido.
const access = [
  { label: "Área do paciente", to: "/paciente" },
  { label: "Portal do fisioterapeuta", to: "/fisio" },
  { label: "Área do aluno (Academy)", to: "/aluno" },
];

/** `action="care"` mostra o botão de agendar avaliação; as páginas do grupo e da Performance têm chamada própria. */
const Header = ({ action = "care" }: { action?: "care" | "none" }) => {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { pathname, hash } = useLocation();
  const accessRef = useRef<HTMLDivElement>(null);
  const startAtendimento = useStartJourney("atendimento");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => { setOpen(false); setMenu(false); }, [pathname, hash]);

  useEffect(() => {
    if (!menu && !open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenu(false); setOpen(false); } };
    const out = (e: MouseEvent) => { if (!accessRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("keydown", key); document.addEventListener("mousedown", out);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("mousedown", out); };
  }, [menu, open]);

  return (
    <header className={`sticky top-0 z-40 border-b transition-colors duration-300 ${scrolled || open ? "hpg-glass border-border" : "bg-background border-transparent"}`}>
      <a href="#conteudo" className="hpg-skip">Pular para o conteúdo</a>
      <div className="px-6 sm:px-8"><div className="container-hp flex items-center justify-between gap-6 py-4">
        <Link to="/" aria-label="HP Group — página inicial" className="shrink-0"><HpMark /></Link>

        <nav aria-label="Principal" className="hidden lg:flex items-center gap-7">
          {links.map((l) => (
            <Link key={l.to} to={l.to} className="hpg-navlink" aria-current={pathname === l.to ? "page" : undefined}>{l.label}</Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <div ref={accessRef} className="relative hidden lg:block">
            <button type="button" className="inline-flex items-center gap-1.5 border border-border px-4 py-2.5 text-[13px] uppercase tracking-[0.14em] text-navy-900 hover:border-accent transition-colors"
              aria-expanded={menu} aria-controls="menu-acessar" onClick={() => setMenu((v) => !v)}>
              Acessar<ChevronDown className="w-4 h-4" aria-hidden />
            </button>
            {menu && (
              <ul id="menu-acessar" className="absolute right-0 mt-2 w-64 border border-border bg-card shadow-lg py-2">
                {access.map((a) => <li key={a.to}><Link to={a.to} className="block px-5 py-3 text-[14px] text-navy-700 hover:bg-background hover:text-navy-900">{a.label}</Link></li>)}
              </ul>
            )}
          </div>
          {action === "care" && (
            <button onClick={startAtendimento} className="hidden sm:inline-flex lg:hidden xl:inline-flex bg-primary text-primary-foreground text-[13px] uppercase tracking-[0.14em] px-6 py-3 hover:bg-navy-900 transition-colors">
              Agendar Avaliação
            </button>
          )}
          <button type="button" className="lg:hidden text-navy-900 p-2" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Fechar menu" : "Abrir menu"}>
            {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div></div>

      {open && (
        <div className="lg:hidden border-t border-border px-6 py-6 flex flex-col gap-1 max-h-[calc(100dvh-76px)] overflow-y-auto">
          <nav aria-label="Principal" className="flex flex-col">
            {links.map((l) => <Link key={l.to} to={l.to} onClick={() => setOpen(false)} className="py-3 text-navy-900">{l.label}</Link>)}
          </nav>
          <p className="text-[12px] uppercase tracking-[0.22em] text-accent mt-4">Acessar</p>
          {access.map((a) => <Link key={a.to} to={a.to} onClick={() => setOpen(false)} className="py-3 text-navy-700">{a.label}</Link>)}
          {action === "care" && (
            <button onClick={() => { setOpen(false); startAtendimento(); }} className="bg-primary text-primary-foreground text-[13px] uppercase tracking-[0.14em] px-6 py-3 mt-4">
              Agendar Avaliação
            </button>
          )}
        </div>
      )}
    </header>
  );
};

export default Header;
