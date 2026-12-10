// HP Academy (página pública): linguagem de instituição de ensino. Papel claro, azul profundo e cobre; trilhas, estante de
// cursos publicados, professores cadastrados, a plataforma real e o formulário de interesse que já existia.
// Nada aqui libera conteúdo: o acesso continua sendo decidido no banco (academy_access e RLS).
import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Lock } from "lucide-react";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/public-sans";
import { useAuth } from "@/auth/AuthProvider";
import { AREA_LABEL, TEMAS, usePortal, useVitrine, visualDe, type Visual } from "@/academy/data";
import Estante, { type ItemEstante } from "@/academy/abertura/Estante";
import Interesse from "@/academy/Interesse";
import "@/academy/academy.css";
import "@/academy/abertura/abertura.css";
import { BrandFooter, BrandHeader, usePageMeta } from "../motion/Chrome";
import { Loop, Reveal } from "../motion/Smart";
import { DemoLabel, Laptop } from "../motion/Devices";
import { appHref } from "../brands";
import "./academy-public.css";

const TRAILS = [
  { id: "clinica", name: "Desenvolvimento clínico", area: "Academy Clínica", lead: "Para quem atende e quer decidir melhor.", steps: ["Avaliação e raciocínio clínico", "Planejamento e acompanhamento do cuidado", "Atualização profissional", "Discussão de casos"] },
  { id: "gestao", name: "Gestão e abertura de clínica", area: "Academy Gestão", lead: "Para quem quer preparar o próprio negócio.", steps: ["Planejamento e posicionamento", "Precificação e financeiro", "Captação e relacionamento", "Equipe, processos e indicadores"] },
];

const RULES: [string, string][] = [
  ["Escolha livre", "Você pode contratar uma das formações, as duas ou nenhuma. Elas são independentes."],
  ["Assinatura à parte", "A assinatura de conteúdos contínuos e ferramentas é um produto adicional. É possível contratar só ela."],
  ["O que a assinatura não faz", "Ela não libera automaticamente os cursos avulsos, a não ser que a oferta diga isso."],
  ["Cancelamento", "Cancelar a assinatura não tira o acesso aos cursos comprados que continuem vigentes."],
  ["Como o acesso é liberado", "Pelo direito registrado na sua conta HP, depois do pagamento confirmado ou de uma liberação registrada pela equipe."],
];

const FAQ: [string, string][] = [
  ["Quem pode estudar?", "Fisioterapeutas. A matrícula passa pela equipe: enviar o formulário não cria matrícula nem vínculo de parceiro."],
  ["Preciso de cadastro para ver o catálogo?", "Não. As formações publicadas nesta página podem ser conhecidas sem conta."],
  ["Uso a mesma conta HP?", "Sim, o mesmo e-mail e a mesma senha das outras áreas. O acesso à Academy é feito em hpfisioterapia.com.br/aluno."],
  ["Quando o acesso é liberado?", "Depois do pagamento confirmado e validado, ou por liberação administrativa registrada."],
  ["Por quanto tempo tenho acesso?", "O prazo é o definido na oferta contratada. Não há acesso vitalício presumido."],
];

