import { Stage } from "./Stage";
import { compareMarks, fmtDeg, markName, VIEWS, viewLabel, type Mark, type PhotoView } from "./model";
import "./postura.css";

const byView = (photos: PhotoView[]) => VIEWS.map((v) => photos.find((p) => p.view === v.id)).filter(Boolean) as PhotoView[];

/** Fotos de UMA avaliação (usado pelo paciente, pela prévia da fisioterapeuta e pelo relatório). Marcas só aparecem se vierem na lista. */
export const PhotoGrid = ({ photos, showMarks = true }: { photos: PhotoView[]; showMarks?: boolean }) => (
  <ul className="px-photos" data-testid="px-photos">
    {byView(photos).map((p) => (
      <li key={p.id}><figure>
        <Stage photoId={p.id} width={p.width} height={p.height} marks={showMarks ? p.marks : []} alt={`Foto ${viewLabel(p.view)}${showMarks && p.marks.length ? ` com ${p.marks.length} marcas` : ""}`} />
        <figcaption>{VIEWS.find((v) => v.id === p.view)?.label}</figcaption>
        {showMarks && p.marks.length > 0 && <ul className="px-muted" style={{ margin: 0, paddingLeft: "1rem" }}>{p.marks.map((m: Mark, i) => <li key={m.id ?? i}>{m.label ? `${m.label}: ` : `${markName(m)}: `}{fmtDeg(m.value)}</li>)}</ul>}
      </figure></li>))}
  </ul>
);

/** Duas avaliações lado a lado, vista por vista; a diferença dos ângulos é só aritmética (sem interpretação clínica). */
export const PairView = ({ a, b, labelA, labelB, showMarks = true }: { a: PhotoView[]; b: PhotoView[]; labelA: string; labelB: string; showMarks?: boolean }) => {
  const common = VIEWS.filter((v) => a.some((p) => p.view === v.id) && b.some((p) => p.view === v.id));
  if (!common.length) return <p className="px-muted" data-testid="px-pair-empty">Não há uma mesma vista nas duas avaliações para comparar.</p>;
  return (
    <div className="px-pairs" data-testid="px-pairs">
      {common.map((v) => {
        const pa = a.find((p) => p.view === v.id)!, pb = b.find((p) => p.view === v.id)!; const rows = showMarks ? compareMarks(pa.marks, pb.marks) : [];
        return (
          <section key={v.id} className="px-keep" aria-label={v.label}>
            <h4 style={{ margin: "0 0 .5rem" }}>{v.label}</h4>
            <div className="px-pair">
              <figure style={{ margin: 0 }}><Stage photoId={pa.id} width={pa.width} height={pa.height} marks={showMarks ? pa.marks : []} alt={`${v.short}, ${labelA}`} /><figcaption>{labelA}</figcaption></figure>
              <figure style={{ margin: 0 }}><Stage photoId={pb.id} width={pb.width} height={pb.height} marks={showMarks ? pb.marks : []} alt={`${v.short}, ${labelB}`} /><figcaption>{labelB}</figcaption></figure>
            </div>
            {rows.length > 0 && (
              <div className="px-marks-wrap"><table className="px-diff" data-testid="px-diff"><thead><tr><th>Medida</th><th>{labelA}</th><th>{labelB}</th><th>Diferença</th></tr></thead>
                <tbody>{rows.map((r, i) => <tr key={i}><td>{r.label} <span className="px-muted">({r.kind})</span></td><td>{fmtDeg(r.before)}</td><td>{fmtDeg(r.after)}</td><td>{r.diff == null ? "—" : `${r.diff > 0 ? "+" : ""}${fmtDeg(r.diff)}`}</td></tr>)}</tbody></table></div>)}
          </section>);
      })}
    </div>
  );
};
