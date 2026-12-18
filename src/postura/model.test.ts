import { describe, expect, it } from "vitest";
import { compareMarks, markValue, pointsNeeded, viewLabel, type Mark } from "./model";

describe("ângulo e inclinação (mesma conta do banco, em pixels)", () => {
  it("90° entre um ponto acima e um à direita do vértice", () => {
    expect(markValue("angle3", null, [{ x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }], 1000, 1000)).toBe(90);
  });
  it("reta horizontal sobre a horizontal = 0, sem -0", () => {
    const v = markValue("line", "horizontal", [{ x: 0.8, y: 0.5 }, { x: 0.2, y: 0.5 }], 1000, 1000);
    expect(v).toBe(0); expect(Object.is(v, -0)).toBe(false);
  });
  it("inclinações conhecidas e sinal", () => {
    expect(markValue("line", "vertical", [{ x: 0.5, y: 0.2 }, { x: 0.6, y: 0.7 }], 1000, 1000)).toBe(11.3);
    expect(markValue("line", "horizontal", [{ x: 0.2, y: 0.5 }, { x: 0.7, y: 0.6 }], 1000, 1000)).toBe(11.3);
    expect(markValue("line", "horizontal", [{ x: 0.2, y: 0.6 }, { x: 0.7, y: 0.5 }], 1000, 1000)).toBe(-11.3);
  });
  it("foto não quadrada: a diagonal de 2000×1000 mede 26,6°, não 45°", () => {
    expect(markValue("line", "horizontal", [{ x: 0, y: 0 }, { x: 1, y: 1 }], 2000, 1000)).toBe(26.6);
    expect(markValue("line", "horizontal", [{ x: 0, y: 0 }, { x: 1, y: 1 }], 1000, 1000)).toBe(45);
  });
  it("pontos coincidentes ou em número errado não geram valor", () => {
    expect(markValue("angle3", null, [{ x: 0.1, y: 0.1 }, { x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }], 100, 100)).toBeNull();
    expect(markValue("angle3", null, [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }], 100, 100)).toBeNull();
    expect(markValue("line", null, [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }], 100, 100)).toBeNull();
    expect(pointsNeeded("angle3")).toBe(3); expect(pointsNeeded("line")).toBe(2);
  });
});

describe("comparação descritiva", () => {
  const m = (label: string, value: number, ref: "horizontal" | "vertical" = "horizontal"): Mark => ({ kind: "line", ref, label, points: [], value });
  it("compara só o mesmo rótulo e tipo, com diferença aritmética", () => {
    const r = compareMarks([m("Ombros", 3.2), m("Pelve", 1), m("   ", 5)], [m("ombros", 1.1), m("Pelve", 2, "vertical")]);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ label: "Ombros", before: 3.2, after: 1.1, diff: -2.1 });
  });
  it("rótulo das vistas", () => { expect(viewLabel("lateral_d")).toBe("Lateral D"); expect(viewLabel("x")).toBe("Geral"); });
});
