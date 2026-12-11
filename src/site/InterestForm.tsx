// Formulário único de interesse (site e eventos), em uma etapa. Não pergunta nada de saúde.
// O envio é idempotente: repetir o mesmo pedido (internet caiu, toque duplo) não cria outro cadastro.
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Loader2, MessageCircle } from "lucide-react";
import { supabase, backendConfigured } from "@/lib/supabase";
import { currentOrigin } from "./origin";
import { appHref, brandHref } from "./brands";
import { A } from "./motion/Smart";
import { mixTotal, type Mix } from "./heart/package";
import { ALL_INTERESTS, DETAIL_OPTIONS, INTERESTS, UFS, type Interest, type Program, type PublicEvent } from "./data";
import "./site.css";

const nextSteps = (): Record<Interest, { title: string; text: string; to: string; label: string }> => ({
  care: { title: "HP Care", text: "A equipe confirma a sua região e combina a avaliação.", to: brandHref("care"), label: "Ver como funciona o atendimento" },
  performance: { title: "HP Performance", text: "A equipe conversa sobre a sua modalidade e o seu momento.", to: brandHref("performance"), label: "Conhecer a Performance" },
  academy_clinica: { title: "HP Academy", text: "A equipe apresenta as formações para a prática clínica.", to: brandHref("academy"), label: "Ver a Academy" },
  academy_gestao: { title: "HP Academy · gestão", text: "A equipe apresenta os caminhos de gestão e abertura de clínica.", to: brandHref("academy"), label: "Ver a Academy" },
  academy: { title: "HP Academy", text: "A equipe apresenta as formações para fisioterapeutas.", to: brandHref("academy"), label: "Ver a Academy" },
  group: { title: "HP Group", text: "A equipe apresenta as três frentes e entende o que faz sentido para você.", to: brandHref("group"), label: "Conhecer a HP Group" },
  parceria: { title: "Parceria", text: "A equipe retorna para entender a proposta. Aprovação e verificação são etapas separadas.", to: appHref("/trabalhe-conosco"), label: "Sobre a parceria" },
});

const COMPACT_ORDER: Interest[] = ["care", "performance", "academy", "group"];
const ERRORS = /^(Informe|E-mail inválido|UF inválida|Escolha|Distribua|Este formulário)/;
const PREFILLED = "Olá! Acabei de enviar meu contato pelo site da HP e quero continuar a conversa.";

type Fields = { name: string; phone: string; email: string; city: string; uf: string; care_for: string; modality: string; academy_goal: string; partnership_type: string; program: string };
const maskPhone = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  const cut = d.length > 10 ? 7 : 6;
  return d.length <= cut ? `(${d.slice(0, 2)}) ${d.slice(2)}` : `(${d.slice(0, 2)}) ${d.slice(2, cut)}-${d.slice(cut)}`;
};
const EMPTY: Fields = { name: "", phone: "", email: "", city: "", uf: "", care_for: "", modality: "", academy_goal: "", partnership_type: "", program: "" };

interface Props {
  campaign?: PublicEvent;
  preset?: Interest[];
  submitLabel?: string;
  confirmation?: { title: string; text: string };
  /** Rascunho aberto pela equipe: mostra o formulário sem enviar. */
  preview?: boolean;
  onStart?: () => void;
  /** Formulário curto de campanha: um interesse só, sem perguntas extras e com autorização marcada pela pessoa. */
  compact?: boolean;
  /** Substitui a confirmação padrão (ex.: mostrar a condição do evento). */
  /** `request` identifica o envio confirmado (usado para pedir o pagamento). */
  renderDone?: (chosen: Interest[], program?: Program, request?: string) => React.ReactNode;
  /** Programa escolhido fora do formulário; `n` muda a cada escolha, para reaplicar a mesma. */
  program?: { id: Program; n: number };
  /** Oferta com pacote (landing HEART): interesse único (Performance), sem perguntas de frente, e a divisão das sessões vai junto do envio. */
  offer?: { sessions: number; mix: Mix; note: string };
}

