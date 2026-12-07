import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, ArrowUpRight, Briefcase, Check, ChevronDown, Lock, LogIn, Menu, Stethoscope, X } from "lucide-react";
import hugo from "@/assets/ebook-capa-hp.jpg";
import { Arte, BASE, Capa, Continuar, Marca, Prateleira, useRolou } from "./parts";
import { CURSOS } from "./data";
import Estante from "./abertura/Estante";
import MarcaViva from "./abertura/MarcaViva";
import Mergulho from "./abertura/Mergulho";
import "./abertura/abertura.css";

const FAQ: [string, string][] = [
  ["Para quem é a Academy?", "Para fisioterapeutas parceiros da HP Group. Quem ainda não é parceiro pode demonstrar interesse; o pedido passa por análise."],
  ["Preciso ser parceiro?", "Sim. O formulário de interesse não concede matrícula nem aprova o vínculo automaticamente."],
  ["Qual a diferença entre Clínica e Gestão?", "A Clínica é voltada ao atendimento, em assinatura mensal. A Gestão prepara a operação do seu negócio, em pagamento único."],
  ["Posso contratar as duas?", "Sim. São produtos independentes."],
  ["O acompanhamento é obrigatório?", "Não. É uma mensalidade opcional, separada da formação de Gestão."],
  ["Uso a mesma conta HP?", "Sim: o mesmo e-mail e senha do Portal do Fisioterapeuta."],
  ["Quando o acesso é liberado?", "Depois do pagamento confirmado e validado, ou por liberação administrativa registrada."],
  ["Por quanto tempo tenho acesso?", "O prazo é o definido na oferta contratada. Não há acesso vitalício presumido."],
  ["Como funciona o cancelamento?", "Conforme a oferta. Cancelar a renovação mantém o período já pago."],
];

const Interesse = () => {
  const [enviado, setEnviado] = useState(false);
  const enviar = (e: FormEvent) => { e.preventDefault(); setEnviado(true); };
  if (enviado) return <div className="acx-form is-ok" role="status"><Check size={22} aria-hidden /><h3>Prévia: nada foi enviado</h3><p>Na versão final este formulário cria o interesse no CRM da HP (sem conceder matrícula).</p><button type="button" className="acx-btn" onClick={() => setEnviado(false)}>Voltar</button></div>;
  return (
    <form className="acx-form" onSubmit={enviar}>
      <h3>Solicitar informações</h3>
      <div className="acx-form-grid">
        <label>Nome<input required name="nome" autoComplete="name" /></label>
        <label>E-mail<input required type="email" name="email" autoComplete="email" /></label>
        <label>Telefone<input required name="telefone" inputMode="tel" autoComplete="tel" /></label>
        <label>Interesse<select name="interesse"><option>Academy Clínica</option><option>Academy Gestão</option><option>As duas</option></select></label>
        <label>Situação profissional<select name="situacao"><option>Fisioterapeuta autônomo</option><option>Contratado</option><option>Dono de clínica</option><option>Estudante</option></select></label>
        <label>Relação com a HP<select name="relacao"><option>Ainda não sou parceiro</option><option>Já sou parceiro</option><option>Já fui parceiro</option></select></label>
        <label>Sua clínica (para Gestão)<select name="clinica"><option>Pretendo abrir</option><option>Estou planejando</option><option>Já tenho clínica</option><option>Não se aplica</option></select></label>
      </div>
      <label className="acx-consent"><input type="checkbox" required />Autorizo a HP Group a entrar em contato sobre a Academy. Não informe dados de pacientes.</label>
      <button className="acx-btn is-primary" type="submit">Solicitar informações<ArrowRight size={16} aria-hidden /></button>
    </form>
  );
};

