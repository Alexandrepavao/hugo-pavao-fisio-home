// Central de notificações dos alertas: o link do aviso leva à aba do indicador e à ocorrência; o resumo usa só texto da evidência (sem dado pessoal).
import { describe, expect, it } from "vitest";
import { EVENT_LABEL, PRIORITY_LABEL, STATUS_LABEL, alertLink, alertSummary } from "./bizAlertCenter";

describe("bizAlertCenter", () => {
  it("o link vai à aba do indicador com a ocorrência em foco", () => {
    expect(alertLink({ tab: "atendimento", id: "11111111-1111-1111-1111-111111111111" })).toBe("/admin/crm/inteligencia?aba=atendimento&alerta=11111111-1111-1111-1111-111111111111");
    expect(alertLink({ tab: "a b", id: "x&y" })).toBe("/admin/crm/inteligencia?aba=a%20b&alerta=x%26y");
  });
  it("resumo: nome da campanha/anúncio + 1ª linha da evidência; tolera vazio", () => {
    expect(alertSummary({ entity: { name: "Campanha A" }, evidence: ["Gasto: R$ 200,00", "outra"] })).toBe("Campanha A · Gasto: R$ 200,00");
    expect(alertSummary({ entity: {}, evidence: [] })).toBe("");
  });
  it("rótulos cobrem todos os estados, prioridades e eventos", () => {
    expect(Object.keys(PRIORITY_LABEL).sort()).toEqual(["alta", "baixa", "media"]); expect(Object.keys(STATUS_LABEL).sort()).toEqual(["aberta", "encerrada", "resolvida"]);
    expect(Object.keys(EVENT_LABEL).sort()).toEqual(["aberta", "encerrada", "lida", "notificada", "resolvida"]);
  });
});
