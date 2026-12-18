import { Badge } from "@/lib/ui";

/** Conciliação financeira (Sprint 02.7). Esta aba é preenchida na etapa 02.7; até lá não mostra nenhum número inventado. */
const Conciliacao = () => (
  <section className="hp-card p-5 grid gap-2" aria-label="Conciliação" data-testid="custos-conciliacao">
    <h3 className="text-[0.9375rem] font-bold">Conciliação com a fatura da Meta <Badge tone="neutral">em preparação</Badge></h3>
    <p className="text-sm text-muted-foreground">Aqui o consumo estimado e classificado será comparado com as faturas importadas, com a análise de preços da Meta e com o lançamento no financeiro. Nada é conciliado automaticamente enquanto não houver fatura importada.</p>
  </section>
);
export default Conciliacao;
