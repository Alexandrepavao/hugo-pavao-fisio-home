// Editor de um evento: página, formulário e CRM, links com QR code, contatos e métricas.
import { toCents } from "@/site/programs/checkout";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { supabase } from "@/lib/supabase";
import { PeriodFilter } from "@/lib/PeriodFilter";
import { presetRange, toExclusive, type RangePreset } from "@/lib/period";
import { Badge, btnGhost, btnPrimary, errText, inputCls, KpiGrid, Msg, PageHead, StatCard, State, Table, Tabs, Td, useMsg } from "@/lib/ui";
import { ALL_INTERESTS, CAPTURE_LABEL, MODE_DEFAULTS, type CaptureMode, type Interest } from "@/site/data";
import { EVENT_IMAGES } from "@/site/eventImages";
import { useStaff } from "@/pages/admin/crm/conversas/api";
import { publicUrl, STATUS, Submissions, type Campaign } from "./common";

type Save = (patch: Record<string, unknown>) => Promise<boolean>;

const Field = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => (
  <label className={`block text-sm ${wide ? "sm:col-span-2" : ""}`}><span className="block text-xs text-muted-foreground mb-1">{label}</span>{children}</label>
);

const PageTab = ({ c, save }: { c: Campaign; save: Save }) => {
  const [f, setF] = useState({
    name: c.name, slug: c.slug, capture_mode: c.capture_mode, starts_on: c.starts_on ?? "", ends_on: c.ends_on ?? "", location: c.location ?? "", channel: c.channel ?? "", partner_name: c.partner_name ?? "",
  });
  const [content, setContent] = useState<Record<string, string>>(c.content as Record<string, string>);
  const prices = c.content as { offer_regular_cents?: number; offer_discount_cents?: number };
  const show = (v?: number) => (v ? (v / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "");
  const [regular, setRegular] = useState(show(prices.offer_regular_cents));
  const [discount, setDiscount] = useState(show(prices.offer_discount_cents));
  const regularCents = toCents(regular), discountCents = discount.trim() ? toCents(discount) : 0;
  const priceOk = regularCents !== null && discountCents !== null && discountCents < regularCents;
  const total = priceOk ? regularCents - discountCents : null;
  /** Preço em centavos (números): o valor cobrado é sempre regular − desconto. Preço regular vazio tira o preço e o pagamento online. */
  const toSave = () => {
    const { checkout_cents: _a, offer_regular_cents: _b, offer_discount_cents: _c, ...rest } = content as Record<string, unknown>;
    return regular.trim() && priceOk ? { ...rest, offer_regular_cents: regularCents, offer_discount_cents: discountCents, checkout_cents: total } : rest;
  };
  const d = MODE_DEFAULTS[f.capture_mode];
  const landing = c.slug === "heart";   // /go/heart: tem condição do evento e as três frentes
  const products = useQuery({
    queryKey: ["products-offer"], enabled: landing,
    queryFn: async () => { const { data, error } = await supabase.from("products").select("id, name, sessions_count").eq("active", true).eq("kind", "package").order("name"); if (error) throw error; return data; },
  });
  const input = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label}><input className={inputCls} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} /></Field>
  );
  const copy = (k: string, label: string, placeholder = "", rows = 0) => (
    <Field label={label} wide>
      {rows
        ? <textarea className={inputCls} rows={rows} maxLength={1500} value={content[k] ?? ""} placeholder={placeholder} onChange={(e) => setContent({ ...content, [k]: e.target.value })} />
        : <input className={inputCls} maxLength={200} value={content[k] ?? ""} placeholder={placeholder} onChange={(e) => setContent({ ...content, [k]: e.target.value })} />}
    </Field>
  );
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save({ ...f, content: toSave() }); }} className="space-y-5">
      <fieldset className="hp-card p-4 grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Dados do evento</legend>
        {input("name", "Nome do evento", { required: true })}
        {input("slug", c.published_at ? "Endereço (não muda depois de publicado)" : "Endereço", { disabled: !!c.published_at, required: true })}
        <Field label="Finalidade da captação">
          <select className={inputCls} value={f.capture_mode} onChange={(e) => setF({ ...f, capture_mode: e.target.value as CaptureMode })}>{Object.entries(CAPTURE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        {input("location", "Local")}
        {input("starts_on", "Começa em", { type: "date" })}
        {input("ends_on", "Termina em", { type: "date" })}
        {input("partner_name", "Parceiro do evento")}
        {input("channel", "Canal principal (para relatórios)")}
      </fieldset>
      <fieldset className="hp-card p-4 grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Textos e imagem</legend>
        {copy("headline", "Título da abertura", d.headline, 2)}
        {copy("context", "Texto de apoio (contexto do evento)", "", 3)}
        {copy("cta_label", "Texto do botão", d.cta_label)}
        {copy("subtitle", "Título da seção das frentes", "Tudo o que a HP pode fazer por você")}
        {copy("performance_text", "Texto sobre a Performance neste evento", "", 3)}
        {copy("form_title", "Título do formulário", d.form_title)}
        {copy("confirmation_title", "Título da confirmação", d.confirmation_title)}
        {copy("confirmation_text", "Mensagem de confirmação", d.confirmation_text, 2)}
        <Field label="Foto">
          <select className={inputCls} value={content.image ?? "forca"} onChange={(e) => setContent({ ...content, image: e.target.value })}>{Object.entries(EVENT_IMAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        {copy("image_url", "Ou foto própria (endereço https)")}
      </fieldset>
      {landing && (
        <fieldset className="hp-card p-4 grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">Condição do evento e frentes</legend>
          <p className="sm:col-span-2 text-sm font-medium">Condição do evento</p>
          <p className="sm:col-span-2 text-xs text-muted-foreground">Sem desconto preenchido, a página não mostra oferta. O formulário não aplica nem reserva desconto: isso é feito na contratação.</p>
          {copy("offer_discount", "Desconto (ex.: R$ 100)")}
          {copy("offer_sessions", "Quantidade de sessões")}
          {copy("offer_audience", "Para quem é a condição", "Condição para quem veio pelo evento HEART")}
          <Field label="Produto do catálogo ligado à condição" wide>
            <select className={inputCls} value={content.offer_product_id ?? ""} onChange={(e) => setContent({ ...content, offer_product_id: e.target.value })}>
              <option value="">Ainda não definido</option>
              {products.data?.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sessions_count ? ` (${p.sessions_count} sessões)` : ""}</option>)}
            </select>
          </Field>
          {copy("offer_terms", "Condições completas (prazo, modalidades, forma de pagamento, acúmulo). Só o que já estiver definido.", "", 4)}
          <p className="sm:col-span-2 text-sm font-medium mt-2">Pagamento online (InfinitePay)</p>
          <p className="sm:col-span-2 text-xs text-muted-foreground">Com a InfiniteTag e o valor preenchidos, quem envia o formulário com interesse em Performance ou Care pode pagar na hora. Exige o "checkout integrado" ligado na conta da InfinitePay.</p>
          {copy("checkout_handle", "InfiniteTag (nome da conta, sem o $)")}
          <Field label="Preço regular do pacote (R$)">
            <input className={inputCls} inputMode="decimal" value={regular} placeholder="Ex.: 2.000,00. Vazio: sem preço nem pagamento online" onChange={(e) => setRegular(e.target.value)} aria-invalid={(!!regular.trim() && regularCents === null) || undefined} />
          </Field>
          <Field label="Desconto da parceria (R$)">
            <input className={inputCls} inputMode="decimal" value={discount} placeholder="Ex.: 100,00" onChange={(e) => setDiscount(e.target.value)} aria-invalid={(!!discount.trim() && !priceOk) || undefined} />
          </Field>
          <p className="sm:col-span-2 text-sm" role="status">
            {!regular.trim() ? "Sem preço: a página mostra o pacote sem valores e não oferece pagamento online."
              : priceOk ? <>Valor cobrado no pagamento: <strong>R$ {(total! / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</strong> (preço regular menos o desconto).</>
              : <span className="text-destructive">Confira os valores: o desconto precisa ser menor que o preço regular.</span>}
          </p>
          <p className="sm:col-span-2 text-sm font-medium mt-2">Textos e destinos das frentes</p>
          {copy("care_text", "Texto da HP Care", "", 2)}
          {copy("care_url", "Destino da HP Care (vazio = página da marca)")}
          {copy("academy_text", "Texto da HP Academy", "", 2)}
          {copy("performance_url", "Destino da HP Performance (vazio = página da marca)")}
          {copy("academy_url", "Destino da HP Academy (vazio = página da marca)")}
        </fieldset>
      )}
      <button type="submit" className={btnPrimary}>Salvar</button>
    </form>
  );
};

const FormTab = ({ c, save }: { c: Campaign; save: Save }) => {
  const staff = useStaff().data ?? [];
  const [s, setS] = useState({
    interests: (c.settings.interests ?? []) as Interest[], require_email: !!c.settings.require_email, ask_city: c.settings.ask_city !== false,
    whatsapp_phone: c.settings.whatsapp_phone ?? "", whatsapp_message: c.settings.whatsapp_message ?? "", tags: (c.settings.tags ?? []).join(", "), owner_user_id: c.settings.owner_user_id ?? "",
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void save({
      settings: {
        interests: s.interests, require_email: s.require_email, ask_city: s.ask_city,
        ...(s.whatsapp_phone && { whatsapp_phone: s.whatsapp_phone.replace(/\D/g, "") }), ...(s.whatsapp_message && { whatsapp_message: s.whatsapp_message }),
        ...(s.owner_user_id && { owner_user_id: s.owner_user_id }), tags: s.tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 5),
      },
    });
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset className="hp-card p-4">
        <legend className="sr-only">Formulário</legend>
        <p className="text-sm font-medium mb-2">Interesses oferecidos</p>
        <div className="grid gap-1 sm:grid-cols-2">
          {ALL_INTERESTS.map((i) => (
            <label key={i.id} className="flex items-center gap-2 text-sm py-1">
              <input type="checkbox" checked={s.interests.includes(i.id)} onChange={(e) => setS({ ...s, interests: e.target.checked ? [...s.interests, i.id] : s.interests.filter((x) => x !== i.id) })} />
              {i.label} <span className="text-muted-foreground">({i.brand})</span>
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm mt-4"><input type="checkbox" checked={s.ask_city} onChange={(e) => setS({ ...s, ask_city: e.target.checked })} />Pedir cidade e UF (sempre pedidas quando o interesse é atendimento domiciliar)</label>
        <label className="flex items-center gap-2 text-sm mt-2"><input type="checkbox" checked={s.require_email} onChange={(e) => setS({ ...s, require_email: e.target.checked })} />E-mail obrigatório (já é para Academy e parceria)</label>
      </fieldset>
      <fieldset className="hp-card p-4 grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Encaminhamento no CRM</legend>
        <Field label="Responsável pelos contatos">
          <select className={inputCls} value={s.owner_user_id} onChange={(e) => setS({ ...s, owner_user_id: e.target.value })}>
            <option value="">Distribuição automática</option>
            {staff.map((u) => <option key={u.user_id} value={u.user_id}>{u.name}</option>)}
          </select>
        </Field>
        <Field label="Etiquetas extras (até 5, separadas por vírgula)"><input className={inputCls} value={s.tags} onChange={(e) => setS({ ...s, tags: e.target.value })} /></Field>
        <Field label="WhatsApp da confirmação (só números, com 55)"><input className={inputCls} inputMode="numeric" value={s.whatsapp_phone} placeholder="5511900000000" onChange={(e) => setS({ ...s, whatsapp_phone: e.target.value })} /></Field>
        <Field label="Mensagem pronta (sem dados sensíveis)"><input className={inputCls} maxLength={200} value={s.whatsapp_message} onChange={(e) => setS({ ...s, whatsapp_message: e.target.value })} /></Field>
        <p className="sm:col-span-2 text-xs text-muted-foreground">Etiquetas automáticas: origem:evento, evento:{c.slug} e interesse:… . Cada frente escolhida abre uma oportunidade no funil correspondente. Ninguém vira paciente, parceiro ou aluno só por preencher o formulário. E-mail de confirmação automático ainda não está ligado.</p>
      </fieldset>
      <button type="submit" className={btnPrimary}>Salvar</button>
    </form>
  );
};

interface LinkRow { id: string; code: string; label: string; kind: string; active: boolean }
const KINDS: Record<string, string> = { banner: "Banner", presentation: "Apresentação", reception: "Recepção", print: "Impresso", team: "Equipe", other: "Outro" };

const QrCard = ({ title, url, file, children }: { title: string; url: string; file: string; children?: React.ReactNode }) => {
  const [src, setSrc] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { void QRCode.toDataURL(url, { width: 720, margin: 2, errorCorrectionLevel: "M" }).then(setSrc); }, [url]);
  return (
    <li className="hp-card p-4 flex gap-4 items-start">
      {src && <img src={src} alt={`QR code: ${title}`} className="h-28 w-28 shrink-0" />}
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {children}
        <p className="text-xs text-muted-foreground break-all mt-1">{url}</p>
        <div className="flex flex-wrap gap-2 mt-2">
          <button type="button" className={`${btnGhost} hp-btn-sm`} onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true))}>{copied ? "Copiado" : "Copiar link"}</button>
          {src && <a className={`${btnGhost} hp-btn-sm`} href={src} download={`${file}.png`}>Baixar QR</a>}
        </div>
      </div>
    </li>
  );
};

interface GoRow { id: string; code: string; label: string; destination: string; active: boolean; link_code: string | null; site_go_hits: { hits: number }[] }

/** Endereços permanentes /go/<código>: o que está impresso não muda; o destino pode ser trocado aqui. */
const GoLinks = ({ c }: { c: Campaign }) => {
  const qc = useQueryClient();
  const [msg, m] = useMsg();
  const [edit, setEdit] = useState<Record<string, string>>({});
  const list = useQuery({
    queryKey: ["site-go", c.id],
    queryFn: async () => { const { data, error } = await supabase.from("site_go_links").select("id, code, label, destination, active, link_code, site_go_hits(hits)").eq("campaign_id", c.id).order("created_at"); if (error) throw error; return data as unknown as GoRow[]; },
  });
  const save = async (p: Record<string, unknown>, ok: string) => {
    const { error } = await supabase.rpc("site_go_save", { p });
    if (error) return m.err(error.code === "23505" ? "Esse endereço /go já existe." : error.code === "42501" ? "Só gestor ou administrativo altera o destino de um QR impresso." : errText(error));
    m.ok(ok); setEdit({}); void qc.invalidateQueries({ queryKey: ["site-go", c.id] });
  };
  if (c.slug === "heart") return (
    <section className="mb-6" aria-labelledby="go-titulo">
      <h2 id="go-titulo" className="font-medium mb-1">QR impresso no banner</h2>
      <p className="text-sm text-muted-foreground mb-3">O endereço <b>/go/heart</b> abre a própria página deste evento, sem redirecionamento. Ele não pode ser apontado para outro lugar.</p>
      <ul className="grid gap-3 lg:grid-cols-2"><QrCard title="Banner HEART" url="https://hpfisioterapia.com.br/go/heart" file="qr-go-heart" /></ul>
    </section>
  );
  return (
    <section className="mb-6" aria-labelledby="go-titulo">
      <h2 id="go-titulo" className="font-medium mb-1">Endereço permanente para material impresso</h2>
      <p className="text-sm text-muted-foreground mb-3">Imprima o QR do endereço <b>/go</b>: dá para trocar o destino depois sem reimprimir. Confira o destino num celular antes de distribuir.</p>
      <Msg m={msg} />
      <State loading={list.isLoading} error={list.error} />
      {list.data && !list.data.length && <button type="button" className={btnGhost} onClick={() => save({
        code: c.slug.slice(0, 30), label: "QR principal", campaign_id: c.id, destination: `/eventos/${c.slug}`, link_code: "qr-principal",
        utm_source: c.slug.slice(0, 60), utm_medium: "qr", utm_campaign: `${c.slug}_evento`.replace(/-/g, "_").slice(0, 60), utm_content: "qr_principal",
      }, "Endereço criado. Crie também o ponto “qr-principal” abaixo para ele aparecer nas métricas por ponto.")}>Criar endereço /go/{c.slug}</button>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {list.data?.map((g) => (
          <QrCard key={g.id} title={g.label} url={`https://hpfisioterapia.com.br/go/${g.code}`} file={`qr-go-${g.code}`}>
            <p className="text-xs text-muted-foreground">{g.site_go_hits.reduce((n, h) => n + Number(h.hits), 0)} acessos ao endereço (não são pessoas nem leads) · {g.active ? "ativo" : "desativado"}</p>
            <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void save({ id: g.id, destination: edit[g.id] ?? g.destination }, "Destino atualizado."); }}>
              <input className={`${inputCls} min-w-0 flex-1`} aria-label={`Destino de /go/${g.code}`} value={edit[g.id] ?? g.destination} onChange={(e) => setEdit({ ...edit, [g.id]: e.target.value })} />
              <button type="submit" className={`${btnGhost} hp-btn-sm`}>Salvar destino</button>
              <button type="button" className={`${btnGhost} hp-btn-sm`} onClick={() => save({ id: g.id, active: !g.active }, g.active ? "Desativado: o endereço leva à página inicial." : "Reativado.")}>{g.active ? "Desativar" : "Reativar"}</button>
            </form>
          </QrCard>
        ))}
      </ul>
    </section>
  );
};

