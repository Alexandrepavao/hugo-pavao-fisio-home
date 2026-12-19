import { useMemo, useState } from "react";
import { ExternalLink, Image as ImageIcon, LayoutGrid, Scale, Table2, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge, State } from "@/lib/ui";
import { useCreativeDetail, useCreatives, type CreativeLink, type CreativeRow } from "./api";
import type { TabCtx } from "./Contexto";
import { DELIVERY_LABEL, MEDIA_LABEL, mediaState } from "./creativeState";
import { fmtDate, fmtMoney, fmtNum } from "./fmt";

const FORMAT_LABEL: Record<string, string> = { image: "Imagem", video: "Vídeo", carousel: "Carrossel", dynamic: "Dinâmico", post: "Publicação", unknown: "Formato não informado" };
const SORTS: [string, string, (r: CreativeRow) => number][] = [
  ["spend", "Investimento", (r) => r.spend_micros ?? -1], ["leads", "Leads", (r) => r.leads], ["contracts", "Contratos", (r) => r.contracts], ["roas", "ROAS recebido", (r) => r.roas_received ?? -1], ["ctr", "CTR", (r) => r.ctr ?? -1],
];
const statusTone = (s: string | null) => (s && /active|ativ/i.test(s) ? "success" : s && /issue|delet/i.test(s) ? "warning" : "neutral") as "success" | "warning" | "neutral";
const humanize = (s: string | null) => (s ? s.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : null);
const pct = (v: number | null) => (v === null ? "—" : `${fmtNum(v * 100, 2)}%`);
const money = (v: number | null | undefined, cur: string) => (v === null || v === undefined ? "—" : fmtMoney(v, cur));
const x2 = (v: number | null) => (v === null ? "—" : `${fmtNum(v, 2)}×`);

/** Miniatura da Meta; o endereço é assinado e temporário (pode expirar), então há um quadro de reserva que diz POR QUE não há imagem. */
const Thumb = ({ r, size = "card" }: { r: CreativeRow; size?: "card" | "row" | "large" }) => {
  const [broken, setBroken] = useState(false); const url = r.meta?.thumbnail_url ?? r.meta?.image_url ?? null; const st = mediaState(r);
  const box = size === "row" ? "h-10 w-10" : size === "large" ? "h-56 w-full" : "h-36 w-full";
  if (st !== "imagem" || !url || broken) {
    const why = broken ? MEDIA_LABEL.expirada : st === "sem_midia" && r.meta?.format === "video" ? "Vídeo sem miniatura" : MEDIA_LABEL[st === "imagem" ? "sem_midia" : st];
    return <div className={`${box} rounded-md bg-muted/40 border border-dashed flex flex-col items-center justify-center text-muted-foreground`} role="img" aria-label={why} data-testid="biz-thumb-fallback" data-media={broken ? "expirada" : st}><ImageIcon size={size === "row" ? 16 : 28} aria-hidden />{size !== "row" && <span className="text-xs mt-1">{why}</span>}</div>;
  }
  return <img src={url} alt={`Miniatura de ${r.name}`} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={`${box} rounded-md object-cover bg-muted/40`} data-testid="biz-thumb-img" />;
};

/** Selo de entrega: criativos pausados/inativos ficam visíveis (o status do criativo na Meta, sozinho, não diz se há anúncio rodando). */
const Entrega = ({ r }: { r: CreativeRow }) => (r.delivery && r.delivery.state !== "ativo" ? <Badge tone={r.delivery.state === "pausado" ? "warning" : "neutral"}><span data-testid="biz-delivery" data-state={r.delivery.state}>{DELIVERY_LABEL[r.delivery.state]}</span></Badge> : null);

