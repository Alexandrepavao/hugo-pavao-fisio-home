// Etapa 2 da oferta HEART: só existe depois de o contato ser salvo. Mostra o pacote de novo e leva ao pagamento.
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, MessageCircle } from "lucide-react";
import { brl, startCheckout } from "../programs/checkout";
import { A } from "../motion/Smart";
import { PriceLines, type Prices } from "./PackageOffer";
import { PACKAGE_NAME, PROTOCOLS, mixText, mixTotal, type Mix } from "./package";

interface Props {
  mix: Mix; prices: Prices | null; campaignName: string; title: string;
  /** Pedido de pagamento: cobrança só se a campanha tem a conta e o valor. */
  pay: { cents: number; request: string } | null;
  whatsapp?: string; message: string; terms?: string; performanceUrl: string; onShow: () => void;
}
const smooth = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

const Review = ({ mix, prices, campaignName, title, pay, whatsapp, message, terms, performanceUrl, onShow }: Props) => {
  const total = mixTotal(mix);
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"" | "indo" | "pago" | "falhou">("");
  useEffect(() => {
    onShow();
    box.current?.focus({ preventScroll: true });
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => box.current?.scrollIntoView({ behavior: smooth(), block: "start" })); });
    return () => cancelAnimationFrame(frame);
  }, [onShow]);
  const goPay = async () => {
    if (!pay) return;
    setState("indo");
    try {
      const r = await startCheckout(pay.request);
      if (r.paid) setState("pago"); else window.location.assign(r.url);
    } catch { setState("falhou"); }
  };
  const talk = `${message} Pacote de ${total} sessões: ${mixText(mix)}.`;
  const wa = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(talk)}` : null;
  return (
    <div className="hx-done hx-review" role="status" tabIndex={-1} ref={box}>
      <p className="hx-pkg-kicker">Contato salvo · {campaignName}</p>
      <h3>{title}</h3>
      <p>Confira o pacote antes de seguir. Nada foi cobrado até aqui.</p>

      <section className="hx-sum-card" aria-label="Resumo da oferta">
        <p className="hx-pkg-kicker">{PACKAGE_NAME}</p>
        <strong className="hx-sum-title">Pacote misto de {total} sessões</strong>
        <ul className="hx-mix">
          {PROTOCOLS.filter((p) => mix[p.id] > 0).map((p) => <li key={p.id}><b>{mix[p.id]}</b> {p.short}<span>{p.title}</span></li>)}
        </ul>
        <p className="hx-mix-line">{mixText(mix)}</p>
        {prices && <PriceLines prices={prices} />}
      </section>
      <p className="hx-terms">A divisão é uma preferência inicial: o fisioterapeuta valida na avaliação e pode ajustá-la. Quer mudar? Avise a equipe pelo WhatsApp. Não é prescrição nem garantia de resultado.{terms ? `\n${terms}` : ""}</p>

      {state === "pago" ? <p><strong>Este pagamento já foi confirmado. A equipe HP vai falar com você.</strong></p> : pay ? (
        <div className="hx-pay">
          <button type="button" className="hx-btn" onClick={goPay} disabled={state === "indo"}>
            {state === "indo" ? "Abrindo a InfinitePay…" : `Pagar ${brl(pay.cents)} com InfinitePay`}<ArrowUpRight size={18} aria-hidden />
          </button>
          {state === "falhou" && <p className="hx-terms" role="alert">Não foi possível abrir o pagamento agora. Seu contato já está salvo: tente de novo em instantes ou combine com a equipe pelo WhatsApp.</p>}
          <p className="hx-terms">Pagamento por Pix ou cartão na página da InfinitePay. Só consideramos pago depois da confirmação da InfinitePay.</p>
        </div>
      ) : (
        <p className="hx-terms" role="note"><strong>Pagamento online ainda não disponível.</strong> Esta campanha não tem o checkout configurado: a equipe confirma a contratação com você pelo WhatsApp.</p>
      )}

      {wa && <a className={pay ? "hx-link" : "hx-btn"} href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} aria-hidden />Falar pelo WhatsApp</a>}
      <A className="hx-link" to={performanceUrl}>Conhecer a HP Performance<ArrowUpRight size={18} aria-hidden /></A>
      <button type="button" className="hx-link" onClick={() => document.getElementById("conheca")?.scrollIntoView({ behavior: smooth() })}>Ver as três frentes da HP Group<ArrowDown size={18} aria-hidden /></button>
    </div>
  );
};

export default Review;
