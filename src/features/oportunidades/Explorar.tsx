import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Clock, Lock, MapPin, Users } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, fmtDate, newKey } from "@/lib/format";
import { Badge, EmptyState, errText, FilterBar, FilterField, State, btnGhost, btnPrimary, inputCls } from "@/lib/ui";
import { AVAIL, MODALITY, NUM, REASON_TEXT, rpc, useMyStatus, useOppDetail, useOpps, type OppCard, type OppState } from "./data";

const STATE_BADGE: Record<OppState, [("neutral" | "info" | "gold" | "warning"), string]> = { available: ["info", "Disponível"], acquired: ["gold", "Adquirida por você"], exhausted: ["neutral", "Esgotada"], closed: ["neutral", "Encerrada"] };
const BLOCK: Record<string, string> = { not_eligible: "Indisponível para o seu status atual", audience: "Não destinada ao seu perfil", incompatible: "Fora da sua habilitação (área, modalidade ou cidade)" };

const Card = ({ o, onOpen }: { o: OppCard; onOpen: () => void }) => {
  const [tone, label] = STATE_BADGE[o.state]; const vagas = o.max_buyers - o.buyers_count;
  return (
    <article className="hp-card p-4 grid grid-cols-1 gap-3 content-start" data-testid="opp-card" aria-label={`${o.area} em ${o.city}`}>
      <div className="flex items-start justify-between gap-2"><div><p className="font-semibold leading-tight">{o.area}</p><p className="text-[13px] text-muted-foreground flex items-center gap-1 mt-0.5"><MapPin size={13} aria-hidden />{o.city}/{o.state_uf}{o.region && ` · ${o.region}`}</p></div><Badge tone={tone}>{label}</Badge></div>
      {o.summary && <p className="text-sm">{o.summary}</p>}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
        <div><dt className="text-muted-foreground">Modalidade</dt><dd>{MODALITY[o.modality] ?? o.modality}</dd></div>
        <div><dt className="text-muted-foreground flex items-center gap-1"><CalendarClock size={12} aria-hidden />Solicitada em</dt><dd>{fmtDate(o.requested_at)}</dd></div>
        {o.availability_pref && <div className="col-span-2"><dt className="text-muted-foreground">Preferência de horário</dt><dd>{o.availability_pref}</dd></div>}
        <div><dt className="text-muted-foreground flex items-center gap-1"><Users size={12} aria-hidden />Parceiros com acesso</dt><dd>{o.buyers_count} de {o.max_buyers}{o.sharing_regime === "exclusive" ? " · exclusiva" : ""}</dd></div>
        {o.expires_at && o.state === "available" && <div><dt className="text-muted-foreground flex items-center gap-1"><Clock size={12} aria-hidden />Válida até</dt><dd>{fmtDate(o.expires_at)}</dd></div>}
      </dl>
      <div className="flex items-end justify-between gap-2 border-t border-border pt-3">
        <div><p className="text-[11px] uppercase tracking-wide text-muted-foreground">Custo</p><p className="text-lg font-semibold tabular leading-none">{NUM(o.cost_credits)} <span className="text-xs font-normal text-muted-foreground">créditos</span></p><p className="text-[12px] text-muted-foreground tabular">{o.cost_cents != null && brl(o.cost_cents)}</p></div>
        {o.state === "acquired" ? <Link to="?aba=minhas" className={btnGhost}>Ver contato</Link>
          : o.state === "available" ? <button className={btnPrimary} onClick={onOpen} disabled={!!o.block_reason}>{vagas === 1 ? "Última vaga · " : ""}Ver e desbloquear</button>
          : <button className={btnGhost} onClick={onOpen}>Detalhes</button>}
      </div>
      {o.block_reason && <p className="text-[12px] text-muted-foreground flex items-center gap-1"><Lock size={12} aria-hidden />{BLOCK[o.block_reason] ?? o.block_reason}</p>}
      {o.is_demo && <p className="text-[11px] text-muted-foreground">Exemplo de demonstração (sem dados reais)</p>}
    </article>
  );
};

