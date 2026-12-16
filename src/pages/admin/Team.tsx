import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth, type AppRole } from "@/auth/AuthProvider";
import { fmtDate } from "@/lib/format";
import { APPS } from "@/components/hp/apps";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { btnDanger, btnGhost, btnPrimary, confirmDialog, promptText, errText, inputCls, Msg, PageHead, State, Table, Td, useMsg } from "@/lib/ui";

interface Member { user_id: string; email: string; display_name: string; status: string; roles: { id: string; role: string; unit_id: string | null; unit: string | null; valid_until: string | null }[] }
const ROLES: Record<string, string> = { manager: "Gestor", ops_admin: "Administrador operacional", unit_manager: "Gestor de unidade", sales: "Comercial", finance: "Financeiro", physio: "Fisioterapeuta", teacher: "Professor/mentor", partner: "Parceiro", member: "Paciente/aluno" };
const ORG_WIDE = ["manager", "ops_admin", "member", "partner"];
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Pacientes e parceiros entram por Pessoas → "Convidar ao portal"; aqui é só a equipe interna. */
const STAFF_ROLES = ["manager", "ops_admin", "unit_manager", "sales", "finance", "physio", "teacher"];

/** Acessos que a gestão pode liberar. Cada acesso é um papel que o banco já respeita (RLS): marcar "Comercial" e "Financeiro" dá exatamente a união dos dois, sem criar permissão nova.
 *  Só o gestor concede Gestor e Administrador operacional; o Administrador operacional abre quase tudo, mas não concede nem retira acessos. */
const ACCESS: { role: string; summary?: string; managerOnly?: boolean }[] = [
  { role: "ops_admin", managerOnly: true, summary: "Administrador: acesso amplo a todas as áreas da operação, em todas as unidades. Não concede nem retira acessos e não cria gestores." },
  { role: "manager", managerOnly: true, summary: "Tudo, inclusive dar e retirar acessos de outras pessoas." },
  { role: "unit_manager" }, { role: "sales" }, { role: "finance" }, { role: "teacher" }, { role: "physio" },
];
const opens = (role: string) => { const l = APPS.filter((a) => a.id !== "hub" && a.roles?.includes(role as AppRole)).map((a) => a.label); if (role === "physio") l.unshift("Portal do fisioterapeuta"); return l; };
/** Escolher Gestor/Administrador substitui os demais (já abrem tudo); os outros acessos se combinam livremente. */
const flip = (list: string[], role: string, exclusive: boolean) => list.includes(role) ? list.filter((r) => r !== role)
  : exclusive && (role === "manager" || role === "ops_admin") ? [role] : [...(exclusive ? list.filter((r) => r !== "manager" && r !== "ops_admin") : list), role];

const AccessPicker = ({ chosen, onToggle, canGrantAdmin, lock }: { chosen: string[]; onToggle: (role: string) => void; canGrantAdmin: boolean; lock?: (role: string) => string | null }) => (
  <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Acessos liberados">
    {ACCESS.filter((a) => canGrantAdmin || !a.managerOnly).map((a) => {
      const why = lock?.(a.role) ?? null; const on = chosen.includes(a.role); const apps = opens(a.role);
      return (
        <label key={a.role} className={`flex items-start gap-2 rounded-md border p-2 text-sm ${on ? "border-primary" : "border-border"}`} style={{ opacity: why ? 0.6 : 1 }}>
          <input type="checkbox" className="mt-1" checked={on} disabled={!!why} onChange={() => onToggle(a.role)} data-testid={`area-${a.role}`} />
          <span><strong>{ROLES[a.role]}</strong><br /><span className="text-xs text-muted-foreground">{a.summary ?? (apps.length ? `Abre: ${apps.join(", ")}.` : "")}{why ? ` ${why}` : ""}</span></span>
        </label>);
    })}
  </div>);

