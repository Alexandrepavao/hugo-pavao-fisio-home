import { useMemo, useState } from "react";
import { deckModel, presentable, type DeckData } from "./deckModel";
import { DeckSlide, SLIDE_H, SLIDE_W, slideKeys } from "./Slides";
import DeckViewer from "./DeckViewer";
import "./deck.css";

const LABEL: Record<string, string> = { cover: "Capa", goals: "Objetivos", start: "Ponto de partida", path: "Caminho", app: "Aplicativo", videos: "Exercícios e vídeos", evolution: "Evolução", continuity: "Continuidade", evidence: "Evidências", cases: "Casos educativos", plan: "Plano proposto", commercial: "Condições comerciais", next: "Próximo passo", closing: "Encerramento" };
const TW = 168;   // largura da miniatura (px)

/** Preparação da apresentação: miniaturas de todos os slides (cada uma é o próprio slide, reduzido, sem interação) à esquerda e a prévia principal à direita. Clicar numa miniatura abre o slide
 *  na prévia; navegar na prévia marca a miniatura. Só leitura: nada aqui altera o documento. */
const DeckReview = ({ d: raw, appBase }: { d: DeckData; appBase: string }) => {
  const d = useMemo(() => presentable(raw), [raw]); const keys = useMemo(() => slideKeys(d), [d]); const model = useMemo(() => deckModel(d.snapshot), [d]); const [idx, setIdx] = useState(0);
  const cur = Math.min(idx, keys.length - 1);
  return (
    <div className="dr" data-testid="pw-deck-stage">
      <ol className="dr-thumbs" aria-label="Slides do documento">
        {keys.map((k, x) => (
          <li key={k}><button type="button" className="dr-thumb-btn" aria-current={x === cur ? "true" : undefined} aria-label={`Slide ${x + 1}: ${LABEL[k] ?? k}`} onClick={() => setIdx(x)} data-testid={`pw-deck-thumb-${k}`}>
            <span className="dr-thumb" style={{ width: TW, height: Math.round((TW * SLIDE_H) / SLIDE_W) }} aria-hidden>
              <span className="deck" style={{ position: "absolute", left: 0, top: 0, width: SLIDE_W, height: SLIDE_H, transform: `scale(${TW / SLIDE_W})`, transformOrigin: "top left", pointerEvents: "none" }}>
                <DeckSlide k={k} d={d} n={x + 1} total={keys.length} ctx={{ appBase, interactive: false, model }} />
              </span>
            </span>
            <span className="dr-thumb-t"><b>{x + 1}</b> {LABEL[k] ?? k}</span>
          </button></li>))}
      </ol>
      <div className="dr-preview" data-testid="pw-deck-preview"><DeckViewer d={raw} ctx={{ appBase, interactive: false }} index={cur} onIndex={setIdx} /></div>
    </div>
  );
};
export default DeckReview;
