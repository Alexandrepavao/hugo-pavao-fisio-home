// Publica a Edge Function `hp-chat` (WhatsApp Cloud API) pela Management API (padrão: Dev). SEM verify_jwt: a Meta não envia JWT; o webhook se protege por
// token de verificação + assinatura, e as demais rotas conferem o JWT e o papel dentro da função.
//   node supabase/tools/chat-publicar-funcao.mjs [--producao]
// Produção SÓ com --producao explícito (e depois do backup, da migration e dos testes). `hp-chat` reaproveita módulos de `marketing-ads` (crypto, redact, http, server-token): vão juntos.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DEV = "fsvtzowcwhvwtluwrhnb"; const PROD = "wfqkjrpqkaarpavjheoj";
const producao = process.argv.includes("--producao");
const ref = producao ? PROD : (process.env.SUPABASE_PROJECT_REF ?? DEV); if (ref === PROD && !producao) throw new Error("Recusado: para publicar na produção use --producao.");
const token = process.env.SUPABASE_ACCESS_TOKEN; if (!token) throw new Error("Defina SUPABASE_ACCESS_TOKEN.");
const tsFiles = (name) => readdirSync(join("supabase/functions", name)).filter((f) => f.endsWith(".ts"));
const files = [...tsFiles("hp-chat").map((f) => `hp-chat/${f}`), ...tsFiles("marketing-ads").filter((f) => f !== "index.ts").map((f) => `marketing-ads/${f}`)];
const form = new FormData();
form.append("metadata", JSON.stringify({ name: "hp-chat", entrypoint_path: "hp-chat/index.ts", verify_jwt: false }));
for (const f of files) form.append("file", new Blob([readFileSync(join("supabase/functions", f), "utf8")], { type: "application/typescript" }), f);
const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/functions/deploy?slug=hp-chat`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
const t = await r.text();
if (r.status >= 300) { console.error(`[FALHA] HTTP ${r.status}: ${t.slice(0, 600)}`); process.exit(1); }
const j = JSON.parse(t); console.log(`[OK] função hp-chat publicada ${producao ? "na PRODUÇÃO" : "no Dev"} · versão ${j.version ?? "?"} · status ${j.status ?? "?"} · verify_jwt=${j.verify_jwt}`);
console.log(`Webhook: https://${ref}.supabase.co/functions/v1/hp-chat/webhook`);
