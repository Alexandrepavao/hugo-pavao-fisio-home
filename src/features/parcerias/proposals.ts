// Propostas de parceria (HP Pages → Nova parceria). A página pública é a apresentação de parceria, no site de parceiros,
// com os dados daqui. Campo vazio = o padrão da HP que a apresentação já usa. Nada de custo interno da HP.
import { supabase } from "@/lib/supabase";

export const PARTNERS_URL = (import.meta.env.VITE_PARTNERS_URL as string | undefined) || "https://partners.hpfisioterapia.com.br";
export const proposalUrl = (slug: string) => `${PARTNERS_URL}/performance/parcerias/${slug}`;

const BUCKET = "partner-proposals";
export const imageUrl = (path: string) => supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;

export const slugify = (text: string) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/, "");

export interface ProposalData {
  draft?: boolean;
  location?: string;
  notes?: string;
  contact?: { label: string; url: string };
  premises?: { students?: number; conversionPct?: number; ticket?: number; equipmentInvestment?: number };
  terms?: { revenue?: { academySharePct: number } };
  proposal?: { contractMonths?: number; pilotDays?: number };
}

export interface Proposal {
  id: string; slug: string; name: string; data: ProposalData; published: boolean; updated_at: string;
  logo_path: string | null; facade_path: string | null; interior_path: string | null;
}

export const COLUMNS = "id, slug, name, data, published, updated_at, logo_path, facade_path, interior_path";

export const numberFields = [
  { key: "students", label: "Alunos da academia", hint: "padrão 300", max: 100000 },
  { key: "conversionPct", label: "Adesão dos alunos (%)", hint: "padrão 10", max: 100 },
  { key: "ticket", label: "Ticket médio por aluno (R$)", hint: "padrão 397", max: 100000 },
  { key: "equipmentInvestment", label: "Investimento em equipamentos (R$)", hint: "em branco: digitado na apresentação", max: 100000000 },
  { key: "share", label: "Participação da academia no faturamento (%)", hint: "padrão 15", max: 100 },
  { key: "contractMonths", label: "Prazo do contrato (meses)", hint: "padrão 24", max: 3650 },
  { key: "pilotDays", label: "Duração do piloto (dias)", hint: "padrão 90", max: 3650 },
] as const;

export type NumberKey = (typeof numberFields)[number]["key"];

export interface FormValues {
  name: string; location: string; notes: string; contactLabel: string; contactLink: string; confirmed: boolean;
  numbers: Record<NumberKey, string>;
}

export const emptyValues = (): FormValues => ({
  name: "", location: "", notes: "", contactLabel: "", contactLink: "", confirmed: false,
  numbers: Object.fromEntries(numberFields.map((f) => [f.key, ""])) as Record<NumberKey, string>,
});

export function valuesFrom(p: Proposal): FormValues {
  const d = p.data ?? {};
  const all: Partial<Record<NumberKey, number>> = { ...d.premises, ...d.proposal, share: d.terms?.revenue?.academySharePct };
  return {
    name: p.name, location: d.location ?? "", notes: d.notes ?? "", contactLabel: d.contact?.label ?? "", contactLink: d.contact?.url ?? "",
    confirmed: d.draft === false,
    numbers: Object.fromEntries(numberFields.map((f) => [f.key, all[f.key] === undefined ? "" : String(all[f.key]).replace(".", ",")])) as Record<NumberKey, string>,
  };
}

/** "11 99999-0000" vira link de WhatsApp; endereço sem protocolo ganha https. */
export function contactUrl(input: string): string {
  const text = input.trim();
  if (!text) return "";
  const digits = text.replace(/\D/g, "");
  if (/^[\d\s()+.-]+$/.test(text) && digits.length >= 10) return `https://wa.me/${digits.length <= 11 ? "55" : ""}${digits}`;
  return /^https:\/\//i.test(text) ? text : `https://${text.replace(/^http:\/\//i, "")}`;
}

/** Aceita 1.500, 12,5 e 397. Vazio = não informado. */
export function parseNumber(text: string): number | undefined {
  const clean = text.trim().replace(/^R\$\s*/, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!clean) return undefined;
  const value = Number(clean);
  return Number.isFinite(value) && value >= 0 ? value : NaN;
}

/** Monta o que vai para o banco. Devolve a mensagem do primeiro problema, se houver. */
export function toData(v: FormValues): { data: ProposalData } | { error: string } {
  if (v.name.trim().length < 2) return { error: "Informe o nome da empresa." };
  const n: Partial<Record<NumberKey, number>> = {};
  for (const f of numberFields) {
    const value = parseNumber(v.numbers[f.key]);
    if (value === undefined) continue;
    const whole = f.key === "contractMonths" || f.key === "pilotDays" || f.key === "students";
    if (Number.isNaN(value) || value > f.max || (whole && !Number.isInteger(value)) || ((f.key === "contractMonths" || f.key === "pilotDays") && value < 1)) return { error: `Confira o campo “${f.label}”.` };
    n[f.key] = value;
  }
  const data: ProposalData = { draft: !v.confirmed };
  if (v.location.trim()) data.location = v.location.trim();
  if (v.notes.trim()) data.notes = v.notes.trim();
  const url = contactUrl(v.contactLink);
  if (url) data.contact = { label: v.contactLabel.trim() || "Falar com a HP", url };
  else if (v.contactLabel.trim()) return { error: "Informe o link ou o WhatsApp do botão de contato." };
  const { students, conversionPct, ticket, equipmentInvestment, share, contractMonths, pilotDays } = n;
  const premises = Object.fromEntries(Object.entries({ students, conversionPct, ticket, equipmentInvestment }).filter(([, x]) => x !== undefined));
  if (Object.keys(premises).length) data.premises = premises;
  if (share !== undefined) data.terms = { revenue: { academySharePct: share } };
  const proposal = Object.fromEntries(Object.entries({ contractMonths, pilotDays }).filter(([, x]) => x !== undefined));
  if (Object.keys(proposal).length) data.proposal = proposal;
  return { data };
}

export const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export function imageProblem(file: File): string | null {
  if (!IMAGE_TYPES[file.type]) return "Envie a imagem em PNG, JPG ou WEBP.";
  if (file.size > 5 * 1024 * 1024) return "A imagem precisa ter até 5 MB.";
  return null;
}

export async function uploadImage(file: File): Promise<string> {
  const { data: org, error } = await supabase.from("organizations").select("id").limit(1).single();
  if (error) throw error;
  const path = `${org.id}/${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`;
  const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type });
  if (up.error) throw up.error;
  return path;
}
