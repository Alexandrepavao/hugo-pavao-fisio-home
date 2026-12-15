import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Badge, errText, Msg, State, useMsg, btnGhost, btnPrimary, inputCls } from "@/lib/ui";
import { rpc } from "@/features/oportunidades/data";

interface S { module_enabled: boolean; sandbox_payments_enabled: boolean; real_payments_enabled: boolean; academy_benefits_enabled: boolean; default_max_buyers: number; default_validity_days: number; review_window_days: number; policy_status: string; policy_version: number; policy_text: string; chargeback_blocks_acquisition: boolean; review_criteria: { code: string; label: string; active: boolean }[]; infinitepay_handle: string | null }
interface Acc { user_id: string; display_name: string | null }

/** Política comercial (editável e PENDENTE de validação), liga/desliga do módulo e permissão financeira específica. Pagamento real e benefícios da Academy NÃO podem ser ligados aqui: são travas do banco. */
const Politica = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg();
  const s = useQuery({ queryKey: ["mkt-a-settings-full"], queryFn: async () => (await supabase.from("marketplace_settings").select("*").maybeSingle()).data as S | null });
  const perms = useQuery({ queryKey: ["mkt-a-perms"], queryFn: async () => (await supabase.from("marketplace_permissions").select("user_id").eq("permission", "finance").is("revoked_at", null)).data ?? [] });
  const accounts = useQuery({ queryKey: ["mkt-a-accounts"], queryFn: async () => (await supabase.from("user_accounts").select("user_id, display_name").eq("status", "active").order("display_name")).data as Acc[] ?? [] });
  const [handle, setHandle] = useState<string | null>(null);
  const saveHandle = async () => { try { await rpc("mkt_settings_provider_update", { p_handle: handle ?? s.data?.infinitepay_handle ?? "" }); m.ok("Handle da InfinitePay salvo."); setHandle(null); void qc.invalidateQueries({ queryKey: ["mkt-a-settings-full"] }); } catch (e) { m.err(errText(e as { message: string })); } };
  const [f, setF] = useState<{ module: boolean; sandbox: boolean; max: string; days: string; text: string; validated: boolean } | null>(null); const [who, setWho] = useState("");
  useEffect(() => { if (s.data && !f) setF({ module: s.data.module_enabled, sandbox: s.data.sandbox_payments_enabled, max: String(s.data.default_max_buyers), days: String(s.data.default_validity_days), text: s.data.policy_text, validated: s.data.policy_status === "validated" }); }, [s.data, f]);
  const save = async () => { if (!f) return; try { await rpc("mkt_settings_update", { p_module_enabled: f.module, p_sandbox: f.sandbox, p_max_buyers: Number(f.max), p_validity_days: Number(f.days), p_policy_text: f.text, p_policy_validated: f.validated }); m.ok("Configuração salva."); void qc.invalidateQueries({ queryKey: ["mkt-a-settings-full"] }); void qc.invalidateQueries({ queryKey: ["mkt-status"] }); } catch (e) { m.err(errText(e as { message: string })); } };
  const grant = async (id: string, on: boolean) => { try { await rpc("mkt_permission_set", { p_user: id, p_granted: on }); m.ok(on ? "Permissão financeira concedida." : "Permissão financeira revogada."); void qc.invalidateQueries({ queryKey: ["mkt-a-perms"] }); } catch (e) { m.err(errText(e as { message: string })); } };
  const granted = new Set((perms.data ?? []).map((p) => p.user_id)); const name = (id: string) => accounts.data?.find((a) => a.user_id === id)?.display_name ?? id.slice(0, 8);
  return (
    <div className="grid grid-cols-1 gap-6" data-testid="mkt-a-policy">
      <Msg m={msg} />
      <State loading={s.isLoading} error={s.error} />
      {s.data && f && <>
        <section className="hp-card p-4 grid grid-cols-1 gap-3"><div className="flex items-center justify-between"><h2 className="text-lg">Módulo e política comercial</h2><Badge tone={s.data.policy_status === "validated" ? "info" : "gold"}>{s.data.policy_status === "validated" ? `Política validada · v${s.data.policy_version}` : "Política PENDENTE de validação"}</Badge></div>
          <div className="rounded-md p-3 text-[13px] flex gap-2" style={{ background: "hsl(var(--muted))" }}><ShieldAlert size={16} aria-hidden className="shrink-0 mt-0.5" /><span>Pagamento real: <strong>{s.data.real_payments_enabled ? "ligado" : "bloqueado"}</strong>. Benefícios da Academy: <strong>desligados e sem regra de aplicação</strong>. Vendas reais só depois de validar a política e fazer o teste real na InfinitePay.</span></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.module} onChange={(e) => setF({ ...f, module: e.target.checked })} />Módulo HP Oportunidades ligado para esta organização</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.sandbox} onChange={(e) => setF({ ...f, sandbox: e.target.checked })} />Permitir “Simular pagamento (teste)” — só para homologação</label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label htmlFor="pm" className="block text-xs mb-1">Limite padrão de parceiros por oportunidade (1 a 10)</label><input id="pm" type="number" min={1} max={10} className={inputCls} value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></div><div><label htmlFor="pd" className="block text-xs mb-1">Validade padrão da oportunidade (dias)</label><input id="pd" type="number" min={1} className={inputCls} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></div></div>
          <div><label htmlFor="pt" className="block text-xs mb-1">Texto da política comercial</label><textarea id="pt" rows={4} className={inputCls} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.validated} onChange={(e) => setF({ ...f, validated: e.target.checked })} />Política validada pela HP (marcar só após a revisão jurídica e comercial)</label>
          <p className="text-[12px] text-muted-foreground">Critérios de revisão ativos: {s.data.review_criteria.filter((c) => c.active).map((c) => c.label).join("; ")}. Janela para solicitar revisão: {s.data.review_window_days} dias. Chargeback {s.data.chargeback_blocks_acquisition ? "bloqueia novas aquisições até o tratamento" : "não bloqueia aquisições"}.</p>
          <div><button className={btnPrimary} onClick={() => void save()}>Salvar</button></div></section>
        <section className="hp-card p-4 grid grid-cols-1 gap-3" data-testid="mkt-a-infinitepay"><h2 className="text-lg">InfinitePay</h2>
          <p className="text-[13px] text-muted-foreground">Informe a InfiniteTag (handle) da conta que recebe. Não é senha nem segredo. O sinal “$” é retirado automaticamente.</p>
          <div className="flex flex-wrap gap-2 items-end"><div className="grow min-w-[12rem]"><label htmlFor="ip-h" className="block text-xs mb-1">Handle</label><input id="ip-h" className={inputCls} autoComplete="off" value={handle ?? s.data.infinitepay_handle ?? ""} onChange={(e) => setHandle(e.target.value)} /></div><button className={btnPrimary} onClick={() => void saveHandle()} data-testid="ip-handle-save">Salvar handle</button></div>
          <p className="text-[12px] text-muted-foreground">Salvar o handle não abre o pagamento real: a trava é do banco e só é aberta depois do teste de R$ 1,00, por ordem da HP.</p></section>
        <section className="hp-card p-4 grid grid-cols-1 gap-3"><h2 className="text-lg">Permissão financeira do módulo</h2><p className="text-[13px] text-muted-foreground">Ajustes manuais de saldo, reembolso de recarga e tratamento de chargeback exigem esta permissão específica (concedida pelo gestor). Cada ajuste vira um lançamento compensatório com motivo e autor.</p>
          <ul className="grid grid-cols-1 gap-1 text-sm">{[...granted].map((id) => <li key={id} className="flex items-center justify-between border-t border-border pt-1"><span>{name(id)}</span><button className={btnGhost + " hp-btn-sm"} onClick={() => void grant(id, false)}>Revogar</button></li>)}{granted.size === 0 && <li className="text-muted-foreground">Ninguém tem a permissão ainda.</li>}</ul>
          <div className="flex gap-2 items-end"><div className="grow"><label htmlFor="wh" className="block text-xs mb-1">Conceder a</label><select id="wh" className={inputCls} value={who} onChange={(e) => setWho(e.target.value)}><option value="">Selecione um usuário</option>{(accounts.data ?? []).filter((a) => !granted.has(a.user_id)).map((a) => <option key={a.user_id} value={a.user_id}>{a.display_name ?? a.user_id.slice(0, 8)}</option>)}</select></div><button className={btnPrimary} disabled={!who} onClick={() => void grant(who, true)}>Conceder</button></div></section>
      </>}
    </div>
  );
};
export default Politica;
