// Capturas comparáveis (antes/depois) do Portal do Fisioterapeuta com a conta de QA do Dev (dados fictícios de teste). Uso:
//   HP_QA_PASSWORD=... node e2e/tools/shots-fisio.mjs <baseUrl> <pastaSaida> [rotas separadas por vírgula, ex.: inicio,pacientes]
// Autentica por token no Supabase DEV, mede rolagem horizontal e reporta erros de console. Nunca usa produção.
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";

const [base, outDir, only] = process.argv.slice(2);
if (!base || !outDir) throw new Error("uso: shots-fisio.mjs <baseUrl> <pastaSaida> [rotas]");
mkdirSync(outDir, { recursive: true });
const env = Object.fromEntries(readFileSync(new URL("../../.env.local", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#")).map((l) => l.split("=")));
if (/wfqkjrpqkaarpavjheoj/.test(env.VITE_SUPABASE_URL)) throw new Error("Recusado: .env.local aponta para a produção.");
const res = await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, "content-type": "application/json" },
  body: JSON.stringify({ email: "qa.fisio@hp-test.dev", password: process.env.HP_QA_PASSWORD }),
});
const session = await res.json();
if (!session.access_token) throw new Error(`login de QA falhou (${res.status})`);
const storageKey = `sb-${new URL(env.VITE_SUPABASE_URL).hostname.split(".")[0]}-auth-token`;

// ficha: primeiro paciente da carteira (descoberto pela própria API, sem id fixo)
const H = { apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${session.access_token}` };
const rels = await (await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/care_relationships?select=person_id&revoked_at=is.null&limit=1`, { headers: H })).json();
const person = Array.isArray(rels) && rels[0]?.person_id;

const enr = person ? await (await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/enrollment_for_person`, { method: "POST", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ p_person: person }) })).json() : null;
const ROUTES = [
  ["inicio", "/fisio"], ["pacientes", "/fisio/pacientes"], ...(person ? [["ficha", `/fisio/pacientes?pessoa=${person}`]] : []),
  ...(enr?.id ? [["avaliacao", `/apresentacao/avaliacao/${enr.id}`]] : []), ["agenda", "/fisio/agenda"], ["meu-dia", "/fisio/dia"], ["desempenho", "/fisio/desempenho"], ["repasses", "/fisio/repasses"], ["exercicios", "/fisio/treinos"], ["chamados", "/fisio/chamados"],
].filter(([n]) => !only || only.split(",").includes(n));
const SIZES = [["desktop", 1440, 900], ["tablet", 820, 1100], ["celular", 390, 844]].filter(([n]) => !process.env.ONLY_SIZE || process.env.ONLY_SIZE.split(",").includes(n));
const browser = await chromium.launch({ channel: "msedge" });
let bad = 0;
for (const [sn, w, h] of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: "pt-BR" });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [storageKey, JSON.stringify(session)]);
  if (process.env.SKIN) await ctx.addInitScript((sk) => localStorage.setItem("hp-theme-v2", sk), process.env.SKIN);   // light | dark | glass (padrão do app: glass)
  const page = await ctx.newPage(); const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  for (const [name, path] of ROUTES) {
    await page.goto(base + path, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(700);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.screenshot({ path: `${outDir}/${name}-${sn}.png`, fullPage: true });
    if (overflow > 1) { bad++; console.log(`  ROLAGEM LATERAL ${name}@${sn}: +${overflow}px`); }
  }
  if (errors.length) { console.log(`  erros de console @${sn}:`, [...new Set(errors)].slice(0, 5)); }
  await ctx.close();
}
await browser.close();
console.log(`capturas em ${outDir}; telas com rolagem lateral: ${bad}`);
process.exit(bad ? 1 : 0);
