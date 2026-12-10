// Landing de evento (identidade HP Performance), pensada primeiro para o celular de quem acabou de ler um QR Code:
// o formulário vem logo depois da abertura e há um botão fixo até ele. Textos, parceiro, data e local vêm do Hub e
// ficam ocultos quando ainda não foram definidos.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/archivo/wdth-italic.css";
import { supabase, backendConfigured } from "@/lib/supabase";
import InterestForm from "./InterestForm";
import { BrandFooter, usePageMeta } from "./motion/Chrome";
import { A, Loop, Reveal } from "./motion/Smart";
import { DemoLabel, Phone } from "./motion/Devices";
import { appHref, brandHref } from "./brands";
import simbolo from "@/assets/site/brand/hp-simbolo-claro.svg";
import { trackEvent } from "./origin";
import { dateRange, MODE_DEFAULTS, type EventResult } from "./data";
import "./brands/performance.css";
import "./brands/event.css";

const VIDEOS: Record<string, string> = { tenis: "perf-saibro", forca: "perf-sprint", recuperacao: "perf-quadra", atendimento: "care-casa", aula: "academy-pratica" };

const CARE_STEPS = [
  ["Avaliação", "Como você se movimenta, o que o seu esporte exige e o que você quer alcançar."],
  ["Preparação", "Organizar o preparo de acordo com a carga de treinos e o calendário."],
  ["Acompanhamento", "Registrar o que foi feito e como o corpo respondeu, para ajustar o caminho."],
  ["Recuperação", "Cuidar do intervalo entre treinos e competições e voltar por etapas depois de uma pausa."],
];

const Top = ({ cta, onCta }: { cta?: string; onCta?: () => void }) => (
  <header className="ev-top">
    <A to={brandHref("performance")} className="ev-brand" aria-label="HP Performance: página inicial"><img src={simbolo} alt="" aria-hidden /><span>HP Performance<small>HP Group</small></span></A>
    {cta && <button type="button" onClick={onCta}>{cta}</button>}
  </header>
);

const Message = ({ title, text }: { title: string; text: string }) => (
  <>
    <Top />
    <main id="conteudo" className="ev-message">
      <h1>{title}</h1>
      <p>{text}</p>
      <A to={`${brandHref("performance")}#contato`} className="px-btn">Falar com a HP Performance<ArrowRight size={18} aria-hidden /></A>
    </main>
  </>
);

