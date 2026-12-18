import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { errText } from "@/lib/ui";

/** Resposta rápida: texto pronto da organização, chamado pelo atalho "/" no compositor. Editável só por gestores. */
export interface QuickReply { id: string; category: string; shortcut: string; title: string; body: string; active: boolean; sort: number }

export const useQuickReplies = (enabled = true) => useQuery({
  queryKey: ["crm-quick-replies"], enabled, staleTime: 60_000, retry: false,
  queryFn: async () => {
    const { data, error } = await supabase.from("chat_quick_replies").select("id, category, shortcut, title, body, active, sort").order("category").order("sort").order("title");
    if (error) throw error; return data as QuickReply[];
  },
});

export const useQuickReplyActions = (onMsg: { ok: (t: string) => void; err: (t: string) => void }) => {
  const qc = useQueryClient();
  /** devolve true quando gravou; mensagem do servidor (atalho repetido, texto grande…) vai para o aviso */
  const save = async (v: { id?: string | null; category: string; shortcut: string; title: string; body: string; active: boolean }) => {
    const { data, error } = await supabase.rpc("chat_quick_reply_save", { p_id: v.id ?? null, p_category: v.category, p_shortcut: v.shortcut, p_title: v.title, p_body: v.body, p_active: v.active });
    if (error) { onMsg.err(errText(error)); return false; }
    const d = data as { ok: boolean; message?: string };
    if (!d.ok) { onMsg.err(d.message ?? "Não foi possível salvar."); return false; }
    await qc.invalidateQueries({ queryKey: ["crm-quick-replies"] }); return true;
  };
  return { save };
};

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Há um "/" sendo digitado logo antes do cursor? Vale no começo do texto ou depois de espaço/linha nova (uma URL ou "e/ou" não abre o menu). */
export const slashQuery = (text: string, caret: number): { query: string; start: number } | null => {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const m = /(^|\s)\/([A-Za-z0-9_-]{0,30})$/.exec(before);
  if (!m) return null;
  return { query: m[2].toLowerCase(), start: before.length - m[2].length - 1 };
};

/** Atalho primeiro (começa com), depois título, categoria e texto; sem acento e sem diferenciar maiúsculas. Só respostas ativas. */
export const filterReplies = (list: QuickReply[], query: string, max = 40): QuickReply[] => {
  const q = fold(query.trim()); const act = list.filter((r) => r.active);
  if (!q) return act.slice(0, max);
  const score = (r: QuickReply) => { const sc = fold(r.shortcut), ti = fold(r.title), ca = fold(r.category), bo = fold(r.body);
    return sc === q ? 0 : sc.startsWith(q) ? 1 : ti.startsWith(q) ? 2 : sc.includes(q) ? 3 : ti.includes(q) ? 4 : ca.includes(q) ? 5 : bo.includes(q) ? 6 : 99; };
  return act.map((r) => ({ r, s: score(r) })).filter((x) => x.s < 99).sort((a, b) => a.s - b.s || a.r.title.localeCompare(b.r.title, "pt-BR")).slice(0, max).map((x) => x.r);
};

/** Troca {nome} (primeiro nome do contato) e {atendente} (primeiro nome de quem responde). Sem o dado, some a palavra e a pontuação que a acompanhava ("Olá, {nome}!" vira "Olá!"). */
export const expandVars = (body: string, v: { nome?: string | null; atendente?: string | null }): string => {
  const first = (n?: string | null) => (n ?? "").trim().split(/\s+/)[0] ?? "";
  let out = body; const nome = first(v.nome); const at = first(v.atendente);
  out = nome ? out.replace(/\{nome\}/gi, nome) : out.replace(/,?[ \t]*\{nome\}/gi, "");
  out = at ? out.replace(/\{atendente\}/gi, at) : out.replace(/[ \t]*[—–-][ \t]*\{atendente\}/gi, "").replace(/\{atendente\}/gi, "");
  out = out.replace(/[ \t]+([,.!?;:])/g, "$1").replace(/[ \t]{2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "");
  return out.replace(/^[,;:]\s*(\S)/, (_m, c: string) => c.toUpperCase());   // “{nome}, sua consulta…” sem nome vira “Sua consulta…”
};

/** Aplica a escolha no texto: troca "/consulta" digitado pelo texto da resposta e devolve a nova posição do cursor. */
export const applyReply = (text: string, start: number, caret: number, replacement: string) => {
  const next = text.slice(0, start) + replacement + text.slice(caret);
  return { text: next, caret: start + replacement.length };
};

export const groupByCategory = (list: QuickReply[]): [string, QuickReply[]][] => {
  const m = new Map<string, QuickReply[]>(); for (const r of list) { const a = m.get(r.category); if (a) a.push(r); else m.set(r.category, [r]); }
  return [...m.entries()];
};

/** Modelos de partida (o gestor escolhe criar): nada é criado sozinho. */
export const STARTER_REPLIES: { category: string; shortcut: string; title: string; body: string }[] = [
  { category: "Boas-vindas", shortcut: "boasvindas", title: "Boas-vindas", body: "Olá, {nome}! Aqui é {atendente}, da HP Fisioterapia. Como posso ajudar?" },
  { category: "Boas-vindas", shortcut: "aguarde", title: "Aguarde um instante", body: "Já vou verificar para você, {nome}. Um instante, por favor." },
  { category: "Agenda", shortcut: "horarios", title: "Perguntar o melhor horário", body: "Qual dia e período ficam melhores para você, {nome}? Vou ver a agenda e retorno com as opções." },
  { category: "Agenda", shortcut: "confirmar", title: "Confirmar consulta", body: "{nome}, sua consulta está confirmada. Se precisar remarcar, é só me avisar por aqui." },
  { category: "Encerramento", shortcut: "obrigado", title: "Agradecimento", body: "Obrigado pelo contato, {nome}! Qualquer dúvida, estamos à disposição. — {atendente}" },
];
