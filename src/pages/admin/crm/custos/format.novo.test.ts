// HP Chat · Central de Custos (02.6.1) — regras de apresentação, com valores fictícios.
import { describe, expect, it } from "vitest";
import { signedMoney, signedPct, todayBr, daysAgoBr, todaySP, addDays, budgetState, categoryLabel, daysBetween, deltaPct, fmtDay, fmtMoney, fmtRate, freeTierText, noticeFor, periodFor, projectionText, csvCell, microsToDecimal, statementCsv, alertLabel, exhaustionText, RISK_LABEL, type StatementRow, type BudgetProjection } from "./format";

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

describe("02.6.2: exportação e períodos", () => {
  it("dinheiro exportado é decimal exato, sem ponto flutuante", () => {
    expect(microsToDecimal(35_000)).toBe("0,035000"); expect(microsToDecimal(321_700)).toBe("0,321700"); expect(microsToDecimal(1_234_567_890)).toBe("1234,567890");
    expect(microsToDecimal(0)).toBe("0,000000"); expect(microsToDecimal(null)).toBe(""); expect(microsToDecimal(-1_500_000)).toBe("-1,500000"); expect(microsToDecimal(300_000)).toBe("0,300000");
  });
  it("células: aspas duplicadas e fórmulas neutralizadas (injeção em planilha)", () => {
    expect(csvCell('Ana "A"; Lima')).toBe('"Ana ""A""; Lima"'); expect(csvCell("=HYPERLINK(\"http://x\")")).toContain("'="); expect(csvCell("+55 11")).toBe("'+55 11"); expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-1,50")).toBe("-1,50"); expect(csvCell(null)).toBe(""); expect(csvCell("linha1\nlinha2")).toBe('"linha1\nlinha2"');
  });
  const row: StatementRow = { id: "1", at: "2026-12-18T15:00:00Z", wamid: "wamid.X1", contact: "Ana N. · …0001", conversation_id: null, attendant: "Gestor", unit: "Unidade A", category: "utility", category_source: "meta", charge: "tarifada", free_reason: null,
    status: "read", level: "classificado", market: "Brazil", rate_micros: 35_000, rate_valid_from: "2026-10-01", rate_source: "t.xlsx", rate_source_kind: "lista", amount_micros: 35_000, currency: "BRL", billing_currency: "BRL", info_source: "webhook da Meta (pricing)", reconciliation: "nao_conciliado" };
  it("extrato em CSV: BOM, separador ;, sem texto de mensagem, desconhecido nunca vira zero", () => {
    const csv = statementCsv([row, { ...row, id: "2", wamid: "wamid.X2", amount_micros: null, rate_micros: null, charge: "desconhecida", level: "desconhecido" }]);
    expect(csv.charCodeAt(0)).toBe(0xfeff); const lines = csv.trim().split("\r\n"); expect(lines).toHaveLength(3);
    expect(lines[0].split(";")[1]).toBe("ID da mensagem"); expect(lines[1]).toContain("0,035000"); expect(lines[1]).toContain("Não conciliado"); expect(lines[1]).toContain("Lida"); expect(lines[1]).toContain("informada pela Meta");
    expect(lines[2]).toContain("desconhecido"); expect(lines[2]).not.toContain("0,000000"); expect(csv).not.toMatch(/\d{12,}/);
  });
  it("moeda diferente da de cobrança não é convertida em silêncio", () => {
    expect(statementCsv([{ ...row, currency: "USD" }])).toContain("câmbio não aplicado");
  });
  it("“ontem” e período anterior", () => {
    expect(periodFor("ontem", "2026-12-18")).toEqual({ from: "2026-12-17", to: "2026-12-17" }); expect(periodFor("ontem", "2026-01-01")).toEqual({ from: "2025-12-31", to: "2025-12-31" });
  });
});

describe("02.6.3: rótulos e projeção", () => {
  it("rótulos dos avisos", () => { expect([50, 75, 90, 100].map(alertLabel)).toEqual(["acompanhamento", "atenção", "crítico", "atingido"]); expect(alertLabel(60)).toBe("60%"); });
  const base: BudgetProjection = { month: "2026-12", budget_micros: 500_000_000, spent_micros: 100_000_000, insufficient_history: false, history_days: 10, days_left: 13, balance_micros: 400_000_000, previous: { same_days_micros: 0, month_micros: 0 } };
  it("data de esgotamento: só quando o ritmo esgota dentro do mês", () => {
    expect(exhaustionText({ ...base, exhaustion_date: "2026-12-28", risk: "alto" })).toBe("por volta de 28/12/2026 no ritmo dos últimos 7 dias");
    expect(exhaustionText({ ...base, exhaustion_date: null, risk: "baixo" })).toBe("não se esgota neste mês no ritmo atual");
    expect(exhaustionText({ ...base, budget_micros: null, exhaustion_date: null })).toBe("sem orçamento cadastrado");
    expect(exhaustionText({ ...base, risk: "estourado", exhaustion_date: "2026-12-18" })).toBe("o orçamento do mês já foi consumido");
    expect(exhaustionText({ ...base, insufficient_history: true })).toBe("sem projeção (histórico insuficiente)");
  });
  it("risco tem rótulo e cor", () => { expect(RISK_LABEL.baixo.tone).toBe("success"); expect(RISK_LABEL.alto.tone).toBe("danger"); expect(RISK_LABEL.estourado.label).toContain("estourado"); });
});

describe("02.6.4: diferenças e datas", () => {
  it("diferença com sinal; abaixo de 1 centavo mostra 4 casas; nulo nunca vira zero", () => {
    expect(signedMoney(null)).toBe("—"); expect(signedMoney(0)).toMatch(/R\$\s0,00$/); expect(signedMoney(1_500_000)).toMatch(/^\+R\$\s1,50$/); expect(signedMoney(-30_000)).toMatch(/^−R\$\s0,03$/);
    expect(signedMoney(-1_000)).toMatch(/^−R\$\s0,001$/); expect(signedMoney(-1_000)).not.toMatch(/0,00$/);
    expect(signedPct(null)).toBe("—"); expect(signedPct(-2.9)).toMatch(/^−2,9/); expect(signedPct(3)).toMatch(/^\+3/);
  });
  it("hoje em São Paulo (UTC−3): 01h UTC ainda é o dia anterior", () => {
    expect(todayBr(Date.parse("2026-12-18T01:00:00Z"))).toBe("2026-12-17"); expect(todayBr(Date.parse("2026-12-18T03:00:00Z"))).toBe("2026-12-18");
    expect(daysAgoBr(29, Date.parse("2026-12-18T12:00:00Z"))).toBe("2026-11-19");
  });
});
