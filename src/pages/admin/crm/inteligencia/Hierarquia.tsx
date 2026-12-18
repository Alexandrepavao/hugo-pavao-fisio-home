import { ChevronRight, Image as ImageIcon } from "lucide-react";
import { Badge, State } from "@/lib/ui";
import { useDrill, type DrillRow, type Level } from "./api";
import type { TabCtx } from "./Contexto";
import { LEVEL_LABEL, fmtMoney, fmtNum } from "./fmt";

export interface Scope { account?: { id: string; name: string }; campaign?: { id: string; name: string }; adset?: { id: string; name: string } }
const money = (v: number | null, c: string, st: DrillRow["spend_state"]) => (v === null ? <span className="text-muted-foreground text-xs">{st === "nao_aplicavel_ao_filtro" ? "não se aplica" : "sem dados"}</span> : fmtMoney(v, c));
const dash = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? <span className="text-muted-foreground">—</span> : fmtNum(v, d));
const statusTone = (s: string | null) => (s && /active|ativ/i.test(s) ? "success" : s && /paus|pause/i.test(s) ? "warning" : "neutral") as "success" | "warning" | "neutral";

/** Uma tabela por nível (conta → campanha → conjunto → anúncio → criativo). Cada nível aparece sozinho: nunca se somam níveis (a verba se repete). */
const Nivel = ({ level, parent, c, onDrill, nextLabel, title, notes = true }: { level: Level; parent: string | null; c: TabCtx; onDrill?: (r: DrillRow) => void; nextLabel?: string; title: string; notes?: boolean }) => {
  const d = useDrill(level, parent, c.q); const data = d.data; const cur = data?.currency ?? c.currency;
  const entityFilter = (r: DrillRow) => (level === "account" ? undefined : level === "campaign" ? { campaign_id: r.id ?? undefined } : level === "adset" ? { adset_id: r.id ?? undefined } : level === "ad" ? { ad_id: r.id ?? undefined } : undefined);
  const open = (r: DrillRow, kind: Parameters<TabCtx["openRecords"]>[0]) => c.openRecords(kind, entityFilter(r), `${LEVEL_LABEL[level]}: ${r.name}`);
  const leadsBtn = (r: DrillRow, n: number, kind: Parameters<TabCtx["openRecords"]>[0]) => (n > 0 && level !== "account" && level !== "creative" ? <button type="button" className="text-accent hover:underline tabular" onClick={() => open(r, kind)}>{fmtNum(n)}</button> : <span className="tabular">{fmtNum(n)}</span>);
  return (
    <section aria-label={title} data-testid={`biz-nivel-${level}`}>
      <div className="flex items-baseline justify-between gap-3 mb-2"><h3 className="font-semibold">{title}</h3>{data && <p className="text-xs text-muted-foreground">{data.rows.length} {data.rows.length === 1 ? "item" : "itens"} · {data.leads_without_paid_origin} de {data.leads_total} leads sem origem paga ficam fora das linhas</p>}</div>
      <State loading={d.isLoading} error={d.error} empty={!!data && data.rows.length === 0} emptyText={level === "creative" ? "Nenhum anúncio importado ainda." : `Nenhum(a) ${LEVEL_LABEL[level].toLowerCase()} importado(a) para este recorte.`} />
      {data && data.rows.length > 0 && (<>
        {/* computador: tabela completa com a primeira coluna fixa */}
        <div className="hp-card overflow-x-auto hidden md:block">
          <table className="hp-table text-sm">
            <thead><tr className="text-left">
              {["Nome", "Status", "Investimento", "Impressões", "Alcance (soma)", "Freq.", "Cliques", "CTR", "CPC", "CPM", "Leads", "Conversas", "Qualif.", "Agend.", "Compar.", "Contratos", "Receita contratada", "Receita recebida", "CPL", "CAC", "ROAS contr.", "ROAS receb.", ""].map((h, i) => <th key={h + i} scope="col" className={i >= 2 ? "text-right whitespace-nowrap" : "whitespace-nowrap"}>{h}</th>)}
            </tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.key}>
                  <td className="min-w-[14rem] max-w-[22rem]"><p className="font-medium truncate" title={r.name}>{r.name}</p><p className="text-xs text-muted-foreground truncate">{r.external_id ? `ID ${r.external_id}` : level === "creative" ? "sem referência de criativo" : ""}{level === "creative" && typeof r.extra.ads === "number" ? ` · ${r.extra.ads} anúncio(s)` : ""}</p>
                    {level === "creative" && Array.isArray(r.extra.campaigns) && r.extra.campaigns.length > 0 && <p className="text-xs text-muted-foreground truncate" title={(r.extra.campaigns as string[]).join(", ")}>Campanhas: {(r.extra.campaigns as string[]).join(", ")}</p>}</td>
                  <td>{r.status ? <Badge tone={statusTone(r.status)}>{r.status}</Badge> : <span className="text-muted-foreground">—</span>}</td>
                  <td className="text-right tabular whitespace-nowrap">{money(r.spend_micros, cur, r.spend_state)}</td>
                  <td className="text-right">{dash(r.impressions)}</td><td className="text-right">{dash(r.reach_daily_sum)}</td><td className="text-right">{dash(r.frequency, 2)}</td><td className="text-right">{dash(r.link_clicks)}</td>
                  <td className="text-right">{r.ctr === null ? "—" : `${fmtNum(r.ctr * 100, 2)}%`}</td><td className="text-right whitespace-nowrap">{r.cpc_micros === null ? "—" : fmtMoney(r.cpc_micros, cur)}</td><td className="text-right whitespace-nowrap">{r.cpm_micros === null ? "—" : fmtMoney(r.cpm_micros, cur)}</td>
                  <td className="text-right">{leadsBtn(r, r.leads, "paid_lead")}</td><td className="text-right">{leadsBtn(r, r.conversations, "conversation")}</td><td className="text-right">{leadsBtn(r, r.qualified, "qualified")}</td>
                  <td className="text-right">{leadsBtn(r, r.scheduled, "scheduled")}</td><td className="text-right">{leadsBtn(r, r.attended, "attended")}</td><td className="text-right">{leadsBtn(r, r.contracts, "won")}</td>
                  <td className="text-right whitespace-nowrap">{r.contracted_micros === null ? "—" : fmtMoney(r.contracted_micros, cur)}</td><td className="text-right whitespace-nowrap">{r.received_micros === null ? "—" : fmtMoney(r.received_micros, cur)}</td>
                  <td className="text-right whitespace-nowrap">{r.cpl_micros === null ? "—" : fmtMoney(r.cpl_micros, cur)}</td><td className="text-right whitespace-nowrap">{r.cac_micros === null ? "—" : fmtMoney(r.cac_micros, cur)}</td>
                  <td className="text-right">{r.roas_contracted === null ? "—" : `${fmtNum(r.roas_contracted, 2)}×`}</td><td className="text-right">{r.roas_received === null ? "—" : `${fmtNum(r.roas_received, 2)}×`}</td>
                  <td className="text-right whitespace-nowrap">{onDrill && <button type="button" className="text-accent hover:underline inline-flex items-center" onClick={() => onDrill(r)}>{nextLabel}<ChevronRight size={14} aria-hidden /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* celular: um cartão por item com os números principais */}
        <ul className="md:hidden space-y-3" aria-label={title}>
          {data.rows.map((r) => (
            <li key={r.key} className="hp-card p-3 space-y-2">
              <div className="flex items-start justify-between gap-2"><p className="font-medium break-words min-w-0">{r.name}</p>{r.status && <Badge tone={statusTone(r.status)}>{r.status}</Badge>}</div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                <div><dt className="text-xs text-muted-foreground">Investimento</dt><dd className="tabular">{money(r.spend_micros, cur, r.spend_state)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Leads</dt><dd>{leadsBtn(r, r.leads, "paid_lead")}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Conversas</dt><dd>{leadsBtn(r, r.conversations, "conversation")}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Agendamentos</dt><dd>{leadsBtn(r, r.scheduled, "scheduled")}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Contratos</dt><dd>{leadsBtn(r, r.contracts, "won")}</dd></div>
                <div><dt className="text-xs text-muted-foreground">CPL</dt><dd className="tabular">{r.cpl_micros === null ? "—" : fmtMoney(r.cpl_micros, cur)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Receita contratada</dt><dd className="tabular">{r.contracted_micros === null ? "—" : fmtMoney(r.contracted_micros, cur)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">ROAS contratado</dt><dd className="tabular">{r.roas_contracted === null ? "—" : `${fmtNum(r.roas_contracted, 2)}×`}</dd></div>
              </dl>
              {onDrill && <button type="button" className="text-accent text-sm inline-flex items-center" onClick={() => onDrill(r)}>{nextLabel}<ChevronRight size={14} aria-hidden /></button>}
            </li>
          ))}
        </ul>
        {notes && <ul className="text-xs text-muted-foreground mt-2 space-y-0.5 list-disc pl-4">{data.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </>)}
    </section>
  );
};

const Trilha = ({ scope, onClear }: { scope: Scope; onClear: (to: "account" | "campaign" | "adset" | "all") => void }) => {
  const parts = [scope.account && { k: "account" as const, t: `Conta: ${scope.account.name}` }, scope.campaign && { k: "campaign" as const, t: `Campanha: ${scope.campaign.name}` }, scope.adset && { k: "adset" as const, t: `Conjunto: ${scope.adset.name}` }].filter(Boolean) as { k: "account" | "campaign" | "adset"; t: string }[];
  if (!parts.length) return null;
  return (
    <nav aria-label="Caminho do drill-down" className="flex flex-wrap items-center gap-2 text-sm mb-3">
      <button type="button" className="text-accent hover:underline" onClick={() => onClear("all")}>Todas as contas</button>
      {parts.map((p) => (<span key={p.k} className="inline-flex items-center gap-2"><ChevronRight size={14} aria-hidden className="text-muted-foreground" /><button type="button" className="font-medium hover:underline" onClick={() => onClear(p.k)} title="Voltar a este nível">{p.t}</button></span>))}
    </nav>
  );
};

/** Aba de campanhas / conjuntos / anúncios / criativos com drill-down encadeado. */
const Hierarquia = ({ c, level, scope, setScope, go }: { c: TabCtx; level: "campaign" | "adset" | "ad" | "creative"; scope: Scope; setScope: (s: Scope) => void; go: (t: string) => void }) => {
  const clear = (to: "account" | "campaign" | "adset" | "all") => setScope(to === "all" ? {} : to === "account" ? { account: scope.account } : to === "campaign" ? { account: scope.account, campaign: scope.campaign } : { ...scope });
  return (
    <div className="space-y-6" data-testid={`biz-hier-${level}`}>
      <Trilha scope={scope} onClear={clear} />
      {level === "campaign" && !scope.account && (
        <Nivel level="account" parent={null} c={c} title="Contas de anúncios" notes={false} nextLabel="Campanhas" onDrill={(r) => r.id && setScope({ account: { id: r.id, name: r.name } })} />
      )}
      {level === "campaign" && <Nivel level="campaign" parent={scope.account?.id ?? null} c={c} title="Campanhas" nextLabel="Conjuntos" onDrill={(r) => { if (r.id) { setScope({ ...scope, campaign: { id: r.id, name: r.name }, adset: undefined }); go("conjuntos"); } }} />}
      {level === "adset" && <Nivel level="adset" parent={scope.campaign?.id ?? null} c={c} title="Conjuntos de anúncios" nextLabel="Anúncios" onDrill={(r) => { if (r.id) { setScope({ ...scope, adset: { id: r.id, name: r.name } }); go("anuncios"); } }} />}
      {level === "ad" && <Nivel level="ad" parent={scope.adset?.id ?? null} c={c} title="Anúncios" />}
      {level === "creative" && (<>
        <aside className="hp-card p-3 text-sm flex gap-2 items-start" aria-label="Limitação dos criativos"><ImageIcon size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-muted-foreground"><b className="text-foreground">Criativos:</b> a importação atual traz nome e referência do criativo. <b>Miniatura, vídeo/imagem, texto, título e botão ainda não são sincronizados</b> — por isso não são exibidos (nada é inventado). Anúncios que usam o mesmo criativo são consolidados e a verba entra uma única vez.</p></aside>
        <Nivel level="creative" parent={null} c={c} title="Criativos" />
      </>)}
    </div>
  );
};
export default Hierarquia;
