import { forwardRef, type PointerEventHandler, type ReactNode } from "react";
import { fmtDeg, markValue, type Mark } from "./model";
import { useSignedUrl } from "./api";
import "./postura.css";

/** Rótulo à direita do ponto; perto da borda direita ele passa para a esquerda, para nunca sair cortado da foto. */
const labelPos = (at: { x: number; y: number }, text: string, fs: number, u: number, w: number) => {
  const width = text.length * fs * 0.62; const y = Math.max(fs, at.y - u * 6);
  if (at.x + u * 6 + width <= w) return { x: at.x + u * 6, y, textAnchor: "start" as const };
  return { x: Math.max(width + u * 2, Math.min(w - u * 2, at.x - u * 6)), y, textAnchor: "end" as const };
};

/** Desenho das marcas sobre a foto (SVG em pixels da imagem, então o ângulo visto é o ângulo medido). */
export const MarkShapes = ({ marks, w, h, selected, labels = true, live }: { marks: Mark[]; w: number; h: number; selected?: number | null; labels?: boolean; live?: boolean }) => {
  const u = Math.max(w, h) / 360; const fs = u * 11;
  return (
    <g>
      {marks.map((m, i) => {
        const P = m.points.map((p) => ({ x: p.x * w, y: p.y * h })); const sel = selected === i; const v = live ? markValue(m.kind, m.ref, m.points, w, h) : m.value ?? null;
        const text = `${m.label ? `${m.label} ` : ""}${fmtDeg(v)}`; const at = m.kind === "angle3" ? P[1] : P[1] ?? P[0];
        return (
          <g key={m.id ?? i} data-testid="px-mark">
            {m.kind === "line" && m.ref === "horizontal" && <line className="px-guide" x1={Math.min(P[0].x, P[1]?.x ?? P[0].x) - u * 14} x2={Math.max(P[0].x, P[1]?.x ?? P[0].x) + u * 14} y1={P[0].y} y2={P[0].y} strokeWidth={u * 1.1} />}
            {m.kind === "line" && m.ref === "vertical" && <line className="px-guide" y1={Math.min(P[0].y, P[1]?.y ?? P[0].y) - u * 14} y2={Math.max(P[0].y, P[1]?.y ?? P[0].y) + u * 14} x1={P[0].x} x2={P[0].x} strokeWidth={u * 1.1} />}
            <polyline className="px-line" data-sel={sel} points={P.map((p) => `${p.x},${p.y}`).join(" ")} strokeWidth={u * 2} />
            {P.map((p, k) => <circle key={k} className="px-dot" data-sel={sel} cx={p.x} cy={p.y} r={u * 3} strokeWidth={u * 1.4} />)}
            {labels && at && <text {...labelPos(at, text, fs, u, w)} fontSize={fs} strokeWidth={fs * 0.28}>{text}</text>}
          </g>
        );
      })}
    </g>
  );
};

interface StageProps { photoId: string | null; width: number; height: number; marks?: Mark[]; alt: string; children?: ReactNode; labels?: boolean; selected?: number | null; live?: boolean; style?: React.CSSProperties;
  onPointerDown?: PointerEventHandler<SVGSVGElement>; onPointerMove?: PointerEventHandler<SVGSVGElement>; onPointerUp?: PointerEventHandler<SVGSVGElement> }
export const Stage = forwardRef<SVGSVGElement, StageProps>(function Stage({ photoId, width, height, marks = [], alt, children, labels, selected, live, style, ...ev }, ref) {
  const url = useSignedUrl(photoId);
  return (
    <svg ref={ref} className="px-stage" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={alt} style={style} data-testid="px-stage" {...ev}>
      <rect width={width} height={height} fill="hsl(var(--muted))" />
      {url.data && <image href={url.data} width={width} height={height} data-testid="px-image" />}
      {!url.data && <text x={width / 2} y={height / 2} textAnchor="middle" fontSize={Math.max(width, height) / 30} style={{ fill: "hsl(var(--muted-foreground))", stroke: "none" }}>{url.isError ? "Não foi possível abrir a foto" : "Carregando a foto…"}</text>}
      <MarkShapes marks={marks} w={width} h={height} selected={selected} labels={labels} live={live} />
      {children}
    </svg>
  );
});
