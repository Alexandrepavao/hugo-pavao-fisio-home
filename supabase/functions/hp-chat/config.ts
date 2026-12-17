// Configuração do app HP Chat (WhatsApp Cloud API) lida SOMENTE das variáveis do ambiente de execução (Supabase → Edge Functions → Secrets).
// Nomes próprios (WHATSAPP_*): o HP Growth usa META_* e é outro app — os dois nunca compartilham credencial.
import { DEFAULT_META_VERSION, type Env } from "../marketing-ads/server-token.ts";

export interface ChatConfig { appId: string; appSecret: string; accessToken: string; wabaId: string; phoneNumberId: string; version: string; verifyToken: string; secrets: string[] }

const digits = (raw: string) => (/^\d{5,30}$/.test(raw.trim()) ? raw.trim() : "");
export const chatVersion = (env: Env) => { const raw = env("WHATSAPP_GRAPH_API_VERSION"); return /^v?\d+\.\d+$/.test(raw) ? `v${raw.replace(/^v/, "")}` : DEFAULT_META_VERSION; };

export function readChatConfig(env: Env): ChatConfig {
  const secrets = ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_APP_SECRET", "WHATSAPP_WEBHOOK_VERIFY_TOKEN", "SUPABASE_SERVICE_ROLE_KEY"].map(env).filter(Boolean);
  return { appId: digits(env("WHATSAPP_APP_ID")), appSecret: env("WHATSAPP_APP_SECRET"), accessToken: env("WHATSAPP_ACCESS_TOKEN"), wabaId: digits(env("WHATSAPP_BUSINESS_ACCOUNT_ID")),
    phoneNumberId: digits(env("WHATSAPP_PHONE_NUMBER_ID")), version: chatVersion(env), verifyToken: env("WHATSAPP_WEBHOOK_VERIFY_TOKEN"), secrets };
}

/** O que a tela pode mostrar: identificadores (não são segredos) e, para os segredos, apenas se estão preenchidos. */
export function publicChatConfig(env: Env) {
  const c = readChatConfig(env);
  const id = (name: string, value: string, required = true) => ({ name, secret: false, required, configured: !!value, value: value || null, invalid: !value && !!env(name) });
  const secret = (name: string) => ({ name, secret: true, required: true, configured: !!env(name), value: null, invalid: false });
  return [id("WHATSAPP_APP_ID", c.appId), secret("WHATSAPP_APP_SECRET"), secret("WHATSAPP_ACCESS_TOKEN"), id("WHATSAPP_BUSINESS_ACCOUNT_ID", c.wabaId), id("WHATSAPP_PHONE_NUMBER_ID", c.phoneNumberId, false),
    secret("WHATSAPP_WEBHOOK_VERIFY_TOKEN"), { name: "WHATSAPP_GRAPH_API_VERSION", secret: false, required: false, configured: true, value: c.version, invalid: false }];
}
