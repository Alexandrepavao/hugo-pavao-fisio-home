import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Stage } from "./Stage";
import { fmtDeg, markName, markValue, pointsNeeded, viewLabel, type Mark, type MarkKind, type LineRef, type PhotoView, type Pt } from "./model";

type Tool = { kind: MarkKind; ref: LineRef | null } | null;
const TOOLS: { id: string; label: string; kind: MarkKind; ref: LineRef | null; hint: string }[] = [
  { id: "angle3", label: "Ângulo (3 pontos)", kind: "angle3", ref: null, hint: "Toque 3 pontos: o do meio é o vértice do ângulo." },
  { id: "line-h", label: "Inclinação horizontal", kind: "line", ref: "horizontal", hint: "Toque 2 pontos: mede a inclinação da reta em relação à horizontal." },
  { id: "line-v", label: "Inclinação vertical", kind: "line", ref: "vertical", hint: "Toque 2 pontos: mede a inclinação da reta em relação à vertical." },
];
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const same = (a: Mark[], b: Mark[]) => JSON.stringify(a.map((m) => [m.kind, m.ref, m.label ?? "", m.points])) === JSON.stringify(b.map((m) => [m.kind, m.ref, m.label ?? "", m.points]));

/** Editor de pontos e ângulos sobre UMA foto. Toque/clique para marcar, arraste os pontos para ajustar. O banco recalcula o valor ao salvar. */
export const Marker = ({ photo, readOnly, busy, onSave }: { photo: PhotoView; readOnly: boolean; busy: boolean; onSave: (marks: Mark[]) => void }) => {
  const [marks, setMarks] = useState<Mark[]>(photo.marks); const [tool, setTool] = useState<Tool>(null); const [pending, setPending] = useState<Pt[]>([]);
  const [sel, setSel] = useState<number | null>(null); const [zoom, setZoom] = useState(100); const drag = useRef<{ m: number; p: number } | null>(null); const svg = useRef<SVGSVGElement>(null);
  const savedKey = JSON.stringify(photo.marks);        // só volta ao salvo quando a foto ou as marcas SALVAS mudam (alternar "mostrar ao paciente" não apaga o que está sendo marcado)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setMarks(photo.marks); setPending([]); setTool(null); setSel(null); }, [photo.id, savedKey]);
  const dirty = useMemo(() => !same(marks, photo.marks), [marks, photo.marks]);
  const toPt = (e: RPointerEvent): Pt => { const r = svg.current!.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }; };

  const down = (e: RPointerEvent<SVGSVGElement>) => {
    if (readOnly || !tool || drag.current) return;
    const p = toPt(e); const next = [...pending, p];
    if (next.length >= pointsNeeded(tool.kind)) { setMarks((ms) => [...ms, { kind: tool.kind, ref: tool.ref, label: null, points: next }]); setSel(marks.length); setPending([]); setTool(null); } else setPending(next);
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => { if (!drag.current) return; const { m, p } = drag.current; const pt = toPt(e); setMarks((ms) => ms.map((x, i) => (i === m ? { ...x, points: x.points.map((q, k) => (k === p ? pt : q)) } : x))); };
  const up = (e: RPointerEvent<SVGSVGElement>) => { if (drag.current) { drag.current = null; try { svg.current?.releasePointerCapture(e.pointerId); } catch { /* ok */ } } };
  const grab = (m: number, p: number) => (e: RPointerEvent) => { if (readOnly || tool) return; e.stopPropagation(); drag.current = { m, p }; setSel(m); svg.current?.setPointerCapture(e.pointerId); };

  const hint = tool ? TOOLS.find((t) => t.kind === tool.kind && t.ref === tool.ref)!.hint + ` (${pending.length}/${pointsNeeded(tool.kind)})` : readOnly ? "Avaliação finalizada: reabra para editar as marcas." : "Escolha a ferramenta; depois toque na foto. Arraste os pontos para ajustar.";
  const u = Math.max(photo.width, photo.height) / 360;
  return (
    <div className="px-stack" data-testid="px-marker">
      <div className="px-row" role="group" aria-label="Ferramentas de marcação">
        <strong>{viewLabel(photo.view)}</strong>
        {!readOnly && TOOLS.map((t) => <button key={t.id} type="button" className="px-btn px-btn-ghost px-btn-sm" aria-pressed={tool?.kind === t.kind && tool?.ref === t.ref} data-testid={`px-tool-${t.id}`} onClick={() => { setPending([]); setTool(tool?.kind === t.kind && tool?.ref === t.ref ? null : { kind: t.kind, ref: t.ref }); }}>{t.label}</button>)}
        {tool && <button type="button" className="px-btn px-btn-ghost px-btn-sm" onClick={() => { setTool(null); setPending([]); }}>Cancelar</button>}
        <label className="px-row px-muted" style={{ marginLeft: "auto" }}>Zoom <input type="range" min={100} max={300} step={25} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom da foto" /> {zoom}%</label>
      </div>
      <p className="px-muted" aria-live="polite" data-testid="px-hint">{hint}</p>
      <div className="px-zoom"><div data-testid="px-canvas" style={{ width: `calc(min(100%, ${((70 * photo.width) / photo.height).toFixed(2)}vh) * ${zoom / 100})`, margin: "0 auto" }}>{/* em 100% a foto inteira cabe na altura da tela */}
        <Stage ref={svg} photoId={photo.id} width={photo.width} height={photo.height} marks={marks} selected={sel} live alt={`Foto ${viewLabel(photo.view)} com ${marks.length} marcas`}
          style={{ touchAction: tool || drag.current ? "none" : "pan-x pan-y pinch-zoom", cursor: tool ? "crosshair" : "default" }} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
          {pending.map((p, i) => <circle key={i} className="px-dot" cx={p.x * photo.width} cy={p.y * photo.height} r={u * 3} strokeWidth={u * 1.4} />)}
          {!readOnly && !tool && marks.map((m, mi) => m.points.map((p, pi) => <circle key={`${mi}-${pi}`} className="px-hit" data-testid={`px-handle-${mi}-${pi}`} cx={p.x * photo.width} cy={p.y * photo.height} r={u * 7} onPointerDown={grab(mi, pi)} />))}
        </Stage>
      </div></div>
      <div className="px-marks-wrap">
        {marks.length === 0 ? <p className="px-muted">Nenhuma marca nesta foto.</p> : (
          <table className="px-marks"><thead><tr><th>Marca</th><th>Nome (ex.: “Ombros”)</th><th>Valor</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{marks.map((m, i) => (
              <tr key={m.id ?? i} data-testid="px-mark-row" style={sel === i ? { background: "hsl(var(--muted) / .6)" } : undefined} onClick={() => setSel(i)}>
                <td>{markName(m)}</td>
                <td className="px-marks-name"><input className="hp-input" aria-label={`Nome da marca ${i + 1}`} maxLength={80} disabled={readOnly} value={m.label ?? ""} onChange={(e) => setMarks((ms) => ms.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} /></td>
                <td data-testid="px-mark-value">{fmtDeg(markValue(m.kind, m.ref, m.points, photo.width, photo.height))}</td>
                <td>{!readOnly && <button type="button" className="px-btn px-btn-danger px-btn-sm" onClick={() => { setMarks((ms) => ms.filter((_, k) => k !== i)); setSel(null); }}>Remover</button>}</td>
              </tr>))}</tbody></table>)}
      </div>
      <p className="px-muted">O ângulo mede o que foi marcado na foto, sem calibração em centímetros; distorção da lente, distância e posição da pessoa na hora da foto influenciam. Interpretação é do fisioterapeuta.</p>
      {!readOnly && <div className="px-row"><button type="button" className="px-btn" disabled={!dirty || busy} data-testid="px-marks-save" onClick={() => onSave(marks.map((m) => ({ ...m, label: m.label?.trim() || null })))}>Salvar marcas</button>{dirty && <span className="px-pill" data-tone="warn">Alterações não salvas</span>}</div>}
    </div>
  );
};
