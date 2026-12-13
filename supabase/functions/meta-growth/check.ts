// "Testar conexão": somente leituras na Graph API; cada item vira uma linha com mensagem segura (sem token, segredo ou dados pessoais).
import { ApiError, type HttpDeps } from "../marketing-ads/http.ts";
import { graph, type MetaCfg } from "../marketing-ads/meta.ts";
import { redact } from "../marketing-ads/redact.ts";
import type { GrowthConfig } from "./config.ts";
import { listForms, pageAccess, type MetaCtx } from "./leads.ts";

export type Status = "not_configured" | "connected" | "auth_error" | "warnings";
export interface Check { key: string; label: string; ok: boolean; message: string }
export interface CheckResult { status: Status; checks: Check[]; app_id: string | null; app_name: string | null; account_id: string | null; account_name: string | null; page_id: string | null; page_name: string | null;
  leads_ready: boolean; webhook_subscribed: boolean | null; account: { external_id: string; name: string | null; currency: string | null; timezone: string | null; status: string | null } | null }

const ACCOUNT_STATUS: Record<number, string> = { 1: "ACTIVE", 2: "DISABLED", 3: "UNSETTLED", 7: "PENDING_RISK_REVIEW", 8: "PENDING_SETTLEMENT", 9: "IN_GRACE_PERIOD", 100: "PENDING_CLOSURE", 101: "CLOSED" };
const TRANSIENT = new Set(["rate_limit", "provider_error", "network"]);
export const REQUIRED_PERMISSIONS = ["ads_read", "leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_metadata"];

export async function checkConnection(http: HttpDeps, c: GrowthConfig): Promise<CheckResult> {
  const out: CheckResult = { status: "not_configured", checks: [], app_id: c.appId || null, app_name: null, account_id: c.adAccountId || null, account_name: null, page_id: c.pageId || null, page_name: null, leads_ready: false, webhook_subscribed: null, account: null };
  const add = (key: string, label: string, ok: boolean, message: string) => out.checks.push({ key, label, ok, message: redact(message, c.secrets).slice(0, 240) });
  const missing = [["META_APP_ID", c.appId], ["META_APP_SECRET", c.appSecret], ["META_ACCESS_TOKEN", c.accessToken], ["META_AD_ACCOUNT_ID", c.adAccountId]].filter(([, v]) => !v).map(([n]) => n);
  if (missing.length) { add("config", "Configuração do servidor", false, `Faltam nos Secrets (ou estão em formato inválido): ${missing.join(", ")}.`); return out; }
  add("config", "Configuração do servidor", true, `Variáveis principais presentes · API ${c.version}.`);

  const cfg: MetaCfg = { appId: c.appId, appSecret: c.appSecret, version: c.version };
  const get = async (path: string, fields?: string, token = c.accessToken) => (await graph(http, cfg, token, path, fields ? { fields } : {})).json;
  const fail = (key: string, label: string, e: unknown) => { add(key, label, false, redact(e, c.secrets)); return e instanceof ApiError ? e.code : "internal"; };

  try { await get("me", "id"); add("token", "Token de acesso", true, "A Meta aceitou o token e o segredo do app."); }
  catch (e) { const code = fail("token", "Token de acesso", e); out.status = TRANSIENT.has(code) ? "warnings" : "auth_error"; return out; }

  try { const app = await get("app", "id,name"); out.app_name = app.name ?? null; const ok = String(app.id) === c.appId; add("app", "Aplicativo", ok, ok ? `App ${app.name ?? app.id}.` : "O token pertence a outro aplicativo; gere-o no app configurado em META_APP_ID."); }
  catch (e) { fail("app", "Aplicativo", e); }

  try {
    const perms: string[] = ((await get("me/permissions")).data ?? []).filter((p: any) => p.status === "granted").map((p: any) => String(p.permission));
    const miss = REQUIRED_PERMISSIONS.filter((p) => !perms.includes(p) && !(p === "ads_read" && perms.includes("ads_management")));
    add("permissions", "Permissões do token", miss.length === 0, miss.length ? `Não concedidas: ${miss.join(", ")}.` : `Concedidas.${perms.includes("ads_management") ? " O token também tem ads_management (permite escrita); o Hub só faz leitura." : ""}`);
  } catch (e) { fail("permissions", "Permissões do token", e); }

  try {
    const a = await get(c.adAccountId, "name,currency,timezone_name,account_status"); out.account_name = a.name ?? null;
    out.account = { external_id: c.adAccountId, name: a.name ?? null, currency: a.currency ?? null, timezone: a.timezone_name ?? null, status: ACCOUNT_STATUS[Number(a.account_status)] ?? null };
    add("ad_account", "Conta de anúncios", true, `${a.name ?? c.adAccountId} · ${a.currency ?? "moeda não informada"} · ${a.timezone_name ?? "fuso não informado"}.`);
  } catch (e) { fail("ad_account", "Conta de anúncios", e); }

  if (!c.pageId) add("page", "Página", false, "META_PAGE_ID não configurado: os leads não podem ser recebidos.");
  else {
    const meta: MetaCtx = { http, cfg, token: c.accessToken, pageId: c.pageId }; let pageToken: string | null = null;
    try { const p = await pageAccess(meta); pageToken = p.token; out.page_name = p.name; add("page", "Página", true, `${p.name ?? c.pageId}.`); }
    catch (e) { fail("page", "Página", e); }
    if (pageToken) {
      try { const forms = await listForms(meta, pageToken); out.leads_ready = true; add("leads", "Leitura de formulários de lead", true, `${forms.length} formulário(s) visível(is).`); }
      catch (e) { fail("leads", "Leitura de formulários de lead", e); }
      try {
        const apps: any[] = (await get(`${c.pageId}/subscribed_apps`, undefined, pageToken)).data ?? [];
        out.webhook_subscribed = apps.some((x) => String(x.id) === c.appId && (x.subscribed_fields ?? []).includes("leadgen"));
        add("subscription", "Assinatura do campo leadgen na Página", out.webhook_subscribed, out.webhook_subscribed ? "A Página envia os avisos de lead para o app." : "A Página ainda não está inscrita no campo leadgen para este app (ver docs/meta-growth.md).");
      } catch (e) { fail("subscription", "Assinatura do campo leadgen na Página", e); }
    }
  }
  add("verify_token", "Token de verificação do webhook", !!c.verifyToken, c.verifyToken ? "Configurado." : "META_WEBHOOK_VERIFY_TOKEN não configurado.");
  out.leads_ready = out.leads_ready && !!c.verifyToken;
  out.status = out.checks.every((x) => x.ok) ? "connected" : "warnings";
  return out;
}
