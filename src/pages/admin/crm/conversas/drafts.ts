/** Rascunhos da Central: ficam na memória da sessão (não vão para o servidor nem para o disco) e valem por conversa e por tipo de registro.
 *  Trocar de conversa e voltar devolve o texto que a pessoa já tinha digitado; recarregar a página ou sair do sistema descarta. */
export type DraftMode = "outbound" | "note" | "inbound";
const drafts = new Map<string, string>();
const key = (conversationId: string, mode: DraftMode) => `${conversationId}:${mode}`;
export const getDraft = (conversationId: string, mode: DraftMode) => drafts.get(key(conversationId, mode)) ?? "";
export const setDraft = (conversationId: string, mode: DraftMode, text: string) => { if (text) drafts.set(key(conversationId, mode), text); else drafts.delete(key(conversationId, mode)); };
export const clearDrafts = () => drafts.clear();