const LinksTab = ({ c }: { c: Campaign }) => {
  const qc = useQueryClient();
  const [msg, m] = useMsg();
  const [f, setF] = useState({ label: "", code: "", kind: "banner" });
  const list = useQuery({
    queryKey: ["site-links", c.id],
    queryFn: async () => { const { data, error } = await supabase.from("site_campaign_links").select("id, code, label, kind, active").eq("campaign_id", c.id).order("created_at"); if (error) throw error; return data as LinkRow[]; },
  });
  const done = () => qc.invalidateQueries({ queryKey: ["site-links", c.id] });
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.rpc("site_link_save", { p: { campaign_id: c.id, code: f.code, label: f.label, kind: f.kind, utm_source: f.code, utm_medium: "qr" } });
    if (error) return m.err(error.code === "23505" ? "Já existe um link com esse código neste evento." : /code/.test(error.message) ? "Código: use de 2 a 30 letras minúsculas, números e hífens." : errText(error));
    m.ok("Link criado."); setF({ label: "", code: "", kind: f.kind }); void done();
  };
  const toggle = async (l: LinkRow) => { const { error } = await supabase.rpc("site_link_save", { p: { id: l.id, active: !l.active } }); if (error) m.err(errText(error)); void done(); };
  return (
    <div>
      <p className="text-sm text-muted-foreground mb-3">Crie um link por ponto (banner, apresentação, recepção) para saber de onde cada pessoa veio. O QR code aponta para <b>{window.location.origin}</b>: gere o material impresso a partir do endereço definitivo.</p>
      {c.status !== "published" && <p role="status" className="text-sm mb-3"><Badge tone="warning">Rascunho</Badge> Os links só abrem para o público depois de publicar.</p>}
      <Msg m={msg} />
      <form onSubmit={add} className="hp-card p-4 mb-4 grid gap-3 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
        <Field label="Nome do ponto"><input className={inputCls} required maxLength={80} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        <Field label="Código no link"><input className={inputCls} required pattern="[a-z0-9\-]{2,30}" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toLowerCase() })} /></Field>
        <Field label="Tipo"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <button type="submit" className={btnPrimary}>Criar link</button>
      </form>
      <State loading={list.isLoading} error={list.error} />
      <ul className="grid gap-3 lg:grid-cols-2">
        <QrCard title="Link geral do evento" url={publicUrl(c.slug)} file={`qr-${c.slug}`} />
        {list.data?.map((l) => (
          <QrCard key={l.id} title={l.label} url={publicUrl(c.slug, l.code)} file={`qr-${c.slug}-${l.code}`}>
            <p className="text-xs text-muted-foreground">{KINDS[l.kind]} · {l.active ? "ativo" : "desativado (não identifica mais o ponto)"} · <button type="button" className="underline" onClick={() => toggle(l)}>{l.active ? "Desativar" : "Reativar"}</button></p>
          </QrCard>
        ))}
      </ul>
    </div>
  );
};

