import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { PairView, PhotoGrid } from "./PostureView";
import { dayBR, markName, fmtDeg, viewLabel, type Assessment } from "./model";
import "./postura.css";

export interface ReportData { patient: string; professional?: string | null; a: Assessment; compareWith?: Assessment | null; includeInternal: boolean }

/** Relatório em papel/PDF (o navegador salva como PDF pelo "Imprimir"). Só é montado na hora de imprimir, fora da tela, e removido em seguida. */
export const PostureReport = ({ data, onDone }: { data: ReportData; onDone: () => void }) => {
  const root = useRef<HTMLDivElement>(null); const { a, compareWith } = data;
  useEffect(() => {
    let cancelled = false; document.body.classList.add("px-printing");
    const finish = () => { document.body.classList.remove("px-printing"); window.removeEventListener("afterprint", finish); if (!cancelled) onDone(); };
    window.addEventListener("afterprint", finish);
    // espera as imagens (links assinados) carregarem antes de abrir a impressão
    const t = window.setTimeout(async () => {
      for (let i = 0; i < 60; i++) {
        const stages = root.current?.querySelectorAll('[data-testid="px-stage"]').length ?? 0; const loaded = root.current?.querySelectorAll('[data-testid="px-image"]').length ?? 0;
        if (stages > 0 && loaded >= stages) break; await new Promise((r) => setTimeout(r, 150));
      }
      await new Promise((r) => setTimeout(r, 500));
      if (!cancelled) window.print();
    }, 200);
    return () => { cancelled = true; window.clearTimeout(t); window.removeEventListener("afterprint", finish); document.body.classList.remove("px-printing"); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [older, newer] = compareWith && compareWith.assessed_on > a.assessed_on ? [a, compareWith] : [compareWith ?? a, a];     // comparação sempre em ordem de data
  const marks = a.photos.flatMap((p) => p.marks.map((m) => ({ view: p.view, m })));
  return createPortal(
    <div className="px-print-root" ref={root} data-testid="px-report">
      <h1>HP Avaliação Postural</h1>
      <p><b>Paciente:</b> {data.patient} · <b>Data da avaliação:</b> {dayBR(a.assessed_on)}{data.professional ? <> · <b>Fisioterapeuta:</b> {data.professional}</> : null}</p>
      {a.setup_notes && <p><b>Como as fotos foram feitas:</b> {a.setup_notes}</p>}
      <h2>Fotos e marcações</h2>
      <PhotoGrid photos={a.photos} />
      {marks.length > 0 && (<><h2>Medidas marcadas nas fotos</h2><table><thead><tr><th>Vista</th><th>Marca</th><th>Nome</th><th>Valor</th></tr></thead><tbody>{marks.map(({ view, m }, i) => <tr key={i}><td>{viewLabel(view)}</td><td>{markName(m)}</td><td>{m.label ?? "—"}</td><td>{fmtDeg(m.value)}</td></tr>)}</tbody></table>
        <p className="px-muted">Os valores medem o que foi marcado na foto, sem calibração em centímetros. Não são valores de referência nem diagnóstico.</p></>)}
      {a.findings.length > 0 && (<><h2>Achados do fisioterapeuta</h2><table><thead><tr><th>Vista</th><th>Achado</th><th>Lado</th><th>Observação</th></tr></thead><tbody>{a.findings.map((f, i) => <tr key={i}><td>{f.view === "geral" ? "Geral" : viewLabel(f.view)}</td><td>{f.label}</td><td>{f.side ?? "—"}</td><td>{f.note ?? ""}</td></tr>)}</tbody></table></>)}
      {a.patient_summary && (<><h2>Resumo para o paciente</h2><p style={{ whiteSpace: "pre-wrap" }}>{a.patient_summary}</p></>)}
      {data.includeInternal && a.internal_notes && (<><h2>Anotações internas</h2><p style={{ whiteSpace: "pre-wrap" }}>{a.internal_notes}</p></>)}
      {compareWith && (<div className="px-newpage"><h2>Comparação: {dayBR(older.assessed_on)} × {dayBR(newer.assessed_on)}</h2><PairView a={older.photos} b={newer.photos} labelA={dayBR(older.assessed_on)} labelB={dayBR(newer.assessed_on)} />
        <p className="px-muted">A diferença é apenas a conta entre as duas medidas. Fotos tiradas com distância ou postura diferentes não são comparáveis com segurança.</p></div>)}
      <p className="px-foot">Documento com imagens do corpo do paciente (dado de saúde, LGPD). Guarde e compartilhe somente com autorização do paciente. Gerado em {new Date().toLocaleDateString("pt-BR")} pelo HP Group Hub.</p>
    </div>, document.body);
};
