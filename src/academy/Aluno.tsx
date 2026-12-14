import { useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, Briefcase, Check, ChevronDown, ChevronRight, ExternalLink, FileText, GraduationCap, Handshake, Home, LayoutGrid, Lock, LogOut, Play, Search, UserRound, Users, Video } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/auth/AuthProvider";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { Arte, Capa, Continuar, Destaque, Marca, Prateleira, useRolou } from "./parts";
import { AREA_LABEL, PRODUTO_LABEL, TIPO_AULA, useBiblioteca, useCursos, useEquipe, useMeuAcesso, usePortal, visualDe, type Biblioteca, type Curso, type MeuAcesso } from "./data";
import { Avaliacoes, Comunidade } from "./extras";
import Sala from "./Sala";
import MinhaClinica from "./MinhaClinica";
import "./academy.css";

const useMenu = (a: MeuAcesso) => {
  const { hasRole } = useAuth(); const equipe = useEquipe(); const cursos = useCursos();
  const ativo = (area: string) => a.areas.some((x) => x.area === area && x.status === "active");
  const gestao = equipe || ativo("gestao") || !!cursos.data?.some((c) => c.area === "gestao");
  return [
    { to: "/aluno", label: "Início", icon: Home, end: true, tab: true },
    { to: "/aluno/formacoes", label: "Minhas formações", curto: "Formações", icon: GraduationCap, tab: true },
    { to: "/aluno/materiais", label: "Materiais", icon: FileText, tab: true },
    ...(gestao ? [{ to: "/aluno/minha-clinica", label: "Minha clínica", curto: "Clínica", icon: Briefcase, tab: true }] : []),
    ...(equipe || ativo("acompanhamento") ? [{ to: "/aluno/acompanhamento", label: "Acompanhamento", icon: Users }] : []),
    ...(hasRole("partner", "member", "physio") ? [{ to: "/academy/oportunidades", label: "Oportunidades", icon: Handshake }] : []),
    { to: "/aluno/conta", label: "Minha conta e acessos", curto: "Conta", icon: UserRound, tab: true },
  ] as { to: string; label: string; curto?: string; icon: typeof Home; end?: boolean; tab?: boolean }[];
};
type Menu = ReturnType<typeof useMenu>;

/** Cabeçalho do aplicativo: onde estou, busca que leva às formações e o menu da conta. */
const Cabecalho = ({ menu }: { menu: Menu }) => {
  const loc = useLocation(); const nav = useNavigate(); const rolou = useRolou(); const [q, setQ] = useState(""); const [aberto, setAberto] = useState(false);
  const { user, signOut } = useAuth(); const portal = usePortal(); const cursos = useCursos();
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { setAberto(false); }, [loc.pathname]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);
  const partes = loc.pathname.split("/").filter(Boolean).slice(1);
  const curso = partes[0] === "formacao" || partes[0] === "aula" ? cursos.data?.find((c) => c.slug === partes[1]) : undefined;
  const titulo = curso?.title ?? menu.find((i) => i.to === loc.pathname)?.label ?? "Academy";
  const contexto = partes[0] === "aula" ? "Sala de aula" : curso?.area ? AREA_LABEL[curso.area] : "HP Group Academy";
  const iniciais = (user?.email ?? "HP").slice(0, 2).toUpperCase();
  return (
    <header className="acx-top" data-solid={rolou}>
      <Link to="/aluno" className="acx-top-logo" aria-label="Início da Academy"><Marca /></Link>
      <div className="acx-top-ctx"><small>{contexto}</small><b>{titulo}</b></div>
      <form className="acx-top-busca" role="search" onSubmit={(e) => { e.preventDefault(); nav(`/aluno/formacoes?q=${encodeURIComponent(q.trim())}`); }}>
        <Search size={16} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar formação" aria-label="Buscar formação" />
      </form>
      <Link to="/aluno/formacoes" className="acx-icon acx-top-lupa" aria-label="Buscar formações"><Search size={18} aria-hidden /></Link>
      <div className="acx-conta" ref={caixa}>
        <button type="button" onClick={() => setAberto((v) => !v)} aria-haspopup="menu" aria-expanded={aberto} aria-label="Minha conta"><span className="acx-avatar" aria-hidden>{iniciais}</span><span className="acx-conta-t"><b>Minha conta</b><small>{user?.email}</small></span><ChevronDown size={15} aria-hidden /></button>
        <AnimatePresence>{aberto && <motion.div className="acx-conta-menu" role="menu" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>
          <Link role="menuitem" to="/aluno/conta"><UserRound size={16} aria-hidden />Minha conta e acessos</Link>
          <Link role="menuitem" to={portal}><LayoutGrid size={16} aria-hidden />Voltar ao Portal HP</Link>
          <Link role="menuitem" to="/academy"><GraduationCap size={16} aria-hidden />Página da Academy</Link>
          <a role="menuitem" href="#sair" onClick={(e) => { e.preventDefault(); void signOut(); }}><LogOut size={16} aria-hidden />Sair</a>
        </motion.div>}</AnimatePresence>
      </div>
    </header>
  );
};

