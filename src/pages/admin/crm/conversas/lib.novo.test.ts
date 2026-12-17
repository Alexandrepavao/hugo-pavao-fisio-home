import { describe, expect, it } from "vitest";
import { fmtRemaining, previewOf, shortTime, startsGroup, tickOf, windowInfo } from "./lib";

describe("tickOf", () => {
  it("só mensagens pela API têm estado de entrega", () => {
    expect(tickOf("whatsapp_opened", null)).toBeNull(); expect(tickOf("registered", "read")).toBeNull();
    expect(tickOf("whatsapp_cloud", "queued")).toBe("queued"); expect(tickOf("whatsapp_cloud", "sending")).toBe("queued");
    expect(tickOf("whatsapp_cloud", "accepted")).toBe("sent"); expect(tickOf("whatsapp_cloud", "sent")).toBe("sent");
    expect(tickOf("whatsapp_cloud", "delivered")).toBe("delivered"); expect(tickOf("whatsapp_cloud", "read")).toBe("read"); expect(tickOf("whatsapp_cloud", "failed")).toBe("failed");
  });
});

describe("previewOf (corrige o rótulo “WhatsApp aberto:”)", () => {
  const base = { last_message_preview: "Perfeito, te espero", last_message_direction: "outbound" as const, last_message_delivery: null, last_message_status: null, last_message_type: null };
  it("enviada pela API = “Você:” com o estado real", () => {
    const p = previewOf({ ...base, last_message_delivery: "whatsapp_cloud", last_message_status: "read" });
    expect(p.prefix).toBe("Você: "); expect(p.tick).toBe("read"); expect(p.text).toBe("Perfeito, te espero");
  });
  it("só o envio manual diz “WhatsApp aberto:” e não tem tique", () => {
    const p = previewOf({ ...base, last_message_delivery: "whatsapp_opened" }); expect(p.prefix).toBe("WhatsApp aberto: "); expect(p.tick).toBeNull();
  });
  it("sem dado de entrega (função antiga) não inventa estado", () => { const p = previewOf(base); expect(p.prefix).toBe("Você: "); expect(p.tick).toBeNull(); });
  it("recebida não tem prefixo; nota interna é identificada", () => {
    expect(previewOf({ ...base, last_message_direction: "inbound" }).prefix).toBe("");
    expect(previewOf({ ...base, last_message_direction: "note" }).prefix).toBe("Nota interna: ");
  });
  it("mídia sem texto mostra o tipo; sem mensagem avisa", () => {
    expect(previewOf({ ...base, last_message_direction: "inbound", last_message_preview: "", last_message_type: "audio" }).text).toBe("Mensagem de voz");
    expect(previewOf({ ...base, last_message_preview: null }).text).toBe("Sem mensagens ainda");
  });
});

describe("janela de 24 h", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  it("formata o tempo restante", () => { expect(fmtRemaining(18 * 3600e3 + 42 * 60e3)).toBe("18h42"); expect(fmtRemaining(65 * 60e3)).toBe("1h05"); expect(fmtRemaining(42 * 60e3)).toBe("42 min"); expect(fmtRemaining(5e3)).toBe("1 min"); });
  it("aberta, próxima do fim e encerrada", () => {
    expect(windowInfo(true, new Date(now + 18.7 * 3600e3).toISOString(), now).state).toBe("open");
    expect(windowInfo(true, new Date(now + 90 * 60e3).toISOString(), now)).toMatchObject({ state: "near", label: "Janela · 1h30" });
    expect(windowInfo(true, new Date(now - 1).toISOString(), now).state).toBe("closed");
    expect(windowInfo(false, null, now)).toMatchObject({ state: "closed", label: "Janela encerrada" });
    expect(windowInfo(true, null, now).state).toBe("closed");
  });
});

describe("lista e mensagens", () => {
  const now = Date.parse("2026-12-17T15:00:00Z");
  it("horário curto: hoje = hora, ontem, dia da semana, data", () => {
    expect(shortTime("2026-12-17T12:41:00Z", now)).toBe("09:41"); expect(shortTime("2026-12-16T15:00:00Z", now)).toBe("Ontem");
    expect(shortTime("2026-12-14T15:00:00Z", now)).toMatch(/^Seg/); expect(shortTime("2026-11-02T15:00:00Z", now)).toBe("02/11"); expect(shortTime(null, now)).toBe("");
  });
  it("agrupa mensagens seguidas do mesmo lado em até 5 minutos", () => {
    const a = { direction: "outbound", created_at: "2026-12-17T10:00:00Z", author_user_id: "u1" };
    expect(startsGroup(undefined, a)).toBe(true);
    expect(startsGroup(a, { ...a, created_at: "2026-12-17T10:03:00Z" })).toBe(false);
    expect(startsGroup(a, { ...a, created_at: "2026-12-17T10:06:00Z" })).toBe(true);
    expect(startsGroup(a, { ...a, direction: "inbound" })).toBe(true);
    expect(startsGroup(a, { ...a, author_user_id: "u2" })).toBe(true);
  });
});
