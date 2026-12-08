import { useState, type FormEvent, type ReactNode } from "react";
import * as Select from "@radix-ui/react-select";
import { ArrowRight, Briefcase, Building2, CalendarClock, Check, ChevronDown, CircleDashed, Compass, GraduationCap, Handshake, History, Layers, Lock, Mail, Phone, Stethoscope, User, UserPlus, type LucideIcon } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { errText } from "@/lib/ui";

const CONSENTIMENTO = "academy-v2";

type Opcao = { v: string; titulo: string; nota: string; Icone: LucideIcon };
const OPCOES: Record<"interesse" | "situacao" | "relacao" | "clinica", Opcao[]> = {
  interesse: [
    { v: "clinica", titulo: "Academy Clínica", nota: "Aperfeiçoamento técnico", Icone: Stethoscope },
    { v: "gestao", titulo: "Academy Gestão", nota: "Preparar a própria clínica", Icone: Briefcase },
    { v: "ambas", titulo: "As duas", nota: "Clínica e Gestão, contratadas à parte", Icone: Layers },
  ],
  situacao: [
    { v: "autonomo", titulo: "Fisioterapeuta autônomo", nota: "Atendo por conta própria", Icone: User },
    { v: "contratado", titulo: "Contratado", nota: "Trabalho em clínica ou empresa", Icone: Briefcase },
    { v: "dono_clinica", titulo: "Dono de clínica", nota: "Tenho meu próprio negócio", Icone: Building2 },
    { v: "estudante", titulo: "Estudante", nota: "Ainda em formação", Icone: GraduationCap },
  ],
  relacao: [
    { v: "nao_parceiro", titulo: "Ainda não sou parceiro", nota: "O pedido passa por análise", Icone: UserPlus },
    { v: "parceiro", titulo: "Já sou parceiro", nota: "Atendo com a HP Group", Icone: Handshake },
    { v: "ex_parceiro", titulo: "Já fui parceiro", nota: "Quero retomar o contato", Icone: History },
  ],
  clinica: [
    { v: "pretendo", titulo: "Pretendo abrir", nota: "Está nos meus planos", Icone: Compass },
    { v: "planejando", titulo: "Estou planejando", nota: "Já estou organizando", Icone: CalendarClock },
    { v: "tenho", titulo: "Já tenho clínica", nota: "Ela já está funcionando", Icone: Building2 },
    { v: "nao_se_aplica", titulo: "Não se aplica", nota: "Meu foco é outro", Icone: CircleDashed },
  ],
};

