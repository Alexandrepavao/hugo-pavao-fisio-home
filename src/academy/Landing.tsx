import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, ArrowUpRight, Briefcase, Check, ChevronDown, Lock, LogIn, Menu, Send, Stethoscope, X } from "lucide-react";
import hugo from "@/assets/ebook-capa-hp.jpg";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { CookiePreferencias } from "@/components/CookieNotice";
import { errText } from "@/lib/ui";
import { Marca, useRolou } from "./parts";
import { AREA_LABEL, TEMAS, usePortal, useVitrine, visualDe, type Visual, type Vitrine } from "./data";
import Estante, { type ItemEstante } from "./abertura/Estante";
import MarcaViva from "./abertura/MarcaViva";
import Mergulho, { type Cena } from "./abertura/Mergulho";
import "./academy.css";
import "./abertura/abertura.css";

const FAQ: [string, string][] = [
  ["Para quem é a Academy?", "Para fisioterapeutas parceiros da HP Group. Quem ainda não é parceiro pode demonstrar interesse; o pedido passa por análise."],
  ["Preciso ser parceiro?", "Sim. O formulário de interesse não concede matrícula nem aprova o vínculo automaticamente."],
  ["Qual a diferença entre Clínica e Gestão?", "A Clínica é voltada ao atendimento. A Gestão prepara a operação do seu negócio."],
  ["Posso contratar as duas?", "Sim. São produtos independentes."],
  ["O acompanhamento é obrigatório?", "Não. É opcional e separado da formação de Gestão."],
  ["Uso a mesma conta HP?", "Sim: o mesmo e-mail e senha do Portal do Fisioterapeuta."],
  ["Quando o acesso é liberado?", "Depois do pagamento confirmado e validado, ou por liberação administrativa registrada."],
  ["Por quanto tempo tenho acesso?", "O prazo é o definido na oferta contratada. Não há acesso vitalício presumido."],
  ["Como funciona o cancelamento?", "Conforme a oferta. Cancelar a renovação mantém o período já pago."],
];
const CONSENTIMENTO = "academy-v2";

