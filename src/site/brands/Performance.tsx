// HP Performance: grafite, branco e verde-lima. Imagem sangrando a tela, títulos expandidos e fases que se sobrepõem em corte diagonal.
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/archivo/wdth-italic.css";
import { BrandFooter, BrandHeader, usePageMeta } from "../motion/Chrome";
import MovementClose from "../motion/MovementClose";
import { Loop, Reveal } from "../motion/Smart";
import { DemoLabel, Phone } from "../motion/Devices";
import InterestForm from "../InterestForm";
import Programs from "../programs/Programs";
import type { Interest, Program } from "../data";
import "./performance.css";

const SPORTS = ["Tênis", "Beach tennis", "Corrida", "Futebol", "Musculação", "Lutas", "Natação", "Ciclismo"];

const PHASES = [
  { name: "Avaliação", video: "perf-saque", text: "Como você se movimenta, o que a modalidade exige, o histórico de treino e o objetivo. É o ponto de partida de tudo." },
  { name: "Preparação", video: "perf-sprint", text: "Organização do preparo de acordo com a carga, o calendário e as demandas do gesto esportivo." },
  { name: "Acompanhamento", video: "perf-quadra", text: "O que foi feito, como o corpo respondeu e o que ajustar, registrados ao longo da temporada." },
  { name: "Recuperação", video: "perf-modalidades", text: "O intervalo entre treinos e competições também é cuidado, assim como o retorno por etapas depois de uma lesão." },
];

export default function Performance() {
  const { hash, search } = useLocation();
  const asked = new URLSearchParams(search).get("interesse") as Interest | null;
  usePageMeta("performance", "HP Performance | Fisioterapia esportiva, parcerias e eventos", "Avaliação, preparação, acompanhamento e recuperação para quem treina e compete. Parcerias com academias, clubes e profissionais.");
  useEffect(() => { if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView()); }, [hash]);

  const [program, setProgram] = useState<Program>("reabilitacao");
  const [picked, setPicked] = useState<{ id: Program; n: number }>();
  const talk = (id: Program) => {
    setPicked((v) => ({ id, n: (v?.n ?? 0) + 1 }));
    const card = document.querySelector<HTMLElement>(".px-card");
    card?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    (card?.querySelector<HTMLElement>('input[name="name"]') ?? card?.querySelector<HTMLElement>('[role="status"]'))?.focus({ preventScroll: true });
  };

  return (
    <div className="px" data-select-skin="performance">
      <BrandHeader brand="performance" tone="light" links={[["#programas", "Programas"], ["#fases", "Como acompanhamos"], ["#app", "No aplicativo"], ["#parcerias", "Parcerias"]]} cta={{ to: "#contato", label: "Falar com a HP" }} />
      <main id="conteudo">
        <section className="px-hero">
          <Loop name="perf-saibro" priority alt="Treino de tênis em quadra de saibro" />
          <div className="px-hero-text">
            <h1><span className="px-lead">Para quem</span>{" "}<span className="px-light">vive o</span>{" "}<span className="px-key">esporte.</span></h1>
            <p>Para o corpo que entra em quadra, em campo e na pista. Fisioterapia que avalia, prepara e acompanha a sua temporada, do tênis ao futebol.</p>
            <a href="#contato" className="px-btn">Quero conversar<ArrowRight size={18} aria-hidden /></a>
          </div>
        </section>

        <div className="px-ticker" aria-label={`Modalidades: ${SPORTS.join(", ")}`}>
          <div aria-hidden>{[...SPORTS, ...SPORTS].map((s, i) => <span key={i}>{s}</span>)}</div>
        </div>

        <Programs tone="performance" selected={program} onSelect={setProgram} onTalk={talk} />

        <section id="fases" className="px-phases" aria-label="Como a HP Performance acompanha">
          <h2 className="px-sr">Como a HP Performance acompanha</h2>
          {PHASES.map((p, i) => (
            <article key={p.name} className="px-phase" style={{ zIndex: i + 1 }}>
              <Loop name={p.video} />
              <div>
                <span className="px-num" aria-hidden>0{i + 1}</span>
                <h3>{p.name}</h3>
                <p>{p.text}</p>
              </div>
            </article>
          ))}
        </section>

        <section id="app" className="px-app">
          <Reveal className="px-app-text">
            <h2>A rotina esportiva continua no aplicativo.</h2>
            <p>O treino prescrito, o que você registrou, esforço, dor e a próxima consulta no mesmo lugar, para você e para o fisioterapeuta.</p>
            <DemoLabel>Telas reais do aplicativo, com nome e dados fictícios. A prescrição é individual e feita pelo profissional.</DemoLabel>
          </Reveal>
          <div className="px-app-phones">
            <Phone shot="treino" />
            <Phone shot="paciente" />
          </div>
        </section>

        <section id="parcerias" className="px-partners">
          <Loop name="perf-bola" alt="Bola de tênis suspensa sobre a grama" />
          <Reveal>
            <h2>O acompanhamento onde o esporte acontece.</h2>
            <p>Para academias, clubes, treinadores e organizadores que querem oferecer cuidado a quem treina com eles. O formato é combinado caso a caso, conforme o local e o público.</p>
            <ul>
              <li><b>Academias e clubes</b> presença na rotina dos alunos e atletas.</li>
              <li><b>Profissionais</b> trabalho conjunto com treinadores e preparadores.</li>
              <li><b>Eventos</b> ações da HP durante torneios e encontros.</li>
            </ul>
            <a href="/performance?interesse=parceria#contato" className="px-line">Propor uma parceria<ArrowRight size={16} aria-hidden /></a>
          </Reveal>
        </section>

        {/* Cartão claro sobre vídeo em tela cheia (referência: "Build With Us", MotionSites). */}
        <section id="contato" className="px-talk">
          <div className="px-talk-bg"><Loop name="perf-esportes" /></div>
          <div className="px-talk-text">
            <h2>Vamos falar do seu esporte?</h2>
            <p>Deixe seu contato e marque o que interessa. Leva menos de um minuto.</p>
          </div>
          <div className="px-card">
            <p className="px-card-title">Fale com a HP</p>
            <p className="px-card-alt">Prefere ligar? <a href="tel:+5511913634424">(11) 91363-4424</a></p>
            <InterestForm key={asked ?? "performance"} preset={[asked ?? "performance"]} submitLabel="Quero conhecer a HP" program={picked} />
          </div>
        </section>
        <MovementClose tone="performance" />
      </main>
      <BrandFooter brand="performance"><p>Fisioterapia esportiva, parcerias e eventos.</p></BrandFooter>
    </div>
  );
}
