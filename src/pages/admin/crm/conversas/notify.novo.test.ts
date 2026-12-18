import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, desktopPayload, parsePrefs, previewForToast, relevanceOf, shouldNotify, titleWithCount } from "./notify";

describe("preferências de aviso", () => {
  it("sem nada guardado usa o padrão (som ligado, minhas e fila, sem notificação do navegador)", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toMatchObject({ sound: true, scope: "mine_queue", desktop: false });
  });
  it("valores inválidos ou JSON quebrado voltam ao padrão sem lançar erro", () => {
    expect(parsePrefs("{quebrado")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ sound: "sim", tone: "grave", volume: 11, scope: "todas", desktop: 1 }))).toEqual(DEFAULT_PREFS);
  });
  it("mantém as escolhas válidas", () => {
    const p = { sound: false, tone: "claro", volume: "alto", scope: "mine", desktop: true };
    expect(parsePrefs(JSON.stringify(p))).toEqual(p);
  });
});

describe("quando avisar", () => {
  const all = { ...DEFAULT_PREFS };
  it("relevância: participante = minha; sem ninguém = fila; com outros = de outra pessoa", () => {
    expect(relevanceOf(["a", "b"], "a")).toBe("mine"); expect(relevanceOf([], "a")).toBe("queue"); expect(relevanceOf(["b"], "a")).toBe("other"); expect(relevanceOf([], null)).toBe("queue");
  });
  it("avisa de conversa minha e da fila, nunca de conversa de outra pessoa", () => {
    expect(shouldNotify(all, "mine", false)).toBe(true); expect(shouldNotify(all, "queue", false)).toBe(true); expect(shouldNotify(all, "other", false)).toBe(false);
  });
  it("'só as minhas' ignora a fila e 'nenhuma' silencia tudo", () => {
    expect(shouldNotify({ ...all, scope: "mine" }, "queue", false)).toBe(false); expect(shouldNotify({ ...all, scope: "mine" }, "mine", false)).toBe(true);
    expect(shouldNotify({ ...all, scope: "off" }, "mine", false)).toBe(false);
  });
  it("não avisa da conversa que a pessoa está vendo agora", () => { expect(shouldNotify(all, "mine", true)).toBe(false); });
});

describe("notificação externa do navegador é genérica (privacidade)", () => {
  it("usa exatamente os três textos aprovados", () => {
    expect(desktopPayload("message", "mine").title).toBe("HP Chat — Nova mensagem recebida");
    expect(desktopPayload("message", "queue").title).toBe("HP Chat — Novo atendimento na fila");
    expect(desktopPayload("assigned", "mine").title).toBe("HP Chat — Atendimento transferido para você");
  });
  it("o corpo nunca carrega nome, telefone, trecho da mensagem ou dado clínico (a função nem recebe esses dados)", () => {
    expect(desktopPayload.length).toBe(2);   // só (tipo, relevância): não há como passar conteúdo
    for (const k of ["message", "assigned"] as const) for (const r of ["mine", "queue", "other"] as const) {
      const { title, body } = desktopPayload(k, r); const all = `${title} ${body}`;
      expect(all).not.toMatch(/\d{4}/); expect(body).toBe("Abra o Hub para ver.");
    }
  });
});

describe("título da aba e prévia", () => {
  it("coloca e tira o contador sem acumular", () => {
    expect(titleWithCount("Conversas", 3)).toBe("(3) Conversas"); expect(titleWithCount("(3) Conversas", 5)).toBe("(5) Conversas");
    expect(titleWithCount("(5) Conversas", 0)).toBe("Conversas"); expect(titleWithCount("Conversas", 140)).toBe("(99+) Conversas");
  });
  it("prévia curta, em uma linha, com texto padrão quando vazia", () => {
    expect(previewForToast("  oi\n tudo   bem?  ")).toBe("oi tudo bem?"); expect(previewForToast("x".repeat(200)).length).toBe(90); expect(previewForToast(null)).toBe("Nova mensagem");
  });
});
