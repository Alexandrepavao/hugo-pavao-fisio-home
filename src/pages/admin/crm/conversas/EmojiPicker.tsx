import { useMemo, useState } from "react";
import { Smile } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EMOJI_GROUPS, loadRecent, pushRecent, searchEmoji } from "./emoji";

/** Seletor de emojis do compositor: recentes, categorias e busca por palavra (português). Fica aberto para escolher vários; Esc ou clique fora fecham.
 *  O emoji entra na posição do cursor (quem chama cuida disso); o foco do texto não é roubado para não fechar o seletor. */
const EmojiPicker = ({ onPick, disabled }: { onPick: (emoji: string) => void; disabled?: boolean }) => {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(""); const [tab, setTab] = useState("rostos"); const [recent, setRecent] = useState<string[]>([]);
  const results = useMemo(() => (q.trim() ? searchEmoji(q) : []), [q]);
  const group = EMOJI_GROUPS.find((g) => g.id === tab) ?? EMOJI_GROUPS[0];
  const pick = (e: string) => { setRecent(pushRecent(e)); onPick(e); };
  const showTab = q.trim() ? null : tab === "recentes" ? "recentes" : group.id;
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) { setRecent(loadRecent()); setQ(""); setTab(loadRecent().length ? "recentes" : "rostos"); } }}>
      <PopoverTrigger asChild>
        <button type="button" className="cv-ib" aria-label="Inserir emoji" title="Emojis" data-testid="chat-emoji" disabled={disabled} aria-expanded={open}><Smile size={18} aria-hidden /></button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" sideOffset={8} collisionPadding={8} className="p-0 w-[min(21rem,calc(100vw-1rem))]" data-testid="emoji-panel"
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true }); }}>
        <div className="p-2 border-b border-border">
          <label htmlFor="emoji-q" className="sr-only">Buscar emoji</label>
          <input id="emoji-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar: coração, obrigado, sorriso…" autoComplete="off" data-testid="emoji-search"
            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm" />
        </div>
        {!q.trim() && (
          <div role="tablist" aria-label="Categorias de emoji" className="flex gap-0.5 px-2 pt-1.5 overflow-x-auto">
            {recent.length > 0 && <button type="button" role="tab" aria-selected={tab === "recentes"} title="Recentes" onClick={() => setTab("recentes")} className="emoji-tab" data-testid="emoji-tab-recentes">🕘</button>}
            {EMOJI_GROUPS.map((g) => <button key={g.id} type="button" role="tab" aria-selected={tab === g.id} title={g.label} onClick={() => setTab(g.id)} className="emoji-tab" data-testid={`emoji-tab-${g.id}`}>{g.icon}</button>)}
          </div>
        )}
        <div className="px-2 pb-2 pt-1 max-h-60 overflow-y-auto" data-testid="emoji-grid">
          <p className="text-xs text-muted-foreground m-0 mb-1">{q.trim() ? (results.length ? `${results.length} encontrado${results.length > 1 ? "s" : ""}` : "Nenhum emoji encontrado") : showTab === "recentes" ? "Recentes" : group.label}</p>
          <div className="grid grid-cols-8 gap-0.5">
            {(q.trim() ? results.map((i) => i.e) : showTab === "recentes" ? recent : group.items.map((i) => i.e)).map((e) => (
              <button key={e} type="button" className="emoji-btn" onClick={() => pick(e)} aria-label={`Emoji ${e}`}>{e}</button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
export default EmojiPicker;
