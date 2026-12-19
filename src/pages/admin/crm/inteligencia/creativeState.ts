// Estados de um criativo na biblioteca (Sprint 03, estabilização). Puro: decide só pelo que o banco devolveu, sem rede.
import type { CreativeRow } from "./api";

/** Os endereços de mídia da Meta são assinados e trazem a validade em `oe=<hex, segundos Unix>`. Sem esse parâmetro não dá para saber: devolve null (nunca "expirado" por palpite). */
export const mediaExpiresAt = (url: string | null | undefined): number | null => {
  if (!url) return null;
  const m = /[?&]oe=([0-9a-fA-F]{6,12})(?:&|$)/.exec(url); if (!m) return null;
  const s = parseInt(m[1], 16); return Number.isFinite(s) && s > 0 ? s * 1000 : null;
};
export const isMediaExpired = (url: string | null | undefined, now = Date.now()): boolean => { const t = mediaExpiresAt(url); return t !== null && t <= now; };

export type MediaState = "imagem" | "expirada" | "sem_midia" | "sem_detalhes" | "sem_criativo";
/** Situação da mídia mostrada no cartão: imagem utilizável, referência expirada, sem mídia (a Meta não devolveu), detalhes não importados ou anúncio sem criativo. */
export const mediaState = (r: Pick<CreativeRow, "meta" | "meta_state">, now = Date.now()): MediaState => {
  if (r.meta_state === "sem_referencia") return "sem_criativo";
  if (!r.meta) return "sem_detalhes";
  const url = r.meta.thumbnail_url ?? r.meta.image_url; if (!url) return "sem_midia";
  return isMediaExpired(url, now) ? "expirada" : "imagem";
};
export const MEDIA_LABEL: Record<MediaState, string> = { imagem: "Imagem disponível", expirada: "Referência expirada", sem_midia: "Sem mídia disponível", sem_detalhes: "Não sincronizado", sem_criativo: "Sem criativo" };

export type DeliveryState = "ativo" | "pausado" | "inativo" | "desconhecido";
export const DELIVERY_LABEL: Record<DeliveryState, string> = { ativo: "Em veiculação", pausado: "Pausado", inativo: "Inativo", desconhecido: "Entrega desconhecida" };