const Casca = ({ acesso, children }: { acesso: MeuAcesso; children: React.ReactNode }) => {
  const loc = useLocation(); const reduzido = useReducedMotion(); const menu = useMenu(acesso); const portal = usePortal();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="acx acx-app">
      <a href="#conteudo" className="acx-skip">Ir para o conteúdo</a>
      <aside className="acx-side" aria-label="Menu da Academy">
        <Link to="/aluno" className="acx-logo" aria-label="Início da Academy"><Marca vertical /></Link>
        <nav>{menu.map((i) => <NavLink key={i.to} to={i.to} end={i.end}><i.icon size={18} aria-hidden /><span>{i.label}</span></NavLink>)}</nav>
        <Link to={portal} className="acx-back"><LayoutGrid size={18} aria-hidden /><span>Voltar ao Portal</span></Link>
      </aside>
      <div className="acx-main">
        <Cabecalho menu={menu} />
        <main id="conteudo" tabIndex={-1}>
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: reduzido ? 0 : 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduzido ? 0 : 0.28, ease: "easeOut" }}>{children}</motion.div>
        </main>
      </div>
      <nav className="acx-tabs" aria-label="Seções">{menu.filter((i) => i.tab).map((i) => <NavLink key={i.to} to={i.to} end={i.end}><i.icon size={20} aria-hidden /><span>{i.curto ?? i.label}</span></NavLink>)}</nav>
    </div>
  );
};

/** Situação sem conteúdo liberado: suspenso e vencido explicam o que houve; erro de consulta nunca é tratado como "não comprou". */
const Situacao = ({ titulo, texto, repetir }: { titulo: string; texto: string; repetir?: () => void }) => {
  const portal = usePortal();
  return (
    <div className="acx"><div className="acx-estado" role="alert"><Marca /><Lock size={26} aria-hidden /><h1>{titulo}</h1><p>{texto}</p>
      <div className="acx-actions">{repetir && <button type="button" className="acx-btn is-primary" onClick={repetir}>Tentar de novo</button>}<Link to={portal} className="acx-btn">Voltar ao Portal HP</Link><Link to="/academy" className="acx-btn">Página da Academy</Link></div></div></div>
  );
};

