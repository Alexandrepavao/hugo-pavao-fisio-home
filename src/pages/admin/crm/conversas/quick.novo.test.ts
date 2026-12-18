import { describe, expect, it } from "vitest";
import { applyReply, expandVars, filterReplies, groupByCategory, slashQuery, STARTER_REPLIES, type QuickReply } from "./quick";
import { EMOJI_GROUPS, searchEmoji } from "./emoji";

const R = (o: Partial<QuickReply>): QuickReply => ({ id: o.shortcut ?? "x", category: "Geral", shortcut: "x", title: "T", body: "B", active: true, sort: 0, ...o });
const LIST = [R({ shortcut: "boasvindas", title: "Boas-vindas", category: "Boas-vindas", body: "Olá!" }), R({ shortcut: "confirmar", title: "Confirmar consulta", category: "Agenda", body: "Sua consulta está confirmada" }),
  R({ shortcut: "valores", title: "Valores da sessão", category: "Financeiro", body: "A sessão custa" }), R({ shortcut: "antigo", title: "Arquivada", active: false })];

describe("slashQuery: quando o menu de respostas rápidas abre", () => {
  it("abre no começo do texto e depois de espaço ou linha nova", () => {
    expect(slashQuery("/", 1)).toEqual({ query: "", start: 0 });
    expect(slashQuery("/boa", 4)).toEqual({ query: "boa", start: 0 });
    expect(slashQuery("Oi, tudo bem? /conf", 19)).toEqual({ query: "conf", start: 14 });
    expect(slashQuery("linha 1\n/val", 12)).toEqual({ query: "val", start: 8 });
  });
  it("não abre em URL, 'e/ou', data ou quando o cursor já passou do atalho", () => {
    expect(slashQuery("https://site.com/pagina", 23)).toBeNull();
    expect(slashQuery("fisio e/ou pilates", 18)).toBeNull();
    expect(slashQuery("dia 10/12", 9)).toBeNull();
    expect(slashQuery("/boasvindas e mais", 18)).toBeNull();
    expect(slashQuery("sem barra", 9)).toBeNull();
  });
  it("usa a posição do cursor, não o fim do texto", () => { expect(slashQuery("/boa depois", 4)).toEqual({ query: "boa", start: 0 }); });
  it("atalho com letras maiúsculas vira minúsculo; acento encerra", () => { expect(slashQuery("/BOA", 4)?.query).toBe("boa"); expect(slashQuery("/boá", 4)).toBeNull(); });
});

describe("filterReplies: busca por atalho, título, categoria e texto", () => {
  it("sem consulta mostra todas as ativas (arquivadas ficam de fora)", () => { expect(filterReplies(LIST, "").map((r) => r.shortcut)).toEqual(["boasvindas", "confirmar", "valores"]); });
  it("atalho que começa com o digitado vem primeiro; sem acento e sem diferenciar maiúsculas", () => {
    expect(filterReplies(LIST, "conf")[0].shortcut).toBe("confirmar"); expect(filterReplies(LIST, "BOAS")[0].shortcut).toBe("boasvindas");
    expect(filterReplies(LIST, "sessao").map((r) => r.shortcut)).toEqual(["valores"]);
  });
  it("acha pela categoria e pelo texto; nada encontrado = lista vazia", () => {
    expect(filterReplies(LIST, "agenda").map((r) => r.shortcut)).toEqual(["confirmar"]); expect(filterReplies(LIST, "custa").map((r) => r.shortcut)).toEqual(["valores"]);
    expect(filterReplies(LIST, "zzzz")).toEqual([]);
  });
  it("arquivada nunca aparece, nem pelo atalho exato", () => { expect(filterReplies(LIST, "antigo")).toEqual([]); });
  it("respeita o máximo", () => { expect(filterReplies(Array.from({ length: 100 }, (_, i) => R({ shortcut: `a${i}x`, title: `t${i}` })), "", 10)).toHaveLength(10); });
});

describe("expandVars: {nome} e {atendente}", () => {
  it("usa o primeiro nome", () => { expect(expandVars("Olá, {nome}! Aqui é {atendente}.", { nome: "Maria da Silva", atendente: "Jan Darioush Peres" })).toBe("Olá, Maria! Aqui é Jan."); });
  it("sem o nome do contato some a palavra e a vírgula", () => { expect(expandVars("Olá, {nome}! Tudo bem?", { nome: "", atendente: "Jan" })).toBe("Olá! Tudo bem?"); expect(expandVars("{nome}, sua consulta está confirmada.", { nome: null })).toBe("Sua consulta está confirmada."); });
  it("sem o atendente some a assinatura inteira", () => { expect(expandVars("Obrigado, {nome}! — {atendente}", { nome: "Ana", atendente: null })).toBe("Obrigado, Ana!"); });
  it("variáveis em maiúsculas também valem e texto sem variável não muda", () => { expect(expandVars("Oi {NOME}", { nome: "Ana" })).toBe("Oi Ana"); expect(expandVars("Texto  simples", {})).toBe("Texto simples"); });
  it("não executa nada: chaves desconhecidas ficam como estão", () => { expect(expandVars("Olá {outra}", { nome: "Ana" })).toBe("Olá {outra}"); });
});

describe("applyReply", () => {
  it("troca só o trecho digitado e põe o cursor no fim do texto inserido", () => {
    expect(applyReply("Oi /boa", 3, 7, "Olá, Maria!")).toEqual({ text: "Oi Olá, Maria!", caret: 14 });
    expect(applyReply("/boa e depois", 0, 4, "Olá!")).toEqual({ text: "Olá! e depois", caret: 4 });
  });
});

describe("groupByCategory e modelos de partida", () => {
  it("agrupa mantendo a ordem de chegada", () => { expect(groupByCategory(LIST).map(([c, l]) => [c, l.length])).toEqual([["Boas-vindas", 1], ["Agenda", 1], ["Financeiro", 1], ["Geral", 1]]); });
  it("modelos de partida respeitam as regras do banco (atalho 2-30, texto até 1000, atalhos únicos)", () => {
    for (const s of STARTER_REPLIES) { expect(s.shortcut).toMatch(/^[a-z0-9][a-z0-9_-]{1,29}$/); expect(s.body.length).toBeLessThanOrEqual(1000); expect(s.title.length).toBeLessThanOrEqual(80); expect(s.category.length).toBeLessThanOrEqual(40); }
    expect(new Set(STARTER_REPLIES.map((s) => s.shortcut)).size).toBe(STARTER_REPLIES.length);
  });
});

describe("emojis", () => {
  it("grupos têm itens e não repetem emoji dentro do grupo", () => { for (const g of EMOJI_GROUPS) { expect(g.items.length).toBeGreaterThan(10); expect(new Set(g.items.map((i) => i.e)).size).toBe(g.items.length); } });
  it("busca por palavra em português, sem acento", () => {
    expect(searchEmoji("coracao").some((i) => i.e === "❤️")).toBe(true); expect(searchEmoji("OBRIGADO").length).toBeGreaterThan(0); expect(searchEmoji("sorriso").length).toBeGreaterThan(0);
    expect(searchEmoji("zzzzxx")).toEqual([]); expect(searchEmoji("  ")).toEqual([]);
  });
});
