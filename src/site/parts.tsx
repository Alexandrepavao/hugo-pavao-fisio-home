import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import symbol from "@/assets/site/hp-symbol.svg";
import hugo from "@/assets/site/hugo-pavao.webp";
import { useSiteContent, type SiteItem } from "./data";
import "./site.css";

/** Monograma oficial HP + composição tipográfica da frente (as frentes ainda não têm logotipo próprio aprovado). */
export const HpMark = ({ front }: { front?: "Care" | "Performance" | "Academy" }) => (
  <span className="hpg-mark">
    <img src={symbol} alt="" aria-hidden />
    <span>HP {front ?? "Group"}{front && <small>HP GROUP</small>}</span>
  </span>
);

export const usePageMeta = (title: string, description: string) => {
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    const meta = document.querySelector('meta[name="description"]');
    const old = meta?.getAttribute("content");
    meta?.setAttribute("content", description);
    return () => { document.title = previous; if (old != null) meta?.setAttribute("content", old); };
  }, [title, description]);
};

export const SLOGAN = "Não espere perder movimentos para descobrir o valor de se movimentar.";

/** As palavras acendem conforme a frase sobe pela tela. Com movimento reduzido, ela já aparece inteira. */
export const Slogan = ({ className = "" }: { className?: string }) => {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = SLOGAN.split(" ");
  const [on, setOn] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setOn(words.length); return; }
    const update = () => {
      const el = ref.current; if (!el) return;
      const { top, height } = el.getBoundingClientRect();
      const p = (window.innerHeight * 0.95 - top) / Math.max(window.innerHeight * 0.4, height);
      setOn(Math.round(Math.min(1, Math.max(0, p)) * words.length));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, [words.length]);
  return (
    <p ref={ref} className={`hpg-slogan ${className}`}>
      {words.map((w, i) => <span key={i} data-on={i < on}>{w}{i < words.length - 1 ? " " : ""}</span>)}
    </p>
  );
};

/** Quem está por trás: foto real. O texto vem do Hub (conteúdo "biografia"); sem cadastro, só o que já está confirmado. */
export const About = () => {
  const bio = useSiteContent().data?.find((i) => i.kind === "bio");
  return (
    <section id="quem" className="section bg-card border-y border-border">
      <div className="container-hp grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20 items-center">
        <img src={bio?.image_url ?? hugo} alt={bio?.title ?? "Hugo Pavão, fisioterapeuta"} width={580} height={716} loading="lazy" className="hpg-photo aspect-[4/5] max-w-md w-full mx-auto" />
        <div>
          <p className="eyebrow">Quem está por trás</p>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl text-navy-900 mt-5">{bio?.title ?? "Hugo Pavão"}</h2>
          <p className="text-[13px] uppercase tracking-[0.2em] text-navy-400 mt-4">{bio?.subtitle ?? "Fisioterapeuta · HP Group"}</p>
          {bio?.body
            ? bio.body.split(/\n{2,}/).map((p, i) => <p key={i} className="text-navy-700 mt-6 max-w-xl whitespace-pre-line">{p}</p>)
            : <>
              <p className="text-navy-700 mt-8 max-w-xl">O cuidado funciona melhor quando acontece na rotina real da pessoa. É dessa convicção que a HP parte: escuta atenta, plano individualizado e acompanhamento próximo.</p>
              <p className="text-navy-400 mt-5 max-w-xl">São Paulo capital e o Grande ABC são a praça de origem, com atendimento direto. Em outras regiões, a HP atua por uma rede de fisioterapeutas parceiros, conforme a disponibilidade.</p>
            </>}
        </div>
      </div>
    </section>
  );
};

const Card = ({ item }: { item: SiteItem }) => (
  <li className="border border-border bg-card p-7 flex flex-col gap-4">
    {item.sponsored && <p className="text-[11px] uppercase tracking-[0.18em] text-accent">Conteúdo patrocinado</p>}
    {item.image_url && <img src={item.image_url} alt={item.kind === "testimonial" ? "" : item.title} loading="lazy" className={item.kind === "testimonial" ? "h-14 w-14 rounded-full object-cover" : "h-14 w-auto object-contain self-start"} />}
    {item.body && <p className="text-navy-700 text-[15px]">{item.kind === "testimonial" ? `“${item.body}”` : item.body}</p>}
    <div className="mt-auto">
      <p className="text-navy-900 font-medium">{item.title}</p>
      {item.subtitle && <p className="text-[13px] text-navy-400">{item.subtitle}</p>}
      {item.url && <a href={item.url} target="_blank" rel={item.sponsored ? "noopener noreferrer sponsored" : "noopener noreferrer"} className="inline-block mt-2 text-[13px] text-accent hover:text-navy-900">{item.kind === "press" ? "Ler a matéria" : "Conhecer"}</a>}
    </div>
  </li>
);

/** Depoimentos autorizados, parceiros confirmados e imprensa. Nada é inventado: sem item cadastrado, a seção não existe. */
export const Trust = () => {
  const items = useSiteContent().data ?? [];
  const groups = ([["testimonial", "depoimentos", "Depoimentos"], ["partner", "parceiros", "Parceiros"], ["press", "midia", "HP Group na mídia"]] as const)
    .map(([kind, id, title]) => ({ id, title, list: items.filter((i) => i.kind === kind) }))
    .filter((g) => g.list.length);
  if (!groups.length) return null;
  return (
    <>
      {groups.map((g) => (
        <section key={g.id} id={g.id} className="section !py-20">
          <div className="container-hp">
            <h2 className="text-2xl sm:text-3xl text-navy-900 mb-8">{g.title}</h2>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{g.list.map((i) => <Card key={i.id} item={i} />)}</ul>
          </div>
        </section>
      ))}
    </>
  );
};

export const NextStep = ({ to, title, text }: { to: string; title: string; text: string }) => (
  <Link to={to} className="group flex flex-col gap-2 border border-border bg-card p-6 transition-colors hover:border-accent">
    <span className="font-display text-lg text-navy-900 font-semibold">{title}</span>
    <span className="text-[14px] text-navy-400 leading-relaxed">{text}</span>
    <span aria-hidden className="mt-auto pt-3 text-accent transition-transform group-hover:translate-x-1">→</span>
  </Link>
);
