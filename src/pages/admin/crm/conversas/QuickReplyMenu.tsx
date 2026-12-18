import { useEffect, useRef } from "react";
import { Settings2, Zap } from "lucide-react";
import { groupByCategory, type QuickReply } from "./quick";

export const QR_LIST_ID = "cv-qr-list";
export const qrOptionId = (id: string) => `cv-qr-${id}`;

/** Lista que abre sobre o texto quando a pessoa digita "/". A navegação por teclado fica no compositor (↑ ↓ Enter/Tab Esc); aqui só aparece e responde ao toque/clique. */
const QuickReplyMenu = ({ items, active, query, loading, error, isManager, onPick, onManage, onHover, preview }: {
  preview: (body: string) => string; items: QuickReply[]; active: number; query: string; loading: boolean; error: boolean; isManager: boolean;
  onPick: (r: QuickReply) => void; onManage: () => void; onHover: (i: number) => void;
}) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [active, items]);
  const groups = query ? [["", items] as [string, QuickReply[]]] : groupByCategory(items);
  let n = -1;
  return (
    <div className="cv-qr" data-testid="quick-menu" ref={box}>
      <div className="cv-qr-head"><Zap size={14} aria-hidden />Respostas rápidas{query ? <span> · “/{query}”</span> : ""}
        {isManager && <button type="button" className="cv-qr-manage" onMouseDown={(e) => e.preventDefault()} onClick={onManage} data-testid="quick-manage"><Settings2 size={14} aria-hidden />Gerenciar</button>}</div>
      <div role="listbox" id={QR_LIST_ID} aria-label="Respostas rápidas" className="cv-qr-list">
        {loading && <p className="cv-qr-empty">Carregando…</p>}
        {error && !loading && <p className="cv-qr-empty" role="alert">Não foi possível carregar as respostas rápidas.</p>}
        {!loading && !error && items.length === 0 && <p className="cv-qr-empty" data-testid="quick-empty">{query ? `Nenhuma resposta rápida para “/${query}”.` : "Ainda não há respostas rápidas."}{isManager ? " Use “Gerenciar” para criar." : " Peça a um gestor para cadastrar."}</p>}
        {groups.map(([cat, list]) => (
          <div key={cat || "_"} role="group" aria-label={cat || undefined}>
            {cat && <p className="cv-qr-cat">{cat}</p>}
            {list.map((r) => { n += 1; const i = n; return (
              <div key={r.id} id={qrOptionId(r.id)} role="option" aria-selected={i === active} className="cv-qr-opt" data-testid="quick-option" data-shortcut={r.shortcut}
                onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(r)} onMouseMove={() => onHover(i)}>
                <span className="sc">/{r.shortcut}</span><span className="tx"><b>{r.title}</b><small>{preview(r.body)}</small></span>
              </div>
            ); })}
          </div>
        ))}
      </div>
      <p className="cv-qr-foot"><span className="kb">↑ ↓ escolher · Enter inserir · Esc fechar</span><span className="tc">Toque para inserir</span></p>
    </div>
  );
};
export default QuickReplyMenu;
