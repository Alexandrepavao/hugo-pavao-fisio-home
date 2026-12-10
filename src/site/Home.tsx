// Página inicial do HP Group: as três frentes à vista, sem carrossel, e um próximo passo claro para cada pessoa.
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { buildJourneyHref } from "@/lib/quiz";
import { utmFromLocation } from "@/features/pages/PageRenderer";
import careCard from "@/assets/site/care-atendimento.webp";
import careDetail from "@/assets/site/care-maos.webp";
import perfCard from "@/assets/site/performance-tenis.webp";
import perfStrength from "@/assets/site/performance-forca.webp";
import academyImg from "@/assets/site/academy-pratica.webp";
import { About, NextStep, Slogan, Trust, usePageMeta } from "./parts";
import { DemoNote, PatientPhone, PhysioPhone, StudentPhone } from "./Mockups";
import "./site.css";

const paths = [
  { brand: "HP Care", text: "Fisioterapia no conforto da sua casa.", cta: "Conhecer o atendimento", to: "/care", img: careCard, alt: "Fisioterapeuta acompanha um exercício durante o atendimento", pos: "center" },
  { brand: "HP Performance", text: "Acompanhamento para quem vive o esporte.", cta: "Conhecer a Performance", to: "/performance", img: perfCard, alt: "Tenista em quadra vista de cima", pos: "center 35%" },
  { brand: "HP Academy", text: "Desenvolvimento clínico e gestão para fisioterapeutas.", cta: "Conhecer a Academy", to: "/academy", img: academyImg, alt: "Profissional orienta um exercício em aula prática", pos: "center 30%" },
];

// Âncoras da antiga página inicial (links já divulgados) → onde o conteúdo está agora.
const MOVED: Record<string, string> = { "#especialidades": "/care#especialidades", "#como-funciona": "/care#como-funciona", "#cobertura": "/care#cobertura", "#faq": "/care#faq", "#sobre": "/#quem" };

const Editorial = ({ id, brand, title, text, items, img, alt, flip, children }: { id: string; brand: string; title: string; text: string; items: string[]; img: string; alt: string; flip?: boolean; children: React.ReactNode }) => (
  <section id={id} className="section">
    <div className="container-hp grid gap-10 lg:grid-cols-2 lg:gap-20 items-center">
      <img src={img} alt={alt} loading="lazy" width={1200} height={900} className={`hpg-photo aspect-[4/3] lg:aspect-[5/6] ${flip ? "lg:order-2" : ""}`} />
      <div>
        <p className="eyebrow">{brand}</p>
        <h2 className="text-3xl sm:text-4xl lg:text-[2.75rem] text-navy-900 mt-5 leading-[1.12]">{title}</h2>
        <p className="text-navy-400 mt-6 max-w-xl">{text}</p>
        <ul className="hpg-list">{items.map((i) => <li key={i}>{i}</li>)}</ul>
        <div className="flex flex-col sm:flex-row gap-3 mt-9">{children}</div>
      </div>
    </div>
  </section>
);

