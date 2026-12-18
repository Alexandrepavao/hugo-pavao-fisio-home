// HP Chat · 02.7 — leitura do CSV de faturas e dos valores digitados. Dados fictícios.
import { describe, expect, it } from "vitest";
import { CSV_MAX_ROWS, CSV_TEMPLATE, parseDateInput, parseInvoiceCsv, parseMoneyInput } from "./invoiceCsv";
import { ADJ_KIND, EVENT_LABEL, PROPOSAL_STATE, RECON_STATE, centsToMicros, fmtMonth } from "./format";

describe("valores digitados em formato brasileiro", () => {
  it("milhar, decimal e símbolo", () => {
    expect(parseMoneyInput("1.234,56")).toBe(1234.56); expect(parseMoneyInput("1234,56")).toBe(1234.56); expect(parseMoneyInput("1234.56")).toBe(1234.56); expect(parseMoneyInput("R$ 1.234,56")).toBe(1234.56);
    expect(parseMoneyInput("1.234.567,89")).toBe(1234567.89); expect(parseMoneyInput("1,234.56")).toBe(1234.56); expect(parseMoneyInput("0,0132")).toBe(0.0132); expect(parseMoneyInput("-0,05")).toBe(-0.05); expect(parseMoneyInput("500")).toBe(500);
  });
  it("vazio é nulo e texto inválido é NaN (nunca zero)", () => {
    expect(parseMoneyInput("")).toBeNull(); expect(parseMoneyInput(null)).toBeNull(); expect(parseMoneyInput("  ")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNaN(); expect(parseMoneyInput("12a")).toBeNaN(); expect(parseMoneyInput("1;2")).toBeNaN();
  });
  it("datas ISO e brasileiras; inexistentes recusadas", () => {
    expect(parseDateInput("2026-11-30")).toBe("2026-11-30"); expect(parseDateInput("30/11/2026")).toBe("2026-11-30"); expect(parseDateInput("2026-02-30")).toBeNull(); expect(parseDateInput("31/04/2026")).toBeNull(); expect(parseDateInput("x")).toBeNull(); expect(parseDateInput("")).toBeNull();
  });
});

describe("CSV de faturas", () => {
  it("o modelo do Hub é lido sem erro", () => {
    const p = parseInvoiceCsv(CSV_TEMPLATE); expect(p.fatal).toBeNull(); expect(p.rows).toHaveLength(1); expect(p.rows[0].errors).toEqual([]);
    expect(p.rows[0].payload).toMatchObject({ account: "BA-0001", number: "INV-0001", period_from: "2026-11-01", period_to: "2026-11-30", currency: "BRL", original: 1700, taxes: 170, credits: 50, adjustments: 0, total: 1820, source: "csv" });
  });
  it("vírgula como separador, datas brasileiras, aspas e BOM", () => {
    const csv = '\uFEFFconta,numero,periodo_inicio,periodo_fim,valor,total\n"BA, 2",INV-9,01/10/2026,31/10/2026,"10.50",10.5\n';
    const p = parseInvoiceCsv(csv); expect(p.fatal).toBeNull(); expect(p.rows[0].payload).toMatchObject({ account: "BA, 2", number: "INV-9", period_from: "2026-10-01", original: 10.5, total: 10.5, currency: "BRL" });
  });
  it("sem a coluna total, o total é calculado (original − créditos + ajustes + impostos) sem erro de float", () => {
    const p = parseInvoiceCsv("conta;numero;periodo_inicio;periodo_fim;valor;impostos;creditos;ajustes\nA;N1;2026-10-01;2026-10-31;0,1;0,2;0;0\n"); expect(p.rows[0].payload?.total).toBe(0.3);
  });
  it("moeda estrangeira exige câmbio e fonte; datas e valores inválidos viram erro por linha", () => {
    const p = parseInvoiceCsv("conta;numero;periodo_inicio;periodo_fim;moeda;valor;cambio;fonte_cambio\nA;N1;2026-10-01;2026-10-31;USD;1;;\nA;N2;2026-10-01;2026-10-31;USD;1;5,12;PTAX\nA;N3;2026-13-01;2026-10-31;BRL;abc;;\n;N4;2026-10-01;2026-10-31;BRL;1;;\n");
    expect(p.rows[0].payload).toBeNull(); expect(p.rows[0].errors.join()).toContain("câmbio"); expect(p.rows[1].payload).toMatchObject({ currency: "USD", fx_rate: 5.12, fx_source: "PTAX" });
    expect(p.rows[2].errors.join()).toContain("data inválida"); expect(p.rows[2].errors.join()).toContain("valor inválido"); expect(p.rows[3].errors.join()).toContain("account");
    expect(p.rows.map((r) => r.line)).toEqual([2, 3, 4, 5]);
  });
  it("colunas obrigatórias, arquivo vazio, excesso de linhas e tamanho são recusados com mensagem", () => {
    expect(parseInvoiceCsv("conta;numero\nA;N1\n").fatal).toContain("Faltam colunas obrigatórias"); expect(parseInvoiceCsv("").fatal).toContain("cabeçalho"); expect(parseInvoiceCsv("conta;numero;periodo_inicio;periodo_fim;valor\n").fatal).toContain("cabeçalho");
    const many = "conta;numero;periodo_inicio;periodo_fim;valor\n" + Array.from({ length: CSV_MAX_ROWS + 1 }, (_, i) => `A;N${i};2026-10-01;2026-10-31;1`).join("\n"); expect(parseInvoiceCsv(many).fatal).toContain("Muitas linhas");
    expect(parseInvoiceCsv("x".repeat(1_000_001)).fatal).toContain("grande demais");
  });
  it("conteúdo estranho não é interpretado: fórmula vira texto na conta, nada é executado", () => {
    const p = parseInvoiceCsv('conta;numero;periodo_inicio;periodo_fim;valor\n=HYPERLINK("http://x");N1;2026-10-01;2026-10-31;1\n'); expect(p.rows[0].payload?.account).toContain("HYPERLINK");
  });
});

describe("rótulos da conciliação", () => {
  it("os 9 estados têm rótulo, cor e explicação", () => {
    const e = ["aguardando_dados", "estimado", "classificado", "conferido_analytics", "aguardando_fatura", "conciliado", "parcialmente_conciliado", "divergente", "em_revisao"]; expect(Object.keys(RECON_STATE).sort()).toEqual([...e].sort());
    for (const k of e) { expect(RECON_STATE[k].label.length).toBeGreaterThan(3); expect(RECON_STATE[k].hint.length).toBeGreaterThan(10); } expect(RECON_STATE.conciliado.tone).toBe("success"); expect(RECON_STATE.divergente.tone).toBe("danger");
  });
  it("tipos de ajuste, eventos, propostas, mês e centavos", () => {
    expect(Object.keys(ADJ_KIND)).toContain("arredondamento"); expect(EVENT_LABEL.reaberta).toBe("Mês reaberto"); expect(PROPOSAL_STATE.convertida.tone).toBe("success");
    expect(fmtMonth("2026-11-01")).toBe("nov/2026"); expect(fmtMonth("2026-01-01")).toBe("jan/2026"); expect(centsToMicros(182)).toBe(1_820_000);
  });
});
