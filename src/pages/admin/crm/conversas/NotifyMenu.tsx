import { useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { playTone, type NotifyPrefs, type NotifyScope, type Tone, type Volume } from "./notify";
import type { LiveStatus } from "./useRealtime";

const LIVE_LABEL: Record<LiveStatus, string> = { live: "Ao vivo", connecting: "Conectando…", offline: "Sem conexão em tempo real" };

/** Indicador "Ao vivo" + botão de avisos (som, tom, volume, quem avisar, notificação do navegador). As escolhas ficam salvas neste navegador. */
const NotifyMenu = ({ prefs, onPrefs, live }: { prefs: NotifyPrefs; onPrefs: (p: NotifyPrefs) => void; live: LiveStatus }) => {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  // fecha ao clicar fora ou com Esc (o painel fica dentro da central para herdar as cores do tema dela)
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const set = (patch: Partial<NotifyPrefs>) => onPrefs({ ...prefs, ...patch });
  const perm = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
  const askDesktop = async (on: boolean) => {
    if (!on) return set({ desktop: false });
    if (typeof Notification === "undefined") return;
    const r = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    set({ desktop: r === "granted" });
  };
  const muted = prefs.scope === "off" || !prefs.sound;
  return (
    <div className="cv-lh-tools">
      <span className="cv-live" data-state={live} data-testid="conv-live" role="status" title={LIVE_LABEL[live]}><i aria-hidden />{live === "live" ? "Ao vivo" : live === "connecting" ? "Conectando…" : "Reconectando…"}</span>
      <div ref={box} className="cv-popwrap">
        <button type="button" className="cv-ib" aria-label="Avisos e som das conversas" aria-expanded={open} data-testid="conv-notify" onClick={() => setOpen((v) => !v)}>{prefs.scope === "off" ? <BellOff size={18} aria-hidden /> : <Bell size={18} aria-hidden />}</button>
        {open && <div className="cv-pop" role="dialog" aria-label="Avisos das conversas" data-testid="conv-notify-panel">
          <h3>Avisos das conversas</h3>
          <label className="cv-row"><span>Avisar sobre</span>
            <select value={prefs.scope} onChange={(e) => set({ scope: e.target.value as NotifyScope })} data-testid="notify-scope">
              <option value="mine_queue">Minhas e a fila</option><option value="mine">Só as minhas</option><option value="off">Nenhuma</option>
            </select>
          </label>
          <label className="cv-row"><span>Som de aviso</span><input type="checkbox" checked={prefs.sound} onChange={(e) => set({ sound: e.target.checked })} data-testid="notify-sound" /></label>
          <label className="cv-row"><span>Tom</span>
            <select value={prefs.tone} disabled={!prefs.sound} onChange={(e) => set({ tone: e.target.value as Tone })} data-testid="notify-tone"><option value="suave">Suave</option><option value="claro">Claro</option></select>
          </label>
          <label className="cv-row"><span>Volume</span>
            <select value={prefs.volume} disabled={!prefs.sound} onChange={(e) => set({ volume: e.target.value as Volume })} data-testid="notify-volume"><option value="baixo">Baixo</option><option value="medio">Médio</option><option value="alto">Alto</option></select>
          </label>
          <button type="button" className="cv-btn ghost" disabled={!prefs.sound} onClick={() => playTone(prefs)} data-testid="notify-test">Ouvir o som</button>
          <label className="cv-row"><span>Notificação do navegador</span>
            <input type="checkbox" checked={prefs.desktop && perm === "granted"} disabled={perm === "unsupported" || perm === "denied"} onChange={(e) => void askDesktop(e.target.checked)} data-testid="notify-desktop" />
          </label>
          <p className="cv-pop-note">{perm === "denied" ? "O navegador está bloqueando notificações deste site. Libere nas configurações do navegador." : perm === "unsupported" ? "Este navegador não oferece notificações." : "Só aparece quando esta aba está em segundo plano."}{muted ? " Os avisos silenciosos continuam na tela." : ""}</p>
        </div>}
      </div>
    </div>
  );
};
export default NotifyMenu;