/** Confirmação do desbloqueio: custo, saldo atual e posterior, regime, quantos já adquiriram e o aviso. A chave de idempotência é fixa por abertura do diálogo (clique repetido não cobra duas vezes). */
export const UnlockDialog = ({ id, onClose }: { id: string | null; onClose: () => void }) => {
  const qc = useQueryClient(); const d = useOppDetail(id); const keyRef = useRef<{ id: string | null; key: string }>({ id: null, key: "" });
  if (id && keyRef.current.id !== id) keyRef.current = { id, key: newKey("unlock") };
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ credits: number; balance: number; already: boolean } | null>(null);
  const unlock = useMutation({
    mutationFn: () => rpc<{ already_done: boolean; credits_charged: number; balance_after: number }>("mkt_opp_unlock", { p_opportunity: id, p_key: keyRef.current.key }),
    onSuccess: (r) => { setDone({ credits: r.credits_charged, balance: r.balance_after, already: r.already_done }); void qc.invalidateQueries({ queryKey: ["mkt-opps"] }); void qc.invalidateQueries({ queryKey: ["mkt-wallet"] }); void qc.invalidateQueries({ queryKey: ["mkt-deals"] }); void qc.invalidateQueries({ queryKey: ["mkt-ledger"] }); void qc.invalidateQueries({ queryKey: ["mkt-opp", id] }); },
    onError: (e) => setErr(errText(e as { message: string }, "Não foi possível desbloquear agora.")),
  });
  const close = () => { setErr(null); setDone(null); onClose(); };
  const o = d.data;
  return (
    <Dialog open={!!id} onOpenChange={(v) => { if (!v) close(); }}>
      <DialogContent className="max-w-lg" data-testid="unlock-dialog">
        <DialogHeader><DialogTitle>{done ? "Contato liberado" : "Confirmar desbloqueio"}</DialogTitle><DialogDescription>{o ? `${o.area} · ${o.city}/${o.state_uf}` : "Carregando…"}</DialogDescription></DialogHeader>
        <State loading={d.isLoading} error={d.error} />
        {o && !done && (
          <div className="grid grid-cols-1 gap-3 text-sm">
            <dl className="grid grid-cols-2 gap-3">
              <div className="hp-card p-3"><dt className="text-xs text-muted-foreground">Custo</dt><dd className="text-lg font-semibold tabular">{NUM(o.cost_credits)} créditos</dd><dd className="text-xs text-muted-foreground tabular">{o.cost_cents != null && brl(o.cost_cents)}</dd></div>
              <div className="hp-card p-3"><dt className="text-xs text-muted-foreground">Seu saldo</dt><dd className="text-lg font-semibold tabular">{NUM(o.balance_credits)}</dd><dd className="text-xs text-muted-foreground tabular">depois: {o.enough_balance ? NUM(o.balance_after) : <span>faltam {NUM(-o.balance_after)}</span>}</dd></div>
            </dl>
            <p>Regime: <strong>{o.sharing_regime === "exclusive" ? "exclusiva (só 1 parceiro)" : `compartilhada (até ${o.max_buyers} parceiros)`}</strong> · {o.buyers_count} já adquiriram, {o.max_buyers - o.buyers_count} vaga(s).</p>
            <p className="rounded-md p-3 text-[13px]" style={{ background: "hsl(var(--muted))" }}>{o.notice} Comprar o contato não cria paciente nem envia mensagem ao paciente: o primeiro contato é seu.</p>
            {o.block_reason && <p role="alert" className="text-[13px]">{BLOCK[o.block_reason] ?? o.block_reason}</p>}
            {err && <p role="alert" className="text-[13px] text-destructive">{err}</p>}
          </div>
        )}
        {done && <p className="text-sm" role="status" data-testid="unlock-done">{done.already ? "Você já tinha este contato — nada foi cobrado de novo." : `Foram descontados ${NUM(done.credits)} créditos.`} Saldo atual: <strong>{NUM(done.balance)}</strong>. O contato está em <strong>Minhas oportunidades</strong>, dentro do seu CRM.</p>}
        <DialogFooter className="gap-2 sm:gap-2">
          {done ? <><button className={btnGhost} onClick={close}>Fechar</button><Link to="?aba=minhas" className={btnPrimary} onClick={close}>Ir para Minhas oportunidades</Link></>
            : <><button className={btnGhost} onClick={close}>Cancelar</button>
              {o && !o.enough_balance && o.state === "available" && <Link to={`?aba=carteira&oportunidade=${o.id}`} className={btnPrimary} data-testid="recharge-from-unlock" onClick={close}>Saldo insuficiente — recarregar</Link>}
              {o && o.enough_balance && o.state === "available" && !o.block_reason && <button className={btnPrimary} disabled={unlock.isPending} onClick={() => { setErr(null); unlock.mutate(); }} data-testid="unlock-confirm">{unlock.isPending ? "Desbloqueando…" : `Confirmar e usar ${NUM(o.cost_credits)} créditos`}</button>}</>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const Explorar = () => {
  const status = useMyStatus(); const [sp, setSp] = useSearchParams();
  const [f, setF] = useState({ city: "", region: "", area: "", modality: "", availability: "", state: "", only_compatible: true });
  const filters = useMemo(() => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== "" && v !== false)), [f]);
  const opps = useOpps(filters); const open = sp.get("abrir");
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v });
  const cities = useMemo(() => [...new Set((opps.data ?? []).map((o) => o.city))].sort(), [opps.data]);
  const s = status.data;
  return (
    <div className="grid grid-cols-1 gap-4">
      <FilterBar>
        <FilterField label="Cidade" htmlFor="f-city"><select id="f-city" className={inputCls} value={f.city} onChange={(e) => set("city", e.target.value)}><option value="">Todas</option>{cities.map((c) => <option key={c}>{c}</option>)}</select></FilterField>
        <FilterField label="Região" htmlFor="f-region"><input id="f-region" className={inputCls} value={f.region} onChange={(e) => set("region", e.target.value)} placeholder="Ex.: Zona Sul" /></FilterField>
        <FilterField label="Área de atuação" htmlFor="f-area"><select id="f-area" className={inputCls} value={f.area} onChange={(e) => set("area", e.target.value)}><option value="">Todas</option>{(s?.areas_catalog ?? []).map((a) => <option key={a}>{a}</option>)}</select></FilterField>
        <FilterField label="Modalidade" htmlFor="f-mod"><select id="f-mod" className={inputCls} value={f.modality} onChange={(e) => set("modality", e.target.value)}><option value="">Todas</option>{Object.entries(MODALITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
        <FilterField label="Disponibilidade" htmlFor="f-av"><select id="f-av" className={inputCls} value={f.availability} onChange={(e) => set("availability", e.target.value)}><option value="">Qualquer</option>{Object.entries(AVAIL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></FilterField>
        <FilterField label="Situação" htmlFor="f-st"><select id="f-st" className={inputCls} value={f.state} onChange={(e) => set("state", e.target.value)}><option value="">Todas</option><option value="available">Disponíveis</option><option value="acquired">Adquiridas</option><option value="exhausted">Esgotadas</option><option value="closed">Encerradas</option></select></FilterField>
        <label className="flex items-center gap-2 text-sm pb-2"><input type="checkbox" checked={f.only_compatible} onChange={(e) => set("only_compatible", e.target.checked)} />Só compatíveis comigo</label>
      </FilterBar>
      {s && !s.can_acquire && s.reasons.length > 0 && <p className="text-[13px] text-muted-foreground" role="note">{s.reasons.map((r) => REASON_TEXT[r] ?? r).join(" ")} Você pode ver as oportunidades, mas não desbloquear.</p>}
      <State loading={opps.isLoading} error={opps.error} />
      {opps.data && opps.data.length === 0 && <EmptyState icon={MapPin} title="Nenhuma oportunidade com estes filtros">Novas oportunidades aparecem aqui quando a HP as publica. Tente remover filtros{f.only_compatible ? " ou desmarcar “Só compatíveis comigo”" : ""}.</EmptyState>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{opps.data?.map((o) => <Card key={o.id} o={o} onOpen={() => setSp((p) => { const n = new URLSearchParams(p); n.set("abrir", o.id); return n; })} />)}</div>
      <UnlockDialog id={open} onClose={() => setSp((p) => { const n = new URLSearchParams(p); n.delete("abrir"); return n; })} />
    </div>
  );
};
