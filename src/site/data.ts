// Dados do site institucional HP Group: interesses, opções do formulário, evento e conteúdo administrável.
import { useQuery } from "@tanstack/react-query";
import { supabase, backendConfigured } from "@/lib/supabase";

export type Interest = "care" | "performance" | "academy_clinica" | "academy_gestao" | "parceria" | "academy" | "group";

export const INTERESTS: { id: Interest; label: string; brand: string }[] = [
  { id: "performance", label: "Performance esportiva", brand: "HP Performance" },
  { id: "care", label: "Atendimento domiciliar", brand: "HP Care" },
  { id: "academy_clinica", label: "Formação clínica", brand: "HP Academy" },
  { id: "academy_gestao", label: "Gestão e abertura de clínica", brand: "HP Academy" },
  { id: "parceria", label: "Parceria profissional", brand: "HP Group" },
];

/** Todas as opções que existem. "HP Academy" e "conhecer o grupo" só aparecem quando a campanha as escolhe (landing do evento). */
export const ALL_INTERESTS: typeof INTERESTS = [
  ...INTERESTS,
  { id: "academy", label: "HP Academy", brand: "HP Academy" },
  { id: "group", label: "Conhecer a HP Group", brand: "HP Group" },
];

/** Programa da HP Performance; vai nas respostas do envio, nunca com informação de saúde. */
export type Program = "reabilitacao" | "performance" | "recovery";

export const DETAIL_OPTIONS = {
  program: [["reabilitacao", "Reabilitação"], ["performance", "Performance"], ["recovery", "Recovery"]],
  care_for: [["mim", "Para mim"], ["outra_pessoa", "Para outra pessoa"]],
  modality: [["tenis", "Tênis"], ["beach_tennis", "Beach tennis"], ["corrida", "Corrida"], ["futebol", "Futebol"], ["musculacao", "Musculação"], ["lutas", "Lutas"], ["natacao", "Natação"], ["ciclismo", "Ciclismo"], ["outra", "Outra modalidade"]],
  academy_goal: [["atualizacao", "Atualização profissional"], ["especializar", "Aprofundar uma área de atuação"], ["abrir_clinica", "Abrir a própria clínica"], ["melhorar_gestao", "Melhorar a gestão de uma clínica"]],
  partnership_type: [["fisioterapeuta", "Sou fisioterapeuta"], ["academia_clube", "Academia ou clube"], ["centro_esportivo", "Centro esportivo"], ["empresa", "Empresa"], ["outra", "Outro tipo"]],
} satisfies Record<string, [string, string][]>;

export const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];

export type CaptureMode = "registration" | "interest" | "follow_up";
export const CAPTURE_LABEL: Record<CaptureMode, string> = {
  registration: "Inscrição no evento", interest: "Interesse durante o evento", follow_up: "Contato depois do evento",
};
/** Textos de partida por finalidade; o responsável edita cada um no Hub. */
export const MODE_DEFAULTS: Record<CaptureMode, { headline: string; cta_label: string; form_title: string; confirmation_title: string; confirmation_text: string }> = {
  registration: { headline: "Faça sua inscrição no evento da HP Performance.", cta_label: "Quero me inscrever", form_title: "Inscrição", confirmation_title: "Inscrição recebida", confirmation_text: "Recebemos seus dados. A equipe HP confirma sua inscrição pelo WhatsApp." },
  interest: { headline: "Você conheceu a HP Performance. Agora conheça tudo o que a HP pode fazer por você.", cta_label: "Quero conhecer a HP", form_title: "Conte o que interessa a você", confirmation_title: "Recebemos seu contato", confirmation_text: "A equipe HP vai falar com você pelo WhatsApp sobre o que você escolheu." },
  follow_up: { headline: "Foi bom estar com você. Vamos continuar a conversa?", cta_label: "Quero que a HP fale comigo", form_title: "Peça o contato", confirmation_title: "Pedido de contato recebido", confirmation_text: "A equipe HP vai falar com você pelo WhatsApp." },
};

export interface EventContent {
  headline?: string; context?: string; subtitle?: string; cta_label?: string; form_title?: string; performance_text?: string;
  image?: string; image_url?: string; confirmation_title?: string; confirmation_text?: string;
  /** Condição do evento (landing /go/heart). Sem desconto preenchido, nada de oferta aparece. */
  offer_sessions?: string; offer_discount?: string; offer_terms?: string; offer_product_id?: string; offer_audience?: string;
  /** Pagamento online (InfinitePay): conta e valor já com o desconto. Sem os dois, a equipe combina a contratação. */
  checkout_handle?: string; checkout_cents?: number;
  /** Preço da oferta em centavos: regular e desconto; o valor cobrado é a diferença. */
  offer_regular_cents?: number; offer_discount_cents?: number;
  care_text?: string; academy_text?: string; care_url?: string; performance_url?: string; academy_url?: string;
}
export interface EventSettings { interests?: Interest[]; require_email?: boolean; ask_city?: boolean; whatsapp_phone?: string; whatsapp_message?: string; tags?: string[]; owner_user_id?: string }
export interface PublicEvent {
  slug: string; name: string; capture_mode: CaptureMode; starts_on: string | null; ends_on: string | null; location: string | null; partner_name: string | null;
  content: EventContent; settings: EventSettings;
}
export type EventResult = { status: "not_found" } | { status: "closed"; campaign: { slug: string; name: string } } | { status: "published" | "preview"; campaign: PublicEvent };

export interface SiteItem { id: string; kind: "bio" | "testimonial" | "partner" | "press"; title: string; subtitle: string | null; body: string | null; url: string | null; image_url: string | null; sponsored: boolean; published_on: string | null }

/** Só itens publicados (depoimento: também autorizado). Sem itens, as seções de confiança não aparecem. */
export const useSiteContent = () => useQuery({
  queryKey: ["site-content"], enabled: backendConfigured, staleTime: 5 * 60_000,
  queryFn: async () => { const { data, error } = await supabase.rpc("site_public_content"); if (error) throw error; return (data ?? []) as SiteItem[]; },
});

export const dateRange = (a: string | null, b: string | null) => {
  const f = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
  if (!a) return null;
  return b && b !== a ? `${f(a)} a ${f(b)}` : f(a);
};
