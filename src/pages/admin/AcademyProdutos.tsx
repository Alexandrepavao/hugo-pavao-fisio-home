/** Administração da HP Group Academy: apresentação do curso, acesso por produto, "Minha clínica" e acompanhamento. Toda regra de permissão é do banco. */
import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { btnGhost, errText, Msg, promptText, State, Table, Td, useMsg } from "@/lib/ui";
import { capaUrl, PRODUTO_LABEL } from "@/academy/data";

type Produto = keyof typeof PRODUTO_LABEL;
const orgId = async () => (await supabase.from("organizations").select("id").single()).data?.id as string;

const Pessoa = ({ id, pessoa, onChange }: { id: string; pessoa: { id: string; full_name: string } | null; onChange: (p: { id: string; full_name: string } | null) => void }) => {
  const [busca, setBusca] = useState("");
  useEffect(() => { if (!pessoa) return; setBusca(""); }, [pessoa]);
  const achadas = useQuery({ queryKey: ["ppl-acad", busca], enabled: busca.length >= 2 && !pessoa, queryFn: async () => (await supabase.from("people").select("id, full_name").ilike("full_name", `%${busca.replace(/[%_]/g, "")}%`).is("merged_into_id", null).limit(6)).data ?? [] });
  return <><input id={id} value={pessoa ? pessoa.full_name : busca} onChange={(e) => { onChange(null); setBusca(e.target.value); }} />{!pessoa && achadas.data?.map((p) => <button type="button" key={p.id} className="block w-full text-left p-2 border border-border hover:bg-muted text-sm" onClick={() => onChange(p)}>{p.full_name}</button>)}</>;
};

export const Apresentacao = ({ courseId, onChanged }: { courseId: string; onChanged: () => void }) => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [busy, setBusy] = useState(false);
  const c = useQuery({ queryKey: ["course-pres", courseId], queryFn: async () => { const { data, error } = await supabase.from("courses").select("area, tagline, instructor, landing, position, cover_path").eq("id", courseId).single(); if (error) throw error; return data; } });
  const salvar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); const txt = (k: string) => String(f.get(k) ?? "").trim() || null;
    const landing = f.get("landing") === "on"; const area = txt("area");
    if (landing && !area) return m.err("Para aparecer na página pública, escolha a área.");
    setBusy(true);
    const { error } = await supabase.from("courses").update({ area, tagline: txt("tagline"), instructor: txt("instructor"), landing, position: Number(f.get("position")) || 0 }).eq("id", courseId);
    setBusy(false); if (error) return m.err(errText(error)); m.ok("Apresentação salva."); void qc.invalidateQueries({ queryKey: ["course-pres", courseId] }); onChanged();
  };
  const capa = async (file: File | undefined) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) return m.err("Envie JPG, PNG ou WebP de até 5 MB.");
    setBusy(true); const antiga = c.data?.cover_path;
    const path = `${courseId}/${crypto.randomUUID()}.${file.type.split("/")[1]}`;
    const up = await supabase.storage.from("academy-covers").upload(path, file);
    if (up.error) { setBusy(false); return m.err("Falha no envio da capa."); }
    const { error } = await supabase.from("courses").update({ cover_path: path }).eq("id", courseId); setBusy(false);
    if (error) return m.err(errText(error));
    if (antiga) void supabase.storage.from("academy-covers").remove([antiga]);
    m.ok("Capa atualizada."); void qc.invalidateQueries({ queryKey: ["course-pres", courseId] }); onChanged();
  };
  if (!c.data) return <State loading={c.isLoading} error={c.error} />;
  return (<><Msg m={msg} />
    <form onSubmit={salvar} className="hp-card p-4 grid gap-3 sm:grid-cols-2">
      <div><label htmlFor="ap-area" className="block text-xs mb-1">Área (produto que libera o curso)</label><select id="ap-area" name="area" defaultValue={c.data.area ?? ""}><option value="">Nenhuma (só liberação por curso)</option><option value="clinica">Academy Clínica</option><option value="gestao">Academy Gestão</option></select></div>
      <div><label htmlFor="ap-prof" className="block text-xs mb-1">Professor(a)</label><input id="ap-prof" name="instructor" maxLength={120} defaultValue={c.data.instructor ?? ""} /></div>
      <div className="sm:col-span-2"><label htmlFor="ap-chamada" className="block text-xs mb-1">Chamada curta (até 160 caracteres)</label><input id="ap-chamada" name="tagline" maxLength={160} defaultValue={c.data.tagline ?? ""} /></div>
      <div><label htmlFor="ap-ordem" className="block text-xs mb-1">Ordem nas prateleiras</label><input id="ap-ordem" name="position" type="number" defaultValue={c.data.position} /></div>
      <label className="flex items-center gap-2 text-sm self-end pb-2"><input type="checkbox" name="landing" defaultChecked={c.data.landing} />Mostrar na página pública da Academy (só quando publicado)</label>
      <button disabled={busy} className="hp-btn hp-btn-primary sm:col-span-2 sm:w-fit">Salvar apresentação</button>
    </form>
    <div className="hp-card p-4 mt-3 flex flex-wrap items-center gap-4">
      {c.data.cover_path ? <img src={capaUrl(c.data.cover_path)!} alt="Capa atual" className="w-24 aspect-[3/4] object-cover rounded" /> : <span className="text-sm text-muted-foreground">Sem capa: o app usa uma foto da HP.</span>}
      <div><label htmlFor="ap-capa" className="block text-xs mb-1">Capa (retrato 3:4, JPG/PNG/WebP até 5 MB; use só imagem autorizada)</label><input id="ap-capa" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => void capa(e.target.files?.[0])} /></div>
    </div></>);
};

