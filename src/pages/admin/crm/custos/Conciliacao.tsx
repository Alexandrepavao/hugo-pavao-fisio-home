import { Badge } from "@/lib/ui";
import MetaOficial from "./MetaOficial";

/** Conciliação: 02.6.4 traz os dados oficiais da Meta (comparação com a estimativa e o webhook); a conciliação com a fatura e o financeiro chega na 02.7. */
const Conciliacao = () => (
  <div className="grid gap-5" data-testid="custos-conciliacao">
    <MetaOficial />
    <section className="hp-card p-5 grid gap-2" aria-label="Fatura e financeiro">
      <h3 className="text-[0.9375rem] font-bold">Conciliação com a fatura da Meta <Badge tone="neutral">em preparação</Badge></h3>
      <p className="text-sm text-muted-foreground">Na próxima etapa, o consumo será conferido com as faturas importadas e com o lançamento no financeiro. Nada é marcado como faturado ou conciliado enquanto não houver fatura.</p>
    </section>
  </div>
);
export default Conciliacao;