const Home = () => {
  const { hash, pathname } = useLocation();
  const navigate = useNavigate();
  usePageMeta("HP Group — Cuidado, performance e conhecimento", "HP Care, HP Performance e HP Academy: atendimento domiciliar, acompanhamento esportivo e formação profissional em um só lugar.");

  useEffect(() => {
    if (!hash) return;
    if (MOVED[hash]) { navigate(MOVED[hash], { replace: true }); return; }
    document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, navigate]);

  const atendimento = buildJourneyHref("atendimento", { from: pathname, utm: utmFromLocation() });

  return (
    <div className="hpg min-h-screen">
      <Header action="none" />
      <main id="conteudo">
        <section className="px-6 sm:px-8 pt-4 pb-12 lg:pt-6">
          <div className="container-hp">
            <div className="grid gap-3 lg:grid-cols-[1.45fr_1fr] lg:gap-12 lg:items-end hpg-rise">
              <h1 className="text-[1.9rem] leading-[1.12] sm:text-4xl lg:text-[2.9rem] xl:text-[3.2rem] text-navy-900">
                Cuidado, performance e conhecimento. <span className="text-accent">Conectados por você.</span>
              </h1>
              <p className="text-[14.5px] sm:text-base text-navy-400 leading-relaxed">
                A HP Group reúne atendimento domiciliar, acompanhamento esportivo e formação profissional em um ecossistema de cuidado e desenvolvimento.
              </p>
            </div>
            <ul className="grid gap-3 md:grid-cols-3 md:gap-5 mt-5 lg:mt-8" aria-label="Escolha por onde começar">
              {paths.map((p) => (
                <li key={p.to} className="flex">
                  <Link to={p.to} className="hpg-path w-full group">
                    <figure><img src={p.img} alt={p.alt} style={{ objectPosition: p.pos }} /></figure>
                    <span className="hpg-path-body">
                      <span className="hpg-path-brand">{p.brand}</span>
                      <span className="hpg-path-text">{p.text}</span>
                      <span className="hpg-path-cta">{p.cta}<ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" aria-hidden /></span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="grupo" className="px-6 sm:px-8 py-20 sm:py-28 border-t border-border">
          <div className="container-hp">
            <p className="eyebrow">O grupo</p>
            <Slogan className="mt-7 max-w-4xl" />
            <p className="text-navy-400 mt-9 max-w-2xl">
              Movimento é o que liga as três frentes. Quem precisa de cuidado, quem vive o esporte e quem cuida de pessoas encontra na HP uma porta de entrada própria, com o mesmo compromisso: escuta, plano individualizado e acompanhamento.
            </p>
          </div>
        </section>

        <div className="bg-card border-y border-border">
          <Editorial id="care" brand="HP Care" title="O cuidado vai até a sua rotina." img={careDetail} alt="Mãos de fisioterapeuta apoiando o joelho de uma pessoa durante o atendimento"
            text="Fisioterapia domiciliar para quem quer se recuperar, ganhar autonomia ou voltar a fazer o que gosta, sem depender de deslocamento."
            items={["Avaliação individual antes de qualquer plano", "Atendimento em casa, no horário combinado", "Orientações e evolução registradas para acompanhar o caminho"]}>
            <Link to="/care" className="btn-primary">Conhecer o atendimento<ArrowRight className="w-4 h-4" aria-hidden /></Link>
            <Link to={atendimento} className="inline-flex items-center justify-center border border-primary/30 px-7 py-3.5 text-[13px] uppercase tracking-[0.16em] text-navy-900 hover:border-accent">Agendar avaliação</Link>
          </Editorial>
        </div>

        <Editorial id="performance" flip brand="HP Performance" title="Para quem treina, compete ou quer voltar a jogar." img={perfStrength} alt="Atleta faz exercício com halteres com apoio de um profissional"
          text="Acompanhamento que parte da sua modalidade, da sua rotina de treinos e do seu momento no esporte, para quem é amador ou competitivo."
          items={["Preparação e prevenção de acordo com a modalidade", "Recuperação entre treinos e competições", "Retorno ao esporte com critério e acompanhamento", "Aberta a propostas de academias, clubes e eventos esportivos"]}>
          <Link to="/performance" className="btn-primary">Conhecer a Performance<ArrowRight className="w-4 h-4" aria-hidden /></Link>
        </Editorial>

        <div className="bg-card border-y border-border">
          <Editorial id="academy" brand="HP Academy" title="Quem cuida também precisa se desenvolver." img={academyImg} alt="Profissional orienta um exercício em aula prática"
            text="Formação para fisioterapeutas em duas direções que andam juntas: a prática clínica e a construção de um negócio próprio."
            items={["Atualização e raciocínio clínico", "Gestão, posicionamento e organização do consultório", "Preparação para abrir a própria clínica"]}>
            <Link to="/academy" className="btn-primary">Conhecer a Academy<ArrowRight className="w-4 h-4" aria-hidden /></Link>
          </Editorial>
        </div>

        <section id="digital" className="section">
          <div className="container-hp">
            <div className="max-w-2xl">
              <p className="eyebrow">Acompanhamento digital</p>
              <h2 className="text-3xl sm:text-4xl lg:text-[2.75rem] text-navy-900 mt-5 leading-[1.12]">O que começa no encontro continua no aplicativo.</h2>
              <p className="text-navy-400 mt-6">Quem é atendido, quem atende e quem estuda têm cada um a sua área, com o que precisam no dia a dia.</p>
            </div>
            <div className="hpg-phones mt-14"><PatientPhone /><PhysioPhone /><StudentPhone /></div>
            <DemoNote />
          </div>
        </section>

        <About />
        <Trust />

        <section id="proximo-passo" className="section">
          <div className="container-hp">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl text-navy-900 max-w-3xl leading-[1.1]">Qual é o seu próximo passo com a HP?</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mt-12">
              <NextStep to={atendimento} title="Quero atendimento" text="Responda um questionário curto para a avaliação em casa." />
              <NextStep to="/performance#contato" title="Quero conhecer a Performance" text="Conte sua modalidade e o que você busca no esporte." />
              <NextStep to="/academy#interesse" title="Quero estudar na Academy" text="Veja as formações e deixe seu interesse." />
              <NextStep to="/seja-parceiro" title="Quero ser parceiro" text="Para fisioterapeutas que querem atuar com a HP." />
            </div>
            <p className="mt-8 text-[14px] text-navy-400">
              Academia, clube, empresa ou evento? <Link to="/performance?interesse=parceria#contato" className="text-accent hover:text-navy-900 underline">Fale sobre uma parceria institucional</Link>.
            </p>
          </div>
        </section>
      </main>
      <Footer showCta={false} />
    </div>
  );
};

export default Home;