const Inicio = ({ b }: { b: Biblioteca }) => {
  const equipe = useEquipe();
  // Trilhas: só as publicadas, e só os cursos delas que a pessoa de fato enxerga (o RLS filtra pelo acesso).
  const trilhas = useQuery({ queryKey: ["academy-trilhas"], queryFn: async () => {
    const { data } = await supabase.from("learning_tracks").select("id, title, description, position, learning_track_courses(position, course:courses(id, title, slug, status))").eq("status", "published").order("position");
    return ((data ?? []) as unknown as { id: string; title: string; description: string | null; learning_track_courses: { position: number; course: { id: string; title: string; slug: string; status: string } | null }[] }[])
      .map((t) => ({ ...t, cursos: t.learning_track_courses.filter((x) => x.course?.status === "published").sort((a, c) => a.position - c.position).map((x) => x.course!) }))
      .filter((t) => t.cursos.length > 0);
  } });
  const destaque = [...b.emAndamento, ...b.cursos.filter((c) => !b.emAndamento.includes(c))].slice(0, 3);
  const grupos: [string, string, Curso[]][] = [["Academy Clínica", "?area=clinica", b.cursos.filter((c) => c.area === "clinica")], ["Academy Gestão", "?area=gestao", b.cursos.filter((c) => c.area === "gestao")], ["Outros cursos", "", b.cursos.filter((c) => !c.area)]];
  const falta = equipe ? [] : (["clinica", "gestao"] as const).filter((a) => !b.cursos.some((c) => c.area === a) && !b.acesso?.areas.some((x) => x.area === a && x.status === "active"));
  return (<>
    {destaque.length ? <Destaque cursos={destaque} b={b} /> : <div className="acx-page"><h1>Sua área na Academy</h1><p className="acx-lead">Seu acesso está ativo, mas ainda não há formação publicada para ele. Quando a HP publicar, ela aparece aqui.</p></div>}
    <div className="acx-shelves">
      {b.emAndamento.length > 0 && <Continuar b={b} />}
      {!!trilhas.data?.length && <section className="acx-shelf" aria-label="Trilhas recomendadas"><div className="acx-shelf-h"><h2>Trilhas recomendadas</h2></div>
        <div className="acx-trilhas">{trilhas.data.map((t) => <div key={t.id} data-testid="trilha"><b>{t.title}</b>{t.description && <p>{t.description}</p>}<ol>{t.cursos.map((c, i) => <li key={c.id}><Link to={`/aluno/formacao/${c.slug}`}>{i + 1}. {c.title}</Link></li>)}</ol></div>)}</div></section>}
      {grupos.filter(([, , l]) => l.length).map(([titulo, q, l]) => <Prateleira key={titulo} titulo={titulo} verTodos={q ? `/aluno/formacoes${q}` : undefined}>{l.map((c) => <Capa key={c.id} curso={c} b={b} />)}</Prateleira>)}
      {falta.map((a) => <section key={a} className="acx-offer"><div><p className="acx-eyebrow">Não incluído no seu acesso</p><h2>{AREA_LABEL[a]}</h2><p>{a === "clinica" ? "Aperfeiçoamento técnico para o atendimento." : "Preparação para conduzir a própria clínica."}</p></div><Link to="/academy#interesse" className="acx-btn">Solicitar informações</Link></section>)}
    </div>
  </>);
};

const Formacoes = ({ b }: { b: Biblioteca }) => {
  const busca = useLocation().search; const par = new URLSearchParams(busca);
  const [area, setArea] = useState(par.get("area") ?? "todas"); const [q, setQ] = useState(par.get("q") ?? "");
  useEffect(() => { const p = new URLSearchParams(busca); setArea(p.get("area") ?? "todas"); setQ(p.get("q") ?? ""); }, [busca]);
  const lista = b.cursos.filter((c) => (area === "todas" || c.area === area) && c.title.toLowerCase().includes(q.toLowerCase()));
  return (<div className="acx-page"><h1>Minhas formações</h1>
    <div className="acx-filtros"><label className="acx-busca"><Search size={16} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar formação" aria-label="Buscar nas minhas formações" /></label>
      {[["todas", "Todas"], ["clinica", "Clínica"], ["gestao", "Gestão"]].map(([k, l]) => <button key={k} type="button" className="acx-chip" aria-pressed={area === k} onClick={() => setArea(k)}>{l}</button>)}</div>
    {lista.length ? <div className="acx-grid">{lista.map((c) => <Capa key={c.id} curso={c} b={b} />)}</div> : <p className="acx-vazio">{b.cursos.length ? "Nenhuma formação com esse filtro." : "Ainda não há formação publicada para o seu acesso."}</p>}
  </div>);
};

