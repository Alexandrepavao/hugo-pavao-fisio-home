import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, PlugZap, RefreshCw, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Badge, Msg, PageHead, State, btnGhost, btnPrimary, errText, useConfirm } from "@/lib/ui";
import { callFn, useNote, when } from "../marketing/mktApi";
import StorageCard from "./StorageCard";
import BudgetAlertBanner from "./custos/BudgetAlertBanner";

/** HP Chat (WhatsApp Business oficial): estado da integração, conta do número, liberação gradual, teste e fila.
 *  Nenhuma credencial passa pelo navegador: a tela só recebe "configurado / não configurado" e identificadores públicos (App ID, WABA, Phone Number ID). */

interface Variable { name: string; secret: boolean; required: boolean; configured: boolean; value: string | null; invalid: boolean }
interface Account { id: string; unit_id: string; unit: string; phone_number_id: string; waba_id: string; display_phone: string | null; is_test: boolean; active: boolean; rollout: "admins" | "team"; templates: number; templates_eligible: number }
interface Status { variables: Variable[]; webhook_url: string; accounts: Account[]; events: { pending: number; dead: number; last_received_at: string | null } | null }
interface Check { key: string; label: string; ok: boolean; message: string }
interface Fail { status: number; data: { message?: string; error?: string } }

const fail = (r: Fail) => ({ kind: "err" as const, text: r.data.message ?? r.data.error ?? `Falhou (${r.status}).` });