const EventPage = () => {
  const { slug = "" } = useParams();
  const query = useQuery({
    queryKey: ["site-event", slug], enabled: backendConfigured, retry: 1,
    queryFn: async () => { const { data, error } = await supabase.rpc("site_campaign_public", { p_slug: slug }); if (error) throw error; return data as EventResult; },
  });
  const data = query.data;
  const event = data && (data.status === "published" || data.status === "preview") ? data.campaign : undefined;
  const defaults = MODE_DEFAULTS[event?.capture_mode ?? "interest"];
  const c = event?.content ?? {};
  const [formSeen, setFormSeen] = useState(false);
  const [heroCta, setHeroCta] = useState(true);   // enquanto o botão da abertura está à vista, o fixo não aparece
  usePageMeta("performance", event ? `${event.name} | HP Performance` : "Evento | HP Performance", c.context || "Evento HP Performance: deixe seu contato e conheça as frentes da HP.", `/eventos/${slug}`);

  useEffect(() => { if (data?.status === "published") trackEvent(slug, "visit"); }, [data?.status, slug]);
  useEffect(() => {
    const el = document.getElementById("inscricao");
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setFormSeen(e.isIntersecting || e.boundingClientRect.top < 0), { rootMargin: "0px 0px -30% 0px" });
    io.observe(el);
    const first = document.querySelector(".ev-hero .px-btn");
    const io2 = new IntersectionObserver(([e]) => setHeroCta(e.isIntersecting));
    if (first) io2.observe(first);
    return () => { io.disconnect(); io2.disconnect(); };
  }, [event?.slug]);

  const goToForm = () => {
    if (data?.status === "published") trackEvent(slug, "cta_click");
    const el = document.getElementById("inscricao");
    el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el?.querySelector<HTMLInputElement>('input[name="name"]')?.focus({ preventScroll: true });
  };

  const cta = c.cta_label || defaults.cta_label;
  const when = event ? dateRange(event.starts_on, event.ends_on) : null;
  const video = VIDEOS[c.image ?? "tenis"] ?? "perf-saibro";

  return (
    <div className="px ev">
      {query.isLoading && <main className="ev-message ev-loading" aria-live="polite">Carregando…</main>}
      {query.isError && <Message title="Não conseguimos abrir o evento agora" text="Verifique sua conexão e tente novamente em instantes." />}
      {data?.status === "not_found" && <Message title="Evento não encontrado" text="Este endereço não está disponível. Você ainda pode falar com a HP." />}
      {data?.status === "closed" && <Message title="Este evento já encerrou" text={`As respostas de “${data.campaign.name}” foram encerradas. Você ainda pode falar com a HP.`} />}

      {event && (<>
        <Top cta={cta} onCta={goToForm} />
        <main id="conteudo">
          {data?.status === "preview" && <p role="status" className="ev-draft">Rascunho: só a equipe vê esta página. Publique o evento para liberar o link e o envio.</p>}
          <section className="ev-hero">
            {c.image_url ? <img src={c.image_url} alt="" /> : <Loop name={video} priority />}
            <div>
              <p className="ev-lockup">
                <b>HP Performance</b>
                {event.partner_name && <><i aria-hidden>+</i><span className="px-sr">e</span><b>{event.partner_name}</b></>}
              </p>
              <p className="ev-event">{event.name}</p>
              <h1>{c.headline || defaults.headline}</h1>
              {c.context && <p className="ev-context">{c.context}</p>}
              {(when || event.location) && (
                <ul>
                  {when && <li><CalendarDays size={16} aria-hidden />{when}</li>}
                  {event.location && <li><MapPin size={16} aria-hidden />{event.location}</li>}
                </ul>
              )}
              <button type="button" onClick={goToForm} className="px-btn">{cta}<ArrowRight size={18} aria-hidden /></button>
            </div>
          </section>

          <section id="inscricao" className="ev-form px-contact">
            <div>
              <h2>{c.form_title || defaults.form_title}</h2>
              <p>Leva menos de um minuto. Marque tudo o que interessa a você.</p>
            </div>
            <InterestForm
              key={event.slug} campaign={event} preview={data?.status === "preview"} submitLabel={cta}
              confirmation={{ title: c.confirmation_title || defaults.confirmation_title, text: c.confirmation_text || defaults.confirmation_text }}
              onStart={() => { if (data?.status === "published") trackEvent(slug, "form_start"); }}
            />
          </section>

          <section className="ev-care">
            <Reveal><h2>{c.subtitle || "Como a fisioterapia entra no seu jogo"}</h2>{c.performance_text && <p>{c.performance_text}</p>}</Reveal>
            <ol>{CARE_STEPS.map(([t, d], i) => <Reveal as="li" key={t}><span aria-hidden>0{i + 1}</span><h3>{t}</h3><p>{d}</p></Reveal>)}</ol>
          </section>

          <section className="ev-app">
            <Reveal>
              <h2>O acompanhamento vai com você.</h2>
              <p>Treino prescrito, registro do que foi feito e próxima consulta no aplicativo.</p>
              <DemoLabel>Tela real do aplicativo, com dados fictícios. A disponibilidade depende do serviço contratado.</DemoLabel>
            </Reveal>
            <Phone shot="treino" />
          </section>

          <section className="ev-group" aria-label="HP Group">
            <p>A HP Performance é uma das três frentes da HP Group.</p>
            <A to={brandHref("care")}><b>HP Care</b><span>Fisioterapia no conforto da sua casa.</span><ArrowRight size={20} aria-hidden /></A>
            <A to={brandHref("academy")}><b>HP Academy</b><span>Formação clínica e gestão para fisioterapeutas.</span><ArrowRight size={20} aria-hidden /></A>
            <p className="px-slogan">Não espere perder movimentos para descobrir o valor de se movimentar.</p>
          </section>
        </main>
        {!formSeen && !heroCta && <button type="button" className="ev-fixed" onClick={goToForm}>{cta}<ArrowRight size={18} aria-hidden /></button>}
      </>)}
      {!query.isLoading && <BrandFooter brand="performance">   {/* o rodapé só entra depois: sem salto de layout */}
        <p><Link to={appHref("/privacidade")}>Como a HP usa os seus dados</Link></p>
      </BrandFooter>}
    </div>
  );
};

export default EventPage;
