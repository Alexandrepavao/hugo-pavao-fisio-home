import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Msg, State, errText, inputCls, useMsg } from "@/lib/ui";
import { useBizSettings, useOriginSummary, useSaveCtwa } from "./api";
import AlertasConfig from "./AlertasConfig";
import { MODEL_LABEL, fmtDate, fmtNum } from "./fmt";

/** Configurações da Central: modelo de atribuição padrão, captura da origem dos anúncios (Click-to-WhatsApp) e identificador de clique (desligado até validação jurídica). */
const Config = () => {
  const s = useBizSettings(); const o = useOriginSummary(30); const save = useSaveCtwa(); const [msg, m] = useMsg(); const [note, setNote] = useState(""); const d = s.data;
  const apply = (origin: boolean, clickId: boolean) => save.mutate({ origin, clickId, legalNote: note }, { onSuccess: (r) => (r.ok ? m.ok("Configuração salva.") : m.err(r.message ?? "Não foi possível salvar.")), onError: (e) => m.err(errText(e as Error)) });
  if (s.isLoading || s.error || !d) return <State loading={s.isLoading} error={s.error} />;
  return (
    <div className="space-y-5 max-w-5xl" data-testid="biz-config">
      <section className="hp-card p-4 space-y-2" aria-label="Atribuição">
        <h3 className="font-semibold">Atribuição</h3>
        <p className="text-sm">Modelo padrão: <b>{MODEL_LABEL[d.attribution_model] ?? d.attribution_model}</b> · janela de <b>{d.attribution_window_days} dias</b>.</p>
        <p className="text-sm text-muted-foreground">O motor do HP Growth continua sendo a fonte (grava o toque que originou cada oportunidade). A Central permite <b>comparar modelos</b> pelo filtro “Modelo de atribuição”, sem alterar nada gravado: a origem original nunca é sobrescrita quando o paciente volta por outra campanha.</p>
      </section>
      <section className="hp-card p-4 space-y-3" aria-label="Origem das conversas">
        <div className="flex items-center gap-2"><h3 className="font-semibold">Origem das conversas (Click-to-WhatsApp)</h3><Badge tone={d.ctwa_origin_enabled ? "success" : "neutral"}>{d.ctwa_origin_enabled ? "Ligada" : "Desligada"}</Badge></div>
        <p className="text-sm text-muted-foreground">Quando ligada, guarda apenas campos autorizados do anúncio que originou a conversa (tipo, ID do anúncio, título, endereço de origem). Não guarda a mensagem completa nem dados do paciente enviados a anúncios. <b>Clicar num anúncio não é consentimento</b>: a conversa segue as regras de consentimento do HP Chat.</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.ctwa_origin_enabled} disabled={save.isPending} onChange={(e) => apply(e.target.checked, e.target.checked ? d.ctwa_click_id_enabled : false)} /> Capturar a origem do anúncio nas conversas novas</label>
        <div className="border-t pt-3 space-y-2">
          <div className="flex items-center gap-2"><p className="font-medium text-sm">Identificador de clique (ctwa_clid)</p><Badge tone={d.ctwa_click_id_enabled ? "warning" : "neutral"}>{d.ctwa_click_id_enabled ? "Ligado" : "Desligado"}</Badge></div>
          <p className="text-sm text-muted-foreground">Só pode ser guardado após <b>validação jurídica</b>{d.click_id_legal_validated_at ? ` (registrada em ${fmtDate(d.click_id_legal_validated_at)})` : ""}. A Conversions API continua desativada e nenhum dado de paciente é enviado à Meta.</p>
          {!d.click_id_legal_validated_at && <><label htmlFor="biz-legal" className="block text-xs text-muted-foreground">Base legal validada (mínimo de 20 caracteres)</label><textarea id="biz-legal" className={`${inputCls} min-h-20`} value={note} onChange={(e) => setNote(e.target.value)} /></>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.ctwa_click_id_enabled} disabled={save.isPending || !d.ctwa_origin_enabled} onChange={(e) => apply(true, e.target.checked)} /> Guardar o identificador de clique</label>
        </div>
        <Msg m={msg} />
      </section>
      <section className="hp-card p-4 space-y-2" aria-label="Resumo da captura">
        <h3 className="font-semibold">Capturas dos últimos 30 dias</h3>
        {o.data ? (
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            {[["Conversas com origem", o.data.total], ["De anúncio", o.data.ads], ["De publicação", o.data.posts], ["Ligadas a anúncio importado", o.data.linked_to_imported_ad]].map(([l, v]) => <div key={String(l)}><dt className="text-xs text-muted-foreground">{l}</dt><dd className="font-semibold tabular">{fmtNum(v as number)}</dd></div>)}
          </dl>) : <State loading={o.isLoading} error={o.error} />}
        {o.data && !o.data.enabled && <p className="text-sm text-muted-foreground">Captura desligada: nenhuma origem é guardada. Antes de ligar em produção, valide os campos com um anúncio de teste real.</p>}
        {o.data && o.data.not_linked > 0 && <p className="text-sm text-muted-foreground">{o.data.not_linked} conversa(s) de anúncio ainda não ligadas a um anúncio importado (o ID não foi encontrado na conta conectada).</p>}
      </section>
      <section aria-label="Alertas"><AlertasConfig /></section>
      <p className="text-sm text-muted-foreground">Custos do HP Chat, orçamento e conciliação: <Link className="text-accent hover:underline" to="/admin/crm/custos">Central de Custos</Link>.</p>
    </div>
  );
};
export default Config;