const Metrics = ({ r, cur }: { r: CreativeRow; cur: string }) => (
  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
    <div><dt className="text-xs text-muted-foreground">Investimento</dt><dd className="tabular">{r.spend_micros === null ? <span className="text-muted-foreground text-xs">{r.spend_state === "nao_aplicavel_ao_filtro" ? "não se aplica" : "sem dados"}</span> : money(r.spend_micros, cur)}</dd></div>
    <div><dt className="text-xs text-muted-foreground">CTR</dt><dd className="tabular">{pct(r.ctr)}</dd></div>
    <div><dt className="text-xs text-muted-foreground">Leads</dt><dd className="tabular">{fmtNum(r.leads)}</dd></div>
    <div><dt className="text-xs text-muted-foreground">Contratos</dt><dd className="tabular">{fmtNum(r.contracts)}</dd></div>
    <div><dt className="text-xs text-muted-foreground">CAC</dt><dd className="tabular">{money(r.cac_micros, cur)}</dd></div>
    <div><dt className="text-xs text-muted-foreground">ROAS recebido</dt><dd className="tabular">{x2(r.roas_received)}</dd></div>
  </dl>
);

const Pend = ({ cols, rows, cur }: { cols: [string, (l: CreativeLink) => string][]; rows: CreativeLink[]; cur: string }) => (
  <div className="hp-card overflow-x-auto"><table className="hp-table text-sm"><thead><tr className="text-left"><th>Nome</th>{cols.map(([h]) => <th key={h} className="text-right">{h}</th>)}</tr></thead>
    <tbody>{rows.map((l) => (<tr key={l.id}><td className="min-w-[12rem]"><p className="font-medium">{l.name}</p><p className="text-xs text-muted-foreground">{l.ads} {l.ads === 1 ? "anúncio" : "anúncios"}{l.status ? ` · ${l.status}` : ""}</p></td>{cols.map(([h, f]) => <td key={h} className="text-right tabular whitespace-nowrap">{f(l)}</td>)}</tr>))}</tbody></table>
    <span className="sr-only">{cur}</span></div>
);

