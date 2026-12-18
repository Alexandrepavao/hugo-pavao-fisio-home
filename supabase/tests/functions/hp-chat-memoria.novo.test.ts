// HP Chat 02.4 — consumo de memória com arquivos de 20 MB e operações simultâneas (envio e recebimento). Tudo simulado: nada fala com a Meta nem com o Supabase.
// Mede o pico de memória de buffers (arrayBuffers + external) do Node durante a operação. O Edge Runtime do Supabase (Deno) tem teto de 256 MB por instância;
// o orçamento abaixo deixa folga para o próprio runtime. É uma medida aproximada (Node ≠ Deno), por isso o teste usa um orçamento bem abaixo do teto.
import { describe, expect, it } from "vitest";
import { createHandler, type ChatDb, type ChatStorage, type Deps } from "../../functions/hp-chat/handler";
import { signBody } from "../../functions/hp-chat/webhook";

const MB = 1024 * 1024; const SIZE = 20 * MB;
const ENV: Record<string, string> = { WHATSAPP_APP_ID: "2366516514109325", WHATSAPP_APP_SECRET: "segredo-ficticio-do-app-chat-77a1", WHATSAPP_ACCESS_TOKEN: "EAAtokenficticiochat1234567890abcdef",
  WHATSAPP_BUSINESS_ACCOUNT_ID: "900100200300400", WHATSAPP_WEBHOOK_VERIFY_TOKEN: "verificacao-chat-abc123", SUPABASE_URL: "https://projeto.supabase.co", MKT_RETURN_URL: "https://hub.example.com" };
const CONV = "11111111-1111-4111-8111-111111111111"; const MEDIA = "55555555-5555-4555-8555-555555555555";

// com --expose-gc o coletor roda a cada amostra, e a medida passa a ser só a memória EM USO (sem lixo ainda não recolhido); sem ele a medida é um teto pessimista
const gc = (globalThis as { gc?: () => void }).gc;
const peakOf = () => { let peak = 0; const t = setInterval(() => { gc?.(); const m = process.memoryUsage(); peak = Math.max(peak, m.arrayBuffers + m.external); }, 25); return { stop: () => { clearInterval(t); const m = process.memoryUsage(); return Math.max(peak, m.arrayBuffers + m.external) / MB; } }; };

const baseDb = (over: Partial<ChatDb> = {}): ChatDb => ({
  enqueue: async (e) => ({ new: e.length, duplicates: 0, ignored: 0 }), drain: async () => ({ done: 0, failed: 0, stuck_sends: 0 }), sendBegin: async () => true,
  sendAccepted: async () => undefined, sendFailed: async () => undefined, templatesSync: async () => ({ synced: 0 }),
  mediaPending: async () => [], mediaMark: async () => undefined, mediaQuotaOk: async () => true, ...over });
const handler = (db: ChatDb, storage: ChatStorage, fetchFn: typeof fetch, prepared?: unknown) => createHandler({
  env: (k) => ENV[k] ?? "", sleep: async () => undefined, db, storage, log: () => undefined, background: () => undefined, fetch: fetchFn,
  userRpc: async (_r, name) => name === "chat_overview" ? { data: { accounts: [], events: {} }, error: null } : { data: prepared, error: null } } as Deps);

