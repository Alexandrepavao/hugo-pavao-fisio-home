import { useCallback, useEffect, useRef, useState } from "react";

/** Formatos de gravação que o WhatsApp aceita. O padrão do Chrome (webm) NÃO é aceito: sem um destes, a gravação fica indisponível e a tela explica. */
const CANDIDATES: { mime: string; base: string; ext: string }[] = [
  { mime: "audio/ogg;codecs=opus", base: "audio/ogg", ext: "ogg" },
  { mime: "audio/mp4;codecs=mp4a.40.2", base: "audio/mp4", ext: "m4a" },
  { mime: "audio/mp4", base: "audio/mp4", ext: "m4a" },
];
export const pickRecordingFormat = () => (typeof MediaRecorder === "undefined" ? null : CANDIDATES.find((c) => MediaRecorder.isTypeSupported(c.mime)) ?? null);
export const MAX_RECORD_SECONDS = 10 * 60;

export interface Recorded { blob: Blob; mime: string; name: string; seconds: number }
type RecState = "idle" | "starting" | "recording";

/** Gravação de voz pelo microfone. Pede permissão só quando a pessoa clica. Para sozinha aos 10 minutos. */
export const useRecorder = (onDone: (r: Recorded) => void, onError: (t: string) => void) => {
  const [state, setState] = useState<RecState>("idle"); const [seconds, setSeconds] = useState(0);
  const rec = useRef<MediaRecorder | null>(null); const stream = useRef<MediaStream | null>(null); const chunks = useRef<Blob[]>([]); const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelled = useRef(false); const cb = useRef(onDone); const eb = useRef(onError); cb.current = onDone; eb.current = onError;

  const cleanup = useCallback(() => {
    if (timer.current) clearInterval(timer.current); timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; rec.current = null; chunks.current = []; setState("idle"); setSeconds(0);
  }, []);
  useEffect(() => () => { cancelled.current = true; try { rec.current?.state === "recording" && rec.current.stop(); } catch { /* já parou */ } cleanup(); }, [cleanup]);

  const start = useCallback(async () => {
    if (state !== "idle") return;
    const fmt = pickRecordingFormat();
    if (!fmt) { eb.current("Este navegador não grava em um formato aceito pelo WhatsApp. Grave o áudio em outro aplicativo e anexe o arquivo."); return; }
    if (!navigator.mediaDevices?.getUserMedia) { eb.current("Este navegador não permite gravar áudio."); return; }
    setState("starting"); cancelled.current = false;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.current = s;
      const startedAt = Date.now(); const r = new MediaRecorder(s, { mimeType: fmt.mime }); rec.current = r; chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        const secs = Math.round((Date.now() - startedAt) / 1000); const blob = new Blob(chunks.current, { type: fmt.base }); const was = cancelled.current; cleanup();
        if (!was && blob.size > 0) cb.current({ blob, mime: fmt.base, name: `mensagem-de-voz.${fmt.ext}`, seconds: secs });
      };
      r.start(1000); setState("recording"); setSeconds(0);
      timer.current = setInterval(() => setSeconds((n) => { if (n + 1 >= MAX_RECORD_SECONDS) { try { r.stop(); } catch { /* já parou */ } } return n + 1; }), 1000);
    } catch (e) {
      cleanup();
      eb.current((e as DOMException)?.name === "NotAllowedError" ? "O microfone está bloqueado. Libere o microfone para este site nas permissões do navegador." : "Não foi possível acessar o microfone.");
    }
  }, [state, cleanup]);
  const stop = useCallback(() => { cancelled.current = false; try { rec.current?.state === "recording" && rec.current.stop(); } catch { cleanup(); } }, [cleanup]);
  const cancel = useCallback(() => { cancelled.current = true; try { rec.current?.state === "recording" ? rec.current.stop() : cleanup(); } catch { cleanup(); } }, [cleanup]);
  return { state, seconds, start, stop, cancel, supported: !!pickRecordingFormat() };
};