const Detalhe = ({ rowKey, c, onClose }: { rowKey: string | null; c: TabCtx; onClose: () => void }) => {
  const d = useCreativeDetail(rowKey, c.q); const data = d.data; const r = data?.creative; const cur = data?.currency ?? c.currency;
  const m = r?.meta ?? null;
  const missing: string[] = [];
  if (r) {
    if (!m) missing.push(r.meta_reason ?? "Os detalhes deste criativo não estão disponíveis.");
    else {
      if (!m.thumbnail_url && !m.image_url) missing.push("Imagem/miniatura: a Meta não devolveu uma para este criativo.");
      if (!m.body) missing.push("Texto principal: não informado pela Meta para este criativo.");
      if (!m.title) missing.push("Título: não informado pela Meta para este criativo.");
      if (!m.description) missing.push("Descrição: não informada pela Meta para este criativo.");
      if (!m.cta_type) missing.push("Botão de chamada (CTA): não informado pela Meta para este criativo.");
      if (m.format === "video" && !m.video_ref) missing.push("Vídeo: a Meta não informou a referência do vídeo.");
    }
    missing.push("Data de criação: a Meta não informa a data do criativo; usamos a do anúncio mais antigo que o utiliza.");
    missing.push("Plataforma e posição por criativo: a API da Meta só detalha por campanha, então não são exibidas aqui.");
  }
  return (
    <Sheet open={!!rowKey} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-3xl overflow-y-auto" data-testid="biz-creative-detail">
        <SheetHeader>
          <SheetTitle>{r?.name ?? "Criativo"}</SheetTitle>
          <SheetDescription>{r?.external_id ? `ID ${r.external_id}` : "Anúncios sem criativo informado"} · período e filtros da Central. Somente leitura; nada é alterado na Meta.</SheetDescription>
        </SheetHeader>
        <div className="mt-4 space-y-5">
          <State loading={d.isLoading} error={d.error} empty={!!data && !data.found} emptyText="Criativo não encontrado neste período." />
          {r && data && (<>
            <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
              <Thumb r={r} size="large" />
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap gap-2">{m && <Badge tone="info">{FORMAT_LABEL[m.format]}</Badge>}{(m?.status ?? r.status) && <Badge tone={statusTone(m?.status ?? r.status)}>{m?.status ?? r.status}</Badge>}<Entrega r={r} />{m?.cta_type && <Badge tone="neutral">Botão: {humanize(m.cta_type)}</Badge>}</div>
                {m?.title && <p className="font-semibold break-words">{m.title}</p>}
                {m?.body && <p className="text-sm whitespace-pre-line break-words">{m.body}</p>}
                {m?.description && <p className="text-sm text-muted-foreground break-words">{m.description}</p>}
                {m && Object.keys(m.variants ?? {}).length > 0 && <p className="text-xs text-muted-foreground">Criativo dinâmico: {Object.entries(m.variants).map(([k, v]) => `${v} ${({ bodies: "textos", titles: "títulos", descriptions: "descrições", images: "imagens", videos: "vídeos" } as Record<string, string>)[k] ?? k}`).join(" · ")}</p>}
                <p className="text-xs text-muted-foreground">{m?.ad_created_at ? `Primeiro anúncio criado em ${fmtDate(m.ad_created_at)}` : ""}{m?.fetched_at ? ` · detalhes importados em ${fmtDate(m.fetched_at)}` : ""}</p>
                {m?.instagram_permalink_url && <a className="text-sm text-accent hover:underline inline-flex items-center gap-1" href={m.instagram_permalink_url} target="_blank" rel="noopener noreferrer">Ver no Instagram <ExternalLink size={12} aria-hidden /></a>}
              </div>
            </div>
            <section aria-label="Resultados do criativo"><h4 className="font-semibold mb-2">Resultados no período</h4>
              <div className="hp-card p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                {([["Investimento", money(r.spend_micros, cur)], ["Impressões", fmtNum(r.impressions)], ["Alcance (soma dos dias)", fmtNum(r.reach_daily_sum)], ["CTR", pct(r.ctr)], ["CPC", money(r.cpc_micros, cur)], ["CPM", money(r.cpm_micros, cur)],
                  ["Leads", fmtNum(r.leads)], ["Conversas", fmtNum(r.conversations)], ["Agendamentos", fmtNum(r.scheduled)], ["Atendimentos", fmtNum(r.attended)], ["Contratos", fmtNum(r.contracts)], ["Receita contratada", money(r.contracted_micros, cur)],
                  ["Receita recebida", money(r.received_micros, cur)], ["CPL", money(r.cpl_micros, cur)], ["CAC", money(r.cac_micros, cur)], ["ROAS contratado / recebido", `${x2(r.roas_contracted)} / ${x2(r.roas_received)}`]] as [string, string][]).map(([k, v]) => (
                  <div key={k}><p className="text-xs text-muted-foreground">{k}</p><p className="tabular">{v}</p></div>))}
              </div>
            </section>
            {data.campaigns && data.campaigns.length > 0 && <section aria-label="Campanhas vinculadas"><h4 className="font-semibold mb-2">Campanhas vinculadas ({data.campaigns.length})</h4>
              <Pend cur={cur} rows={data.campaigns} cols={[["Investimento", (l) => money(l.spend_micros, cur)], ["Impressões", (l) => fmtNum(l.impressions)], ["CTR", (l) => pct(l.ctr)], ["CPC", (l) => money(l.cpc_micros, cur)], ["CPM", (l) => money(l.cpm_micros, cur)],
                ["Leads", (l) => fmtNum(l.leads)], ["Conversas", (l) => fmtNum(l.conversations)], ["Agend.", (l) => fmtNum(l.scheduled)], ["Compar.", (l) => fmtNum(l.attended)], ["Contratos", (l) => fmtNum(l.contracts)],
                ["Receita receb.", (l) => money(l.received_micros, cur)], ["CAC", (l) => money(l.cac_micros, cur)], ["ROAS rec.", (l) => x2(l.roas_received)]]} /></section>}
            {data.adsets && data.adsets.length > 0 && <section aria-label="Conjuntos vinculados"><h4 className="font-semibold mb-2">Conjuntos vinculados ({data.adsets.length})</h4>
              <Pend cur={cur} rows={data.adsets} cols={[["Investimento", (l) => money(l.spend_micros, cur)], ["Impressões", (l) => fmtNum(l.impressions)], ["CTR", (l) => pct(l.ctr)], ["Leads", (l) => fmtNum(l.leads)], ["Contratos", (l) => fmtNum(l.contracts)]]} /></section>}
            <section aria-label="Dados indisponíveis" className="hp-card p-3 text-sm"><h4 className="font-semibold mb-1">O que não está disponível e por quê</h4>
              <ul className="list-disc pl-5 space-y-0.5 text-muted-foreground">{missing.map((t) => <li key={t}>{t}</li>)}</ul></section>
            {data.notes && <ul className="text-xs text-muted-foreground space-y-1">{data.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          </>)}
        </div>
      </SheetContent>
    </Sheet>
  );
};