const InterestForm = ({ campaign, preset = [], submitLabel = "Quero conhecer a HP", confirmation, preview, onStart, compact, renderDone, program, offer }: Props) => {
  const enabled = campaign?.settings.interests?.length ? ALL_INTERESTS.filter((i) => campaign.settings.interests!.includes(i.id)) : INTERESTS;
  // no formulário curto cada opção é uma frente, na ordem em que a HP as apresenta
  const allowed = compact ? [...enabled].sort((a, b) => COMPACT_ORDER.indexOf(a.id) - COMPACT_ORDER.indexOf(b.id)) : enabled;
  const [chosen, setChosen] = useState<Interest[]>(() => offer ? ["performance"] : allowed.length === 1 ? [allowed[0].id] : preset.filter((p) => allowed.some((a) => a.id === p)));
  const [f, setF] = useState<Fields>(EMPTY);
  const [marketing, setMarketing] = useState(false);
  const [trap, setTrap] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<string>("");
  const started = useRef(false);
  const request = useRef<{ sig: string; id: string }>();
  const form = useRef<HTMLFormElement>(null);

  const has = (...ids: Interest[]) => ids.some((i) => chosen.includes(i));
  const canPerform = allowed.some((a) => a.id === "performance");
  useEffect(() => {
    if (!program || !canPerform) return;
    setF((v) => ({ ...v, program: program.id }));
    setChosen((v) => (compact ? ["performance"] : v.includes("performance") ? v : [...v, "performance"]));
    setInvalid("");
  }, [program, canPerform, compact]);
  const needEmail = has("academy", "academy_clinica", "academy_gestao", "parceria") || !!campaign?.settings.require_email;
  const needCity = campaign?.settings.ask_city !== false || has("care");
  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setF((v) => ({ ...v, [k]: k === "phone" ? maskPhone(e.target.value) : e.target.value }));
    if (invalid === k) setInvalid("");
  };
  const start = () => { if (!started.current) { started.current = true; onStart?.(); } };
  const toggle = (id: Interest) => { start(); setInvalid((v) => (v === "interests" ? "" : v)); setChosen((v) => v.includes(id) ? v.filter((x) => x !== id) : [...v, id]); };

  const fail = (field: string, message: string) => {
    setInvalid(field); setError(message);
    (form.current?.querySelector<HTMLElement>(`[name="${field}"]`) ?? document.querySelector<HTMLElement>(`[data-field="${field}"]`))?.focus();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "sending") return;
    setError(""); setInvalid("");
    if (f.name.trim().length < 2) return fail("name", "Informe seu nome.");
    if (f.phone.replace(/\D/g, "").length < 10) return fail("phone", "Informe um celular com DDD.");
    if (needEmail && !f.email.trim()) return fail("email", "Informe seu e-mail.");
    if (f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return fail("email", "E-mail inválido.");
    if (needCity && !f.city.trim()) return fail("city", "Informe cidade e UF.");
    if (needCity && !f.uf) return fail("uf", "Informe cidade e UF.");
    if (!chosen.length) return fail("interests", compact ? "Escolha seu interesse principal." : "Escolha pelo menos um interesse.");
    if (offer && mixTotal(offer.mix) !== offer.sessions) return fail("package", `Distribua exatamente ${offer.sessions} sessões entre os tipos de atendimento.`);
    if (compact && !consent) return fail("consent", "Marque a autorização para podermos responder ao seu pedido.");
    if (preview) return setError("Pré-visualização: o envio só funciona depois de publicar o evento.");
    if (!backendConfigured) return setError("Formulário indisponível neste ambiente.");

    const sig = `${f.name.trim().toLowerCase()}|${f.phone}|${f.email.trim().toLowerCase()}`;
    if (request.current?.sig !== sig) request.current = { sig, id: crypto.randomUUID() };
    setState("sending");
    const { error: err } = await supabase.rpc("site_lead_submit", {
      p: {
        ...currentOrigin(campaign?.slug),
        request_id: request.current.id, website: trap, campaign: campaign?.slug ?? null,
        name: f.name, phone: f.phone, email: f.email, city: f.city, uf: f.uf, interests: chosen, ...(offer ? { package_mix: offer.mix } : {}),
        details: { care_for: f.care_for, modality: f.modality, academy_goal: f.academy_goal, partnership_type: f.partnership_type, program: f.program },
        contact_consent_version: "site-v1", marketing_consent: marketing,
      },
    });
    if (err) {
      setState("idle");
      setError(err.message.includes("rate_limited")
        ? "Muitas tentativas em pouco tempo. Aguarde alguns minutos e envie de novo."
        : ERRORS.test(err.message) ? err.message : "Não conseguimos enviar agora. Seus dados continuam aqui: tente novamente em instantes.");
      return;
    }
    setState("done");
  };

  if (state === "done" && renderDone) return <>{renderDone(chosen, has("performance") && f.program ? f.program as Program : undefined, request.current?.id)}</>;
  if (state === "done") {
    const NEXT = nextSteps();
    const phone = campaign?.settings.whatsapp_phone;
    const message = campaign?.settings.whatsapp_message || PREFILLED;
    return (
      <div role="status" className="scroll-mt-24 border border-border bg-card p-6 sm:p-10" tabIndex={-1} ref={(el) => { el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "nearest" }); }}>
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="w-5 h-5" aria-hidden /></span>
        <h3 className="text-2xl sm:text-3xl text-navy-900 mt-5">{confirmation?.title || "Recebemos seu contato"}</h3>
        <p className="text-navy-700 mt-3 max-w-xl">{confirmation?.text || "A equipe HP vai falar com você pelo WhatsApp sobre o que você escolheu."}</p>
        <ul className="mt-7 divide-y divide-border border-y border-border">
          {chosen.map((c) => (
            <li key={c} className="py-4 flex flex-wrap items-baseline justify-between gap-2">
              <span><span className="block text-navy-900 font-medium">{NEXT[c].title}</span><span className="block text-[14px] text-navy-400">{NEXT[c].text}</span></span>
              <A to={NEXT[c].to} className="text-[13px] text-accent hover:text-navy-900">{NEXT[c].label} →</A>
            </li>
          ))}
        </ul>
        {phone && (
          <a className="btn-primary mt-8 w-full sm:w-auto" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="w-4 h-4" aria-hidden />Continuar pelo WhatsApp
          </a>
        )}
      </div>
    );
  }

  // no formulário curto o aviso aparece junto do campo; nos demais, no pé
  const inline = (...keys: string[]) => compact && keys.includes(invalid) && <span id="hpg-form-erro" role="alert" className="hpg-erro">{error}</span>;

  const field = (k: keyof Fields, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
    <label className="block">
      <span className="block text-[13px] text-navy-700 mb-1.5">{label}</span>
      <input name={k} className="hpg-input" value={f[k]} onChange={set(k)} data-filled={f[k] ? true : undefined} aria-invalid={invalid === k || undefined} aria-describedby={invalid === k ? "hpg-form-erro" : undefined} {...props} />
    </label>
    {k !== "city" && inline(k)}
    </div>
  );
  const select = (k: keyof Fields, label: string, options: [string, string][]) => (
    <label className="block">
      <span className="block text-[13px] text-navy-700 mb-1.5">{label} <span className="text-navy-400">(opcional)</span></span>
      <select name={k} className="hpg-input" value={f[k]} onChange={set(k)}>
        <option value="">Selecione</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );

  return (
    <form ref={form} onSubmit={submit} onFocus={start} noValidate className="border border-border bg-background p-5 sm:p-10 space-y-6">
      <input type="text" name="website" value={trap} onChange={(e) => setTrap(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-px w-px" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">{field("name", "Nome", { autoComplete: "name", maxLength: 120 })}</div>
        {field("phone", "WhatsApp com DDD", { autoComplete: "tel-national", inputMode: "tel", placeholder: "(11) 90000-0000" })}
        {field("email", needEmail ? "E-mail" : "E-mail (opcional)", { type: "email", autoComplete: "email", maxLength: 160 })}
        {needCity && (
          <div className="sm:col-span-2 grid grid-cols-[1fr_7rem] gap-4">
            {field("city", "Cidade", { autoComplete: "address-level2", maxLength: 80 })}
            <label className="block">
              <span className="block text-[13px] text-navy-700 mb-1.5">UF</span>
              <select name="uf" aria-label="UF" className="hpg-input" value={f.uf} onChange={set("uf")} aria-invalid={invalid === "uf" || undefined} autoComplete="address-level1">
                <option value="">—</option>
                {UFS.map((u) => <option key={u}>{u}</option>)}
              </select>
            </label>
            {compact && (invalid === "city" || invalid === "uf") && <div className="col-span-2 -mt-2">{inline("city", "uf")}</div>}
          </div>
        )}
      </div>

      {!offer && <fieldset aria-describedby={invalid === "interests" ? "hpg-form-erro" : undefined}>
        <legend className="text-[15px] text-navy-900 font-medium mb-3">{compact ? "Interesse principal" : <>O que interessa a você? <span className="font-normal text-navy-400">Pode marcar mais de um.</span></>}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {allowed.map((i) => (
            <label key={i.id} className="hpg-choice">
              <input type={compact ? "radio" : "checkbox"} name="interests" checked={chosen.includes(i.id)} onChange={() => compact ? (start(), setInvalid(""), setChosen([i.id])) : toggle(i.id)} />
              <span><span className="block text-navy-900 text-[15px] leading-snug">{compact && i.id !== "group" ? i.brand : i.label}</span>{!compact && <span className="block text-[12px] text-navy-400">{i.brand}</span>}</span>
            </label>
          ))}
        </div>
        {inline("interests")}
      </fieldset>}

      {!compact && (has("care", "performance", "academy_clinica", "academy_gestao", "parceria")) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {has("care") && select("care_for", "O atendimento seria", DETAIL_OPTIONS.care_for)}
          {has("performance") && select("program", "Programa da Performance", DETAIL_OPTIONS.program)}
          {has("performance") && select("modality", "Sua modalidade", DETAIL_OPTIONS.modality)}
          {has("academy_clinica", "academy_gestao") && select("academy_goal", "Seu objetivo na Academy", DETAIL_OPTIONS.academy_goal)}
          {has("parceria") && select("partnership_type", "Tipo de parceria", DETAIL_OPTIONS.partnership_type)}
        </div>
      )}

      {compact && !offer && has("performance") && select("program", "Programa da Performance", DETAIL_OPTIONS.program)}

      {compact && (
        <div>
        <label className="flex gap-3 items-start text-[14px] text-navy-700 cursor-pointer">
          <input type="checkbox" name="consent" checked={consent} onChange={(e) => { setConsent(e.target.checked); setInvalid(""); }} aria-invalid={invalid === "consent" || undefined} aria-describedby={invalid === "consent" ? "hpg-form-erro" : undefined} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))] shrink-0" />
          <span>Autorizo a HP Group a usar estes dados para responder ao meu pedido.</span>
        </label>
        {inline("consent")}
        </div>
      )}

      <label className="flex gap-3 items-start text-[14px] text-navy-700 cursor-pointer">
        <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))] shrink-0" />
        <span>Quero receber novidades e ofertas da HP por WhatsApp e e-mail. <span className="text-navy-400">(opcional)</span></span>
      </label>

      <p className="text-[13px] text-navy-400 leading-relaxed">
        Usamos os dados deste formulário para responder ao seu pedido e entrar em contato sobre o que você escolheu. Não pedimos informações de saúde aqui.
        Veja a <A to={appHref("/privacidade")} className="underline hover:text-navy-900">Política de Privacidade</A>.
      </p>

      {!(compact && invalid && invalid !== "package") && <p id="hpg-form-erro" role="alert" className="text-[14px] text-destructive empty:hidden">{error}</p>}

      {offer && <p className="text-[13px] text-navy-400 leading-relaxed" id="hpg-offer-note">{offer.note}</p>}

      <button type="submit" className="btn-primary w-full sm:w-auto disabled:opacity-60" disabled={state === "sending"} aria-describedby={offer ? "hpg-offer-note" : undefined}>
        {state === "sending" ? "Enviando…" : submitLabel}
        {state === "sending" ? <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <ArrowRight className="w-4 h-4" aria-hidden />}
      </button>
    </form>
  );
};

export default InterestForm;
