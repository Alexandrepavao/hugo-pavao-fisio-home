import { describe, expect, it } from "vitest";
import { checkFile, fmtBytes, isMediaMarker, kindOfMime, mimeOf, MAX_FILE_BYTES } from "./media";

const f = (name: string, type: string, size: number) => ({ name, type, size });
const MB = 1024 * 1024;

describe("arquivos: tipo e tamanho (mesma regra do servidor)", () => {
  it("aceita os tipos do WhatsApp", () => {
    for (const [name, type, kind] of [["foto.jpg", "image/jpeg", "image"], ["print.png", "image/png", "image"], ["video.mp4", "video/mp4", "video"], ["voz.m4a", "audio/mp4", "audio"],
      ["laudo.pdf", "application/pdf", "document"], ["plano.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document"]] as const) {
      const r = checkFile(f(name, type, 100_000)); expect(r, name).toMatchObject({ ok: true, kind });
    }
  });
  it("descobre o tipo pela extensão quando o navegador não informa", () => {
    expect(mimeOf({ name: "Laudo Final.PDF", type: "" })).toBe("application/pdf"); expect(mimeOf({ name: "exame.xlsx", type: "" })).toContain("spreadsheetml");
    expect(kindOfMime("audio/ogg; codecs=opus")).toBe("audio");
  });
  it("recusa tipos que o WhatsApp não aceita, com explicação", () => {
    for (const [name, type] of [["pagina.html", "text/html"], ["icone.svg", "image/svg+xml"], ["programa.exe", "application/x-msdownload"], ["foto.webp", "image/webp"], ["pacote.zip", "application/zip"]]) {
      const r = checkFile(f(name, type, 1000)); expect(r.ok, name).toBe(false); if ("text" in r) expect(r.text).toMatch(/não é aceito/);
    }
  });
  it("limites: 20 MB no máximo e o limite menor da API por tipo (imagem 5 MB, vídeo e áudio 16 MB)", () => {
    expect(MAX_FILE_BYTES).toBe(20 * MB);
    expect(checkFile(f("a.jpg", "image/jpeg", 5 * MB)).ok).toBe(true); expect(checkFile(f("a.jpg", "image/jpeg", 5 * MB + 1)).ok).toBe(false);
    expect(checkFile(f("a.mp4", "video/mp4", 16 * MB)).ok).toBe(true); expect(checkFile(f("a.mp4", "video/mp4", 17 * MB)).ok).toBe(false);
    expect(checkFile(f("a.pdf", "application/pdf", 20 * MB)).ok).toBe(true);
    const big = checkFile(f("a.pdf", "application/pdf", 20 * MB + 1)); expect(big.ok).toBe(false); if ("text" in big) expect(big.text).toMatch(/limite para documento é 20\.0 MB/);
    expect(checkFile(f("a.pdf", "application/pdf", 0)).ok).toBe(false);
  });
  it("formata tamanhos e reconhece marcador automático", () => {
    expect(fmtBytes(512)).toBe("512 B"); expect(fmtBytes(1536)).toBe("1.5 KB"); expect(fmtBytes(5 * MB)).toBe("5.0 MB"); expect(fmtBytes(null)).toBe("—");
    expect(isMediaMarker("[imagem recebida]")).toBe(true); expect(isMediaMarker("Exame de ontem")).toBe(false); expect(isMediaMarker("[documento enviado: laudo.pdf]")).toBe(true);
  });
});
