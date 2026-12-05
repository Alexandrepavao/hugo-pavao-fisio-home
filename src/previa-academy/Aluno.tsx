import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, Briefcase, Check, ChevronDown, ChevronRight, FileText, Gauge, GraduationCap, Home, LayoutGrid, Maximize, PanelRightClose, PanelRightOpen, Pause, Play, Search, SkipForward, UserRound, Users, Volume2, Wrench } from "lucide-react";
import { Arte, AREA_LABEL, BASE, Capa, Continuar, Destaque, Marca, Prateleira, useRolou } from "./parts";
import { aulaAtual, aulasDe, CURSOS, duracao, ETAPAS, gravarAndamento, lerAndamento, minutos, porSlug, progresso, type Andamento } from "./data";

const NAV: { to: string; label: string; curto?: string; icon: typeof Home; end?: boolean; tab?: boolean }[] = [
  { to: `${BASE}/app`, label: "Início", icon: Home, end: true, tab: true },
  { to: `${BASE}/app/formacoes`, label: "Minhas formações", curto: "Formações", icon: GraduationCap, tab: true },
  { to: `${BASE}/app/materiais`, label: "Materiais", icon: FileText, tab: true },
  { to: `${BASE}/app/ferramentas`, label: "Ferramentas", icon: Wrench },
  { to: `${BASE}/app/minha-clinica`, label: "Minha clínica", curto: "Clínica", icon: Briefcase, tab: true },
  { to: `${BASE}/app/acompanhamento`, label: "Acompanhamento", icon: Users },
  { to: `${BASE}/app/conta`, label: "Minha conta e acessos", curto: "Conta", icon: UserRound, tab: true },
];

/** Cabeçalho do aplicativo: onde estou, busca que leva às formações e o menu da conta. */
const Cabecalho = () => {
  const loc = useLocation(); const nav = useNavigate(); const rolou = useRolou(); const [q, setQ] = useState(""); const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { setAberto(false); }, [loc.pathname]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);
  const partes = loc.pathname.replace(`${BASE}/app`, "").split("/").filter(Boolean);
  const curso = partes[0] === "formacao" || partes[0] === "aula" ? porSlug(partes[1]) : undefined;
  const titulo = curso?.titulo ?? NAV.find((i) => i.to === loc.pathname)?.label ?? "Academy";
  const contexto = partes[0] === "aula" ? "Sala de aula" : curso ? AREA_LABEL[curso.area] : "HP Group Academy";
  return (
    <header className="acx-top" data-solid={rolou}>
      <Link to={`${BASE}/app`} className="acx-top-logo" aria-label="Início da Academy"><Marca /></Link>
      <div className="acx-top-ctx"><small>{contexto}</small><b>{titulo}</b></div>
      <form className="acx-top-busca" role="search" onSubmit={(e) => { e.preventDefault(); nav(`${BASE}/app/formacoes?q=${encodeURIComponent(q.trim())}`); }}>
        <Search size={16} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar formação" aria-label="Buscar formação" />
      </form>
      <Link to={`${BASE}/app/formacoes`} className="acx-icon acx-top-lupa" aria-label="Buscar formações"><Search size={18} aria-hidden /></Link>
      <div className="acx-conta" ref={caixa}>
        <button type="button" onClick={() => setAberto((v) => !v)} aria-haspopup="menu" aria-expanded={aberto}><span className="acx-avatar" aria-hidden>PE</span><span className="acx-conta-t"><b>Parceiro de exemplo</b><small>Clínica e Gestão</small></span><ChevronDown size={15} aria-hidden /></button>
        <AnimatePresence>{aberto && <motion.div className="acx-conta-menu" role="menu" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>
          <Link role="menuitem" to={`${BASE}/app/conta`}><UserRound size={16} aria-hidden />Minha conta e acessos</Link>
          <Link role="menuitem" to="/fisio"><LayoutGrid size={16} aria-hidden />Voltar ao Portal HP</Link>
          <Link role="menuitem" to={BASE}><GraduationCap size={16} aria-hidden />Página da Academy</Link>
        </motion.div>}</AnimatePresence>
      </div>
    </header>
  );
};

