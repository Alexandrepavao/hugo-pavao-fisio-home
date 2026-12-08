import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { fmtDate } from "@/lib/format";
import { btnGhost, btnLink, btnPrimary, errText, inputCls, Msg, PageHead, State, Tabs, useMsg } from "@/lib/ui";
import "./academy-revisao.css";

// Revisão do conteúdo das formações antes da gravação. Só gestores (rota + RLS). O texto vem pronto do banco (carregado por supabase/tools/academy-revisao.mjs,
// que escapa todo o conteúdo); a tela só lê e registra sugestões. O endereço guarda a formação e a aula, para mandar o link de uma aula a outra pessoa.
interface Doc { code: string; track: string; module: number; position: number; module_title: string; title: string; objective: string }
interface Note { id: string; doc_code: string; tab: string; body: string; author_name: string; created_at: string; done_at: string | null; done_by_name: string | null }
const TRACKS: [string, string][] = [["care", "HP Care Academy"], ["gestao", "HP Gestão Academy"]];
const ordem = (d: Doc) => (d.module || 8) * 100 + d.position;
const rotulo = (d: Doc) => (d.module === 0 ? "★" : d.position === 9 ? "✓" : `${d.module}.${d.position}`);

const AcademyRevisao = () => {
  const [params, setParams] = useSearchParams();
  const track = params.get("f") === "gestao" ? "gestao" : "care";
  const code = params.get("aula");
  const docs = useQuery({ queryKey: ["academy-review-docs"], queryFn: async () => {
    const { data, error } = await supabase.from("academy_review_docs").select("code, track, module, position, module_title, title, objective");
    if (error) throw error; return ((data ?? []) as Doc[]).sort((a, b) => ordem(a) - ordem(b));
  } });
  const notes = useQuery({ queryKey: ["academy-review-notes"], queryFn: async () => {
    const { data, error } = await supabase.from("academy_review_notes").select("id, doc_code, tab, body, author_name, created_at, done_at, done_by_name").order("created_at", { ascending: false });
    if (error) throw error; return (data ?? []) as Note[];
  } });
  const doTrack = (docs.data ?? []).filter((d) => d.track === track);
  const doc = doTrack.find((d) => d.code === code);
  const abertas = (notes.data ?? []).filter((n) => !n.done_at);
  const ir = (f: string, aula?: string) => { setParams(aula ? { f, aula } : { f }); window.scrollTo(0, 0); };

  return (<div>
    <PageHead eyebrow="HP Academy" title="Revisão de conteúdo" hint="Leia as aulas antes de gravar e deixe suas sugestões em cada uma. Só os gestores veem esta tela." />
    <Tabs tabs={TRACKS} value={track} onChange={(f) => ir(f)} />
    <State loading={docs.isLoading} error={docs.error ?? notes.error} empty={docs.data?.length === 0} emptyText="O conteúdo ainda não foi carregado." />
    {doc ? <Aula key={doc.code} doc={doc} lista={doTrack} notas={(notes.data ?? []).filter((n) => n.doc_code === doc.code)} ir={(c) => ir(track, c)} />
      : doTrack.length > 0 && <Indice lista={doTrack} abertas={abertas} ir={(c) => ir(track, c)} />}
  </div>);
};

const Indice = ({ lista, abertas, ir }: { lista: Doc[]; abertas: Note[]; ir: (code: string) => void }) => {
  const modulos = [...new Set(lista.map((d) => d.module))];
  const codigos = new Set(lista.map((d) => d.code));
  const daTrilha = abertas.filter((n) => codigos.has(n.doc_code));
  return (<>
    <p className="text-sm text-muted-foreground mb-4" data-testid="rv-resumo">{daTrilha.length === 0 ? "Nenhuma sugestão aberta nesta formação." : `${daTrilha.length} ${daTrilha.length === 1 ? "sugestão aberta" : "sugestões abertas"} nesta formação.`}</p>
    {modulos.map((m) => { const itens = lista.filter((d) => d.module === m); return (
      <section key={m} className="rv-modulo">
        <div><small>{m === 0 ? "Início e fim" : `Módulo ${m}`}</small><h3>{itens[0].module_title}</h3></div>
        <div>{itens.map((d) => { const n = daTrilha.filter((x) => x.doc_code === d.code).length; return (
          <button key={d.code} type="button" className="rv-linha" onClick={() => ir(d.code)}>
            <span className="rv-num">{rotulo(d)}</span><span className="rv-nome">{d.title}</span><span className="rv-qtd">{n > 0 ? `${n} ${n === 1 ? "sugestão" : "sugestões"}` : ""}</span>
          </button>); })}</div>
      </section>); })}
  </>);
};

