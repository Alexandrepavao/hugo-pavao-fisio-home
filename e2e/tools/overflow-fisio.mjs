// Diagnóstico: lista os elementos que passam da largura do celular (390px) numa rota do portal. Uso: HP_QA_PASSWORD=... node e2e/tools/overflow-fisio.mjs <url>
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const env = Object.fromEntries(readFileSync(new URL("../../.env.local", import.meta.url),"utf8").split(/\r?\n/).filter(l=>l&&!l.startsWith("#")).map(l=>l.split("=")));
const r = await (await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:env.VITE_SUPABASE_PUBLISHABLE_KEY,"content-type":"application/json"},body:JSON.stringify({email:"qa.fisio@hp-test.dev",password:process.env.HP_QA_PASSWORD})})).json();
const key=`sb-${new URL(env.VITE_SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
const b = await chromium.launch({channel:"msedge"}); const ctx = await b.newContext({viewport:{width:390,height:844}});
await ctx.addInitScript(([k,v])=>localStorage.setItem(k,v),[key,JSON.stringify(r)]);
const p = await ctx.newPage(); await p.goto(process.argv[2],{waitUntil:"networkidle"}); await p.waitForTimeout(800);
console.log(await p.evaluate(()=>[...document.querySelectorAll("*")].filter(e=>e.getBoundingClientRect().right>window.innerWidth+1 && getComputedStyle(e).position!=="fixed").slice(0,8).map(e=>e.tagName+"."+e.className.toString().slice(0,50)+" "+Math.round(e.getBoundingClientRect().right))));
await b.close();