export const AlunoShell = () => {
  const loc = useLocation(); const reduzido = useReducedMotion();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="acx acx-app">
      <a href="#conteudo" className="acx-skip">Ir para o conteúdo</a>
      <aside className="acx-side" aria-label="Menu da Academy">
        <Link to={`${BASE}/app`} className="acx-logo" aria-label="Início da Academy"><Marca vertical /></Link>
        <nav>{NAV.map((i) => <NavLink key={i.to} to={i.to} end={i.end}><i.icon size={18} aria-hidden /><span>{i.label}</span></NavLink>)}</nav>
        <Link to="/fisio" className="acx-back"><LayoutGrid size={18} aria-hidden /><span>Voltar ao Hub</span></Link>
      </aside>
      <div className="acx-main">
        <Cabecalho />
        <main id="conteudo" tabIndex={-1}>
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: reduzido ? 0 : 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduzido ? 0 : 0.28, ease: "easeOut" }}><Outlet /></motion.div>
        </main>
      </div>
      <nav className="acx-tabs" aria-label="Seções">{NAV.filter((i) => i.tab).map((i) => <NavLink key={i.to} to={i.to} end={i.end}><i.icon size={20} aria-hidden /><span>{i.curto ?? i.label}</span></NavLink>)}</nav>
    </div>
  );
};

export const Inicio = () => {
  const a = lerAndamento();
  const andamento = CURSOS.filter((c) => { const p = progresso(c, a); return p > 0 && p < 100; });
  const destaque = [...andamento, ...CURSOS.filter((c) => !andamento.includes(c) && c.estado === "disponivel")].slice(0, 3);
  return (<>
    <Destaque cursos={destaque} />
    <div className="acx-shelves">
      {andamento.length > 0 && <Continuar cursos={andamento} />}
      <Prateleira titulo="Academy Clínica" verTodos={`${BASE}/app/formacoes?area=clinica`}>{CURSOS.filter((c) => c.area === "clinica").map((c) => <Capa key={c.slug} curso={c} />)}</Prateleira>
      <Prateleira titulo="Academy Gestão" verTodos={`${BASE}/app/formacoes?area=gestao`}>{CURSOS.filter((c) => c.area === "gestao").map((c) => <Capa key={c.slug} curso={c} />)}</Prateleira>
      <section className="acx-offer"><div><p className="acx-eyebrow">Não incluído no seu acesso (exemplo)</p><h2>Acompanhamento de Gestão</h2><p>Mensalidade opcional, separada da formação. As entregas aparecem aqui quando a HP as cadastrar.</p></div><Link to={`${BASE}#planos`} className="acx-btn">Solicitar informações</Link></section>
    </div>
  </>);
};

export const Formacoes = () => {
  const busca = useLocation().search; const par = new URLSearchParams(busca);
  const [area, setArea] = useState(par.get("area") ?? "todas"); const [q, setQ] = useState(par.get("q") ?? "");
  useEffect(() => { const p = new URLSearchParams(busca); setArea(p.get("area") ?? "todas"); setQ(p.get("q") ?? ""); }, [busca]);
  const lista = CURSOS.filter((c) => (area === "todas" || c.area === area) && c.titulo.toLowerCase().includes(q.toLowerCase()));
  return (<div className="acx-page"><h1>Minhas formações</h1>
    <div className="acx-filtros"><label className="acx-busca"><Search size={16} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar formação" aria-label="Buscar formação" /></label>
      {[["todas", "Todas"], ["clinica", "Clínica"], ["gestao", "Gestão"]].map(([k, l]) => <button key={k} type="button" className="acx-chip" aria-pressed={area === k} onClick={() => setArea(k)}>{l}</button>)}</div>
    {lista.length ? <div className="acx-grid">{lista.map((c) => <Capa key={c.slug} curso={c} />)}</div> : <p className="acx-vazio">Nenhuma formação com esse nome.</p>}
  </div>);
};