interface Metrics {
  window_days: number; visits: number; cta_clicks: number; form_starts: number; leads_captured?: number; checkouts_started?: number; payments_confirmed?: number; paid_cents?: number | null; submissions: number; new_contacts: number; returning_contacts: number; pending_crm: number;
  opportunities: number; opportunities_new: number; appointments: number; sales: number; sales_cents: number | null;
  by_interest: { interest: string; label: string; submissions: number }[]; by_link: { code: string | null; label: string; visits: number; submissions: number }[];
}

const MetricsTab = ({ c }: { c: Campaign }) => {
  const [preset, setPreset] = useState<RangePreset>("ano"); const [custom, setCustom] = useState(presetRange("ano"));
  const { from, to } = preset === "personalizado" ? custom : presetRange(preset);
  const q = useQuery({
    queryKey: ["site-metrics", c.id, from, to],
    queryFn: async () => { const { data, error } = await supabase.rpc("site_campaign_metrics", { p_campaign: c.id, p_from: new Date(`${from}T00:00:00`).toISOString(), p_to: toExclusive(to) }); if (error) throw error; return data as Metrics; },
  });
  const m = q.data;
  const money = (v: number) => (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return (
    <div>
      <PeriodFilter preset={preset} from={custom.from} to={custom.to} defaultPreset="ano"
        onPreset={(p) => { setPreset(p); if (p !== "personalizado") setCustom(presetRange(p)); }}
        onFrom={(v) => setCustom((x) => ({ ...x, from: v }))} onTo={(v) => setCustom((x) => ({ ...x, to: v }))}
        onClear={() => { setPreset("ano"); setCustom(presetRange("ano")); }} />
      <State loading={q.isLoading} error={q.error} />
      {m && <>
        <KpiGrid>
          <StatCard label="Visitas à landing" value={m.visits} basis="Navegadores que abriram a página. Quem recusou cookies não é contado." />
          <StatCard label="Cliques no botão" value={m.cta_clicks} basis="Navegadores que tocaram no botão principal." />
          <StatCard label="Formulários iniciados" value={m.form_starts} basis="Navegadores que começaram a preencher." />
          <StatCard label="Contatos enviados" value={m.submissions} basis="Envios distintos; repetir o mesmo envio não conta duas vezes." caveat={m.pending_crm ? `${m.pending_crm} ainda fora do CRM` : undefined} />
          {m.checkouts_started !== undefined && <>
            <StatCard label="Checkouts iniciados" value={m.checkouts_started} basis="Pessoas que pediram o pagamento. Iniciar não é pagar." />
            <StatCard label="Pagamentos confirmados" value={m.payments_confirmed ?? 0} basis={`Só depois da confirmação da InfinitePay${m.paid_cents ? ` · ${money(m.paid_cents)}` : ""}.`} />
          </>}
          <StatCard label="Pessoas novas" value={m.new_contacts} basis="Contatos que não existiam na base." />
          <StatCard label="Já estavam na base" value={m.returning_contacts} basis="Pessoas já cadastradas que voltaram por este evento." />
          <StatCard label="Oportunidades" value={m.opportunities} basis={`Oportunidades ligadas aos envios; ${m.opportunities_new} abertas por este evento.`} />
          <StatCard label="Agendamentos" value={m.appointments} basis={`Criados até ${m.window_days} dias depois do envio, sem os cancelados.`} />
          <StatCard label="Vendas atribuídas" value={m.sales_cents === null ? "sem vendas" : money(m.sales_cents)} unavailable={m.sales_cents === null}
            basis={`Venda confirmada até ${m.window_days} dias depois do envio, quando este foi o último contato pelo site antes dela. É uma regra de atribuição, não prova de causa.`} />
        </KpiGrid>
        <p className="text-xs text-muted-foreground my-3">Os números contam só o que esta landing mediu: visitas à página inicial do site não entram no evento, e navegadores sem JavaScript ou com cookies recusados ficam de fora das visitas (os envios contam sempre).</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <div><p className="text-sm font-medium mb-2">Por interesse</p>
            {m.by_interest.length ? <Table head={["Interesse", "Contatos"]} right={[1]}>{m.by_interest.map((i) => <tr key={i.interest}><Td>{i.label}</Td><Td num>{i.submissions}</Td></tr>)}</Table> : <State empty emptyText="Sem contatos no período." />}
          </div>
          <div><p className="text-sm font-medium mb-2">Por ponto</p>
            <Table head={["Ponto", "Visitas", "Contatos"]} right={[1, 2]}>{m.by_link.map((l) => <tr key={l.code ?? "-"}><Td>{l.label}</Td><Td num>{l.visits}</Td><Td num>{l.submissions}</Td></tr>)}</Table>
          </div>
        </div>
      </>}
    </div>
  );
};

const EventEditor = () => {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const [tab, setTab] = useState("pagina");
  const [msg, m] = useMsg();
  const q = useQuery({
    queryKey: ["site-campaign", id],
    queryFn: async () => { const { data, error } = await supabase.from("site_campaigns").select("*").eq("id", id).single(); if (error) throw error; return data as unknown as Campaign; },
  });
  const c = q.data;
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["site-campaign", id] }); void qc.invalidateQueries({ queryKey: ["site-campaigns"] }); void qc.invalidateQueries({ queryKey: ["site-event"] }); };
  const save: Save = async (patch) => {
    const { error } = await supabase.rpc("site_campaign_save", { p: { id, ...patch } });
    if (error) { m.err(error.code === "23505" ? "Já existe um evento com esse endereço." : errText(error)); return false; }
    m.ok("Salvo."); refresh(); return true;
  };
  const setStatus = async (status: Campaign["status"]) => {
    const { error } = await supabase.rpc("site_campaign_set_status", { p_id: id, p_status: status });
    if (error) return m.err(errText(error));
    m.ok(status === "published" ? "Publicado: o endereço e o formulário estão abertos." : status === "closed" ? "Encerrado: o formulário não aceita mais envios." : "Voltou a rascunho."); refresh();
  };

  return (
    <div>
      <PageHead eyebrow="Eventos e site" title={c?.name ?? "Evento"} hint={c ? `/eventos/${c.slug} · ${CAPTURE_LABEL[c.capture_mode]}` : undefined}
        actions={c ? <>
          <Badge tone={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge>
          <a className={btnGhost} href={publicUrl(c.slug)} target="_blank" rel="noopener noreferrer">{c.status === "published" ? "Abrir página" : "Pré-visualizar"}</a>
          {c.status !== "published" && <button type="button" className={btnPrimary} onClick={() => setStatus("published")}>Publicar</button>}
          {c.status === "published" && <><button type="button" className={btnGhost} onClick={() => setStatus("draft")}>Despublicar</button><button type="button" className={btnGhost} onClick={() => setStatus("closed")}>Encerrar</button></>}
        </> : undefined} />
      <Link to="/admin/eventos" className="text-sm text-accent hover:underline">← Todos os eventos</Link>
      <State loading={q.isLoading} error={q.error} />
      <Msg m={msg} />
      {c && <>
        <Tabs value={tab} onChange={(v) => { setTab(v); m.clear(); }} tabs={[["pagina", "Página"], ["formulario", "Formulário e CRM"], ["links", "Links e QR"], ["contatos", "Contatos"], ["metricas", "Métricas"]]} />
        {tab === "pagina" && <PageTab key={c.slug} c={c} save={save} />}
        {tab === "formulario" && <FormTab c={c} save={save} />}
        {tab === "links" && <><GoLinks c={c} /><LinksTab c={c} /></>}
        {tab === "contatos" && <Submissions campaignId={c.id} />}
        {tab === "metricas" && <MetricsTab c={c} />}
      </>}
    </div>
  );
};

export default EventEditor;
