// HP Care: fisioterapia domiciliar. Composição calma, fotos de casa em arcos e um único fio que acompanha a jornada.
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import "@fontsource-variable/figtree";
import "@fontsource-variable/atkinson-hyperlegible-next";
import Footer from "@/components/Footer";
import Coverage from "@/components/Coverage";
import FAQ from "@/components/FAQ";
import WhatsAppFloat from "@/components/WhatsAppFloat";
import { specialties } from "@/components/Specialties";
import { useStartJourney } from "@/lib/useStartJourney";
import { BrandHeader, usePageMeta } from "../motion/Chrome";
import MovementClose from "../motion/MovementClose";
import { Loop, Reveal, useScrollProgress } from "../motion/Smart";
import { DemoLabel, Phone, SHOTS } from "../motion/Devices";
import { brandHref } from "../brands";
import "./care.css";

const STEPS: { title: string; text: string; shot: keyof typeof SHOTS }[] = [
  { title: "Você conta o que precisa", text: "Um questionário curto, com seu contato e sua cidade. A equipe retorna pelo WhatsApp e confirma a disponibilidade na sua região.", shot: "paciente" },
  { title: "Avaliação individual em casa", text: "O fisioterapeuta conhece a rotina, o objetivo e o que hoje limita o movimento.", shot: "paciente" },
  { title: "Plano definido pelo profissional", text: "A frequência e a duração são decididas depois da avaliação, caso a caso. Não existe número padrão de sessões.", shot: "paciente" },
  { title: "Exercícios e orientações no aplicativo", text: "O que fazer entre os atendimentos fica à mão, com o registro do que foi feito e de como o corpo respondeu.", shot: "treino" },
  { title: "Evolução registrada e reavaliação", text: "A evolução é acompanhada e o plano é revisto nas reavaliações.", shot: "treino" },
];

/** A jornada: o fio se desenha conforme a pessoa avança e a tela ao lado mostra o aplicativo daquele momento. */
const Journey = () => {
  const path = useRef<SVGPathElement>(null);
  const items = useRef<(HTMLLIElement | null)[]>([]);
  const [step, setStep] = useState(0);
  const ref = useScrollProgress<HTMLDivElement>(() => {
    const list = ref.current;
    if (!list || !path.current) return;
    const r = list.getBoundingClientRect();
    const drawn = Math.min(1, Math.max(0, (window.innerHeight * 0.62 - r.top) / r.height));
    path.current.style.strokeDashoffset = String(1 - drawn);
    let current = 0;
    items.current.forEach((li, i) => { if (li && li.getBoundingClientRect().top < window.innerHeight * 0.62) current = i; });
    setStep(current);
  });
  return (
    <section id="como-funciona" className="cx-journey">
      <div className="cx-wrap">
        <Reveal><h2>Do primeiro contato ao acompanhamento.</h2></Reveal>
        <div className="cx-journey-grid">
          <div ref={ref} className="cx-steps">
            <svg viewBox="0 0 60 1000" preserveAspectRatio="none" aria-hidden>
              <path ref={path} pathLength={1} d="M30 0 C 58 90, 2 170, 30 260 S 58 420, 30 520 S 2 680, 30 760 S 54 920, 30 1000" />
            </svg>
            <ol>
              {STEPS.map((s, i) => (
                <li key={s.title} ref={(el) => { items.current[i] = el; }} data-on={i <= step}>
                  <span aria-hidden />
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className="cx-phone-col">
            <div className="cx-phone-stick">
              <Phone shot={STEPS[step].shot} />
              <DemoLabel>Aplicativo do paciente, com nome e dados fictícios.</DemoLabel>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default function Care() {
  const { hash } = useLocation();
  const start = useStartJourney("atendimento");
  usePageMeta("care", "HP Care | Fisioterapia no conforto da sua casa", "Fisioterapia domiciliar com avaliação individual, plano definido pelo profissional, aplicativo e reavaliações. São Paulo, Grande ABC e rede de parceiros.");
  useEffect(() => { if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView()); }, [hash]);

  return (
    <div className="cx">
      <BrandHeader brand="care" links={[["#como-funciona", "Como funciona"], ["#especialidades", "Especialidades"], ["#cobertura", "Onde atendemos"], ["#faq", "Dúvidas"]]} cta={{ label: "Agendar Avaliação", onClick: start }} />
      <main id="conteudo">
        <section className="cx-hero">
          <div className="cx-hero-text">
            <h1>A fisioterapia vai até a sua rotina.</h1>
            <p>Atendimento em casa, com avaliação individual, um plano definido pelo fisioterapeuta e acompanhamento de cada etapa.</p>
            <div className="cx-actions">
              <button type="button" className="cx-primary" onClick={start}>Agendar minha avaliação<ArrowRight size={18} aria-hidden /></button>
              <a href="#como-funciona" className="cx-quiet">Como funciona</a>
            </div>
          </div>
          <div className="cx-hero-media">
            <figure className="cx-arch"><Loop name="care-casa" priority alt="Pessoa idosa fazendo alongamento em casa com acompanhamento" /></figure>
            <figure className="cx-round"><Loop name="care-sorriso" priority alt="Casal sorrindo ao ar livre" /></figure>
          </div>
        </section>

        <Journey />

        <section className="cx-family">
          <figure><Loop name="care-apoio" alt="Duas pessoas apoiam um idoso que caminha dentro de casa" /></figure>
          <Reveal className="cx-family-text">
            <h2>Família e cuidadores por perto, quando faz sentido.</h2>
            <p>Quando o paciente precisa, quem cuida participa: recebe as orientações, ajuda na rotina e, com autorização, acompanha o que está combinado.</p>
          </Reveal>
        </section>

        <section id="especialidades" className="cx-spec">
          <div className="cx-wrap">
            <Reveal><h2>O cuidado certo para cada necessidade.</h2></Reveal>
            <ul>{specialties.map((s) => <li key={s.name}><h3>{s.name}</h3><p>{s.text}</p></li>)}</ul>
            <p className="cx-note">A indicação depende sempre da avaliação individual. Nenhum resultado é garantido.</p>
          </div>
        </section>

        <section className="cx-who">
          <div className="cx-wrap">
            <Reveal><p><b>Em São Paulo (capital) e no Grande ABC</b>, a atuação é pessoal de Hugo Pavão.</p></Reveal>
            <Reveal><p><b>Em outras regiões</b>, o atendimento é feito pela rede de fisioterapeutas parceiros da HP, conforme a disponibilidade de cada cidade.</p></Reveal>
          </div>
        </section>
        <Coverage />
        <FAQ />

        <section className="cx-close">
          <Reveal>
            <h2>Vamos entender o seu momento?</h2>
            <p>Responda algumas perguntas e receba o retorno da equipe.</p>
            <button type="button" className="cx-primary" onClick={start}>Solicitar avaliação<ArrowRight size={18} aria-hidden /></button>
            <a href={`${brandHref("performance")}`} className="cx-quiet">É para o esporte? Conheça a HP Performance</a>
          </Reveal>
        </section>
        <MovementClose tone="care" />
      </main>
      <Footer showCta={false} />
      <WhatsAppFloat />
    </div>
  );
}