export const Detalhe = () => {
  const { slug } = useParams(); const c = porSlug(slug); const a = lerAndamento(); const [aberto, setAberto] = useState(0); const reduzido = useReducedMotion();
  if (!c) return <div className="acx-page"><h1>Formação não encontrada</h1><Link to={`${BASE}/app`} className="acx-btn">Voltar ao início</Link></div>;
  const p = progresso(c, a); const atual = aulaAtual(c, a); const breve = c.estado === "em-breve";
  return (<>
    <section className="acx-hero is-detalhe"><div className="acx-hero-media"><Arte curso={c} forma="banner" /></div>
      <div className="acx-hero-text"><Link to={`${BASE}/app`} className="acx-voltar"><ArrowLeft size={16} aria-hidden />Início</Link>
        <p className="acx-eyebrow">{AREA_LABEL[c.area]} · {c.categoria}</p><h1>{c.titulo}</h1><p className="acx-hero-desc">{c.objetivo}</p>
        <p className="acx-meta">{breve ? "Em breve" : `${c.modulos.length} módulos · ${aulasDe(c).length} aulas · ${duracao(minutos(c))}`} · Professor: a cadastrar</p>
        <div className="acx-actions">{!breve && atual && <Link className="acx-btn is-primary" to={`${BASE}/app/aula/${c.slug}/${atual.id}`}><Play size={17} fill="currentColor" aria-hidden />{p === 100 ? "Rever" : p > 0 ? "Continuar estudando" : "Começar"}</Link>}</div>
        {!breve && <div className="acx-prog" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso do curso"><span className="acx-bar"><i style={{ width: `${p}%` }} /></span><b>{p}%</b></div>}
      </div></section>
    <div className="acx-page acx-cols">
      <section><h2>Módulos e aulas</h2>{breve && <p className="acx-vazio">O conteúdo ainda não foi publicado.</p>}
        {c.modulos.map((m, i) => (<div key={m.titulo} className="acx-mod" data-open={aberto === i}>
          <button type="button" onClick={() => setAberto(aberto === i ? -1 : i)} aria-expanded={aberto === i}><span><b>{m.titulo}</b><small>{m.aulas.length} aulas · {duracao(m.aulas.reduce((t, x) => t + x.minutos, 0))}</small></span><ChevronDown size={18} aria-hidden /></button>
          <AnimatePresence initial={false}>{aberto === i && <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: reduzido ? 0 : 0.25 }}>
            {m.aulas.map((x) => <li key={x.id}><Link to={`${BASE}/app/aula/${c.slug}/${x.id}`}><span className="acx-check" data-ok={a.concluidas.includes(x.id)}>{a.concluidas.includes(x.id) ? <Check size={14} aria-hidden /> : x.tipo === "video" ? <Play size={12} fill="currentColor" aria-hidden /> : <FileText size={13} aria-hidden />}</span><span><b>{x.titulo}</b><small>{x.tipo === "video" ? "Vídeo" : "Leitura"} · {x.minutos} min{a.posicao[x.id] && !a.concluidas.includes(x.id) ? ` · assistido ${a.posicao[x.id]}%` : ""}</small></span><ChevronRight size={16} aria-hidden /></Link></li>)}
          </motion.ul>}</AnimatePresence>
        </div>))}
      </section>
      <aside><h2>Materiais</h2>{c.materiais.length ? c.materiais.map((m) => <div key={m} className="acx-mat"><FileText size={16} aria-hidden /><span>{m}</span></div>) : <p className="acx-vazio">Sem materiais cadastrados.</p>}
        <h2>Condições de acesso</h2><p className="acx-nota">{c.area === "clinica" ? "Incluído na assinatura mensal da Academy Clínica." : "Incluído na formação Academy Gestão (pagamento único), pelo prazo definido na oferta."} Exemplo da prévia.</p></aside>
    </div>
  </>);
};

