// HP Growth — avisos comerciais por e-mail (preparado): modo simulado por padrão, destinatário de teste controlado, sem segredo em erro, sem endereço no banco.
import { describe, expect, it, vi } from "vitest";
import { deliver, isEmail, mailConfig, processOutbox, safeError, type OutboxItem, type OutboxStore } from "../../functions/_shared/biz-alert-mail";

const item: OutboxItem = { id: "o1", to: "gestor@exemplo.com.br", subject: "HP Growth: Leads sem atendimento (prioridade alta)", body: "Aviso informativo." };
const KEY = "re_ABCDEF1234567890";

describe("configuração", () => {
  it("padrão e qualquer valor estranho = mock (nada é enviado)", () => {
    expect(mailConfig({}).mode).toBe("mock"); expect(mailConfig({ BIZ_ALERT_MAIL_MODE: "real" }).mode).toBe("mock");
    expect(mailConfig({ BIZ_ALERT_MAIL_MODE: "talvez", RESEND_API_KEY: KEY, BIZ_ALERT_MAIL_FROM: "a@b.com" }).mode).toBe("mock");
  });
  it("os modos do HP Chat NÃO ligam este envio (variáveis separadas)", () => {
    expect(mailConfig({ CHAT_NOTIFY_MODE: "real", CHAT_NOTIFY_CONFIRM: "ENVIAR_DE_VERDADE", RESEND_API_KEY: KEY, EMAIL_FROM: "hp@exemplo.com" }).mode).toBe("mock");
  });
  it("teste exige chave, remetente e destinatário de teste válido", () => {
    expect(mailConfig({ BIZ_ALERT_MAIL_MODE: "teste", RESEND_API_KEY: KEY, EMAIL_FROM: "hp@exemplo.com", BIZ_ALERT_MAIL_TEST_RECIPIENT: "x@exemplo.com" }).mode).toBe("teste");
    expect(mailConfig({ BIZ_ALERT_MAIL_MODE: "teste", RESEND_API_KEY: KEY, EMAIL_FROM: "hp@exemplo.com" }).mode).toBe("mock");
    expect(mailConfig({ BIZ_ALERT_MAIL_MODE: "teste", RESEND_API_KEY: KEY, EMAIL_FROM: "hp@exemplo.com", BIZ_ALERT_MAIL_TEST_RECIPIENT: "inválido" }).mode).toBe("mock");
  });
  it("real exige confirmação explícita além da chave e do remetente", () => {
    const base = { BIZ_ALERT_MAIL_MODE: "real", RESEND_API_KEY: KEY, EMAIL_FROM: "HP Group <contato@hpfisioterapia.com.br>" };
    expect(mailConfig(base).mode).toBe("mock"); expect(mailConfig({ RESEND_API_KEY: KEY, EMAIL_FROM: "HP Group <contato@hpfisioterapia.com.br>" }).mode).toBe("mock");
    expect(mailConfig({ ...base, BIZ_ALERT_MAIL_CONFIRM: "ENVIAR_DE_VERDADE" }).mode).toBe("real");
  });
  it("e-mail válido", () => { expect(isEmail("a@b.com")).toBe(true); expect(isEmail("a@b")).toBe(false); expect(isEmail("a b@c.com")).toBe(false); expect(isEmail(null)).toBe(false); });
});

describe("envio", () => {
  it("mock não chama a rede", async () => {
    const f = vi.fn(); expect(await deliver({ mode: "mock" }, item, f as unknown as typeof fetch)).toEqual({ status: "simulado" }); expect(f).not.toHaveBeenCalled();
  });
  it("teste envia só ao destinatário de teste e marca o assunto", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const r = await deliver({ mode: "teste", apiKey: KEY, from: "hp@exemplo.com", testRecipient: "teste@exemplo.com" }, item, f as unknown as typeof fetch);
    expect(r.status).toBe("enviado"); const [url, init] = f.mock.calls[0]; const body = JSON.parse(init.body);
    expect(url).toBe("https://api.resend.com/emails"); expect(body.to).toEqual(["teste@exemplo.com"]); expect(body.subject.startsWith("[TESTE] ")).toBe(true); expect(JSON.stringify(body)).not.toContain("gestor@exemplo.com.br");
    expect(init.headers["idempotency-key"]).toBe("hpgrowth-alert-o1");
  });
  it("real envia ao destinatário do item", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, item, f as unknown as typeof fetch); expect(JSON.parse(f.mock.calls[0][1].body).to).toEqual(["gestor@exemplo.com.br"]);
  });
  it("destinatário inválido é ignorado; falha do provedor é falha, sem vazar a chave", async () => {
    const f = vi.fn();
    expect((await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, { ...item, to: "sem-arroba" }, f as unknown as typeof fetch)).status).toBe("ignorado"); expect(f).not.toHaveBeenCalled();
    const boom = vi.fn().mockRejectedValue(new Error(`falhou com Bearer ${KEY}`));
    const r = await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, item, boom as unknown as typeof fetch); expect(r.status).toBe("falha"); expect(r.error).not.toContain(KEY);
    expect((await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, item, vi.fn().mockResolvedValue({ ok: false, status: 503 }) as unknown as typeof fetch)).status).toBe("falha");
    expect(safeError(new Error(`x ${KEY}`), KEY)).not.toContain(KEY);
  });
});

describe("fila", () => {
  it("em mock, todo o lote vira 'simulado' e nada vai à rede", async () => {
    const marks: string[] = []; const store: OutboxStore = { pending: async () => [item, { ...item, id: "o2" }], mark: async (id, r) => { marks.push(`${id}:${r.status}`); } };
    const f = vi.fn(); expect(await processOutbox({ mode: "mock" }, store, f as unknown as typeof fetch)).toEqual({ simulado: 2, enviado: 0, falha: 0, ignorado: 0 }); expect(marks).toEqual(["o1:simulado", "o2:simulado"]); expect(f).not.toHaveBeenCalled();
  });
});