const HpChat = () => {
  const qc = useQueryClient(); const { msg, setMsg } = useNote(); const confirm = useConfirm(); const [busy, setBusy] = useState(""); const [checks, setChecks] = useState<Check[] | null>(null);
  const [f, setF] = useState({ unit: "", phone: "", waba: "", display: "", pipeline: "", test: false });
  const status = useQuery({ queryKey: ["hp-chat", "status"], retry: false, queryFn: async () => { const r = await callFn<Status>("hp-chat", "status", "GET"); if (!r.ok) throw new Error(r.data && (r.data as unknown as Fail["data"]).message || "status"); return r.data; } });
  const units = useQuery({ queryKey: ["hp-chat", "units"], queryFn: async () => ((await supabase.from("units").select("id, name").order("name")).data ?? []) as { id: string; name: string }[] });
  const pipelines = useQuery({ queryKey: ["hp-chat", "pipelines"], queryFn: async () => ((await supabase.from("pipelines").select("id, name, kind").order("name")).data ?? []) as { id: string; name: string; kind: string }[] });
  const reload = () => { void qc.invalidateQueries({ queryKey: ["hp-chat"] }); };
  const s = status.data; const missing = (s?.variables ?? []).filter((v) => v.required && !v.configured);

  const run = async (label: string, fn: () => Promise<{ kind: "ok" | "err"; text: string }>) => {
    setBusy(label); setMsg(null);
    try { setMsg(await fn()); } catch (e) { setMsg({ kind: "err", text: errText(e as Error, "Não foi possível falar com a função do HP Chat.") }); }
    setBusy(""); reload();
  };

  const test = () => run("test", async () => {
    const r = await callFn<{ status: string; checks: Check[] } & Fail["data"]>("hp-chat", "test", "POST"); if (!r.ok) return fail(r);
    setChecks(r.data.checks); return { kind: r.data.status === "connected" ? "ok" : "err", text: r.data.status === "connected" ? "Teste concluído: tudo certo." : "Teste concluído com ressalvas: veja os itens abaixo." };
  });
  const syncTemplates = () => run("templates", async () => { const r = await callFn<{ synced?: number; eligible?: number } & Fail["data"]>("hp-chat", "templates/sync", "POST"); return r.ok ? { kind: "ok", text: `Modelos sincronizados: ${r.data.synced ?? 0} no total, ${r.data.eligible ?? 0} de utilidade aprovados e utilizáveis.` } : fail(r); });
  const processNow = () => run("process", async () => { const r = await callFn<{ processed?: number; failed?: number } & Fail["data"]>("hp-chat", "process", "POST"); return r.ok ? { kind: "ok", text: `Fila processada: ${r.data.processed ?? 0} evento(s), ${r.data.failed ?? 0} com falha.` } : fail(r); });
  const rollout = (a: Account, to: "admins" | "team") => run("rollout", async () => {
    if (to === "team" && !(await confirm("Liberar o HP Chat para a equipe?", "Depois disso, qualquer pessoa do CRM da unidade que participe da conversa poderá enviar mensagens pelo número oficial. Confirme só depois de validar envio e recebimento.", "Liberar para a equipe"))) return { kind: "ok", text: "Nada foi alterado." };
    const { error } = await supabase.rpc("chat_account_rollout_set", { p_account: a.id, p_rollout: to }); if (error) throw error;
    return { kind: "ok", text: to === "team" ? "HP Chat liberado para a equipe desta unidade." : "HP Chat voltou a ser só para administradores." };
  });
  const save = () => run("save", async () => {
    const { error } = await supabase.rpc("chat_account_save", { p_unit: f.unit, p_phone_number_id: f.phone.trim(), p_waba_id: f.waba.trim(), p_display: f.display.trim() || null, p_pipeline: f.pipeline || null, p_test: f.test, p_active: true });
    if (error) throw error; setF({ unit: "", phone: "", waba: "", display: "", pipeline: "", test: false });
    return { kind: "ok", text: "Conta cadastrada. Ela nasce liberada só para administradores." };
  });
  const toggle = (a: Account) => run("toggle", async () => {
    const { error } = await supabase.rpc("chat_account_active_set", { p_account: a.id, p_active: !a.active });
    if (error) throw error; return { kind: "ok", text: a.active ? "Conta desativada: não recebe nem envia." : "Conta reativada." };
  });
  const copy = (t: string) => { void navigator.clipboard?.writeText(t); setMsg({ kind: "ok", text: "Copiado." }); };
  const canSave = !!f.unit && /^\d{8,20}$/.test(f.phone.trim()) && /^\d{8,20}$/.test(f.waba.trim());

  return (
    <div data-testid="hp-chat-admin">
      <PageHead eyebrow="CRM · Comunicação" title="HP Chat" hint="WhatsApp Business oficial dentro das Conversas. As credenciais ficam só nos Secrets do servidor; esta tela mostra apenas se estão configuradas."
        actions={<>
          <button type="button" className={btnGhost} disabled={!!busy || !s} onClick={test} data-testid="chat-test"><PlugZap size={14} aria-hidden /> {busy === "test" ? "Testando…" : "Testar conexão"}</button>
          <button type="button" className={btnGhost} disabled={!!busy || !s || missing.length > 0} onClick={syncTemplates} data-testid="chat-sync-templates"><RefreshCw size={14} aria-hidden /> {busy === "templates" ? "Sincronizando…" : "Sincronizar modelos"}</button>
          <button type="button" className={btnPrimary} disabled={!!busy || !s} onClick={processNow} data-testid="chat-process">{busy === "process" ? "Processando…" : "Processar fila agora"}</button>
        </>} />
      <BudgetAlertBanner />
      <Msg m={msg} />
      <State loading={status.isLoading} error={null} />
      {status.isError && <div className="hp-card p-4 mb-4 text-sm" role="alert" data-testid="chat-fn-missing">Não foi possível consultar a função <code>hp-chat</code>: ela pode não estar publicada neste ambiente ou não aceitar esta origem.</div>}

      {s && (<>
        <section className="hp-card p-5 mb-5" aria-label="Credenciais no servidor" data-testid="chat-vars">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-bold">Credenciais no servidor</h3>
            <Badge tone={missing.length ? "warning" : "success"}>{missing.length ? `${missing.length} faltando` : "completas"}</Badge></div>
          {missing.length > 0 && <p className="text-sm text-muted-foreground mt-2" data-testid="chat-missing">O HP Chat ainda não tem as credenciais no servidor. Cadastre em Supabase → Edge Functions → Secrets: {missing.map((v) => v.name).join(", ")}. Enquanto isso o envio fica desligado e o fluxo manual (“Abrir WhatsApp”) continua igual.</p>}
          <ul className="grid gap-1.5 mt-3 text-sm sm:grid-cols-2">
            {s.variables.map((v) => (
              <li key={v.name} className="flex items-center gap-2" data-testid={`chat-var-${v.name}`}>
                {v.configured ? <CheckCircle2 size={15} style={{ color: "hsl(var(--success))" }} className="shrink-0" aria-label="ok" /> : <XCircle size={15} className={`${v.required ? "text-destructive" : "text-muted-foreground"} shrink-0`} aria-label="pendente" />}
                <code className="text-xs">{v.name}</code>
                <span className="text-xs text-muted-foreground truncate">{v.configured ? (v.secret ? "configurado" : v.value) : v.invalid ? "formato inválido" : v.required ? "não configurado" : "opcional"}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="hp-card p-5 mb-5" aria-label="Webhook" data-testid="chat-webhook">
          <h3 className="text-base font-bold">Webhook da Meta</h3>
          <p className="text-sm text-muted-foreground mt-1">Cole esta URL em Meta → app HP Chat → WhatsApp → Configuração → Webhook, com o mesmo token de verificação que está em <code>WHATSAPP_WEBHOOK_VERIFY_TOKEN</code>, e assine o campo <code>messages</code>.</p>
          <div className="flex flex-wrap items-center gap-2 mt-2"><code className="text-xs break-all rounded bg-muted px-2 py-1" data-testid="chat-webhook-url">{s.webhook_url}</code>
            <button type="button" className={btnGhost} onClick={() => copy(s.webhook_url)}><Copy size={14} aria-hidden /> Copiar</button></div>
          <p className="text-xs text-muted-foreground mt-3">Fila de eventos: {s.events?.pending ?? 0} pendente(s), {s.events?.dead ?? 0} esgotado(s) · último aviso recebido: {when(s.events?.last_received_at)}</p>
        </section>

        {checks && (
          <section className="hp-card p-5 mb-5" aria-label="Resultado do teste" data-testid="chat-checks"><h3 className="text-base font-bold">Resultado do teste</h3>
            <ul className="grid gap-1.5 mt-2 text-sm">{checks.map((c) => <li key={c.key} className="flex items-start gap-2">{c.ok ? <CheckCircle2 size={15} style={{ color: "hsl(var(--success))" }} className="mt-0.5 shrink-0" aria-label="ok" /> : <XCircle size={15} className="text-destructive mt-0.5 shrink-0" aria-label="falhou" />}<span><strong>{c.label}</strong> — {c.message}</span></li>)}</ul></section>
        )}

        <section className="hp-card p-5 mb-5" aria-label="Contas" data-testid="chat-accounts">
          <h3 className="text-base font-bold">Contas de WhatsApp</h3>
          {s.accounts.length === 0 && <p className="text-sm text-muted-foreground mt-2" data-testid="chat-no-account">Nenhuma conta cadastrada. Cadastre o número abaixo para vinculá-lo a uma unidade e a um funil do CRM.</p>}
          <ul className="grid gap-3 mt-3">
            {s.accounts.map((a) => (
              <li key={a.id} className="rounded-lg border border-border p-3 grid gap-2" data-testid="chat-account">
                <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{a.display_phone ?? a.phone_number_id}</strong><span className="text-xs text-muted-foreground">{a.unit}</span>
                  {a.is_test && <Badge tone="warning">teste</Badge>}<Badge tone={a.active ? "success" : "neutral"}>{a.active ? "ativa" : "desativada"}</Badge>
                  <Badge tone={a.rollout === "team" ? "info" : "gold"}>{a.rollout === "team" ? "liberada para a equipe" : "só administradores"}</Badge></div>
                <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-3"><div><dt className="text-muted-foreground">Phone Number ID</dt><dd>{a.phone_number_id}</dd></div><div><dt className="text-muted-foreground">WhatsApp Business Account</dt><dd>{a.waba_id}</dd></div>
                  <div><dt className="text-muted-foreground">Modelos</dt><dd>{a.templates_eligible} utilizável(is) de {a.templates}</dd></div></dl>
                <div className="flex flex-wrap gap-2">
                  {a.rollout === "admins"
                    ? <button type="button" className={btnGhost} disabled={!!busy || !a.active} onClick={() => void rollout(a, "team")} data-testid="chat-rollout-team">Liberar para a equipe</button>
                    : <button type="button" className={btnGhost} disabled={!!busy} onClick={() => void rollout(a, "admins")} data-testid="chat-rollout-admins">Voltar para só administradores</button>}
                  <button type="button" className={btnGhost} disabled={!!busy} onClick={() => void toggle(a)}>{a.active ? "Desativar" : "Reativar"}</button>
                </div>
              </li>
            ))}
          </ul>

          <form className="grid gap-3 mt-5 pt-4 border-t border-border sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (canSave) void save(); }} data-testid="chat-account-form">
            <h4 className="text-sm font-bold sm:col-span-2">Cadastrar ou atualizar um número</h4>
            <label className="grid gap-1 text-sm">Unidade
              <select value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} data-testid="chat-f-unit"><option value="">Escolha…</option>{(units.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
            <label className="grid gap-1 text-sm">Funil dos contatos novos (opcional)
              <select value={f.pipeline} onChange={(e) => setF({ ...f, pipeline: e.target.value })}><option value="">Funil padrão da unidade</option>{(pipelines.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="grid gap-1 text-sm">Phone Number ID<input inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} data-testid="chat-f-phone" /></label>
            <label className="grid gap-1 text-sm">WhatsApp Business Account ID<input inputMode="numeric" value={f.waba} onChange={(e) => setF({ ...f, waba: e.target.value })} data-testid="chat-f-waba" /></label>
            <label className="grid gap-1 text-sm">Número para exibir (opcional)<input value={f.display} placeholder="+55 11 90000-0000" onChange={(e) => setF({ ...f, display: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-sm self-end"><input type="checkbox" checked={f.test} onChange={(e) => setF({ ...f, test: e.target.checked })} />É um número de teste da Meta</label>
            <div className="sm:col-span-2"><button className={btnPrimary} disabled={!!busy || !canSave} data-testid="chat-f-save">{busy === "save" ? "Salvando…" : "Salvar conta"}</button>
              <p className="text-xs text-muted-foreground mt-2">Uma conta nova nasce liberada só para administradores. Receber mensagens funciona para qualquer conta ativa: contatos que escreverem entram no CRM como lead para a equipe da unidade.</p></div>
          </form>
        </section>

        <StorageCard />
      </>)}
    </div>
  );
};

export default HpChat;
