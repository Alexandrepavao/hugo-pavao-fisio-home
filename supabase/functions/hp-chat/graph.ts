// Chamadas à Graph API do WhatsApp Cloud API. Lista fechada de endereços; token só no cabeçalho; NUNCA repete um POST de mensagem (evita envio em duplicidade).
import { appSecretProof } from "../marketing-ads/crypto.ts";
import { redact } from "../marketing-ads/redact.ts";
import { ApiError } from "../marketing-ads/http.ts";

export interface GraphCtx { fetch: typeof fetch; sleep: (ms: number) => Promise<void>; version: string; token: string; appSecret: string; secrets: string[]; timeoutMs?: number }

const ID = "\\d{5,30}";
const ALLOWED: { method: string; path: RegExp }[] = [
  { method: "POST", path: new RegExp(`^/v\\d+\\.\\d+/${ID}/messages$`) },
  { method: "GET", path: new RegExp(`^/v\\d+\\.\\d+/${ID}$`) },
  { method: "GET", path: new RegExp(`^/v\\d+\\.\\d+/${ID}/(message_templates|subscribed_apps)$`) },
];
/** Só graph.facebook.com por https e só as rotas do HP Chat: enviar mensagem (POST) e ler conta, modelos e inscrição (GET). Nada de anúncios, páginas ou outros nós. */
export function assertWhatsAppCall(method: string, url: string) {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.hostname !== "graph.facebook.com") throw new ApiError("host_not_allowed", `WhatsApp: endereço não permitido (${u.hostname}).`);
  if (!ALLOWED.some((a) => a.method === method.toUpperCase() && a.path.test(u.pathname))) throw new ApiError("route_not_allowed", "WhatsApp: operação não permitida para o HP Chat.");
}

