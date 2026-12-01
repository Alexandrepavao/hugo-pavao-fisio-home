import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDate } from "@/lib/format";
import { Badge, errText, Msg, State, Table, Td, promptText, useMsg, btnGhost, btnPrimary, inputCls } from "@/lib/ui";
import { MODALITY, NUM, rpc, useCatalog } from "@/features/oportunidades/data";

interface Opp { id: string; status: string; origin: string; area: string; modality: string; city: string; state: string; cost_credits: number | null; cost_tier_code: string | null; max_buyers: number; buyers_count: number; audience: string; expires_at: string | null; published_at: string | null; reviewed_at: string | null; is_demo: boolean; created_at: string; closed_reason: string | null }
interface Auth { id: string; opportunity_id: string; authorized_by_name: string; method: string; allow_contact_share: boolean; max_partners: number; expires_at: string | null; revoked_at: string | null }
const ST: Record<string, [string, "neutral" | "info" | "gold" | "warning"]> = { captured: ["Captada", "neutral"], in_review: ["Em revisão", "gold"], approved: ["Aprovada", "info"], published: ["Publicada", "info"], exhausted: ["Esgotada", "neutral"], closed: ["Encerrada", "neutral"], withdrawn: ["Retirada", "warning"] };
const AUD: Record<string, string> = { all: "Todos os habilitados", partners: "Só parceiros", academy: "Só alunos Academy", selected: "Selecionados" };
const METHODS: Record<string, string> = { form: "Formulário", whatsapp: "WhatsApp", email: "E-mail", verbal_registered: "Verbal registrado", consent_form: "Termo de consentimento" };

