/** Políticas de privacidade (site e Academy) e termos de uso da Academy. Os textos descrevem o que o sistema faz hoje:
 *  mudou a coleta (formulário, conta, medição) ou o fornecedor, atualize aqui e a data. */
import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { TELEFONE_DISPLAY, INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/contact";
import logo from "@/assets/hp-logo.png";
import { CookiePreferencias } from "@/components/CookieNotice";
import { Marca } from "./parts";
import "./academy.css";

const ATUALIZADO = "7 de dezembro de 2026";
type Secao = [string, ReactNode];

const CANAL = <>WhatsApp {TELEFONE_DISPLAY} ou Instagram <a className="acx-link" href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">{INSTAGRAM_HANDLE}</a></>;

const PRIVACIDADE: Secao[] = [
  ["Quem cuida dos seus dados", <p>A HP Group (HP Fisioterapia) é a responsável pelos dados tratados na HP Group Academy. Para falar sobre privacidade, use {CANAL}.</p>],
  ["O que coletamos", <>
    <p><b>No formulário de interesse:</b> nome, e-mail, telefone, área de interesse, situação profissional, relação com a HP, situação da sua clínica, a página e o endereço de onde você veio, parâmetros de campanha (UTM), a versão da autorização marcada e um código derivado do endereço IP, usado para evitar envios automáticos.</p>
    <p><b>Na área do aluno:</b> os dados da sua conta HP, os produtos contratados, o progresso nas aulas (inclusive o ponto do vídeo), tarefas marcadas, avaliações, certificados e o que você publicar na comunidade do curso.</p>
    <p><b>Na navegação, só se você aceitar os cookies:</b> estatísticas de acesso pelo Google Analytics e o identificador do anúncio em que você clicou.</p>
    <p>A Academy não pede dados de pacientes. Não os informe no formulário nem na comunidade.</p>
  </>],
  ["Para que usamos e com qual base legal", <ul>
    <li>Entrar em contato sobre a Academy: com a sua autorização, que pode ser retirada a qualquer momento.</li>
    <li>Entregar o curso contratado, controlar o acesso e emitir certificado: para cumprir o contrato.</li>
    <li>Registros de pagamento e fiscais: para cumprir obrigação legal.</li>
    <li>Estatísticas de acesso e identificação de campanha: com a sua autorização no aviso de cookies.</li>
    <li>Segurança, prevenção de abuso e melhoria do serviço: interesse legítimo.</li>
  </ul>],
  ["Com quem compartilhamos", <p>Não vendemos dados. Usamos fornecedores para o serviço funcionar: Supabase (banco de dados, login e arquivos), Netlify (hospedagem) e Google (estatísticas de acesso e fontes de texto). Eles podem processar dados fora do Brasil. Também compartilhamos quando a lei ou uma ordem de autoridade exigir.</p>],
  ["Cookies e armazenamento no navegador", <p>Guardamos no navegador o necessário para manter você conectado, suas preferências e a sua resposta sobre cookies. O Google Analytics só é ligado se você aceitar, e você pode mudar a escolha quando quiser em <CookiePreferencias className="acx-link" />. Sem o armazenamento de login, a área do aluno não funciona.</p>],
  ["Por quanto tempo guardamos", <p>Pedidos de informação ficam guardados enquanto houver contato em andamento ou até você pedir a exclusão. Dados da conta e do curso ficam enquanto a conta existir. Registros que a lei manda manter seguem o prazo legal, mesmo após um pedido de exclusão.</p>],
  ["Seus direitos", <p>Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir confirmação e acesso aos seus dados, correção, anonimização, bloqueio ou exclusão, portabilidade, informação sobre compartilhamento e retirar a autorização dada. Peça por {CANAL}. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>],
  ["Mudanças", <p>Se esta política mudar, a nova versão aparece nesta página com a data atualizada.</p>],
];

/** Política própria do site principal e dos dois questionários (pacientes e fisioterapeutas). */
const SITE: Secao[] = [
  ["Quem cuida dos seus dados", <p>A HP Fisioterapia (HP Group) é a responsável pelos dados tratados no site e nos questionários. Para falar sobre privacidade, use {CANAL}.</p>],
  ["O que coletamos", <>
    <p><b>Nos dois:</b> nome completo, e-mail, WhatsApp, cidade, estado e, nas capitais, bairro e zona; a página e o endereço de onde você veio, parâmetros de campanha e um código derivado do endereço IP, usado para evitar envios automáticos.</p>
    <p><b>Avaliação para pacientes:</b> intensidade da dor ou do desconforto, o quanto isso pesa na sua qualidade de vida, a atividade que quer retomar, o interesse em acompanhamento e o investimento que considera.</p>
    <p><b>Parceria para fisioterapeutas:</b> momento profissional, situação do registro, número do CREFITO, área e modelo de atendimento, objetivos, interesses de desenvolvimento e o resumo de experiência que você escrever.</p>
    <p><b>Nos formulários das páginas de campanha:</b> os campos que a própria página mostrar.</p>
    <p><b>No cadastro de paciente ou de fisioterapeuta</b> (feito por link enviado pela equipe): os dados e as autorizações aparecem na própria tela de cadastro.</p>
    <p>Nos questionários, as respostas são gravadas à medida que você avança. Se parar no meio, o que já foi preenchido fica registrado e a equipe pode entrar em contato.</p>
  </>],
  ["Dados de saúde", <p>As perguntas sobre dor e qualidade de vida são dado de saúde. Só aparecem depois da sua autorização específica, ficam visíveis apenas para a equipe autorizada e servem para entender a sua situação antes do contato. Não substituem uma avaliação clínica.</p>],
  ["Para que usamos e com qual base legal", <ul>
    <li>Entender sua necessidade ou perfil e entrar em contato: com a sua autorização.</li>
    <li>Tratar as respostas de saúde: com o seu consentimento específico.</li>
    <li>Enviar novidades e promoções: só se você marcar essa opção.</li>
    <li>Estatísticas de acesso e identificação de campanha: com a sua autorização no aviso de cookies.</li>
    <li>Segurança e prevenção de abuso: interesse legítimo.</li>
  </ul>],
  ["WhatsApp", <p>No fim do questionário o site pode abrir o WhatsApp com uma mensagem pronta com as suas respostas. Ela só é enviada se você enviar, e a partir daí valem também as regras do WhatsApp.</p>],
  ["Com quem compartilhamos", <p>Não vendemos dados. Usamos fornecedores para o serviço funcionar: Supabase (banco de dados), Netlify (hospedagem) e Google (estatísticas de acesso, quando aceitas, e fontes de texto). Eles podem processar dados fora do Brasil. Também compartilhamos quando a lei ou uma ordem de autoridade exigir.</p>],
  ["Cookies", <p>Guardamos no navegador suas preferências e a sua resposta sobre cookies. O Google Analytics só é ligado se você aceitar, e você pode mudar a escolha quando quiser em <CookiePreferencias className="acx-link" />. Páginas com vídeo incorporado podem receber cookies do serviço que hospeda o vídeo.</p>],
  ["Por quanto tempo guardamos", <p>Os dados dos questionários ficam guardados enquanto houver contato em andamento ou até você pedir a exclusão. Se você virar paciente ou parceiro, os registros do atendimento e do vínculo seguem os consentimentos apresentados nesses momentos e os prazos legais.</p>],
  ["Seus direitos", <p>Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir confirmação e acesso aos seus dados, correção, anonimização, bloqueio ou exclusão, portabilidade, informação sobre compartilhamento e retirar a autorização dada. Peça por {CANAL}. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>],
  ["Academy", <p>A HP Group Academy tem a própria <Link className="acx-link" to="/academy/privacidade">Política de Privacidade</Link>.</p>],
];

const TERMOS: Secao[] = [
  ["O que é a Academy", <p>A HP Group Academy oferece formação clínica e em gestão para fisioterapeutas parceiros da HP Group. Ao usar a página ou a área do aluno, você concorda com estes termos e com a <Link className="acx-link" to="/academy/privacidade">Política de Privacidade</Link>.</p>],
  ["Quem pode participar", <p>Fisioterapeutas parceiros da HP Group. Enviar o formulário de interesse não cria matrícula, não aprova o vínculo de parceiro e não gera cobrança.</p>],
  ["Conta e acesso", <p>O login é o mesmo do Portal HP. A conta é pessoal: não empreste a senha nem compartilhe o acesso. O acesso depende do produto contratado e vale pelo prazo definido na oferta; não há acesso vitalício presumido. Uso indevido ou falta de pagamento podem suspender o acesso.</p>],
  ["Pagamento, cancelamento e arrependimento", <p>Preço, forma de pagamento, prazo e condições de cancelamento são os da oferta apresentada antes da contratação. Cancelar a renovação mantém o período já pago. Em compras feitas à distância, vale o direito de arrependimento de 7 dias previsto no artigo 49 do Código de Defesa do Consumidor.</p>],
  ["Conteúdo e direitos autorais", <p>Aulas, materiais e marcas pertencem à HP Group ou a quem os licenciou. É permitido estudar e usar na sua rotina profissional; não é permitido copiar, gravar, revender, publicar ou distribuir o conteúdo sem autorização por escrito.</p>],
  ["Responsabilidade profissional", <p>O conteúdo é educativo e não substitui a avaliação de cada paciente, o seu julgamento profissional nem as normas do seu conselho. O certificado comprova a conclusão do curso; não é título de especialista nem registro profissional. Concluir a formação de gestão não garante abertura, regularização ou resultado de uma clínica.</p>],
  ["Comunidade", <p>Trate os colegas com respeito e não publique dados de pacientes, conteúdo ofensivo, ilegal ou propaganda. Publicações que descumpram estes termos podem ser removidas.</p>],
  ["Disponibilidade e mudanças", <p>Podemos atualizar conteúdos, corrigir falhas e interromper o serviço para manutenção. Mudanças nestes termos aparecem nesta página com a data atualizada e não reduzem o que já foi contratado.</p>],
  ["Lei e contato", <p>Aplica-se a lei brasileira, respeitado o foro do domicílio do consumidor. Dúvidas: {CANAL}.</p>],
];

export default function Legal({ doc }: { doc: "privacidade" | "termos" | "site" }) {
  const site = doc === "site";
  const titulo = doc === "termos" ? "Termos de Uso" : "Política de Privacidade";
  const marca = site ? "HP Fisioterapia" : "HP Group Academy"; const volta = site ? "/" : "/academy";
  useEffect(() => { const antes = document.title; document.title = `${titulo} · ${marca}`; window.scrollTo(0, 0); return () => { document.title = antes; }; }, [titulo, marca]);
  return (
    <div className="acx acx-legal">
      <header><Link to={volta} aria-label={`${marca}: voltar`}>{site ? <img src={logo} alt="HP Fisioterapia" className="acx-legal-logo" /> : <Marca />}</Link><Link to={volta} className="acx-btn is-sm"><ArrowLeft size={15} aria-hidden />{site ? "Voltar ao site" : "Voltar à Academy"}</Link></header>
      <main>
        <p className="acx-eyebrow">{marca}</p>
        <h1>{titulo}</h1>
        <p className="acx-meta">Atualizado em {ATUALIZADO}</p>
        {(site ? SITE : doc === "privacidade" ? PRIVACIDADE : TERMOS).map(([t, corpo], i) => <section key={t}><span aria-hidden>{String(i + 1).padStart(2, "0")}</span><div><h2>{t}</h2>{corpo}</div></section>)}
        {!site && <p className="acx-nota">{doc === "privacidade" ? <Link className="acx-link" to="/academy/termos">Ver os Termos de Uso</Link> : <Link className="acx-link" to="/academy/privacidade">Ver a Política de Privacidade</Link>}</p>}
      </main>
    </div>
  );
}
