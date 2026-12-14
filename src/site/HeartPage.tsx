// Landing da campanha HEART — Saúde em Movimento. É o endereço impresso no QR do banner (/go/heart): abre direto, sem
// redirecionamento. A apresentação aparece mesmo se o banco falhar; só o formulário e a condição dependem da campanha
// "heart", editável no Hub (textos, foto, condição, produto e destinos das frentes).
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LazyMotion, domAnimation, m } from "framer-motion";
import { ArrowDown, ArrowRight, ArrowUpRight, MessageCircle, Phone as PhoneIcon } from "lucide-react";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/archivo/wdth-italic.css";
import "@fontsource-variable/figtree";
import { supabase, backendConfigured } from "@/lib/supabase";
import InterestForm from "./InterestForm";
import Programs from "./programs/Programs";
import { programName } from "./programs/content";
import { brl, confirmReturn, returnParams, startCheckout } from "./programs/checkout";
import PackageOffer from "./heart/PackageOffer";
import Review from "./heart/Review";
import { defaultMix, mixTotal } from "./heart/package";
import { BrandFooter, usePageMeta } from "./motion/Chrome";
import { A, Loop, Reveal, useReducedMotionPref } from "./motion/Smart";
import MovementClose from "./motion/MovementClose";
import Threads from "./motion/Threads";
import { appHref, brandHref } from "./brands";
import { trackEvent } from "./origin";
import type { EventResult, Interest, Program } from "./data";
import logo from "@/assets/site/brand/hp-group-logo-claro.svg";
import "./brands/heart.css";

const SLUG = "heart";
const OPTIONS: Interest[] = ["care", "performance", "academy", "group"];
const TEL = "+5511913634424";
const EASE = [0.2, 0.7, 0.2, 1] as const;

/** Destino configurado no Hub (https ou caminho do próprio site); qualquer outra coisa cai no destino padrão. */
const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
const dest = (url: string | undefined, fallback: string) => (url && /^(https:\/\/|\/(?!\/))/.test(url) ? url : fallback);

