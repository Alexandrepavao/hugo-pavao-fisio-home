// HP Performance: acompanhamento esportivo, com o formulário de interesse na própria página.
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import hero from "@/assets/site/performance-tenis.webp";
import strength from "@/assets/site/performance-forca.webp";
import recovery from "@/assets/site/performance-recuperacao.webp";
import InterestForm from "./InterestForm";
import { HpMark, Slogan, usePageMeta } from "./parts";
import type { Interest } from "./data";
import "./site.css";

const pillars = [
  ["Preparação e prevenção", "Avaliar como você se movimenta e organizar o preparo de acordo com a modalidade e a carga de treinos."],
  ["Recuperação", "Cuidar do intervalo entre treinos e competições, para que o corpo acompanhe a rotina."],
  ["Retorno ao esporte", "Voltar por etapas, com critérios acompanhados pelo profissional depois de uma lesão ou pausa."],
];

const Performance = () => {
  const { hash, search } = useLocation();
  const asked = new URLSearchParams(search).get("interesse") as Interest | null;
  usePageMeta("HP Performance — Acompanhamento para quem vive o esporte", "Preparação, prevenção, recuperação e retorno ao esporte, para atletas amadores e competitivos, academias, clubes e eventos.");

  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash]);

  return (
    <div className="hpg min-h-screen">
      <Header action="none" />
      <main id="conteudo">
        <section className="px-6 sm:px-8 pt-8 pb-16">
          <div className="container-hp grid gap-10 lg:grid-cols-2 lg:gap-16 items-center">
            <div className="hpg-rise">
              <HpMark front="Performance" />
              <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] leading-[1.08] text-navy-900 mt-8">Acompanhamento para quem vive o esporte.</h1>
              <p className="text-navy-400 mt-6 max-w-lg">Para quem treina por saúde, compete ou quer voltar a jogar. O ponto de partida é sempre a avaliação e o seu objetivo.</p>
              <a href="#contato" className="btn-primary mt-9 w-full sm:w-auto">Quero conhecer a Performance<ArrowRight className="w-4 h-4" aria-hidden /></a>
            </div>
            <img src={hero} alt="Tenista em quadra vista de cima" width={1200} height={900} className="hpg-photo aspect-[4/3] lg:aspect-[5/6]" />
          </div>
        </section>

        <section className="section bg-card border-y border-border">
          <div className="container-hp">
            <p className="eyebrow">Como a HP acompanha</p>
            <h2 className="text-3xl sm:text-4xl text-navy-900 mt-5 max-w-2xl">Três momentos do esporte, um acompanhamento</h2>
            <div className="grid gap-10 md:grid-cols-3 mt-12">
              {pillars.map(([t, d]) => <div key={t} className="border-t border-accent/50 pt-5"><h3 className="text-xl text-navy-900">{t}</h3><p className="text-[15px] text-navy-400 mt-3">{d}</p></div>)}
            </div>
          </div>
        </section>

        <section className="section">
          <div className="container-hp grid gap-10 lg:grid-cols-2 lg:gap-20 items-center">
            <div className="grid grid-cols-2 gap-4">
              <img src={strength} alt="Atleta faz exercício com halteres com apoio de um profissional" loading="lazy" width={600} height={750} className="hpg-photo aspect-[3/4]" />
              <img src={recovery} alt="Pessoa usa um rolo de liberação na grama" loading="lazy" width={600} height={750} className="hpg-photo aspect-[3/4] mt-10" />
            </div>
            <div>
              <p className="eyebrow">Academias, clubes e eventos</p>
              <h2 className="text-3xl sm:text-4xl text-navy-900 mt-5">O acompanhamento onde o esporte acontece</h2>
              <p className="text-navy-400 mt-6">Para quem organiza treinos, torneios ou eventos e quer oferecer cuidado aos participantes. O formato é combinado caso a caso, conforme o local e o público.</p>
              <a href="/performance?interesse=parceria#contato" className="inline-flex items-center gap-2 mt-7 text-[13px] uppercase tracking-[0.16em] text-navy-900 border-b border-accent pb-1">Propor uma parceria<ArrowRight className="w-4 h-4" aria-hidden /></a>
            </div>
          </div>
        </section>

        <section className="px-6 sm:px-8 py-20 border-t border-border"><div className="container-hp"><Slogan className="max-w-4xl" /></div></section>

        <section id="contato" className="section bg-card border-t border-border">
          <div className="container-hp max-w-3xl">
            <h2 className="text-3xl sm:text-4xl text-navy-900">Vamos conversar sobre o seu esporte?</h2>
            <p className="text-navy-400 mt-4 mb-8">Deixe seu contato e marque o que interessa a você. Leva menos de um minuto.</p>
            <InterestForm key={asked ?? "performance"} preset={[asked ?? "performance"]} submitLabel="Quero conhecer a HP" />
          </div>
        </section>
      </main>
      <Footer showCta={false} />
    </div>
  );
};

export default Performance;
