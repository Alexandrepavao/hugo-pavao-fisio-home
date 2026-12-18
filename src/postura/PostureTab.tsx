import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, Camera, FileDown, GitCompare, ImagePlus, Plus } from "lucide-react";
import { confirmDialog, errText, Msg, useMsg } from "@/lib/ui";
import { Empty, ErrorBox, FormSection, Loading, Note, StatusPill } from "@/fisio/ui";
import { errCode, rpc, uploadPhoto } from "./api";
import { Marker } from "./Marker";
import { Stage } from "./Stage";
import { PairView, PhotoGrid } from "./PostureView";
import { PostureReport, type ReportData } from "./Report";
import { dayBR, VIEWS, viewLabel, type Assessment, type Finding, type Mark, type PostureList, type PView } from "./model";
import "./postura.css";

const keyList = (p: string) => ["posture-list", p]; const keyOne = (id: string) => ["posture", id];
const explain = (e: unknown) => {
  const c = errCode(e);
  if (c === "P0010") return "Esta avaliação foi alterada em outra tela. Os dados foram recarregados: refaça a alteração.";
  if (c === "P0011") return "O paciente ainda não concedeu o consentimento de uso de imagem. Sem ele, não é possível registrar fotos.";
  return errText(e as { message: string; code?: string }, e instanceof Error ? e.message : undefined);
};
const catalogQ = () => ({ queryKey: ["posture-catalog"], retry: false, staleTime: 5 * 60_000, queryFn: () => rpc<{ id: string; label: string; view: string | null; status: string }[]>("posture_catalog_list").then((r) => r.filter((c) => c.status === "approved")) });

/** Aba "Postura" da ficha: lista de avaliações, edição (fotos, marcas, achados), publicação, comparação e relatório. */
const PostureTab = ({ person, name }: { person: string; name: string }) => {
  const [sp, setSp] = useSearchParams(); const open = sp.get("postura");
  const go = (v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set("postura", v); else n.delete("postura"); setSp(n); };
  if (open === "comparar") return <ComparePage person={person} name={name} onBack={() => go(null)} />;
  if (open) return <Editor id={open} person={person} name={name} onBack={() => go(null)} />;
  return <ListPage person={person} onOpen={go} />;
};

const ListPage = ({ person, onOpen }: { person: string; onOpen: (id: string) => void }) => {
  const [msg, m] = useMsg(); const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: keyList(person), retry: false, queryFn: () => rpc<PostureList>("posture_list", { p_person: person }) });
  const create = async () => { setBusy(true); try { onOpen(await rpc<string>("posture_create", { p_person: person })); } catch (e) { m.err(explain(e)); } finally { setBusy(false); } };
  if (q.isLoading) return <Loading rows={2} h="4rem" />;
  if (q.error || !q.data) return <ErrorBox onRetry={() => void q.refetch()} />;
  const items = q.data.items; const withPhotos = items.filter((i) => i.photos > 0);
  return (
    <div className="px-stack" data-testid="posture-list">
      <Msg m={msg} />
      <ConsentNote ok={q.data.consent_ok} />
      <div className="px-row">
        <button type="button" className="px-btn" disabled={busy} onClick={() => void create()} data-testid="posture-new"><Plus size={16} aria-hidden />Nova avaliação postural</button>
        {withPhotos.length >= 2 && <button type="button" className="px-btn px-btn-ghost" onClick={() => onOpen("comparar")} data-testid="posture-compare"><GitCompare size={16} aria-hidden />Comparar duas avaliações</button>}
      </div>
      {items.length === 0 ? <Empty title="Nenhuma avaliação postural ainda">Crie a primeira para registrar fotos, marcar pontos e ângulos e acompanhar a evolução.</Empty> : (
        <ul className="px-stack" style={{ margin: 0, padding: 0, listStyle: "none" }}>{items.map((i) => (
          <li key={i.id} className="px-card px-row" style={{ justifyContent: "space-between" }} data-testid="posture-item">
            <div style={{ minWidth: 0 }}>
              <b>{dayBR(i.assessed_on)}</b> <span className="px-muted">· {i.professional ?? "Profissional não identificado"}</span>
              <div className="px-row" style={{ marginTop: ".25rem" }}>
                <StatusPill tone={i.status === "finalized" ? "info" : "neutral"}>{i.status === "finalized" ? "Finalizada" : "Rascunho"}</StatusPill>
                {i.patient_visible ? <StatusPill tone="done">Publicada ao paciente (v{i.published_version})</StatusPill> : <StatusPill>Não publicada</StatusPill>}
                <span className="px-muted">{i.photos} foto(s) · {i.marks} marca(s) · {i.findings} achado(s)</span>
              </div>
            </div>
            <button type="button" className="px-btn px-btn-ghost px-btn-sm" onClick={() => onOpen(i.id)}>Abrir</button>
          </li>))}</ul>)}
    </div>
  );
};