const Publicacao = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [dlg, setDlg] = useState<null | "new" | { auth: string }>(null); const cat = useCatalog();
  const opps = useQuery({ queryKey: ["mkt-a-opps"], queryFn: async () => (await supabase.from("marketplace_opportunities").select("id, status, origin, area, modality, city, state, cost_credits, cost_tier_code, max_buyers, buyers_count, audience, expires_at, published_at, reviewed_at, is_demo, created_at, closed_reason").order("created_at", { ascending: false }).limit(200)).data as Opp[] ?? [] });
  const auths = useQuery({ queryKey: ["mkt-a-auth"], queryFn: async () => (await supabase.from("opportunity_publication_authorizations").select("id, opportunity_id, authorized_by_name, method, allow_contact_share, max_partners, expires_at, revoked_at")).data as Auth[] ?? [] });
  const settings = useQuery({ queryKey: ["mkt-a-settings"], queryFn: async () => (await supabase.from("marketplace_settings").select("areas, default_max_buyers").maybeSingle()).data });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["mkt-a-opps"] }); void qc.invalidateQueries({ queryKey: ["mkt-a-auth"] }); };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); m.ok(ok); refresh(); } catch (e) { m.err(errText(e as { message: string })); } };
  const status = (id: string, s: string, note?: string) => act(() => rpc("mkt_opp_set_status", { p_id: id, p_status: s, p_note: note ?? null }), "Situação atualizada.");
  const approve = async (id: string) => { const n = await promptText("Registrar revisão", "Quem revisou e o que foi conferido (obrigatório)", { required: true, multiline: true }); if (n) await status(id, "approved", n); };
  const close = async (id: string, s: "closed" | "withdrawn") => { const n = await promptText(s === "closed" ? "Encerrar oportunidade" : "Retirar oportunidade", "Motivo", { required: true }); if (n) await status(id, s, n); };
  const seeContact = async (id: string) => { try { const c = await rpc<{ name: string; phone: string | null; email: string | null }>("mkt_admin_contact", { p_opportunity: id }); m.ok(`Contato (acesso registrado): ${c.name} · ${c.phone ?? "sem telefone"} · ${c.email ?? "sem e-mail"}`); } catch (e) { m.err(errText(e as { message: string })); } };
  const authFor = (id: string) => (auths.data ?? []).filter((a) => a.opportunity_id === id && !a.revoked_at && a.allow_contact_share && (!a.expires_at || new Date(a.expires_at) > new Date()));
  return (
    <div className="grid grid-cols-1 gap-4" data-testid="mkt-a-opps">
      <Msg m={msg} />
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground max-w-2xl">Um lead do CRM <strong>não</strong> vira oportunidade sozinho: cada item passa por captação, revisão, aprovação e publicação, com autorização do paciente registrada. Prontuário não faz parte da aquisição.</p><button className={btnPrimary} onClick={() => setDlg("new")}><Plus size={14} aria-hidden className="mr-1 inline" />Nova oportunidade</button></div>
      <State loading={opps.isLoading} error={opps.error} empty={opps.data?.length === 0} emptyText="Nenhuma oportunidade cadastrada." />
      {opps.data && opps.data.length > 0 && <Table head={["Oportunidade", "Situação", "Custo", "Compradores", "Autorização", "Prazo", "Ações"]} right={[2, 3]}>
        {opps.data.map((o) => { const [l, tone] = ST[o.status] ?? [o.status, "neutral" as const]; const au = authFor(o.id); return (
          <tr key={o.id} data-testid="a-opp-row"><Td><span className="font-medium">{o.area}</span><span className="block text-xs text-muted-foreground">{o.city}/{o.state} · {MODALITY[o.modality]} · {AUD[o.audience]}{o.is_demo && " · demonstração"}</span></Td>
            <Td><Badge tone={tone}>{l}</Badge></Td><Td num>{o.cost_credits ? `${NUM(o.cost_credits)} cr.` : "—"}</Td><Td num>{o.buyers_count}/{o.max_buyers}</Td>
            <Td>{au.length > 0 ? <span className="text-xs">{au[0].authorized_by_name} · {METHODS[au[0].method]} · até {au[0].max_partners} parceiros</span> : <span className="text-xs text-muted-foreground">Sem autorização vigente</span>}</Td>
            <Td>{o.expires_at ? fmtDate(o.expires_at) : "—"}</Td>
            <Td><div className="flex flex-wrap gap-1">
              {o.status === "captured" && <button className={btnGhost + " hp-btn-sm"} onClick={() => void status(o.id, "in_review")}>Enviar à revisão</button>}
              {o.status === "in_review" && <button className={btnGhost + " hp-btn-sm"} onClick={() => void approve(o.id)}>Aprovar</button>}
              {["captured", "in_review", "approved"].includes(o.status) && <button className={btnGhost + " hp-btn-sm"} onClick={() => setDlg({ auth: o.id })}>Registrar autorização</button>}
              {o.status === "approved" && <button className={btnPrimary + " hp-btn-sm"} onClick={() => void status(o.id, "published")} data-testid="a-publish">Publicar</button>}
              {["published", "exhausted"].includes(o.status) && <button className={btnGhost + " hp-btn-sm"} onClick={() => void close(o.id, "closed")}>Encerrar</button>}
              {["approved", "published", "exhausted"].includes(o.status) && <button className={btnGhost + " hp-btn-sm"} onClick={() => void close(o.id, "withdrawn")}>Retirar</button>}
              <button className={btnGhost + " hp-btn-sm"} onClick={() => void seeContact(o.id)}>Ver contato</button></div></Td></tr>); })}
      </Table>}
      {dlg === "new" && <NewOpp areas={(settings.data?.areas as string[] | undefined) ?? []} defMax={settings.data?.default_max_buyers ?? 3} tiers={cat.data?.cost_tiers ?? []} onClose={() => setDlg(null)} onDone={() => { setDlg(null); m.ok("Oportunidade captada. Siga o fluxo: revisão → autorização → aprovação → publicação."); refresh(); }} />}
      {dlg && dlg !== "new" && <AuthDlg id={dlg.auth} onClose={() => setDlg(null)} onDone={() => { setDlg(null); m.ok("Autorização registrada."); refresh(); }} />}
    </div>
  );
};

