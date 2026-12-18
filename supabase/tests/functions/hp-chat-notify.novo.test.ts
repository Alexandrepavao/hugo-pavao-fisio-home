// HP Chat 02.6.3 — avisos por e-mail: modo simulado por padrão, destinatário de teste controlado, sem segredo em erro.
import { describe, expect, it, vi } from "vitest";
import { deliver, isEmail, notifyConfig, processOutbox, safeError, type OutboxItem, type OutboxStore } from "../../functions/hp-chat/notify";

const item: OutboxItem = { id: "o1", to: "gestor@exemplo.com.br", subject: "HP Chat: orçamento em 75 % (atenção)", body: "Aviso informativo." };
const KEY = "re_ABCDEF1234567890";

describe("configuração", () => {
  it("padrão e qualquer valor estranho = mock (nada é enviado)", () => {
    expect(notifyConfig({}).mode).toBe("mock"); expect(notifyConfig({ CHAT_NOTIFY_MODE: "real" }).mode).toBe("mock"); expect(notifyConfig({ CHAT_NOTIFY_MODE: "talvez", RESEND_API_KEY: KEY, CHAT_NOTIFY_FROM: "a@b.com" }).mode).toBe("mock");
  });
  it("teste exige chave, remetente e destinatário de teste válido", () => {
    expect(notifyConfig({ CHAT_NOTIFY_MODE: "teste", RESEND_API_KEY: KEY, CHAT_NOTIFY_FROM: "hp@exemplo.com", CHAT_NOTIFY_TEST_RECIPIENT: "x@exemplo.com" }).mode).toBe("teste");
    expect(notifyConfig({ CHAT_NOTIFY_MODE: "teste", RESEND_API_KEY: KEY, CHAT_NOTIFY_FROM: "hp@exemplo.com" }).mode).toBe("mock");
    expect(notifyConfig({ CHAT_NOTIFY_MODE: "teste", RESEND_API_KEY: KEY, CHAT_NOTIFY_FROM: "hp@exemplo.com", CHAT_NOTIFY_TEST_RECIPIENT: "inválido" }).mode).toBe("mock");
  });
  it("real exige confirmação explícita além da chave e do remetente", () => {
    const base = { CHAT_NOTIFY_MODE: "real", RESEND_API_KEY: KEY, CHAT_NOTIFY_FROM: "hp@exemplo.com" };
    expect(notifyConfig({ CHAT_NOTIFY_MODE: "real", CHAT_NOTIFY_CONFIRM: "ENVIAR_DE_VERDADE", RESEND_API_KEY: KEY, EMAIL_FROM: "HP Group <contato@hpfisioterapia.com.br>" })).toMatchObject({ mode: "real", from: "HP Group <contato@hpfisioterapia.com.br>" });   // reaproveita EMAIL_FROM
    expect(notifyConfig({ RESEND_API_KEY: KEY, EMAIL_FROM: "HP Group <contato@hpfisioterapia.com.br>" }).mode).toBe("mock");   // só ter a chave e o remetente do Hub NUNCA liga o envio
    expect(notifyConfig(base).mode).toBe("mock"); expect(notifyConfig({ ...base, CHAT_NOTIFY_CONFIRM: "ENVIAR_DE_VERDADE" }).mode).toBe("real");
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
    expect(init.headers["idempotency-key"]).toBe("hpchat-budget-o1");
  });
  it("real envia ao destinatário do item", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, item, f as unknown as typeof fetch); expect(JSON.parse(f.mock.calls[0][1].body).to).toEqual(["gestor@exemplo.com.br"]);
  });
  it("sem e-mail válido: ignorado, sem chamar a rede", async () => {
    const f = vi.fn(); expect((await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, { ...item, to: "sem-email" }, f as unknown as typeof fetch)).status).toBe("ignorado"); expect(f).not.toHaveBeenCalled();
  });
  it("falhas do provedor e de rede viram 'falha' sem vazar a chave", async () => {
    const down = vi.fn().mockResolvedValue({ ok: false, status: 503 }); expect((await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, item, down as unknown as typeof fetch)).error).toContain("503");
    const refused = vi.fn().mockResolvedValue({ ok: false, status: 422 }); expect((await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, item, refused as unknown as typeof fetch)).status).toBe("falha");
    const boom = vi.fn().mockRejectedValue(new Error(`falhou com Bearer ${KEY} e ${KEY}`)); const r = await deliver({ mode: "real", apiKey: KEY, from: "hp@exemplo.com" }, item, boom as unknown as typeof fetch);
    expect(r.status).toBe("falha"); expect(r.error).not.toContain(KEY); expect(r.error).toContain("***");
    expect(safeError(new Error(`x re_ZZZZZZZZZZ y`))).toContain("re_***");
  });
  it("sem chave configurada: falha clara, sem rede", async () => {
    const f = vi.fn(); expect((await deliver({ mode: "real" }, item, f as unknown as typeof fetch)).status).toBe("falha"); expect(f).not.toHaveBeenCalled();
  });
});

describe("lote", () => {
  it("processa a fila e marca cada item uma vez", async () => {
    const marks: [string, string][] = []; const store: OutboxStore = { pending: async () => [item, { ...item, id: "o2" }], mark: async (id, r) => { marks.push([id, r.status]); } };
    expect(await processOutbox({ mode: "mock" }, store)).toEqual({ simulado: 2, enviado: 0, falha: 0, ignorado: 0 }); expect(marks).toEqual([["o1", "simulado"], ["o2", "simulado"]]);
  });
});
