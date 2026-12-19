import { BarChart3, CalendarClock, Crosshair, CircleDollarSign, Contact, KanbanSquare, LayoutDashboard, ListChecks, MessageCircle, MessageSquareShare, Send, Settings, Target, Timer, Users, type LucideIcon } from "lucide-react";
import type { AppRole } from "@/auth/AuthProvider";

import type { FeatureKey } from "@/lib/release";
export interface CrmNavItem { to: string; label: string; icon: LucideIcon; end?: boolean; managerOnly?: boolean; roles?: AppRole[]; feature?: FeatureKey }
export interface CrmNavSection { label: string; items: CrmNavItem[] }

// O CRM é uma área própria dentro do Hub — sidebar exclusiva (ver CrmShell), navegação nunca mistura com
// Financeiro/Academy/outros apps (troca-se de app pelo seletor no cabeçalho, não por aqui).
export const CRM_NAV: CrmNavSection[] = [
  { label: "Principal", items: [
    { to: "/admin/crm", label: "Visão geral", icon: LayoutDashboard, end: true },
  ] },
  { label: "Comercial", items: [
    { to: "/admin/crm/leads", label: "Gestão de leads", icon: Users },
    { to: "/admin/crm/contatos", label: "Contatos", icon: Contact },
    { to: "/admin/crm/listas", label: "Listas", icon: ListChecks },
    { to: "/admin/crm/oportunidades", label: "Pipeline", icon: KanbanSquare },
    { to: "/admin/crm/tarefas", label: "Tarefas", icon: CalendarClock },
  ] },
  { label: "Metas", items: [
    { to: "/admin/crm/metas", label: "Minha meta", icon: Target, end: true },
    { to: "/admin/crm/metas/ritmo", label: "Ritmo do dia", icon: Timer },
    { to: "/admin/crm/metas/time", label: "Time", icon: Users, managerOnly: true },
  ] },
  { label: "Comunicação", items: [
    { to: "/admin/crm/conversas", label: "Conversas", icon: MessageCircle },
    { to: "/admin/crm/mensagens-agendadas", label: "Lembretes de envio", icon: CalendarClock, feature: "crm_scheduled_messages" },
    { to: "/admin/crm/disparo", label: "Disparo de mensagens", icon: Send, feature: "crm_broadcast" },
  ] },
  { label: "Relatórios", items: [
    { to: "/admin/crm/relatorios", label: "Relatórios", icon: BarChart3, end: true },
    { to: "/admin/crm/relatorios/desempenho", label: "Desempenho comercial", icon: Users },
    { to: "/admin/crm/inteligencia", label: "Inteligência comercial", icon: Crosshair, roles: ["manager", "ops_admin"] },
  ] },
  { label: "Administração", items: [
    { to: "/admin/crm/configuracoes", label: "Configurações do CRM", icon: Settings, managerOnly: true },
    { to: "/admin/crm/hp-chat", label: "HP Chat (WhatsApp)", icon: MessageSquareShare, roles: ["manager", "ops_admin"] },
    { to: "/admin/crm/custos", label: "Custos do HP Chat", icon: CircleDollarSign, roles: ["manager", "ops_admin"] },
  ] },
];

export const CRM_MANAGER_ROLES: AppRole[] = ["manager", "ops_admin", "unit_manager"];
