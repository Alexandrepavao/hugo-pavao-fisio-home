// Configuração do app HP Growth lida SOMENTE das variáveis do ambiente de execução (Supabase → Edge Functions → Secrets).
import { metaSecrets, metaVersion, orgSlug, type Env } from "../marketing-ads/server-token.ts";

export interface GrowthConfig { appId: string; appSecret: string; accessToken: string; adAccountId: string; pageId: string; version: string; verifyToken: string; orgSlug: string; secrets: string[] }

/** Aceita o id da conta com ou sem o prefixo `act_` e devolve no formato exigido pela Marketing API. */
export const actId = (raw: string) => { const d = raw.trim().replace(/^act_/, ""); return /^\d{5,30}$/.test(d) ? `act_${d}` : ""; };
const digits = (raw: string) => (/^\d{5,30}$/.test(raw.trim()) ? raw.trim() : "");

export function readConfig(env: Env): GrowthConfig {
  return { appId: digits(env("META_APP_ID")), appSecret: env("META_APP_SECRET"), accessToken: env("META_ACCESS_TOKEN"), adAccountId: actId(env("META_AD_ACCOUNT_ID")), pageId: digits(env("META_PAGE_ID")),
    version: metaVersion(env), verifyToken: env("META_WEBHOOK_VERIFY_TOKEN"), orgSlug: orgSlug(env), secrets: metaSecrets(env) };
}

/** O que a tela pode mostrar: identificadores (não são segredos) e, para os segredos, apenas se estão preenchidos. */
export function publicConfig(env: Env) {
  const c = readConfig(env);
  const id = (name: string, value: string) => ({ name, secret: false, configured: !!value, value: value || null, invalid: !value && !!env(name) });
  const secret = (name: string) => ({ name, secret: true, configured: !!env(name), value: null, invalid: false });
  return [id("META_APP_ID", c.appId), secret("META_APP_SECRET"), secret("META_ACCESS_TOKEN"), id("META_AD_ACCOUNT_ID", c.adAccountId), id("META_PAGE_ID", c.pageId),
    { name: "META_GRAPH_API_VERSION", secret: false, configured: true, value: c.version, invalid: false }, secret("META_WEBHOOK_VERIFY_TOKEN")];
}