const Detalhe = ({ b }: { b: Biblioteca }) => {
  const { slug = "" } = useParams(); const reduzido = useReducedMotion(); const [aberto, setAberto] = useState<string | null>(null); const [aba, setAba] = useState("aulas");
  const c = b.cursos.find((x) => x.slug === slug);
  const modulos = useQuery({ queryKey: ["academy-modulos", c?.id], enabled: !!c, queryFn: async () => ((await supabase.from("course_modules").select("id, title, position").eq("course_id", c!.id).order("position")).data ?? []) as { id: string; title: string }[] });
  if (!c) return <div className="acx-page"><h1>Acesso não disponível</h1><p className="acx-lead">Esta formação pode não estar liberada para você, ter vencido ou sido encerrada. O acesso é conferido no servidor.</p><div className="acx-actions"><Link to="/aluno" className="acx-btn">Voltar ao início</Link><Link to="/academy#interesse" className="acx-btn">Solicitar informações</Link></div></div>;
  const aulas = b.aulasDe(c.id); const p = b.pct(c.id); const { total, feitas } = b.contagem(c.id); const atual = b.retomar(c.id);
  const mods = modulos.data ?? [];
  const soltas = aulas.filter((a) => !a.module_id || !mods.some((m) => m.id === a.module_id));
  const grupos = [...(soltas.length ? [{ id: "_", title: mods.length ? "Geral" : "Aulas", itens: soltas }] : []), ...mods.map((m) => ({ ...m, itens: aulas.filter((a) => a.module_id === m.id) })).filter((g) => g.itens.length)];
  const grupoAberto = aberto ?? grupos.find((g) => g.itens.some((a) => a.id === atual?.id))?.id ?? grupos[0]?.id;
  const materiais = aulas.filter((a) => a.storage_path || a.external_url);
  return (<>
    <section className="acx-hero is-detalhe"><div className="acx-hero-media"><Arte v={visualDe(c)} forma="banner" /></div>
      <div className="acx-hero-text"><Link to="/aluno" className="acx-voltar"><ArrowLeft size={16} aria-hidden />Início</Link>
        <p className="acx-eyebrow">{c.area ? AREA_LABEL[c.area] : "HP Group Academy"}</p><h1>{c.title}</h1>{(c.description || c.tagline) && <p className="acx-hero-desc">{c.description ?? c.tagline}</p>}
        <p className="acx-meta">{aulas.length} {aulas.length === 1 ? "aula" : "aulas"}{mods.length ? ` · ${mods.length} módulos` : ""}{c.instructor ? ` · ${c.instructor}` : ""}</p>
        <div className="acx-actions">{atual && <Link className="acx-btn is-primary" to={`/aluno/aula/${c.slug}/${atual.id}`}><Play size={17} fill="currentColor" aria-hidden />{p === 100 ? "Rever" : feitas > 0 || b.posicao(atual.id) > 0 ? "Continuar estudando" : "Começar"}</Link>}</div>
        {total > 0 && <div className="acx-prog" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso do curso"><span className="acx-bar"><i style={{ width: `${p}%` }} /></span><b>{p}% ({feitas}/{total} aulas)</b></div>}
      </div></section>
    <div className="acx-page">
      <div className="acx-abas" role="tablist">{[["aulas", "Aulas"], ["avaliacao", "Avaliações e certificado"], ["comunidade", "Comunidade"]].map(([k, l]) => <button key={k} type="button" role="tab" className="acx-chip" aria-selected={aba === k} onClick={() => setAba(k)}>{l}</button>)}</div>
      {aba === "aulas" && <div className="acx-cols">
        <section>{!grupos.length && <p className="acx-vazio">O conteúdo ainda não foi publicado.</p>}
          {grupos.map((g) => (<div key={g.id} className="acx-mod" data-open={grupoAberto === g.id}>
            <button type="button" onClick={() => setAberto(grupoAberto === g.id ? "" : g.id)} aria-expanded={grupoAberto === g.id}><span><b>{g.title}</b><small>{g.itens.length} {g.itens.length === 1 ? "aula" : "aulas"}</small></span><ChevronDown size={18} aria-hidden /></button>
            <AnimatePresence initial={false}>{grupoAberto === g.id && <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: reduzido ? 0 : 0.25 }}>
              {g.itens.map((a) => <li key={a.id}><Link to={`/aluno/aula/${c.slug}/${a.id}`}><span className="acx-check" data-ok={b.concluida(a.id)}>{b.concluida(a.id) ? <Check size={14} aria-hidden /> : a.kind === "video" ? <Play size={12} fill="currentColor" aria-hidden /> : a.kind === "live" ? <Video size={13} aria-hidden /> : <FileText size={13} aria-hidden />}</span><span><b>{a.title}</b><small>{TIPO_AULA[a.kind]}{a.starts_at ? ` · ${fmtDateTime(a.starts_at)}` : ""}</small></span><ChevronRight size={16} aria-hidden /></Link></li>)}
            </motion.ul>}</AnimatePresence>
          </div>))}
        </section>
        <aside><h2>Materiais</h2>{materiais.length ? materiais.map((a) => <Link key={a.id} to={`/aluno/aula/${c.slug}/${a.id}`} className="acx-mat"><FileText size={16} aria-hidden /><span>{a.title}</span></Link>) : <p className="acx-vazio">Sem materiais cadastrados.</p>}</aside>
      </div>}
      {aba === "avaliacao" && <Avaliacoes courseId={c.id} />}
      {aba === "comunidade" && <Comunidade courseId={c.id} />}
    </div>
  </>);
};