export default function Academy() {
  const sem = new URLSearchParams(useLocation().search).get("sem") === "1";   // quem volta do portal sem contratação
  const { hash } = useLocation();
  const vitrine = useVitrine();
  const cursos = vitrine.data ?? [];
  const teachers = [...new Set(cursos.map((c) => c.instructor).filter((n): n is string => !!n))];
  const { user } = useAuth();
  const portal = usePortal();
  const itens: ItemEstante[] = cursos.length
    ? cursos.map((c) => ({ ...visualDe(c), to: appHref(`/aluno/formacao/${c.slug}`) }))
    : TEMAS.map((t: Visual) => ({ ...t, to: "#interesse" }));
  usePageMeta("academy", "HP Academy | Formação clínica e gestão para fisioterapeutas", "Duas formações independentes para fisioterapeutas: desenvolvimento clínico e gestão para abrir a própria clínica.");
  useEffect(() => { if (hash) requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView()); }, [hash]);

  return (
    <div className="ay">
      <BrandHeader brand="academy" links={[["#formacoes", "Formações"], ["#assinatura", "Assinatura"], ["#plataforma", "A plataforma"], ["#faq", "Dúvidas"]]} cta={{ to: appHref("/aluno"), label: "Entrar na Academy" }} />
      <main id="conteudo">
        {sem && <div className="ay-noaccess" role="status"><Lock size={18} aria-hidden /><p><b>Sua conta está ativa, mas não há acesso contratado à Academy.</b> Você continua conectado. Veja as formações e peça informações.</p><a href="#interesse">Pedir informações</a>{user && <Link to={portal}>Voltar ao Portal HP</Link>}</div>}

        <section className="ay-hero">
          <div className="ay-hero-text">
            <h1>Duas formações para quem cuida do movimento.</h1>
            <p>Desenvolvimento clínico em fisioterapia e gestão empresarial para abrir a própria clínica. Cada uma pode ser feita sozinha.</p>
            <div className="ay-actions"><a href="#formacoes" className="ay-primary">Ver as formações<ArrowRight size={18} aria-hidden /></a><a href="#interesse" className="ay-quiet">Quero fazer parte</a></div>
          </div>
          <div className="ay-collage">
            <figure className="a"><Loop name="academy-pratica" priority alt="Profissional orienta o movimento do braço de outra pessoa" /></figure>
            <figure className="b"><Loop name="academy-estudo" priority alt="Mão fazendo anotações em um caderno" /></figure>
            <figure className="c"><Loop name="academy-maos" priority alt="Mãos em terapia manual" /></figure>
          </div>
        </section>

        <section id="formacoes" className="ay-trails">
          {TRAILS.map((t) => (
            <article key={t.id} id={t.id} className={`ay-trail is-${t.id}`}>
              <Reveal>
                <p className="ay-kicker">{t.area}</p>
                <h2>{t.name}</h2>
                <p>{t.lead}</p>
                <ol>{t.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                <a href="#interesse">Pedir informações<ArrowRight size={16} aria-hidden /></a>
              </Reveal>
            </article>
          ))}
          <p className="ay-trails-note">Temas de cada formação. A grade de cada curso aparece na página dele quando é publicado.</p>
        </section>

        <section className="acx ay-shelf" aria-label={cursos.length ? "Formações" : "Temas das formações"}>
          <h2>{cursos.length ? "Formações" : "O que você vai encontrar"}</h2>
          <Estante itens={itens} convite={cursos.length ? "Arraste a estante e escolha uma formação" : "Arraste a estante para ver os temas"} />
        </section>

        {teachers.length > 0 && (
          <section className="ay-teachers">
            <h2>Quem ensina</h2>
            <ul>{teachers.map((name) => <li key={name}><b>{name}</b><span>{cursos.filter((c) => c.instructor === name).map((c) => `${c.title} (${AREA_LABEL[c.area]})`).join(" · ")}</span></li>)}</ul>
          </section>
        )}

        <section id="assinatura" className="ay-sub">
          <Reveal className="ay-sub-text">
            <p className="ay-kicker">Conteúdo contínuo</p>
            <h2>Uma assinatura para continuar aprendendo.</h2>
            <p>Além das duas formações, a Academy terá uma assinatura de conteúdos contínuos e ferramentas para a rotina. <b>Ela ainda não está à venda</b>: deixe seu interesse e avisamos quando houver oferta.</p>
            <a href="#interesse" className="ay-primary">Quero ser avisado<ArrowRight size={18} aria-hidden /></a>
          </Reveal>
          <dl>{RULES.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
        </section>

        <section id="plataforma" className="ay-platform">
          <Reveal>
            <h2>A sala de aula é a mesma conta HP.</h2>
            <p>Formações, materiais, andamento e, na gestão, as atividades da sua clínica.</p>
          </Reveal>
          <Reveal className="ay-laptop"><Laptop /></Reveal>
          <DemoLabel>Tela real da área do aluno, com um curso de demonstração.</DemoLabel>
        </section>

        <section className="acx ay-form" id="interesse"><Interesse /></section>

        <section id="faq" className="ay-faq">
          <h2>Perguntas frequentes</h2>
          {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
          <p className="ay-slogan">Não espere perder movimentos para descobrir o valor de se movimentar.</p>
        </section>
      </main>
      <BrandFooter brand="academy">
        <p>Formação clínica e gestão para fisioterapeutas.</p>
        <p><a href={appHref("/aluno")}>Entrar na Academy</a> · <a href={appHref("/academy/termos")}>Termos de Uso</a>{user && <> · <Link to={portal}>Voltar ao Portal HP</Link></>}</p>
      </BrandFooter>
    </div>
  );
}
