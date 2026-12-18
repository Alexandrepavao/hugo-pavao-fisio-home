import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { rpc } from "./api";
import { PairView, PhotoGrid } from "./PostureView";
import { dayBR, type PatientItem } from "./model";
import { useActing } from "@/portal/acting";
import "./postura.css";

/** Paciente (ou responsável com escopo "evolução"): só o que o fisioterapeuta PUBLICOU. Sem anotações internas e sem achados. Some quando não há nada publicado. */
export const PatientPosturePanel = () => {
  const { acting } = useActing(); const [cmp, setCmp] = useState(false);
  const q = useQuery({ queryKey: ["my-posture", acting], retry: false, queryFn: () => rpc<{ items: PatientItem[] }>("my_posture") });
  const items = q.data?.items ?? []; if (q.isLoading || q.error || items.length === 0) return null;
  const oldest = items[items.length - 1], newest = items[0];
  return (
    <section className="mb-10" aria-label="Minha avaliação postural" data-testid="patient-posture">
      <h2 className="mb-1 text-xl">Minha avaliação postural</h2>
      <p className="mb-4 text-sm text-muted-foreground">Fotos e medidas que o seu fisioterapeuta liberou. Elas mostram o que foi marcado nas fotos; quem interpreta e conversa com você sobre o que fazer é ele.</p>
      {items.length >= 2 && (
        <div className="mb-4">
          <button type="button" className="px-btn px-btn-ghost" aria-expanded={cmp} onClick={() => setCmp(!cmp)} data-testid="patient-posture-compare">{cmp ? "Ocultar a comparação" : `Comparar ${dayBR(oldest.assessed_on)} com ${dayBR(newest.assessed_on)}`}</button>
          {cmp && <div className="px-card" style={{ marginTop: ".75rem" }}><PairView a={oldest.content.photos} b={newest.content.photos} labelA={dayBR(oldest.assessed_on)} labelB={dayBR(newest.assessed_on)} /></div>}
        </div>)}
      <div className="px-stack">{items.map((i) => (
        <article key={i.id} className="px-card px-stack" data-testid="patient-posture-item">
          <h3 style={{ margin: 0, fontSize: "1rem" }}>Avaliação de {dayBR(i.assessed_on)}{i.professional ? <span className="px-muted"> · {i.professional}</span> : null}</h3>
          {i.content.summary && <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{i.content.summary}</p>}
          <PhotoGrid photos={i.content.photos} />
        </article>))}</div>
    </section>
  );
};
