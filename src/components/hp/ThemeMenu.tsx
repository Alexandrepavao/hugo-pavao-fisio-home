import { Check, Palette } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { THEMES, useThemeChoice, type ThemeChoice } from "./theme";

const SWATCH: Record<ThemeChoice, string> = {
  glass: "linear-gradient(135deg, #0b2236, #247BB5)",
  dark: "linear-gradient(135deg, #14202f, #2a3a50)",
  light: "linear-gradient(135deg, #ffffff, #dfe7f1)",
};

/** Itens de aparência para dentro de outro menu (ex.: o menu do usuário no celular, onde o botão do cabeçalho não cabe). */
export const ThemeRadioItems = ({ className = "" }: { className?: string }) => {
  const [theme, setTheme] = useThemeChoice();
  return (
    <div className={className}>
      <DropdownMenuLabel>Aparência</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemeChoice)}>
        {THEMES.map((t) => <DropdownMenuRadioItem key={t.key} value={t.key} data-testid={`theme-m-${t.key}`}>{t.label}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
    </div>
  );
};

/** Seletor de aparência (cada pessoa escolhe e pode trocar quando quiser). Vale para os três ambientes; fica guardado neste navegador. */
const ThemeMenu = ({ className = "hp-hd-iconbtn" }: { className?: string }) => {
  const [theme, setTheme] = useThemeChoice();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button type="button" className={className} aria-label="Aparência do sistema" title="Aparência" data-testid="theme-menu"><Palette size={18} aria-hidden /></button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 hp-theme-menu">
        <DropdownMenuLabel>Aparência</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemeChoice)}>
          {THEMES.map((t) => (
            <DropdownMenuRadioItem key={t.key} value={t.key} className="hp-theme-item" data-testid={`theme-${t.key}`}>
              <span aria-hidden className="hp-theme-swatch" style={{ background: SWATCH[t.key] }} />
              <span className="min-w-0"><span className="block text-sm font-medium leading-4">{t.label}</span><span className="block text-[11px] text-muted-foreground">{t.hint}</span></span>
              {theme === t.key && <Check size={14} aria-hidden className="ml-auto shrink-0" />}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
export default ThemeMenu;
