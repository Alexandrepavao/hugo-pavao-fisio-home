import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarClock, Download, Moon, RotateCcw, Sun, UserRound } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useRegisterPageMeta } from "@/components/hp/pageMeta";
import { applyTheme, readTheme, THEME_KEY, type ThemeMode } from "@/components/hp/theme";
import { usePwaInstall } from "@/portal/usePwaInstall";
import Account from "@/pages/admin/Account";
import { useHome } from "./data";
import { ErrorBox, FormSection, Loading, Note, Section, Tabs, TabPanel } from "./ui";

/** Configurações acessíveis ao profissional: dados de acesso (tela de conta existente), como aparece na apresentação, preferências e atalhos de disponibilidade e Google Agenda.
 *  Nada aqui altera dados de outras pessoas; nome de exibição e registro profissional são mantidos pela gestão. */
const Settings = () => {
  const [sp, setSp] = useSearchParams(); const tab = ["dados", "preferencias", "agenda"].includes(sp.get("aba") ?? "") ? sp.get("aba")! : "dados";
  useRegisterPageMeta(tab === "dados" ? null : { title: "Configurações", description: "Seus dados, preferências e atalhos da agenda." });
  const setTab = (v: string) => { const n = new URLSearchParams(sp); if (v === "dados") n.delete("aba"); else n.set("aba", v); setSp(n, { replace: true }); };
  return (
    <div className="fx-stack" data-testid="fisio-settings">
      <Tabs tabs={[{ id: "dados", label: "Meus dados" }, { id: "preferencias", label: "Preferências" }, { id: "agenda", label: "Disponibilidade e Google Agenda" }]} value={tab} onChange={setTab} label="Configurações" />
      <TabPanel id={tab}>
        {tab === "dados" && <div className="fx-stack-lg"><HowIAppear /><Account /></div>}
        {tab === "preferencias" && <Preferences />}
        {tab === "agenda" && <AgendaShortcuts />}
      </TabPanel>
    </div>
  );
};

const HowIAppear = () => {
  const home = useHome(); const d = home.data;
  return (
    <Section title="Como apareço para o paciente" hint="Dados do seu cadastro de profissional, usados na apresentação e na área do paciente.">
      {home.isLoading ? <Loading rows={1} h="5rem" /> : home.error || !d ? <ErrorBox onRetry={() => void home.refetch()} /> : (
        <div className="fx-surface fx-pad" data-testid="how-i-appear"><dl className="fx-dl m-0"><div><dt>Nome de exibição</dt><dd>{d.professional.name}</dd></div><div><dt>Registro profissional</dt><dd>{d.professional.council ?? "Não cadastrado"}</dd></div></dl>
          <p className="mb-0 mt-3 text-[13px] text-muted-foreground">Para corrigir nome, registro ou foto, fale com a gestão da unidade: esses campos fazem parte do cadastro de profissionais e do seu vínculo. Não invento credenciais: só aparece o que está cadastrado.</p></div>)}
    </Section>
  );
};

const Preferences = () => {
  const { user } = useAuth(); const pwa = usePwaInstall(); const [theme, setTheme] = useState<ThemeMode>(readTheme); const [reset, setReset] = useState<number | null>(null);
  const choose = (t: ThemeMode) => { setTheme(t); applyTheme(t); try { localStorage.setItem(THEME_KEY, t); } catch { /* sem storage */ } };
  const resetTours = () => { let n = 0; try { for (const k of Object.keys(localStorage)) if (k.startsWith(`hp-ajuda:${user?.id ?? "anon"}:`)) { localStorage.removeItem(k); n++; } } catch { /* sem storage */ } setReset(n); };
  return (
    <div className="fx-stack-lg">
      <Section title="Aparência" hint="Fica guardada neste navegador, por pessoa.">
        <div className="fx-filters" role="group" aria-label="Aparência"><button type="button" className="fx-chip" aria-pressed={theme === "light"} onClick={() => choose("light")}><Sun size={14} aria-hidden />Claro</button><button type="button" className="fx-chip" aria-pressed={theme === "dark"} onClick={() => choose("dark")}><Moon size={14} aria-hidden />Escuro</button></div>
      </Section>
      <Section title="Tutoriais" hint="O tutorial de cada tela só aparece quando você abre a Ajuda ou aceita o convite do primeiro acesso.">
        <div className="fx-surface fx-pad flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><b className="block">Mostrar os convites de novo</b><span className="text-[13px] text-muted-foreground">Faz o convite “Conhecer esta tela” voltar a aparecer em todas as telas. O tutorial nunca executa ações por você.</span></div>
          <button type="button" className="fx-btn fx-btn-ghost" onClick={resetTours} data-testid="reset-tours"><RotateCcw size={15} aria-hidden />Reiniciar tutoriais</button></div>
        {reset !== null && <p role="status" className="mt-2 text-sm text-muted-foreground">{reset === 0 ? "Nenhum tutorial estava marcado como visto." : `Pronto: ${reset} tela(s) voltam a mostrar o convite.`}</p>}
      </Section>
      <Section title="Aplicativo">
        <div className="fx-surface fx-pad flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><b className="block">Instalar no celular ou computador</b><span className="text-[13px] text-muted-foreground">{pwa.canInstall ? "Seu navegador permite instalar agora." : pwa.ios ? "No iPhone: toque em Compartilhar e em “Adicionar à Tela de Início”." : "Se a instalação estiver disponível, o botão aparece aqui."}</span></div>
          {pwa.canInstall && <button type="button" className="fx-btn" onClick={() => void pwa.install()}><Download size={15} aria-hidden />Instalar o app</button>}</div>
      </Section>
    </div>
  );
};

const AgendaShortcuts = () => (
  <div className="fx-stack-lg">
    <Note icon={CalendarClock}>Sua disponibilidade é a base do cálculo de ocupação, dos horários livres e do prevenção de conflito na agenda. Alterá-la não muda atendimentos já marcados.</Note>
    <FormSection title="Disponibilidade" defaultOpen hint="Dias e horários em que você atende em cada unidade.">
      <p className="m-0 text-sm text-muted-foreground">A edição fica em <b>Agenda › Agendar e gerir › Profissionais e disponibilidade</b>, com as mesmas regras de sempre.</p>
      <div><Link to="/fisio/agenda?aba=gerir" className="fx-btn fx-btn-sm"><UserRound size={14} aria-hidden />Abrir disponibilidade</Link></div>
    </FormSection>
    <FormSection title="Google Agenda" defaultOpen hint="Conexão opcional: seus atendimentos aparecem no seu Google Calendar.">
      <p className="m-0 text-sm text-muted-foreground">A conexão, o nível de detalhe e a sincronização ficam em <b>Meu dia</b>.</p>
      <div><Link to="/fisio/dia" className="fx-btn fx-btn-sm fx-btn-ghost">Abrir Meu dia</Link></div>
    </FormSection>
  </div>
);
export default Settings;
