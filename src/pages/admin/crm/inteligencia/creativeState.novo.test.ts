import { describe, expect, it } from "vitest";
import { isMediaExpired, mediaExpiresAt, mediaState } from "./creativeState";
import type { CreativeRow } from "./api";

const meta = (o: Partial<NonNullable<CreativeRow["meta"]>>) => ({ name: null, status: "ACTIVE", format: "image", thumbnail_url: null, image_url: null, video_ref: null, body: null, title: null, description: null, cta_type: null, object_type: null, instagram_permalink_url: null, story_ref: null, variants: {}, ad_created_at: null, fetched_at: "2026-12-01T00:00:00Z", ...o }) as NonNullable<CreativeRow["meta"]>;
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const hex = (ms: number) => Math.floor(ms / 1000).toString(16);

describe("validade da referência de mídia (oe=hex)", () => {
  it("lê a validade do parâmetro oe e decide expirada/válida", () => {
    expect(mediaExpiresAt(`https://scontent.xx.fbcdn.net/v/a.jpg?stp=x&oe=${hex(NOW - 1000)}&_nc=1`)).toBe(Math.floor((NOW - 1000) / 1000) * 1000);
    expect(isMediaExpired(`https://x/y.jpg?oe=${hex(NOW - 86_400_000)}`, NOW)).toBe(true); expect(isMediaExpired(`https://x/y.jpg?oe=${hex(NOW + 86_400_000)}`, NOW)).toBe(false);
  });
  it("sem o parâmetro (ou inválido) NÃO se afirma que expirou", () => {
    expect(mediaExpiresAt("https://x/y.jpg")).toBeNull(); expect(isMediaExpired("https://x/y.jpg?oe=zz", NOW)).toBe(false); expect(isMediaExpired(null, NOW)).toBe(false); expect(mediaExpiresAt("https://x/y.jpg?oe=0000000")).toBeNull();
  });
});
describe("estado da mídia do criativo", () => {
  it("cobre imagem, expirada, sem mídia, não sincronizado e sem criativo", () => {
    expect(mediaState({ meta: meta({ thumbnail_url: `https://x/y.jpg?oe=${hex(NOW + 1e7)}` }), meta_state: "ok" }, NOW)).toBe("imagem");
    expect(mediaState({ meta: meta({ image_url: "https://x/z.jpg" }), meta_state: "ok" }, NOW)).toBe("imagem");
    expect(mediaState({ meta: meta({ thumbnail_url: `https://x/y.jpg?oe=${hex(NOW - 1e7)}` }), meta_state: "ok" }, NOW)).toBe("expirada");
    expect(mediaState({ meta: meta({ format: "video", video_ref: "9700000009" }), meta_state: "ok" }, NOW)).toBe("sem_midia");
    expect(mediaState({ meta: null, meta_state: "nao_sincronizado" }, NOW)).toBe("sem_detalhes");
    expect(mediaState({ meta: null, meta_state: "sem_referencia" }, NOW)).toBe("sem_criativo");
  });
});