const COMPARE_ROWS: [string, (r: CreativeRow, cur: string) => string][] = [
  ["Formato", (r) => (r.meta ? FORMAT_LABEL[r.meta.format] : "—")], ["Entrega", (r) => (r.delivery ? DELIVERY_LABEL[r.delivery.state] : "—")], ["Mídia", (r) => MEDIA_LABEL[mediaState(r)]], ["Investimento", (r, c) => money(r.spend_micros, c)], ["Impressões", (r) => fmtNum(r.impressions)], ["CTR", (r) => pct(r.ctr)], ["CPC", (r, c) => money(r.cpc_micros, c)], ["CPM", (r, c) => money(r.cpm_micros, c)],
  ["Leads", (r) => fmtNum(r.leads)], ["Conversas", (r) => fmtNum(r.conversations)], ["Agendamentos", (r) => fmtNum(r.scheduled)], ["Atendimentos", (r) => fmtNum(r.attended)], ["Contratos", (r) => fmtNum(r.contracts)],
  ["Receita contratada", (r, c) => money(r.contracted_micros, c)], ["Receita recebida", (r, c) => money(r.received_micros, c)], ["CPL", (r, c) => money(r.cpl_micros, c)], ["CAC", (r, c) => money(r.cac_micros, c)], ["ROAS contratado", (r) => x2(r.roas_contracted)], ["ROAS recebido", (r) => x2(r.roas_received)],
];

