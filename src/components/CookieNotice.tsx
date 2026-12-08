import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Cookie } from "lucide-react";
import { ABRIR_PREFERENCIAS, responder, resposta } from "@/lib/consent";

// O aviso aparece nas páginas públicas. Nas áreas com login ele não interrompe o trabalho: sem resposta, nada é medido.
// O fim `(\/|$)` importa: sem ele, uma página de campanha como /fisioterapia-domiciliar seria confundida com o portal /fisio.
const SEM_AVISO = /^\/(admin|fisio|paciente|parceiro|aluno|pesquisas|boas-vindas|login|primeiro-acesso|redefinir-senha|confirmar|preview-ios|apresentacao\/avaliacao|academy\/oportunidades)(\/|$)/;

/** Link "Preferências de cookies" dos rodapés: reabre o aviso para a pessoa mudar de ideia. */
export const CookiePreferencias = ({ className }: { className?: string }) => (
  <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(ABRIR_PREFERENCIAS))}>Preferências de cookies</button>
);

export default function CookieNotice() {
  const { pathname } = useLocation();
  const [pedido, setPedido] = useState(false); const [respondido, setRespondido] = useState(() => resposta() !== null);
  useEffect(() => { const abrir = () => setPedido(true); window.addEventListener(ABRIR_PREFERENCIAS, abrir); return () => window.removeEventListener(ABRIR_PREFERENCIAS, abrir); }, []);
  if (!pedido && (respondido || SEM_AVISO.test(pathname))) return null;
  const escolher = (aceito: boolean) => { responder(aceito); setRespondido(true); setPedido(false); };
  const politica = pathname.startsWith("/academy") ? "/academy/privacidade" : "/privacidade";
  const botao = "flex-1 sm:flex-none min-h-[44px] px-5 rounded-xl text-sm font-bold border";
  return (
    <section aria-label="Aviso de cookies" className="fixed z-[100] left-2 right-2 bottom-2 sm:left-5 sm:right-auto sm:bottom-5 sm:max-w-[440px] rounded-2xl p-4 sm:p-5 text-left shadow-2xl"
      style={{ background: "#fff", color: "#07213a", border: "1px solid #c4d5e4" }}>
      <p className="flex items-center gap-2 text-[15px] font-bold" style={{ color: "#07213a", margin: 0 }}><Cookie size={18} aria-hidden style={{ color: "#1c6ca3" }} />Cookies</p>
      <p className="text-[13px] leading-relaxed" style={{ color: "#26435f", margin: "6px 0 12px" }}>
        Queremos usar o Google Analytics para medir visitas e saber de qual campanha você veio. Só ligamos se você aceitar. <Link to={politica} className="underline font-bold" style={{ color: "#17598a" }}>Saiba mais</Link>
      </p>
      <div className="flex gap-2">
        <button type="button" className={botao} style={{ background: "#fff", color: "#07213a", borderColor: "#7a90a6" }} onClick={() => escolher(false)}>Recusar</button>
        <button type="button" className={botao} style={{ background: "#1c6ca3", color: "#fff", borderColor: "#1c6ca3" }} onClick={() => escolher(true)}>Aceitar</button>
      </div>
    </section>
  );
}