const NewOpp = ({ areas, defMax, tiers, onClose, onDone }: { areas: string[]; defMax: number; tiers: { code: string; label: string; credits: number }[]; onClose: () => void; onDone: () => void }) => {
  const [f, setF] = useState({ area: "", modality: "presencial", city: "", state: "", region_label: "", summary: "", availability_pref: "", cost_tier_code: "", max_buyers: String(defMax), audience: "all", contact_name: "", phone: "", email: "", address_exact: "", source_opportunity_id: "", is_demo: false });
  const [pub, setPub] = useState<string[]>([]); const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v });
  const save = async () => { setErr(null); try { await rpc("mkt_opp_save", { p_id: null, p: { ...f, max_buyers: Number(f.max_buyers), publishable: pub, source_opportunity_id: f.source_opportunity_id || null, cost_tier_code: f.cost_tier_code || null } }); onDone(); } catch (e) { setErr(errText(e as { message: string })); } };
  const tp = (v: string) => setPub(pub.includes(v) ? pub.filter((x) => x !== v) : [...pub, v]);
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}><DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="new-opp">
      <DialogHeader><DialogTitle>Nova oportunidade</DialogTitle><DialogDescription>Campos públicos (antes da aquisição) e contato protegido. Não inclua dados clínicos nem de prontuário.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div><label htmlFor="n-area" className="block text-xs mb-1">Área de atendimento</label><select id="n-area" className={inputCls} value={f.area} onChange={(e) => set("area", e.target.value)}><option value="">Selecione</option>{areas.map((a) => <option key={a}>{a}</option>)}</select></div>
        <div><label htmlFor="n-mod" className="block text-xs mb-1">Modalidade</label><select id="n-mod" className={inputCls} value={f.modality} onChange={(e) => set("modality", e.target.value)}>{Object.entries(MODALITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="n-city" className="block text-xs mb-1">Cidade</label><input id="n-city" className={inputCls} value={f.city} onChange={(e) => set("city", e.target.value)} /></div>
        <div><label htmlFor="n-uf" className="block text-xs mb-1">UF</label><input id="n-uf" className={inputCls} maxLength={2} value={f.state} onChange={(e) => set("state", e.target.value.toUpperCase())} /></div>
        <div><label htmlFor="n-reg" className="block text-xs mb-1">Região aproximada (ex.: Zona Sul)</label><input id="n-reg" className={inputCls} value={f.region_label} onChange={(e) => set("region_label", e.target.value)} /></div>
        <div><label htmlFor="n-av" className="block text-xs mb-1">Preferência de horário (se autorizada)</label><input id="n-av" className={inputCls} value={f.availability_pref} onChange={(e) => set("availability_pref", e.target.value)} /></div>
        <div className="sm:col-span-2"><label htmlFor="n-sum" className="block text-xs mb-1">Resumo curto, não clínico (até 140 caracteres)</label><input id="n-sum" className={inputCls} maxLength={140} value={f.summary} onChange={(e) => set("summary", e.target.value)} /></div>
        <fieldset className="sm:col-span-2"><legend className="text-xs mb-1">O paciente autorizou exibir antes da aquisição</legend><div className="flex flex-wrap gap-3 text-sm">{[["summary", "Resumo"], ["region", "Região aproximada"], ["availability", "Preferência de horário"]].map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={pub.includes(k)} onChange={() => tp(k)} />{l}</label>)}</div></fieldset>
        <div><label htmlFor="n-cost" className="block text-xs mb-1">Custo (definido pela administração)</label><select id="n-cost" className={inputCls} value={f.cost_tier_code} onChange={(e) => set("cost_tier_code", e.target.value)}><option value="">Defina antes de publicar</option>{tiers.map((t) => <option key={t.code} value={t.code}>{t.label} — {NUM(t.credits)} créditos</option>)}</select></div>
        <div><label htmlFor="n-max" className="block text-xs mb-1">Limite de parceiros (1 = exclusiva)</label><input id="n-max" type="number" min={1} max={10} className={inputCls} value={f.max_buyers} onChange={(e) => set("max_buyers", e.target.value)} /></div>
        <div><label htmlFor="n-aud" className="block text-xs mb-1">Destinatários elegíveis</label><select id="n-aud" className={inputCls} value={f.audience} onChange={(e) => set("audience", e.target.value)}>{Object.entries(AUD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="n-src" className="block text-xs mb-1">Lead de origem no CRM (id, opcional)</label><input id="n-src" className={inputCls} value={f.source_opportunity_id} onChange={(e) => set("source_opportunity_id", e.target.value)} /></div>
        <div><label htmlFor="n-cn" className="block text-xs mb-1">Contato — nome</label><input id="n-cn" className={inputCls} value={f.contact_name} onChange={(e) => set("contact_name", e.target.value)} /></div>
        <div><label htmlFor="n-ph" className="block text-xs mb-1">Telefone</label><input id="n-ph" className={inputCls} value={f.phone} onChange={(e) => set("phone", e.target.value)} /></div>
        <div><label htmlFor="n-em" className="block text-xs mb-1">E-mail</label><input id="n-em" className={inputCls} value={f.email} onChange={(e) => set("email", e.target.value)} /></div>
        <div><label htmlFor="n-ad" className="block text-xs mb-1">Endereço exato (só após aquisição)</label><input id="n-ad" className={inputCls} value={f.address_exact} onChange={(e) => set("address_exact", e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.is_demo} onChange={(e) => set("is_demo", e.target.checked)} />Dado de demonstração (fictício; nunca entra nos indicadores reais)</label>
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      <DialogFooter><button className={btnGhost} onClick={onClose}>Cancelar</button><button className={btnPrimary} onClick={() => void save()} data-testid="new-opp-save">Salvar como captada</button></DialogFooter>
    </DialogContent></Dialog>
  );
};

const AuthDlg = ({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) => {
  const [f, setF] = useState({ by: "", method: "form", evidence: "", max: "3", exp: "" }); const [err, setErr] = useState<string | null>(null);
  const save = async () => { setErr(null); try { await rpc("mkt_opp_authorization_record", { p_opportunity: id, p_by_name: f.by, p_method: f.method, p_evidence: f.evidence, p_allow_contact: true, p_max_partners: Number(f.max), p_expires: f.exp ? new Date(f.exp).toISOString() : null }); onDone(); } catch (e) { setErr(errText(e as { message: string })); } };
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}><DialogContent>
      <DialogHeader><DialogTitle>Autorização de compartilhamento do contato</DialogTitle><DialogDescription>Registre quem autorizou, como e onde está a evidência. O limite de parceiros da autorização deve ser igual ou maior que o da oportunidade.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-1 gap-3">
        <div><label htmlFor="a-by" className="block text-xs mb-1">Quem autorizou (nome)</label><input id="a-by" className={inputCls} value={f.by} onChange={(e) => setF({ ...f, by: e.target.value })} /></div>
        <div><label htmlFor="a-m" className="block text-xs mb-1">Forma da autorização</label><select id="a-m" className={inputCls} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="a-e" className="block text-xs mb-1">Evidência (protocolo, id do formulário, link interno)</label><input id="a-e" className={inputCls} value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3"><div><label htmlFor="a-x" className="block text-xs mb-1">Até quantos parceiros</label><input id="a-x" type="number" min={1} max={10} className={inputCls} value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></div><div><label htmlFor="a-d" className="block text-xs mb-1">Validade (opcional)</label><input id="a-d" type="date" className={inputCls} value={f.exp} onChange={(e) => setF({ ...f, exp: e.target.value })} /></div></div>
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      <DialogFooter><button className={btnGhost} onClick={onClose}>Cancelar</button><button className={btnPrimary} onClick={() => void save()}>Registrar</button></DialogFooter>
    </DialogContent></Dialog>
  );
};
export default Publicacao;
