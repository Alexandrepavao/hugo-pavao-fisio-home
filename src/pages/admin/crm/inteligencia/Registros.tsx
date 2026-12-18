import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge, State, Table, Td } from "@/lib/ui";
import { useRecords, type Query, type RecKind } from "./api";
import { CLASS_LABEL, KIND_LABEL, fmtDate, fmtMoney, fmtNum } from "./fmt";

/** Painel lateral com os REGISTROS que compõem um número (leads, conversas, agendamentos, vendas…). Só dados comerciais, nenhum dado clínico. */
const Registros = ({ kind, q, title, onClose, onJourney }: { kind: RecKind | null; q: Query; title?: string; onClose: () => void; onJourney: (id: string, name: string) => void }) => {
  const r = useRecords(kind, q); const d = r.data;
  return (
    <Sheet open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-3xl overflow-y-auto" data-testid="biz-records">
        <SheetHeader>
          <SheetTitle>{title ?? (kind ? KIND_LABEL[kind] : "")}</SheetTitle>
          <SheetDescription>{d ? `${d.shown} de ${d.total} registros do período e dos filtros escolhidos. ` : ""}Somente dados comerciais; nenhuma informação clínica.</SheetDescription>
        </SheetHeader>
        <div className="mt-4">
          <State loading={r.isLoading} error={r.error} empty={!!d && d.rows.length === 0} emptyText="Nenhum registro neste recorte." />
          {d && d.rows.length > 0 && (
            <Table head={kind === "sale" ? ["Pessoa", "Data", "Classe", "Campanha", "Contratada", "Recebida"] : ["Pessoa", "Criada em", "Etapa / situação", "Origem", "Resposta", "Receita"]} right={kind === "sale" ? [4, 5] : [4, 5]}>
              {d.rows.map((x, i) => (
                <tr key={`${x.person_id}-${i}`}>
                  <Td><button type="button" className="text-accent hover:underline text-left font-medium" onClick={() => onJourney(x.person_id, x.person)}>{x.person}</button>{x.owner ? <p className="text-xs text-muted-foreground">{x.owner}</p> : null}</Td>
                  <Td>{fmtDate(x.at)}</Td>
                  {kind === "sale" ? (<>
                    <Td><Badge tone={x.creditable ? "info" : "neutral"}>{CLASS_LABEL[x.class ?? ""] ?? x.class}</Badge></Td>
                    <Td>{x.campaign ?? <span className="text-muted-foreground">sem campanha</span>}</Td>
                    <Td num>{fmtMoney(x.contracted_micros)}</Td><Td num>{fmtMoney(x.received_micros)}</Td>
                  </>) : (<>
                    <Td>{x.stage ?? "—"} <span className="text-xs text-muted-foreground">({x.status === "won" ? "ganha" : x.status === "lost" ? "perdida" : "aberta"})</span></Td>
                    <Td>{x.paid_touch ? <Badge tone="info">Paga</Badge> : <Badge>Orgânica / sem toque</Badge>}{x.campaign ? <p className="text-xs text-muted-foreground">{x.campaign}{x.ad ? ` · ${x.ad}` : ""}</p> : null}</Td>
                    <Td num>{x.first_response_hours === null || x.first_response_hours === undefined ? "sem resposta" : `${fmtNum(x.first_response_hours, 1)} h`}</Td>
                    <Td num>{x.contracted_micros ? <>{fmtMoney(x.contracted_micros)}<p className="text-xs text-muted-foreground">recebida {fmtMoney(x.received_micros ?? 0)}</p></> : "—"}</Td>
                  </>)}
                </tr>
              ))}
            </Table>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};
export default Registros;
