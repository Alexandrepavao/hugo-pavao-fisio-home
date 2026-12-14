import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CircleDashed, CircleCheck, CircleX, Coins, FileCheck2, Handshake, PhoneCall, ShieldAlert, Wallet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Badge, EmptyState, errText, Msg, useMsg, btnGhost, btnPrimary } from "@/lib/ui";
import { AVAIL, MODALITY, REASON_TEXT, rpc, type MyStatus } from "./data";

const STEPS = [
  { icon: FileCheck2, t: "1. Habilitação", d: "Envie seu registro profissional e aceite os termos. A HP confere e aprova." },
  { icon: Coins, t: "2. Créditos", d: "Compre um pacote de créditos. O saldo só é liberado após a confirmação do pagamento." },
  { icon: Handshake, t: "3. Escolha", d: "Veja oportunidades compatíveis com você — sem dados de contato — e confirme o desbloqueio." },
  { icon: PhoneCall, t: "4. Contato", d: "O contato é liberado e entra no seu CRM privado. O acesso ao contato não garante contratação." },
];

/** Palavras que identificam conteúdos da Academy sobre o tema; só mostramos o que EXISTE publicado (nada é prometido). */
const THEME = /atendimento|comercial|avalia[cç][aã]o|proposta|acompanhamento/i;

const StatusPill = ({ s }: { s: MyStatus }) => {
  const m: Record<string, ["neutral" | "info" | "gold" | "warning" | "danger", string]> = { none: ["neutral", "Cadastro não enviado"], draft: ["neutral", "Rascunho"], submitted: ["gold", "Em análise pela HP"], approved: ["info", "Habilitado"], rejected: ["warning", "Ajustes solicitados"], suspended: ["danger", "Suspensa"] };
  const [tone, label] = m[s.enablement_status]; return <Badge tone={tone}>{label}</Badge>;
};

