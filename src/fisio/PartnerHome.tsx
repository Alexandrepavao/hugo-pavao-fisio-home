import { Link } from "react-router-dom";
import { GraduationCap, Handshake, Share2 } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { greeting } from "./data";
import FisioHome from "./Home";

/** Início de quem entra no portal como PARCEIRO (fisioterapeuta parceiro da HP), sem papel de fisioterapeuta da casa: não há agenda própria,
 *  então em vez do painel de atendimentos mostramos o que ele tem aqui — Oportunidades, Indicações e Academy. Quem é fisioterapeuta mantém o painel de sempre. */
const PartnerHome = () => {
  useRegisterPageMeta({ title: `${greeting()}!`, description: "Seu espaço de parceiro da HP" });
  const items = [
    { to: "/academy/oportunidades", icon: Handshake, title: "Oportunidades", text: "Compre créditos e acesse contatos de pessoas que procuram fisioterapia." },
    { to: "/parceiro", icon: Share2, title: "Indicações", text: "Seu código de indicação, o andamento de cada indicação e o que já foi autorizado." },
    { to: "/aluno", icon: GraduationCap, title: "Academy", text: "Cursos e conteúdos para o seu desenvolvimento profissional." },
  ];
  return (
    <div className="fx-stack-lg" data-testid="partner-home">
      <section className="fx-hero" aria-label="Bem-vindo">
        <p className="fx-eyebrow">Parceiro HP</p>
        <h2>Bem-vindo ao portal</h2>
        <p>Pacientes, agenda e repasses aparecem aqui quando houver atendimentos vinculados a você.</p>
      </section>
      <ul className="grid gap-3 md:grid-cols-3" aria-label="Atalhos">
        {items.map((i) => <li key={i.to} className="list-none"><Link to={i.to} className="fx-pcard fx-surface fx-cardlink"><i.icon size={20} aria-hidden /><strong className="block mt-2">{i.title}</strong><span className="block text-sm text-muted-foreground mt-1">{i.text}</span></Link></li>)}
      </ul>
    </div>
  );
};

/** /fisio: fisioterapeuta vê o painel de atendimentos; parceiro (sem papel de fisioterapeuta) vê o início de parceiro. */
const HomeByRole = () => { const { hasRole } = useAuth(); return hasRole("physio") ? <FisioHome /> : <PartnerHome />; };
export default HomeByRole;
