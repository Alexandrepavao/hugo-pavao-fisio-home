import { describe, expect, it } from "vitest";
import { deltaOf, deltaPp, fmtDuration, rangeFor, sparkOf } from "./kpi";

describe("HP Oportunidades — indicadores (lógica de apresentação)", () => {
  it("período anterior tem o mesmo tamanho e termina na véspera", () => {
    const r = rangeFor("30", new Date(2026, 11, 15)); // 15/12/2026
    expect(r.from).toBe("2026-11-16"); expect(r.to).toBe("2026-12-15"); expect(r.days).toBe(30);
    expect(r.pTo).toBe("2026-11-15"); expect(r.pFrom).toBe("2026-10-17"); expect(r.bucket).toBe("week");
  });
  it("'Este mês' vai do dia 1 até hoje e compara com o mesmo número de dias antes", () => {
    const r = rangeFor("mes", new Date(2026, 11, 10)); expect(r.from).toBe("2026-12-01"); expect(r.days).toBe(10); expect(r.pTo).toBe("2026-11-30"); expect(r.pFrom).toBe("2026-11-21"); expect(r.bucket).toBe("day");
  });
  it("granularidade: até 14 dias = dia; até 120 = semana; acima = mês", () => {
    expect(rangeFor("7").bucket).toBe("day"); expect(rangeFor("90").bucket).toBe("week"); expect(rangeFor("365").bucket).toBe("month");
  });
  it("variação: sem base anterior não inventa percentual", () => {
    expect(deltaOf(10, null)).toBeNull(); expect(deltaOf(null, 10)).toBeNull(); expect(deltaOf(0, 0)).toBeNull();
    expect(deltaOf(5, 0)?.text).toMatch(/sem base/); expect(deltaOf(5, 0)?.dir).toBe("flat");
  });
  it("variação: sobe, desce e fica igual (sem juízo de bom/ruim, sem verde)", () => {
    const up = deltaOf(150, 100); expect(up?.dir).toBe("up"); expect(up?.text).toMatch(/\+50%/); expect(up?.good).toBeUndefined();
    const down = deltaOf(50, 100); expect(down?.dir).toBe("down"); expect(down?.text).toMatch(/−50%/);
    expect(deltaOf(100, 100)?.dir).toBe("flat");
  });
  it("taxas em pontos percentuais", () => {
    expect(deltaPp(0.3, 0.2)?.text).toMatch(/\+10 p\.p\./); expect(deltaPp(0.1, 0.2)?.dir).toBe("down"); expect(deltaPp(null, 0.2)).toBeNull(); expect(deltaPp(0.2, 0.2)?.dir).toBe("flat");
  });
  it("duração legível, com singular e plural, e traço sem dado", () => {
    expect(fmtDuration(null)).toEqual({ value: "—" }); expect(fmtDuration(0.01)).toEqual({ value: "1", unit: "minuto" }); expect(fmtDuration(0.5)).toEqual({ value: "30", unit: "minutos" });
    expect(fmtDuration(1)).toEqual({ value: "1", unit: "hora" }); expect(fmtDuration(5)).toEqual({ value: "5", unit: "horas" }); expect(fmtDuration(72)).toEqual({ value: "3", unit: "dias" });
  });
  it("minigráfico só com série real: precisa de 2+ pontos e algum valor diferente de zero", () => {
    expect(sparkOf(undefined, "a")).toBeUndefined(); expect(sparkOf([{ a: 1 }], "a")).toBeUndefined(); expect(sparkOf([{ a: 0 }, { a: 0 }], "a")).toBeUndefined(); expect(sparkOf([{ a: 0 }, { a: 3 }], "a")).toEqual([0, 3]);
  });
});
