import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Download, ExternalLink, FileText, Loader2, Mic, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtBytes, kindLabel, signedMediaUrl, TOO_LARGE_REPLY, type ChatMedia } from "./media";

/** Endereço temporário do arquivo (renovado a cada 4 min). Só é pedido quando o arquivo está guardado. */
const useUrl = (m: ChatMedia, enabled: boolean) => useQuery({
  queryKey: ["chat-media-url", m.id], enabled: enabled && m.status === "stored", staleTime: 4 * 60_000, retry: 1,
  queryFn: () => signedMediaUrl(m.storage_path),
});
const nameOf = (m: ChatMedia) => m.filename ?? (m.voice ? "mensagem-de-voz" : `${kindLabel(m.media_type)}`);

const Note = ({ children, tone }: { children: React.ReactNode; tone?: "warn" | "bad" }) => <p className="cv-med-note" data-tone={tone}>{children}</p>;

/** Arquivo de uma mensagem: prévia (imagem, vídeo, áudio, documento), download autorizado e estados honestos (baixando, grande demais, falhou, tipo não exibido). */
const MediaView = ({ m, onRetry, onQuickReply, retrying }: { m: ChatMedia; onRetry: (m: ChatMedia) => void; onQuickReply: (text: string) => void; retrying: boolean }) => {
  const [open, setOpen] = useState(false); const [err, setErr] = useState("");
  const stored = m.status === "stored";
  const inline = stored && (m.media_type === "image" || m.media_type === "sticker" || m.media_type === "video" || m.media_type === "audio");
  const url = useUrl(m, inline || open);

  const fetchAndGo = async (download: boolean) => {      // endereço novo a cada clique: nunca reaproveita um que já venceu
    setErr("");
    try { const u = await signedMediaUrl(m.storage_path, download ? nameOf(m) : null); if (download) { const a = document.createElement("a"); a.href = u; a.download = nameOf(m); a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); } else window.open(u, "_blank", "noopener,noreferrer"); }
    catch { setErr("Não foi possível abrir o arquivo agora. Tente de novo."); }
  };
  const dl = <button type="button" className="cv-med-link" onClick={() => void fetchAndGo(true)} data-testid="media-download"><Download size={14} aria-hidden />Baixar</button>;

  if (m.status === "pending" || m.status === "downloading") {
    return <div className="cv-med" data-testid="media-pending" data-kind={m.media_type}><Note><Loader2 size={14} className="animate-spin" aria-hidden /> Baixando {kindLabel(m.media_type)}…</Note></div>;
  }
  if (m.status === "too_large") {
    return (
      <div className="cv-med" data-testid="media-too-large" data-kind={m.media_type}>
        <Note tone="warn"><AlertCircle size={14} aria-hidden /> {m.error_text ?? `Arquivo${m.size_bytes ? ` de ${fmtBytes(m.size_bytes)}` : ""} acima do limite de 20 MB.`} O recebimento foi registrado (tipo{m.size_bytes ? ` e tamanho ${fmtBytes(m.size_bytes)}` : ""}), mas o arquivo não foi baixado.</Note>
        <button type="button" className="cv-med-link" onClick={() => onQuickReply(TOO_LARGE_REPLY)} data-testid="media-quick-reply">Responder pedindo um arquivo menor</button>
      </div>
    );
  }
  if (m.status === "failed") {
    return (
      <div className="cv-med" data-testid="media-failed" data-kind={m.media_type}>
        <Note tone="bad"><AlertCircle size={14} aria-hidden /> {m.direction === "inbound" ? "Não foi possível baixar este arquivo" : "O arquivo não ficou disponível"}{m.error_text ? `: ${m.error_text}` : "."}</Note>
        {m.direction === "inbound" && <button type="button" className="cv-med-link" disabled={retrying} onClick={() => onRetry(m)} data-testid="media-retry"><RefreshCw size={14} aria-hidden />{retrying ? "Tentando…" : "Tentar de novo"}</button>}
      </div>
    );
  }
  if (m.status === "unsupported") {
    return <div className="cv-med" data-testid="media-unsupported" data-kind={m.media_type}><Note><FileText size={14} aria-hidden /> {nameOf(m)} · {m.mime} · {fmtBytes(m.size_bytes)}. O Hub não exibe este tipo de arquivo.</Note></div>;
  }

  return (
    <div className="cv-med" data-testid="media-ready" data-kind={m.media_type}>
      {(m.media_type === "image" || m.media_type === "sticker") && (url.data
        ? <button type="button" className="cv-med-img" data-sticker={m.media_type === "sticker" ? "1" : "0"} onClick={() => setOpen(true)} aria-label={`Ampliar ${kindLabel(m.media_type)}`} data-testid="media-image"><img src={url.data} alt={m.filename ?? kindLabel(m.media_type)} loading="lazy" /></button>
        : <div className="cv-med-ph">{url.isError ? <Note tone="bad">Não foi possível carregar a imagem.</Note> : <Loader2 size={18} className="animate-spin" aria-hidden />}</div>)}
      {m.media_type === "video" && (url.data ? <video className="cv-med-video" controls preload="metadata" src={url.data} data-testid="media-video" /> : <div className="cv-med-ph"><Loader2 size={18} className="animate-spin" aria-hidden /></div>)}
      {m.media_type === "audio" && (
        <div className="cv-med-audio" data-testid="media-audio">
          {m.voice && <span className="cv-med-voice"><Mic size={14} aria-hidden />Mensagem de voz</span>}
          {url.data ? <audio controls preload="none" src={url.data} /> : <Loader2 size={18} className="animate-spin" aria-hidden />}
        </div>
      )}
      {m.media_type === "document" && (
        <div className="cv-med-doc" data-testid="media-document">
          <FileText size={28} aria-hidden />
          <div className="min-w-0"><b title={nameOf(m)}>{nameOf(m)}</b><small>{m.mime.split("/").pop()?.toUpperCase()} · {fmtBytes(m.size_bytes)}</small></div>
          <div className="cv-med-acts">
            {m.mime === "application/pdf" && <button type="button" className="cv-med-link" onClick={() => void fetchAndGo(false)} data-testid="media-open"><ExternalLink size={14} aria-hidden />Abrir</button>}
            {dl}
          </div>
        </div>
      )}
      {m.media_type !== "document" && <div className="cv-med-acts">{dl}</div>}
      {err && <Note tone="bad">{err}</Note>}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl" data-testid="media-lightbox">
          <DialogHeader><DialogTitle>{m.filename ?? "Imagem"}</DialogTitle><DialogDescription>{fmtBytes(m.size_bytes)} · endereço temporário, visível só para quem pode ler esta conversa.</DialogDescription></DialogHeader>
          {url.data && <img src={url.data} alt={m.filename ?? "Imagem da conversa"} style={{ maxHeight: "70vh", maxWidth: "100%", objectFit: "contain", margin: "0 auto" }} />}
          <div className="flex justify-end">{dl}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
export default MediaView;
