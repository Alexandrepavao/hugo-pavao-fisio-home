import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { fmtDate } from "@/lib/format";
import { Badge, errText, Msg, State, Table, Td, promptText, useMsg, btnGhost, btnPrimary } from "@/lib/ui";
import { rpc } from "@/features/oportunidades/data";

interface Enab { id: string; person_id: string; status: string; council_body: string; council_number: string | null; council_uf: string | null; areas: string[]; service_cities: string[]; submitted_at: string | null; decided_at: string | null; suspended_reason: string | null; resolution_channel: string | null; acquisition_blocked: boolean; block_reason: string | null; person: { full_name: string } | null }
interface Chk { enablement_id: string; code: string; status: string; note: string | null }
const ST: Record<string, [string, "neutral" | "info" | "gold" | "warning" | "danger"]> = { draft: ["Rascunho", "neutral"], submitted: ["Em análise", "gold"], approved: ["Aprovada", "info"], rejected: ["Recusada", "warning"], suspended: ["Suspensa", "danger"] };
const LABEL: Record<string, string> = { council_registration: "Registro no conselho", identity: "Identidade/dados", terms: "Termos" };

const Habilitacoes = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg();
  const list = useQuery({ queryKey: ["mkt-a-enab"], queryFn: async () => (await supabase.from("marketplace_enablements").select("id, person_id, status, council_body, council_number, council_uf, areas, service_cities, submitted_at, decided_at, suspended_reason, resolution_channel, acquisition_blocked, block_reason, person:people(full_name)").order("created_at", { ascending: false }).limit(300)).data as unknown as Enab[] ?? [] });
  const checks = useQuery({ queryKey: ["mkt-a-chk"], queryFn: async () => (await supabase.from("marketplace_enablement_checks").select("enablement_id, code, status, note")).data as Chk[] ?? [] });
  const partners = useQuery({ queryKey: ["mkt-a-partners"], queryFn: async () => new Set(((await supabase.from("partner_profiles").select("person_id").eq("status", "active")).data ?? []).map((p) => p.person_id)) });
  const students = useQuery({ queryKey: ["mkt-a-students"], queryFn: async () => new Set([...((await supabase.from("entitlements").select("person_id").is("revoked_at", null)).data ?? []), ...((await supabase.from("academy_access").select("person_id").is("revoked_at", null).is("suspended_at", null)).data ?? [])].map((p) => p.person_id)) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["mkt-a-enab"] }); void qc.invalidateQueries({ queryKey: ["mkt-a-chk"] }); };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); m.ok(ok); refresh(); } catch (e) { m.err(errText(e as { message: string })); } };
  const check = (e: Enab, code: string, st: "ok" | "rejected" | "pending") => act(async () => { const note = st === "ok" ? null : await promptText(st === "rejected" ? "Recusar item" : "Marcar pendente", "Observação", { required: st === "rejected" }); if (st === "rejected" && !note) return; await rpc("mkt_enablement_check_set", { p_enablement: e.id, p_code: code, p_status: st, p_note: note }); }, "Item atualizado.");
  const decide = async (e: Enab, d: "approve" | "reject") => { const n = d === "reject" ? await promptText("Pedir ajustes / recusar", "Motivo (o profissional verá)", { required: true, multiline: true }) : "Aprovada"; if (n) await act(() => rpc("mkt_enablement_decide", { p_enablement: e.id, p_decision: d, p_note: n }), d === "approve" ? "Habilitação aprovada." : "Cadastro devolvido."); };
  const suspend = async (e: Enab) => { const r = await promptText("Suspender habilitação", "Motivo (o profissional verá; saldo e histórico são preservados)", { required: true }); if (!r) return; const c = await promptText("Canal de resolução", "Para onde o profissional deve ir (e-mail, WhatsApp...)", { required: true }); if (c) await act(() => rpc("mkt_enablement_suspend", { p_enablement: e.id, p_reason: r, p_channel: c }), "Habilitação suspensa."); };
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="mkt-a-enab">
      <Msg m={msg} />
      <p className="text-sm text-muted-foreground max-w-3xl">Matrícula na Academy e parceria ativa são condições separadas da habilitação profissional. Aprovar exige o checklist completo (registro no conselho e identidade conferidos; o aceite dos termos é do próprio profissional). Suspender bloqueia novas compras e aquisições, sem tirar saldo nem histórico.</p>
      <State loading={list.isLoading} error={list.error} empty={list.data?.length === 0} emptyText="Nenhum cadastro enviado ainda." />
      {list.data && list.data.length > 0 && <Table head={["Profissional", "Vínculos", "Registro e atuação", "Checklist", "Situação", "Ações"]}>
        {list.data.map((e) => { const [l, tone] = ST[e.status] ?? [e.status, "neutral" as const]; const ck = (checks.data ?? []).filter((c) => c.enablement_id === e.id); return (
          <tr key={e.id} data-testid="a-enab-row"><Td><span className="font-medium">{e.person?.full_name ?? "—"}</span>{e.submitted_at && <span className="block text-xs text-muted-foreground">enviado em {fmtDate(e.submitted_at)}</span>}</Td>
            <Td><span className="text-xs">{[partners.data?.has(e.person_id) ? "Parceiro ativo" : null, students.data?.has(e.person_id) ? "Aluno Academy" : null].filter(Boolean).join(" + ") || "Nenhum vínculo ativo"}</span></Td>
            <Td><span className="text-sm">{e.council_body} {e.council_number ?? "—"}/{e.council_uf ?? "—"}</span><span className="block text-xs text-muted-foreground">{e.areas.join(", ") || "—"} · {e.service_cities.join(", ") || "—"}</span></Td>
            <Td>{["council_registration", "identity", "terms"].map((c) => { const k = ck.find((x) => x.code === c); const st = k?.status ?? "pending"; return (
              <div key={c} className="flex items-center gap-1 text-xs"><span>{st === "ok" ? "✓" : st === "rejected" ? "✕" : "○"}</span><span>{LABEL[c]}</span>
                {c !== "terms" && ["submitted", "rejected"].includes(e.status) && <span className="inline-flex gap-1 ml-1"><button className="underline" onClick={() => void check(e, c, "ok")}>conferido</button><button className="underline" onClick={() => void check(e, c, "rejected")}>recusar</button></span>}</div>); })}</Td>
            <Td><Badge tone={tone}>{l}</Badge>{e.acquisition_blocked && <span className="block text-xs text-destructive mt-1">Aquisição bloqueada: {e.block_reason}</span>}{e.status === "suspended" && <span className="block text-xs text-muted-foreground mt-1">{e.suspended_reason} · {e.resolution_channel}</span>}</Td>
            <Td><div className="flex flex-wrap gap-1">
              {e.status === "submitted" && <><button className={btnPrimary + " hp-btn-sm"} onClick={() => void decide(e, "approve")} data-testid="a-approve">Aprovar</button><button className={btnGhost + " hp-btn-sm"} onClick={() => void decide(e, "reject")}>Pedir ajustes</button></>}
              {e.status === "approved" && <button className={btnGhost + " hp-btn-sm"} onClick={() => void suspend(e)}>Suspender</button>}
              {e.status === "suspended" && <button className={btnGhost + " hp-btn-sm"} onClick={() => void act(() => rpc("mkt_enablement_reinstate", { p_enablement: e.id }), "Habilitação reativada.")}>Reativar</button>}
              {e.acquisition_blocked && <button className={btnGhost + " hp-btn-sm"} onClick={() => void act(() => rpc("mkt_enablement_block", { p_enablement: e.id, p_blocked: false }), "Bloqueio removido.")}>Remover bloqueio</button>}</div></Td></tr>); })}
      </Table>}
    </div>
  );
};
export default Habilitacoes;
