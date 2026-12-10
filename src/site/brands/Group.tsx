// Portal institucional HP Group: abertura com os fios que se trançam e viram três caminhos, passagem horizontal pelas marcas,
// aplicativos, quem está por trás, rede, prova social cadastrada e os caminhos de cada público.
import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import "@fontsource-variable/figtree";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/archivo/wdth-italic.css";
import "@fontsource-variable/bricolage-grotesque";
import Footer from "@/components/Footer";
import hugo from "@/assets/site/hugo-pavao.webp";
import { BrandHeader, usePageMeta } from "../motion/Chrome";
import { StaticFilaments, type FilamentColors } from "../motion/FilamentsStatic";
import { A, Loop, Reveal, useReducedMotionPref, useScrollProgress } from "../motion/Smart";
import { DemoLabel, Laptop, Phone } from "../motion/Devices";
import { appHref, brandHref } from "../brands";
import { useSiteContent, type SiteItem } from "../data";
import "./group.css";

// a biblioteca 3D chega depois do texto: a primeira dobra não espera por ela
const Filaments = lazy(() => import("../motion/Filaments"));

export const COLORS: FilamentColors = { ink: "#123059", paper: "#f6f1e7", care: "#5f8a6b", performance: "#8fae14", academy: "#b8743a" };

const OLD_ANCHORS: Record<string, string> = { "#especialidades": "especialidades", "#como-funciona": "como-funciona", "#cobertura": "cobertura", "#faq": "faq", "#sobre": "" };

const ENDS = [
  { brand: "care" as const, name: "HP Care", where: "Em casa", line: "Fisioterapia domiciliar e acompanhamento." },
  { brand: "performance" as const, name: "HP Performance", where: "No esporte", line: "Fisioterapia esportiva, parcerias e eventos." },
  { brand: "academy" as const, name: "HP Academy", where: "Na formação", line: "Clínica e gestão para fisioterapeutas." },
];

/** Palco da abertura: os fios ficam presos à tela enquanto a rolagem os trança e abre. */
const Stage = () => {
  const reduced = useReducedMotionPref();
  const progress = useRef(0);
  const sticky = useRef<HTMLDivElement>(null);
  const ref = useScrollProgress<HTMLElement>((p) => {
    progress.current = reduced ? 1 : p;
    const el = sticky.current;
    if (!el) return;
    el.style.setProperty("--p", p.toFixed(4));
    el.dataset.act = p < 0.22 ? "1" : p < 0.66 ? "2" : "3";
  });
  const colors = useMemo(() => COLORS, []);
  return (
    <section ref={ref} className="gx-stage" aria-label="HP Group">
      <div ref={sticky} className="gx-sticky" data-act="1">
        <Suspense fallback={null}>{reduced ? <div className="fil" aria-hidden><StaticFilaments colors={colors} /></div> : <Filaments progress={progress} colors={colors} still={reduced} />}</Suspense>
        <div className="gx-veil" aria-hidden />

        <div className="gx-act gx-hero">
          <h1>Cuidado, performance e conhecimento. <em>Conectados por você.</em></h1>
          <p>Três frentes conectadas para cuidar do movimento, acompanhar sua evolução e desenvolver quem cuida.</p>
          <nav className="gx-doors" aria-label="Escolha uma frente">
            {ENDS.map((e) => (
              <A key={e.brand} to={brandHref(e.brand)} className={`gx-door is-${e.brand}`}>
                <span>{e.where}</span><b>{e.name} <ArrowUpRight size={18} aria-hidden /></b>
              </A>
            ))}
          </nav>
        </div>

        <div className="gx-act gx-braid">
          <p>Escuta, plano individualizado e acompanhamento: o que muda é o momento de quem chega. O jeito de cuidar do movimento é o mesmo.</p>
        </div>

        <ul className="gx-act gx-ends">
          {ENDS.map((e) => (
            <li key={e.brand} className={`is-${e.brand}`}>
              <A to={brandHref(e.brand)}><b>{e.name}</b><span>{e.line}</span><i aria-hidden><ArrowRight size={18} /></i></A>
            </li>
          ))}
        </ul>
        <p className="gx-hint" aria-hidden>Role para conectar os fios</p>
      </div>
    </section>
  );
};

