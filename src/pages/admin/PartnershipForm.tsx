import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import {
  COLUMNS, emptyValues, imageProblem, imageUrl, numberFields, proposalUrl, slugify, toData, uploadImage, valuesFrom,
  type FormValues, type Proposal,
} from "@/features/parcerias/proposals";
import { PageHead } from "@/lib/ui";

const field = "w-full border border-input bg-card px-3 py-2 text-[15px] focus:outline-none focus:ring-2 focus:ring-ring";
const IMAGES = [
  { key: "logo_path", label: "Logo da empresa", hint: "De preferência PNG com fundo transparente, em versão clara (a capa é escura)." },
  { key: "facade_path", label: "Foto ou projeto da fachada", hint: "Opcional. Mostra o bloco “Projeto de implantação”." },
  { key: "interior_path", label: "Foto ou projeto do interior", hint: "Opcional." },
] as const;
type ImageKey = (typeof IMAGES)[number]["key"];
type Images = Record<ImageKey, string | null>;

const Section = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
  <fieldset className="border-t border-border pt-5 grid gap-4 sm:grid-cols-2">
    <legend className="sr-only">{title}</legend>
    <div className="sm:col-span-2"><h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">{title}</h2>{hint && <p className="text-sm text-muted-foreground mt-1">{hint}</p>}</div>
    {children}
  </fieldset>
);

