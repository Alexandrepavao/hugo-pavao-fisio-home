// Oferta HEART no card, antes do formulário: o pacote misto como um percurso de três paradas, com a divisão das sessões à vista.
import { Minus, Plus } from "lucide-react";
import { brl } from "../programs/checkout";
import { PACKAGE_NAME, PROTOCOLS, mixTotal, type Mix, type ProtocolId } from "./package";

export interface Prices { regular: number; discount: number; final: number }

/** Preço regular, desconto e total, sempre juntos e na mesma ordem. */
export const PriceLines = ({ prices }: { prices: Prices }) => (
  <dl className="hx-price">
    <div><dt>Valor regular</dt><dd className="hx-strike">{brl(prices.regular)}</dd></div>
    <div><dt>Desconto HEART</dt><dd>− {brl(prices.discount)}</dd></div>
    <div className="hx-price-total"><dt>Total</dt><dd>{brl(prices.final)}</dd></div>
  </dl>
);

interface Props { mix: Mix; onChange: (m: Mix) => void; sessions: number; prices: Prices | null }

const PackageOffer = ({ mix, onChange, sessions, prices }: Props) => {
  const total = mixTotal(mix); const missing = sessions - total;
  const move = (id: ProtocolId, by: number) => onChange({ ...mix, [id]: Math.max(0, mix[id] + by) });
  return (
    <section className="hx-pkg" aria-labelledby="hx-pkg-title">
      <p className="hx-pkg-kicker">{PACKAGE_NAME}</p>
      <h3 id="hx-pkg-title">Pacote misto de {sessions} sessões</h3>
      <p className="hx-pkg-lead">Quem veio pela parceria HEART tem R$ 100 de desconto neste pacote. Você escolhe quantas sessões de cada tipo quer; elas somam {sessions}.</p>

      <ol className="hx-route">
        {PROTOCOLS.map((p) => (
          <li key={p.id} className="hx-stop" data-empty={mix[p.id] === 0 || undefined}>
            <output className="hx-dot" aria-label={`${mix[p.id]} sessões de ${p.short}`}>{mix[p.id]}</output>
            <div className="hx-stop-text">
              <strong>{p.name}</strong>
              <span>{p.title}</span>
            </div>
            <div className="hx-step" role="group" aria-label={`Sessões de ${p.short}`}>
              <button type="button" onClick={() => move(p.id, -1)} disabled={mix[p.id] === 0} aria-label={`Uma sessão a menos de ${p.short}`}><Minus size={18} aria-hidden /></button>
              <button type="button" onClick={() => move(p.id, 1)} disabled={missing <= 0} aria-label={`Uma sessão a mais de ${p.short}`}><Plus size={18} aria-hidden /></button>
            </div>
            <details className="hx-stop-more">
              <summary>O que pode incluir</summary>
              <p>{p.text}</p>
            </details>
          </li>
        ))}
      </ol>

      <p id="hx-pkg-sum" className="hx-sum" role="status" tabIndex={-1} data-field="package" data-ok={missing === 0 || undefined}>
        <strong>{PROTOCOLS.map((p) => mix[p.id]).join(" + ")} = {total} sessões</strong>
        <span>
          {missing === 0 ? "Divisão completa. Para mudar, tire uma sessão de um tipo e coloque em outro."
            : missing > 0 ? `${missing === 1 ? "Falta 1 sessão" : `Faltam ${missing} sessões`} para completar ${sessions}.` : `Sobram ${-missing}: tire sessões até chegar a ${sessions}.`}
        </span>
      </p>

      {prices && <PriceLines prices={prices} />}
      <p className="hx-pkg-note">
        A divisão é uma preferência inicial: o fisioterapeuta valida na avaliação e pode ajustá-la. As sessões podem ser distribuídas ao longo do campeonato, respeitando os horários dos jogos e as necessidades individuais de cada atleta. Não é prescrição nem garantia de resultado.
      </p>
    </section>
  );
};

export default PackageOffer;