/** `imersiva`: marca viva + mergulho antes do destaque e estante no lugar das prateleiras. Com `false` é a versão anterior aprovada. */
export default function Landing({ imersiva = true }: { imersiva?: boolean }) {
  const reduzido = useReducedMotion(); const [menu, setMenu] = useState(false); const [faq, setFaq] = useState(0);
  const sem = new URLSearchParams(useLocation().search).get("sem") === "1";
  const abre = imersiva && !sem;   // quem volta do portal sem contratação vai direto ao aviso e às ofertas
  const sobe = { initial: { opacity: 0, y: reduzido ? 0 : 18 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: reduzido ? 0 : 0.5 } };
  const links = [["#clinica", "Formação clínica"], ["#gestao", "Gestão e minha clínica"], ["#como", "Como funciona"], ["#faq", "Perguntas frequentes"]];
  const rolou = useRolou(); const [secao, setSecao] = useState("");
  useEffect(() => {   // marca no cabeçalho a seção que está na tela
    const ids = ["clinica", "gestao", "como", "faq"];
    const f = () => { let atual = ""; for (const id of ids) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < window.innerHeight * 0.45) atual = `#${id}`; } setSecao(atual === "#gestao" ? "#clinica" : atual); };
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
        <Link to={`${BASE}/app`} className="acx-btn is-primary is-sm acx-entrar"><LogIn size={16} aria-hidden /><span>Entrar<em> na Academy</em></span></Link>
        <button type="button" className="acx-icon acx-lp-menu" onClick={() => setMenu((v) => !v)} aria-label="Menu" aria-expanded={menu}>{menu ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}</button>
      </header>
      <main id="conteudo">
        {sem && <div className="acx-semacesso" role="status"><Lock size={18} aria-hidden /><div><b>Sua conta está ativa, mas não há acesso contratado à Academy.</b><span>Você continua conectado ao Portal do Fisioterapeuta. Veja abaixo as ofertas (exemplo de parceiro sem contratação).</span></div><a href="#planos" className="acx-btn is-sm">Ver ofertas</a></div>}
        {abre && <><MarcaViva /><Mergulho /></>}
        <section className="acx-lp-hero" id="inicio">
          <div className="acx-lp-hero-foto" aria-hidden><img src={hugo} alt="" /></div>
          <motion.div className="acx-lp-hero-text" initial={{ opacity: 0, y: reduzido ? 0 : 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduzido ? 0 : 0.6 }}>
            <p className="acx-eyebrow">HP Group Academy · para fisioterapeutas parceiros</p>
            {abre ? <h2 className="acx-lp-h">Evolua no atendimento. Prepare-se para liderar sua própria clínica.</h2> : <h1>Evolua no atendimento. Prepare-se para liderar sua própria clínica.</h1>}
            <p>Formação clínica e empresarial para fisioterapeutas parceiros da HP Group, com aprendizado e ferramentas para aplicar na sua rotina.</p>
            <div className="acx-actions"><a href="#clinica" className="acx-btn is-primary">Conhecer a formação clínica</a><a href="#gestao" className="acx-btn">Conhecer a formação em gestão</a></div>
          </motion.div>
        </section>

        <motion.section className="acx-lp-sec" {...sobe}>
          <h2>Duas áreas de desenvolvimento</h2>
          <div className="acx-areas">
            <article id="clinica"><Stethoscope size={26} aria-hidden /><p className="acx-eyebrow">Academy Clínica · assinatura mensal</p><h3>Aperfeiçoamento técnico</h3><ul>{["Avaliação e raciocínio clínico", "Planejamento e acompanhamento do cuidado", "Atualização profissional e discussão de casos", "Ferramentas incluídas no plano"].map((x) => <li key={x}><Check size={15} aria-hidden />{x}</li>)}</ul></article>
            <article id="gestao"><Briefcase size={26} aria-hidden /><p className="acx-eyebrow">Academy Gestão · pagamento único</p><h3>Preparar a própria clínica</h3><ul>{["Planejamento e posicionamento", "Precificação e financeiro", "Captação e relacionamento", "Equipe, processos e indicadores"].map((x) => <li key={x}><Check size={15} aria-hidden />{x}</li>)}</ul><small>Acompanhamento mensal opcional, contratado à parte.</small></article>
          </div>
        </motion.section>

        {imersiva ? <motion.section className="abe-secao" aria-label="Formações" {...sobe}>
          <div className="acx-lp-sec"><h2>Formações <span className="acx-tag">exemplos da prévia</span></h2></div>
          <Estante />
        </motion.section> : (
        <motion.section className="acx-lp-sec" {...sobe}>
          <h2>Formações <span className="acx-tag">exemplos da prévia</span></h2>
          <Prateleira titulo="Clínica">{CURSOS.filter((c) => c.area === "clinica").map((c) => <Capa key={c.slug} curso={c} />)}</Prateleira>
          <Prateleira titulo="Gestão">{CURSOS.filter((c) => c.area === "gestao").map((c) => <Capa key={c.slug} curso={c} />)}</Prateleira>
        </motion.section>
        )}

        <motion.section className="acx-lp-sec" id="como" {...sobe}>
          <h2>Como funciona</h2>
          <ol className="acx-passos">{["Conheça a proposta", "Solicite participação ou entre como parceiro", "Escolha sua formação", "Contrate a oferta disponível", "Acesse aulas e ferramentas", "Aplique o aprendizado"].map((x, i) => <li key={x}><b>{String(i + 1).padStart(2, "0")}</b><span>{x}</span></li>)}</ol>
        </motion.section>

        <motion.section className="acx-lp-sec" {...sobe}>
          <h2>Por dentro do ambiente <span className="acx-tag">dados fictícios</span></h2>
          <div className="acx-demo"><div className="acx-demo-janela" aria-hidden><div className="acx-demo-barra"><i /><i /><i /></div><div className="acx-demo-banner"><Arte curso={CURSOS[0]} forma="banner" /><span>{CURSOS[0].titulo}</span></div></div>
            <div className="acx-demo-fone" aria-hidden><div className="acx-demo-banner"><Arte curso={CURSOS[4]} forma="banner" /><span>{CURSOS[4].titulo}</span></div><div className="acx-demo-minis">{CURSOS.slice(1, 4).map((c) => <Arte key={c.slug} curso={c} />)}</div></div></div>
          <Continuar cursos={[CURSOS[0], CURSOS[4]]} />
          <div className="acx-actions is-center"><Link to={`${BASE}/app`} className="acx-btn is-primary">Abrir a demonstração<ArrowRight size={16} aria-hidden /></Link><Link to={`${BASE}/app/minha-clinica`} className="acx-btn">Ver a jornada Minha clínica</Link></div>
        </motion.section>

        <motion.section className="acx-lp-sec" id="planos" {...sobe}>
          <h2>Planos</h2>
          <div className="acx-planos">
            {[["Academy Clínica", "Assinatura mensal", "Cursos clínicos e as ferramentas profissionais listadas na oferta."], ["Academy Gestão", "Pagamento único", "Formação em gestão pelo prazo de acesso definido na oferta."], ["Acompanhamento de Gestão", "Mensalidade opcional", "Atividades e orientações conforme o que a HP cadastrar."]].map(([n, f, d]) => <article key={n}><p className="acx-eyebrow">{f}</p><h3>{n}</h3><p>{d}</p><p className="acx-preco">Valor a definir pela HP</p><a href="#interesse" className="acx-btn">Solicitar informações</a></article>)}
          </div>
          <div id="interesse"><Interesse /></div>
        </motion.section>

        <motion.section className="acx-lp-sec is-faq" id="faq" {...sobe}>
          <h2>Perguntas frequentes</h2>
          {FAQ.map(([q, r], i) => <div key={q} className="acx-mod" data-open={faq === i}><button type="button" onClick={() => setFaq(faq === i ? -1 : i)} aria-expanded={faq === i}><span><b>{q}</b></span><ChevronDown size={18} aria-hidden /></button>{faq === i && <p>{r}</p>}</div>)}
        </motion.section>
      </main>
      <footer className="acx-foot"><Marca /><p>Contato oficial pelos canais do site HP Group.</p><nav><Link to="/">Site principal</Link><Link to="/privacidade">Privacidade</Link><Link to="/termos">Termos</Link><Link to={`${BASE}/app`}>Entrar na Academy</Link></nav></footer>
    </div>
  );
}