const Materiais = ({ b }: { b: Biblioteca }) => {
  const grupos = b.cursos.map((c) => ({ c, itens: b.aulasDe(c.id).filter((a) => a.storage_path || a.external_url) })).filter((g) => g.itens.length);
  return (<div className="acx-page"><h1>Materiais</h1><p className="acx-lead">Arquivos e links das formações liberadas para você.</p>
    {!grupos.length && <p className="acx-vazio">Ainda não há materiais publicados.</p>}
    {grupos.map((g) => <section key={g.c.id}><h2>{g.c.title}</h2>{g.itens.map((a) => <Link key={a.id} to={`/aluno/aula/${g.c.slug}/${a.id}`} className="acx-mat">{a.external_url && !a.storage_path ? <ExternalLink size={16} aria-hidden /> : <FileText size={16} aria-hidden />}<span>{a.title}</span></Link>)}</section>)}
  </div>);
};

const Acompanhamento = ({ b }: { b: Biblioteca }) => {
  const itens = useQuery({ queryKey: ["academy-acompanhamento", b.acesso?.person], queryFn: async () => { const { data, error } = await supabase.from("academy_mentoring_items").select("id, title, details, scheduled_at, link").eq("published", true).order("scheduled_at", { ascending: true, nullsFirst: false }); if (error) throw error; return data as { id: string; title: string; details: string | null; scheduled_at: string | null; link: string | null }[]; } });
  const tem = b.acesso?.areas.some((x) => x.area === "acompanhamento" && x.status === "active");
  return (<div className="acx-page"><h1>Acompanhamento de Gestão</h1><p className="acx-lead">Aparece aqui somente o que a HP cadastrar para você.</p>
    {!tem && <p className="acx-vazio">O acompanhamento é opcional e contratado à parte. <Link className="acx-link" to="/academy#interesse">Solicitar informações</Link></p>}
    {itens.error && <p role="alert" className="acx-erro">Não foi possível carregar agora. Atualize a página.</p>}
    {tem && itens.data?.length === 0 && <p className="acx-vazio">A HP ainda não cadastrou atividades.</p>}
    {itens.data?.map((i) => <article key={i.id} className="acx-caixa"><h2>{i.title}</h2>{i.scheduled_at && <small>{fmtDateTime(i.scheduled_at)}</small>}{i.details && <div className="acx-texto"><p>{i.details}</p></div>}{i.link && <a className="acx-link" href={i.link} target="_blank" rel="noopener noreferrer">Abrir link</a>}</article>)}
  </div>);
};