const SITUACAO = (a: { revoked_at: string | null; suspended_at: string | null; valid_until: string | null }) => a.revoked_at ? "Revogado" : a.suspended_at ? "Suspenso" : a.valid_until && new Date(a.valid_until) <= new Date() ? "Vencido" : "Ativo";

export const AcessosProduto = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const { hasRole } = useAuth(); const pode = hasRole("manager", "ops_admin");
  const [pessoa, setPessoa] = useState<{ id: string; full_name: string } | null>(null); const [area, setArea] = useState<Produto>("clinica"); const [ate, setAte] = useState(""); const [motivo, setMotivo] = useState("");
  const lista = useQuery({ queryKey: ["academy-access-admin"], enabled: pode, queryFn: async () => { const { data, error } = await supabase.from("academy_access").select("id, area, source, valid_until, suspended_at, revoked_at, person:people(full_name)").order("created_at", { ascending: false }).limit(200); if (error) throw error; return data as unknown as { id: string; area: Produto; source: string; valid_until: string | null; suspended_at: string | null; revoked_at: string | null; person: { full_name: string } }[]; } });
  const produtos = useQuery({ queryKey: ["academy-products-admin"], enabled: pode, queryFn: async () => { const { data, error } = await supabase.from("products").select("id, name, recurrence, validity_days, academy_area, kind, business_line").or("kind.in.(course,mentoring),business_line.eq.academy").order("name"); if (error) throw error; return data; } });
  const recarregar = () => qc.invalidateQueries({ queryKey: ["academy-access-admin"] });
  const conceder = async (e: FormEvent) => {
    e.preventDefault(); if (!pessoa) return m.err("Selecione a pessoa.");
    const { error } = await supabase.rpc("academy_grant", { p_person: pessoa.id, p_area: area, p_valid_until: ate ? new Date(`${ate}T23:59:59`).toISOString() : null, p_reason: motivo });
    if (error) m.err(errText(error)); else { m.ok("Acesso liberado (registrado na auditoria)."); setPessoa(null); setMotivo(""); setAte(""); void recarregar(); }
  };
  const mudar = async (id: string, acao: "suspend" | "resume" | "revoke") => {
    const titulo = { suspend: "Suspender acesso", resume: "Reativar acesso", revoke: "Revogar acesso" }[acao];
    const r = await promptText(titulo, "Motivo", { multiline: true, confirmLabel: titulo.split(" ")[0], danger: acao !== "resume" }); if (!r) return;
    const { error } = await supabase.rpc("academy_access_change", { p_id: id, p_action: acao, p_reason: r });
    if (error) m.err(errText(error)); else { m.ok("Feito. Vale imediatamente."); void recarregar(); }
  };
  const vincular = async (id: string, valor: string) => {
    const { error } = await supabase.from("products").update({ academy_area: valor || null }).eq("id", id);
    if (error) m.err(errText(error)); else { m.ok("Produto atualizado."); void qc.invalidateQueries({ queryKey: ["academy-products-admin"] }); }
  };
  if (!pode) return <p className="text-sm text-muted-foreground">A liberação por produto é feita pela gestão.</p>;
  return (<><Msg m={msg} />
    <form onSubmit={conceder} className="hp-card p-4 mb-4 grid gap-3 sm:grid-cols-5 items-end" noValidate>
      <div><label htmlFor="ac-pessoa" className="block text-xs mb-1">Pessoa</label><Pessoa id="ac-pessoa" pessoa={pessoa} onChange={setPessoa} /></div>
      <div><label htmlFor="ac-produto" className="block text-xs mb-1">Produto</label><select id="ac-produto" value={area} onChange={(e) => setArea(e.target.value as Produto)}>{Object.entries(PRODUTO_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div><label htmlFor="ac-ate" className="block text-xs mb-1">Válido até (opcional)</label><input id="ac-ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></div>
      <div><label htmlFor="ac-motivo" className="block text-xs mb-1">Motivo (obrigatório)</label><input id="ac-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
      <button className={btnGhost}>Liberar produto</button>
    </form>
    <State loading={lista.isLoading} error={lista.error} empty={lista.data?.length === 0} emptyText="Nenhum acesso por produto." />
    {!!lista.data?.length && <Table head={["Pessoa", "Produto", "Origem", "Válido até", "Estado", ""]}>{lista.data.map((a) => { const s = SITUACAO(a); return <tr key={a.id}><Td>{a.person.full_name}</Td><Td>{PRODUTO_LABEL[a.area]}</Td><Td>{a.source === "purchase" ? "Compra" : "Manual"}</Td><Td>{a.valid_until ? fmtDate(a.valid_until) : "Sem limite"}</Td><Td>{s}</Td>
      <Td>{!a.revoked_at && <span className="flex gap-3">{a.suspended_at ? <button className="text-accent text-sm" onClick={() => mudar(a.id, "resume")}>Reativar</button> : <button className="text-accent text-sm" onClick={() => mudar(a.id, "suspend")}>Suspender</button>}<button className="text-destructive text-sm" onClick={() => mudar(a.id, "revoke")}>Revogar</button></span>}</Td></tr>; })}</Table>}
    <h3 className="mt-6 mb-1">Produtos de venda</h3>
    <p className="text-sm text-muted-foreground mb-3">Ao confirmar o pagamento de um produto vinculado, o acesso é concedido conforme a regra e a validade dele (mensal sem validade: 31 dias por pagamento). Preço e cobrança continuam no Financeiro.</p>
    <State loading={produtos.isLoading} error={produtos.error} empty={produtos.data?.length === 0} emptyText="Nenhum produto da Academy cadastrado." />
    {!!produtos.data?.length && <Table head={["Produto", "Cobrança", "Validade", "Libera"]}>{produtos.data.map((p) => <tr key={p.id}><Td>{p.name}</Td><Td>{p.recurrence === "monthly" ? "Mensal" : "Única"}</Td><Td>{p.validity_days ? `${p.validity_days} dias` : "—"}</Td>
      <Td><select aria-label={`Produto da Academy liberado por ${p.name}`} value={p.academy_area ?? ""} onChange={(e) => void vincular(p.id, e.target.value)}><option value="">Nada (só cursos vinculados)</option>{Object.entries(PRODUTO_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Td></tr>)}</Table>}</>);
};

export const MinhaClinicaAdmin = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [titulo, setTitulo] = useState(""); const [novas, setNovas] = useState<Record<string, string>>({});
  const etapas = useQuery({ queryKey: ["clinic-admin"], queryFn: async () => {
    const e = await supabase.from("academy_clinic_steps").select("id, title, objective, course_id, published, position").order("position"); if (e.error) throw e.error;
    const t = await supabase.from("academy_clinic_tasks").select("id, title, step_id, position").order("position"); if (t.error) throw t.error;
    return e.data.map((s) => ({ ...s, tarefas: t.data.filter((x) => x.step_id === s.id) }));
  } });
  const cursos = useQuery({ queryKey: ["courses-for-clinic"], queryFn: async () => (await supabase.from("courses").select("id, title").order("title")).data ?? [] });
  const feito = async (r: PromiseLike<{ error: unknown }>, ok?: string) => { const { error } = await r; if (error) m.err(errText(error as never)); else { if (ok) m.ok(ok); await qc.invalidateQueries({ queryKey: ["clinic-admin"] }); } };
  const novaEtapa = async (e: FormEvent) => { e.preventDefault(); if (titulo.trim().length < 2) return m.err("Informe o nome da etapa."); await feito(supabase.from("academy_clinic_steps").insert({ org_id: await orgId(), title: titulo.trim(), position: (etapas.data?.length ?? 0) + 1 }), "Etapa criada como rascunho."); setTitulo(""); };
  const novaTarefa = async (stepId: string, n: number) => { const t = (novas[stepId] ?? "").trim(); if (t.length < 2) return; await feito(supabase.from("academy_clinic_tasks").insert({ org_id: await orgId(), step_id: stepId, title: t, position: n + 1 })); setNovas((x) => ({ ...x, [stepId]: "" })); };
  return (<><Msg m={msg} />
    <p className="text-sm text-muted-foreground mb-3">O aluno de Gestão vê só as etapas publicadas. As etapas iniciais são uma proposta em rascunho: revise antes de publicar.</p>
    <form onSubmit={novaEtapa} className="hp-card p-4 mb-4 flex flex-wrap gap-3 items-end" noValidate><div><label htmlFor="cl-novo" className="block text-xs mb-1">Nova etapa</label><input id="cl-novo" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></div><button className={btnGhost}>Criar etapa</button></form>
    <State loading={etapas.isLoading} error={etapas.error} empty={etapas.data?.length === 0} emptyText="Nenhuma etapa." />
    <ul className="grid gap-3">{etapas.data?.map((s) => <li key={s.id} className="hp-card p-4" data-testid="etapa">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">{s.title}</p>{s.objective && <p className="text-sm text-muted-foreground">{s.objective}</p>}</div>
        <div className="flex items-center gap-2"><span className="hp-badge">{s.published ? "Publicada" : "Rascunho"}</span><button className={btnGhost + " hp-btn-sm"} onClick={() => void feito(supabase.from("academy_clinic_steps").update({ published: !s.published }).eq("id", s.id), s.published ? "Etapa voltou a rascunho." : "Etapa publicada.")}>{s.published ? "Voltar a rascunho" : "Publicar"}</button></div></div>
      <ul className="mt-3 grid gap-1">{s.tarefas.map((t) => <li key={t.id} className="flex items-center justify-between gap-3 text-sm bg-muted/50 px-3 py-2"><span>{t.title}</span><button className="text-destructive text-xs" onClick={() => void feito(supabase.from("academy_clinic_tasks").delete().eq("id", t.id))}>Remover</button></li>)}</ul>
      <div className="mt-2 flex flex-wrap gap-2 items-center"><input aria-label={`Nova tarefa em ${s.title}`} placeholder="Nova tarefa" value={novas[s.id] ?? ""} onChange={(e) => setNovas((x) => ({ ...x, [s.id]: e.target.value }))} /><button type="button" className={btnGhost + " hp-btn-sm"} onClick={() => void novaTarefa(s.id, s.tarefas.length)}>Adicionar</button>
        <label className="text-xs text-muted-foreground ml-auto flex items-center gap-2">Formação relacionada<select value={s.course_id ?? ""} onChange={(e) => void feito(supabase.from("academy_clinic_steps").update({ course_id: e.target.value || null }).eq("id", s.id))}><option value="">Nenhuma</option>{cursos.data?.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label></div>
    </li>)}</ul></>);
};

export const AcompanhamentoAdmin = () => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const { hasRole } = useAuth(); const pode = hasRole("manager", "ops_admin");
  const [pessoa, setPessoa] = useState<{ id: string; full_name: string } | null>(null); const [titulo, setTitulo] = useState(""); const [detalhes, setDetalhes] = useState(""); const [quando, setQuando] = useState(""); const [link, setLink] = useState("");
  const lista = useQuery({ queryKey: ["mentoring-admin"], enabled: pode, queryFn: async () => { const { data, error } = await supabase.from("academy_mentoring_items").select("id, title, scheduled_at, person:people(full_name)").order("created_at", { ascending: false }); if (error) throw error; return data as unknown as { id: string; title: string; scheduled_at: string | null; person: { full_name: string } | null }[]; } });
  const criar = async (e: FormEvent) => {
    e.preventDefault(); if (titulo.trim().length < 2) return m.err("Informe o título."); if (link && !link.startsWith("https://")) return m.err("O link precisa começar com https://");
    const { error } = await supabase.from("academy_mentoring_items").insert({ org_id: await orgId(), person_id: pessoa?.id ?? null, title: titulo.trim(), details: detalhes.trim() || null, scheduled_at: quando ? new Date(quando).toISOString() : null, link: link || null });
    if (error) m.err(errText(error)); else { m.ok("Atividade cadastrada."); setTitulo(""); setDetalhes(""); setQuando(""); setLink(""); setPessoa(null); void qc.invalidateQueries({ queryKey: ["mentoring-admin"] }); }
  };
  const remover = async (id: string) => { const { error } = await supabase.from("academy_mentoring_items").delete().eq("id", id); if (error) m.err(errText(error)); else void qc.invalidateQueries({ queryKey: ["mentoring-admin"] }); };
  if (!pode) return <p className="text-sm text-muted-foreground">O acompanhamento é cadastrado pela gestão.</p>;
  return (<><Msg m={msg} />
    <p className="text-sm text-muted-foreground mb-3">Só quem tem o produto Acompanhamento de Gestão vê estas atividades.</p>
    <form onSubmit={criar} className="hp-card p-4 mb-4 grid gap-3 sm:grid-cols-2" noValidate>
      <div><label htmlFor="mt-t" className="block text-xs mb-1">Título</label><input id="mt-t" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></div>
      <div><label htmlFor="mt-p" className="block text-xs mb-1">Somente para (em branco: todos do acompanhamento)</label><Pessoa id="mt-p" pessoa={pessoa} onChange={setPessoa} /></div>
      <div className="sm:col-span-2"><label htmlFor="mt-d" className="block text-xs mb-1">Orientação</label><textarea id="mt-d" rows={3} value={detalhes} onChange={(e) => setDetalhes(e.target.value)} /></div>
      <div><label htmlFor="mt-q" className="block text-xs mb-1">Data e hora (opcional)</label><input id="mt-q" type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} /></div>
      <div><label htmlFor="mt-l" className="block text-xs mb-1">Link (opcional, https://…)</label><input id="mt-l" value={link} onChange={(e) => setLink(e.target.value)} /></div>
      <button className="hp-btn hp-btn-primary sm:w-fit">Cadastrar atividade</button>
    </form>
    <State loading={lista.isLoading} error={lista.error} empty={lista.data?.length === 0} emptyText="Nenhuma atividade cadastrada." />
    {!!lista.data?.length && <Table head={["Atividade", "Para", "Quando", ""]}>{lista.data.map((i) => <tr key={i.id}><Td>{i.title}</Td><Td>{i.person?.full_name ?? "Todos"}</Td><Td>{i.scheduled_at ? fmtDateTime(i.scheduled_at) : "—"}</Td><Td><button className="text-destructive text-sm" onClick={() => void remover(i.id)}>Remover</button></Td></tr>)}</Table>}</>);
};
