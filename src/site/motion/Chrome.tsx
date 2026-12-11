// Cabeçalho, rodapé e metadados compartilhados pelas marcas. Cada marca aplica a própria classe (paleta e tipografia).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Menu, X } from "lucide-react";
import { CookiePreferencias } from "@/components/CookieNotice";
import simbolo from "@/assets/site/brand/hp-simbolo.svg";
import simboloClaro from "@/assets/site/brand/hp-simbolo-claro.svg";
import simboloCare from "@/assets/site/brand/hp-simbolo-care.svg";
import { A, Reveal } from "./Smart";
import { appHref, brandHref, currentHostBrand, APEX, BRAND_PATH, HOSTS_LIVE, type Brand } from "../brands";
import "./chrome.css";

export const BRAND_NAME: Record<Brand, string> = { group: "HP Group", care: "HP Care", performance: "HP Performance", academy: "HP Academy" };

export function usePageMeta(brand: Brand, title: string, description: string, path = "") {
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    const meta = document.querySelector('meta[name="description"]');
    const old = meta?.getAttribute("content");
    meta?.setAttribute("content", description);
    // uma única versão indexável: o subdomínio quando ligado, o caminho do domínio principal enquanto isso
    const link = document.createElement("link");
    link.rel = "canonical";
    // eventos têm um só endereço no domínio principal (/eventos/…), fora do caminho da marca
    const apexPath = path.startsWith("/eventos/") ? path : path ? `${BRAND_PATH[brand].replace(/\/$/, "")}${path}` : BRAND_PATH[brand];
    link.href = HOSTS_LIVE ? `https://${brand === "group" ? APEX : `${brand}.${APEX}`}${path || "/"}` : `https://${APEX}${apexPath}`;
    document.head.appendChild(link);
    return () => { document.title = previous; if (old != null) meta?.setAttribute("content", old); link.remove(); };
  }, [brand, title, description, path]);
}

const Access = () => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => { document.removeEventListener("keydown", close); document.removeEventListener("pointerdown", close); };
  }, [open]);
  return (
    <div className="bh-access" ref={box}>
      <button type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)}>Acessar <ChevronDown size={14} aria-hidden /></button>
      {open && <div className="bh-menu">
        {[["/paciente", "Área do paciente"], ["/fisio", "Portal do fisioterapeuta"], ["/aluno", "Academy (aluno)"]].map(([to, label]) => <A key={to} to={appHref(to)} onClick={() => setOpen(false)}>{label}</A>)}
      </div>}
    </div>
  );
};

export function BrandHeader({ brand, links, cta, tone = "dark", children }: {
  brand: Brand; links: [string, string][]; cta?: { to?: string; label: string; onClick?: () => void }; tone?: "dark" | "light"; children?: ReactNode;
}) {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const home = currentHostBrand() ? "/" : BRAND_PATH[brand];
  const nav = links.map(([to, label]) => to.startsWith("#")
    ? <a key={to} href={to} onClick={() => setOpen(false)}>{label}</a>
    : <A key={to} to={to} onClick={() => setOpen(false)}>{label}</A>);
  return (
    <header className="bh" data-solid={solid || open} data-tone={tone} data-brand={brand}>
      <a className="bh-skip" href="#conteudo">Pular para o conteúdo</a>
      <div className="bh-row">
        <A to={home} className="bh-brand" aria-label={`${BRAND_NAME[brand]}: início`}>
          <img src={tone === "light" ? simboloClaro : brand === "care" ? simboloCare : simbolo} alt="" aria-hidden />
          <span>{BRAND_NAME[brand]}</span>
        </A>
        <nav className="bh-links" aria-label="Seções">{nav}{children}</nav>
        <div className="bh-end">
          {brand !== "group" && <A to={brandHref("group")} className="bh-group">HP Group</A>}
          <Access />
          {cta && (cta.to ? <A to={cta.to} className="bh-cta" onClick={cta.onClick}>{cta.label}</A> : <button type="button" className="bh-cta" onClick={cta.onClick}>{cta.label}</button>)}
          <button type="button" className="bh-burger" aria-label={open ? "Fechar menu" : "Abrir menu"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}</button>
        </div>
      </div>
      {open && <nav className="bh-drawer" aria-label="Menu">
        {nav}
        {brand !== "group" && <A to={brandHref("group")}>HP Group</A>}
        <A to={appHref("/paciente")}>Área do paciente</A><A to={appHref("/fisio")}>Portal do fisioterapeuta</A><A to={appHref("/aluno")}>Academy (aluno)</A>
      </nav>}
    </header>
  );
}

/** Fecho das páginas de marca: o símbolo da HP e a frase da casa, centralizados, antes do rodapé. */
export function Signature({ brand }: { brand: Brand }) {
  return (
    <section className="bsig" data-brand={brand} aria-label="Assinatura da HP">
      <Reveal>
        <img src={simboloClaro} alt="Símbolo da HP" />
        <p>Não espere perder movimentos para descobrir o valor de se movimentar.</p>
      </Reveal>
    </section>
  );
}

export function BrandFooter({ brand, children }: { brand: Brand; children?: ReactNode }) {
  const others = (["care", "performance", "academy"] as const).filter((b) => b !== brand);
  return (
    <footer className="bf" data-brand={brand}>
      <div className="bf-row">
        <div>
          <p className="bf-brand">{BRAND_NAME[brand]}</p>
          <p>Uma marca <A to={brandHref("group")}>HP Group</A>.</p>
          {children}
        </div>
        <nav aria-label="Outras frentes">{others.map((b) => <A key={b} to={brandHref(b)}>{BRAND_NAME[b]}</A>)}</nav>
        <nav aria-label="Institucional">
          <a href="tel:+5511913634424">(11) 91363-4424</a>
          <a href="https://instagram.com/hpfisiogroup" target="_blank" rel="noopener noreferrer">@hpfisiogroup</a>
          <A to={appHref(brand === "academy" ? "/academy/privacidade" : "/privacidade")}>Política de Privacidade</A>
          <CookiePreferencias />
        </nav>
      </div>
      <p className="bf-copy">© {new Date().getFullYear()} HP Group</p>
    </footer>
  );
}