const ConsentNote = ({ ok }: { ok: boolean }) => ok ? null : (
  <Note tone="warn"><span data-testid="posture-consent-missing"><b>Sem consentimento de uso de imagem.</b> O paciente (ou o responsável legal) precisa conceder em “Mais › Consentimentos”, no aplicativo dele. Enquanto isso, não é possível registrar fotos; o restante da avaliação pode ser preenchido.</span></Note>
);

const Editor = ({ id, person, name, onBack }: { id: string; person: string; name: string; onBack: () => void }) => {
  const qc = useQueryClient(); const [msg, m] = useMsg(); const [busy, setBusy] = useState(false); const [selView, setSelView] = useState<PView | null>(null);
  const q = useQuery({ queryKey: keyOne(id), retry: false, queryFn: () => rpc<Assessment>("posture_open", { p_id: id }) });
  const list = useQuery({ queryKey: keyList(person), retry: false, queryFn: () => rpc<PostureList>("posture_list", { p_person: person }) });
  const cat = useQuery(catalogQ());
  const a = q.data; const fileRef = useRef<HTMLInputElement>(null); const camRef = useRef<HTMLInputElement>(null); const target = useRef<PView>("anterior");
  const [form, setForm] = useState({ assessed_on: "", setup_notes: "", internal_notes: "", patient_summary: "" });
  const [report, setReport] = useState<ReportData | null>(null); const [inclInternal, setInclInternal] = useState(false); const [cmp, setCmp] = useState("");
  useEffect(() => { if (a) setForm({ assessed_on: a.assessed_on, setup_notes: a.setup_notes ?? "", internal_notes: a.internal_notes ?? "", patient_summary: a.patient_summary ?? "" }); }, [a?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (x: Assessment) => { qc.setQueryData(keyOne(id), x); void qc.invalidateQueries({ queryKey: keyList(person) }); };
  const run = async (fn: () => Promise<Assessment | null>, ok?: string) => {
    setBusy(true); m.clear();
    try { const x = await fn(); if (x) apply(x); if (ok) m.ok(ok); } catch (e) { m.err(explain(e)); if (errCode(e) === "P0010") void q.refetch(); } finally { setBusy(false); }
  };
  if (q.isLoading) return <Loading rows={3} h="5rem" />;
  if (q.error || !a) return <div className="px-stack"><button type="button" className="px-btn px-btn-ghost px-btn-sm" onClick={onBack}><ArrowLeft size={14} aria-hidden />Avaliações posturais</button><ErrorBox onRetry={() => void q.refetch()}>Não foi possível abrir esta avaliação. Ela pode não existir ou você não tem vínculo com o paciente.</ErrorBox></div>;
  const ro = a.status !== "draft"; const photo = a.photos.find((p) => p.view === selView) ?? null;
  const dirty = form.assessed_on !== a.assessed_on || form.setup_notes !== (a.setup_notes ?? "") || form.internal_notes !== (a.internal_notes ?? "") || form.patient_summary !== (a.patient_summary ?? "");
  const choose = (view: PView, camera: boolean) => { target.current = view; (camera ? camRef : fileRef).current?.click(); };
  const onFile = async (f: File | undefined) => { const view = target.current; if (!f) return; await run(async () => { const x = await uploadPhoto(id, view, f); setSelView(view); return x; }, "Foto registrada."); if (fileRef.current) fileRef.current.value = ""; if (camRef.current) camRef.current.value = ""; };
  const others = (list.data?.items ?? []).filter((i) => i.id !== id && i.photos > 0);
  const gerar = async () => {
    try { const other = cmp ? await rpc<Assessment>("posture_open", { p_id: cmp }) : null; setReport({ patient: name, professional: list.data?.items.find((i) => i.id === id)?.professional ?? null, a, compareWith: other, includeInternal: inclInternal }); } catch (e) { m.err(explain(e)); }
  };

  return (
    <div className="px-stack" data-testid="posture-editor">
      <div className="px-row" style={{ justifyContent: "space-between" }}>
        <button type="button" className="px-btn px-btn-ghost px-btn-sm" onClick={onBack}><ArrowLeft size={14} aria-hidden />Avaliações posturais</button>
        <div className="px-row"><b>Avaliação de {dayBR(a.assessed_on)}</b><StatusPill tone={ro ? "info" : "neutral"}>{ro ? "Finalizada" : "Rascunho"}</StatusPill>{a.patient_visible ? <StatusPill tone="done">Publicada (v{a.published_version})</StatusPill> : <StatusPill>Não publicada</StatusPill>}</div>
      </div>
      <Msg m={msg} />
      <ConsentNote ok={a.consent_ok} />
      {ro && <Note><span data-testid="posture-readonly">Avaliação finalizada. Para editar fotos, marcas, achados ou textos, use “Reabrir para editar” em Publicação.</span></Note>}

      <FormSection title="Fotos" hint="Quatro vistas padrão. A foto é reduzida e regravada no seu aparelho antes do envio (sem localização nem dados da câmera) e guardada em área privada." defaultOpen testId="posture-photos">
        <input ref={fileRef} type="file" accept="image/*" hidden data-testid="posture-file" onChange={(e) => void onFile(e.target.files?.[0])} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
        <div className="px-slots">{VIEWS.map((v) => {
          const p = a.photos.find((x) => x.view === v.id);
          return (
            <div key={v.id} className="px-slot" data-active={selView === v.id} data-testid={`slot-${v.id}`}>
              <h4>{v.label}</h4>
              <div className="px-thumb" data-empty={!p}>{p ? <Stage photoId={p.id} width={p.width} height={p.height} marks={p.marks} alt={`Foto ${v.short}`} labels={false} /> : "Sem foto"}</div>
              {!ro && <div className="px-row">
                <button type="button" className="px-btn px-btn-ghost px-btn-sm" disabled={busy || !a.consent_ok} onClick={() => choose(v.id, false)} data-testid={`upload-${v.id}`}><ImagePlus size={14} aria-hidden />{p ? "Trocar foto" : "Enviar foto"}</button>
                <button type="button" className="px-btn px-btn-ghost px-btn-sm" disabled={busy || !a.consent_ok} onClick={() => choose(v.id, true)}><Camera size={14} aria-hidden />Câmera</button>
              </div>}
              {p && <>
                <button type="button" className="px-btn px-btn-sm" onClick={() => setSelView(v.id)} data-testid={`mark-${v.id}`}>{ro ? "Ver marcas" : "Marcar pontos e ângulos"}</button>
                <label className="px-check"><input type="checkbox" disabled={ro || busy} checked={!!p.share_with_patient} onChange={(e) => void run(() => rpc<Assessment>("posture_photo_flags", { p_photo: p.id, p_share: e.target.checked, p_share_marks: p.share_marks ?? false }))} data-testid={`share-${v.id}`} />Mostrar esta foto ao paciente</label>
                <label className="px-check"><input type="checkbox" disabled={ro || busy || !p.share_with_patient} checked={!!p.share_marks} onChange={(e) => void run(() => rpc<Assessment>("posture_photo_flags", { p_photo: p.id, p_share: true, p_share_marks: e.target.checked }))} data-testid={`sharemarks-${v.id}`} />Mostrar também as marcas e ângulos</label>
                {!ro && <button type="button" className="px-btn px-btn-danger px-btn-sm" disabled={busy} onClick={async () => { if (await confirmDialog("Retirar esta foto?", "Ela deixa de aparecer na avaliação. O arquivo continua guardado com acesso restrito.", "Retirar", true)) { if (selView === v.id) setSelView(null); await run(() => rpc<Assessment>("posture_photo_remove", { p_photo: p.id })); } }}>Retirar foto</button>}
              </>}
            </div>);
        })}</div>
      </FormSection>

      {photo && <section className="px-card" aria-label={`Marcação da vista ${viewLabel(photo.view)}`}><Marker photo={photo} readOnly={ro} busy={busy} onSave={(marks: Mark[]) => void run(() => rpc<Assessment>("posture_marks_save", { p_photo: photo.id, p_marks: marks.map((x) => ({ kind: x.kind, ref: x.ref, label: x.label, points: x.points })) }), "Marcas salvas.")} /></section>}

      <FormSection title="Achados" hint="Observações suas por vista. Ficam no prontuário e nunca vão ao paciente." defaultOpen testId="posture-findings">
        <FindingsEditor a={a} readOnly={ro} busy={busy} catalog={cat.data ?? []} onSave={(f) => void run(() => rpc<Assessment>("posture_findings_save", { p_assessment: id, p_findings: f }), "Achados salvos.")} />
      </FormSection>

      <FormSection title="Anotações e resumo" hint="O resumo é o que o paciente lê, em linguagem simples. A anotação interna nunca é publicada." defaultOpen testId="posture-notes">
        <form className="px-stack" onSubmit={(e) => { e.preventDefault(); void run(() => rpc<Assessment>("posture_save", { p_id: id, p_rev: a.rev, p_patch: { assessed_on: form.assessed_on, setup_notes: form.setup_notes, internal_notes: form.internal_notes, patient_summary: form.patient_summary } }), "Anotações salvas."); }}>
          <div className="px-field"><label htmlFor="px-date">Data da avaliação</label><input id="px-date" type="date" className="hp-input" disabled={ro} value={form.assessed_on} onChange={(e) => setForm({ ...form, assessed_on: e.target.value })} style={{ maxWidth: "12rem" }} /></div>
          <div className="px-field"><label htmlFor="px-setup">Como as fotos foram feitas (distância, altura da câmera, roupa, fundo)</label><textarea id="px-setup" className="hp-input" rows={2} maxLength={800} disabled={ro} value={form.setup_notes} onChange={(e) => setForm({ ...form, setup_notes: e.target.value })} /><span className="px-muted">Anote o mesmo padrão a cada avaliação: é isso que permite comparar antes e depois.</span></div>
          <div className="px-field"><label htmlFor="px-sum">Resumo para o paciente (linguagem simples)</label><textarea id="px-sum" className="hp-input" rows={4} maxLength={2000} disabled={ro} value={form.patient_summary} onChange={(e) => setForm({ ...form, patient_summary: e.target.value })} data-testid="posture-summary" /></div>
          <div className="px-field"><label htmlFor="px-int">Anotação interna <span className="px-tag-int">Interna · nunca vai ao paciente</span></label><textarea id="px-int" className="hp-input" rows={3} maxLength={4000} disabled={ro} value={form.internal_notes} onChange={(e) => setForm({ ...form, internal_notes: e.target.value })} data-testid="posture-internal" /></div>
          {!ro && <div className="px-row"><button className="px-btn" disabled={busy || !dirty} data-testid="posture-save">Salvar anotações</button>{dirty && <span className="px-pill" data-tone="warn">Alterações não salvas</span>}</div>}
        </form>
      </FormSection>

      <FormSection title="Publicação" hint="Finalize, revise e libere ao paciente. Nada é publicado automaticamente." defaultOpen testId="posture-publish">
        {a.unpublished_changes && <Note tone="warn"><span data-testid="posture-unpublished">Há alterações ainda não publicadas: o paciente vê a versão {a.published_version}.</span></Note>}
        {a.missing.length > 0 && <div className="px-note" data-testid="posture-missing"><b>Para publicar falta:</b><ul style={{ margin: ".25rem 0 0", paddingLeft: "1.1rem" }}>{a.missing.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        <div className="px-row">
          {!ro && <button type="button" className="px-btn" disabled={busy || dirty} onClick={() => void run(() => rpc<Assessment>("posture_finalize", { p_id: id }), "Avaliação finalizada.")} data-testid="posture-finalize" title={dirty ? "Salve as anotações antes de finalizar" : undefined}>Finalizar avaliação</button>}
          {ro && <button type="button" className="px-btn px-btn-ghost" disabled={busy} onClick={() => void run(() => rpc<Assessment>("posture_reopen", { p_id: id }), "Avaliação reaberta para edição.")} data-testid="posture-reopen">Reabrir para editar</button>}
          {ro && <button type="button" className="px-btn" disabled={busy || !a.can_publish} data-testid="posture-publish-btn" onClick={async () => {
            if (!(await confirmDialog("Publicar ao paciente?", "O paciente passará a ver as fotos marcadas, o resumo e, se liberadas, as marcas e os ângulos. Anotações internas e achados não aparecem.", "Publicar"))) return;
            await run(async () => { const r = await rpc<{ version: number; assessment: Assessment }>("posture_publish", { p_id: id }); m.ok(`Publicada ao paciente (versão ${r.version}).`); return r.assessment; });
          }}>{a.patient_visible ? "Republicar ao paciente" : "Publicar ao paciente"}</button>}
          {a.patient_visible && <button type="button" className="px-btn px-btn-danger" disabled={busy} data-testid="posture-unpublish" onClick={async () => { if (await confirmDialog("Retirar da área do paciente?", "O paciente deixa de ver esta avaliação e as fotos. Você pode publicar de novo depois.", "Retirar", true)) await run(() => rpc<Assessment>("posture_unpublish", { p_id: id }), "Retirada da área do paciente."); }}>Retirar da área do paciente</button>}
        </div>
      </FormSection>

      <FormSection title="Como o paciente vê" hint="Prévia do que seria publicado agora (fotos marcadas para ele, resumo e, se liberadas, as marcas).">
        {a.photos.some((p) => p.share_with_patient) ? <div className="px-stack" data-testid="posture-preview"><PhotoGrid photos={a.photos.filter((p) => p.share_with_patient).map((p) => ({ ...p, marks: p.share_marks ? p.marks : [] }))} />{a.patient_summary && <p style={{ whiteSpace: "pre-wrap" }}>{a.patient_summary}</p>}</div> : <p className="px-muted">Marque ao menos uma foto para o paciente ver.</p>}
      </FormSection>

      <FormSection title="Relatório em PDF" hint="Gera um relatório para imprimir ou salvar como PDF pelo navegador." testId="posture-report">
        <div className="px-stack">
          <Note tone="warn">O relatório contém fotos do corpo do paciente. Guarde e compartilhe somente com a autorização dele. Nada é enviado por aqui.</Note>
          <div className="px-field"><label htmlFor="px-cmp">Incluir comparação com outra avaliação (opcional)</label>
            <select id="px-cmp" className="hp-input" value={cmp} onChange={(e) => setCmp(e.target.value)} style={{ maxWidth: "20rem" }}><option value="">Sem comparação</option>{others.map((i) => <option key={i.id} value={i.id}>{dayBR(i.assessed_on)} ({i.photos} foto(s))</option>)}</select></div>
          <label className="px-check"><input type="checkbox" checked={inclInternal} onChange={(e) => setInclInternal(e.target.checked)} />Incluir a anotação interna (somente para uso do profissional)</label>
          <div><button type="button" className="px-btn" disabled={a.photos.length === 0} onClick={() => void gerar()} data-testid="posture-pdf"><FileDown size={16} aria-hidden />Gerar PDF</button></div>
        </div>
      </FormSection>
      {report && <PostureReport data={report} onDone={() => setReport(null)} />}
    </div>
  );
};

const FindingsEditor = ({ a, readOnly, busy, catalog, onSave }: { a: Assessment; readOnly: boolean; busy: boolean; catalog: { id: string; label: string; view: string | null }[]; onSave: (f: Finding[]) => void }) => {
  const [rows, setRows] = useState<Finding[]>(a.findings); const saved = JSON.stringify(a.findings);
  useEffect(() => setRows(a.findings), [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = useMemo(() => JSON.stringify(rows) !== saved, [rows, saved]);
  const upd = (i: number, patch: Partial<Finding>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <div className="px-stack">
      {rows.length === 0 && <p className="px-muted">Nenhum achado registrado.</p>}
      {rows.map((f, i) => (
        <div key={i} className="px-findrow" data-testid="finding-row">
          <div className="px-field"><label htmlFor={`fv-${i}`}>Vista</label><select id={`fv-${i}`} className="hp-input" disabled={readOnly} value={f.view} onChange={(e) => upd(i, { view: e.target.value })}><option value="geral">Geral</option>{VIEWS.map((v) => <option key={v.id} value={v.id}>{v.short}</option>)}</select></div>
          <div className="px-field"><label htmlFor={`fl-${i}`}>Achado</label><input id={`fl-${i}`} className="hp-input" maxLength={120} disabled={readOnly} value={f.label} onChange={(e) => upd(i, { label: e.target.value })} /></div>
          <div className="px-field"><label htmlFor={`fs-${i}`}>Lado</label><select id={`fs-${i}`} className="hp-input" disabled={readOnly} value={f.side ?? ""} onChange={(e) => upd(i, { side: e.target.value || null })}><option value="">—</option><option value="D">Direito</option><option value="E">Esquerdo</option><option value="bilateral">Bilateral</option></select></div>
          <div className="px-field"><label htmlFor={`fn-${i}`}>Observação</label><input id={`fn-${i}`} className="hp-input" maxLength={500} disabled={readOnly} value={f.note ?? ""} onChange={(e) => upd(i, { note: e.target.value || null })} /></div>
          {!readOnly && <button type="button" className="px-btn px-btn-danger px-btn-sm" onClick={() => setRows((r) => r.filter((_, k) => k !== i))} aria-label={`Remover achado ${i + 1}`}>Remover</button>}
        </div>))}
      {!readOnly && <>
        {catalog.length > 0 && <div className="px-row" aria-label="Sugestões aprovadas pela gestão"><span className="px-muted">Sugestões aprovadas:</span>{catalog.map((c) => <button key={c.id} type="button" className="px-btn px-btn-ghost px-btn-sm" onClick={() => setRows((r) => [...r, { view: c.view ?? "geral", label: c.label, side: null, note: null }])}>{c.label}</button>)}</div>}
        <div className="px-row">
          <button type="button" className="px-btn px-btn-ghost" onClick={() => setRows((r) => [...r, { view: "geral", label: "", side: null, note: null }])} data-testid="finding-add"><Plus size={14} aria-hidden />Adicionar achado</button>
          <button type="button" className="px-btn" disabled={busy || !dirty} onClick={() => onSave(rows.filter((r) => r.label.trim().length > 0))} data-testid="findings-save">Salvar achados</button>
          {dirty && <span className="px-pill" data-tone="warn">Alterações não salvas</span>}
        </div></>}
    </div>
  );
};

const ComparePage = ({ person, name, onBack }: { person: string; name: string; onBack: () => void }) => {
  const [msg, m] = useMsg(); const [ia, setIa] = useState(""); const [ib, setIb] = useState(""); const [marks, setMarks] = useState(true); const [report, setReport] = useState<ReportData | null>(null);
  const list = useQuery({ queryKey: keyList(person), retry: false, queryFn: () => rpc<PostureList>("posture_list", { p_person: person }) });
  const items = useMemo(() => [...(list.data?.items ?? []).filter((i) => i.photos > 0)].sort((x, y) => x.assessed_on.localeCompare(y.assessed_on)), [list.data]);
  const before = ia || items[0]?.id || ""; const after = ib || items[items.length - 1]?.id || "";
  const A = useQuery({ queryKey: keyOne(before), enabled: !!before, retry: false, queryFn: () => rpc<Assessment>("posture_open", { p_id: before }) });
  const B = useQuery({ queryKey: keyOne(after), enabled: !!after, retry: false, queryFn: () => rpc<Assessment>("posture_open", { p_id: after }) });
  const opt = items.map((i) => <option key={i.id} value={i.id}>{dayBR(i.assessed_on)} ({i.photos} foto(s))</option>);
  return (
    <div className="px-stack" data-testid="posture-compare-page">
      <button type="button" className="px-btn px-btn-ghost px-btn-sm" onClick={onBack} style={{ justifySelf: "start" }}><ArrowLeft size={14} aria-hidden />Avaliações posturais</button>
      <Msg m={msg} />
      {list.isLoading ? <Loading rows={2} /> : items.length < 2 ? <Empty title="É preciso ter duas avaliações com foto">Registre fotos em outra avaliação para comparar.</Empty> : (<>
        <div className="px-cols">
          <div className="px-field"><label htmlFor="cmp-a">Antes</label><select id="cmp-a" className="hp-input" value={before} onChange={(e) => setIa(e.target.value)} data-testid="cmp-before">{opt}</select></div>
          <div className="px-field"><label htmlFor="cmp-b">Depois</label><select id="cmp-b" className="hp-input" value={after} onChange={(e) => setIb(e.target.value)} data-testid="cmp-after">{opt}</select></div>
        </div>
        <label className="px-check"><input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} />Mostrar marcas e ângulos</label>
        <Note>Só são comparáveis fotos tiradas com o mesmo padrão (distância, altura da câmera, posição). A diferença mostrada é apenas a conta entre as duas medidas; a interpretação é sua.</Note>
        {before === after ? <p className="px-muted">Escolha duas avaliações diferentes.</p> : A.isLoading || B.isLoading ? <Loading rows={2} h="8rem" /> : A.error || B.error || !A.data || !B.data ? <ErrorBox /> : (<>
          <PairView a={A.data.photos} b={B.data.photos} labelA={dayBR(A.data.assessed_on)} labelB={dayBR(B.data.assessed_on)} showMarks={marks} />
          <div><button type="button" className="px-btn" onClick={() => { try { setReport({ patient: name, a: B.data!, compareWith: A.data!, includeInternal: false }); } catch (e) { m.err(explain(e)); } }} data-testid="cmp-pdf"><FileDown size={16} aria-hidden />Gerar PDF da comparação</button></div></>)}
      </>)}
      {report && <PostureReport data={report} onDone={() => setReport(null)} />}
    </div>
  );
};

export default PostureTab;