interface OfferProps {
  chosen: Interest[]; campaignName: string; sentence: string | null; audience: string; terms?: string; title: string; text: string;
  whatsapp?: string; message: string; next: Record<string, [string, string]>; onShow: () => void;
  program?: Program; pay: { cents: number; request: string } | null;
}
/** Só existe depois do envio confirmado pelo servidor. */
const Offer = ({ chosen, campaignName, sentence, audience, terms, title, text, whatsapp, message, next, onShow, program, pay }: OfferProps) => {
  const chosenProgram = programName(program);
  // a condição é de sessões de atendimento: o pagamento só aparece para quem pediu Performance ou Care
  const pays = !!sentence && chosen.some((i) => i === "performance" || i === "care");
  const talk = chosenProgram ? `${message} Programa de interesse: ${chosenProgram}.` : message;
  const online = pays && pay;
  const [paying, setPaying] = useState<"" | "indo" | "pago" | "falhou">("");
  const goPay = async () => {
    if (!pay) return;
    setPaying("indo");
    try {
      const r = await startCheckout(pay.request);
      if (r.paid) setPaying("pago"); else window.location.assign(r.url);
    } catch { setPaying("falhou"); }
  };
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onShow();
    box.current?.focus({ preventScroll: true });
    // rola só depois de o painel se acomodar (o título do formulário sai e ele muda de altura)
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => box.current?.scrollIntoView({ behavior: smooth(), block: "start" })); });
    return () => cancelAnimationFrame(frame);
  }, [onShow]);
  return (
    <div className="hx-done" role="status" tabIndex={-1} ref={box}>
      <h3>{title}</h3>
      <p>{text}</p>
      {sentence && (
        <div className="hx-voucher">
          <small>Condição do evento {campaignName}</small>
          <strong>{sentence}</strong>
          <p className="hx-terms">{audience}.</p>
          {terms && <p className="hx-terms">{terms}</p>}
        </div>
      )}
      {chosenProgram && <p><strong>Programa escolhido:</strong> {chosenProgram}</p>}
      <h4>Próximo passo</h4>
      <p>
        A equipe HP fala com você pelo WhatsApp que você informou.{sentence && !online && " Diga que veio do evento HEART e peça a condição."}
        {online ? <> Se preferir, pague agora: o valor abaixo já considera o desconto do evento.</>
          : sentence && <> Este formulário não aplica nem reserva o desconto: ele é tratado na contratação.</>}
      </p>
      {online ? (
        <div className="hx-pay">
          {paying === "pago" ? <p><strong>Este pagamento já foi confirmado.</strong></p> : (
            <button type="button" className="hx-btn" onClick={goPay} disabled={paying === "indo"}>
              {paying === "indo" ? "Abrindo a InfinitePay…" : `Pagar ${brl(pay.cents)} com InfinitePay`}<ArrowUpRight size={18} aria-hidden />
            </button>
          )}
          {paying === "falhou" && <p className="hx-terms" role="alert">Não foi possível abrir o pagamento agora. Seu contato já está registrado: a equipe combina a contratação com você.</p>}
          <p className="hx-terms">Pagamento por Pix ou cartão na página da InfinitePay. A condição é comercial: a frequência das sessões é definida após a avaliação.</p>
        </div>
      ) : pays && <p className="hx-terms">O pagamento online ainda não está disponível nesta página: a contratação é combinada com a equipe.</p>}
      {whatsapp && (
        <a className={online ? "hx-link" : "hx-btn"} href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(talk)}`} target="_blank" rel="noopener noreferrer">
          <MessageCircle size={18} aria-hidden />Falar pelo WhatsApp
        </a>
      )}
      {chosen.map((i) => i !== "group" && next[i] && <A key={i} className="hx-link" to={next[i][1]}>Conhecer a {next[i][0]}<ArrowUpRight size={18} aria-hidden /></A>)}
      <button type="button" className="hx-link" onClick={() => document.getElementById("conheca")?.scrollIntoView({ behavior: smooth() })}>Ver as três frentes da HP Group<ArrowDown size={18} aria-hidden /></button>
    </div>
  );
};

const HeartPage = () => {
  const query = useQuery({
    queryKey: ["site-event", SLUG], enabled: backendConfigured, retry: 1,
    queryFn: async () => { const { data, error } = await supabase.rpc("site_campaign_public", { p_slug: SLUG }); if (error) throw error; return data as EventResult; },
  });
  const data = query.data;
  const event = data && (data.status === "published" || data.status === "preview") ? data.campaign : undefined;
  const live = data?.status === "published";
  const c = event?.content ?? {};

  const campaignName = event?.name ?? "HEART — Saúde em Movimento";
  const headline = c.headline || "Do movimento ao cuidado";
  const context = c.context || "Performance, fisioterapia domiciliar e desenvolvimento profissional. A HP Group acompanha cada etapa.";
  const cta = c.cta_label || "Quero aproveitar a condição HEART";
  const offer = c.offer_discount ? { discount: c.offer_discount, sessions: c.offer_sessions } : null;
  const sentence = offer ? `${offer.discount} de desconto${offer.sessions ? ` na contratação de ${offer.sessions} sessões` : ""}` : null;

  const audience = c.offer_audience || "Condição para quem veio pelo evento HEART";

  // pacote misto: a oferta tem um número de sessões e a pessoa escolhe como dividi-las antes de deixar os dados
  const sessions = /^\d{1,2}$/.test(c.offer_sessions ?? "") ? Number(c.offer_sessions) : 0;
  const packageMode = !!sentence && sessions > 0;
  const prices = c.offer_regular_cents && c.offer_discount_cents != null && c.offer_regular_cents > c.offer_discount_cents
    ? { regular: c.offer_regular_cents, discount: c.offer_discount_cents, final: c.offer_regular_cents - c.offer_discount_cents } : null;
  const [mix, setMix] = useState(() => defaultMix(sessions || 10));
  useEffect(() => { if (sessions && mixTotal(mix) !== sessions && sessions !== 10) setMix(defaultMix(sessions)); }, [sessions, mix]);
  const payOnline = !!c.checkout_handle && !!c.checkout_cents;
  const formTitle = c.form_title || (packageMode ? "Garanta sua condição HEART" : "Seus dados, em menos de um minuto");

  const [done, setDone] = useState(false);
  // volta da InfinitePay: o servidor reconsulta; a página só repete o que ele confirmar
  const [back, setBack] = useState<"" | "checking" | "paid" | "pending">("");
  useEffect(() => {
    const p = returnParams(window.location.search);
    if (!p) return;
    setBack("checking");
    const q = new URLSearchParams(window.location.search);
    ["pagamento", "order_nsu", "transaction_nsu", "slug", "capture_method", "receipt_url"].forEach((k) => q.delete(k));
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
    void confirmReturn(p).then(setBack);
  }, []);
  const [formSeen, setFormSeen] = useState(false);
  const [heroCta, setHeroCta] = useState(true);
  const [formShown, setFormShown] = useState(false);   // os campos entram em sequência só na primeira vez
  const still = useReducedMotionPref();
  /** Entrada da campanha: curta e em ordem. Com movimento reduzido, tudo já nasce no lugar. */
  const rise = (i: number) => (still ? {} : { initial: { opacity: 0, y: 22 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.55, delay: 0.1 + i * 0.09, ease: EASE } });
  usePageMeta("group", "HEART & HP Performance", context, "/go/heart");

  // quem chega pelo QR começa sempre no topo, na campanha (inclusive ao atualizar a página)
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    window.scrollTo({ top: 0, behavior: "instant" });
    return () => { window.history.scrollRestoration = previous; };
  }, []);
  useEffect(() => { if (live) trackEvent(SLUG, "visit"); }, [live]);
  useEffect(() => {
    const form = document.getElementById("inscricao");
    const first = document.querySelector(".hx-hero .hx-btn");
    if (!form || !first) return;
    const io = new IntersectionObserver(([e]) => setFormSeen(e.isIntersecting || e.boundingClientRect.top < 0), { rootMargin: "0px 0px -30% 0px" });
    const io2 = new IntersectionObserver(([e]) => setHeroCta(e.isIntersecting));
    const io3 = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setFormShown(true); io3.disconnect(); } }, { threshold: 0.05 });
    io.observe(form); io2.observe(first); io3.observe(form);
    return () => { io.disconnect(); io2.disconnect(); io3.disconnect(); };
  }, []);

  const goToForm = () => {
    if (live) trackEvent(SLUG, "cta_click");
    const el = document.getElementById("inscricao");
    el?.scrollIntoView({ behavior: smooth() });
    // com o pacote, a oferta vem antes dos campos: o foco fica no começo do card, não num campo que está fora da tela
    (packageMode && !done ? el : el?.querySelector<HTMLElement>('input[name="name"]') ?? el?.querySelector<HTMLElement>('[role="status"]'))?.focus({ preventScroll: true });
  };

  const shown = useCallback(() => setDone(true), []);
  const [program, setProgram] = useState<Program>("reabilitacao");
  /** Leva ao formulário (ou à confirmação, se já enviou). */
  const take = () => goToForm();
  const NEXT: Record<string, [string, string]> = {
    care: ["HP Care", dest(c.care_url, brandHref("care"))],
    performance: ["HP Performance", dest(c.performance_url, brandHref("performance"))],
    academy: ["HP Academy", dest(c.academy_url, brandHref("academy"))],
    group: ["HP Group", brandHref("group")],
  };

  return (
    <LazyMotion features={domAnimation}>
    <div className="hx">
      <a className="bh-skip" href="#conteudo">Pular para o conteúdo</a>
      <header className="hx-top">
        <A to={brandHref("group")} aria-label="HP Group: página inicial"><img src={logo} alt="HP Group" width={132} height={40} /></A>
        <button type="button" onClick={goToForm}>{done ? "Ver minha confirmação" : "Aproveitar a condição"}</button>
      </header>

      <main id="conteudo">
        {data?.status === "preview" && <p role="status" className="hx-draft">Rascunho: só a equipe vê o formulário. Publique a campanha para liberar o envio.</p>}

        {back && (
          <p className="hx-back" role="status">
            {back === "checking" ? "Conferindo seu pagamento com a InfinitePay…"
              : back === "paid" ? "Pagamento confirmado. A equipe HP vai falar com você para marcar a avaliação."
              : "Ainda não recebemos a confirmação do pagamento. Guarde o comprovante: a equipe HP confere e fala com você."}
          </p>
        )}
        <div className="hx-stage">
          <section className="hx-hero">
            <m.div className="hx-media" aria-hidden
              {...(still ? {} : { initial: { opacity: 0, clipPath: "inset(0% 0% 0% 24%)" }, animate: { opacity: 1, clipPath: "inset(0% 0% 0% 0%)" }, transition: { duration: 1.2, ease: EASE } })}>
              {c.image_url ? <img src={c.image_url} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <Loop name="perf-bola-lenta" priority />}
            </m.div>
            <div className="hx-hero-text">
              <m.p className="hx-kicker" {...rise(0)}>{campaignName}</m.p>
              <m.h1 {...rise(1)}>{headline}</m.h1>
              <m.p className="hx-lead" {...rise(2)}>{context}</m.p>
              <m.div className="hx-offer" {...rise(3)}>
                {offer && (<>
                  {offer.sessions && <p><b>{offer.sessions}</b><span>sessões</span></p>}
                  <p className="hx-offer-main"><b>{offer.discount}</b><span>de desconto</span></p>
                </>)}
              </m.div>
              <m.p className="hx-for" {...rise(4)}>{offer ? audience : ""}</m.p>
              <m.div {...rise(5)}>
                <button type="button" className="hx-btn" onClick={goToForm}>{cta}<ArrowRight size={18} aria-hidden /></button>
                <p className="hx-next">Preencha o formulário e receba o próximo passo.</p>
              </m.div>
            </div>
            <Threads className="hx-threads" still={still} />
            <p className="hx-credit">Imagens ilustrativas</p>
          </section>

          <section id="inscricao" className="hx-capture" data-seen={formShown} aria-label="Formulário da campanha" tabIndex={-1}>
            <Threads className="hx-threads-down" flow="down" count={9} still={still} />
            <div className="hx-panel">
              {!done && (
                <div className="hx-capture-head">
                  <h2>{formTitle}</h2>
                  <p>{packageMode ? `${sessions} sessões para combinar Performance, Recovery e Preventive, com ${offer?.discount} de desconto.` : sentence ? `${sentence}. Preencha para receber o próximo passo.` : "Deixe seu contato para receber o próximo passo."}</p>
                </div>
              )}
              <div className="hx-sheet">
                {event ? (<>
                  {packageMode && !done && <PackageOffer mix={mix} onChange={setMix} sessions={sessions} prices={prices} />}
                  <InterestForm
                    campaign={event} compact preview={data?.status === "preview"}
                    submitLabel={packageMode ? (payOnline ? "Continuar para o pagamento" : "Continuar para a conferência") : cta}
                    offer={packageMode ? { sessions, mix, note: payOnline
                      ? "Ao continuar, salvamos seus dados e levamos você à conferência final do pacote antes do pagamento. Nada é cobrado agora."
                      : "Ao continuar, salvamos seus dados e mostramos a conferência final do pacote. Nada é cobrado agora." } : undefined}
                    renderDone={(chosen, picked, request) => packageMode ? (
                      <Review
                        mix={mix} prices={prices} campaignName={campaignName} title="Confira sua oferta" onShow={shown}
                        pay={payOnline && request ? { cents: c.checkout_cents!, request } : null} terms={c.offer_terms}
                        whatsapp={event.settings.whatsapp_phone} message={event.settings.whatsapp_message || "Olá! Vim do evento HEART e quero continuar com o pacote."}
                        performanceUrl={NEXT.performance[1]}
                      />
                    ) : (
                      <Offer
                        program={picked} pay={c.checkout_handle && c.checkout_cents && request ? { cents: c.checkout_cents, request } : null} chosen={chosen} campaignName={campaignName} sentence={sentence} audience={audience} terms={c.offer_terms} next={NEXT} onShow={shown}
                        title={c.confirmation_title || "Recebemos seu contato."} text={c.confirmation_text || "Veja abaixo a condição do evento e o próximo passo."}
                        whatsapp={event.settings.whatsapp_phone} message={event.settings.whatsapp_message || "Olá! Vim do evento HEART e quero saber sobre a condição."}
                      />
                    )}
                    onStart={() => { if (live) trackEvent(SLUG, "form_start"); }}
                  />
                </>) : query.isLoading ? (
                  <p className="hx-wait" aria-live="polite">Carregando o formulário…</p>
                ) : (
                  <div className="hx-done" role="status">
                    <h3>{data?.status === "closed" ? "Esta campanha já encerrou" : "O formulário não carregou"}</h3>
                    <p>{data?.status === "closed" ? "As respostas foram encerradas. Você ainda pode falar com a HP." : "Verifique sua conexão e tente de novo, ou fale com a HP por telefone."}</p>
                    {data?.status !== "closed" && <button type="button" className="hx-btn" onClick={() => void query.refetch()}>Tentar de novo</button>}
                    <a className="hx-link" href={`tel:${TEL}`}><PhoneIcon size={18} aria-hidden />(11) 91363-4424</a>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        <Programs
          tone="heart" selected={program} onSelect={setProgram} onTalk={() => take()} onOffer={sentence ? () => take() : undefined} offerLabel="Quero aproveitar a condição HEART"
          intro="A HP Group reúne fisioterapia em casa, no esporte e formação profissional. No esporte, a HP Performance cuida em três caminhos, sempre a partir de uma avaliação."
        >
          {sentence && (
            <aside className="pg-offer" aria-label="Condição do evento">
              <strong>{sentence}</strong>
              <p>{audience}. É uma condição comercial, não uma prescrição: a frequência é definida após a avaliação, e a equipe confirma em qual programa ela se aplica.</p>
            </aside>
          )}
        </Programs>

        <section id="conheca" className="hx-group" aria-labelledby="hx-conheca">
          <Reveal>
            <h2 id="hx-conheca">Conheça a <em>HP Group</em></h2>
            <p className="hx-intro">A HP Group reúne fisioterapia em casa, fisioterapia esportiva e formação para fisioterapeutas.</p>
          </Reveal>

          <article className="hx-care">
            <figure><Loop name="heart-casa" /></figure>
            <Reveal>
              <h3>HP <em>Care</em></h3>
              <p>{c.care_text || "Fisioterapia domiciliar e acompanhamento profissional."}</p>
              <p className="hx-note">A atuação direta do Hugo é em São Paulo e no Grande ABC. A rede de parceiros pode atender outras regiões, conforme disponibilidade.</p>
              <A className="hx-link" to={NEXT.care[1]}>Ver a HP Care<ArrowUpRight size={18} aria-hidden /></A>
            </Reveal>
          </article>

          <article className="hx-perf">
            <Loop name="heart-tenis" />
            <Reveal>
              <h3>HP <em>Performance</em></h3>
              <p>{c.performance_text || "Fisioterapia esportiva para avaliação, preparação, acompanhamento e recuperação."}</p>
              <p className="hx-note">O tênis é uma modalidade importante, e a atuação não se limita a ele.</p>
              <A className="hx-link" to={NEXT.performance[1]}>Ver a HP Performance<ArrowUpRight size={18} aria-hidden /></A>
            </Reveal>
          </article>

          <article className="hx-academy">
            <Reveal>
              <h3>HP <em>Academy</em></h3>
              <p>{c.academy_text || "Formação para fisioterapeutas: desenvolvimento clínico e gestão empresarial para quem deseja construir a própria clínica."}</p>
              <A className="hx-link" to={NEXT.academy[1]}>Ver a HP Academy<ArrowUpRight size={18} aria-hidden /></A>
            </Reveal>
            <figure><Loop name="heart-academy" /></figure>
          </article>
        </section>

        <MovementClose tone="heart" className="hx-final">
          <button type="button" className="hx-btn" onClick={goToForm}>Quero conhecer minha condição<ArrowRight size={18} aria-hidden /></button>
        </MovementClose>
      </main>

      {!done && !formSeen && !heroCta && <button type="button" className="hx-fixed" onClick={goToForm}>Aproveitar a condição<ArrowRight size={18} aria-hidden /></button>}

      <BrandFooter brand="group">
        <p><A to={appHref("/privacidade")}>Como a HP usa os seus dados</A></p>
      </BrandFooter>
    </div>
    </LazyMotion>
  );
};

export default HeartPage;