const SITUACAO: Record<string, string> = { active: "Ativo", suspended: "Suspenso", expired: "Vencido", revoked: "Encerrado", scheduled: "Ainda não começou" };
const Conta = ({ b }: { b: Biblioteca }) => {
  const { user } = useAuth(); const portal = usePortal();
  return (<div className="acx-page"><h1>Minha conta e acessos</h1><p className="acx-lead">{user?.email} · é a mesma conta do Portal HP.</p>
    <h2>Produtos</h2>
    {!b.acesso?.areas.length && <p className="acx-vazio">Nenhum produto da Academy nesta conta{b.cursos.length ? "; seus cursos foram liberados individualmente." : "."}</p>}
    {b.acesso?.areas.map((a) => <div key={a.area} className="acx-caixa acx-linha"><div><b>{PRODUTO_LABEL[a.area]}</b><br /><small>{a.valid_until ? `Válido até ${fmtDate(a.valid_until)}` : "Sem data de término cadastrada"}</small></div><span className="acx-selo" data-ok={a.status === "active"} data-alerta={a.status !== "active"}>{SITUACAO[a.status]}</span></div>)}
    <p className="acx-nota">Para alterar, renovar ou cancelar, fale com a HP Group.</p>
    <div className="acx-actions"><Link to={portal} className="acx-btn">Voltar ao Portal HP</Link></div>
  </div>);
};

/** Aplicativo do aluno (/aluno). O que cada pessoa lê é decidido no banco; aqui só se explica a situação. */
export default function Aluno() {
  const acesso = useMeuAcesso(); const equipe = useEquipe();
  if (acesso.isLoading) return <div className="acx acx-carrega" role="status">Conferindo o seu acesso…</div>;
  if (acesso.error || !acesso.data) return <Situacao titulo="Não foi possível consultar o seu acesso" texto="Isso não significa que você não tem acesso. Verifique a conexão e tente de novo." repetir={() => void acesso.refetch()} />;
  const s = acesso.data.state;
  if (!equipe && s === "none") return <Navigate to="/academy?sem=1" replace />;
  if (!equipe && s === "suspended") return <Situacao titulo="Seu acesso está suspenso" texto="O conteúdo fica fechado enquanto a suspensão estiver ativa. Fale com a HP Group para regularizar." />;
  if (!equipe && s === "expired") return <Situacao titulo="Seu acesso venceu" texto="O prazo da oferta contratada terminou. Seu progresso fica guardado. Fale com a HP Group para renovar." />;
  return <Casca acesso={acesso.data}><Telas /></Casca>;
}

const Telas = () => {
  const b = useBiblioteca();
  if (b.carregando) return <div className="acx-carrega" role="status">Carregando…</div>;
  if (b.erro) return <div className="acx-page" role="alert"><h1>Não foi possível carregar</h1><p className="acx-lead">Atualize a página para tentar de novo.</p></div>;
  return (
    <Routes>
      <Route index element={<Inicio b={b} />} />
      <Route path="formacoes" element={<Formacoes b={b} />} />
      <Route path="formacao/:slug" element={<Detalhe b={b} />} />
      <Route path="aula/:slug/:aula" element={<Sala b={b} />} />
      <Route path="materiais" element={<Materiais b={b} />} />
      <Route path="minha-clinica" element={<MinhaClinica b={b} />} />
      <Route path="acompanhamento" element={<Acompanhamento b={b} />} />
      <Route path="conta" element={<Conta b={b} />} />
      <Route path="*" element={<Navigate to="/aluno" replace />} />
    </Routes>
  );
};