const PartnershipForm = () => {
  const { id } = useParams();
  const nav = useNavigate();
  const [current, setCurrent] = useState<Proposal | null>(null);
  const [values, setValues] = useState<FormValues>(emptyValues);
  const [images, setImages] = useState<Images>({ logo_path: null, facade_path: null, interior_path: null });
  const [files, setFiles] = useState<Partial<Record<ImageKey, File>>>({});
  const [state, setState] = useState<"loading" | "ok" | "error">(id ? "loading" : "ok");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const linkBox = useRef<HTMLDivElement>(null);
  // o link fica no topo: depois de salvar, a tela vai até ele
  useEffect(() => { if (done) linkBox.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [done]);

  const fill = (p: Proposal) => { setCurrent(p); setValues(valuesFrom(p)); setImages({ logo_path: p.logo_path, facade_path: p.facade_path, interior_path: p.interior_path }); setFiles({}); setState("ok"); };

  useEffect(() => {
    // depois de gerar, o endereço passa a ser o da proposta já carregada
    if (!id || current?.id === id) return;
    setState("loading");
    supabase.from("partner_proposals").select(COLUMNS).eq("id", id).maybeSingle().then(({ data, error }) => (error || !data ? setState("error") : fill(data as Proposal)));
  }, [id, current?.id]);

  const slug = current?.slug ?? slugify(values.name);
  const set = (patch: Partial<FormValues>) => { setValues((v) => ({ ...v, ...patch })); setDone(null); };

  const pick = (key: ImageKey, file?: File) => {
    if (!file) return;
    const problem = imageProblem(file);
    if (problem) return setErr(problem);
    setErr(null); setDone(null); setFiles((f) => ({ ...f, [key]: file }));
  };

  const save = async (published: boolean) => {
    setErr(null); setDone(null); setCopied(false);
    const out = toData(values);
    if ("error" in out) return setErr(out.error);
    if (slug.length < 2) return setErr("O nome precisa ter ao menos duas letras ou números.");
    setBusy(true);
    try {
      const paths: Images = { ...images };
      for (const { key } of IMAGES) { const file = files[key]; if (file) paths[key] = await uploadImage(file); }
      const { data, error } = await supabase.rpc("partner_proposal_save", {
        p_id: current?.id ?? null, p_name: values.name.trim(), p_slug: slug, p_data: out.data,
        p_logo: paths.logo_path, p_facade: paths.facade_path, p_interior: paths.interior_path, p_published: published,
      });
      if (error) return setErr(error.code === "23505" ? "Já existe uma parceria com este nome. Abra a que existe ou mude o nome." : error.code === "42501" ? "Seu acesso não permite criar parcerias." : "Não foi possível salvar. Confira os campos.");
      const saved = await supabase.from("partner_proposals").select(COLUMNS).eq("id", data as string).single();
      if (saved.error) return setErr("Salvou, mas não foi possível recarregar. Abra a lista de páginas.");
      fill(saved.data as Proposal);
      setDone(published ? (current ? "Alterações publicadas." : "Página gerada.") : "Página desativada.");
      if (!current) nav(`/admin/paginas/parcerias/${data as string}`, { replace: true });
    } catch {
      setErr("Falha no envio da imagem. Tente novamente.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => { e.preventDefault(); void save(true); };
  const copy = async () => { try { await navigator.clipboard.writeText(proposalUrl(slug)); setCopied(true); } catch { setErr("Selecione o endereço e copie."); } };

  if (state === "loading") return <p role="status" className="text-muted-foreground">Carregando…</p>;
  if (state === "error") return <p role="alert" className="text-destructive">Parceria não encontrada ou sem permissão. <Link to="/admin/paginas" className="underline">Voltar</Link></p>;

  return (
    <div className="max-w-4xl">
      <PageHead eyebrow="HP Pages" title={current ? current.name : "Nova parceria"} hint="Cópia da apresentação de parceria com os dados desta empresa. O que ficar em branco usa o padrão da HP."
        actions={<Link to="/admin/paginas" className="hp-btn">Voltar às páginas</Link>} />

      {current && (
        <div ref={linkBox} className="hp-card p-4 mb-6 flex flex-wrap items-center gap-3" data-testid="proposal-link">
          {done && <p role="status" className="w-full text-sm font-semibold text-foreground">{done}</p>}
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{current.published ? "Página no ar" : "Página desativada"}</p>
            <p className="text-[15px] break-all">{proposalUrl(current.slug)}</p>
          </div>
          {current.published && <><button type="button" className="hp-btn" onClick={() => void copy()}>{copied ? "Copiado" : "Copiar link"}</button><a className="hp-btn" href={proposalUrl(current.slug)} target="_blank" rel="noreferrer">Abrir</a></>}
          <button type="button" className="hp-btn" disabled={busy} onClick={() => void save(!current.published)}>{current.published ? "Desativar" : "Reativar"}</button>
        </div>
      )}

      <form onSubmit={submit} className="grid gap-7" noValidate>
        <Section title="Empresa">
          <div><label htmlFor="pf-name" className="block text-sm mb-1">Nome da empresa</label><input id="pf-name" className={field} value={values.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
            <p className="text-xs text-muted-foreground mt-1 break-all">{slug ? `Endereço: /performance/parcerias/${slug}` : "O endereço é criado a partir do nome."}</p></div>
          <div><label htmlFor="pf-loc" className="block text-sm mb-1">Local da unidade</label><input id="pf-loc" className={field} value={values.location} maxLength={200} onChange={(e) => set({ location: e.target.value })} /></div>
        </Section>

        <Section title="Imagens" hint="Envie só material que a empresa autorizou. As imagens ficam visíveis para quem tiver o link.">
          {IMAGES.map(({ key, label, hint }) => (
            <div key={key}>
              <label htmlFor={`pf-${key}`} className="block text-sm mb-1">{label}</label>
              <input id={`pf-${key}`} type="file" accept="image/png,image/jpeg,image/webp" className={field} onChange={(e) => pick(key, e.target.files?.[0])} />
              <p className="text-xs text-muted-foreground mt-1">{files[key] ? `${files[key]!.name} será enviada ao salvar.` : hint}</p>
              {!files[key] && images[key] && (
                <div className="mt-2 flex items-center gap-3">
                  <img src={imageUrl(images[key]!)} alt={label} className="h-16 w-auto max-w-[180px] object-contain bg-slate-800 p-1" />
                  <button type="button" className="text-sm underline" onClick={() => { setImages((i) => ({ ...i, [key]: null })); setDone(null); }}>Remover</button>
                </div>
              )}
            </div>
          ))}
        </Section>

        <Section title="Números e condições" hint="Deixe em branco o que ainda não foi combinado.">
          {numberFields.map((f) => (
            <div key={f.key}><label htmlFor={`pf-${f.key}`} className="block text-sm mb-1">{f.label}</label>
              <input id={`pf-${f.key}`} inputMode="decimal" className={field} placeholder={f.hint} value={values.numbers[f.key]} onChange={(e) => set({ numbers: { ...values.numbers, [f.key]: e.target.value } })} /></div>
          ))}
        </Section>

        <Section title="Contato e observações">
          <div><label htmlFor="pf-clabel" className="block text-sm mb-1">Texto do botão de contato</label><input id="pf-clabel" className={field} value={values.contactLabel} maxLength={40} placeholder="Falar com a HP" onChange={(e) => set({ contactLabel: e.target.value })} /></div>
          <div><label htmlFor="pf-clink" className="block text-sm mb-1">WhatsApp ou link do botão</label><input id="pf-clink" className={field} value={values.contactLink} placeholder="(11) 90000-0000" onChange={(e) => set({ contactLink: e.target.value })} /></div>
          <div className="sm:col-span-2"><label htmlFor="pf-notes" className="block text-sm mb-1">Observações comerciais (aparecem na proposta e no PDF)</label><textarea id="pf-notes" className={field} rows={3} maxLength={2000} value={values.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
          <label className="sm:col-span-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={values.confirmed} onChange={(e) => set({ confirmed: e.target.checked })} />
            <span>Números e condições já confirmados com a empresa. <span className="text-muted-foreground">Desmarcado, a página avisa que a proposta é preliminar.</span></span></label>
        </Section>

        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <div><button disabled={busy} className="hp-btn hp-btn-primary disabled:opacity-60">{busy ? "Salvando…" : current ? "Salvar alterações" : "Gerar página"}</button></div>
      </form>
    </div>
  );
};

export default PartnershipForm;
