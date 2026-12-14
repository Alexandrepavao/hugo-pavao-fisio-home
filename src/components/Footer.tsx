import { MessageCircle, Instagram, MapPin } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import Divider from "./Divider";
import QuizCta from "./QuizCta";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL, WHATSAPP_PACIENTES_DISPLAY, WHATSAPP_PROFISSIONAIS_DISPLAY } from "@/lib/contact";
import { CookiePreferencias } from "@/components/CookieNotice";
import { HpMark } from "@/site/parts";
import { buildJourneyHref, type Journey } from "@/lib/quiz";
import { utmFromLocation } from "@/features/pages/PageRenderer";

const menu = [
  { label: "O grupo", href: "/#grupo" },
  { label: "HP Care", href: "/care" },
  { label: "HP Performance", href: "/performance" },
  { label: "HP Academy", href: "/academy" },
  { label: "Perguntas frequentes", href: "/care#faq" },
  { label: "Seja parceiro", href: "/seja-parceiro" },
];

const Footer = ({ highlightJourney = "atendimento", showCta = true }: { highlightJourney?: Journey; showCta?: boolean }) => {
  const { pathname } = useLocation();
  return (
  <footer className="bg-card border-t border-border">
    {showCta && <div className="px-6 sm:px-8"><div className="container-hp pt-12">
      <QuizCta
        variant="banner"
        journey={highlightJourney}
        heading={highlightJourney === "atendimento" ? "Quer cuidar da sua dor com acompanhamento individualizado?" : "Quer ser um fisioterapeuta parceiro HP Group?"}
        description={highlightJourney === "atendimento" ? "Responda algumas perguntas rápidas e receba um retorno da nossa equipe." : "Conte sua experiência e área de atuação — aprovação e verificação seguem em processo separado."}
      />
    </div></div>}
    <div className="px-6 sm:px-8"><div className="container-hp py-16 grid lg:grid-cols-[1.2fr_1fr_1fr] gap-12">
      <div>
        <Link to="/" aria-label="HP Group — página inicial"><HpMark /></Link>
        <p className="text-[15px] text-navy-400 mt-6 max-w-sm">
          Atendimento domiciliar, acompanhamento esportivo e formação
          profissional em um ecossistema de cuidado e desenvolvimento.
        </p>
        <p className="flex items-start gap-2 text-[14px] text-navy-400 mt-6">
          <MapPin className="w-4 h-4 mt-1 text-accent shrink-0" strokeWidth={1.5} />
          Base em São Paulo (capital) e Grande ABC · rede de parceiros em outras regiões
        </p>
        <a
          href={INSTAGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 text-[14px] text-navy-400 hover:text-accent transition-colors mt-4"
        >
          <Instagram className="w-4 h-4" strokeWidth={1.5} />
          Instagram {INSTAGRAM_HANDLE}
        </a>
      </div>

      <div>
        <p className="text-[12px] uppercase tracking-[0.22em] text-navy-900">Contato</p>
        <Divider className="justify-start my-5 [&::before]:hidden" />

        <Link to={buildJourneyHref("atendimento", { from: pathname, utm: utmFromLocation() })} className="block group">
          <span className="text-[12px] uppercase tracking-[0.16em] text-accent">
            Pacientes / Agendamentos
          </span>
          <span className="flex items-center gap-2 text-navy-900 group-hover:text-accent transition-colors mt-1">
            <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
            {WHATSAPP_PACIENTES_DISPLAY}
          </span>
          <span className="block text-[12px] text-navy-400 mt-1">Cadastre-se e continue pelo WhatsApp</span>
        </Link>

        <Link to={buildJourneyHref("parceria", { from: pathname, utm: utmFromLocation() })} className="block group mt-6">
          <span className="text-[12px] uppercase tracking-[0.16em] text-accent">
            Fisioterapeutas / Trabalhe Conosco
          </span>
          <span className="flex items-center gap-2 text-navy-900 group-hover:text-accent transition-colors mt-1">
            <MessageCircle className="w-4 h-4" strokeWidth={1.5} />
            {WHATSAPP_PROFISSIONAIS_DISPLAY}
          </span>
          <span className="block text-[12px] text-navy-400 mt-1">Cadastre-se e continue pelo WhatsApp</span>
        </Link>
      </div>

      <div>
        <p className="text-[12px] uppercase tracking-[0.22em] text-navy-900">Navegação</p>
        <Divider className="justify-start my-5 [&::before]:hidden" />
        <ul className="space-y-3">
          {menu.map((m) => (
            <li key={m.href}>
              <Link to={m.href} className="text-[15px] text-navy-400 hover:text-accent transition-colors">
                {m.label}
              </Link>
            </li>
          ))}
          <li>
            <Link to="/trabalhe-conosco" className="text-[15px] text-accent hover:text-navy-900 transition-colors">
              Trabalhe Conosco
            </Link>
          </li>
        </ul>
      </div>
    </div></div>

    <div className="border-t border-border">
      <div className="px-6 sm:px-8"><div className="container-hp py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[13px] text-navy-400">
        <p>© {new Date().getFullYear()} HP Group · HP Fisioterapia · Todos os direitos reservados</p>
        <p className="flex flex-wrap justify-center gap-x-4 gap-y-1"><Link to="/privacidade" className="hover:text-navy-900">Política de Privacidade</Link><CookiePreferencias className="hover:text-navy-900" /></p>
        <p className="uppercase tracking-[0.2em] text-[11px]">
          Movimento · Funcionalidade · Qualidade de vida
        </p>
      </div></div>
    </div>
  </footer>
  );
};

export default Footer;
