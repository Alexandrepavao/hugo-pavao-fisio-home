// Eventos e captação do site: lista de eventos, contatos recebidos e conteúdo de confiança.
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useUnits } from "@/lib/period";
import { Badge, btnGhost, btnPrimary, errText, inputCls, Msg, PageHead, State, Table, Tabs, Td, useMsg } from "@/lib/ui";
import { CAPTURE_LABEL, INTERESTS, MODE_DEFAULTS, type CaptureMode } from "@/site/data";
import { STATUS, Submissions, type Campaign } from "./common";
import ContentManager from "./ContentManager";

const slugify = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);

const NewEvent = ({ onClose }: { onClose: () => void }) => {
  const navigate = useNavigate();
  const units = useUnits().data ?? [];
  const [name, setName] = useState(""); const [slug, setSlug] = useState(""); const [touched, setTouched] = useState(false);
  const [mode, setMode] = useState<CaptureMode>("interest"); const [unit, setUnit] = useState("");
  const [busy, setBusy] = useState(false); const [msg, m] = useMsg();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const unitId = unit || units[0]?.id;
    if (!unitId) return m.err("Cadastre uma unidade antes de criar o evento.");
    if (slug.length < 3) return m.err("O endereço precisa de pelo menos 3 caracteres.");
    setBusy(true);
    const d = MODE_DEFAULTS[mode];
    const { data, error } = await supabase.rpc("site_campaign_save", {
      p: {
        unit_id: unitId, slug, name, capture_mode: mode,
        content: { headline: d.headline, cta_label: d.cta_label, confirmation_title: d.confirmation_title, confirmation_text: d.confirmation_text, image: "forca" },
        settings: { interests: INTERESTS.map((i) => i.id), ask_city: true, require_email: false },
      },
    });
    setBusy(false);
    if (error) return m.err(error.code === "23505" ? "Já existe um evento com esse endereço." : errText(error));
    navigate(`/admin/eventos/${data}`);
  };

  return (
    <form onSubmit={submit} className="hp-card p-4 mb-5 grid gap-3 sm:grid-cols-2">
      <label className="block text-sm"><span className="block text-xs text-muted-foreground mb-1">Nome do evento ou ação</span>
        <input className={inputCls} required minLength={3} maxLength={120} value={name} onChange={(e) => { setName(e.target.value); if (!touched) setSlug(slugify(e.target.value)); }} />
      </label>
      <label className="block text-sm"><span className="block text-xs text-muted-foreground mb-1">Endereço: /performance/eventos/…</span>
        <input className={inputCls} required value={slug} onChange={(e) => { setTouched(true); setSlug(slugify(e.target.value)); }} />
      </label>
      <label className="block text-sm"><span className="block text-xs text-muted-foreground mb-1">Finalidade da captação</span>
        <select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as CaptureMode)}>{Object.entries(CAPTURE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      {units.length > 1 && (
        <label className="block text-sm"><span className="block text-xs text-muted-foreground mb-1">Unidade</span>
          <select className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        </label>
      )}
      <div className="sm:col-span-2"><Msg m={msg} /><div className="flex gap-2"><button type="submit" className={btnPrimary} disabled={busy}>Criar rascunho</button><button type="button" className={btnGhost} onClick={onClose}>Cancelar</button></div></div>
    </form>
  );
};

const EventsAdmin = () => {
  const [params, setParams] = useSearchParams();
  const tab = params.get("aba") ?? "eventos";
  const [creating, setCreating] = useState(false);
  const list = useQuery({
    queryKey: ["site-campaigns"],
    queryFn: async () => { const { data, error } = await supabase.from("site_campaigns").select("*").order("created_at", { ascending: false }); if (error) throw error; return data as unknown as Campaign[]; },
  });
  return (
    <div>
      <PageHead eyebrow="HP Pages" title="Eventos e site" hint="Landing de eventos, contatos recebidos pelo site e conteúdo de confiança."
        actions={tab === "eventos" ? <button type="button" className={btnPrimary} onClick={() => setCreating((v) => !v)}>Novo evento</button> : undefined} />
      <Tabs value={tab} onChange={(v) => setParams({ aba: v }, { replace: true })} tabs={[["eventos", "Eventos"], ["contatos", "Contatos do site"], ["conteudo", "Depoimentos, parceiros e mídia"]]} />
      {tab === "eventos" && <>
        {creating && <NewEvent onClose={() => setCreating(false)} />}
        <State loading={list.isLoading} error={list.error} empty={list.data?.length === 0} emptyText="Nenhum evento criado. Use “Novo evento” para montar a primeira landing." />
        {!!list.data?.length && (
          <Table head={["Evento", "Endereço", "Finalidade", "Situação", "Data"]}>
            {list.data.map((c) => (
              <tr key={c.id}>
                <Td><Link className="font-medium hover:underline" to={`/admin/eventos/${c.id}`}>{c.name}</Link></Td>
                <Td className="text-muted-foreground">/performance/eventos/{c.slug}</Td>
                <Td>{CAPTURE_LABEL[c.capture_mode]}</Td>
                <Td><Badge tone={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge></Td>
                <Td>{c.starts_on ? new Date(`${c.starts_on}T12:00:00`).toLocaleDateString("pt-BR") : "sem data"}</Td>
              </tr>
            ))}
          </Table>
        )}
      </>}
      {tab === "contatos" && <Submissions />}
      {tab === "conteudo" && <ContentManager />}
    </div>
  );
};

export default EventsAdmin;
