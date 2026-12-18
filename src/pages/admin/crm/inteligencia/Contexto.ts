import type { Kpis, Query, RecKind, Filters } from "./api";
/** Props comuns a todas as abas da Central. */
export interface TabCtx {
  q: Query; prev: Query | null; kpis: Kpis | undefined; prevKpis: Kpis | undefined; loading: boolean; error: unknown; currency: string;
  openRecords: (kind: RecKind, extra?: Filters, title?: string) => void; openJourney: (id: string, name: string) => void; go: (tab: string) => void;
}
