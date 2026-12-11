import { useEffect } from "react";

/** Troca o menu aberto dos <select> nativos (que o navegador desenha sem borda arredondada e sem o visual do sistema) por uma lista própria, arredondada e em vidro, em toda a área logada.
 *  O <select> continua sendo a fonte da verdade: ao escolher, o valor é gravado nele e os eventos input/change disparam — formulários controlados, validações e testes seguem iguais.
 *  Teclado: Enter/Espaço/Alt+↓ abrem; ↑ ↓ Home End navegam; Enter/Espaço escolhem; Esc fecha e devolve o foco. Em telas estreitas e em selects múltiplos fica o seletor nativo do aparelho. */
const install = () => {
  {
    let menu: HTMLDivElement | null = null; let owner: HTMLSelectElement | null = null; let active = -1; let seq = 0; let at = { top: 0, left: 0 };
    const eligible = (el: EventTarget | null): HTMLSelectElement | null => {
      const s = el instanceof Element ? el.closest("select") : null;
      if (!s || s.multiple || s.size > 1 || s.disabled || s.dataset.native !== undefined || s.closest('[aria-hidden="true"]')) return null;
      return window.matchMedia("(min-width: 768px)").matches ? s : null;
    };
    const options = () => (menu ? Array.from(menu.querySelectorAll<HTMLElement>('[role="option"]')) : []);
    const mark = (i: number) => {
      const it = options(); if (!it.length || !menu) return; active = (i + it.length) % it.length;
      it.forEach((el, k) => { el.dataset.active = k === active ? "1" : "0"; }); menu.setAttribute("aria-activedescendant", it[active].id);
      // rola só a lista: rolar a página ou a janela ao redor fecharia o próprio menu
      const el = it[active];
      if (el.offsetTop < menu.scrollTop) menu.scrollTop = el.offsetTop; else if (el.offsetTop + el.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = el.offsetTop + el.offsetHeight - menu.clientHeight;
    };
    const close = (focus = true) => {
      menu?.remove(); menu = null; active = -1;
      if (owner) { owner.setAttribute("aria-expanded", "false"); if (focus) owner.focus({ preventScroll: true }); owner = null; }
    };
    const choose = (idx: number) => {
      const sel = owner; const opt = sel?.options[idx]; if (!sel || !opt || opt.disabled) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(sel, opt.value);
      sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true })); close();
    };
    const open = (sel: HTMLSelectElement) => {
      close(false); owner = sel; sel.focus({ preventScroll: true }); sel.setAttribute("aria-haspopup", "listbox"); sel.setAttribute("aria-expanded", "true");
      const host = (sel.closest('[role="dialog"]') as HTMLElement | null) ?? document.body; const inBody = host === document.body;
      const m = document.createElement("div"); const id = `hp-sel-${++seq}`; m.id = id; m.className = "hp-select-menu"; m.setAttribute("role", "listbox");
      const skin = sel.closest<HTMLElement>("[data-select-skin]")?.dataset.selectSkin; if (skin) m.dataset.skin = skin;   // páginas públicas: lista no visual da marca m.tabIndex = -1;
      const labelled = sel.id ? document.querySelector(`label[for="${sel.id}"]`) : null; if (labelled?.textContent) m.setAttribute("aria-label", labelled.textContent.trim());
      let group: Element | null = null;
      Array.from(sel.options).forEach((o, i) => {
        const g = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement : null;
        if (g && g !== group) { const h = document.createElement("div"); h.className = "hp-select-group"; h.textContent = g.label; h.setAttribute("role", "presentation"); m.appendChild(h); }
        group = g;
        const it = document.createElement("div"); it.id = `${id}-${i}`; it.setAttribute("role", "option"); it.className = "hp-select-item"; it.textContent = o.textContent || " ";
        it.setAttribute("aria-selected", String(i === sel.selectedIndex)); if (o.disabled) it.setAttribute("aria-disabled", "true"); if (i === sel.selectedIndex) it.dataset.selected = "1";
        it.addEventListener("mousedown", (e) => e.preventDefault()); it.addEventListener("click", () => choose(i)); m.appendChild(it);
      });
      const r = sel.getBoundingClientRect(); at = r; const w = Math.max(r.width, 176); m.style.minWidth = `${w}px`;
      m.style.position = inBody ? "fixed" : "absolute"; m.style.top = "0"; m.style.left = "0";
      host.appendChild(m); menu = m;   // sem guardar a referência, nada conseguia fechar a lista
      // dentro de um diálogo que corta o conteúdo, a lista tem de caber nele
      const box = !inBody && getComputedStyle(host).overflowY !== "visible" ? host.getBoundingClientRect() : null;
      const below = Math.min(window.innerHeight, box?.bottom ?? Infinity) - r.bottom - 12; const above = r.top - Math.max(0, box?.top ?? 0) - 12; const h = Math.min(m.scrollHeight, 320);
      const up = below < Math.min(h, 200) && above > below; const maxH = Math.max(120, Math.min(320, up ? above : below)); m.style.maxHeight = `${maxH}px`;
      const mh = Math.min(h, maxH);
      if (inBody) { m.style.left = `${Math.min(r.left, window.innerWidth - w - 8)}px`; m.style.top = `${up ? r.top - mh - 4 : r.bottom + 4}px`; }
      else { const hr = host.getBoundingClientRect(); m.style.left = `${r.left - hr.left + host.scrollLeft - host.clientLeft}px`; m.style.top = `${(up ? r.top - mh - 4 : r.bottom + 4) - hr.top + host.scrollTop - host.clientTop}px`; }
      mark(Math.max(0, sel.selectedIndex));
    };
    // o campo (ou o diálogo em volta) pode sumir com a lista aberta: descarta o que sobrou
    const drop = () => { if (menu && (!menu.isConnected || !owner?.isConnected)) close(false); };
    const onDown = (e: MouseEvent) => {
      drop();
      const s = eligible(e.target);
      if (s && e.button === 0) { e.preventDefault(); if (owner === s) close(); else open(s); return; }
      if (menu && !(e.target instanceof Node && menu.contains(e.target))) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      drop();
      if (menu) {
        const n = options().length;
        if (e.key === "ArrowDown") { e.preventDefault(); mark(active + 1); } else if (e.key === "ArrowUp") { e.preventDefault(); mark(active - 1); }
        else if (e.key === "Home") { e.preventDefault(); mark(0); } else if (e.key === "End") { e.preventDefault(); mark(n - 1); }
        else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const el = options()[active]; if (el) choose(Number(el.id.split("-").pop())); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } else if (e.key === "Tab") close(false);
        return;
      }
      const s = eligible(e.target); if (s && (e.key === "Enter" || e.key === " " || (e.altKey && e.key === "ArrowDown"))) { e.preventDefault(); open(s); }
    };
    const onAway = () => close(false);
    // teclado na window: o Esc chega aqui antes do diálogo, e fecha só a lista
    document.addEventListener("mousedown", onDown, true); window.addEventListener("keydown", onKey, true); window.addEventListener("resize", onAway); window.addEventListener("blur", onAway); window.addEventListener("popstate", onAway);
    // fecha só se a rolagem tirou o campo do lugar (outra área rolando, ou um evento atrasado, não fecham)
    const onScroll = (e: Event) => {
      if (!menu || !owner || (e.target instanceof Node && menu.contains(e.target))) return;
      const r = owner.getBoundingClientRect(); if (Math.abs(r.top - at.top) > 2 || Math.abs(r.left - at.left) > 2) close(false);
    };
    document.addEventListener("scroll", onScroll, true);
    return (): void => { close(false); document.removeEventListener("scroll", onScroll, true); document.removeEventListener("mousedown", onDown, true); window.removeEventListener("keydown", onKey, true); window.removeEventListener("resize", onAway); window.removeEventListener("blur", onAway); window.removeEventListener("popstate", onAway); };
  }
};
// vários formulários na mesma página montam o componente: o ouvinte é instalado uma vez só
let users = 0; let remove: (() => void) | null = null;
const SelectEnhancer = () => {
  useEffect(() => {
    if (users++ === 0) remove = install();
    return () => { if (--users === 0) { remove?.(); remove = null; } };
  }, []);
  return null;
};
export default SelectEnhancer;