const OPCOES = {
  interesse: [["clinica", "Academy Clínica"], ["gestao", "Academy Gestão"], ["ambas", "As duas"]],
  situacao: [["autonomo", "Fisioterapeuta autônomo"], ["contratado", "Contratado"], ["dono_clinica", "Dono de clínica"], ["estudante", "Estudante"]],
  relacao: [["nao_parceiro", "Ainda não sou parceiro"], ["parceiro", "Já sou parceiro"], ["ex_parceiro", "Já fui parceiro"]],
  clinica: [["pretendo", "Pretendo abrir"], ["planejando", "Estou planejando"], ["tenho", "Já tenho clínica"], ["nao_se_aplica", "Não se aplica"]],
};
const Escolha = ({ nome, rotulo, opcoes }: { nome: string; rotulo: string; opcoes: string[][] }) => (
  <label>{rotulo}<select name={nome}>{opcoes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
);

/** Formulário de captação: cartão claro e centralizado, para não se confundir com o texto da página. */
const Interesse = () => {
  const [estado, setEstado] = useState<"form" | "enviando" | "ok">("form"); const [erro, setErro] = useState("");
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); const v = (k: string) => String(f.get(k) ?? "");
    const utm = Object.fromEntries([...new URLSearchParams(window.location.search)].filter(([k]) => k.startsWith("utm_")).map(([k, x]) => [k, x.slice(0, 120)]));
    setEstado("enviando"); setErro("");
    const { error } = await supabase.rpc("academy_interest", {
      p_name: v("nome"), p_email: v("email"), p_phone: v("telefone"), p_interest: v("interesse"), p_professional: v("situacao"), p_relation: v("relacao"), p_clinic: v("clinica"),
      p_consent_version: CONSENTIMENTO, p_origin_path: window.location.pathname, p_referrer: document.referrer || null, p_utm: utm, p_honeypot: v("site"),
    });
    if (error) { setErro(errText(error)); setEstado("form"); } else setEstado("ok");
  };
  const topo = (<div className="acx-form-topo">
    <span aria-hidden><Send size={22} /></span>
    <p className="acx-eyebrow">Formulário de interesse</p>
    <h2>Quero fazer parte da Academy</h2>
    <p>Preencha seus dados e a equipe da HP Group entra em contato.</p>
  </div>);
  if (estado === "ok") return <div className="acx-form is-ok">{topo}<div className="acx-form-corpo" role="status"><Check size={30} aria-hidden /><h3>Pedido recebido</h3><p>A HP Group vai entrar em contato. Este pedido não cria matrícula nem aprova o vínculo de parceiro.</p></div></div>;
  return (
    <form className="acx-form" onSubmit={enviar} aria-label="Formulário de interesse na Academy">
      {topo}
      <div className="acx-form-corpo">
        <fieldset><legend>Seus dados</legend><div className="acx-form-grid">
          <label className="is-larga">Nome completo<input required minLength={2} maxLength={160} name="nome" autoComplete="name" placeholder="Como podemos chamar você" /></label>
          <label>E-mail<input required type="email" maxLength={200} name="email" autoComplete="email" placeholder="voce@exemplo.com" /></label>
          <label>Telefone (WhatsApp)<input required name="telefone" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="(11) 90000-0000" /></label>
        </div></fieldset>
        <fieldset><legend>Seu perfil</legend><div className="acx-form-grid">
          <Escolha nome="interesse" rotulo="Interesse" opcoes={OPCOES.interesse} />
          <Escolha nome="situacao" rotulo="Situação profissional" opcoes={OPCOES.situacao} />
          <Escolha nome="relacao" rotulo="Relação com a HP" opcoes={OPCOES.relacao} />
          <Escolha nome="clinica" rotulo="Sua clínica (para Gestão)" opcoes={OPCOES.clinica} />
        </div></fieldset>
        <input type="text" name="site" tabIndex={-1} autoComplete="off" aria-hidden className="acx-isca" />
        <label className="acx-consent"><input type="checkbox" required /><span>Autorizo a HP Group a entrar em contato sobre a Academy e li a <a href="/academy/privacidade" target="_blank" rel="noopener">Política de Privacidade</a> e os <a href="/academy/termos" target="_blank" rel="noopener">Termos de Uso</a>. Não informe dados de pacientes.</span></label>
        {erro && <p role="alert" className="acx-erro">{erro}</p>}
        <button className="acx-enviar" type="submit" disabled={estado === "enviando"}>{estado === "enviando" ? "Enviando…" : "Enviar meus dados"}<ArrowRight size={18} aria-hidden /></button>
        <p className="acx-form-pe"><Lock size={13} aria-hidden />Enviar não gera cobrança nem matrícula.</p>
      </div>
    </form>
  );
};

/** O mergulho e a estante mostram cursos publicados e marcados para a página; sem eles, mostram a proposta (os produtos e os temas), nunca cursos inventados. */
const cenasDe = (cursos: Vitrine[]): Cena[] => cursos.length
  ? cursos.slice(0, 3).map((c) => ({ v: visualDe(c), eyebrow: AREA_LABEL[c.area], titulo: c.title, chamada: c.tagline ?? "", fichaTitulo: "Nesta formação",
      ficha: [["Área", c.area === "clinica" ? "Clínica" : "Gestão"], ["Módulos", String(c.modules)], ["Aulas", String(c.lessons)], ...(c.instructor ? [["Com", c.instructor] as [string, string]] : [])], acao: { to: `/aluno/formacao/${c.slug}`, label: "Ver formação" } }))
  : [
    { v: { ...TEMAS[0], titulo: "Aperfeiçoamento técnico" }, eyebrow: "Academy Clínica", titulo: "Aperfeiçoamento técnico", chamada: "Raciocínio clínico, planejamento do cuidado e discussão de casos.", fichaTitulo: "Academy Clínica", ficha: [["Área", "Clínica"], ["Para", "Parceiros HP"], ["Acesso", "Pela oferta"]], acao: { to: "#interesse", label: "Solicitar informações" } },
    { v: { ...TEMAS[4], titulo: "Preparar a própria clínica" }, eyebrow: "Academy Gestão", titulo: "Preparar a própria clínica", chamada: "Planejamento, preço, captação e processos para o seu negócio.", fichaTitulo: "Academy Gestão", ficha: [["Área", "Gestão"], ["Para", "Parceiros HP"], ["Acesso", "Pela oferta"]], acao: { to: "#interesse", label: "Solicitar informações" } },
    { v: { ...TEMAS[5], titulo: "Acompanhamento de Gestão" }, eyebrow: "Opcional", titulo: "Acompanhamento de Gestão", chamada: "Atividades e orientações para aplicar a formação no seu negócio.", fichaTitulo: "Acompanhamento", ficha: [["Área", "Gestão"], ["Contratação", "À parte"]], acao: { to: "#interesse", label: "Solicitar informações" } },
  ];