const Aula = ({ doc, lista, notas, ir }: { doc: Doc; lista: Doc[]; notas: Note[]; ir: (code?: string) => void }) => {
  const [aba, setAba] = useState("0");
  const corpo = useQuery({ queryKey: ["academy-review-doc", doc.code], queryFn: async () => {
    const { data, error } = await supabase.from("academy_review_docs").select("tabs").eq("code", doc.code).single();
    if (error) throw error; return (data as { tabs: [string, string][] }).tabs;
  } });
  const abas = corpo.data ?? [];
  const atual = abas[Number(aba)] ?? abas[0];
  const i = lista.findIndex((d) => d.code === doc.code);
  return (<>
    <button type="button" className={btnLink} onClick={() => ir()}>← Todos os módulos</button>
    <p className="text-sm text-muted-foreground mt-4">{doc.module === 0 ? doc.module_title : `Módulo ${doc.module} · ${doc.module_title}`}</p>
    <h2 className="text-2xl font-extrabold mt-1">{doc.position === 9 || doc.module === 0 ? doc.title : `Aula ${doc.module}.${doc.position} · ${doc.title}`}</h2>
    {doc.objective && <p className="text-sm text-muted-foreground mt-1 mb-4 max-w-2xl">{doc.objective}</p>}
    <State loading={corpo.isLoading} error={corpo.error} />
    {abas.length > 1 && <div className="mt-4"><Tabs tabs={abas.map(([nome], k) => [String(k), nome] as [string, string])} value={aba} onChange={setAba} /></div>}
    {atual && <article className="rv-texto" data-testid="rv-texto" dangerouslySetInnerHTML={{ __html: atual[1] }} />}
    <div className="flex justify-between gap-3 mt-8 pt-4 border-t border-border">
      {i > 0 ? <button type="button" className={btnLink} onClick={() => ir(lista[i - 1].code)}>← Anterior</button> : <span />}
      {i < lista.length - 1 && <button type="button" className={btnLink} onClick={() => ir(lista[i + 1].code)}>Próximo →</button>}
    </div>
    <Sugestoes doc={doc} aba={atual?.[0] ?? "Geral"} notas={notas} />
  </>);
};

const Sugestoes = ({ doc, aba, notas }: { doc: Doc; aba: string; notas: Note[] }) => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [texto, setTexto] = useState(""); const [enviando, setEnviando] = useState(false);
  const atualizar = () => qc.invalidateQueries({ queryKey: ["academy-review-notes"] });
  const enviar = async (e: FormEvent) => {
    e.preventDefault(); if (texto.trim().length < 3) return m.err("Escreva a sugestão.");
    setEnviando(true);
    const { error } = await supabase.rpc("academy_review_note_add", { p_code: doc.code, p_tab: aba, p_body: texto });
    setEnviando(false);
    if (error) m.err(errText(error)); else { setTexto(""); m.ok("Sugestão registrada."); void atualizar(); }
  };
  const resolver = async (n: Note) => {
    const { error } = await supabase.rpc("academy_review_note_done", { p_id: n.id, p_done: !n.done_at });
    if (error) m.err(errText(error)); else void atualizar();
  };
  return (<section className="mt-10 max-w-3xl" aria-labelledby="rv-sug">
    <h3 id="rv-sug" className="text-lg font-bold mb-2">Sugestões desta aula</h3>
    <Msg m={msg} />
    <form onSubmit={enviar} noValidate className="grid gap-2 mb-5">
      <label htmlFor="rv-nova" className="text-xs text-muted-foreground">Nova sugestão sobre “{aba}”</label>
      <textarea id="rv-nova" className={inputCls} rows={3} maxLength={4000} value={texto} onChange={(e) => setTexto(e.target.value)} />
      <button className={`${btnPrimary} w-fit`} disabled={enviando}>Registrar sugestão</button>
    </form>
    {notas.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma sugestão ainda.</p>}
    <ul>{notas.map((n) => (
      <li key={n.id} className="py-3 border-t border-border" data-testid="rv-nota">
        <p className="text-xs text-muted-foreground">{n.author_name} · {fmtDate(n.created_at)} · {n.tab}{n.done_at ? ` · resolvida por ${n.done_by_name}` : ""}</p>
        <p className={`text-sm whitespace-pre-wrap mt-1 ${n.done_at ? "text-muted-foreground line-through" : ""}`}>{n.body}</p>
        <button type="button" className={`${btnGhost} hp-btn-sm mt-2`} onClick={() => resolver(n)}>{n.done_at ? "Reabrir" : "Marcar como resolvida"}</button>
      </li>))}</ul>
  </section>);
};

export default AcademyRevisao;
