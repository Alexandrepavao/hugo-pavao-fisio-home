// Prova social e biografia do site. Nada é inventado: só aparece o que for cadastrado e publicado aqui.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { Badge, btnGhost, btnPrimary, errText, inputCls, Msg, State, Table, Td, useMsg } from "@/lib/ui";

interface Item {
  id?: string; kind: "bio" | "testimonial" | "partner" | "press"; title: string; subtitle: string; body: string; url: string; image_url: string;
  sponsored: boolean; authorized: boolean; authorization_note: string; published: boolean; position: number; published_on: string;
}
const KIND: Record<Item["kind"], string> = { bio: "Biografia (Quem está por trás)", testimonial: "Depoimento", partner: "Parceiro", press: "HP Group na mídia" };
const LABELS: Record<Item["kind"], { title: string; subtitle: string; body: string }> = {
  bio: { title: "Nome", subtitle: "Atuação e formação", body: "Texto" },
  testimonial: { title: "Quem disse", subtitle: "Contexto (cidade, modalidade…)", body: "Depoimento" },
  partner: { title: "Nome do parceiro", subtitle: "Tipo de parceria", body: "Descrição" },
  press: { title: "Título da matéria ou veículo", subtitle: "Veículo", body: "Resumo" },
};
const EMPTY: Item = { kind: "testimonial", title: "", subtitle: "", body: "", url: "", image_url: "", sponsored: false, authorized: false, authorization_note: "", published: false, position: 0, published_on: "" };

const ContentManager = () => {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Item | null>(null);
  const [msg, m] = useMsg();
  const list = useQuery({
    queryKey: ["site-content-admin"],
    queryFn: async () => { const { data, error } = await supabase.from("site_content").select("*").order("kind").order("position"); if (error) throw error; return data as unknown as Item[]; },
  });
  const set = <K extends keyof Item>(k: K, v: Item[K]) => setEdit((e) => e && { ...e, [k]: v });

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!edit) return;
    const { error } = await supabase.rpc("site_content_save", { p: { ...edit, id: edit.id ?? null } });
    if (error) return m.err(errText(error));
    m.ok(edit.published ? "Salvo e publicado no site." : "Salvo como rascunho.");
    setEdit(null);
    void qc.invalidateQueries({ queryKey: ["site-content-admin"] }); void qc.invalidateQueries({ queryKey: ["site-content"] });
  };

  const text = (k: "title" | "subtitle" | "url" | "image_url" | "authorization_note" | "published_on", label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm"><span className="block text-xs text-muted-foreground mb-1">{label}</span>
      <input className={inputCls} value={edit?.[k] ?? ""} onChange={(e) => set(k, e.target.value)} {...props} />
    </label>
  );

  return (
    <div>
      <p className="text-sm text-muted-foreground mb-3">Depoimentos só são publicados com a autorização registrada. Conteúdo pago aparece identificado como patrocinado.</p>
      <Msg m={msg} />
      {!edit && <button type="button" className={`${btnPrimary} mb-4`} onClick={() => setEdit({ ...EMPTY })}>Novo item</button>}
      {edit && (
        <form onSubmit={save} className="hp-card p-4 mb-5 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm"><span className="block text-xs text-muted-foreground mb-1">Tipo</span>
            <select className={inputCls} value={edit.kind} onChange={(e) => set("kind", e.target.value as Item["kind"])}>
              {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {text("title", LABELS[edit.kind].title, { required: true, maxLength: 160 })}
          {text("subtitle", LABELS[edit.kind].subtitle, { maxLength: 200 })}
          {text("url", "Link (https)", { type: "url" })}
          <label className="block text-sm sm:col-span-2"><span className="block text-xs text-muted-foreground mb-1">{LABELS[edit.kind].body}</span>
            <textarea className={inputCls} rows={4} maxLength={2000} value={edit.body} onChange={(e) => set("body", e.target.value)} />
          </label>
          {text("image_url", "Imagem (endereço https)")}
          {text("published_on", "Data de publicação (mídia)", { type: "date" })}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.sponsored} onChange={(e) => set("sponsored", e.target.checked)} />Conteúdo patrocinado</label>
          {edit.kind === "testimonial" && <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.authorized} onChange={(e) => set("authorized", e.target.checked)} />A pessoa autorizou a publicação</label>
            <div className="sm:col-span-2">{text("authorization_note", "Como a autorização foi dada (quando, por qual canal)", { maxLength: 300 })}</div>
          </>}
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={edit.published} onChange={(e) => set("published", e.target.checked)} />Publicar no site</label>
          <div className="sm:col-span-2 flex gap-2"><button type="submit" className={btnPrimary}>Salvar</button><button type="button" className={btnGhost} onClick={() => setEdit(null)}>Cancelar</button></div>
        </form>
      )}
      <State loading={list.isLoading} error={list.error} empty={list.data?.length === 0} emptyText="Nenhum item cadastrado: o site não mostra depoimentos, parceiros nem mídia." />
      {!!list.data?.length && (
        <Table head={["Tipo", "Título", "Situação", ""]}>
          {list.data.map((i) => (
            <tr key={i.id}>
              <Td>{KIND[i.kind]}</Td><Td>{i.title}</Td>
              <Td><Badge tone={i.published ? "success" : "warning"}>{i.published ? "Publicado" : "Rascunho"}</Badge>{i.sponsored && <span className="ml-1"><Badge tone="gold">Patrocinado</Badge></span>}</Td>
              <Td><button type="button" className={`${btnGhost} hp-btn-sm`} onClick={() => setEdit({ ...EMPTY, ...Object.fromEntries(Object.entries(i).map(([k, v]) => [k, v ?? ""])) } as Item)}>Editar</button></Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
};

export default ContentManager;
