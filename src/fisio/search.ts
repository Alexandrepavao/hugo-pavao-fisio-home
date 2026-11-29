/** Busca sem acento e sem diferença de maiúsculas (“jose” encontra “José”). */
export const normalizeSearch = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
