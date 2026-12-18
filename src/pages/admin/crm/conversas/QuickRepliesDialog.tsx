import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { STARTER_REPLIES, groupByCategory, useQuickReplies, useQuickReplyActions, type QuickReply } from "./quick";

type Notify = { ok: (t: string) => void; err: (t: string) => void };
const EMPTY = { id: null as string | null, category: "Geral", shortcut: "", title: "", body: "", active: true };

/** Gestão das respostas rápidas (só gestor). Nada é apagado: "arquivar" tira da lista do atendente e dá para restaurar. */
const QuickRepliesDialog = ({ open, onOpenChange, onMsg }: { open: boolean; onOpenChange: (o: boolean) => void; onMsg: Notify }) => {
  const list = useQuickReplies(open); const { save } = useQuickReplyActions(onMsg);
  const [form, setForm] = useState<typeof EMPTY | null>(null); const [busy, setBusy] = useState(false);
  const items = list.data ?? []; const categories = useMemo(() => [...new Set(items.map((r) => r.category))], [items]);
  const edit = (r: QuickReply) => setForm({ id: r.id, category: r.category, shortcut: r.shortcut, title: r.title, body: r.body, active: r.active });
  const submit = async () => { if (!form) return; setBusy(true); const ok = await save(form); setBusy(false); if (ok) { onMsg.ok(form.id ? "Resposta rápida salva." : "Resposta rápida criada."); setForm(null); } };
  const toggle = async (r: QuickReply) => { const ok = await save({ id: r.id, category: r.category, shortcut: r.shortcut, title: r.title, body: r.body, active: !r.active }); if (ok) onMsg.ok(r.active ? "Arquivada: some da lista dos atendentes, mas pode ser restaurada." : "Restaurada."); };
  const starters = async () => {
    setBusy(true); let made = 0; const have = new Set(items.map((r) => r.shortcut));
    for (const s of STARTER_REPLIES) { if (have.has(s.shortcut)) continue; if (await save({ ...s, id: null, active: true })) made++; else break; }
    setBusy(false); if (made) onMsg.ok(`${made} modelo${made > 1 ? "s" : ""} de partida criado${made > 1 ? "s" : ""}. Edite à vontade.`);
  };
  const insertVar = (v: string) => setForm((f) => (f ? { ...f, body: `${f.body}${f.body && !/\s$/.test(f.body) ? " " : ""}${v}` } : f));
  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setForm(null); }}>
      <DialogContent className="max-w-xl max-h-[88dvh] overflow-y-auto" data-testid="quick-dialog">
        <DialogHeader><DialogTitle>Respostas rápidas</DialogTitle>
          <DialogDescription>Textos prontos chamados pelo “/” no campo de mensagem. Valem para toda a equipe. Use {"{nome}"} (primeiro nome do contato) e {"{atendente}"} (seu primeiro nome).</DialogDescription></DialogHeader>
        {form ? (
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="quick-form">
            <div className="grid gap-1"><label htmlFor="qr-title" className="text-sm font-medium">Título</label><input id="qr-title" value={form.title} maxLength={80} required onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="qr-title" /></div>
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <div className="grid gap-1"><label htmlFor="qr-shortcut" className="text-sm font-medium">Atalho</label>
                <div className="flex items-center gap-1"><span aria-hidden className="text-muted-foreground">/</span><input id="qr-shortcut" value={form.shortcut} maxLength={30} required placeholder="boasvindas" autoCapitalize="none" autoCorrect="off" onChange={(e) => setForm({ ...form, shortcut: e.target.value.toLowerCase().replace(/^\/+/, "") })} data-testid="qr-shortcut" /></div>
                <small className="text-muted-foreground">2 a 30 letras minúsculas sem acento, números, - ou _.</small></div>
              <div className="grid gap-1"><label htmlFor="qr-cat" className="text-sm font-medium">Categoria</label><input id="qr-cat" list="qr-cats" value={form.category} maxLength={40} required onChange={(e) => setForm({ ...form, category: e.target.value })} data-testid="qr-category" />
                <datalist id="qr-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></div>
            </div>
            <div className="grid gap-1"><label htmlFor="qr-body" className="text-sm font-medium">Texto</label>
              <textarea id="qr-body" rows={5} value={form.body} maxLength={1000} required onChange={(e) => setForm({ ...form, body: e.target.value })} data-testid="qr-body" />
              <div className="flex flex-wrap items-center gap-2"><button type="button" className="hp-btn hp-btn-outline hp-btn-sm" onClick={() => insertVar("{nome}")}>+ {"{nome}"}</button><button type="button" className="hp-btn hp-btn-outline hp-btn-sm" onClick={() => insertVar("{atendente}")}>+ {"{atendente}"}</button><span className="ml-auto text-xs text-muted-foreground">{form.body.length}/1000</span></div></div>
            <label className="flex items-center gap-2 text-sm font-normal"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />Ativa (aparece para os atendentes)</label>
            <div className="flex justify-end gap-2"><button type="button" className="hp-btn hp-btn-outline" onClick={() => setForm(null)}>Cancelar</button><button type="submit" className="hp-btn hp-btn-primary" disabled={busy} data-testid="qr-save">{busy ? "Salvando…" : "Salvar"}</button></div>
          </form>
        ) : (<>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="hp-btn hp-btn-primary hp-btn-sm" onClick={() => setForm({ ...EMPTY })} data-testid="qr-new"><Plus size={15} aria-hidden />Nova resposta</button>
            {items.length === 0 && !list.isLoading && <button type="button" className="hp-btn hp-btn-outline hp-btn-sm" disabled={busy} onClick={() => void starters()} data-testid="qr-starters">Criar modelos de partida</button>}
          </div>
          {list.isLoading && <p className="text-sm text-muted-foreground m-0">Carregando…</p>}
          {list.error && <p className="text-sm m-0" role="alert" style={{ color: "var(--destructive, #c23b3b)" }}>Não foi possível carregar as respostas rápidas.</p>}
          {!list.isLoading && items.length === 0 && !list.error && <p className="text-sm text-muted-foreground m-0" data-testid="qr-empty">Nenhuma resposta rápida ainda. Crie a primeira ou comece pelos modelos de partida.</p>}
          <div className="grid gap-3" data-testid="qr-list">
            {groupByCategory(items).map(([cat, rs]) => (
              <section key={cat} aria-label={cat}><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground m-0 mb-1">{cat}</h3>
                <ul className="grid gap-1.5 m-0 p-0 list-none">
                  {rs.map((r) => (
                    <li key={r.id} className="flex items-start gap-2 rounded-md border border-border p-2" data-testid="qr-item" data-active={r.active ? "1" : "0"} style={{ opacity: r.active ? 1 : 0.6 }}>
                      <div className="min-w-0 flex-1"><p className="m-0 text-sm"><b>/{r.shortcut}</b> · {r.title}{!r.active && <span className="text-xs text-muted-foreground"> · arquivada</span>}</p><p className="m-0 text-xs text-muted-foreground truncate" title={r.body}>{r.body}</p></div>
                      <button type="button" className="hp-btn hp-btn-outline hp-btn-sm" onClick={() => edit(r)} aria-label={`Editar /${r.shortcut}`}><Pencil size={14} aria-hidden /></button>
                      <button type="button" className="hp-btn hp-btn-outline hp-btn-sm" onClick={() => void toggle(r)} aria-label={`${r.active ? "Arquivar" : "Restaurar"} /${r.shortcut}`} data-testid="qr-toggle">{r.active ? <Archive size={14} aria-hidden /> : <ArchiveRestore size={14} aria-hidden />}</button>
                    </li>
                  ))}
                </ul></section>
            ))}
          </div>
        </>)}
      </DialogContent>
    </Dialog>
  );
};
export default QuickRepliesDialog;
