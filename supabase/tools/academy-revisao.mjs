// Carrega o conteúdo das aulas (pasta LOCAL de .md) para a tela "Revisão de conteúdo" do painel. O texto não vai para o repositório.
//   node supabase/tools/academy-revisao.mjs --pasta=<docs/academy/conteudo>              → só confere e conta (não grava)
//   node supabase/tools/academy-revisao.mjs --pasta=<…> --dev                            → grava no banco Dev
//   node supabase/tools/academy-revisao.mjs --pasta=<…> --producao                       → grava na produção
// Reexecutável: atualiza só o que mudou e nunca apaga (as sugestões ficam presas ao código da aula).
// Requer SUPABASE_ACCESS_TOKEN (variável do usuário do Windows) para gravar.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REFS = { dev: "fsvtzowcwhvwtluwrhnb", producao: "wfqkjrpqkaarpavjheoj" };
const pasta = process.argv.find((a) => a.startsWith("--pasta="))?.slice(8);
const alvo = process.argv.includes("--producao") ? "producao" : process.argv.includes("--dev") ? "dev" : null;
if (!pasta || !existsSync(pasta)) throw new Error("Informe --pasta=<pasta do conteúdo>.");

// ---- Markdown simples → HTML (títulos, tabelas, listas, citações, ênfase e links); todo o texto é escapado
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const link = (url, txt) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${txt}</a>`;
const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, "<code>$1</code>")
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, txt, url) => link(url, txt))
  .replace(/\[([^\]]+)\]\((?!https?:)[^)]*\)/g, "$1")
  .replace(/(^|[^">=])(https?:\/\/[^\s<)]+[^\s<).,;])/g, (_, antes, url) => antes + link(url, url))
  .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
  .replace(/(^|[^\p{L}\p{N}_*])\*(?!\s)(.+?)(?<!\s)\*(?![\p{L}\p{N}_*])/gu, "$1<em>$2</em>")
  .replace(/\[ \]/g, "☐");
const ITEM = /^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/;
function md(texto) {
  const l = texto.split("\n"); const out = []; let i = 0;
  while (i < l.length) {
    const x = l[i].trimEnd(); let m;
    if (!x || x.startsWith("<!--") || x === "---") i++;
    else if ((m = x.match(/^(#{1,6})\s+(.*)/))) { const n = Math.min(m[1].length + 1, 5); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; }
    else if (x.startsWith("|")) {
      const linhas = []; while (i < l.length && l[i].startsWith("|")) { linhas.push(l[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())); i++; }
      const corpo = linhas.slice(1).filter((r) => !r.every((c) => /^:?-+:?$/.test(c || "-")));
      out.push(`<div class="rv-tab"><table><thead><tr>${linhas[0].map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${corpo.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
    } else if (x.startsWith(">")) {
      const b = []; while (i < l.length && l[i].startsWith(">")) b.push(l[i++].slice(1).trimStart());
      out.push(`<blockquote>${md(b.join("\n"))}</blockquote>`);
    } else if ((m = x.match(ITEM))) {
      const tag = m[1] ? "ul" : "ol"; const inicio = m[2] && m[2] !== "1" ? ` start="${m[2]}"` : ""; const itens = [];
      while (i < l.length && (m = l[i].trimEnd().match(ITEM)) && (m[1] ? "ul" : "ol") === tag) {
        itens.push(inline(m[3])); i++;
        while (i < l.length && l[i].startsWith("  ") && l[i].trim() && !ITEM.test(l[i])) itens[itens.length - 1] += `<br>${inline(l[i++].trim())}`;
      }
      out.push(`<${tag}${inicio}>${itens.map((t) => `<li>${t}</li>`).join("")}</${tag}>`);
    } else {
      const par = [x]; i++;
      while (i < l.length && l[i].trim() && !/^(#|\||>|<!--|\s*[-*]\s|\s*\d+[.)]\s)/.test(l[i])) par.push(l[i++].trimEnd());
      out.push(`<p>${par.map((p) => inline(p.trim())).join("<br>")}</p>`);
    }
  }
  return out.join("\n");
}
const slides = (t) => {
  const p = t.split(/^\*\*Slide (\d+) · (.*?)\*\*\s*$/m); const out = [];
  for (let i = 1; i < p.length; i += 3) {
    const [n, nome, corpo] = p.slice(i, i + 3); const campo = (c) => corpo.match(new RegExp(`^- ${c}:\\s*(.+)$`, "m"))?.[1] ?? "";
    out.push(`<figure><div class="rv-slide"><span>${n}</span><b>${inline(nome)}</b><p>${campo("Tela").split(" | ").map(inline).join("<br>")}</p></div><figcaption><p><i>Visual</i> ${inline(campo("Visual"))}</p><p><i>Notas</i> ${inline(campo("Notas"))}</p></figcaption></figure>`);
  }
  return out.join("") || md(t);
};

// ---- leitura da pasta
const ler = (f) => readFileSync(f, "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n");
const titulo = (t) => t.match(/^# (.+)$/m)[1].trim();
const docs = [];
for (const [dir, track] of [["fisioterapia", "care"], ["gestao", "gestao"]]) {
  for (const mod of readdirSync(join(pasta, dir)).filter((d) => /^m[1-7]-/.test(d)).sort()) {
    const n = Number(mod[1]); const arquivos = readdirSync(join(pasta, dir, mod)).filter((f) => f.endsWith(".md")).sort();
    const nomeModulo = ler(join(pasta, dir, mod, arquivos.find((f) => /^[PG]\d-1-/.test(f)))).match(/^\|\s*Módulo\s*\|\s*\d+\s*·\s*(.+?)\s*\|/m)?.[1] ?? mod;
    for (const f of arquivos) {
      const t = ler(join(pasta, dir, mod, f)); const [, letra, , aula] = f.match(/^([PG])(\d)-(\d)-/);
      const base = { code: `${letra}${n}.${aula}`, track, module: n, position: aula === "0" ? 9 : Number(aula), module_title: nomeModulo };
      if (aula === "0") { docs.push({ ...base, title: "Tarefa integradora do módulo", objective: "", tabs: [["Tarefa", md(t.replace(/^# .+$/m, ""))]] }); continue; }
      const s = Object.fromEntries(t.split(/^## (\d)\. .*$/m).slice(1).reduce((acc, v, i, a) => (i % 2 ? acc : [...acc, [v, a[i + 1]]]), []));
      const aluno = t.split("<!-- aluno:inicio -->")[1].split("<!-- aluno:fim -->")[0];
      docs.push({ ...base, title: titulo(t).replace(/^\S+ · /, ""), objective: t.match(/^\|\s*Objetivo[^|]*\|\s*(.+?)\s*\|/m)?.[1] ?? "",
        tabs: [["Material do aluno", md(aluno)], ["Roteiro", md(s["2"])], ["Slides", slides(s["3"])], ["Gabarito", md(s["5"])], ["Ficha e fontes", `${md(s["1"])}<h3>Referências</h3>${md(s["6"])}`]] });
    }
  }
  readdirSync(join(pasta, dir, "projeto-final")).filter((f) => f.endsWith(".md")).sort().forEach((f, i) => {
    const t = ler(join(pasta, dir, "projeto-final", f));
    docs.push({ code: f.replace(/\.md$/, ""), track, module: 0, position: i + 1, module_title: "Diagnóstico, projeto final e modelos", title: titulo(t).replace(/^HP .*?Academy · /, ""), objective: "", tabs: [["Documento", md(t.replace(/^# .+$/m, ""))]] });
  });
}

const aulas = docs.filter((d) => d.tabs.length === 5).length;
console.log(`${docs.length} documentos (${aulas} aulas) lidos de ${pasta}`);
if (aulas !== 56) throw new Error(`esperava 56 aulas, encontrei ${aulas}; nada foi gravado`);
if (!alvo) { console.log("(conferência apenas: use --dev ou --producao para gravar)"); process.exit(0); }

const token = process.env.SUPABASE_ACCESS_TOKEN; if (!token) throw new Error("Defina SUPABASE_ACCESS_TOKEN.");
const sql = async (query) => {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REFS[alvo]}/database/query`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query }) });
  const t = await r.text(); if (r.status >= 300) throw new Error(`HTTP ${r.status}: ${t.slice(0, 600)}`); return JSON.parse(t || "[]");
};
let mudaram = 0;
for (let i = 0; i < docs.length; i += 12) {
  const lote = JSON.stringify(docs.slice(i, i + 12)); if (lote.includes("$rv$")) throw new Error("o conteúdo usa o delimitador reservado $rv$");
  const r = await sql(`insert into public.academy_review_docs as d (org_id, code, track, module, position, module_title, title, objective, tabs)
    select o.id, x.code, x.track, x.module, x.position, x.module_title, x.title, x.objective, x.tabs
      from jsonb_to_recordset($rv$${lote}$rv$::jsonb) as x(code text, track text, module smallint, position smallint, module_title text, title text, objective text, tabs jsonb)
      cross join (select id from public.organizations where slug = 'hp-group') o
    on conflict (org_id, code) do update set track = excluded.track, module = excluded.module, position = excluded.position, module_title = excluded.module_title,
      title = excluded.title, objective = excluded.objective, tabs = excluded.tabs, updated_at = now()
      where (d.title, d.objective, d.module_title, d.tabs) is distinct from (excluded.title, excluded.objective, excluded.module_title, excluded.tabs)
    returning d.code`);
  mudaram += r.length;
}
const [{ n }] = await sql("select count(*)::int n from public.academy_review_docs");
console.log(`[OK] ${alvo}: ${mudaram} documento(s) novos ou alterados; ${n} no banco.`);