const Team = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg();
  const { hasRole, user } = useAuth(); const isManager = hasRole("manager");
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [phone, setPhone] = useState(""); const [areas, setAreas] = useState<string[]>([]); const [unit, setUnit] = useState(""); const [busy, setBusy] = useState(false);
  const [fisioUser, setFisioUser] = useState(""); const [fisioUnit, setFisioUnit] = useState("");
  const [edit, setEdit] = useState<Member | null>(null); const [editAreas, setEditAreas] = useState<string[]>([]); const [editUnit, setEditUnit] = useState(""); const [editBusy, setEditBusy] = useState(false);
  const team = useQuery({ queryKey: ["team"], queryFn: async () => { const { data, error } = await supabase.rpc("list_team"); if (error) throw error; return data as Member[]; } });
  const units = useQuery({ queryKey: ["units"], queryFn: async () => (await supabase.from("units").select("id, name").eq("active", true)).data ?? [] });
  const invites = useQuery({ queryKey: ["invites"], queryFn: async () => (await supabase.from("invitations").select("id, email, role, expires_at, accepted_at, revoked_at, person:people(full_name)").is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false })).data ?? [] });

  const sendInviteEmail = async (to: string): Promise<boolean> => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return false;
    try {
      const link = `${window.location.origin}/primeiro-acesso`;
      const res = await fetch("/api/send-email", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ template: "invite", to, data: link.startsWith("https://") ? { link } : {} }),
      });
      return res.ok;
    } catch { return false; }
  };

  /** Novo cadastro de acesso (equipe interna): cria o cadastro central em Pessoas (com checagem de duplicidade) e um convite por acesso marcado, todos ligados a ele; fisioterapeuta também ganha o cadastro de profissional.
   *  A pessoa cria a PRÓPRIA senha em "Primeiro acesso" (não existe senha padrão). A autorização é do banco: só gestor concede qualquer papel; administrador operacional não concede gestor/administrador. */
  const register = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return; const nameTrim = name.trim(); const emailTrim = email.trim(); const phoneTrim = phone.trim();
    if (nameTrim.length < 2) return m.err("Informe o nome completo.");
    if (!EMAIL_RE.test(emailTrim)) return m.err("Informe um e-mail válido.");
    if (areas.length === 0) return m.err("Marque ao menos um acesso.");
    if (areas.some((r) => !ORG_WIDE.includes(r)) && !unit) return m.err("Selecione a unidade para os acessos marcados.");
    setBusy(true); let personId: string | undefined;
    try {
      const { data: u } = await supabase.auth.getUser(); const { data: org } = await supabase.from("organizations").select("id").single();
      const cadUnit = unit || units.data?.[0]?.id || null;
      const mk = (force: boolean) => supabase.rpc("create_person", { p_full_name: nameTrim, p_unit_id: cadUnit, p_kinds: ["staff"], p_email: emailTrim, p_phone: phoneTrim || null, p_force: force });
      let r = await mk(false); if (r.error) throw r.error;
      let res = r.data as { status: string; id?: string; candidates?: { full_name: string; visible: boolean }[] };
      if (res.status === "duplicates") {
        const names = (res.candidates ?? []).map((c) => (c.visible ? c.full_name : "cadastro de outra unidade")).slice(0, 4).join(", ");
        if (!(await confirmDialog("Já existe um cadastro parecido", `Encontramos: ${names}. Criar um novo cadastro mesmo assim? Se for a mesma pessoa, cancele e use “Convidar ao portal” em Pessoas.`, "Criar mesmo assim"))) { m.err("Nada foi criado."); return; }
        r = await mk(true); if (r.error) throw r.error; res = r.data as typeof res;
      }
      personId = res.id; if (!personId) throw new Error("Não foi possível criar o cadastro.");
      let linked = false;
      for (const role of areas.filter((x) => x !== "physio")) {
        const inv = await supabase.from("invitations").insert({ org_id: org?.id, email: emailTrim, role, unit_id: ORG_WIDE.includes(role) ? null : unit, person_id: personId, invited_by: u.user?.id }); if (inv.error) throw inv.error;
      }
      if (areas.includes("physio")) {
        const pr = await supabase.from("professionals").insert({ org_id: org?.id, display_name: nameTrim, person_id: personId, active: true }).select("id").single(); if (pr.error) throw pr.error;
        const pu = await supabase.from("professional_units").insert({ professional_id: pr.data.id, unit_id: unit }); if (pu.error) throw pu.error;
        const g = await supabase.rpc("professional_grant_access", { p_professional: pr.data.id, p_email: emailTrim }); if (g.error) throw g.error;
        linked = (g.data as { status: string }).status === "linked";
      }
      setName(""); setEmail(""); setPhone(""); setAreas([]); void qc.invalidateQueries({ queryKey: ["invites"] }); void qc.invalidateQueries({ queryKey: ["team"] });
      if (linked && areas.length === 1) { m.ok(`${nameTrim} já tinha conta: o acesso foi liberado na hora, sem convite.`); return; }
      const sent = await sendInviteEmail(emailTrim);
      m.ok(sent
        ? `Cadastro de ${nameTrim} criado e convite enviado para ${emailTrim}. A pessoa cria a própria senha em “Primeiro acesso”.`
        : `Cadastro de ${nameTrim} criado e convite registrado, mas o envio automático do e-mail não está disponível agora. Peça à pessoa para abrir “Primeiro acesso” com ${emailTrim}, criar a senha e confirmar o e-mail.`);
    } catch (er) { m.err(personId ? `O cadastro de ${nameTrim} foi criado em Pessoas, mas o acesso não: ${errText(er)}` : errText(er)); }
    finally { setBusy(false); }
  };
  const revokeRole = async (id: string) => { if (!(await confirmDialog("Revogar este papel?", "O efeito é imediato: a pessoa perde o acesso vinculado a este papel.", "Revogar", true))) return; const { error } = await supabase.from("role_assignments").update({ revoked_at: new Date().toISOString() }).eq("id", id); if (error) m.err(errText(error)); else { m.ok("Papel revogado."); void qc.invalidateQueries({ queryKey: ["team"] }); } };
  /** Dá o portal do fisioterapeuta a quem JÁ tem conta: cria (ou reaproveita) o cadastro de profissional ligado à conta e usa `professional_grant_access` para o papel na unidade.
   *  Sem o cadastro de profissional o portal do fisioterapeuta nem abre. A avaliação de cada paciente continua exigindo o vínculo assistencial. */
  const grantPhysio = async (userId: string, display: string, mail: string, unitId: string) => {
    const { data: org } = await supabase.from("organizations").select("id").single();
    const have = (await supabase.from("professionals").select("id, professional_units(unit_id)").eq("user_id", userId).limit(1)).data?.[0] as { id: string; professional_units: { unit_id: string }[] } | undefined;
    let id = have?.id;
    if (!id) { const ins = await supabase.from("professionals").insert({ org_id: org?.id, display_name: display, active: true }).select("id").single(); if (ins.error) throw ins.error; id = ins.data.id as string; }
    if (!have?.professional_units?.some((x) => x.unit_id === unitId)) { const pu = await supabase.from("professional_units").insert({ professional_id: id, unit_id: unitId }); if (pu.error) throw pu.error; }
    const r = await supabase.rpc("professional_grant_access", { p_professional: id, p_email: mail }); if (r.error) throw r.error;
  };
  const makePhysio = async (e: FormEvent) => {
    e.preventDefault(); const who = team.data?.find((x) => x.user_id === fisioUser);
    if (!who) return m.err("Escolha a pessoa."); if (!fisioUnit) return m.err("Selecione a unidade onde ela atende.");
    if (who.roles.some((r) => r.role === "physio" && (r.unit_id === fisioUnit || r.unit_id === null))) return m.err(`${who.display_name} já é fisioterapeuta nesta unidade.`);
    if (!(await confirmDialog(`Liberar ${who.display_name} também como fisioterapeuta?`, "A pessoa passa a ter, além do papel atual, o portal do fisioterapeuta (agenda, pacientes e avaliação). Para avaliar um paciente ainda é preciso o vínculo assistencial com ele, e cada acesso fica registrado.", "Liberar"))) return;
    try {
      await grantPhysio(fisioUser, who.display_name, who.email, fisioUnit);
      m.ok(`${who.display_name} agora também é fisioterapeuta. Falta só o vínculo com cada paciente que ela(e) vai atender (Acompanhamento de pacientes → Vínculos assistenciais) e, para a agenda, a disponibilidade em Profissionais.`);
      setFisioUser(""); void qc.invalidateQueries({ queryKey: ["team"] });
    } catch (er) { m.err(errText(er)); }
  };
  const openAccess = (u: Member) => { setEdit(u); setEditAreas([...new Set(u.roles.map((r) => r.role).filter((r) => STAFF_ROLES.includes(r)))]); setEditUnit(""); };
  /** Altera os acessos de quem já tem conta: marcar concede (papel na unidade escolhida, ou em toda a organização), desmarcar revoga na hora. A autorização é do banco (RLS) e cada mudança fica na auditoria. */
  const saveAccess = async () => {
    if (!edit) return; const cur = [...new Set(edit.roles.map((r) => r.role).filter((r) => STAFF_ROLES.includes(r)))];
    const add = editAreas.filter((r) => !cur.includes(r)); const del = cur.filter((r) => !editAreas.includes(r));
    if (!add.length && !del.length) { setEdit(null); return; }
    if (add.some((r) => !ORG_WIDE.includes(r)) && !editUnit) return m.err("Selecione a unidade para os acessos novos.");
    if (editAreas.length === 0 && !edit.roles.some((r) => !STAFF_ROLES.includes(r.role)) && !(await confirmDialog(`Deixar ${edit.display_name} sem nenhum acesso?`, "A pessoa continua com a conta, mas não abre mais nenhuma área até receber um acesso.", "Retirar tudo", true))) return;
    setEditBusy(true);
    try {
      const { data: u } = await supabase.auth.getUser(); const { data: org } = await supabase.from("organizations").select("id").single();
      for (const role of add) {
        if (role === "physio") { await grantPhysio(edit.user_id, edit.display_name, edit.email, editUnit); continue; }
        const ins = await supabase.from("role_assignments").insert({ org_id: org?.id, user_id: edit.user_id, role, unit_id: ORG_WIDE.includes(role) ? null : editUnit, granted_by: u.user?.id }); if (ins.error) throw ins.error;
      }
      for (const role of del) {
        const ids = edit.roles.filter((x) => x.role === role).map((x) => x.id);
        const up = await supabase.from("role_assignments").update({ revoked_at: new Date().toISOString() }).in("id", ids).select("id"); if (up.error) throw up.error;
        if ((up.data ?? []).length !== ids.length) throw new Error(`Sem permissão para retirar o acesso ${ROLES[role]}.`);
      }
      m.ok(`Acessos de ${edit.display_name} atualizados.`); setEdit(null); void qc.invalidateQueries({ queryKey: ["team"] });
    } catch (er) { m.err(errText(er)); void qc.invalidateQueries({ queryKey: ["team"] }); }
    finally { setEditBusy(false); }
  };
  const revokeInvite = async (id: string) => { const { error } = await supabase.from("invitations").update({ revoked_at: new Date().toISOString() }).eq("id", id); error ? m.err(errText(error)) : void qc.invalidateQueries({ queryKey: ["invites"] }); };
  const rename = async (u: Member) => { const n = await promptText("Nome de exibição", "Nome", { defaultValue: u.display_name }); if (!n) return; const { error } = await supabase.from("user_accounts").update({ display_name: n }).eq("user_id", u.user_id); error ? m.err(errText(error)) : void qc.invalidateQueries({ queryKey: ["team"] }); };
  const toggle = async (u: Member) => { const { error } = await supabase.from("user_accounts").update({ status: u.status === "active" ? "suspended" : "active" }).eq("user_id", u.user_id); error ? m.err(errText(error)) : void qc.invalidateQueries({ queryKey: ["team"] }); };
  const editLock = (role: string) => (edit?.user_id === user?.id && (role === "manager" || role === "ops_admin") && editAreas.includes(role) ? "Você não retira o próprio acesso de gestão por aqui." : null);

  return (<div>
    <PageHead eyebrow="Acessos" title="Equipe e acessos" hint="Papéis são atribuídos por escopo (organização ou unidade) e podem ser combinados. Acesso só nasce de convite para e-mail verificado; não há senha padrão." />
    <Msg m={msg} />
    <form onSubmit={register} className="hp-card p-5 mb-6 grid gap-3 sm:grid-cols-6 items-end" noValidate data-testid="team-register">
      <div className="sm:col-span-6"><h2 className="text-base font-semibold">Novo cadastro de acesso</h2><p className="text-sm text-muted-foreground">Para a equipe interna. Escolha o que a pessoa vai acessar; ela recebe o convite por e-mail e cria a própria senha em “Primeiro acesso”. Pacientes e parceiros entram por Pessoas → “Convidar ao portal”.</p></div>
      <div className="sm:col-span-3"><label htmlFor="in" className="block text-xs mb-1">Nome completo</label><input id="in" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></div>
      <div className="sm:col-span-3"><label htmlFor="ie" className="block text-xs mb-1">E-mail da pessoa</label><input id="ie" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></div>
      <div className="sm:col-span-2"><label htmlFor="ip" className="block text-xs mb-1">Telefone (opcional)</label><input id="ip" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" /></div>
      <div className="sm:col-span-4"><label htmlFor="iu" className="block text-xs mb-1">Unidade {areas.length > 0 && areas.every((r) => ORG_WIDE.includes(r)) ? "(não se aplica)" : "(para os acessos por unidade)"}</label><select id="iu" disabled={areas.length > 0 && areas.every((r) => ORG_WIDE.includes(r))} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="">…</option>{units.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
      <div className="sm:col-span-6"><p className="block text-xs mb-1">O que a pessoa acessa (marque um ou mais)</p><AccessPicker chosen={areas} onToggle={(r) => setAreas((l) => flip(l, r, true))} canGrantAdmin={isManager} /></div>
      <button className="hp-btn hp-btn-primary sm:col-span-2 sm:w-fit" disabled={busy} data-testid="team-register-btn">{busy ? "Cadastrando…" : "Cadastrar e enviar convite"}</button></form>
    {invites.data && invites.data.length > 0 && <section className="mb-8"><h2 className="text-xl mb-2">Convites abertos</h2><Table head={["Nome", "E-mail", "Papel", "Expira em", ""]}>{invites.data.map((i) => <tr key={i.id}><Td>{(i as unknown as { person?: { full_name?: string } | null }).person?.full_name ?? "—"}</Td><Td>{i.email}</Td><Td>{ROLES[i.role]}</Td><Td>{fmtDate(i.expires_at)}</Td><Td><button className={btnDanger + " hp-btn-sm"} onClick={() => revokeInvite(i.id)}>Revogar</button></Td></tr>)}</Table></section>}
    {team.data && team.data.length > 0 && <form onSubmit={makePhysio} className="hp-card p-5 mb-6 grid gap-3 sm:grid-cols-3 items-end" noValidate data-testid="team-make-physio">
      <div className="sm:col-span-3"><h2 className="text-base font-semibold">Gestor (ou outra pessoa da equipe) que também atende como fisioterapeuta</h2><p className="text-sm text-muted-foreground">A pessoa continua com o papel que já tem e ganha o portal do fisioterapeuta, onde faz a avaliação e monta o plano dos pacientes com quem tem vínculo.</p></div>
      <div><label htmlFor="fp" className="block text-xs mb-1">Pessoa</label><select id="fp" value={fisioUser} onChange={(e) => setFisioUser(e.target.value)}><option value="">…</option>{team.data.filter((u) => u.status === "active").map((u) => <option key={u.user_id} value={u.user_id}>{u.display_name} ({u.email})</option>)}</select></div>
      <div><label htmlFor="fu" className="block text-xs mb-1">Unidade onde atende</label><select id="fu" value={fisioUnit} onChange={(e) => setFisioUnit(e.target.value)}><option value="">…</option>{units.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
      <button className="hp-btn hp-btn-primary sm:w-fit" data-testid="team-make-physio-btn">Liberar como fisioterapeuta</button></form>}
    <h2 className="text-xl mb-2">Pessoas com acesso</h2>
    <State loading={team.isLoading} error={team.error} empty={team.data?.length === 0} emptyText="Ninguém com acesso." />
    {team.data && team.data.length > 0 && <Table head={["Pessoa", "Papéis", "Estado", ""]}>{team.data.map((u) => <tr key={u.user_id} data-testid="team-row"><Td><strong>{u.display_name}</strong><br /><span className="text-sm text-muted-foreground">{u.email}</span></Td>
      <Td><ul className="space-y-1">{u.roles.map((r) => <li key={r.id} className="text-sm">{ROLES[r.role]}{r.unit ? ` · ${r.unit}` : " · todas as unidades"} <button className="text-destructive ml-1" onClick={() => revokeRole(r.id)} aria-label={`Revogar ${ROLES[r.role]}`}>×</button></li>)}</ul></Td>
      <Td>{u.status === "active" ? "Ativo" : "Suspenso"}</Td><Td><button className={btnGhost + " hp-btn-sm mr-1"} onClick={() => openAccess(u)} data-testid="team-access">Acessos</button><button className={btnGhost + " hp-btn-sm mr-1"} onClick={() => rename(u)}>Renomear</button><button className={btnGhost + " hp-btn-sm"} onClick={() => toggle(u)}>{u.status === "active" ? "Suspender" : "Reativar"}</button></Td></tr>)}</Table>}
    <Dialog open={!!edit} onOpenChange={(o) => { if (!o) setEdit(null); }}>
      <DialogContent className="max-w-2xl" data-testid="team-access-dialog">
        <DialogHeader><DialogTitle>Acessos de {edit?.display_name}</DialogTitle><DialogDescription>Marque o que a pessoa passa a acessar e desmarque o que ela deixa de acessar. Vale na hora e fica registrado. Para trocar a unidade de um acesso, desmarque e marque de novo.</DialogDescription></DialogHeader>
        <AccessPicker chosen={editAreas} onToggle={(r) => setEditAreas((l) => flip(l, r, false))} canGrantAdmin={isManager} lock={editLock} />
        {editAreas.some((r) => !ORG_WIDE.includes(r) && !(edit?.roles ?? []).some((x) => x.role === r)) && <div><label htmlFor="eu" className="block text-xs mb-1">Unidade dos acessos novos</label><select id="eu" value={editUnit} onChange={(e) => setEditUnit(e.target.value)}><option value="">…</option>{units.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
        {(edit?.roles ?? []).some((r) => !STAFF_ROLES.includes(r.role)) && <p className="text-xs text-muted-foreground">Também tem: {[...new Set((edit?.roles ?? []).filter((r) => !STAFF_ROLES.includes(r.role)).map((r) => ROLES[r.role]))].join(", ")} (não muda aqui).</p>}
        <DialogFooter><button type="button" className={btnGhost} onClick={() => setEdit(null)}>Cancelar</button><button type="button" className={btnPrimary} disabled={editBusy} onClick={() => void saveAccess()} data-testid="team-access-save">{editBusy ? "Salvando…" : "Salvar acessos"}</button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>);
};
export default Team;