export const Inicio = ({ status }: { status: MyStatus }) => {
  const qc = useQueryClient(); const [msg, m] = useMsg();
  const e = status.enablement; const editable = ["none", "draft", "rejected"].includes(status.enablement_status);
  const courses = useQuery({ queryKey: ["mkt-theme-courses"], queryFn: async () => ((await supabase.from("courses").select("id, title, slug, description").eq("status", "published")).data ?? []).filter((c) => THEME.test(`${c.title} ${c.description ?? ""}`)) });
  return (
    <div className="grid grid-cols-1 gap-6">
      <Msg m={msg} />
      <section aria-labelledby="como" className="grid grid-cols-1 gap-3">
        <h2 id="como" className="text-lg">Como funciona</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s) => <div key={s.t} className="hp-card p-4"><s.icon size={20} aria-hidden className="text-accent mb-2" /><p className="font-semibold text-sm">{s.t}</p><p className="text-[13px] text-muted-foreground mt-1">{s.d}</p></div>)}
        </div>
        <p className="text-[12px] text-muted-foreground">Matrícula na Academy <strong>não</strong> equivale à habilitação profissional: são etapas separadas. Compra de créditos não é pagamento de tratamento de paciente.</p>
      </section>

      <section aria-labelledby="hab" className="hp-card p-5 grid grid-cols-1 gap-4" data-testid="mkt-habilitacao">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="hab" className="text-lg">Sua habilitação</h2><StatusPill s={status} /></div>
        {status.enablement_status === "suspended" && e && (
          <div role="alert" className="rounded-lg border border-border p-3 text-sm flex gap-2" style={{ background: "hsl(var(--muted))" }}><ShieldAlert size={18} aria-hidden className="shrink-0 mt-0.5" />
            <div><p className="font-medium">Habilitação suspensa: novas compras e aquisições estão bloqueadas.</p><p className="text-muted-foreground">Motivo: {e.suspended_reason}. Para resolver: {e.resolution_channel}.</p><p className="text-muted-foreground">Seu saldo e seu histórico estão preservados.</p></div></div>
        )}
        {status.enablement_status === "rejected" && e?.decision_note && <p className="text-sm" role="alert">Observação da HP: {e.decision_note}</p>}
        {status.reasons.filter((r) => !["no_enablement", "enablement_pending", "enablement_rejected", "suspended"].includes(r)).map((r) => <p key={r} className="text-sm text-muted-foreground" role="note">{REASON_TEXT[r] ?? r}</p>)}
        <ul className="grid grid-cols-1 gap-2" aria-label="Checklist de habilitação">
          {status.checklist.map((c) => (
            <li key={c.code} className="flex items-start gap-2 text-sm">
              {c.status === "ok" ? <CircleCheck size={18} aria-hidden className="text-primary shrink-0" /> : c.status === "rejected" ? <CircleX size={18} aria-hidden className="text-destructive shrink-0" /> : <CircleDashed size={18} aria-hidden className="text-muted-foreground shrink-0" />}
              <span><span className="sr-only">{c.status === "ok" ? "Concluído: " : c.status === "rejected" ? "Recusado: " : "Pendente: "}</span>{c.label}{c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}</span>
            </li>))}
        </ul>
        {e && !editable && <p className="text-[13px] text-muted-foreground">Registro {e.council_body} {e.council_number}/{e.council_uf} · Áreas: {e.areas.join(", ") || "—"} · Cidades: {e.service_cities.join(", ") || "—"} · {e.modalities.map((x) => MODALITY[x]).join(", ")}{e.availability.length > 0 && ` · ${e.availability.map((x) => AVAIL[x]).join(", ")}`}</p>}
        {editable && <EnablementForm status={status} onDone={() => { void qc.invalidateQueries({ queryKey: ["mkt-status"] }); m.ok("Cadastro atualizado."); }} onError={(t) => m.err(t)} />}
      </section>

      <section aria-labelledby="conteudos" className="grid grid-cols-1 gap-3">
        <h2 id="conteudos" className="text-lg">Conteúdos da Academy sobre o tema</h2>
        {courses.data && courses.data.length > 0
          ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{courses.data.map((c) => <Link key={c.id} to={`/aluno/formacao/${c.slug}`} className="hp-card p-4 hover:border-accent"><BookOpen size={18} aria-hidden className="text-accent mb-2" /><p className="font-semibold text-sm">{c.title}</p>{c.description && <p className="text-[13px] text-muted-foreground mt-1 line-clamp-2">{c.description}</p>}</Link>)}</div>
          : <EmptyState icon={BookOpen} title="Nenhum conteúdo publicado sobre este tema ainda">Conteúdos de atendimento comercial, avaliação, proposta e acompanhamento aparecem aqui quando a Academy publicar. <Link to="/aluno" className="underline">Ver todos os cursos</Link>. O acesso ao módulo não depende da conclusão de nenhum curso.</EmptyState>}
      </section>
    </div>
  );
};

