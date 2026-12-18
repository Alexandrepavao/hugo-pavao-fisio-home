/** HP Avaliação Postural — tipos, cálculo de ângulo (espelha private.posture_mark_value do banco: o banco é a fonte final) e preparo da foto no navegador. */

export type PView = "anterior" | "posterior" | "lateral_d" | "lateral_e";
export const VIEWS: { id: PView; label: string; short: string }[] = [
  { id: "anterior", label: "Vista anterior (de frente)", short: "Anterior" },
  { id: "posterior", label: "Vista posterior (de costas)", short: "Posterior" },
  { id: "lateral_d", label: "Lateral direita", short: "Lateral D" },
  { id: "lateral_e", label: "Lateral esquerda", short: "Lateral E" },
];
export const viewLabel = (v: string) => VIEWS.find((x) => x.id === v)?.short ?? "Geral";

export interface Pt { x: number; y: number }
export type MarkKind = "angle3" | "line";
export type LineRef = "horizontal" | "vertical";
export interface Mark { id?: string; kind: MarkKind; ref: LineRef | null; label: string | null; points: Pt[]; value?: number }
export interface PhotoView { id: string; view: PView; width: number; height: number; path?: string; share_with_patient?: boolean; share_marks?: boolean; marks: Mark[] }
export interface Finding { view: string; label: string; side: string | null; note: string | null }
export interface Assessment {
  id: string; person_id: string; assessed_on: string; status: "draft" | "finalized"; rev: number; setup_notes: string | null; internal_notes: string | null; patient_summary: string | null;
  patient_visible: boolean; published_version: number; published_at: string | null; consent_ok: boolean; photos: PhotoView[]; findings: Finding[]; missing: string[]; can_publish: boolean; unpublished_changes: boolean;
}
export interface ListItem { id: string; assessed_on: string; status: string; patient_visible: boolean; published_version: number; photos: number; marks: number; findings: number; professional: string | null }
export interface PostureList { consent_ok: boolean; items: ListItem[] }
export interface PatientItem { id: string; assessed_on: string; published_at: string; version: number; professional: string | null; content: { assessed_on: string; summary: string | null; photos: PhotoView[] } }

/** Data pura (AAAA-MM-DD) para dd/mm/aaaa, sem passar por fuso (new Date("2026-12-02") viraria 01/12 em São Paulo). */
export const dayBR = (d: string | null | undefined) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "—");
export const BUCKET = "posture-private";
export const photoPath = (id: string) => `${id}/foto.jpg`;

/** Valor em graus — mesma conta do banco, em pixels (coordenadas normalizadas distorceriam o ângulo numa foto não quadrada). Retorna null se os pontos não bastam. */
export function markValue(kind: MarkKind, ref: LineRef | null, pts: Pt[], w: number, h: number): number | null {
  const P = pts.map((p) => ({ x: p.x * w, y: p.y * h }));
  const r1 = (n: number) => Math.round(n * 10) / 10;
  if (kind === "angle3") {
    if (P.length !== 3) return null;
    const v1 = { x: P[0].x - P[1].x, y: P[0].y - P[1].y }; const v2 = { x: P[2].x - P[1].x, y: P[2].y - P[1].y };
    const l1 = Math.hypot(v1.x, v1.y), l2 = Math.hypot(v2.x, v2.y); if (!l1 || !l2) return null;
    const c = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (l1 * l2)));
    return r1((Math.acos(c) * 180) / Math.PI);
  }
  if (P.length !== 2 || !ref || (P[0].x === P[1].x && P[0].y === P[1].y)) return null;
  const dx = P[1].x - P[0].x, dy = P[1].y - P[0].y;
  // sinal +: 2º ponto mais baixo (referência horizontal) ou mais à direita (referência vertical); intervalo (-90, 90]
  let a = ((ref === "horizontal" ? Math.atan2(dy, dx) : Math.atan2(dx, dy)) * 180) / Math.PI;
  if (a > 90) a -= 180; else if (a <= -90) a += 180;
  const out = r1(a); return Object.is(out, -0) ? 0 : out;
}
export const fmtDeg = (v: number | null | undefined) => v == null ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°`;
export const MARK_NAME: Record<string, string> = { angle3: "Ângulo (3 pontos)", "line:horizontal": "Inclinação (ref. horizontal)", "line:vertical": "Inclinação (ref. vertical)" };
export const markName = (m: Pick<Mark, "kind" | "ref">) => MARK_NAME[m.kind === "line" ? `line:${m.ref}` : "angle3"];
export const pointsNeeded = (kind: MarkKind) => (kind === "angle3" ? 3 : 2);

/** Diferença descritiva entre duas medições do MESMO rótulo (sem interpretação clínica). */
export function compareMarks(a: Mark[], b: Mark[]): { label: string; kind: string; before: number | null; after: number | null; diff: number | null }[] {
  const key = (m: Mark) => `${(m.label ?? "").trim().toLowerCase()}|${m.kind}|${m.ref ?? ""}`;
  const mb = new Map(b.filter((m) => (m.label ?? "").trim()).map((m) => [key(m), m]));
  return a.filter((m) => (m.label ?? "").trim() && mb.has(key(m))).map((m) => {
    const o = mb.get(key(m))!; const before = m.value ?? null, after = o.value ?? null;
    return { label: m.label!.trim(), kind: markName(m), before, after, diff: before != null && after != null ? Math.round((after - before) * 10) / 10 : null };
  });
}

export const MAX_SIDE = 1600;
/** Reduz e regrava a foto como JPEG: isso descarta EXIF e GPS e mantém o arquivo longe do limite do bucket (5 MB). Corrige a orientação do celular. */
export async function prepareJpeg(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("Escolha um arquivo de imagem.");
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("Não foi possível ler esta imagem. Use uma foto JPEG ou PNG."); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height)); const width = Math.max(64, Math.round(bmp.width * scale)), height = Math.max(64, Math.round(bmp.height * scale));
  const cv = document.createElement("canvas"); cv.width = width; cv.height = height; const ctx = cv.getContext("2d"); if (!ctx) throw new Error("Seu navegador não conseguiu preparar a imagem.");
  ctx.drawImage(bmp, 0, 0, width, height); bmp.close();
  const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/jpeg", 0.86)); if (!blob) throw new Error("Não foi possível preparar a imagem.");
  return { blob, width, height };
}
