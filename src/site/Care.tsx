// HP Care: a frente de atendimento. Reúne o que estava na antiga página inicial (como funciona, especialidades, região, dúvidas).
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import Specialties from "@/components/Specialties";
import Coverage from "@/components/Coverage";
import FAQ from "@/components/FAQ";
import WhatsAppFloat from "@/components/WhatsAppFloat";
import QuizFloatButton from "@/components/QuizFloatButton";
import QuizCta from "@/components/QuizCta";
import { useStartJourney } from "@/lib/useStartJourney";
import care from "@/assets/site/care-maos.webp";
import treatment from "@/assets/site/care-atendimento.webp";
import { HpMark, Slogan, usePageMeta } from "./parts";
import "./site.css";

const steps = [
  ["Você conta o que precisa", "Um questionário curto, com seu contato e sua cidade. A equipe HP retorna pelo WhatsApp."],
  ["Avaliação em casa", "O fisioterapeuta avalia na sua rotina, entende o objetivo e o que limita o seu movimento."],
  ["Plano definido pelo profissional", "A frequência e o número de sessões são decididos após a avaliação, caso a caso."],
  ["Acompanhamento", "Orientações, exercícios e evolução ficam registrados e disponíveis na área do paciente."],
];

const Care = () => {
  const { hash } = useLocation();
  const start = useStartJourney("atendimento");
  usePageMeta("HP Care — Fisioterapia no conforto da sua casa", "Fisioterapia domiciliar com avaliação individual, plano definido pelo profissional e acompanhamento. São Paulo capital, Grande ABC e rede de parceiros.");

  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash]);

  return (
    <div className="hpg min-h-screen">
      <Header />
      <main id="conteudo">
        <section className="px-6 sm:px-8 pt-8 pb-16">
          <div className="container-hp grid gap-10 lg:grid-cols-2 lg:gap-16 items-center">
            <div className="hpg-rise">
              <HpMark front="Care" />
              <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] leading-[1.08] text-navy-900 mt-8">Fisioterapia no conforto da sua casa.</h1>
              <p className="text-navy-400 mt-6 max-w-lg">Avaliação, plano e acompanhamento na rotina real de quem precisa, em casa e no horário combinado.</p>
              <div className="flex flex-col sm:flex-row gap-3 mt-9">
                <button type="button" onClick={start} className="btn-primary">Agendar minha avaliação<ArrowRight className="w-4 h-4" aria-hidden /></button>
                <a href="#como-funciona" className="inline-flex items-center justify-center border border-primary/30 px-7 py-3.5 text-[13px] uppercase tracking-[0.16em] text-navy-900 hover:border-accent">Como funciona</a>
              </div>
            </div>
            <img src={care} alt="Mãos de fisioterapeuta apoiando o joelho de uma pessoa durante o atendimento" width={1200} height={900} className="hpg-photo aspect-[4/3] lg:aspect-[5/6]" />
          </div>
        </section>

        <section id="como-funciona" className="section border-t border-border">
          <div className="container-hp grid gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:gap-20 items-start">
            <div>
              <p className="eyebrow">Como funciona</p>
              <h2 className="text-3xl sm:text-4xl text-navy-900 mt-5">Do primeiro contato ao acompanhamento</h2>
              <ol className="mt-10 divide-y divide-border border-y border-border">
                {steps.map(([title, text], i) => (
                  <li key={title} className="grid grid-cols-[2.5rem_1fr] gap-4 py-6">
                    <span className="font-display text-accent text-lg">{i + 1}</span>
                    <span><span className="block text-navy-900 font-medium">{title}</span><span className="block text-[15px] text-navy-400 mt-1">{text}</span></span>
                  </li>
                ))}
              </ol>
            </div>
            <img src={treatment} alt="Fisioterapeuta acompanha um exercício durante o atendimento" loading="lazy" width={1200} height={900} className="hpg-photo aspect-[4/5] hidden lg:block" />
          </div>
        </section>

        <Specialties />
        <Coverage />
        <FAQ />
        <section className="px-6 sm:px-8 py-20"><div className="container-hp"><Slogan className="max-w-4xl" /></div></section>
        <QuizCta journey="atendimento" heading="Pronto para voltar a se movimentar com acompanhamento?" description="Responda algumas perguntas rápidas e receba um retorno da nossa equipe. O plano sempre depende de uma avaliação individual." />
      </main>
      <Footer showCta={false} />
      <WhatsAppFloat />
      <QuizFloatButton journey="atendimento" label="Avaliação gratuita" />
    </div>
  );
};

export default Care;
