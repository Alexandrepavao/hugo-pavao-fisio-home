// Processamento da fila de leads e recuperação em lote. Banco e Graph API injetados → testável com respostas simuladas.
import { ApiError } from "../marketing-ads/http.ts";
import { redact } from "../marketing-ads/redact.ts";
import { fetchLead, formLeads, formName, listForms, mapLead, pageAccess, type CrmLead, type MetaCtx, type RawLead } from "./leads.ts";

export interface QueueRow { id: string; leadgen_id: string; form_id: string | null; ad_id: string | null }
export interface EnqueueRow { leadgen_id: string; page_id: string; form_id: string | null; ad_id: string | null; adset_id: string | null; created_time: number | string | null }
export interface LeadDb {
  enqueue(rows: EnqueueRow[], via: "webhook" | "backfill"): Promise<{ new: number; duplicates: number; invalid: number }>;
  claim(limit: number): Promise<QueueRow[]>;
  ingest(id: string, lead: CrmLead): Promise<{ duplicate?: boolean; outcome?: "created" | "attached" }>;
  fail(id: string, code: string, message: string, permanent: boolean, release: boolean): Promise<void>;
}
export interface ProcessResult { processed: number; created: number; attached: number; failed: number; stopped: string | null; errorCode: string | null; errorMessage: string | null }
export interface ProcessOpts { deadline: number; secrets?: string[]; prefetched?: Map<string, RawLead>; formNames?: Map<string, string | null>; batch?: number; now?: () => number }

/** Erros que valem para a conta toda: não adianta seguir tentando os demais leads nesta execução. */
const STOP = new Set(["rate_limit", "auth_expired", "auth_revoked", "not_configured"]);

export async function processQueue(db: LeadDb, meta: MetaCtx, opts: ProcessOpts): Promise<ProcessResult> {
  const now = opts.now ?? Date.now; const res: ProcessResult = { processed: 0, created: 0, attached: 0, failed: 0, stopped: null, errorCode: null, errorMessage: null };
  const names = opts.formNames ?? new Map<string, string | null>(); let pageToken: string | null = null;
  const token = async () => (pageToken ??= (await pageAccess(meta)).token);
  const note = (e: unknown) => { const code = e instanceof ApiError ? e.code : "internal"; const message = redact(e, opts.secrets); res.errorCode ??= code; res.errorMessage ??= message; return { code, message }; };
  while (!res.stopped && now() < opts.deadline) {
    const rows = await db.claim(opts.batch ?? 20); if (!rows.length) break;
    for (const [i, row] of rows.entries()) {
      // tempo esgotado ou erro geral: devolve o restante à fila sem contar tentativa
      if (res.stopped || now() >= opts.deadline) { for (const r of rows.slice(i)) await db.fail(r.id, res.stopped ?? "time_budget", "Aguardando a próxima execução.", false, true); break; }
      try {
        const raw = opts.prefetched?.get(row.leadgen_id) ?? (await fetchLead(meta, await token(), row.leadgen_id));
        const formId = raw.form_id ?? row.form_id;
        if (formId && !names.has(formId)) names.set(formId, await formName(meta, await token(), formId));
        const r = await db.ingest(row.id, mapLead({ ...raw, form_id: formId ?? undefined, ad_id: raw.ad_id ?? row.ad_id ?? undefined }, formId ? names.get(formId) ?? null : null));
        res.processed++; if (!r.duplicate) { if (r.outcome === "attached") res.attached++; else res.created++; }
      } catch (e) {
        const { code, message } = note(e); res.failed++;
        await db.fail(row.id, code, message, code === "invalid_lead_id", code === "rate_limit");
        if (STOP.has(code)) res.stopped = code;
      }
    }
  }
  return res;
}

export interface BackfillResult extends ProcessResult { found: number; queued: number; duplicates: number; forms: number }
/** Recupera leads dos formulários da Página criados nos últimos `days` dias (corrige falhas de entrega do webhook). Os já recebidos são ignorados. */
export async function backfillLeads(db: LeadDb, meta: MetaCtx, days: number, opts: ProcessOpts): Promise<BackfillResult> {
  const now = opts.now ?? Date.now; const since = Math.floor(now() / 1000) - Math.min(Math.max(Math.round(days) || 7, 1), 90) * 86400;
  const page = await pageAccess(meta); const forms = await listForms(meta, page.token);
  const prefetched = new Map<string, RawLead>(); const names = new Map(forms.map((f) => [f.id, f.name]));
  let found = 0, queued = 0, duplicates = 0; let listError: { code: string; message: string } | null = null;
  for (const form of forms) {
    if (now() >= opts.deadline) { listError = { code: "time_budget", message: "Tempo esgotado antes de ler todos os formulários; sincronize de novo." }; break; }
    try {
      const leads = await formLeads(meta, page.token, form.id, since); if (!leads.length) continue;
      found += leads.length; for (const l of leads) prefetched.set(String(l.id), { ...l, form_id: l.form_id ?? form.id });
      for (let i = 0; i < leads.length; i += 500) {
        const r = await db.enqueue(leads.slice(i, i + 500).map((l) => ({ leadgen_id: String(l.id), page_id: meta.pageId, form_id: l.form_id ?? form.id, ad_id: l.ad_id ?? null, adset_id: l.adset_id ?? null, created_time: l.created_time ?? null })), "backfill");
        queued += r.new; duplicates += r.duplicates;
      }
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "internal"; listError ??= { code, message: redact(e, opts.secrets) };
      if (STOP.has(code)) break;
    }
  }
  const res = await processQueue(db, meta, { ...opts, prefetched, formNames: names });
  return { ...res, errorCode: res.errorCode ?? listError?.code ?? null, errorMessage: res.errorMessage ?? listError?.message ?? null, found, queued, duplicates, forms: forms.length };
}
