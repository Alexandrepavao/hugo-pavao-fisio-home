// Sprint 03.0 — roda a auditoria de dados e identidade (somente leitura) a partir da própria migration 265, no Dev (padrão) ou em PRODUÇÃO (--producao, só SELECT).
//   node supabase/tools/auditoria-identidade.mjs [--producao] [--json]
// Devolve apenas contagens e somas (nenhum dado pessoal). Requer SUPABASE_ACCESS_TOKEN (variável do usuário do Windows).
import { readFileSync } from "node:fs";
const DEV = "fsvtzowcwhvwtluwrhnb"; const PROD = "wfqkjrpqkaarpavjheoj";
const ref = process.argv.includes("--producao") ? PROD : DEV; const token = process.env.SUPABASE_ACCESS_TOKEN; if (!token) throw new Error("Defina SUPABASE_ACCESS_TOKEN.");
const mig = readFileSync("supabase/migrations/20261224000265_biz_s3_auditoria_identidade.sql", "utf8").replace(/\r\n/g, "\n");
const m = mig.match(/function private\.biz_identity_audit\(p_org uuid\)[^$]*\$\$([\s\S]*?)\$\$;/); if (!m) throw new Error("função não encontrada na migration");
const sql = m[1].trim().replaceAll("p_org", "(select id from public.organizations where slug = 'hp-group')");
if (!/^with\b/i.test(sql) || /\b(insert|update|delete|drop|alter|truncate|create|grant)\b/i.test(sql.replace(/'[^']*'/g, ""))) throw new Error("consulta não é somente leitura");
const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: sql, read_only: true }) });
const t = await r.text(); if (!r.ok) throw new Error(`HTTP ${r.status}: ${t.slice(0, 300)}`);
const j = JSON.parse(t)[0]?.jsonb_build_object ?? JSON.parse(t)[0];
if (process.argv.includes("--json")) console.log(JSON.stringify(j, null, 2)); else { console.log(`Projeto ${ref === PROD ? "PRODUÇÃO (leitura)" : "Dev"}`); for (const [sec, v] of Object.entries(j)) { if (typeof v !== "object") continue; console.log(`\n[${sec}]`); for (const [k, x] of Object.entries(v)) console.log(`  ${k}: ${x}`); } }
