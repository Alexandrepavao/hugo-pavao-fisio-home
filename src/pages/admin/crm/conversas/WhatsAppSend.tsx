import { useState } from "react";
import { Clock, Lock, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fmtDateTime } from "@/lib/format";
import { errText } from "@/lib/ui";
import { useAuth } from "@/auth/AuthProvider";
import { useCostPreview } from "../custos/api";
import { noticeFor } from "../custos/format";
import { useChatSender } from "./useChatSender";
import { CHAT_OPT_IN_SOURCES, type ChatState } from "./api";

type Notify = { ok: (t: string) => void; err: (t: string) => void };

/** Janela de 24 h encerrada (ou contato que pediu para parar): autorização do contato e modelos aprovados. Substitui o campo de texto livre. */
const ClosedWindowPanel = ({ conversationId, personId, name, chat, sender, onMsg, onChanged, onManual }: {
  conversationId: string; personId: string; name: string; chat: ChatState; sender: ReturnType<typeof useChatSender>; onMsg: Notify; onChanged: () => void; onManual: () => void;
}) => {
  const [tplId, setTplId] = useState(""); const [vars, setVars] = useState<string[]>([]);
  const [source, setSource] = useState("pedido_do_contato"); const [note, setNote] = useState("");
  const optedOut = !!chat.opted_out_at; const optedIn = !!chat.opt_in_at && !optedOut;
  const templates = chat.templates ?? []; const tpl = templates.find((t) => t.id === tplId);
  const pickTemplate = (id: string) => { setTplId(id); const t = templates.find((x) => x.id === id); setVars(Array.from({ length: t?.variable_count ?? 0 }, () => "")); };
  // custo estimado do modelo (categoria do modelo × tarifa vigente) ANTES de enviar; só administradores veem valores
  const { hasRole } = useAuth(); const cost = useCostPreview(conversationId, "template", tplId || null, hasRole("manager", "ops_admin") && !!tpl);
  const notice = tpl && !cost.isError ? noticeFor(cost.data) : null; const sendTip = notice ? (notice.tone === "charged" ? notice.text.replace("Custo estimado ", "≈ ").split(" · ")[0] : null) : null;
  const preview = tpl ? tpl.body_text.replace(/\{\{(\d+)\}\}/g, (_m, n) => vars[Number(n) - 1]?.trim() || `{{${n}}}`) : "";
  const optIn = async (granted: boolean) => {
    const { error } = await supabase.rpc("chat_opt_in_set", { p_person: personId, p_granted: granted, p_source: granted ? source : null, p_note: granted ? note : null });
    if (error) return onMsg.err(errText(error));
    setNote(""); onMsg.ok(granted ? "Autorização registrada." : "Registrado: o contato não quer receber mensagens por WhatsApp."); onChanged();
  };

  return (
    <div className="cv-closed" data-testid="chat-panel">
      <h3><Clock size={17} aria-hidden />{optedOut ? "Contato pediu para não receber mensagens" : "Janela de 24 h encerrada"}</h3>
      {optedOut ? (
        <p data-testid="chat-optout">{name.split(" ")[0]} pediu para não receber mensagens por WhatsApp{chat.opted_out_at ? ` (${fmtDateTime(chat.opted_out_at)})` : ""}. O HP Chat não envia para esse contato. Se ele voltar a pedir contato, registre a nova autorização abaixo.</p>
      ) : (
        <p>Fora da janela de 24 h o WhatsApp só aceita modelos aprovados, e só para quem autorizou receber mensagens. A janela reabre quando o contato escrever.</p>
      )}

      {!optedOut && !optedIn && (
        <div className="grid gap-2" data-testid="chat-optin-form">
          <p className="!font-semibold !text-[var(--cv-fg)]">Autorização do contato ainda não registrada</p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1">Como foi obtida
              <select value={source} onChange={(e) => setSource(e.target.value)} data-testid="chat-optin-source">{CHAT_OPT_IN_SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="grid gap-1 flex-1 basis-40">Observação (opcional)
              <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
            <button type="button" className="cv-btn ghost" onClick={() => void optIn(true)} data-testid="chat-optin-save">Registrar autorização</button>
          </div>
        </div>
      )}
      {!optedOut && optedIn && <p className="cv-fine" data-testid="chat-optin-ok"><span className="cv-okt">Autorização registrada</span> em {fmtDateTime(chat.opt_in_at ?? "")}.</p>}

      {!optedOut && optedIn && (templates.length === 0
        ? <p className="cv-fine" data-testid="chat-no-templates">Nenhum modelo de utilidade aprovado e sincronizado para esta conta. Peça a um administrador para sincronizar em CRM → HP Chat.</p>
        : (
          <div className="grid gap-2" data-testid="chat-template-form">
            <label className="grid gap-1">Modelo aprovado
              <select value={tplId} onChange={(e) => pickTemplate(e.target.value)} data-testid="chat-template"><option value="">Escolha…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.language})</option>)}</select></label>
            {tpl && (<>
              {vars.map((v, i) => <label key={i} className="grid gap-1">Variável {i + 1}<input value={v} maxLength={200} onChange={(e) => setVars(vars.map((x, j) => (j === i ? e.target.value : x)))} data-testid={`chat-var-${i + 1}`} /></label>)}
              <p className="cv-tpl" data-testid="chat-template-preview">{preview}</p>
              {notice && <p className="cv-cost" data-tone={notice.tone} data-testid="chat-template-cost" style={{ padding: 0 }}>{notice.text}. O valor final é o que a Meta classificar.</p>}
              <div className="flex justify-end"><button type="button" className="cv-btn" disabled={sender.busy || vars.some((x) => !x.trim())} onClick={() => void sender.sendTemplate(tplId, vars)} data-testid="chat-send-template"><Send size={15} aria-hidden />{sender.busy ? "Enviando…" : sendTip ? `Enviar modelo (${sendTip})` : "Enviar modelo"}</button></div>
            </>)}
          </div>
        ))}

      {optedOut && (
        <div className="flex flex-wrap items-end gap-2" data-testid="chat-optin-form">
          <label className="grid gap-1">Nova autorização
            <select value={source} onChange={(e) => setSource(e.target.value)}>{CHAT_OPT_IN_SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <button type="button" className="cv-btn ghost" onClick={() => void optIn(true)}>Registrar que o contato autorizou de novo</button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!optedOut && optedIn ? <button type="button" className="cv-fine underline" onClick={() => void optIn(false)} data-testid="chat-optout-set">O contato pediu para não receber mensagens</button> : <span />}
        <button type="button" className="cv-fine underline inline-flex items-center gap-1" onClick={onManual} data-testid="chat-manual-open"><Lock size={12} aria-hidden />Escrever mensagem manual (WhatsApp aberto, sem confirmação)</button>
      </div>
    </div>
  );
};

export default ClosedWindowPanel;
