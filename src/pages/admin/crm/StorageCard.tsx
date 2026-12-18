import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HardDrive } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { errText } from "@/lib/ui";
import { fmtBytes } from "./conversas/media";
import { STORAGE_ALERT, useStorageOverview } from "./conversas/storage";

const TYPE_LABEL: Record<string, string> = { image: "Imagens", video: "Vídeos", audio: "Áudios", document: "Documentos", sticker: "Figurinhas" };

/** HP Chat · 02.4 — consumo de armazenamento dos arquivos das conversas. Só mostra e orienta: nada é apagado e nenhum plano é contratado. */
const StorageCard = () => {
  const qc = useQueryClient(); const q = useStorageOverview(); const s = q.data; const [gb, setGb] = useState(""); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const save = async () => {
    const bytes = Math.round(Number(gb.replace(",", ".")) * 1073741824); setMsg(null);
    const { error } = await supabase.rpc("chat_storage_set_limit", { p_bytes: bytes }); if (error) return setMsg({ ok: false, t: errText(error) });
    setMsg({ ok: true, t: "Limite atualizado." }); setGb(""); void qc.invalidateQueries({ queryKey: ["chat-storage"] });
  };
  return (
    <section className="hp-card p-5 mb-5" aria-label="Armazenamento de arquivos" data-testid="chat-storage">
      <div className="flex items-center gap-2"><HardDrive size={18} aria-hidden /><h3 className="text-base font-bold">Armazenamento de arquivos</h3></div>
      {q.isLoading && <p className="text-sm text-muted-foreground mt-2">Carregando…</p>}
      {q.isError && <p className="text-sm text-muted-foreground mt-2">Não foi possível ler o consumo agora.</p>}
      {s && (<>
        <div className="mt-3" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, s.percent)} aria-label="Uso do armazenamento" data-testid="storage-meter" data-level={s.level}>
          <div className="flex justify-between text-sm"><span><b>{fmtBytes(s.used_total_bytes)}</b> de {fmtBytes(s.limit_bytes)} ({s.percent}%)</span><span className="text-muted-foreground">arquivos do chat: {fmtBytes(s.used_chat_bytes)}</span></div>
          <div className="relative mt-1.5 h-2.5 rounded-full bg-muted overflow-hidden" style={{ background: "hsl(var(--muted, 210 20% 92%))" }}>
            <div style={{ width: `${Math.min(100, s.percent)}%`, height: "100%", background: s.level === "ok" ? "#1c8a5a" : s.level === "p70" ? "#a4690f" : "#c23b3b" }} />
            {[70, 85, 95].map((t) => <span key={t} aria-hidden style={{ position: "absolute", left: `${t}%`, top: 0, bottom: 0, width: 1, background: "rgba(0,0,0,.35)" }} />)}
          </div>
          <p className="text-xs text-muted-foreground mt-1">Alertas em 70%, 85% e 95%.</p>
        </div>
        {s.level !== "ok" && <p className="mt-3 text-sm font-semibold" role="alert" data-testid="storage-alert">{STORAGE_ALERT[s.level]}</p>}
        <ul className="grid gap-1 mt-3 text-sm">
          <li>Limite por arquivo: <b>{fmtBytes(s.media_max_bytes)}</b> (a API do WhatsApp aceita menos em alguns tipos: imagem 5 MB, vídeo e áudio 16 MB).</li>
          {s.by_type.length ? s.by_type.map((t) => <li key={t.type}>{TYPE_LABEL[t.type] ?? t.type}: {t.count} · {fmtBytes(t.bytes)}</li>) : <li className="text-muted-foreground">Nenhum arquivo guardado ainda.</li>}
          {(s.by_status.too_large ?? 0) > 0 && <li>Recebidos acima do limite (só registrados): {s.by_status.too_large}</li>}
          {(s.by_status.failed ?? 0) > 0 && <li>Com falha de download: {s.by_status.failed}</li>}
        </ul>
        <div className="mt-3 rounded-md border border-border p-3 text-sm" data-testid="storage-retention">
          <b>Política de retenção: {s.retention_days} dias.</b> Exclusão automática <b>desligada</b>: nenhum arquivo é apagado sem autorização expressa do responsável.
          <div className="text-muted-foreground mt-1">Hoje há {s.older_than_retention.count} arquivo(s) com mais de {s.retention_days} dias ({fmtBytes(s.older_than_retention.bytes)}), apenas informativo.</div>
        </div>
        <form className="flex flex-wrap items-end gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); if (gb.trim()) void save(); }}>
          <label className="grid gap-1 text-sm">Limite do plano de armazenamento (GB)<input inputMode="decimal" value={gb} onChange={(e) => setGb(e.target.value)} placeholder={String(+(s.limit_bytes / 1073741824).toFixed(2))} data-testid="storage-limit-input" /></label>
          <button className="cv-btn" disabled={!gb.trim()} data-testid="storage-limit-save">Atualizar limite</button>
          <span className="text-xs text-muted-foreground">Só informa ao Hub o tamanho do plano atual (Free = 1 GB). Não contrata nada.</span>
        </form>
        {msg && <p className="text-sm mt-2" role="status" style={{ color: msg.ok ? undefined : "#c23b3b" }}>{msg.t}</p>}
      </>)}
    </section>
  );
};
export default StorageCard;
