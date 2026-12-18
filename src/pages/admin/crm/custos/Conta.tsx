import { useState } from "react";
import { Badge, Msg, State, btnGhost, btnPrimary, errText, inputCls, useMsg } from "@/lib/ui";
import { useBilling, useFxSave, useBillingSave, useMetaSync, useReprocess, useTzCheck, useTzConfirm, type Overview } from "./api";
import { fmtDay, fmtInt } from "./format";

const SRC = { assumida: { tone: "warning", label: "assumida — ainda não confirmada" }, meta: { tone: "success", label: "confirmada pela Meta" }, manual: { tone: "info", label: "informada pela equipe" } } as const;

/** Moeda e fuso da conta de cobrança, cotação (se a cobrança não for em reais) e tratamento dos custos desconhecidos. */
const Conta = ({ overview }: { overview: Overview }) => {
  const q = useBilling(); const tzc = useTzCheck(); const tzOk = useTzConfirm(); const sync = useMetaSync(); const saveB = useBillingSave(); const fx = useFxSave(); const re = useReprocess(); const [m, msg] = useMsg();
  const a = q.data?.account; const [cur, setCur] = useState(""); const [tz, setTz] = useState(""); const [rate, setRate] = useState(""); const [rsrc, setRsrc] = useState(""); const [rday, setRday] = useState("");
  const unknown = overview.by_level.desconhecido.n;
  const shownCur = cur || a?.currency || "BRL"; const shownTz = tz || a?.billing_timezone || "America/Sao_Paulo";
  return (
    <div className="grid gap-8" data-testid="custos-conta">
      <Msg m={m} /><State loading={q.isLoading} error={q.error} />
      {a && (<>
        <section className="grid gap-3" aria-label="Conta de cobrança da Meta">
          <div><h3 className="text-[0.9375rem] font-bold">Conta de cobrança da Meta</h3>
            <p className="text-xs text-muted-foreground">O painel mostra tudo em reais, mas guarda a moeda original da cobrança. A visão operacional usa America/Sao_Paulo; a conciliação com a fatura da Meta usa o fuso da conta de cobrança (conferido abaixo).</p></div>
          <dl className="hp-card p-4 grid gap-4 sm:grid-cols-2 text-sm">
            <div><dt className="text-muted-foreground">Moeda de cobrança</dt><dd className="font-bold text-lg" data-testid="conta-moeda">{a.currency} <Badge tone={SRC[a.currency_source].tone}>{SRC[a.currency_source].label}</Badge></dd></div>
            <div><dt className="text-muted-foreground">Fuso da cobrança</dt><dd className="font-bold text-lg" data-testid="conta-fuso">{a.billing_timezone} <Badge tone={SRC[a.timezone_source].tone}>{SRC[a.timezone_source].label}</Badge>
              {a.meta_timezone_id && <span className="block text-xs font-normal text-muted-foreground" data-testid="conta-fuso-meta">Identificador informado pela Meta: {a.meta_timezone_id}{tzc.data?.meta_name ? ` (${tzc.data.meta_name})` : ""}
                {tzc.data?.matches ? " — corresponde a " + tzc.data.iana + " na lista oficial da Meta" : " — sem correspondência na lista oficial: o fuso adotado não foi confirmado"}</span>}
              {tzc.data?.matches && !tzc.data.confirmed && <button className={btnGhost + " mt-2"} disabled={tzOk.isPending} data-testid="conta-fuso-confirmar" onClick={() => { msg.clear(); tzOk.mutate(undefined, { onSuccess: () => msg.ok("Fuso confirmado pela correspondência oficial com a Meta."), onError: (e) => msg.err((e as Error).message) }); }}>Confirmar o fuso</button>}</dd></div>
            <div><dt className="text-muted-foreground">Franquia mensal gratuita (serviço) por número</dt><dd className="font-bold">{fmtInt(a.free_tier_monthly)} mensagens</dd></div>
            <div><dt className="text-muted-foreground">Última verificação</dt><dd className="font-bold">{a.verified_at ? fmtDay(a.verified_at.slice(0, 10), true) : "nunca verificada"}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <button className={btnPrimary} disabled={sync.isPending} data-testid="conta-sync"
              onClick={() => { msg.clear(); sync.mutate(undefined, { onSuccess: () => msg.ok("Conta consultada na Meta: moeda confirmada."), onError: (e) => msg.err((e as Error).message) }); }}>{sync.isPending ? "Consultando…" : "Consultar a Meta agora"}</button>
          </div>
          <details className="hp-card p-4"><summary className="cursor-pointer text-sm font-medium">Informar manualmente (se a consulta à Meta não estiver disponível)</summary>
            <form className="mt-3 grid gap-3 sm:grid-cols-[8rem_1fr_auto] items-end" onSubmit={(e) => { e.preventDefault(); msg.clear(); saveB.mutate({ currency: shownCur.toUpperCase(), timezone: shownTz }, { onSuccess: () => msg.ok("Conta de cobrança atualizada."), onError: (er) => msg.err(errText(er as Error)) }); }}>
              <label className="grid gap-1 text-sm"><span className="font-medium">Moeda</span><input className={inputCls} maxLength={3} value={cur || a.currency} onChange={(e) => setCur(e.target.value.toUpperCase())} aria-label="Moeda de cobrança" /></label>
              <label className="grid gap-1 text-sm"><span className="font-medium">Fuso (ex.: America/Sao_Paulo)</span><input className={inputCls} value={tz || a.billing_timezone} onChange={(e) => setTz(e.target.value)} aria-label="Fuso da cobrança" /></label>
              <button className={btnGhost} disabled={saveB.isPending}>Salvar</button>
            </form></details>
        </section>

        {a.currency !== "BRL" && (
          <section className="grid gap-3" aria-label="Cotação">
            <div><h3 className="text-[0.9375rem] font-bold">Conversão para reais</h3><p className="text-xs text-muted-foreground">A cobrança é em {a.currency}. Para mostrar em reais, registre a cotação com a fonte e a data; cada cotação fica guardada.</p></div>
            {q.data?.fx && <p className="text-sm">Última cotação: <b>1 {q.data.fx.from_currency} = R$ {q.data.fx.rate}</b> · {q.data.fx.source} · {fmtDay(q.data.fx.quoted_on, true)}</p>}
            <form className="hp-card p-4 grid gap-3 sm:grid-cols-4 items-end" onSubmit={(e) => { e.preventDefault(); msg.clear(); fx.mutate({ from: a.currency, rate: Number(rate.replace(",", ".")), source: rsrc, on: rday }, { onSuccess: () => msg.ok("Cotação registrada."), onError: (er) => msg.err((er as Error).message) }); }}>
              <label className="grid gap-1 text-sm"><span className="font-medium">Cotação (R$)</span><input className={inputCls} value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" /></label>
              <label className="grid gap-1 text-sm"><span className="font-medium">Fonte</span><input className={inputCls} value={rsrc} onChange={(e) => setRsrc(e.target.value)} placeholder="Banco Central (PTAX)" /></label>
              <label className="grid gap-1 text-sm"><span className="font-medium">Data</span><input className={inputCls} type="date" value={rday} onChange={(e) => setRday(e.target.value)} /></label>
              <button className={btnPrimary} disabled={fx.isPending}>Registrar</button>
            </form>
          </section>
        )}
      </>)}

      <section className="grid gap-3" aria-label="Custos desconhecidos">
        <div><h3 className="text-[0.9375rem] font-bold">Mensagens com custo desconhecido</h3>
          <p className="text-xs text-muted-foreground">Acontece quando falta a tarifa ou o país do destino não está cadastrado. Elas nunca entram nos totais como R$ 0,00. Depois de cadastrar a tarifa, reprocesse: só as desconhecidas são recalculadas; custos já conhecidos não mudam.</p></div>
        <p className="text-sm"><b data-testid="conta-desconhecidas">{fmtInt(unknown)}</b> {unknown === 1 ? "mensagem" : "mensagens"} no período · {fmtInt(overview.issues)} {overview.issues === 1 ? "ocorrência" : "ocorrências"} de contabilização nos últimos 30 dias</p>
        <div><button className={btnGhost} disabled={re.isPending || unknown === 0} data-testid="conta-reprocessar"
          onClick={() => { msg.clear(); re.mutate(undefined, { onSuccess: (r) => msg.ok(`Reprocessadas: ${fmtInt(Number((r as { resolved?: number } | undefined)?.resolved ?? 0))} resolvidas.`), onError: (e) => msg.err(errText(e as Error)) }); }}>{re.isPending ? "Reprocessando…" : "Reprocessar custos desconhecidos"}</button></div>
      </section>
    </div>
  );
};
export default Conta;
