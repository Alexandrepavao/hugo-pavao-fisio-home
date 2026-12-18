// HP Chat · Central de Custos (02.6.1) — regras de apresentação, com valores fictícios.
import { describe, expect, it } from "vitest";
import { todaySP, addDays, budgetState, categoryLabel, daysBetween, deltaPct, fmtDay, fmtMoney, fmtRate, freeTierText, noticeFor, periodFor, projectionText } from "./format";

const nb = (s: string) => s.replace(/\u00a0/g, " ");

describe("dinheiro em micros", () => {
  it("formata reais com 2 casas e tarifas com 2 a 4 casas", () => {
    expect(nb(fmtMoney(500_000_000))).toBe("R$ 500,00"); expect(nb(fmtMoney(35_000))).toBe("R$ 0,04");
    expect(nb(fmtRate(35_000))).toBe("R$ 0,035"); expect(nb(fmtRate(321_700))).toBe("R$ 0,3217"); expect(nb(fmtRate(0))).toBe("R$ 0,00");
  });
  it("custo ausente é DESCONHECIDO, nunca R$ 0,00", () => {
    expect(fmtMoney(null)).toBe("desconhecido"); expect(fmtMoney(undefined)).toBe("desconhecido"); expect(fmtMoney(Number.NaN)).toBe("desconhecido");
    expect(nb(fmtMoney(0))).toBe("R$ 0,00");
    expect(fmtRate(null)).toBe("—");
  });
  it("respeita a moeda de cobrança original", () => { expect(nb(fmtMoney(1_500_000, "USD"))).toContain("US$"); });
});

describe("datas e períodos (America/Sao_Paulo, a partir do hoje do servidor)", () => {
  it("rótulos de dia sem depender do fuso do navegador", () => { expect(fmtDay("2026-12-18")).toBe("18/12"); expect(fmtDay("2026-12-18", true)).toBe("18/12/2026"); expect(fmtDay("lixo")).toBe("lixo"); });
  it("atalhos de período", () => {
    expect(periodFor("hoje", "2026-12-18")).toEqual({ from: "2026-12-18", to: "2026-12-18" });
    expect(periodFor("7d", "2026-12-18")).toEqual({ from: "2026-12-12", to: "2026-12-18" });
    expect(periodFor("30d", "2026-12-18")).toEqual({ from: "2026-11-19", to: "2026-12-18" });
    expect(periodFor("mes", "2026-12-18")).toEqual({ from: "2026-12-01", to: "2026-12-18" });
    expect(periodFor("mes_anterior", "2026-12-18")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodFor("mes_anterior", "2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodFor("mes_anterior", "2027-03-10")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });
  it("hoje é o dia de São Paulo, mesmo quando em UTC já virou o dia", () => {
    expect(todaySP(new Date("2026-12-19T02:30:00Z"))).toBe("2026-12-18"); expect(todaySP(new Date("2026-12-19T03:00:00Z"))).toBe("2026-12-19");
  });
  it("soma de dias atravessa mês e ano", () => { expect(addDays("2026-12-31", 1)).toBe("2027-01-01"); expect(addDays("2027-03-01", -1)).toBe("2027-02-28"); expect(daysBetween("2026-12-01", "2026-12-18")).toBe(17); });
});

describe("variação", () => {
  it("sem base não inventa percentual", () => { expect(deltaPct(100, 0)).toBeNull(); expect(deltaPct(100, null)).toBeNull(); expect(deltaPct(100, undefined)).toBeNull(); });
  it("compara com a base", () => {
    expect(deltaPct(150, 100)).toEqual({ dir: "up", text: "50% a mais" }); expect(deltaPct(50, 100)).toEqual({ dir: "down", text: "50% a menos" });
    expect(deltaPct(100, 100)).toEqual({ dir: "flat", text: "igual" }); expect(deltaPct(103.7, 100)?.text).toBe("3,7% a mais");
  });
});

describe("orçamento", () => {
  it("estados e próximo limite (50/75/90/100)", () => {
    expect(budgetState(10)).toMatchObject({ tone: "ok", next: 50 }); expect(budgetState(50)).toMatchObject({ tone: "attention", next: 75 });
    expect(budgetState(80)).toMatchObject({ tone: "warning", next: 90 }); expect(budgetState(95)).toMatchObject({ tone: "danger", next: 100 });
    expect(budgetState(120)).toMatchObject({ tone: "danger", next: null }); expect(budgetState(120).label).toContain("nada é interrompido"); expect(budgetState(null).tone).toBe("ok");
  });
  it("projeção só com dados suficientes; nunca como compromisso", () => {
    expect(projectionText(null).main).toBe("Sem dados ainda");
    expect(projectionText({ days_used: 3, expected: null })).toMatchObject({ main: "Em formação" });
    const p = projectionText({ days_used: 14, expected: 300_000_000, low: 250_000_000, high: 360_000_000 });
    expect(nb(p.main)).toBe("R$ 300,00"); expect(nb(p.range ?? "")).toBe("entre R$ 250,00 e R$ 360,00"); expect(p.note).toContain("estimativa");
  });
  it("franquia gratuita: usadas e restantes", () => { expect(freeTierText(312, 1000)).toBe("312 de 1.000 usadas · 688 restantes"); expect(freeTierText(1200, 1000)).toContain("0 restantes"); expect(freeTierText(0, 0)).toBe("sem franquia"); });
});

describe("aviso do compositor", () => {
  it("só mostra o que o servidor estimou", () => {
    expect(noticeFor(null)).toBeNull(); expect(noticeFor({ ok: false })).toBeNull(); expect(noticeFor({ ok: true })).toBeNull();
    expect(noticeFor({ ok: true, charge: "free", free_tier: { used: 312, limit: 1000 } })).toEqual({ tone: "free", text: "Sem custo · franquia mensal 312/1.000" });
    expect(nb(noticeFor({ ok: true, charge: "charged", micros: 35_000, currency: "BRL", category: "utility" })?.text ?? "")).toBe("Custo estimado R$ 0,035 · Utilidade");
  });
  it("sem tarifa ou mercado: custo desconhecido, com o motivo, nunca gratuito", () => {
    expect(noticeFor({ ok: true, charge: "unknown", reason: "mercado" })).toEqual({ tone: "unknown", text: "Custo desconhecido (país do destino sem tarifa cadastrada)" });
    expect(noticeFor({ ok: true, charge: "unknown", reason: "tarifa" })?.tone).toBe("unknown"); expect(noticeFor({ ok: true, charge: "unknown", reason: "categoria" })?.text).toContain("categoria não identificada");
  });
  it("rótulos de categoria", () => { expect(categoryLabel("utility")).toBe("Utilidade"); expect(categoryLabel(null)).toBe("Categoria não informada"); expect(categoryLabel("nova_da_meta")).toBe("nova_da_meta"); });
});
