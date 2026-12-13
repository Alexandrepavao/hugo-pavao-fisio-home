// Credenciais da Meta configuradas nos Secrets (modo "token do servidor"). O token nunca é gravado no banco nem devolvido ao navegador.
import { ApiError } from "./http.ts";

export type Env = (name: string) => string;
export const DEFAULT_META_VERSION = "v26.0";
export const DEFAULT_ORG_SLUG = "hp-group";

/** META_GRAPH_API_VERSION (nome pedido para o app HP Growth), com MKT_META_API_VERSION como nome anterior do projeto. */
export function metaVersion(env: Env): string {
  const raw = env("META_GRAPH_API_VERSION") || env("MKT_META_API_VERSION");
  return /^v?\d+\.\d+$/.test(raw) ? `v${raw.replace(/^v/, "")}` : DEFAULT_META_VERSION;
}

/** Valores que jamais podem aparecer em log, banco ou resposta. */
export const metaSecrets = (env: Env) => ["META_ACCESS_TOKEN", "META_APP_SECRET", "META_WEBHOOK_VERIFY_TOKEN", "MKT_SYNC_SECRET", "MKT_TOKEN_ENC_KEY", "SUPABASE_SERVICE_ROLE_KEY"].map(env).filter(Boolean);

export const orgSlug = (env: Env) => env("META_ORG_SLUG") || DEFAULT_ORG_SLUG;

/** O token do servidor é de UMA organização (META_ORG_SLUG): outra organização nunca o usa. */
export async function serverTokenFor(sb: any, env: Env, orgId: string): Promise<string> {
  const token = env("META_ACCESS_TOKEN");
  if (!token) throw new ApiError("not_configured", "META_ACCESS_TOKEN não está configurado nos Secrets do servidor.");
  const { data } = await sb.from("organizations").select("id").eq("slug", orgSlug(env)).maybeSingle();
  if (!data?.id || data.id !== orgId) throw new ApiError("permission_denied", "O token do servidor não pertence a esta organização.");
  return token;
}