async function call(g: GraphCtx, method: "GET" | "POST", path: string, query: Record<string, string>, body?: unknown, signal?: AbortSignal) {
  const u = new URL(path.startsWith("https://") ? path : `https://graph.facebook.com/${g.version}/${path}`);
  u.searchParams.delete("access_token");                  // o link de paginação da Meta pode trazer o token: ele só vai no cabeçalho
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  if (g.appSecret && g.token) u.searchParams.set("appsecret_proof", await appSecretProof(g.token, g.appSecret));
  assertWhatsAppCall(method, u.toString());
  return g.fetch(u.toString(), { method, headers: { Authorization: `Bearer ${g.token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal });
}

export interface GraphError { status: number; code: string; subcode: string | null; message: string }
const errOf = (status: number, j: any): GraphError => ({ status, code: String(j?.error?.code ?? status), subcode: j?.error?.error_subcode != null ? String(j.error.error_subcode) : null, message: String(j?.error?.message ?? "").slice(0, 300) });

/** Mensagens em português para os erros mais comuns (nada do texto original da Meta, que pode trazer número de telefone, vai para a tela). */
export function friendlyError(e: GraphError): { code: string; text: string } {
  const c = e.code;
  if (c === "131047" || c === "131051") return { code: "janela_fechada", text: "A janela de 24 horas fechou. Envie um modelo aprovado." };
  if (c === "131030") return { code: c, text: "Este número não está na lista de destinatários permitidos do número de teste da Meta." };
  if (c === "131026") return { code: c, text: "Este número não está no WhatsApp ou não pode receber a mensagem." };
  if (["130429", "80007", "131056", "4", "613"].includes(c)) return { code: "limite", text: "Limite de envio da Meta atingido. Tente de novo em instantes." };
  if (["132000", "132001", "132005", "132007", "132012", "132015", "132016"].includes(c)) return { code: c, text: "Há um problema com o modelo escolhido (inexistente, pausado ou variáveis diferentes). Sincronize os modelos e tente de novo." };
  if (["190", "102", "463", "467"].includes(c) || e.status === 401) return { code: "credencial", text: "A credencial do HP Chat está inválida ou expirou. Avise o administrador." };
  if (c === "10" || /^2\d\d$/.test(c) || e.status === 403) return { code: "permissao", text: "A credencial do HP Chat não tem permissão para esta ação. Avise o administrador." };
  return { code: c, text: `A Meta recusou o envio (código ${c}).` };
}

export type SendResult =
  | { ok: true; wamid: string }
  | { ok: false; definite: boolean; code: string; text: string };

/**
 * Envia UMA mensagem. Uma única tentativa, com limite de tempo: depois de um erro de rede, timeout ou 5xx não dá para saber se a Meta recebeu,
 * então o resultado é `definite: false` (o banco marca "não confirmada") e nada é reenviado sozinho. 4xx = recusa definitiva.
 */
export async function sendMessage(g: GraphCtx, phoneNumberId: string, body: Record<string, unknown>): Promise<SendResult> {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), g.timeoutMs ?? 20_000);
  let res: Response;
  try { res = await call(g, "POST", `${phoneNumberId}/messages`, {}, body, ctl.signal); }
  catch (e) { if (e instanceof ApiError) return { ok: false, definite: true, code: e.code, text: redact(e.message, g.secrets) };
    return { ok: false, definite: false, code: "nao_confirmada", text: "Não foi possível confirmar se a mensagem saiu (falha de conexão). Confira a conversa antes de tentar de novo." }; }
  finally { clearTimeout(timer); }
  let j: any = null; try { j = await res.json(); } catch { /* corpo ilegível */ }
  if (res.ok) {
    const id = j?.messages?.[0]?.id;
    return typeof id === "string" && id ? { ok: true, wamid: id } : { ok: false, definite: false, code: "nao_confirmada", text: "A Meta respondeu sem identificar a mensagem. Confira a conversa antes de tentar de novo." };
  }
  if (res.status >= 500) return { ok: false, definite: false, code: "nao_confirmada", text: "A Meta não respondeu como esperado. Confira a conversa antes de tentar de novo." };
  const f = friendlyError(errOf(res.status, j)); return { ok: false, definite: true, ...f };
}

/** Leitura (GET) com até 2 repetições para falha de rede/5xx. */
export async function getJson(g: GraphCtx, path: string, query: Record<string, string> = {}): Promise<any> {
  let last = "";
  for (let i = 0; i < 3; i++) {
    try {
      const res = await call(g, "GET", path, query); let j: any = null; try { j = await res.json(); } catch { j = null; }
      if (res.ok) return j;
      if (res.status < 500) { const e = friendlyError(errOf(res.status, j)); throw new ApiError(e.code, e.text, res.status); }
      last = `a Meta respondeu ${res.status}`;
    } catch (e) { if (e instanceof ApiError) throw e; last = redact(e, g.secrets); }
    await g.sleep(400 * 2 ** i);
  }
  throw new ApiError("network", `Falha ao consultar a Meta: ${last}`);
}

export interface TemplateRow { name: string; language: string; category: string; status: string; body_text: string; variable_count: number; supported: boolean }

/** Traduz um modelo da Meta para o que o Hub usa. Só suporta corpo com variáveis numeradas ({{1}}…) e botões sem parâmetro dinâmico; mídia, cabeçalho variável e formato nomeado ficam "não suportados". */
export function mapTemplate(t: any): TemplateRow | null {
  const name = String(t?.name ?? ""); const language = String(t?.language ?? "");
  if (!/^[a-z0-9_]{1,255}$/.test(name) || !/^[a-z]{2}(_[A-Z]{2})?$/.test(language)) return null;
  const comps: any[] = Array.isArray(t?.components) ? t.components : [];
  const body = comps.find((c) => String(c?.type).toUpperCase() === "BODY"); const text = typeof body?.text === "string" ? body.text : "";
  const nums = [...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  const max = nums.length ? Math.max(...nums) : 0;
  const sequential = max === new Set(nums).size && nums.every((n) => n >= 1 && n <= max);
  const named = /\{\{[^}\d][^}]*\}\}/.test(text);
  let supported = !!body && text.length > 0 && text.length <= 1100 && sequential && !named && max <= 10;
  for (const c of comps) {
    const type = String(c?.type).toUpperCase();
    if (type === "HEADER" && (String(c?.format).toUpperCase() !== "TEXT" || /\{\{/.test(String(c?.text ?? "")))) supported = false;
    if (type === "BUTTONS") for (const b of Array.isArray(c?.buttons) ? c.buttons : []) {
      const bt = String(b?.type).toUpperCase();
      if (!["QUICK_REPLY", "PHONE_NUMBER", "URL"].includes(bt) || (bt === "URL" && /\{\{/.test(String(b?.url ?? "")))) supported = false;
    }
  }
  return { name, language, category: String(t?.category ?? "").toUpperCase(), status: String(t?.status ?? "").toUpperCase(), body_text: text.slice(0, 1100), variable_count: max, supported };
}
