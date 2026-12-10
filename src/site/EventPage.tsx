// Landing de evento reutilizável: um endereço por evento, com textos, finalidade e interesses definidos no Hub.
import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, MapPin, Users } from "lucide-react";
import { supabase, backendConfigured } from "@/lib/supabase";
import Footer from "@/components/Footer";
import strength from "@/assets/site/performance-forca.webp";
import tennis from "@/assets/site/performance-tenis.webp";
import recovery from "@/assets/site/performance-recuperacao.webp";
import care from "@/assets/site/care-atendimento.webp";
import academy from "@/assets/site/academy-pratica.webp";
import InterestForm from "./InterestForm";
import { HpMark, Slogan, usePageMeta } from "./parts";
import { trackEvent } from "./origin";
import { dateRange, INTERESTS, MODE_DEFAULTS, type EventResult } from "./data";
import { EVENT_IMAGES } from "./eventImages";
import "./site.css";

const images: Record<keyof typeof EVENT_IMAGES, string> = { forca: strength, tenis: tennis, recuperacao: recovery, atendimento: care, aula: academy };

const FRONTS = [
  { ids: ["care"], brand: "HP Care", text: "Fisioterapia no conforto da sua casa." },
  { ids: ["performance"], brand: "HP Performance", text: "Acompanhamento para quem vive o esporte." },
  { ids: ["academy_clinica", "academy_gestao"], brand: "HP Academy", text: "Desenvolvimento clínico e gestão para fisioterapeutas." },
  { ids: ["parceria"], brand: "Parcerias", text: "Para profissionais, academias, clubes e eventos." },
];

const Message = ({ title, text }: { title: string; text: string }) => (
  <main id="conteudo" className="px-6 py-24">
    <div className="container-hp max-w-xl text-center">
      <h1 className="text-3xl sm:text-4xl text-navy-900">{title}</h1>
      <p className="text-navy-400 mt-4">{text}</p>
      <Link to="/performance#contato" className="btn-primary mt-8">Falar com a HP Performance<ArrowRight className="w-4 h-4" aria-hidden /></Link>
    </div>
  </main>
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
  usePageMeta(event ? `${event.name} — HP Performance` : "Evento — HP Performance", c.context || "Evento HP Performance: deixe seu contato e conheça as frentes da HP.");

  useEffect(() => { if (data?.status === "published") trackEvent(slug, "visit"); }, [data?.status, slug]);

  const goToForm = () => {
    if (data?.status === "published") trackEvent(slug, "cta_click");
    const el = document.getElementById("inscricao");
    el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el?.querySelector<HTMLInputElement>('input[name="name"]')?.focus({ preventScroll: true });
  };

  const cta = c.cta_label || defaults.cta_label;
  const image = c.image_url || images[(c.image as keyof typeof EVENT_IMAGES) ?? "forca"] || strength;
  const when = event ? dateRange(event.starts_on, event.ends_on) : null;
  const fronts = FRONTS.filter((f) => !event?.settings.interests?.length || f.ids.some((i) => event.settings.interests!.includes(i as (typeof INTERESTS)[number]["id"])));

  return (
    <div className="hpg min-h-screen">
      <header className="sticky top-0 z-40 hpg-glass border-b border-border">
        <div className="container-hp flex items-center justify-between gap-4 px-6 sm:px-8 py-3.5">
          <Link to="/" aria-label="HP Group — página inicial"><HpMark front="Performance" /></Link>
          {event && <button type="button" onClick={goToForm} className="hidden sm:inline-flex bg-primary text-primary-foreground text-[13px] uppercase tracking-[0.14em] px-5 py-3 hover:bg-navy-900">{cta}</button>}
        </div>
      </header>

      {query.isLoading && <main className="px-6 py-24 text-center text-navy-400" aria-live="polite">Carregando…</main>}
      {query.isError && <Message title="Não conseguimos abrir o evento agora" text="Verifique sua conexão e tente novamente em instantes." />}
      {data?.status === "not_found" && <Message title="Evento não encontrado" text="Este endereço não está disponível. Você ainda pode falar com a HP." />}
      {data?.status === "closed" && <Message title="Este evento já encerrou" text={`As respostas de “${data.campaign.name}” foram encerradas. Você ainda pode falar com a HP.`} />}

      {event && (
        <main id="conteudo">
          {data?.status === "preview" && <p role="status" className="bg-accent text-accent-foreground text-center text-[13px] px-4 py-2">Rascunho: só a equipe vê esta página. Publique o evento para liberar o link e o envio.</p>}
          <section className="px-6 sm:px-8 pt-6 pb-14">
            <div className="container-hp grid gap-8 lg:grid-cols-2 lg:gap-16 items-center">
              <div className="hpg-rise">
                <p className="eyebrow">{event.name}</p>
                <h1 className="text-[2rem] leading-[1.12] sm:text-4xl lg:text-5xl text-navy-900 mt-4">{c.headline || defaults.headline}</h1>
                {c.context && <p className="text-navy-400 mt-5 max-w-lg whitespace-pre-line">{c.context}</p>}
                {(when || event.location || event.partner_name) && (
                  <ul className="flex flex-wrap gap-x-5 gap-y-2 mt-6 text-[14px] text-navy-700">
                    {when && <li className="inline-flex items-center gap-2"><CalendarDays className="w-4 h-4 text-accent" aria-hidden />{when}</li>}
                    {event.location && <li className="inline-flex items-center gap-2"><MapPin className="w-4 h-4 text-accent" aria-hidden />{event.location}</li>}
                    {event.partner_name && <li className="inline-flex items-center gap-2"><Users className="w-4 h-4 text-accent" aria-hidden />Com {event.partner_name}</li>}
                  </ul>
                )}
                <button type="button" onClick={goToForm} className="btn-primary mt-8 w-full sm:w-auto">{cta}<ArrowRight className="w-4 h-4" aria-hidden /></button>
              </div>
              <img src={image} alt="" width={1200} height={900} className="hpg-photo aspect-[16/10] lg:aspect-[5/6]" />
            </div>
          </section>

          <section className="px-6 sm:px-8 py-16 bg-card border-y border-border">
            <div className="container-hp">
              <h2 className="text-2xl sm:text-3xl text-navy-900">{c.subtitle || "Tudo o que a HP pode fazer por você"}</h2>
              {c.performance_text && <p className="text-navy-400 mt-4 max-w-2xl whitespace-pre-line">{c.performance_text}</p>}
              <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4 mt-10">
                {fronts.map((f) => <li key={f.brand} className="border-t border-accent/50 pt-4"><p className="font-display font-semibold text-navy-900">{f.brand}</p><p className="text-[15px] text-navy-400 mt-2">{f.text}</p></li>)}
              </ul>
            </div>
          </section>

          <section id="inscricao" className="px-6 sm:px-8 py-16">
            <div className="container-hp max-w-3xl">
              <h2 className="text-2xl sm:text-3xl text-navy-900 mb-7">{c.form_title || defaults.form_title}</h2>
              <InterestForm
                key={event.slug} campaign={event} preview={data?.status === "preview"} submitLabel={cta}
                confirmation={{ title: c.confirmation_title || defaults.confirmation_title, text: c.confirmation_text || defaults.confirmation_text }}
                onStart={() => { if (data?.status === "published") trackEvent(slug, "form_start"); }}
              />
            </div>
          </section>

          <section className="px-6 sm:px-8 py-16 border-t border-border"><div className="container-hp"><Slogan className="max-w-4xl" /></div></section>
        </main>
      )}
      <Footer showCta={false} />
    </div>
  );
};

export default EventPage;
