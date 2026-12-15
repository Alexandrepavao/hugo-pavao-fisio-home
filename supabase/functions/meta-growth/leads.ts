// Leitura de leads na Graph API (somente GET) e mapeamento dos campos do formulário para o CRM.
// Referência: developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving (leitura com token de Página e a permissão leads_retrieval).
import { ApiError, type HttpDeps } from "../marketing-ads/http.ts";
import { graph, pages, type MetaCfg } from "../marketing-ads/meta.ts";

export interface MetaCtx { http: HttpDeps; cfg: MetaCfg; token: string; pageId: string }
export interface RawLead { id: string; created_time?: string; ad_id?: string; ad_name?: string; adset_id?: string; adset_name?: string; campaign_id?: string; campaign_name?: string; form_id?: string;
  field_data?: { name?: string; values?: unknown[] }[]; platform?: string; is_organic?: boolean; custom_disclaimer_responses?: { checkbox_key?: string; is_checked?: unknown }[] }

/** Do mais completo ao mínimo: campos de anúncio/campanha podem exigir permissões extras; o banco completa pelo anúncio já sincronizado. */
export const LEAD_FIELD_SETS = [
  "id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,field_data,platform,is_organic,custom_disclaimer_responses",
  "id,created_time,ad_id,form_id,field_data,custom_disclaimer_responses",
  "id,created_time,field_data",
];
/** Erros em que vale pedir menos campos (parâmetro/campo recusado ou permissão do anúncio). */
const fieldError = (e: unknown) => e instanceof ApiError && ["http_400", "permission_denied"].includes(e.code);

async function withFieldSets<T>(run: (fields: string) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const fields of LEAD_FIELD_SETS) { try { return await run(fields); } catch (e) { if (!fieldError(e)) throw e; last = e; } }
  throw last;
}

/** Token da Página obtido com o token do app; fica só em memória durante a execução. */
export async function pageAccess(m: MetaCtx): Promise<{ name: string | null; token: string }> {
  const r = await graph(m.http, m.cfg, m.token, m.pageId, { fields: "name,access_token" });
  return { name: r.json.name ?? null, token: String(r.json.access_token ?? m.token) };
}

export const fetchLead = (m: MetaCtx, pageToken: string, leadgenId: string): Promise<RawLead> => {
  if (!/^\d{5,30}$/.test(leadgenId)) throw new ApiError("invalid_lead_id", "Identificador de lead inválido.");
  return withFieldSets(async (fields) => (await graph(m.http, m.cfg, pageToken, leadgenId, { fields })).json as RawLead);
};

export const listForms = async (m: MetaCtx, pageToken: string): Promise<{ id: string; name: string | null }[]> =>
  (await pages(m.http, m.cfg, pageToken, `${m.pageId}/leadgen_forms`, { fields: "id,name", limit: "100" })).rows.map((f) => ({ id: String(f.id), name: f.name ?? null }));

export async function formName(m: MetaCtx, pageToken: string, formId: string): Promise<string | null> {
  if (!/^\d{5,30}$/.test(formId)) return null;
  try { return (await graph(m.http, m.cfg, pageToken, formId, { fields: "name" })).json.name ?? null; } catch { return null; }
}

/** Leads de um formulário criados depois de `since` (segundos desde 1970), com paginação. */
export const formLeads = (m: MetaCtx, pageToken: string, formId: string, since: number): Promise<RawLead[]> =>
  withFieldSets(async (fields) => (await pages(m.http, m.cfg, pageToken, `${formId}/leads`, { fields, limit: "100", filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]) })).rows as RawLead[]);

// ---------------------------------------------------------------- mapeamento para o CRM
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const ALIASES = {
  full_name: ["full_name", "nome_completo", "nome", "name"], first_name: ["first_name", "primeiro_nome"], last_name: ["last_name", "sobrenome", "ultimo_nome"],
  email: ["email", "e_mail", "work_email"], phone: ["phone_number", "telefone", "celular", "whatsapp", "whatsapp_number", "numero_de_telefone", "work_phone_number", "phone"],
  city: ["city", "cidade"], state: ["state", "estado", "uf", "province"],
};
/** Documentos pessoais não são copiados para o histórico do CRM. */
const SENSITIVE = /(^|_)(cpf|rg|cnpj|documento|national_id|ssn|passaporte)(_|$)/;

export interface CrmLead { full_name: string | null; email: string | null; phone: string | null; city: string | null; state: string | null; answers: { label: string; value: string }[]; consents: { checkbox_key: string; is_checked: boolean }[];
  form_id: string | null; form_name: string | null; ad_id: string | null; ad_name: string | null; adset_id: string | null; adset_name: string | null; campaign_id: string | null; campaign_name: string | null; platform: string | null; is_organic: boolean | null; created_time: string | null }

export function mapLead(raw: RawLead, form: string | null): CrmLead {
  const fields = (raw.field_data ?? []).map((f) => ({ label: String(f.name ?? ""), key: norm(String(f.name ?? "")), value: (f.values ?? []).map((v) => String(v)).join(", ").trim() })).filter((f) => f.value);
  const used = new Set<number>();
  const take = (aliases: string[], accept: (v: string) => boolean = () => true) => {
    for (const a of aliases) { const i = fields.findIndex((f, n) => !used.has(n) && f.key === a && accept(f.value)); if (i >= 0) { used.add(i); return fields[i].value; } }
    return null;
  };
  let full = take(ALIASES.full_name);
  const first = take(ALIASES.first_name); const last = take(ALIASES.last_name);
  if (!full) full = [first, last].filter(Boolean).join(" ") || null;
  const email = take(ALIASES.email); const phone = take(ALIASES.phone); const city = take(ALIASES.city);
  const state = take(ALIASES.state, (v) => /^[A-Za-z]{2}$/.test(v));
  const answers = fields.filter((_, n) => !used.has(n)).map((f) => ({ label: f.label.slice(0, 120), value: SENSITIVE.test(f.key) ? "(não registrado: documento pessoal)" : f.value.slice(0, 300) })).slice(0, 30);
  const consents = (raw.custom_disclaimer_responses ?? []).filter((c) => c?.checkbox_key).map((c) => ({ checkbox_key: String(c.checkbox_key), is_checked: ["1", "true"].includes(String(c.is_checked).toLowerCase()) }));
  return { full_name: full, email, phone, city, state: state?.toUpperCase() ?? null, answers, consents,
    form_id: raw.form_id ?? null, form_name: form, ad_id: raw.ad_id ?? null, ad_name: raw.ad_name ?? null, adset_id: raw.adset_id ?? null, adset_name: raw.adset_name ?? null,
    campaign_id: raw.campaign_id ?? null, campaign_name: raw.campaign_name ?? null, platform: raw.platform ?? null, is_organic: raw.is_organic ?? null, created_time: raw.created_time ?? null };
}