/** Três composições largas lado a lado. No celular e com movimento reduzido viram uma coluna. */
const Panels = () => {
  const track = useRef<HTMLDivElement>(null);
  const ref = useScrollProgress<HTMLElement>((p) => {
    // pequenas pausas no começo e no fim para a primeira e a última marca respirarem
    const h = Math.min(1, Math.max(0, (p - 0.08) / 0.84));
    track.current?.style.setProperty("--h", h.toFixed(4));
  });
  const show = (i: number) => {
    const el = ref.current;
    if (!el || window.innerWidth < 960) return;
    const span = el.offsetHeight - window.innerHeight;
    if (span > 0) window.scrollTo({ top: el.offsetTop + span * (0.08 + (i / 2) * 0.84), behavior: "instant" });
  };
  return (
    <section ref={ref} id="frentes" className="gx-pan" aria-label="As três frentes">
      <div className="gx-pan-sticky">
        <div ref={track} className="gx-track">
          <article className="gx-panel is-care">
            <div className="gx-panel-media"><Loop name="care-casa" alt="Pessoa idosa fazendo alongamento em casa com acompanhamento" /></div>
            <div className="gx-panel-text">
              <p className="gx-tag">HP Care</p>
              <h2>A fisioterapia vai até a sua rotina.</h2>
              <p>Avaliação individual em casa, plano definido pelo profissional e acompanhamento da evolução, com a família por perto quando faz sentido.</p>
              <A to={brandHref("care")} className="gx-go" onFocus={() => show(0)}>Conhecer a HP Care <ArrowRight size={18} aria-hidden /></A>
            </div>
          </article>

          <article className="gx-panel is-performance">
            <div className="gx-panel-media"><Loop name="perf-saibro" alt="Treino de tênis em quadra de saibro" /></div>
            <div className="gx-panel-text">
              <p className="gx-tag">HP Performance</p>
              <h2>Para quem vive o esporte.</h2>
              <p>Avaliação, preparação, acompanhamento e recuperação, integrados à rotina de treino e competição.</p>
              <A to={brandHref("performance")} className="gx-go" onFocus={() => show(1)}>Conhecer a HP Performance <ArrowRight size={18} aria-hidden /></A>
            </div>
          </article>

          <article className="gx-panel is-academy">
            <div className="gx-panel-media">
              <Loop name="academy-pratica" alt="Aula prática de orientação de movimento" className="gx-ac-big" />
              <Loop name="academy-maos" alt="" className="gx-ac-small" />
            </div>
            <div className="gx-panel-text">
              <p className="gx-tag">HP Academy</p>
              <h2>Quem cuida também precisa se desenvolver.</h2>
              <ul>
                <li><b>Clínica</b> Avaliação, raciocínio e planejamento do cuidado.</li>
                <li><b>Gestão</b> Preparar e conduzir a própria clínica.</li>
              </ul>
              <A to={brandHref("academy")} className="gx-go" onFocus={() => show(2)}>Conhecer a HP Academy <ArrowRight size={18} aria-hidden /></A>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
};

const Digital = () => (
  <section id="digital" className="gx-digital">
    <div className="gx-wrap">
      <Reveal className="gx-head">
        <p className="gx-kicker">Experiência digital</p>
        <h2>O que começa no encontro continua no aplicativo.</h2>
        <p>Paciente, fisioterapeuta e aluno têm cada um a sua área, ligada ao mesmo acompanhamento.</p>
      </Reveal>
      <div className="gx-devices">
        <Reveal as="figure" className="gx-dev-patient"><Phone shot="paciente" /><figcaption><b>Paciente</b>Próxima consulta e o que fazer agora.</figcaption></Reveal>
        <Reveal as="figure" className="gx-dev-student"><Laptop /><figcaption><b>Aluno da Academy</b>Formações e materiais, de onde parou.</figcaption></Reveal>
        <Reveal as="figure" className="gx-dev-physio"><Phone shot="fisio" /><figcaption><b>Fisioterapeuta</b>A agenda da semana na mão.</figcaption></Reveal>
      </div>
      <DemoLabel />
    </div>
  </section>
);

const Founder = () => {
  const bio = useSiteContent().data?.find((i) => i.kind === "bio");
  return (
    <section id="quem" className="gx-founder">
      <Reveal as="figure" className="gx-founder-photo"><img src={bio?.image_url ?? hugo} alt={bio?.title ?? "Hugo Pavão, fisioterapeuta"} width={580} height={716} loading="lazy" /></Reveal>
      <Reveal className="gx-founder-text">
        <p className="gx-kicker">Quem está por trás</p>
        <h2>{bio?.title ?? "Hugo Pavão"}</h2>
        <p className="gx-role">{bio?.subtitle ?? "Fisioterapeuta · HP Group"}</p>
        <p className="gx-lead">{bio?.body ?? "A HP parte de uma convicção: o cuidado funciona melhor quando acontece na rotina real da pessoa, com escuta atenta, plano individualizado e acompanhamento próximo."}</p>
        <dl>
          <div><dt>Atuação pessoal</dt><dd>São Paulo (capital) e Grande ABC.</dd></div>
          <div><dt>Rede HP</dt><dd>Fisioterapeutas parceiros em outras regiões, conforme disponibilidade.</dd></div>
        </dl>
        <div className="gx-links">
          <A to={`${brandHref("care")}#cobertura`}>Ver onde atendemos <ArrowRight size={16} aria-hidden /></A>
          <A to={appHref("/seja-parceiro?from=/")}>Fazer parte da rede <ArrowRight size={16} aria-hidden /></A>
        </div>
      </Reveal>
    </section>
  );
};

/** Só aparece o que a equipe cadastrou e publicou no Hub; conteúdo pago leva o aviso. */
const Proof = () => {
  const items = useSiteContent().data ?? [];
  const of = (k: SiteItem["kind"]) => items.filter((i) => i.kind === k);
  const [testimonials, partners, press] = [of("testimonial"), of("partner"), of("press")];
  if (!testimonials.length && !partners.length && !press.length) return null;
  const tag = (i: SiteItem) => i.sponsored && <span className="gx-paid">Conteúdo patrocinado</span>;
  return (
    <section id="midia" className="gx-proof">
      <div className="gx-wrap">
        {testimonials.length > 0 && <div><p className="gx-kicker">Depoimentos autorizados</p>
          <div className="gx-quotes">{testimonials.map((t) => <figure key={t.id}><blockquote>{t.body}</blockquote><figcaption>{t.title}{t.subtitle ? `, ${t.subtitle}` : ""} {tag(t)}</figcaption></figure>)}</div></div>}
        {press.length > 0 && <div><p className="gx-kicker">HP Group na mídia</p>
          <ul className="gx-list">{press.map((p) => <li key={p.id}>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">{p.title}</a> : <b>{p.title}</b>}<span>{p.subtitle}</span>{tag(p)}</li>)}</ul></div>}
        {partners.length > 0 && <div><p className="gx-kicker">Parceiros</p>
          <ul className="gx-list">{partners.map((p) => <li key={p.id}>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">{p.title}</a> : <b>{p.title}</b>}<span>{p.subtitle}</span>{tag(p)}</li>)}</ul></div>}
      </div>
    </section>
  );
};

const Paths = () => {
  const rows: [string, string, string][] = [
    ["Sou paciente ou familiar", "Solicitar uma avaliação em casa", appHref("/avaliacao?from=/")],
    ["Treino ou compito", "Conversar com a HP Performance", `${brandHref("performance")}#contato`],
    ["Sou fisioterapeuta", "Estudar na HP Academy", brandHref("academy")],
    ["Quero atuar com a HP", "Entrar na rede de parceiros", appHref("/seja-parceiro?from=/")],
    ["Academia, clube ou empresa", "Propor uma parceria", appHref("/performance?interesse=parceria#contato")],
  ];
  return (
    <section id="caminhos" className="gx-paths">
      <div className="gx-wrap">
        <Reveal><h2>Qual é o seu próximo passo com a HP?</h2></Reveal>
        <ul>{rows.map(([who, what, to]) => <li key={who}><A to={to}><span>{who}</span><b>{what}</b><i aria-hidden><ArrowRight size={22} /></i></A></li>)}</ul>
        <p className="gx-slogan">Não espere perder movimentos para descobrir o valor de se movimentar.</p>
      </div>
    </section>
  );
};

export default function Group() {
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  usePageMeta("group", "HP Group | Cuidado, performance e conhecimento", "HP Care, HP Performance e HP Academy: três frentes conectadas para cuidar do movimento, acompanhar a evolução e desenvolver quem cuida.");
  useEffect(() => {
    if (hash in OLD_ANCHORS) navigate(`/care${search}${OLD_ANCHORS[hash] ? `#${OLD_ANCHORS[hash]}` : ""}`, { replace: true });
    else if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView());
  }, [hash, search, navigate]);
  return (
    <div className="gx">
      <BrandHeader brand="group" links={[[brandHref("care"), "HP Care"], [brandHref("performance"), "HP Performance"], [brandHref("academy"), "HP Academy"], ["#quem", "Quem somos"], [appHref("/seja-parceiro?from=/"), "Seja parceiro"]]} />
      <main id="conteudo">
        <Stage />
        <Panels />
        <Digital />
        <Founder />
        <Proof />
        <Paths />
      </main>
      <Footer showCta={false} />
    </div>
  );
}