const EnablementForm = ({ status, onDone, onError }: { status: MyStatus; onDone: () => void; onError: (t: string) => void }) => {
  const e = status.enablement;
  const [num, setNum] = useState(e?.council_number ?? ""); const [uf, setUf] = useState(e?.council_uf ?? "");
  const [areas, setAreas] = useState<string[]>(e?.areas ?? []); const [cities, setCities] = useState<string[]>(e?.service_cities ?? []); const [city, setCity] = useState("");
  const [mods, setMods] = useState<string[]>(e?.modalities ?? []); const [av, setAv] = useState<string[]>(e?.availability ?? []); const [terms, setTerms] = useState(false);
  const toggle = (l: string[], set: (v: string[]) => void, v: string) => set(l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const payload = { council_number: num, council_uf: uf, areas, service_cities: cities, modalities: mods, availability: av };
  const save = useMutation({ mutationFn: () => rpc("mkt_enablement_save", { p_data: payload }), onSuccess: onDone, onError: (x) => onError(errText(x as { message: string })) });
  const send = useMutation({ mutationFn: async () => { await rpc("mkt_enablement_save", { p_data: payload }); await rpc("mkt_enablement_submit", { p_accept_terms: terms }); }, onSuccess: onDone, onError: (x) => onError(errText(x as { message: string })) });
  const chip = (on: boolean) => `hp-btn hp-btn-sm ${on ? "hp-btn-primary" : "hp-btn-outline"}`;
  const addCity = () => { const v = city.trim(); if (/^.+\/[A-Za-z]{2}$/.test(v) && !cities.includes(v)) { setCities([...cities, v.replace(/\/([a-z]{2})$/i, (_, s: string) => "/" + s.toUpperCase())]); setCity(""); } else onError("Informe a cidade no formato Cidade/UF, por exemplo Belo Horizonte/MG."); };
  return (
    <form className="grid grid-cols-1 gap-4 border-t border-border pt-4" onSubmit={(ev) => { ev.preventDefault(); send.mutate(); }} noValidate>
      <p className="text-sm font-medium">Cadastro profissional</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_6rem]">
        <div><label htmlFor="mkt-reg" className="block text-xs mb-1">Registro no conselho (CREFITO) — número</label><input id="mkt-reg" className="hp-input" value={num} onChange={(x) => setNum(x.target.value)} autoComplete="off" /></div>
        <div><label htmlFor="mkt-uf" className="block text-xs mb-1">UF</label><input id="mkt-uf" className="hp-input" value={uf} maxLength={2} onChange={(x) => setUf(x.target.value.toUpperCase())} autoComplete="off" /></div>
      </div>
      <fieldset><legend className="text-xs mb-1">Áreas de atuação</legend><div className="flex flex-wrap gap-2">{status.areas_catalog.map((a) => <button type="button" key={a} aria-pressed={areas.includes(a)} className={chip(areas.includes(a))} onClick={() => toggle(areas, setAreas, a)}>{a}</button>)}</div></fieldset>
      <fieldset><legend className="text-xs mb-1">Modalidades de atendimento</legend><div className="flex flex-wrap gap-2">{Object.entries(MODALITY).map(([k, l]) => <button type="button" key={k} aria-pressed={mods.includes(k)} className={chip(mods.includes(k))} onClick={() => toggle(mods, setMods, k)}>{l}</button>)}</div></fieldset>
      <fieldset><legend className="text-xs mb-1">Disponibilidade</legend><div className="flex flex-wrap gap-2">{Object.entries(AVAIL).map(([k, l]) => <button type="button" key={k} aria-pressed={av.includes(k)} className={chip(av.includes(k))} onClick={() => toggle(av, setAv, k)}>{l}</button>)}</div></fieldset>
      <div><label htmlFor="mkt-city" className="block text-xs mb-1">Cidades onde atende (Cidade/UF)</label>
        <div className="flex gap-2"><input id="mkt-city" className="hp-input" value={city} placeholder="Belo Horizonte/MG" onChange={(x) => setCity(x.target.value)} onKeyDown={(x) => { if (x.key === "Enter") { x.preventDefault(); addCity(); } }} /><button type="button" className={btnGhost} onClick={addCity}>Adicionar</button></div>
        {cities.length > 0 && <div className="flex flex-wrap gap-2 mt-2">{cities.map((c) => <button type="button" key={c} className="hp-badge" aria-label={`Remover ${c}`} onClick={() => setCities(cities.filter((x) => x !== c))}>{c} ✕</button>)}</div>}</div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={terms} onChange={(x) => setTerms(x.target.checked)} className="mt-1" /><span>Li e aceito os termos do módulo HP Oportunidades (o acesso ao contato não garante contratação; os dados recebidos só podem ser usados para oferecer atendimento).</span></label>
      <div className="flex flex-wrap gap-2"><button type="button" className={btnGhost} disabled={save.isPending} onClick={() => save.mutate()}>Salvar rascunho</button><button className={btnPrimary} disabled={send.isPending}>Enviar para análise</button></div>
      <p className="text-[12px] text-muted-foreground"><Wallet size={12} aria-hidden className="inline mr-1" />A HP confere seu registro e seus dados antes de aprovar. Depois do envio o cadastro só muda pela revisão da HP.</p>
    </form>
  );
};
