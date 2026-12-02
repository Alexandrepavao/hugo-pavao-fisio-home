import type { ReactNode } from "react";
import { BookOpen, ClipboardList, GraduationCap, Handshake, HeartPulse, LayoutDashboard } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import AppShell, { type ShellItem, type ShellLink } from "@/portal/AppShell";

/** Envia o título e a frase de apoio da página para o BANNER da casca (um único h1 por página). Fica dentro do AppShell, onde o contexto existe. */
const Meta = ({ title, subtitle }: { title: string; subtitle?: string }) => { useRegisterPageMeta({ title, description: subtitle }); return null; };

/** Layout da área do aluno/paciente/parceiro: a MESMA casca dos portais (cápsula lateral de vidro, cabeçalho translúcido e banner com o título da página).
 *  Os itens vêm dos papéis da pessoa; o que não cabe nas abas do celular fica no menu do usuário. A autorização continua nas rotas, no RLS e nas funções do banco. */
const PortalShell = ({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) => {
  const { hasRole } = useAuth();
  const isStaff = hasRole("manager", "ops_admin", "unit_manager", "sales", "finance", "physio", "teacher");
  const items: ShellItem[] = [
    { to: "/academy", label: "Academy", icon: GraduationCap },
    ...(hasRole("member") ? [{ to: "/paciente", label: "Meu acompanhamento", icon: HeartPulse }] : []),
    ...(hasRole("partner") ? [{ to: "/parceiro", label: "Parceiro", icon: Handshake }] : []),
    { to: "/pesquisas", label: "Pesquisas", icon: ClipboardList },
    { to: "/boas-vindas", label: "Tutorial", icon: BookOpen, mobile: false },
    ...(isStaff ? [{ to: "/admin", label: "Painel", icon: LayoutDashboard, mobile: false }] : []),
  ];
  const links: ShellLink[] = isStaff ? [{ to: "/admin", label: "Painel de gestão" }] : [];
  return (
    <AppShell brand="HP Group" items={items} links={links}>
      <Meta title={title} subtitle={subtitle} />
      {actions && <div className="mb-4 flex flex-wrap items-center justify-end gap-3">{actions}</div>}
      {children}
    </AppShell>
  );
};
export default PortalShell;