export const Sala = () => {
  const { slug, aula } = useParams(); const c = porSlug(slug); const nav = useNavigate(); const reduzido = useReducedMotion();
  const lista = useMemo(() => (c ? aulasDe(c) : []), [c]); const x = lista.find((l) => l.id === aula) ?? lista[0];
  const [and, setAnd] = useState<Andamento>(lerAndamento); const [toca, setToca] = useState(false); const [painel, setPainel] = useState(true); const [vel, setVel] = useState(1); const [aviso, setAviso] = useState("");
  const pos = and.posicao[x?.id ?? ""] ?? 0; const timer = useRef<number>();
  const salvar = (n: Andamento) => { setAnd(n); gravarAndamento(n); };
  useEffect(() => { setToca(false); setAviso(""); if (c && x) salvar({ ...lerAndamento(), ultima: { ...lerAndamento().ultima, [c.slug]: x.id } }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [x?.id]);
  useEffect(() => { if (!toca || !x) return; timer.current = window.setInterval(() => { setAnd((o) => { const p = Math.min(100, (o.posicao[x.id] ?? 0) + 1 * vel); const n = { ...o, posicao: { ...o.posicao, [x.id]: p } }; gravarAndamento(n); if (p >= 100) setToca(false); return n; }); }, 700); return () => window.clearInterval(timer.current); }, [toca, vel, x]);
  if (!c || !x) return <div className="acx-page"><h1>Aula não encontrada</h1></div>;
  const i = lista.indexOf(x); const prox = lista[i + 1]; const ok = and.concluidas.includes(x.id);
  const concluir = () => { salvar({ ...and, concluidas: ok ? and.concluidas.filter((k) => k !== x.id) : [...and.concluidas, x.id] }); setAviso(ok ? "Aula marcada como não concluída." : "Aula concluída. Progresso salvo."); };
  return (
    <div className="acx-sala" data-painel={painel}>
      <div className="acx-sala-main">
        <div className="acx-sala-top"><Link to={`${BASE}/app/formacao/${c.slug}`} className="acx-voltar"><ArrowLeft size={16} aria-hidden />{c.titulo}</Link><button type="button" className="acx-icon acx-so-desk" onClick={() => setPainel((v) => !v)} aria-label={painel ? "Recolher a lista de aulas" : "Mostrar a lista de aulas"}>{painel ? <PanelRightClose size={18} aria-hidden /> : <PanelRightOpen size={18} aria-hidden />}</button></div>
        <div className="acx-player" data-toca={toca}>
          <Arte curso={c} forma="banner" />
          <button type="button" className="acx-player-big" onClick={() => setToca((v) => !v)} aria-label={toca ? "Pausar" : "Reproduzir"}>{toca ? <Pause size={30} fill="currentColor" aria-hidden /> : <Play size={30} fill="currentColor" aria-hidden />}</button>
          <span className="acx-player-tag">Vídeo demonstrativo · sem áudio</span>
          <div className="acx-player-bar">
            <input type="range" min={0} max={100} value={pos} onChange={(e) => salvar({ ...and, posicao: { ...and.posicao, [x.id]: Number(e.target.value) } })} aria-label="Posição do vídeo" style={{ ["--p" as string]: `${pos}%` }} />
            <div><button type="button" onClick={() => setToca((v) => !v)} aria-label={toca ? "Pausar" : "Reproduzir"}>{toca ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}</button><Volume2 size={18} aria-hidden /><span>{Math.round((pos / 100) * x.minutos)} / {x.minutos} min</span><span className="acx-top-sp" />
              <button type="button" onClick={() => setVel((v) => (v === 1 ? 1.5 : v === 1.5 ? 2 : 1))} aria-label={`Velocidade ${vel} vezes`}><Gauge size={16} aria-hidden />{vel}x</button><button type="button" aria-label="Tela cheia" onClick={(e) => { void e.currentTarget.closest(".acx-player")?.requestFullscreen?.(); }}><Maximize size={17} aria-hidden /></button></div>
          </div>
        </div>
        <div className="acx-aula-info"><p className="acx-eyebrow">Aula {i + 1} de {lista.length}</p><h1>{x.titulo}</h1><p>{x.resumo}</p>
          <div className="acx-actions"><button type="button" className={`acx-btn ${ok ? "is-done" : "is-primary"}`} onClick={concluir} aria-pressed={ok}><Check size={17} aria-hidden />{ok ? "Concluída" : "Concluir aula"}</button>{prox && <button type="button" className="acx-btn" onClick={() => nav(`${BASE}/app/aula/${c.slug}/${prox.id}`)}><SkipForward size={16} aria-hidden />Próxima aula</button>}</div>
          <AnimatePresence>{aviso && <motion.p role="status" className="acx-aviso" initial={{ opacity: 0, y: reduzido ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}><Check size={14} aria-hidden />{aviso}</motion.p>}</AnimatePresence>
          <h2>Materiais</h2>{c.materiais.length ? c.materiais.map((m) => <div key={m} className="acx-mat"><FileText size={16} aria-hidden /><span>{m}</span></div>) : <p className="acx-vazio">Sem materiais nesta aula.</p>}
        </div>
      </div>
      <aside className="acx-sala-lista" aria-label="Módulos e aulas">{c.modulos.map((m) => <details key={m.titulo} open={m.aulas.some((l) => l.id === x.id)}><summary>{m.titulo}<ChevronDown size={16} aria-hidden /></summary>
        {m.aulas.map((l) => <Link key={l.id} to={`${BASE}/app/aula/${c.slug}/${l.id}`} aria-current={l.id === x.id ? "page" : undefined}><span className="acx-check" data-ok={and.concluidas.includes(l.id)}>{and.concluidas.includes(l.id) ? <Check size={13} aria-hidden /> : <Play size={11} fill="currentColor" aria-hidden />}</span><span>{l.titulo}<small>{l.minutos} min</small></span></Link>)}</details>)}</aside>
    </div>
  );
};

export const MinhaClinica = () => {
  const [and, setAnd] = useState<Andamento>(lerAndamento);
  const marcar = (k: string) => { const n = { ...and, tarefas: { ...and.tarefas, [k]: !and.tarefas[k] } }; setAnd(n); gravarAndamento(n); };
  const totalT = ETAPAS.reduce((t, e) => t + e.tarefas.length, 0); const feitas = ETAPAS.reduce((t, e) => t + e.tarefas.filter((_, i) => and.tarefas[`${e.id}-${i}`]).length, 0);
  const cursosG = CURSOS.filter((c) => c.area === "gestao" && c.modulos.length); const pa = Math.round(cursosG.reduce((t, c) => t + progresso(c, and), 0) / cursosG.length);
  const [aberta, setAberta] = useState("pl");
  return (<div className="acx-page"><p className="acx-eyebrow">Academy Gestão</p><h1>Minha clínica</h1><p className="acx-lead">Aplique a formação no seu negócio. Aulas assistidas e tarefas feitas são medidas separadas.</p>
    <div className="acx-duo"><div><span>Aulas assistidas</span><b>{pa}%</b><span className="acx-bar"><i style={{ width: `${pa}%` }} /></span></div><div><span>Execução no negócio</span><b>{feitas} de {totalT} tarefas</b><span className="acx-bar"><i style={{ width: `${Math.round((feitas / totalT) * 100)}%` }} /></span></div></div>
    <ol className="acx-trilha">{ETAPAS.map((e, k) => { const f = e.tarefas.filter((_, i) => and.tarefas[`${e.id}-${i}`]).length; const st = f === 0 ? "Não iniciada" : f === e.tarefas.length ? "Tarefas feitas" : "Em andamento"; return (
      <li key={e.id} data-open={aberta === e.id} data-ok={f === e.tarefas.length}><button type="button" onClick={() => setAberta(aberta === e.id ? "" : e.id)} aria-expanded={aberta === e.id}><i>{f === e.tarefas.length ? <Check size={15} aria-hidden /> : k + 1}</i><span><b>{e.nome}</b><small>{st} · {f}/{e.tarefas.length}</small></span><ChevronDown size={18} aria-hidden /></button>
        {aberta === e.id && <div className="acx-etapa"><p>{e.objetivo}</p>
          <div className="acx-etapa-cols"><div><h3>Tarefas</h3>{e.tarefas.map((t, i) => <label key={t}><input type="checkbox" checked={!!and.tarefas[`${e.id}-${i}`]} onChange={() => marcar(`${e.id}-${i}`)} />{t}</label>)}</div>
            <div><h3>Aulas relacionadas</h3>{e.aulas.map((s) => { const c = porSlug(s)!; return <Link key={s} to={`${BASE}/app/formacao/${s}`} className="acx-mat"><GraduationCap size={16} aria-hidden /><span>{c.titulo}</span></Link>; })}<h3>Materiais</h3>{e.materiais.length ? e.materiais.map((m) => <div key={m} className="acx-mat"><FileText size={16} aria-hidden /><span>{m}</span></div>) : <p className="acx-vazio">Sem materiais.</p>}</div></div></div>}
      </li>); })}</ol>
    <p className="acx-nota">Concluir tarefas não garante abertura nem regularização de uma clínica. Software, ERP, franquia, abertura de empresa e consultoria dependem de ofertas próprias.</p>
  </div>);
};

export const EmBreve = ({ titulo, texto }: { titulo: string; texto: string }) => <div className="acx-page"><h1>{titulo}</h1><p className="acx-vazio">{texto}</p></div>;