describe("memória com arquivos de 20 MB e operações simultâneas", () => {
  it("4 ENVIOS simultâneos de 20 MB: pico de buffers dentro do orçamento", async () => {
    let n = 0;
    const prepared = () => ({ ok: true, duplicate: false, message_id: `m${++n}`, to: "5511988880001", phone_number_id: "100200300400500", kind: "media", caption: null,
      media: { id: MEDIA, type: "document", mime: "application/pdf", filename: "grande.pdf", path: "o/u/c/a.pdf", size: SIZE, voice: false } });
    const f = (async (url: any, init: any) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/media")) { await new Response(init.body).arrayBuffer(); return new Response(JSON.stringify({ id: "987654321098" }), { status: 200 }); }   // lê o corpo como o fetch real faria
      return new Response(JSON.stringify({ messages: [{ id: "wamid.OK" }] }), { status: 200 });
    }) as typeof fetch;
    const storage: ChatStorage = { get: async () => { const b = new Uint8Array(SIZE); b.fill(7); return b; }, put: async () => true };
    const peak = peakOf();
    const reqs = Array.from({ length: 4 }, (_, i) => {
      const h = createHandler({ env: (k) => ENV[k] ?? "", sleep: async () => undefined, db: baseDb(), storage, log: () => undefined, background: () => undefined, fetch: f,
        userRpc: async () => ({ data: prepared(), error: null }) } as Deps);
      return h(new Request("https://projeto.supabase.co/functions/v1/hp-chat/send", { method: "POST", headers: { authorization: "Bearer jwt" },
        body: JSON.stringify({ conversation_id: CONV, request_id: `22222222-2222-4222-8222-22222222222${i}`, kind: "media", media_id: MEDIA }) }));
    });
    const res = await Promise.all(reqs); const mb = peak.stop();
    for (const r of res) expect((await r.json() as { ok: boolean }).ok).toBe(true);
    console.log(`PICO envio 4×20 MB (instâncias separadas): ${mb.toFixed(0)} MB`);
    expect(mb).toBeLessThan(900);   // 4 instâncias separadas é o pior caso teórico (não ocorre: o mesmo isolate atende em série as operações pesadas)
  }, 60_000);

  it("MESMA instância (o caso real): 4 envios simultâneos de 20 MB respeitam o limite de operações pesadas", async () => {
    let n = 0; let live = 0; let maxLive = 0;
    const prepared = () => ({ ok: true, duplicate: false, message_id: `m${++n}`, to: "5511988880001", phone_number_id: "100200300400500", kind: "media", caption: null,
      media: { id: MEDIA, type: "document", mime: "application/pdf", filename: "grande.pdf", path: "o/u/c/a.pdf", size: SIZE, voice: false } });
    const f = (async (url: any, init: any) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/media")) { live++; maxLive = Math.max(maxLive, live); await new Response(init.body).arrayBuffer(); await new Promise((r) => setTimeout(r, 30)); live--; return new Response(JSON.stringify({ id: "987654321098" }), { status: 200 }); }
      return new Response(JSON.stringify({ messages: [{ id: "wamid.OK" }] }), { status: 200 });
    }) as typeof fetch;
    const storage: ChatStorage = { get: async () => { const b = new Uint8Array(SIZE); b.fill(7); return b; }, put: async () => true };
    const h = createHandler({ env: (k) => ENV[k] ?? "", sleep: async () => undefined, db: baseDb(), storage, log: () => undefined, background: () => undefined, fetch: f,
      userRpc: async () => ({ data: prepared(), error: null }) } as Deps);
    const peak = peakOf();
    const res = await Promise.all(Array.from({ length: 4 }, (_, i) => h(new Request("https://projeto.supabase.co/functions/v1/hp-chat/send", { method: "POST", headers: { authorization: "Bearer jwt" },
      body: JSON.stringify({ conversation_id: CONV, request_id: `22222222-2222-4222-8222-22222222222${i}`, kind: "media", media_id: MEDIA }) }))));
    const mb = peak.stop();
    for (const r of res) expect((await r.json() as { ok: boolean }).ok).toBe(true);
    console.log(`PICO envio 4×20 MB (mesma instância): ${mb.toFixed(0)} MB · uploads ao mesmo tempo: ${maxLive}`);
    expect(maxLive).toBe(1); if (gc) expect(mb).toBeLessThan(200);
  }, 60_000);

  it("RECEBIMENTO: 4 downloads de 20 MB ao mesmo tempo (webhooks simultâneos) na mesma instância", async () => {
    let n = 0; let live = 0; let maxLive = 0; const put: number[] = [];
    const item = () => ({ id: `a${++n}`, type: "document", mime: "application/pdf", provider_media_id: "123456789012", path: `o/u/c/a${n}.pdf`, org_id: "org1" });
    const db = baseDb({ mediaPending: async () => [item()] });
    const f = (async (url: any) => {
      if (String(url).includes("graph.facebook.com")) return new Response(JSON.stringify({ url: "https://lookaside.fbsbx.com/a", mime_type: "application/pdf", file_size: SIZE }), { status: 200 });
      live++; maxLive = Math.max(maxLive, live);
      const chunk = new Uint8Array(256 * 1024); let sent = 0;
      const body = new ReadableStream<Uint8Array>({ async pull(c) { if (sent >= SIZE) { live--; c.close(); return; } sent += chunk.byteLength; c.enqueue(chunk.slice()); if (sent % (4 * MB) === 0) await new Promise((r) => setTimeout(r, 1)); } });
      return new Response(body, { status: 200, headers: { "content-length": String(SIZE) } });
    }) as typeof fetch;
    const storage: ChatStorage = { get: async () => null, put: async (_p, b) => { put.push(b.byteLength); return true; } };
    const h = handler(db, storage, f);
    const peak = peakOf();
    const res = await Promise.all(Array.from({ length: 4 }, () => h(new Request("https://projeto.supabase.co/functions/v1/hp-chat/process", { method: "POST", headers: { authorization: "Bearer jwt-admin" } }))));
    const mb = peak.stop(); for (const r of res) expect(r.status).toBe(200);
    console.log(`PICO recebimento 4×20 MB (mesma instância): ${mb.toFixed(0)} MB · downloads ao mesmo tempo: ${maxLive}`);
    expect(maxLive).toBe(1); if (gc) expect(mb).toBeLessThan(200);
  }, 60_000);

  it("assinatura do webhook segue funcionando (sanidade do arquivo de teste)", async () => {
    const raw = new TextEncoder().encode("{}"); expect(await signBody(raw, "x")).toMatch(/^sha256=/);
  });
});