export default function Landing() {
  const reduzido = useReducedMotion(); const [menu, setMenu] = useState(false); const [faq, setFaq] = useState(0);
  const sem = new URLSearchParams(useLocation().search).get("sem") === "1";   // quem volta do portal sem contratação vai direto ao aviso e às ofertas
  const vitrine = useVitrine(); const cursos = vitrine.data ?? [];
  const { user } = useAuth(); const portal = usePortal();   // quem está conectado sempre tem como voltar ao próprio portal
  const itens: ItemEstante[] = cursos.length
    ? cursos.map((c) => ({ ...visualDe(c), to: `/aluno/formacao/${c.slug}` }))
    : TEMAS.map((t: Visual) => ({ ...t, to: "#interesse" }));
  const sobe = { initial: { opacity: 0, y: reduzido ? 0 : 18 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: reduzido ? 0 : 0.5 } };
  const links = [["#clinica", "Formação clínica"], ["#gestao", "Gestão e minha clínica"], ["#faq", "Perguntas frequentes"]];
  const rolou = useRolou(); const [secao, setSecao] = useState("");
  useEffect(() => { const antes = document.title; document.title = "HP Group Academy · formação para fisioterapeutas parceiros"; return () => { document.title = antes; }; }, []);
  useEffect(() => {   // marca no cabeçalho a seção que está na tela
    const f = () => { let atual = ""; for (const id of ["clinica", "gestao", "faq"]) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < window.innerHeight * 0.45) atual = `#${id}`; } setSecao(atual === "#gestao" ? "#clinica" : atual); };
    f(); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f);
  }, []);
  return (
    <div className="acx acx-lp">
      <a href="#conteudo" className="acx-skip">Ir para o conteúdo</a>
      <header className="acx-lp-top" data-solid={rolou || menu}>
        <a href="#conteudo" className="acx-brand-link" aria-label="HP Group Academy: início da página"><Marca /></a>
        <nav className={menu ? "is-open" : ""} aria-label="Seções">
          {links.map(([h, l]) => <a key={h} href={h} aria-current={secao === h ? "true" : undefined} onClick={() => setMenu(false)}>{l}</a>)}
          <Link to="/" className="acx-site">Site HP<ArrowUpRight size={14} aria-hidden /></Link>
        </nav>
        <Link to="/aluno" className="acx-btn is-primary is-sm acx-entrar"><LogIn size={16} aria-hidden /><span>Entrar<em> na Academy</em></span></Link>
        <button type="button" className="acx-icon acx-lp-menu" onClick={() => setMenu((v) => !v)} aria-label="Menu" aria-expanded={menu}>{menu ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}</button>
      </header>
      <main id="conteudo">
        {sem && <div className="acx-semacesso" role="status"><Lock size={18} aria-hidden /><div><b>Sua conta está ativa, mas não há acesso contratado à Academy.</b><span>Você continua conectado. Veja abaixo as formações e solicite informações.</span></div><a href="#planos" className="acx-btn is-sm">Ver ofertas</a>{user && <Link to={portal} className="acx-btn is-sm">Voltar ao Portal HP</Link>}</div>}
        {!sem && <><MarcaViva /><Mergulho cenas={cenasDe(cursos)} fileira={itens} /></>}
        <section className="acx-lp-hero" id="inicio">
          <div className="acx-lp-hero-foto" aria-hidden><img src={hugo} alt="" /></div>
          <motion.div className="acx-lp-hero-text" initial={{ opacity: 0, y: reduzido ? 0 : 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduzido ? 0 : 0.6 }}>
            <p className="acx-eyebrow">HP Group Academy · para fisioterapeutas parceiros</p>
            {sem ? <h1>Evolua no atendimento. Prepare-se para liderar sua própria clínica.</h1> : <h2 className="acx-lp-h">Evolua no atendimento. Prepare-se para liderar sua própria clínica.</h2>}
            <p>Formação clínica e empresarial para fisioterapeutas parceiros da HP Group, com aprendizado e ferramentas para aplicar na sua rotina.</p>
            <div className="acx-actions"><a href="#clinica" className="acx-btn is-primary">Conhecer a formação clínica</a><a href="#gestao" className="acx-btn">Conhecer a formação em gestão</a></div>
          </motion.div>
        </section>

        <motion.section className="acx-lp-sec" {...sobe}>
          <h2>Duas áreas de desenvolvimento</h2>
          <div className="acx-areas">
            <article id="clinica"><Stethoscope size={26} aria-hidden /><p className="acx-eyebrow">Academy Clínica</p><h3>Aperfeiçoamento técnico</h3><ul>{["Avaliação e raciocínio clínico", "Planejamento e acompanhamento do cuidado", "Atualização profissional e discussão de casos", "Ferramentas incluídas no plano"].map((x) => <li key={x}><Check size={15} aria-hidden />{x}</li>)}</ul></article>
            <article id="gestao"><Briefcase size={26} aria-hidden /><p className="acx-eyebrow">Academy Gestão</p><h3>Preparar a própria clínica</h3><ul>{["Planejamento e posicionamento", "Precificação e financeiro", "Captação e relacionamento", "Equipe, processos e indicadores"].map((x) => <li key={x}><Check size={15} aria-hidden />{x}</li>)}</ul><small>Acompanhamento opcional, contratado à parte.</small></article>
          </div>
        </motion.section>

        <motion.section className="abe-secao" aria-label={cursos.length ? "Formações" : "Temas das formações"} {...sobe}>
          <div className="acx-lp-sec"><h2>{cursos.length ? "Formações" : "O que você vai encontrar"}</h2></div>
          <Estante itens={itens} convite={cursos.length ? "Arraste a estante e escolha uma formação" : "Arraste a estante para ver os temas"} />
        </motion.section>

        <motion.section className="acx-lp-sec" id="planos" {...sobe}>
          <h2>Planos</h2>
          <div className="acx-planos">
            {[["Academy Clínica", "Cursos clínicos e as ferramentas profissionais listadas na oferta."], ["Academy Gestão", "Formação em gestão pelo prazo de acesso definido na oferta."], ["Acompanhamento de Gestão", "Opcional. Atividades e orientações conforme a oferta."]].map(([n, d]) => <article key={n}><h3>{n}</h3><p>{d}</p><p className="acx-preco">Consulte as condições</p><a href="#interesse" className="acx-btn">Solicitar informações</a></article>)}
          </div>
        </motion.section>

        <section className="acx-captacao" id="interesse"><Interesse /></section>

        <motion.section className="acx-lp-sec is-faq" id="faq" {...sobe}>
          <h2>Perguntas frequentes</h2>
          {FAQ.map(([q, r], i) => <div key={q} className="acx-mod" data-open={faq === i}><button type="button" onClick={() => setFaq(faq === i ? -1 : i)} aria-expanded={faq === i}><span><b>{q}</b></span><ChevronDown size={18} aria-hidden /></button>{faq === i && <p>{r}</p>}</div>)}
        </motion.section>
      </main>
      <footer className="acx-foot"><Marca /><p>Contato oficial pelos canais do site HP Group.</p><nav>{user && <Link to={portal}>Voltar ao Portal HP</Link>}<Link to="/">Site principal</Link><Link to="/aluno">Entrar na Academy</Link><Link to="/academy/privacidade">Política de Privacidade</Link><Link to="/academy/termos">Termos de Uso</Link><CookiePreferencias /></nav></footer>
    </div>
  );
}
