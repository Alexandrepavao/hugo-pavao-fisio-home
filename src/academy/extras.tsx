/** Avaliações, certificado e comunidade do curso (mesmas funções do banco de antes, com o visual do app do aluno). O gabarito nunca é enviado ao aluno. */
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { errText } from "@/lib/ui";
import { fmtDate } from "@/lib/format";

const Prova = ({ id, title, pass }: { id: string; title: string; pass: number }) => {
  const [open, setOpen] = useState(false); const [answers, setAnswers] = useState<Record<string, number>>({}); const [res, setRes] = useState<{ score: number; passed: boolean } | null>(null); const [err, setErr] = useState("");
  const q = useQuery({ queryKey: ["quiz", id], enabled: open, queryFn: async () => (await supabase.rpc("quiz_for_student", { p_quiz: id })).data as { questions: { id: string; prompt: string; options: string[] }[] } });
  const submit = async (e: FormEvent) => { e.preventDefault(); setErr(""); const { data, error } = await supabase.rpc("quiz_submit", { p_quiz: id, p_answers: answers }); if (error) setErr(errText(error)); else setRes(data as { score: number; passed: boolean }); };
  return (<div className="acx-caixa"><div className="acx-linha"><span><b>{title}</b> <small>(mínimo {pass}%)</small></span><button type="button" className="acx-btn is-sm" onClick={() => setOpen(!open)}>{open ? "Fechar" : "Fazer avaliação"}</button></div>
    {open && q.data && <form onSubmit={submit}>{q.data.questions.map((qq, i) => <fieldset key={qq.id}><legend>{i + 1}. {qq.prompt}</legend>{qq.options.map((o, j) => <label key={j}><input type="radio" name={qq.id} checked={answers[qq.id] === j} onChange={() => setAnswers({ ...answers, [qq.id]: j })} />{o}</label>)}</fieldset>)}
      <div className="acx-actions"><button type="submit" className="acx-btn is-primary">Enviar respostas</button></div>{err && <p role="alert" className="acx-erro">{err}</p>}
      {res && <p role="status" className="acx-aviso">Nota: {res.score}% — {res.passed ? "aprovado(a)" : "não aprovado(a). Você pode tentar novamente."}</p>}</form>}</div>);
};

export const Avaliacoes = ({ courseId }: { courseId: string }) => {
  const qc = useQueryClient(); const [err, setErr] = useState("");
  const quizzes = useQuery({ queryKey: ["c-quiz", courseId], queryFn: async () => (await supabase.from("quizzes").select("id, title, pass_score").eq("course_id", courseId)).data ?? [] });
  const cert = useQuery({ queryKey: ["c-cert", courseId], queryFn: async () => (await supabase.from("certificates").select("code, issued_at").eq("course_id", courseId).limit(1).maybeSingle()).data });
  const emitir = async () => { setErr(""); const { error } = await supabase.rpc("issue_certificate", { p_course: courseId }); if (error) setErr(errText(error)); else await qc.invalidateQueries({ queryKey: ["c-cert", courseId] }); };
  return (<div>
    {quizzes.data?.length === 0 && <p className="acx-vazio">Esta formação não tem avaliações.</p>}
    {quizzes.data?.map((q) => <Prova key={q.id} id={q.id} title={q.title} pass={q.pass_score} />)}
    <div className="acx-caixa"><h2>Certificado</h2>
      {cert.data ? <p>Certificado <b>{cert.data.code}</b> emitido em {fmtDate(cert.data.issued_at)}.</p> : <><p className="acx-vazio">Exige a conclusão das aulas e a aprovação nas avaliações.</p><button type="button" className="acx-btn is-sm" onClick={emitir}>Emitir certificado</button></>}
      {err && <p role="alert" className="acx-erro">{err}</p>}</div>
  </div>);
};

interface Post { id: string; body: string; created_at: string; author_name: string | null; parent_id: string | null }
export const Comunidade = ({ courseId }: { courseId: string }) => {
  const qc = useQueryClient(); const [err, setErr] = useState(""); const [body, setBody] = useState(""); const [reply, setReply] = useState<string | null>(null); const [rbody, setRbody] = useState("");
  const posts = useQuery({ queryKey: ["c-posts", courseId], queryFn: async () => (await supabase.from("community_posts").select("id, body, created_at, author_name, parent_id").eq("course_id", courseId).order("created_at", { ascending: true }).limit(300)).data as Post[] });
  const send = async (text: string, parent: string | null) => {
    if (!text.trim()) return; setErr(""); const { error } = await supabase.rpc("community_post", { p_course: courseId, p_body: text, p_parent: parent });
    if (error) setErr(errText(error)); else { setBody(""); setRbody(""); setReply(null); await qc.invalidateQueries({ queryKey: ["c-posts", courseId] }); }
  };
  const top = (posts.data ?? []).filter((p) => !p.parent_id).reverse(); const kids = (id: string) => (posts.data ?? []).filter((p) => p.parent_id === id);
  return (<section aria-label="Comunidade do curso">
    <p className="acx-vazio">Espaço de discussão do curso. Não compartilhe dados de pacientes: o acompanhamento individual não acontece aqui.</p>
    {err && <p role="alert" className="acx-erro">{err}</p>}
    <form onSubmit={(e) => { e.preventDefault(); void send(body, null); }} className="acx-caixa"><textarea className="acx-campo" aria-label="Nova discussão" rows={2} placeholder="Compartilhe uma dúvida ou aprendizado…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} /><button type="submit" className="acx-btn is-primary is-sm">Publicar</button></form>
    {posts.data && top.length === 0 && <p className="acx-vazio">Nenhuma discussão ainda.</p>}
    {top.map((p) => (
      <article key={p.id} className="acx-caixa"><small>{p.author_name ?? "Aluno"} · {fmtDate(p.created_at)}</small><div className="acx-texto"><p>{p.body}</p></div>
        {kids(p.id).length > 0 && <ul className="acx-respostas">{kids(p.id).map((k) => <li key={k.id}><small>{k.author_name ?? "Aluno"} · {fmtDate(k.created_at)}</small><div className="acx-texto"><p>{k.body}</p></div></li>)}</ul>}
        {reply === p.id ? <form onSubmit={(e) => { e.preventDefault(); void send(rbody, p.id); }} className="acx-linha"><input className="acx-campo" aria-label="Resposta" autoFocus value={rbody} onChange={(e) => setRbody(e.target.value)} /><button type="submit" className="acx-btn is-sm">Responder</button></form>
          : <button type="button" className="acx-link" onClick={() => { setReply(p.id); setRbody(""); }}>Responder</button>}</article>))}
  </section>);
};
