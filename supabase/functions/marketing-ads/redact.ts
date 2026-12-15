// Saneamento de mensagens antes de gravar, registrar em log ou devolver ao navegador: nada de token, segredo do app, códigos ou dados pessoais.
const PARAMS = /((?:access_token|client_secret|appsecret_proof|fb_exchange_token|refresh_token|input_token|hub\.verify_token|verify_token|code)=)[^&\s"')]+/gi;

export function redact(message: unknown, secrets: (string | undefined)[] = []): string {
  let out = String(message instanceof Error ? message.message : message ?? "");
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join("[oculto]");
  return out
    .replace(PARAMS, "$1[oculto]")
    .replace(/Bearer\s+[A-Za-z0-9._|-]+/gi, "Bearer [oculto]")
    .replace(/EA[A-Za-z0-9]{18,}/g, "[oculto]")                                   // formato dos tokens da Meta
    .replace(/[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}/g, "[e-mail]")
    .replace(/\+\d[\d\s().-]{8,}\d/g, "[telefone]");
}