/** Biblioteca de criativos: grade e tabela, detalhe, comparação. A verba de um criativo usado em várias campanhas é contada uma única vez. */
const Criativos = ({ c }: { c: TabCtx }) => {
  const d = useCreatives(c.q); const data = d.data; const cur = data?.currency ?? c.currency;
  const [view, setView] = useState<"grade" | "tabela">("grade"); const [sort, setSort] = useState("spend"); const [open, setOpen] = useState<string | null>(null);
  const [sel, setSel] = useState<string[]>([]); const [cmp, setCmp] = useState(false);
  const rows = useMemo(() => { const f = SORTS.find(([k]) => k === sort)?.[2] ?? SORTS[0][2]; return [...(data?.rows ?? [])].sort((a, b) => f(b) - f(a)); }, [data, sort]);
  const chosen = rows.filter((r) => sel.includes(r.key));
  const toggle = (k: string) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : s.length >= 4 ? s : [...s, k]));
  const cov = data?.meta_coverage;
  return (
    <div className="space-y-4" data-testid="biz-hier-creative">
      {data?.meta_access && (data.meta_access.state === "sem_permissao" || data.meta_access.state === "falha") && (
        <aside className="hp-card p-3 text-sm flex gap-2 items-start border-destructive/40" aria-label="Acesso da Meta aos criativos" data-testid="biz-meta-access" data-state={data.meta_access.state}><ImageIcon size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden />
          <p className="text-muted-foreground"><b className="text-foreground">{data.meta_access.state === "sem_permissao" ? "A Meta não permitiu ler os criativos." : "A última importação de criativos falhou."}</b>{" "}
            {data.meta_access.state === "sem_permissao" ? "A conexão não tem a permissão necessária para essa leitura (somente leitura, a mesma dos anúncios): imagens, textos e botões ficam indisponíveis. " : ""}
            {data.meta_access.at ? `Última tentativa em ${fmtDate(data.meta_access.at)}. ` : ""}Os números de investimento e resultado continuam válidos, porque vêm das métricas, não dos detalhes do criativo.{data.meta_access.message ? ` Motivo registrado: ${data.meta_access.message}` : ""}</p>
        </aside>
      )}
      {data && cov && (cov.with_details < cov.total) && (
        <aside className="hp-card p-3 text-sm flex gap-2 items-start" aria-label="Cobertura dos detalhes dos criativos"><ImageIcon size={16} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-muted-foreground"><b className="text-foreground">Detalhes de {cov.with_details} de {cov.total} criativos importados.</b>{" "}
            {cov.with_details === 0 && cov.with_reference > 0 ? "A importação de miniatura, texto, título e botão da Meta ainda não foi ativada ou ainda não rodou para esta conta; os números de desempenho abaixo já valem. " : ""}
            {cov.total - cov.with_reference > 0 ? `${cov.total - cov.with_reference} item(ns) vêm de anúncios que a Meta não ligou a nenhum criativo.` : ""}</p>
        </aside>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border overflow-hidden" role="group" aria-label="Modo de exibição">
          <button type="button" className={`px-3 py-1.5 text-sm inline-flex items-center gap-1.5 ${view === "grade" ? "bg-accent text-accent-foreground" : "hover:bg-muted/50"}`} aria-pressed={view === "grade"} onClick={() => setView("grade")}><LayoutGrid size={14} aria-hidden />Grade</button>
          <button type="button" className={`px-3 py-1.5 text-sm inline-flex items-center gap-1.5 ${view === "tabela" ? "bg-accent text-accent-foreground" : "hover:bg-muted/50"}`} aria-pressed={view === "tabela"} onClick={() => setView("tabela")}><Table2 size={14} aria-hidden />Tabela</button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="inline-flex items-center gap-2">Ordenar por<select className="rounded-md border bg-background px-2 py-1" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar criativos">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <button type="button" className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 hover:bg-muted/50 disabled:opacity-50" disabled={sel.length < 2} onClick={() => setCmp(true)}><Scale size={14} aria-hidden />Comparar ({sel.length}/4)</button>
          {sel.length > 0 && <button type="button" className="text-muted-foreground hover:underline inline-flex items-center gap-1" onClick={() => setSel([])}><X size={12} aria-hidden />Limpar seleção</button>}
        </div>
      </div>
      <State loading={d.isLoading} error={d.error} empty={!!data && data.rows.length === 0} emptyText="Nenhum anúncio importado ainda." />
      {data && rows.length > 0 && view === "grade" && (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Criativos" data-testid="biz-creative-grid">
          {rows.map((r) => (
            <li key={r.key} className="hp-card p-3 space-y-3 flex flex-col">
              <button type="button" className="text-left" onClick={() => setOpen(r.key)} aria-label={`Abrir criativo ${r.name}`}><Thumb r={r} /></button>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium break-words">{r.name}</p>
                <div className="flex flex-wrap gap-1.5">{r.meta && <Badge tone="info">{FORMAT_LABEL[r.meta.format]}</Badge>}{(r.meta?.status ?? r.status) && <Badge tone={statusTone(r.meta?.status ?? r.status)}>{r.meta?.status ?? r.status}</Badge>}<Entrega r={r} />
                  {Number(r.extra.ads) > 1 && <Badge tone="neutral">{String(r.extra.ads)} anúncios</Badge>}{Array.isArray(r.extra.campaigns) && r.extra.campaigns.length > 1 && <Badge tone="neutral">{r.extra.campaigns.length} campanhas</Badge>}</div>
                {r.meta?.title && <p className="text-sm text-muted-foreground line-clamp-2">{r.meta.title}</p>}
              </div>
              <Metrics r={r} cur={cur} />
              <div className="flex items-center justify-between gap-2 pt-1 border-t">
                <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={sel.includes(r.key)} onChange={() => toggle(r.key)} disabled={!sel.includes(r.key) && sel.length >= 4} aria-label={`Comparar ${r.name}`} />Comparar</label>
                <button type="button" className="text-accent hover:underline text-sm" onClick={() => setOpen(r.key)}>Abrir detalhes</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && rows.length > 0 && view === "tabela" && (
        <div className="hp-card overflow-x-auto" data-testid="biz-creative-table"><table className="hp-table text-sm">
          <thead><tr className="text-left"><th aria-label="Comparar" /><th>Criativo</th><th>Formato</th><th>Status</th>{["Investimento", "Impressões", "CTR", "CPC", "CPM", "Leads", "Conversas", "Agend.", "Compar.", "Contratos", "Receita receb.", "CAC", "ROAS rec."].map((h) => <th key={h} className="text-right">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <td><input type="checkbox" checked={sel.includes(r.key)} onChange={() => toggle(r.key)} disabled={!sel.includes(r.key) && sel.length >= 4} aria-label={`Comparar ${r.name}`} /></td>
              <td className="min-w-[16rem]"><div className="flex items-center gap-3"><Thumb r={r} size="row" /><div className="min-w-0"><button type="button" className="font-medium text-left hover:underline break-words" onClick={() => setOpen(r.key)}>{r.name}</button><p className="text-xs text-muted-foreground">{r.external_id ? `ID ${r.external_id}` : "sem criativo informado"} · {String(r.extra.ads)} anúncio(s)</p></div></div></td>
              <td>{r.meta ? FORMAT_LABEL[r.meta.format] : <span className="text-muted-foreground">—</span>}</td>
              <td>{(r.meta?.status ?? r.status) ? <Badge tone={statusTone(r.meta?.status ?? r.status)}>{r.meta?.status ?? r.status}</Badge> : <span className="text-muted-foreground">—</span>}<Entrega r={r} /></td>
              <td className="text-right tabular whitespace-nowrap">{money(r.spend_micros, cur)}</td><td className="text-right">{fmtNum(r.impressions)}</td><td className="text-right">{pct(r.ctr)}</td><td className="text-right whitespace-nowrap">{money(r.cpc_micros, cur)}</td><td className="text-right whitespace-nowrap">{money(r.cpm_micros, cur)}</td>
              <td className="text-right">{fmtNum(r.leads)}</td><td className="text-right">{fmtNum(r.conversations)}</td><td className="text-right">{fmtNum(r.scheduled)}</td><td className="text-right">{fmtNum(r.attended)}</td><td className="text-right">{fmtNum(r.contracts)}</td>
              <td className="text-right whitespace-nowrap">{money(r.received_micros, cur)}</td><td className="text-right whitespace-nowrap">{money(r.cac_micros, cur)}</td><td className="text-right">{x2(r.roas_received)}</td>
            </tr>))}</tbody></table></div>
      )}
      {data && <ul className="text-xs text-muted-foreground space-y-1" aria-label="Notas">{data.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <Detalhe rowKey={open} c={c} onClose={() => setOpen(null)} />
      <Sheet open={cmp} onOpenChange={setCmp}>
        <SheetContent side="right" className="w-full sm:max-w-4xl overflow-y-auto" data-testid="biz-creative-compare">
          <SheetHeader><SheetTitle>Comparar criativos</SheetTitle><SheetDescription>Mesmo período e filtros. Cada criativo tem a verba contada uma única vez, mesmo quando roda em mais de uma campanha.</SheetDescription></SheetHeader>
          <div className="mt-4 hp-card overflow-x-auto"><table className="hp-table text-sm">
            <thead><tr className="text-left"><th>Indicador</th>{chosen.map((r) => <th key={r.key} className="min-w-[10rem]"><div className="space-y-1"><Thumb r={r} size="row" /><p className="font-medium break-words">{r.name}</p></div></th>)}</tr></thead>
            <tbody>{COMPARE_ROWS.map(([k, f]) => <tr key={k}><td className="text-muted-foreground">{k}</td>{chosen.map((r) => <td key={r.key} className="tabular whitespace-nowrap">{f(r, cur)}</td>)}</tr>)}</tbody></table></div>
        </SheetContent>
      </Sheet>
    </div>
  );
};
export default Criativos;