/** Lista de escolha com a identidade da Academy (a lista nativa do navegador não aceita estilo). Continua enviando o valor pelo formulário. */
const Escolha = ({ nome, rotulo }: { nome: keyof typeof OPCOES; rotulo: string }) => {
  const [valor, setValor] = useState(OPCOES[nome][0].v);
  const atual = OPCOES[nome].find((o) => o.v === valor) ?? OPCOES[nome][0];
  return (
    <div className="acx-ct">
      <span id={`int-${nome}`}>{rotulo}</span>
      <Select.Root name={nome} value={valor} onValueChange={(v) => v && setValor(v)}>
        <Select.Trigger className="acx-sel" aria-labelledby={`int-${nome}`}>
          <i aria-hidden><atual.Icone size={17} /></i>
          <b><Select.Value>{atual.titulo}</Select.Value></b>
          <Select.Icon className="acx-sel-seta"><ChevronDown size={18} /></Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content className="acx-drop" position="popper" sideOffset={8} collisionPadding={12}>
            <Select.Viewport>
              {OPCOES[nome].map(({ v, titulo, nota, Icone }) => (
                <Select.Item key={v} value={v} textValue={titulo} className="acx-drop-item">
                  <i aria-hidden><Icone size={17} /></i>
                  <span className="acx-drop-txt"><Select.ItemText>{titulo}</Select.ItemText><small>{nota}</small></span>
                  <Select.ItemIndicator className="acx-drop-ok"><Check size={16} /></Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
};

const mascaraTelefone = (s: string) => {
  if (s.trim().startsWith("+")) return s;   // número internacional: não formatar
  let d = s.replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d && `(${d}`;
  const corte = d.length > 10 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, corte)}${d.length > corte ? `-${d.slice(corte)}` : ""}`;
};

const Texto = ({ rotulo, Icone, larga, children }: { rotulo: string; Icone: LucideIcon; larga?: boolean; children: ReactNode }) => (
  <label className={`acx-ct${larga ? " is-larga" : ""}`}><span>{rotulo}</span><span className="acx-entrada"><Icone size={17} aria-hidden />{children}</span></label>
);

const PASSOS: [string, string][] = [
  ["Você envia seus dados", "Leva cerca de um minuto."],
  ["A HP Group entra em contato", "Para entender seu momento e tirar dúvidas."],
  ["Você decide", "Condições e prazo de acesso são os da oferta."],
];

/** Formulário de captação: um único cartão, com o convite de um lado e os campos do outro. */
export default function Interesse() {
  const [estado, setEstado] = useState<"form" | "enviando" | "ok">("form"); const [erro, setErro] = useState(""); const [fone, setFone] = useState("");
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); const v = (k: string) => String(f.get(k) ?? "");
    const utm = Object.fromEntries([...new URLSearchParams(window.location.search)].filter(([k]) => k.startsWith("utm_")).map(([k, x]) => [k, x.slice(0, 120)]));
    setEstado("enviando"); setErro("");
    const { error } = await supabase.rpc("academy_interest", {
      p_name: v("nome"), p_email: v("email"), p_phone: v("telefone"), p_interest: v("interesse"), p_professional: v("situacao"), p_relation: v("relacao"), p_clinic: v("clinica"),
      p_consent_version: CONSENTIMENTO, p_origin_path: window.location.pathname, p_referrer: document.referrer || null, p_utm: utm, p_honeypot: v("site"),
    });
    if (error) { setErro(errText(error)); setEstado("form"); } else setEstado("ok");
  };
  const lado = (
    <div className="acx-form-lado">
      <p className="acx-eyebrow">Formulário de interesse</p>
      <h2>Quero fazer parte da Academy</h2>
      <ol>{PASSOS.map(([t, d], i) => <li key={t} aria-current={(estado === "ok" ? 1 : 0) === i ? "step" : undefined}><em aria-hidden>{i + 1}</em><div><b>{t}</b><p>{d}</p></div></li>)}</ol>
      <p className="acx-form-selo"><Lock size={14} aria-hidden />Enviar não gera cobrança nem matrícula.</p>
    </div>
  );
  if (estado === "ok") return (
    <div className="acx-form">{lado}<div className="acx-form-corpo is-ok" role="status"><i aria-hidden><Check size={30} /></i><h3>Pedido recebido</h3><p>A HP Group vai entrar em contato. Este pedido não cria matrícula nem aprova o vínculo de parceiro.</p></div></div>
  );
  return (
    <form className="acx-form" onSubmit={enviar} aria-label="Formulário de interesse na Academy">
      {lado}
      <div className="acx-form-corpo">
        <fieldset><legend>Seus dados</legend><div className="acx-form-grid">
          <Texto rotulo="Nome completo" Icone={User} larga><input required minLength={2} maxLength={160} name="nome" autoComplete="name" placeholder="Como podemos chamar você" /></Texto>
          <Texto rotulo="E-mail" Icone={Mail}><input required type="email" maxLength={200} name="email" autoComplete="email" placeholder="voce@exemplo.com" /></Texto>
          <Texto rotulo="Telefone (WhatsApp)" Icone={Phone}><input required type="tel" name="telefone" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="(11) 90000-0000" value={fone} onChange={(e) => setFone(mascaraTelefone(e.target.value))} /></Texto>
        </div></fieldset>
        <fieldset><legend>Seu perfil</legend><div className="acx-form-grid">
          <Escolha nome="interesse" rotulo="Interesse" />
          <Escolha nome="situacao" rotulo="Situação profissional" />
          <Escolha nome="relacao" rotulo="Relação com a HP" />
          <Escolha nome="clinica" rotulo="Sua clínica (para Gestão)" />
        </div></fieldset>
        <input type="text" name="site" tabIndex={-1} autoComplete="off" aria-hidden className="acx-isca" />
        <label className="acx-consent"><input type="checkbox" required /><span>Autorizo a HP Group a entrar em contato sobre a Academy e li a <a href="/academy/privacidade" target="_blank" rel="noopener">Política de Privacidade</a> e os <a href="/academy/termos" target="_blank" rel="noopener">Termos de Uso</a>. Não informe dados de pacientes.</span></label>
        {erro && <p role="alert" className="acx-erro">{erro}</p>}
        <button className="acx-enviar" type="submit" disabled={estado === "enviando"}>{estado === "enviando" ? "Enviando…" : "Enviar meus dados"}<ArrowRight size={18} aria-hidden /></button>
      </div>
    </form>
  );
}
